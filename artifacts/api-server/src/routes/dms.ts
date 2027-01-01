import { Router, type IRouter } from "express";
import {
  db, dmsTable, usersTable, dmGroupsTable, dmGroupMembersTable, dmReportsTable,
} from "@workspace/db";
import { and, eq, or, desc, isNull, sql, inArray } from "drizzle-orm";
import { requireAuth, requireAdmin } from "../lib/auth";
import { isBanned, audit } from "./social";
import { sendPushToUser } from "../lib/push";
import { expandEmojiShortcodes } from "../lib/emoji-shortcodes";
import { appStorage } from "../lib/app-storage";
import { chatMediaId, chatMediaMime, newChatMediaKey, parseChatAttachment } from "../lib/chat-attachments";
import { avatarLink, linked, sendEmbedded } from "../lib/embedded-media";
import { invitesIn, onMessageSent } from "../lib/room-invites";
import { normalizeGifUrl } from "../lib/gif-links";

const router: IRouter = Router();

onMessageSent((from, to, text, title, url) => {
  void audit("dm", "send", from, to, text);
  void sendPushToUser(to, { title, body: text, tag: `dm:${from}`, kind: "dm", url }).catch(() => {});
});

function dmsWithMediaUrl<T extends { id: number; imageObjectKey?: string | null; videoObjectKey?: string | null; imageUrl?: string | null; videoUrl?: string | null }>(row: T) {
  const { imageObjectKey, videoObjectKey, ...publicRow } = row;
  const imageId = chatMediaId("dms", imageObjectKey);
  const videoId = chatMediaId("dms", videoObjectKey);
  return {
    ...publicRow,
    imageUrl: imageId ? `/api/dms/media/${imageId}` : linked(publicRow.imageUrl, `/api/dms/embedded/${row.id}/image`),
    videoUrl: videoId ? `/api/dms/media/${videoId}` : linked(publicRow.videoUrl, `/api/dms/embedded/${row.id}/video`),
  };
}

router.get("/dms/contacts", requireAuth, async (_req, res) => {
  const contacts = await db.select({
    username: usersTable.username,
    avatarUrl: usersTable.avatarUrl,
    rank: usersTable.rank,
    isAdmin: usersTable.isAdmin,
  }).from(usersTable);
  res.json(contacts.map((one) => ({ ...one, avatarUrl: avatarLink(one.username, one.avatarUrl) })));
});

async function groupForUser(id: number, username: string) {
  const [group] = await db.select().from(dmGroupsTable).where(eq(dmGroupsTable.id, id)).limit(1);
  if (!group) return null;
  const members = await db.select({ username: dmGroupMembersTable.username })
    .from(dmGroupMembersTable).where(eq(dmGroupMembersTable.groupId, id));
  if (!members.some((member) => member.username === username)) return null;
  return { group, members: members.map((member) => member.username) };
}

async function groupSummary(id: number, username: string) {
  const access = await groupForUser(id, username);
  if (!access) return null;
  const rows = await db.select().from(dmsTable)
    .where(eq(dmsTable.groupId, id)).orderBy(desc(dmsTable.createdAt)).limit(1);
  const last = rows[0];
  const unreadRows = await db.select({ id: dmsTable.id, fromUser: dmsTable.fromUser }).from(dmsTable).where(and(
    eq(dmsTable.groupId, id), isNull(dmsTable.readAt),
  ));
  return {
    id: access.group.id,
    name: access.group.name,
    createdBy: access.group.createdBy,
    members: access.members,
    lastBody: last?.body || "",
    lastAt: (last?.createdAt as any) || access.group.createdAt,
    unread: unreadRows.filter((row) => row.fromUser !== username).length,
  };
}

router.get("/dms/groups", requireAuth, async (req, res) => {
  const me = req.session.username!;
  const memberships = await db.select({ groupId: dmGroupMembersTable.groupId })
    .from(dmGroupMembersTable).where(eq(dmGroupMembersTable.username, me));
  const groups = await Promise.all(memberships.map((membership) => groupSummary(membership.groupId, me)));
  res.json(groups.filter(Boolean));
});

