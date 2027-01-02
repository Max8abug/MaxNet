import { Router, type IRouter, type Request } from "express";
import { randomUUID, randomBytes } from "node:crypto";
import { pool } from "@workspace/db";
import {
  DesktopActionBody, GetMessagesQueryParams, GetDesktopStateResponse,
  GetMessagesResponse, GetSiteContentQueryParams, SiteActionBody,
} from "../validation";
import {
  SITE_URL, HttpError, siteCookie, saveSiteCookie, deviceCookie, shareSession, adoptOldSession, allSiteCookies, clearAllSiteCookies, siteFetch, publicSite,
  identity, requireIdentity, normalizedUser, normalizedMessage,
  invalidatePublicSite, type Identity,
} from "../lib/maxnet";
import { inBackground } from "../lib/site-connection";
import { appStorage } from "../../lib/app-storage";
import { rankColors } from "../lib/rank-color";
import { isKlipyGifUrl, newChatMediaKey, parseChatAttachment } from "../../lib/chat-attachments";
import {
  registerProfile, roomsFor, createRoom, roomAccess, channelAccess, ensureRoomNotMuted, roomAvatarFor,
  setRoomModerator, moderateRoomMember,
  deleteRoomMessage, upsertNotification, updateNewsNotifications, notificationsFor, markRead,
} from "../lib/companion";
import { MISSED_TEXT, callsOf } from "../lib/calls";
import { wakePhones } from "../../lib/phone-push";
import { INVITE_TEXT, invitePerson, inviteText } from "../../lib/room-invites";

const router: IRouter = Router();
const required = (s: string | undefined, label: string) => {
  if (!s?.trim()) throw new HttpError(400, `${label} is required.`);
  return s.trim();
};

