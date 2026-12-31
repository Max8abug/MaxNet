import { Router, type IRouter } from "express";
import { db, pool, socialCommentLikesTable, socialCommentRepostsTable, socialPostCommentsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { appStorage } from "../lib/app-storage";
import { requireAdmin } from "../lib/auth";
import { addressProblem } from "../lib/ip-tracking";
import { homeIp } from "../lib/places";
import { RULES } from "../lib/moderation-rules";
import { SOURCES, activeSources, getLastScan, type Item } from "../lib/moderation-watch";
import { audit } from "./social";

// The administrators' moderation page. Removing a post normally goes through
// that post's own route; only kinds that had none are handled here.
const router: IRouter = Router();
router.use("/moderation/panel", requireAdmin, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use("/moderation/content", requireAdmin);

const idOf = (value: unknown) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 && id < 2 ** 31 ? id : null; };
const removal = (key: string, id: number, author: string) =>
  SOURCES[key]?.remove?.replace("{id}", String(id)).replace("{author}", encodeURIComponent(author)) ?? null;

router.get("/moderation/panel/summary", async (_req, res) => {
  const day = new Date(Date.now() - 86_400_000);
  const posts = (await activeSources()).filter(([, source]) => !source.unlisted)
    .map(([, source]) => `SELECT at FROM (${source.query}) q WHERE at > $1`).join(" UNION ALL ");
  const [open, people, recent] = await Promise.all([
    pool.query("SELECT count(*)::int AS open, count(*) FILTER (WHERE severity = 3)::int AS urgent FROM moderation_flags WHERE status = 'open'"),
    pool.query("SELECT count(*) FILTER (WHERE last_seen > $1)::int AS online, count(*) FILTER (WHERE created_at > $2)::int AS joined FROM users", [new Date(Date.now() - 300_000), day]),
    pool.query(`SELECT count(*)::int AS posts FROM (${posts}) r`, [day]),
  ]);
  const last = getLastScan();
  res.json({ ...open.rows[0], ...people.rows[0], ...recent.rows[0], checkedAt: last?.at ?? null, failed: last?.failed ?? [], addresses: addressProblem(await homeIp()) });
});

router.get("/moderation/panel/flags", async (req, res) => {
  const open = req.query.status !== "reviewed";
  const author = typeof req.query.author === "string" ? req.query.author : null;
  const { rows } = await pool.query(`SELECT f.id, f.source, f.item_id AS "itemId", f.author, f.place, f.chat IS NOT NULL AS "hasChat", f.body, f.reasons, f.severity, f.status,
      f.created_at AS "createdAt", f.reviewed_at AS "reviewedAt", f.reviewed_by AS "reviewedBy",
      EXISTS (SELECT 1 FROM banned_users b WHERE b.username = f.author) AS banned, EXISTS (SELECT 1 FROM chat_mutes m WHERE m.username = f.author) AS muted
    FROM moderation_flags f WHERE ($2::text IS NOT NULL OR (f.status = 'open') = $1) AND ($2::text IS NULL OR f.author = $2)
    ORDER BY ${open && !author ? "f.severity DESC, f.id DESC" : "COALESCE(f.reviewed_at, f.created_at) DESC"} LIMIT 200`, [open, author]);
  res.json(rows.map((row) => ({
    ...row, label: SOURCES[row.source]?.label ?? "Account activity", unverified: !!SOURCES[row.source]?.unverified, private: !!SOURCES[row.source]?.private,
    reasons: row.reasons.map((reason: { rule: keyof typeof RULES; match: string }) => ({ ...reason, label: RULES[reason.rule]?.label ?? reason.rule })),
    remove: removal(row.source, row.itemId, row.author),
  })));
});

// Closes one flag, or with "removed" every open flag about that item.
router.post("/moderation/panel/review", async (req, res) => {
  const { status, source } = req.body ?? {};
  const flagId = idOf(req.body?.flag), itemId = idOf(req.body?.itemId);
  if (!["dismissed", "handled", "removed", "open"].includes(status) || !(flagId || (typeof source === "string" && itemId))) {
    res.status(400).json({ error: "Choose a flag and what to do with it." }); return;
  }
  const { rows } = await pool.query(`UPDATE moderation_flags f SET status = $1, reviewed_by = $2, reviewed_at = CASE WHEN $1 = 'open' THEN NULL ELSE now() END
    WHERE f.id = $3 OR ($1 = 'removed' AND f.status = 'open' AND (f.source, f.item_id) IN (
      SELECT source, item_id FROM moderation_flags WHERE id = $3 AND source <> 'account' UNION ALL SELECT $4::text, $5::int))
    RETURNING source, version, author`, [status, status === "open" ? null : req.session.username, flagId, typeof source === "string" ? source : null, itemId]);
  if (flagId && !rows.length) { res.status(404).json({ error: "That flag no longer exists." }); return; }
  const reports = rows.filter((row) => row.source === "dm" && row.version.startsWith("report:")).map((row) => Number(row.version.slice(7)));
  if (reports.length) await pool.query("UPDATE dm_reports SET status = $1, reviewed_at = CASE WHEN $1 = 'open' THEN NULL ELSE now() END WHERE id = ANY($2)",
    [status === "open" ? "open" : status === "dismissed" ? "dismissed" : "resolved", reports]);
  if (flagId) await audit("moderation", status === "open" ? "reopen-flag" : `flag-${status}`, req.session.username!, rows[0].author, SOURCES[rows[0].source]?.label ?? "Account activity");
  res.json({ ok: true, closed: rows.length });
});

const opened = new Map<string, number>();
// The conversation a flagged message is part of, a page at a time and oldest
// first. A private one can only be reached through a flag, and doing so is logged.
router.get("/moderation/panel/flags/:id/chat", async (req, res) => {
  const { rows: [found] } = await pool.query("SELECT id, source, item_id, author, place, chat FROM moderation_flags WHERE id = $1", [idOf(req.params.id)]);
  const source = found && SOURCES[found.source];
  if (!source || found.chat === null) { res.status(404).json({ error: "There is no chat to show for this flag." }); return; }
  // A renamed account is in the message itself, if that is still there.
  const { rows: [live] } = await pool.query(`SELECT chat FROM (${source.query}) q WHERE id = $1`, [found.item_id]);
  const chat = live?.chat ?? found.chat, key = source.replies ?? found.source, from = SOURCES[key]!;
  if (source.private) {
    const who = `${req.session.userId}:${found.id}`, now = Date.now();
    for (const [name, time] of opened) if (now - time > 600_000) opened.delete(name);
    if (!opened.has(who)) await audit("moderation", "read-private-chat", req.session.username!, found.author, `${source.label} ${found.place}`);
    opened.set(who, now);
  }
  const LIMIT = 40;
  const page = async (condition: string, order: "ASC" | "DESC", id: number) => {
    const { rows } = await pool.query<Item>(`SELECT * FROM (${from.query}) q WHERE chat = $1 AND id ${condition} $2 ORDER BY id ${order} LIMIT ${LIMIT + 1}`, [chat, id]);
    const items = rows.slice(0, LIMIT);
    return { items: order === "DESC" ? items.reverse() : items, more: rows.length > LIMIT };
  };
  const before = idOf(req.query.before), after = idOf(req.query.after);
  const none = { items: [] as Item[], more: false };
  // Something that starts a conversation is shown with its first replies.
  const middle = source.replies ? 0 : found.item_id;
  const older = after || source.replies && !before ? none : await page(before ? "<" : "<=", "DESC", before ?? middle);
  const newer = before ? none : await page(">", "ASC", after ?? middle);
  res.json({
    older: older.more, newer: newer.more,
    items: [...older.items, ...newer.items].map((row) => ({
      id: row.id, source: key, author: row.author, body: row.body.slice(0, 5000), at: row.at, unverified: !!from.unverified, remove: removal(key, row.id, row.author),
      picture: row.picture === "data" ? `/api/moderation/panel/picture/${key}/${row.id}` : row.picture, flagged: !source.replies && row.id === found.item_id,
    })),
  });
});

// Recent posts, newest first. Private messages are never listed.
router.get("/moderation/panel/feed", async (req, res) => {
  const before = typeof req.query.before === "string" ? new Date(req.query.before) : new Date(Date.now() + 60_000);
  if (Number.isNaN(before.getTime())) { res.status(400).json({ error: "bad date" }); return; }
  const wanted = typeof req.query.source === "string" ? req.query.source : "", author = typeof req.query.author === "string" ? req.query.author : "";
  const listed = (await activeSources()).filter(([key, source]) => !source.unlisted && (!wanted || key === wanted) && !(author && source.unverified));
  const LIMIT = 40;
  const lists = await Promise.all(listed.map(async ([key, source]) => {
    const { rows } = await pool.query<Item>(`SELECT * FROM (${source.query}) q WHERE at < $1 ${author ? "AND author = $2" : ""} ORDER BY at DESC LIMIT ${LIMIT}`, author ? [before, author] : [before]);
    return rows.map((row) => ({
      ...row, body: row.body.slice(0, 2000), source: key, label: source.label, unverified: !!source.unverified, remove: removal(key, row.id, row.author),
      picture: row.picture === "data" ? `/api/moderation/panel/picture/${key}/${row.id}` : row.picture,
    }));
  }));
  const items = lists.flat().sort((a, b) => +b.at - +a.at);
  res.json({ items: items.slice(0, LIMIT), more: items.length > LIMIT || lists.some((list) => list.length === LIMIT),
    sources: (await activeSources()).filter(([, source]) => !source.unlisted).map(([key, { label }]) => ({ key, label })) });
});

router.get("/moderation/panel/picture/:source/:id", async (req, res) => {
  const query = Object.hasOwn(SOURCES, String(req.params.source)) ? SOURCES[String(req.params.source)]!.picture : undefined, id = idOf(req.params.id);
  const { rows } = query && id ? await pool.query(query, [id]) : { rows: [] };
  // Only pictures that cannot carry scripts.
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/s.exec(String(Object.values(rows[0] ?? {})[0] ?? ""));
  if (!match) { res.status(404).end(); return; }
  res.set({ "Content-Type": match[1]!, "X-Content-Type-Options": "nosniff" }).send(Buffer.from(match[2]!, "base64"));
});

router.get("/moderation/panel/people", async (req, res) => {
  const find = typeof req.query.find === "string" ? req.query.find.trim().slice(0, 64).replace(/[\\%_]/g, "\\$&") : "";
  const { rows } = await pool.query(`SELECT u.id, u.username, u.is_admin AS "isAdmin", u.rank, u.bio, u.created_at AS "createdAt", u.last_seen AS "lastSeen",
      b.reason AS "banReason", b.username IS NOT NULL AS banned, m.username IS NOT NULL AS muted,
      (SELECT count(*)::int FROM moderation_flags f WHERE f.author = u.username AND f.status = 'open' AND f.source NOT IN ('guestbook', 'hidden')) AS flags
    FROM users u LEFT JOIN banned_users b ON b.username = u.username LEFT JOIN chat_mutes m ON m.username = u.username
    WHERE u.username ILIKE '%' || $1 || '%' ORDER BY flags DESC, u.last_seen DESC LIMIT 60`, [find]);
  res.json(rows);
});

router.delete("/moderation/content/:kind/:id", async (req, res) => {
  const id = idOf(req.params.id), kind = req.params.kind, actor = req.session.username!;
  if (!id) { res.status(400).json({ error: "bad id" }); return; }
  let gone: { author: string; body: string } | undefined;
  if (kind === "comment") {
    // Replies stay, as they do when their author's account is deleted.
    gone = await db.transaction(async (tx) => {
      const [row] = await tx.delete(socialPostCommentsTable).where(eq(socialPostCommentsTable.id, id)).returning();
      if (!row) return undefined;
      await tx.update(socialPostCommentsTable).set({ parentCommentId: row.parentCommentId }).where(eq(socialPostCommentsTable.parentCommentId, id));
      await tx.delete(socialCommentLikesTable).where(eq(socialCommentLikesTable.commentId, id));
      await tx.delete(socialCommentRepostsTable).where(eq(socialCommentRepostsTable.commentId, id));
      return row;
    });
  } else if (kind === "cafe") {
    gone = (await pool.query("DELETE FROM cafe_chat WHERE id = $1 RETURNING author, body", [id])).rows[0];
  } else if (kind === "bio") {
    gone = (await pool.query("UPDATE users u SET bio = '' FROM users old WHERE u.id = $1 AND old.id = u.id AND old.bio <> '' RETURNING u.username AS author, old.bio AS body", [id])).rows[0];
  } else if (kind === "room" && (await activeSources()).some(([key]) => key === "room")) {
    const { rows: [row] } = await pool.query("DELETE FROM companion_messages WHERE id = $1 RETURNING author, body, media_object_key", [id]);
    if (row) {
      await pool.query("DELETE FROM companion_notifications WHERE id = $1", [`room:${id}`]);
      if (row.media_object_key) await appStorage.delete(row.media_object_key, { ignoreNotFound: true });
    }
    gone = row;
  }
  if (!gone) { res.status(404).json({ error: "That is already gone." }); return; }
  await audit(SOURCES[kind]?.label ?? kind, "delete", actor, gone.author, gone.body);
  res.json({ ok: true });
});

export default router;