router.post("/dms/groups", requireAuth, async (req, res) => {
  const me = req.session.username!;
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 80) : "";
  const requested: unknown[] = Array.isArray(req.body?.members) ? req.body.members : [];
  const requestedNames = requested
    .filter((member): member is string => typeof member === "string")
    .map((member: string) => member.trim()).filter(Boolean);
  const members: string[] = [...new Set([me, ...requestedNames])];
  if (!name) { res.status(400).json({ error: "Group name required" }); return; }
  if (members.length < 3) { res.status(400).json({ error: "Choose at least two other people" }); return; }
  if (members.length > 20) { res.status(400).json({ error: "Groups are limited to 20 people" }); return; }
  for (const member of members) {
    const [exists] = await db.select({ username: usersTable.username })
      .from(usersTable).where(eq(usersTable.username, member)).limit(1);
    if (!exists) { res.status(400).json({ error: `User not found: ${member}` }); return; }
  }
  const result = await db.transaction(async (tx) => {
    const [group] = await tx.insert(dmGroupsTable).values({ name, createdBy: me }).returning();
    await tx.insert(dmGroupMembersTable).values(members.map((username) => ({ groupId: group.id, username })));
    return group;
  });
  await audit("dm", "group-create", me, String(result.id), name);
  res.json({ id: result.id, name: result.name, createdBy: result.createdBy, members, lastBody: "", lastAt: result.createdAt, unread: 0 });
});

router.get("/dms/groups/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const access = await groupForUser(id, req.session.username!);
  if (!access) { res.status(404).json({ error: "Group not found" }); return; }
  const rows = await db.select().from(dmsTable)
    .where(eq(dmsTable.groupId, id)).orderBy(desc(dmsTable.createdAt)).limit(200);
  res.json(rows.reverse().map(dmsWithMediaUrl));
});

router.post("/dms/groups/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const me = req.session.username!;
  const access = await groupForUser(id, me);
  const body = typeof req.body?.body === "string" ? expandEmojiShortcodes(req.body.body.trim().slice(0, 1000)) : "";
  if (!access) { res.status(404).json({ error: "Group not found" }); return; }
  if (!body) { res.status(400).json({ error: "body required" }); return; }
  if (body.length > 1000) { res.status(413).json({ error: "Message too long" }); return; }
  if (await isBanned(me)) { res.status(403).json({ error: "You are banned." }); return; }
  const [row] = await db.insert(dmsTable).values({ fromUser: me, toUser: me, groupId: id, body }).returning();
  await audit("dm", "group-send", me, String(id), body.slice(0, 200));
  for (const member of access.members) {
    if (member !== me) void sendPushToUser(member, {
      title: `${me} in ${access.group.name}`, body: body.slice(0, 140), tag: `dm-group:${id}`, url: "/desktop",
      kind: "dm",
    }).catch(() => {});
  }
  res.json(row);
});

router.post("/dms/groups/:id/read", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const access = await groupForUser(id, req.session.username!);
  if (!access) { res.status(404).json({ error: "Group not found" }); return; }
  await db.update(dmsTable).set({ readAt: sql`NOW()` }).where(and(
    eq(dmsTable.groupId, id), isNull(dmsTable.readAt),
  ));
  res.json({ ok: true });
});

router.post("/dms/report", requireAuth, async (req, res) => {
  const messageId = Number(req.body?.messageId);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 500) : "";
  const me = req.session.username!;
  const [message] = await db.select().from(dmsTable).where(eq(dmsTable.id, messageId)).limit(1);
  if (!message) { res.status(404).json({ error: "Message not found" }); return; }
  let allowed = message.fromUser === me || message.toUser === me;
  if (message.groupId) allowed = !!(await groupForUser(message.groupId, me));
  if (!allowed) { res.status(403).json({ error: "You cannot report this message" }); return; }
  const [report] = await db.insert(dmReportsTable).values({ messageId, reporter: me, reason }).returning();
  await audit("dm", "report", me, String(messageId), reason);
  res.json({ ok: true, reportId: report.id });
});

router.get("/dms/moderation/messages", requireAdmin, async (_req, res) => {
  const rows = await db.select().from(dmsTable).orderBy(desc(dmsTable.createdAt)).limit(500);
  res.json(rows);
});

router.get("/dms/moderation/reports", requireAdmin, async (_req, res) => {
  const reports = await db.select().from(dmReportsTable).orderBy(desc(dmReportsTable.createdAt)).limit(500);
  const ids = reports.map((report) => report.messageId);
  const messages = ids.length ? await db.select().from(dmsTable).where(inArray(dmsTable.id, ids)) : [];
  const byId = new Map(messages.map((message) => [message.id, message]));
  res.json(reports.map((report) => ({ ...report, message: byId.get(report.messageId) || null })));
});

router.patch("/dms/moderation/reports/:id", requireAdmin, async (req, res) => {
  const status = req.body?.status;
  if (status !== "resolved" && status !== "dismissed") { res.status(400).json({ error: "Invalid report status" }); return; }
  await db.update(dmReportsTable).set({ status, reviewedAt: new Date() })
    .where(eq(dmReportsTable.id, Number(req.params.id)));
  res.json({ ok: true });
});

