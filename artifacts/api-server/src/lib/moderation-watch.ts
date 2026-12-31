import { createHash } from "node:crypto";
import { pool } from "@workspace/db";
import { LOCAL } from "./client-address";
import { getBlockedPhrases } from "./content-filter";
import { logger } from "./logger";
import { checkText, severityOf, type Match, type Rule } from "./moderation-rules";

export interface Source {
  label: string;
  /** Rows of id, author, body, at, place, chat (which conversation) and picture (an address, or "data" for one stored in the row). */
  query: string;
  /** The source that holds the replies, for something that starts a conversation. */
  replies?: string;
  /** DELETE this under /api to take an item down. */
  remove?: string;
  /** SQL that returns a stored picture as a data: address. */
  picture?: string;
  /** Text can change after posting, so all of it is compared each time. */
  editable?: boolean;
  /** Only shown to administrators once something in it is flagged or reported. */
  private?: boolean;
  /** Left out of the list of recent posts. */
  unlisted?: boolean;
  /** The name is not an account, or was typed in by a visitor who may be lying. */
  unverified?: boolean;
  companion?: boolean;
}

const select = (table: string, fields: { author?: string; body?: string; at?: string; place?: string; chat?: string; picture?: string }, id = "id") =>
  `SELECT ${id} AS id, ${fields.author ?? "author"} AS author, ${fields.body ?? "body"} AS body, ${fields.at ?? "created_at"} AS at,
   ${fields.place ?? "''"} AS place, ${fields.chat ?? "NULL::text"} AS chat, ${fields.picture ?? "NULL::text"} AS picture FROM ${table}`;
const PICTURE = "CASE WHEN image_url LIKE 'data:%' THEN 'data' WHEN image_url LIKE 'http%' THEN image_url END";