// Auth actions go to the existing site's auth service; no duplicate account/password database.
router.post("/desktop/action", async (req, res): Promise<void> => {
  const parsed = DesktopActionBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "Invalid action. Please check the form fields.");
  const d = parsed.data;
  if (d.action === "login") {
    const username = required(d.username, "Username");
    const password = d.password;
    if (!password) throw new HttpError(400, "Password is required.");
    const initial = await siteFetch("/auth/me", deviceCookie(req));
    const loggedIn = await siteFetch("/auth/login", initial.cookie, "POST", { username, password });
    const verified = await siteFetch("/auth/me", loggedIn.cookie);
    if (!verified.data.user?.id) throw new HttpError(502, "MaxNet did not create a session. Please try again.");
    await registerProfile(verified.data.user);
    if (!shareSession(res, [...initial.setCookies, ...loggedIn.setCookies])) saveSiteCookie(req, res, loggedIn.cookie);
    res.json({ ok: true });
    return;
  }
  if (d.action === "logout") {
    try { for (const cookie of allSiteCookies(req)) await siteFetch("/auth/logout", cookie, "POST", {}); }
    finally { clearAllSiteCookies(res); }
    res.json({ ok: true });
    return;
  }
  const user = await requireIdentity(req);
  await registerProfile(user);
  const target = d.target ?? "";
  switch (d.action) {
    case "send": {
      const body = d.body?.trim() ?? "";
      const media = d.mediaDataUrl ? parseChatAttachment(d.mediaDataUrl) : null;
      const gifUrl = d.gifUrl ? isKlipyGifUrl(d.gifUrl) : null;
      if (d.mediaDataUrl && !media) throw new HttpError(400, "Choose an image, GIF, MP4, or WebM within the size limit.");
      if (d.gifUrl && !gifUrl) throw new HttpError(400, "Only GIFs served by KLIPY can be shared from GIF search.");
      if (media && gifUrl) throw new HttpError(400, "Send one attachment at a time.");
      if (!body && !media && !gifUrl) throw new HttpError(400, "Write a message or attach media.");
      if (d.source === "global") {
        if (body.length > 500) throw new HttpError(400, "Global messages can be up to 500 characters.");
        await siteFetch("/chat", siteCookie(req), "POST", {
          body, room: "lobby",
          ...(media?.kind === "image" ? { imageUrl: d.mediaDataUrl } : {}),
          ...(media?.kind === "video" ? { videoUrl: d.mediaDataUrl } : {}),
          ...(gifUrl ? { imageUrl: gifUrl } : {}),
        });
        invalidatePublicSite("/chat?");
      } else if (d.source === "dm") {
        if (body.length > 1000) throw new HttpError(400, "Direct messages can be up to 1,000 characters.");
        await siteFetch(`/dms/${encodeURIComponent(required(target, "Recipient"))}`, siteCookie(req), "POST", {
          body,
          ...(media?.kind === "image" ? { imageUrl: d.mediaDataUrl } : {}),
          ...(media?.kind === "video" ? { videoUrl: d.mediaDataUrl } : {}),
          ...(gifUrl ? { imageUrl: gifUrl } : {}),
        });
      } else if (d.source === "room") {
        if (body.length > 2000) throw new HttpError(400, "Room messages can be up to 2,000 characters.");
        const channel = required(d.channel, "Channel");
        await channelAccess(user, target, channel);
        await ensureRoomNotMuted(user, target);
        let mediaKey: string | null = null;
        try {
          if (media) {
            const stored = newChatMediaKey("companion-chat", media.mime);
            const uploaded = await appStorage.uploadFromBytes(stored.key, media.bytes, { compress: false });
            if (!uploaded.ok) throw new HttpError(503, "Attachment storage is unavailable.");
            mediaKey = stored.key;
          }
          const { rows } = await pool.query(`INSERT INTO companion_messages
            (channel_id,author_id,author,body,media_object_key,media_type,media_external_url)
            VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,created_at`,
          [channel, user.id, user.username, body, mediaKey, media?.mime ?? (gifUrl ? "image/gif" : null), gifUrl]);
          const members = await pool.query("SELECT user_id,username FROM companion_members WHERE room_id=$1 AND user_id<>$2", [target, user.id]);
          for (const member of members.rows) {
            const escaped = member.username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            if (new RegExp(`(^|\\s)@${escaped}(?=$|\\s|[.,!?:;])`, "i").test(body)) {
              await upsertNotification({ id: `room:${rows[0].id}`, userId: member.user_id, kind: "mention", title: `${user.username} mentioned you`, body, source: "room", target, channel });
              void wakePhones({ id: member.user_id }, true);
            }
          }
        } catch (error) {
          if (mediaKey) await appStorage.delete(mediaKey, { ignoreNotFound: true });
          throw error;
        }
      } else throw new HttpError(400, "Select a conversation first.");
      break;
    }
    case "createRoom": {
      const id = await createRoom(user, required(d.name, "Room name"), d.description?.trim() || "");
      res.json({ ok: true, id });
      return;
    }
    case "renameRoom": {
      await roomAccess(user, target, true);
      const name = required(d.name, "Room name");
      await pool.query("UPDATE companion_rooms SET name=$1 WHERE id=$2", [name, target]);
      // Invitations still waiting in someone's inbox name the room too.
      await pool.query("UPDATE companion_notifications SET title=$1 WHERE kind='invite' AND target=$2", [`Invitation to ${name}`, target]);
      await pool.query("UPDATE dms SET body=$1 FROM companion_invites i WHERE i.dm_id=dms.id AND i.room_id=$2", [inviteText(name), target]);
      break;
    }
    case "setRoomAvatar": {
      const room = await roomAccess(user, target, true);
      if (d.remove && d.mediaDataUrl) throw new HttpError(400, "Choose a new picture or remove the current one.");
      const media = d.mediaDataUrl ? parseChatAttachment(d.mediaDataUrl) : null;
      if (d.mediaDataUrl && media?.kind !== "image") throw new HttpError(400, "Room pictures must be JPEG, PNG, GIF, or WebP images up to 3 MB.");
      if (!d.remove && !media) throw new HttpError(400, "Choose a picture to upload.");
      const stored = media ? newChatMediaKey("companion-room-avatar", media.mime) : null;
      try {
        if (media && stored) {
          const uploaded = await appStorage.uploadFromBytes(stored.key, media.bytes, { compress: false });
          if (!uploaded.ok) throw new HttpError(503, "Room picture storage is unavailable.");
        }
        await pool.query("UPDATE companion_rooms SET avatar_media_key=$1,avatar_media_type=$2 WHERE id=$3", [stored?.key ?? null, media?.mime ?? null, target]);
      } catch (error) {
        if (stored) await appStorage.delete(stored.key, { ignoreNotFound: true });
        throw error;
      }
      if (room.avatar_media_key) await appStorage.delete(room.avatar_media_key, { ignoreNotFound: true });
      res.json({ ok: true });
      return;
    }
    case "setRoomModerator": {
      if (typeof d.enabled !== "boolean") throw new HttpError(400, "Choose whether to add or remove the moderator role.");
      await setRoomModerator(user, target, required(d.username, "Member name"), d.enabled);
      res.json({ ok: true });
      return;
    }
    case "moderateRoomMember": {
      const action = d.moderationAction;
      if (!action) throw new HttpError(400, "Choose a room moderation action.");
      await moderateRoomMember(user, target, required(d.username, "Member name"), action);
      res.json({ ok: true });
      return;
    }
    case "deleteMessage": {
      const mediaKey = await deleteRoomMessage(user, target, required(d.channel, "Channel"), required(d.messageId, "Message"));
      if (mediaKey) await appStorage.delete(mediaKey, { ignoreNotFound: true });
      break;
    }
    case "createChannel": {
      await roomAccess(user, target, true);
      const name = required(d.name, "Channel name");
      const id = randomUUID();
      const count = await pool.query("SELECT count(*)::int AS n FROM companion_channels WHERE room_id=$1", [target]);
      if (count.rows[0].n >= 50) throw new HttpError(400, "A room can have up to 50 channels.");
      await pool.query("INSERT INTO companion_channels (id,room_id,name,kind) VALUES ($1,$2,$3,$4)", [id, target, name, d.kind ?? "text"]);
      res.json({ ok: true, id });
      return;
    }
    case "invite": {
      const room = await roomAccess(user, target);
      const code = randomBytes(18).toString("base64url");
      const name = d.username?.trim();
      if (name) {
        const person = await invitePerson(user, name, { id: target, name: room.name }, code);
        if ("error" in person) throw new HttpError(400, person.error);
        await upsertNotification({ id: `invite:${code}`, userId: person.id, kind: "invite", title: `Invitation to ${room.name}`, body: `${user.username} invited you to join their room.`, source: "room", target, inviteCode: code });
        void wakePhones({ id: person.id }, true); // again, now that there is something to show
        res.json({ ok: true, id: person.username });
        return;
      }
      await pool.query("INSERT INTO companion_invites (code,room_id,created_by,expires_at) VALUES ($1,$2,$3,now()+interval '7 days')", [code, target, user.id]);
      res.json({ ok: true, code });
      return;
    }
    case "joinRoom": {
      const code = required(d.code, "Invite code");
      const client = await pool.connect();
      let roomId = "";
      try {
        await client.query("BEGIN");
        const invites = await client.query("SELECT * FROM companion_invites WHERE code=$1 AND expires_at>now() FOR UPDATE", [code]);
        const invite = invites.rows[0];
        if (!invite || (invite.recipient && invite.recipient !== user.username)) throw new HttpError(400, "This invitation is expired, invalid, or belongs to someone else.");
        roomId = invite.room_id;
        await client.query("SELECT id FROM companion_rooms WHERE id=$1 FOR UPDATE", [roomId]);
        const count = await client.query("SELECT count(*)::int AS n FROM companion_members WHERE room_id=$1", [roomId]);
        if (count.rows[0].n >= 100) throw new HttpError(400, "This room has reached its 100-member limit.");
        await client.query("INSERT INTO companion_members (room_id,user_id,username) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [roomId, user.id, user.username]);
        // One sent to a person works once, so someone removed from the room needs a new one.
        if (invite.recipient) await client.query("UPDATE companion_invites SET expires_at=now() WHERE code=$1", [code]);
        await client.query("UPDATE companion_notifications SET read_at=now(),invite_code=NULL WHERE user_id=$1 AND invite_code=$2", [user.id, code]);
        await client.query("COMMIT");
      } catch (e) { await client.query("ROLLBACK"); throw e; }
      finally { client.release(); }
      res.json({ ok: true, id: roomId });
      return;
    }
    case "leaveRoom": {
      const room = await roomAccess(user, target);
      if (room.owner_id === user.id) throw new HttpError(400, "The owner cannot leave their room. Other members can leave at any time.");
      await pool.query("DELETE FROM companion_voice_peers WHERE user_id=$1 AND room_id=$2", [user.id, target]);
      await pool.query("DELETE FROM companion_members WHERE room_id=$1 AND user_id=$2", [target, user.id]);
      break;
    }
    case "markRead": {
      if (d.source === "dm") await siteFetch(`/dms/${encodeURIComponent(target)}/read`, siteCookie(req), "POST", {});
      await markRead(user, d.source || "notification", target, d.channel);
      break;
    }
    case "markAllRead": {
      await pool.query("UPDATE companion_notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL", [user.id]);
      break;
    }
    default: throw new HttpError(400, "Unsupported action.");
  }
  res.json({ ok: true });
});