router.delete("/dms/moderation/messages/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const [message] = await db.select().from(dmsTable).where(eq(dmsTable.id, id)).limit(1);
  if (!message) { res.status(404).json({ error: "Message not found" }); return; }
  await db.delete(dmsTable).where(eq(dmsTable.id, id));
  await Promise.all([
    message.imageObjectKey && appStorage.delete(message.imageObjectKey, { ignoreNotFound: true }),
    message.videoObjectKey && appStorage.delete(message.videoObjectKey, { ignoreNotFound: true }),
  ].filter(Boolean));
  await audit("dm", "delete", req.session.username || "admin", `${message.fromUser}/${message.toUser}`, message.body);
  res.json({ ok: true });
});

async function mayRead(message: typeof dmsTable.$inferSelect, username: string): Promise<boolean> {
  if (!message.groupId) return message.fromUser === username || message.toUser === username;
  const [member] = await db.select({ username: dmGroupMembersTable.username }).from(dmGroupMembersTable).where(and(
    eq(dmGroupMembersTable.groupId, message.groupId), eq(dmGroupMembersTable.username, username),
  )).limit(1);
  return !!member;
}

router.get("/dms/embedded/:id/:kind", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const [message] = Number.isSafeInteger(id) && id > 0 && id < 2 ** 31 ? await db.select().from(dmsTable).where(eq(dmsTable.id, id)).limit(1) : [];
  if (!message || !(await mayRead(message, req.session.username!))) { res.status(404).end(); return; }
  sendEmbedded(req, res, req.params.kind === "video" ? message.videoUrl : message.imageUrl, false);
});

router.get("/dms/media/:id", requireAuth, async (req, res) => {
  const id = String(req.params.id || "");
  const mime = chatMediaMime(id);
  if (!mime) { res.status(404).end(); return; }
  const imageKey = chatMediaId("dms", `dms/${id}`);
  if (!imageKey) { res.status(404).end(); return; }
  let [message] = await db.select().from(dmsTable).where(eq(dmsTable.imageObjectKey, `dms/${imageKey}`)).limit(1);
  let objectKey = message?.imageObjectKey;
  if (!objectKey) {
    [message] = await db.select().from(dmsTable).where(eq(dmsTable.videoObjectKey, `dms/${imageKey}`)).limit(1);
    objectKey = message?.videoObjectKey;
  }
  if (!message || !objectKey || !(await mayRead(message, req.session.username!))) { res.status(404).end(); return; }
  res.setHeader("Content-Type", mime);
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  const stream = appStorage.downloadAsStream(objectKey);
  stream.on("error", () => { if (!res.headersSent) res.status(404).end(); else res.destroy(); });
  stream.pipe(res);
});

router.get("/dms/:other", requireAuth, async (req, res) => {
  const me = req.session.username!;
  const other = String(req.params.other);
  const rows = await db.select().from(dmsTable).where(
    or(
      and(eq(dmsTable.fromUser, me), eq(dmsTable.toUser, other)),
      and(eq(dmsTable.fromUser, other), eq(dmsTable.toUser, me)),
    )
  ).orderBy(desc(dmsTable.createdAt)).limit(200);
  const invites = await invitesIn(rows.map((row) => row.id), me);
  res.json(rows.reverse().map((row) => ({ ...dmsWithMediaUrl(row), roomInvite: invites.get(row.id) })));
});