// Anywhere new that people can write belongs here, or the moderation page will not see it.
export const SOURCES: Record<string, Source> = {
  chat: { label: "Chatroom", remove: "/chat/{id}", picture: "SELECT image_url FROM chat_messages WHERE id = $1",
    query: select("chat_messages", { place: "room", chat: "room", body: "body || CASE WHEN COALESCE(video_object_key, video_url) IS NULL THEN '' ELSE ' [video attached]' END",
      picture: `COALESCE('/api/chat/media/' || split_part(image_object_key, '/', 2), ${PICTURE})` }) },
  thread: { label: "Forum topic", remove: "/forum/threads/{id}", replies: "forum", query: select("forum_threads", { body: "title", chat: "id::text" }) },
  forum: { label: "Forum reply", remove: "/forum/posts/{id}", picture: "SELECT image_url FROM forum_posts WHERE id = $1",
    query: select("forum_posts p LEFT JOIN forum_threads t ON t.id = p.thread_id",
      { author: "p.author", at: "p.created_at", place: "COALESCE(t.title, '')", chat: "p.thread_id::text", picture: PICTURE }, "p.id") },
  network: { label: "Network post", remove: "/social/posts/{id}", replies: "comment",
    query: select("social_posts", { chat: "id::text", body: "body || CASE WHEN COALESCE(media_object_key, external_media_url) IS NULL OR media_type LIKE 'image/%' THEN '' ELSE ' [attachment]' END",
      picture: "CASE WHEN media_type LIKE 'image/%' THEN COALESCE(external_media_url, '/api/social/media/' || id) END" }) },
  comment: { label: "Network comment", remove: "/moderation/content/comment/{id}", query: select("social_post_comments", { chat: "post_id::text" }) },
  news: { label: "News comment", remove: "/news/comments/{id}", query: select("news_comments", { chat: "news_post_id::text" }) },
  guestbook: { label: "Guestbook", remove: "/guestbook/{id}", unverified: true, query: select("guestbook_entries", {}) },
  drawing: { label: "Drawing", remove: "/drawings/{id}", picture: "SELECT data_url FROM drawings WHERE id = $1",
    query: select("drawings", { body: "''", picture: "'data'" }) },
  poll: { label: "Poll", remove: "/polls/{id}",
    query: select("polls", { author: "creator", body: "question || COALESCE((SELECT string_agg(' / ' || (o ->> 'label'), '') FROM jsonb_array_elements(CASE jsonb_typeof(options) WHEN 'array' THEN options ELSE '[]' END) o), '')" }) },
  track: { label: "Song title", remove: "/music/{id}", query: select("tracks", { author: "uploader", body: "title" }) },
  cafe: { label: "Cafe chat", remove: "/moderation/content/cafe/{id}", query: select("cafe_chat", { chat: "'cafe'" }) },
  hidden: { label: "Hidden room", remove: "/hidden-room/{id}", unverified: true,
    query: select("hidden_posts", { author: "name", chat: "kind", place: "CASE kind WHEN 'pin' THEN 'pinboard' ELSE 'chat' END" }) },
  globe: { label: "Globe note", remove: "/globe/notes/{id}", editable: true,
    query: select("globe_notes n JOIN users u ON u.id = n.user_id", { author: "u.username", at: "n.created_at", place: "city" }, "n.id") },
  page: { label: "Personal page", remove: "/userpages/{author}", editable: true,
    query: select("user_pages p JOIN users u ON u.username = p.username", { author: "u.username", at: "p.updated_at",
      body: "COALESCE((SELECT string_agg(e ->> 'text', ' ') FROM jsonb_array_elements(CASE jsonb_typeof(p.elements) WHEN 'array' THEN p.elements ELSE '[]' END) e), '')" }, "u.id") },
  username: { label: "Username", editable: true, unlisted: true, query: select("users", { author: "username", body: "username" }) },
  bio: { label: "Profile bio", remove: "/moderation/content/bio/{id}", editable: true, unlisted: true, query: select("users", { author: "username", body: "bio" }) },
  dm: { label: "Direct message", remove: "/dms/moderation/messages/{id}", private: true, unlisted: true,
    query: select("dms", { author: "from_user", place: "CASE WHEN group_id IS NULL THEN 'to ' || to_user ELSE 'group chat' END",
      chat: "CASE WHEN group_id IS NULL THEN LEAST(from_user, to_user) || chr(10) || GREATEST(from_user, to_user) ELSE 'group ' || group_id END",
      body: "body || CASE WHEN COALESCE(image_object_key, image_url, video_object_key, video_url) IS NULL THEN '' ELSE ' [attachment]' END" }) },
  room: { label: "Social room", remove: "/moderation/content/room/{id}", private: true, unlisted: true, companion: true,
    query: select("companion_messages m JOIN companion_channels c ON c.id = m.channel_id JOIN companion_rooms r ON r.id = c.room_id",
      { author: "m.author", at: "m.created_at AT TIME ZONE 'UTC'", place: "r.name || ' #' || c.name", chat: "c.id",
        body: "m.body || CASE WHEN COALESCE(media_object_key, media_external_url) IS NULL THEN '' ELSE ' [attachment]' END" }, "m.id") },
};

export interface Item { id: number; author: string; body: string; at: Date; place: string; chat: string | null; picture: string | null }

let companionReady = false;
/** The sources this installation has. Social's tables exist only where Social is hosted. */
export async function activeSources(): Promise<[string, Source][]> {
  companionReady ||= !!(await pool.query("SELECT to_regclass('public.companion_messages') AS found")).rows[0].found;
  return Object.entries(SOURCES).filter(([, source]) => !source.companion || companionReady);
}

const versionOf = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

interface NewFlag { source: string; itemId: number; version: string; author: string; place?: string; chat?: string | null; body: string; reasons: Match[] }
async function flag({ source, itemId, version, author, place = "", chat = null, body, reasons }: NewFlag) {
  await pool.query(`INSERT INTO moderation_flags (source, item_id, version, author, place, body, reasons, severity, chat)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (source, item_id, version) DO NOTHING`,
  [source, itemId, version, author, place, body.slice(0, 2000), JSON.stringify(reasons), severityOf(reasons), chat]);
}