router.get("/desktop/gif-config", async (_req, res): Promise<void> => {
  const appKey = process.env.KLIPY_APP_KEY?.trim() || null;
  res.setHeader("Cache-Control", "no-store");
  res.json({ enabled: !!appKey, appKey });
});

// Old Macs can't make a secure connection to KLIPY themselves, so for them the search and its pictures pass through here.
router.get("/desktop/gifs", async (req, res): Promise<void> => {
  const user = await requireIdentity(req);
  const appKey = process.env.KLIPY_APP_KEY?.trim();
  if (!appKey) throw new HttpError(503, "GIF search is not set up on this site.");
  const query = required(typeof req.query.q === "string" ? req.query.q : "", "Something to search for").slice(0, 100);
  const params = new URLSearchParams({ page: "1", per_page: "24", q: query, content_filter: "medium", format_filter: "gif" });
  let found: any;
  try {
    const reply = await fetch(`https://api.klipy.com/api/v1/${encodeURIComponent(appKey)}/gifs/search?${params}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
    found = reply.ok ? await reply.json() : null;
  } catch { found = null; }
  if (!Array.isArray(found?.data?.data)) { req.log.warn({ user: user.id }, "KLIPY search failed"); throw new HttpError(502, "KLIPY search is unavailable."); }
  res.json(found.data.data.flatMap((item: any) => {
    const url = isKlipyGifUrl(item?.file?.md?.gif?.url) ?? isKlipyGifUrl(item?.file?.sm?.gif?.url);
    return url ? [{ title: String(item.title || "GIF").slice(0, 200), url, preview: isKlipyGifUrl(item.file?.sm?.gif?.url) ?? url }] : [];
  }));
});

const GIF_LIMIT = 12 * 1024 * 1024;
router.get("/desktop/gif", async (req, res): Promise<void> => {
  const url = isKlipyGifUrl(req.query.url);
  if (!url) throw new HttpError(400, "Only GIFs from KLIPY can be shown.");
  try {
    const reply = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!reply.ok || !reply.body || reply.headers.get("content-type")?.split(";")[0] !== "image/gif") throw new Error(`KLIPY answered ${reply.status}`);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of reply.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > GIF_LIMIT) throw new Error("That GIF is too large");
      parts.push(part);
    }
    res.set({ "Content-Type": "image/gif", "Cache-Control": "private, max-age=86400" }).send(Buffer.concat(parts));
  } catch (error) {
    req.log.warn({ err: error }, "KLIPY picture failed");
    throw new HttpError(502, "That GIF could not be loaded.");
  }
});

router.get("/desktop/room-avatar/:id", async (req, res): Promise<void> => {
  const user = await requireIdentity(req);
  const roomId = required(req.params.id, "Room");
  const avatar = await roomAvatarFor(user, roomId);
  if (!avatar.avatar_media_key || !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(avatar.avatar_media_type)) {
    throw new HttpError(404, "Room picture not found.");
  }
  res.setHeader("Content-Type", avatar.avatar_media_type);
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const stream = appStorage.downloadAsStream(avatar.avatar_media_key);
  stream.on("error", () => { if (!res.headersSent) res.status(404).end(); else res.destroy(); });
  stream.pipe(res);
});

router.get("/desktop/media/:id", async (req, res): Promise<void> => {
  const user = await requireIdentity(req);
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, "Attachment not found.");
  const result = await pool.query(`SELECT m.media_object_key,m.media_type,m.channel_id,c.room_id
    FROM companion_messages m JOIN companion_channels c ON c.id=m.channel_id WHERE m.id=$1`, [id]);
  const media = result.rows[0];
  if (!media?.media_object_key || !["image/jpeg", "image/png", "image/gif", "image/webp", "video/mp4", "video/webm"].includes(media.media_type)) {
    throw new HttpError(404, "Attachment not found.");
  }
  await channelAccess(user, media.room_id, media.channel_id);
  res.setHeader("Content-Type", media.media_type);
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const stream = appStorage.downloadAsStream(media.media_object_key);
  stream.on("error", () => { if (!res.headersSent) res.status(404).end(); else res.destroy(); });
  stream.pipe(res);
});

router.get("/desktop/messages", async (req, res): Promise<void> => {
  const p = GetMessagesQueryParams.safeParse(req.query);
  if (!p.success) throw new HttpError(400, "Invalid conversation.");
  const { source, target, channel } = p.data;
  let messages: unknown[];
  if (source === "global") {
    messages = (await publicSite("/chat?room=lobby&limit=60", 1000)).map(normalizedMessage);
  } else {
    const user = await requireIdentity(req);
    if (source === "dm") {
      const result = await siteFetch(`/dms/${encodeURIComponent(required(target, "Recipient"))}`, siteCookie(req));
      messages = result.data.map(normalizedMessage);
    } else {
      await channelAccess(user, required(target, "Room"), required(channel, "Channel"));
      const result = await pool.query(`SELECT id,author,body,created_at AS "createdAt",media_type,media_external_url
        FROM companion_messages
        WHERE channel_id=$1 ORDER BY id DESC LIMIT 150`, [channel]);
      messages = result.rows.reverse().map((row) => normalizedMessage({
        ...row,
        imageUrl: row.media_external_url || (row.media_type?.startsWith("image/") ? `/companion/api/desktop/media/${row.id}` : null),
        videoUrl: row.media_type?.startsWith("video/") ? `/companion/api/desktop/media/${row.id}` : null,
      }));
    }
  }
  res.json(GetMessagesResponse.parse(messages));
});

const newsItem = (n: any) => ({ id: String(n.id), title: n.title || "Site news", author: n.author || "MaxNet", body: n.body || "", createdAt: new Date(n.createdAt).toISOString() });

async function conversationsOf(req: Request) {
  const { data } = await siteFetch("/dms", siteCookie(req));
  return data.map((d: any) => ({ username: d.partner, unread: d.unread || 0, lastBody: d.lastBody || "", lastAt: new Date(d.lastAt).toISOString() }))
    .sort((a: any, b: any) => Number(b.unread > 0) - Number(a.unread > 0) || Date.parse(b.lastAt) - Date.parse(a.lastAt));
}

/** Adds what is new to someone's notifications. */
async function fillInbox(user: Identity, news: ReturnType<typeof newsItem>[], conversations: any[], chat: any[]) {
  // Materialize inbox entries once; conflict keys preserve read state across polling and devices.
  await Promise.all(news.slice(0, 20).map(n => upsertNotification({ id: `news:${n.id}`, userId: user.id, kind: "news", title: n.title, body: n.body, source: "news", target: n.id, createdAt: n.createdAt })));
  for (const d of conversations.filter((c: any) => c.unread > 0)) {
    if (d.lastBody.startsWith(INVITE_TEXT)) continue; // has a note of its own, with a button
    await upsertNotification({ id: `dm:${d.username}:${d.lastAt}`, userId: user.id, kind: "dm", title: d.lastBody === MISSED_TEXT ? `Missed call from ${d.username}` : `${d.username} sent you a message`, body: d.lastBody, source: "dm", target: d.username, createdAt: d.lastAt });
  }
  const escaped = user.username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const m of chat.filter(m => m.author !== user.username && new RegExp(`(^|\\s)@${escaped}(?=$|\\s|[.,!?:;])`, "i").test(m.body || ""))) {
    await upsertNotification({ id: `global:${m.id}`, userId: user.id, kind: "mention", title: `${m.author} mentioned you in Global`, body: m.body, source: "global", target: "global", createdAt: m.createdAt });
  }
}

// What the phone app asks for while it is closed: who is calling, and only what has not been read.
router.get("/desktop/alerts", async (req, res): Promise<void> => {
  inBackground();
  const user = await identity(req);
  if (!user) { res.json({ user: null, alerts: [] }); return; }
  const { incoming } = await callsOf(user);
  const [news, chat, conversations] = await Promise.all([
    publicSite("/news", 60000), publicSite("/chat?room=lobby&limit=100", 15000), conversationsOf(req),
  ]);
  await fillInbox(user, news.map(newsItem), conversations, chat);
  const alerts = (await notificationsFor(user)).filter((n) => !n.read)
    .map(({ id, kind, title, body, source, target, channel, createdAt }: any) => ({ id, kind, title, body, source, target, channel: channel ?? null, createdAt }));
  res.json({ user: user.username, call: incoming, alerts });
});

router.get("/desktop/state", async (req, res): Promise<void> => {
  const results = await Promise.allSettled([
    publicSite("/news", 60000), publicSite("/users", 30000),
    identity(req), publicSite("/chat?room=lobby&limit=100", 15000), publicSite("/ranks", 30000),
  ]);
  const newsOk = results[0]!.status === "fulfilled";
  const rawNews: any[] = newsOk ? (results[0] as PromiseFulfilledResult<any[]>).value : [];
  const rawUsers: any[] = results[1]!.status === "fulfilled" ? results[1]!.value : [];
  const user = results[2]!.status === "fulfilled" ? results[2]!.value : null;
  const chat: any[] = results[3]!.status === "fulfilled" ? results[3]!.value : [];
  const rankColor = rankColors(results[4]!.status === "fulfilled" ? results[4]!.value : []);
  const news = rawNews.map(newsItem);
  let conversations: any[] = [];
  let notifications: any[] = [];
  let rooms: any[] = [];
  let privateError: string | null = null;
  if (user) {
    adoptOldSession(req, res);
    await registerProfile(user);
    rooms = await roomsFor(user);
    try {
      conversations = await conversationsOf(req);
    } catch { privateError = "Direct messages could not be refreshed. Other features remain available."; }
    await fillInbox(user, news, conversations, chat);
    notifications = await notificationsFor(user);
  } else {
    notifications = news.slice(0, 20).map(n => ({ id: `news:${n.id}`, kind: "news", title: n.title, body: n.body.slice(0, 200), source: "news", target: n.id, createdAt: n.createdAt, read: false }));
  }
  const connected = newsOk && results[1]!.status === "fulfilled";
  const notice = !connected ? "MaxNet could not be reached. Please retry; no offline data is being presented as live."
    : results[2]!.status === "rejected" ? "Your account could not be refreshed. Please try again." : privateError;
  res.json(GetDesktopStateResponse.parse({
    connected, notice, siteUrl: SITE_URL, user: user ? { ...normalizedUser(user), online: true, rankColor: rankColor(user) } : null,
    users: rawUsers.map((one) => ({ ...normalizedUser(one), rankColor: rankColor(one) })), news, rooms, conversations, notifications,
  }));
});

// Deliberately not an unrestricted HTTP proxy. Only specific existing MaxNet features are exposed.
const readPaths = [
  /^\/social\/feed(?:\?[^#]*)?$/, /^\/social\/posts\/\d+\/comments$/, /^\/social\/profile\/[^/?#]+$/,
  /^\/forum\/threads$/, /^\/forum\/threads\/\d+$/, /^\/youtube\/sync$/,
  /^\/drawings$/, /^\/users\/[^/?#]+$/, /^\/news$/, /^\/news\/\d+\/comments$/,
  /^\/moderation\/capabilities$/, /^\/bans$/, /^\/chat-mutes$/, /^\/dms\/moderation\/reports$/, /^\/audit$/, /^\/globe$/,
];
const writePaths: Record<string, RegExp[]> = {
  POST: [/^\/social\/posts$/, /^\/social\/posts\/\d+\/(?:like|comments|repost)$/,
    /^\/social\/comments\/\d+\/(?:like|repost)$/, /^\/social\/follow\/[^/?#]+$/, /^\/forum\/threads$/,
    /^\/forum\/threads\/\d+\/(?:posts|unlock)$/, /^\/youtube\/(?:queue|sync|skip-vote)$/, /^\/drawings$/, /^\/news$/, /^\/news\/\d+\/comments$/,
    /^\/bans$/, /^\/chat-mutes$/, /^\/globe\/notes$/],
  PATCH: [/^\/auth\/(?:profile|password)$/, /^\/globe\/visibility$/, /^\/dms\/moderation\/reports\/\d+$/,
    /^\/news\/\d+$/, /^\/youtube\/queue$/, /^\/forum\/threads\/\d+\/pin$/],
  DELETE: [/^\/social\/follow\/[^/?#]+$/, /^\/youtube\/queue\/[A-Za-z0-9-]+$/, /^\/chat\/\d+$/, /^\/bans\/[^/?#]+$/, /^\/chat-mutes\/[^/?#]+$/,
    /^\/dms\/moderation\/messages\/\d+$/, /^\/globe\/notes\/\d+$/,
    /^\/news\/(?:comments\/)?\d+$/, /^\/forum\/(?:posts|threads)\/\d+$/, /^\/drawings\/\d+$/, /^\/social\/posts\/\d+$/],
};

router.get("/desktop/site", async (req, res): Promise<void> => {
  const p = GetSiteContentQueryParams.safeParse(req.query);
  if (!p.success || !readPaths.some(r => r.test(p.data.path))) throw new HttpError(400, "That site feature is not supported.");
  const { data } = await siteFetch(p.data.path, siteCookie(req));
  res.json(data);
});

router.post("/desktop/site", async (req, res): Promise<void> => {
  const p = SiteActionBody.safeParse(req.body);
  if (!p.success || !writePaths[p.data.method]?.some(r => r.test(p.data.path))) throw new HttpError(400, "That site action is not supported.");
  await requireIdentity(req);
  const { data } = await siteFetch(p.data.path, siteCookie(req), p.data.method, p.data.payload);
  // Chat and news are read through a shared cache; show this change at once.
  if (p.data.path.startsWith("/chat/")) invalidatePublicSite("/chat?");
  if (/^\/news(?:\/\d+)?$/.test(p.data.path)) {
    invalidatePublicSite("/news");
    if (p.data.method !== "POST") await updateNewsNotifications(p.data.path.slice(6), p.data.method === "DELETE" ? null : data);
  }
  res.json(data);
});

export default router;