router.post("/dms/:other", requireAuth, async (req, res) => {
  const me = req.session.username!;
  const other = String(req.params.other);
  const { body, imageUrl, videoUrl } = req.body ?? {};
  const rawBody = typeof body === "string" ? body.trim() : "";
  const imageMedia = typeof imageUrl === "string" && imageUrl.startsWith("data:") ? parseChatAttachment(imageUrl) : null;
  const videoMedia = videoUrl ? parseChatAttachment(videoUrl) : null;
  if (!rawBody && !imageUrl && !videoUrl) { res.status(400).json({ error: "body or media required" }); return; }
  if (imageUrl && videoUrl) { res.status(400).json({ error: "Send one attachment at a time." }); return; }
  if (rawBody.length > 1000) { res.status(413).json({ error: "Message too long" }); return; }
  if (imageUrl && typeof imageUrl === "string" && imageUrl.startsWith("data:") && imageMedia?.kind !== "image") {
    res.status(400).json({ error: "Attach a supported image or GIF up to 3 MiB." }); return;
  }
  if (videoUrl && videoMedia?.kind !== "video") {
    res.status(400).json({ error: "Attach an MP4 or WebM video up to 6 MiB." }); return;
  }
  let normalizedImageUrl: string | null = null;
  if (imageUrl) {
    if (imageMedia?.kind !== "image") normalizedImageUrl = await normalizeGifUrl(imageUrl);
    if (!imageMedia && !normalizedImageUrl) { res.status(400).json({ error: "Choose an image attachment or valid GIF URL." }); return; }
  }
  if (await isBanned(me)) { res.status(403).json({ error: "You are banned." }); return; }
  const [person] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.username, other)).limit(1);
  if (!person) { res.status(404).json({ error: "User not found" }); return; }
  const trimmed = expandEmojiShortcodes(rawBody);
  let imageObjectKey: string | null = null;
  let videoObjectKey: string | null = null;
  let storedImageUrl = normalizedImageUrl;
  let storedVideoUrl: string | null = null;
  let row: typeof dmsTable.$inferSelect;
  try {
    if (imageMedia?.kind === "image") {
      const stored = newChatMediaKey("dms", imageMedia.mime);
      const uploaded = await appStorage.uploadFromBytes(stored.key, imageMedia.bytes, { compress: false });
      if (!uploaded.ok) throw new Error("DM image storage is unavailable.");
      imageObjectKey = stored.key;
      storedImageUrl = `/api/dms/media/${stored.id}`;
    }
    if (videoMedia?.kind === "video") {
      const stored = newChatMediaKey("dms", videoMedia.mime);
      const uploaded = await appStorage.uploadFromBytes(stored.key, videoMedia.bytes, { compress: false });
      if (!uploaded.ok) throw new Error("DM video storage is unavailable.");
      videoObjectKey = stored.key;
      storedVideoUrl = `/api/dms/media/${stored.id}`;
    }
    [row] = await db.insert(dmsTable).values({
      fromUser: me, toUser: other, body: trimmed, imageUrl: storedImageUrl, videoUrl: storedVideoUrl,
      imageObjectKey, videoObjectKey,
    }).returning();
  } catch {
    if (imageObjectKey) await appStorage.delete(imageObjectKey, { ignoreNotFound: true });
    if (videoObjectKey) await appStorage.delete(videoObjectKey, { ignoreNotFound: true });
    res.status(503).json({ error: "The direct message could not be saved. Please try again." });
    return;
  }
  await audit("dm", "send", me, other, trimmed.slice(0, 200) + (storedImageUrl ? " [image]" : "") + (storedVideoUrl ? " [video]" : ""));
  // Fire a browser push to the recipient so they're alerted even if the
  // site tab is closed. Best-effort — failures here never block the send.
  void sendPushToUser(other, {
    title: `New message from ${me}`,
    body: (trimmed || (storedImageUrl ? "Sent an image or GIF" : "Sent a video")).slice(0, 140),
    tag: `dm:${me}`,
    kind: "dm",
    url: "/desktop",
  }).catch(() => {});
  res.json(row);
});

// Mark every incoming DM from `other` as read. Called by the client whenever
// it opens or polls a conversation that is currently visible — that way the
// inbox unread badge and the taskbar notification dot clear immediately
// instead of piling up forever.
router.post("/dms/:other/read", requireAuth, async (req, res) => {
  const me = req.session.username!;
  const other = String(req.params.other);
  await db.update(dmsTable)
    .set({ readAt: sql`NOW()` })
    .where(and(
      eq(dmsTable.toUser, me),
      eq(dmsTable.fromUser, other),
      isNull(dmsTable.readAt),
    ));
  res.json({ ok: true });
});

router.get("/dms", requireAuth, async (req, res) => {
  const me = req.session.username!;
  const rows = await db.select().from(dmsTable).where(and(
    or(eq(dmsTable.fromUser, me), eq(dmsTable.toUser, me)),
    isNull(dmsTable.groupId),
  )).orderBy(desc(dmsTable.createdAt)).limit(500);
  const partners = new Map<string, { partner: string; lastBody: string; lastAt: string; unread: number }>();
  for (const r of rows) {
    const partner = r.fromUser === me ? r.toUser : r.fromUser;
    if (!partners.has(partner)) {
      partners.set(partner, { partner, lastBody: r.body, lastAt: r.createdAt as any, unread: 0 });
    }
    if (r.toUser === me && !r.readAt) partners.get(partner)!.unread++;
  }
  res.json([...partners.values()]);
});

export default router;