const BATCH = 500;
const BACKLOG = 2000; // how much of what is already there the first run reads
const read = new Map<string, string>(); // editable text already checked, by source and id

async function scanSource(key: string, source: Source, admins: Set<string>, blocked: Record<"text" | "username", string[]>) {
  const check = async (item: Item) => {
    if (!source.unverified && admins.has(item.author)) return;
    const reasons = checkText(item.body, key === "username" ? blocked.username : blocked.text);
    if (reasons.length) await flag({ source: key, itemId: item.id, version: versionOf(item.body), author: item.author, place: item.place, chat: item.chat, body: item.body, reasons });
  };
  if (source.editable) {
    const { rows } = await pool.query<Item>(source.query);
    for (const item of rows) {
      const version = versionOf(item.body);
      if (read.get(`${key}:${item.id}`) === version) continue;
      await check(item);
      read.set(`${key}:${item.id}`, version);
    }
    return;
  }
  const { rows: [saved] } = await pool.query("SELECT last_id FROM moderation_cursors WHERE source = $1", [key]);
  const { rows: [{ top }] } = await pool.query(`SELECT COALESCE(max(id), 0)::int AS top FROM (${source.query}) q`);
  // Restoring a backup can take the numbering back.
  let last = Math.min(saved?.last_id ?? Math.max(0, top - BACKLOG), top);
  for (;;) {
    // Posts saved at the same moment can appear out of order, so look back a little.
    const { rows } = await pool.query<Item>(`SELECT * FROM (${source.query}) q WHERE id > $1 ORDER BY id LIMIT ${BATCH}`, [Math.max(0, last - 20)]);
    for (const item of rows) await check(item);
    const next = Math.max(last, rows.at(-1)?.id ?? 0);
    if (next !== saved?.last_id) await pool.query(`INSERT INTO moderation_cursors (source, last_id) VALUES ($1,$2)
      ON CONFLICT (source) DO UPDATE SET last_id = excluded.last_id`, [key, next]);
    if (rows.length < BATCH) return;
    last = next;
  }
}

/** Flags about what an account is doing, rather than about one post. At most one per rule and hour. */
async function flagAccounts(rule: Rule, rows: { author: string; body: string }[], admins: Set<string>, once?: (row: any) => string) {
  const hour = new Date().toISOString().slice(0, 13);
  for (const row of rows) {
    if (admins.has(row.author)) continue;
    const { rows: [user] } = await pool.query("SELECT id FROM users WHERE username = $1", [row.author]);
    if (user) await flag({ source: "account", itemId: user.id, version: `${rule}:${once?.(row) ?? hour}`, author: row.author, body: row.body, reasons: [{ rule, match: "" }] });
  }
}

async function scanBehaviour(sources: [string, Source][], admins: Set<string>) {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  const recent = sources.filter(([, source]) => !source.unverified && !source.editable)
    .map(([, source]) => `SELECT author, body, at FROM (${source.query}) q WHERE at > $1`).join(" UNION ALL ");
  const flood = await pool.query(`SELECT author, count(*) || ' posts in one minute' AS body FROM (${recent}) r GROUP BY author HAVING count(*) >= 20`, [ago(1)]);
  await flagAccounts("flood", flood.rows, admins);
  const repeat = await pool.query(`SELECT author, 'Sent ' || count(*) || ' times in five minutes: ' || left(min(body), 300) AS body FROM (${recent}) r
    WHERE length(body) > 3 GROUP BY author, lower(body) HAVING count(*) >= 5`, [ago(5)]);
  await flagAccounts("repeat", repeat.rows, admins);
  const many = await pool.query(`SELECT from_user AS author, 'Messaged ' || count(DISTINCT to_user) || ' different people in ten minutes' AS body FROM dms
    WHERE created_at > $1 AND group_id IS NULL GROUP BY from_user HAVING count(DISTINCT to_user) >= 8`, [ago(10)]);
  await flagAccounts("massdm", many.rows, admins);
  const tries = await pool.query(`SELECT actor AS author, 'Stopped ' || count(*) || ' times in an hour, for example: ' || left(max(body), 300) AS body FROM chat_audit_log
    WHERE action = 'blocked-word' AND created_at > $1 GROUP BY actor HAVING count(*) >= 3`, [ago(60)]);
  await flagAccounts("attempts", tries.rows, admins);
  // Addresses many people share, such as a school's, say nothing about one person.
  const evasion = await pool.query(`SELECT u.username AS author, min(b.username) AS banned, 'Made after ' || min(b.username) || ' was banned, from the same internet address' AS body
    FROM banned_users b JOIN user_ips theirs ON theirs.username = b.username
    JOIN user_ips mine ON mine.ip = theirs.ip AND mine.username <> b.username
    JOIN users u ON u.username = mine.username AND u.created_at > b.created_at
    WHERE mine.ip !~* $1 AND NOT EXISTS (SELECT 1 FROM banned_users x WHERE x.username = u.username)
      AND (SELECT count(DISTINCT username) FROM user_ips s WHERE s.ip = mine.ip) <= 6
    GROUP BY u.username`, [LOCAL.source]);
  await flagAccounts("evasion", evasion.rows, admins, (row) => versionOf(row.banned));
}

/** Direct messages people reported. Reviewing one here also settles the report, and the other way round. */
async function scanReports() {
  const { rows } = await pool.query(`SELECT r.id AS report, r.reporter, r.reason, d.id, d.author, d.body, d.place, d.chat
    FROM dm_reports r JOIN (${SOURCES.dm!.query}) d ON d.id = r.message_id WHERE r.status = 'open'
    AND NOT EXISTS (SELECT 1 FROM moderation_flags f WHERE f.source = 'dm' AND f.item_id = r.message_id AND f.version = 'report:' || r.id)`);
  for (const row of rows) {
    await flag({ source: "dm", itemId: row.id, version: `report:${row.report}`, author: row.author, place: row.place, chat: row.chat, body: row.body,
      reasons: [{ rule: "reported", match: `${row.reporter}${row.reason ? `: ${row.reason}` : ""}`.slice(0, 500) }, ...checkText(row.body)] });
  }
  await pool.query(`UPDATE moderation_flags f SET status = CASE r.status WHEN 'dismissed' THEN 'dismissed' ELSE 'handled' END, reviewed_at = now()
    FROM dm_reports r WHERE f.status = 'open' AND f.source = 'dm' AND f.version = 'report:' || r.id AND r.status <> 'open'`);
}

/** One pass over everything new. */
export async function scan() {
  const sources = await activeSources();
  const [admins, chat, forum, username] = await Promise.all([
    pool.query("SELECT username FROM users WHERE is_admin"), getBlockedPhrases("chat"), getBlockedPhrases("forum"), getBlockedPhrases("username"),
  ]);
  const names = new Set<string>(admins.rows.map((row) => row.username));
  const steps: [string, () => Promise<unknown>][] = [
    ...sources.map(([key, source]): [string, () => Promise<unknown>] => [key, () => scanSource(key, source, names, { text: [...chat, ...forum], username })]),
    ["behaviour", () => scanBehaviour(sources, names)],
    ["reports", scanReports],
    ["tidy", () => pool.query("UPDATE moderation_flags SET body = '', reasons = '[]', chat = NULL WHERE status <> 'open' AND body <> '' AND reviewed_at < $1", [new Date(Date.now() - 30 * 86_400_000)])],
  ];
  const failed: string[] = [];
  for (const [name, step] of steps) {
    // One unreadable table must not hide the rest.
    try { await step(); } catch (err) { failed.push(name); logger.error({ err, source: name }, "Moderation scan failed"); }
  }
  lastScan = { at: new Date(), failed };
  return lastScan;
}
let lastScan: { at: Date; failed: string[] } | null = null;
export const getLastScan = () => lastScan;

export function startModerationWatch() {
  const run = async () => {
    try { await scan(); } catch (err) { logger.error({ err }, "Moderation scan failed"); }
    setTimeout(run, 15_000).unref();
  };
  void run();
}
