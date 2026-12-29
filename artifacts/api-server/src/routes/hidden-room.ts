import { createHmac, randomBytes } from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { db, hiddenPostsTable } from "@workspace/db";
import { and, desc, eq, notInArray } from "drizzle-orm";
import { getUserPermissions } from "./ranks";
import { audit, isBanned, isChatMuted, requireDeleteMessages } from "./social";
import { findBlockedPhrase, getBlockedPhrases } from "../lib/content-filter";
import { getDeviceStatus, getDeviceToken } from "../lib/device-tracking";
import { getClientIp, isIpBanned } from "../lib/ip-tracking";
import { limitKey } from "../lib/login-limit";

// The room behind the smashed monitor. Posts are anonymous: nothing saved here
// or in the audit log says who wrote them, not even for administrators.
const router: IRouter = Router();
type Kind = "chat" | "pin";
const MAX_LENGTH: Record<Kind, number> = { chat: 300, pin: 240 };
const SHOWN: Record<Kind, number> = { chat: 80, pin: 120 };
const CHAT_KEPT = 200; // older lines are deleted
const MINUTE = 60_000;

// A visitor keeps one alias for the day. The secret exists only in memory, so
// an alias cannot be traced back to a browser later.
const secret = randomBytes(32);
function aliasFor(req: Request): string {
  const day = new Date().toISOString().slice(0, 10);
  return "anon_" + createHmac("sha256", secret).update(`${day}:${getDeviceToken(req) ?? getClientIp(req)}`).digest("hex").slice(0, 5);
}

const recent = new Map<string, number[]>();
/** Seconds to wait, or 0 when allowed (and counted). */
function waitFor(key: string, max: number, windowMs: number, now = Date.now()): number {
  if (recent.size > 5_000) for (const [k, times] of recent) if (now - times.at(-1)! > 60 * MINUTE) recent.delete(k);
  const times = (recent.get(key) ?? []).filter((time) => now - time < windowMs);
  if (times.length >= max) return Math.ceil((times[0]! + windowMs - now) / 1000);
  recent.set(key, [...times, now]);
  return 0;
}

const seen = new Map<string, number>();
function countPresent(alias: string): number {
  const now = Date.now();
  seen.set(alias, now);
  for (const [name, time] of seen) if (now - time > 15_000) seen.delete(name);
  return seen.size;
}

async function refusal(req: Request): Promise<string | null> {
  if (req.session.isAdmin) return null;
  const username = req.session.username;
  const [banned, muted, ip, device] = await Promise.all([
    username ? isBanned(username) : false, username ? isChatMuted(username) : false,
    isIpBanned(getClientIp(req)), getDeviceStatus(req),
  ]);
  if (banned || ip || device) return "You are banned.";
  return muted ? "You are muted." : null;
}

const parseKind = (value: unknown): Kind | null => (value === "chat" || value === "pin" ? value : null);

// The little door under the pinboard. The code is checked here, so it is not in
// the page, and the room behind only opens for a session that got it right.
const DOOR_CODE = "2465";

router.get("/hidden-room/door", (req, res) => {
  res.set("Cache-Control", "no-store").json({ open: !!req.session.doorOpen });
});

router.post("/hidden-room/door", (req, res) => {
  const wait = waitFor(`door:${limitKey(getClientIp(req))}`, 10, 5 * MINUTE);
  if (wait) { res.status(429).json({ error: `Locked out. Wait ${wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait}s`}.` }); return; }
  if (req.body?.code !== DOOR_CODE) { res.status(403).json({ error: "Wrong code." }); return; }
  req.session.doorOpen = true;
  res.json({ open: true });
});

router.get("/hidden-room/:kind", async (req, res) => {
  const kind = parseKind(req.params.kind);
  if (!kind) { res.status(404).json({ error: "not found" }); return; }
  const alias = aliasFor(req);
  const posts = await db.select().from(hiddenPostsTable).where(eq(hiddenPostsTable.kind, kind))
    .orderBy(desc(hiddenPostsTable.id)).limit(SHOWN[kind]);
  const canDelete = !!req.session.userId
    && (!!req.session.isAdmin || (await getUserPermissions(req.session.username)).includes("deleteMessages"));
  res.set("Cache-Control", "no-store").json({
    alias, canDelete,
    ...(kind === "chat" ? { present: countPresent(alias), posts: posts.reverse() } : { posts }),
  });
});

router.post("/hidden-room/:kind", async (req, res) => {
  const kind = parseKind(req.params.kind);
  if (!kind) { res.status(404).json({ error: "not found" }); return; }
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  if (!body) { res.status(400).json({ error: "Write something first." }); return; }
  if (body.length > MAX_LENGTH[kind]) { res.status(413).json({ error: `Keep it under ${MAX_LENGTH[kind]} characters.` }); return; }
  const signed = kind === "pin" && typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 24) : "";

  const refused = await refusal(req);
  if (refused) { res.status(403).json({ error: refused }); return; }
  const blocked = await getBlockedPhrases("chat");
  if (findBlockedPhrase(body, blocked) || findBlockedPhrase(signed, blocked)) {
    res.status(400).json({ error: "That contains a blocked word or phrase." });
    return;
  }
  // The address limit also covers visitors who throw away their cookies.
  const alias = aliasFor(req);
  const address = limitKey(getClientIp(req));
  const wait = kind === "chat"
    ? waitFor(`chat:${alias}`, 1, 2_000) || waitFor(`chat:${address}`, 30, MINUTE)
    : waitFor(`pin:${alias}`, 1, 20_000) || waitFor(`pin:${address}`, 8, 60 * MINUTE);
  if (wait) {
    res.status(429).json({ error: `Wait ${wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait}s`} before posting again.` });
    return;
  }

  const [post] = await db.insert(hiddenPostsTable).values({ kind, body, name: kind === "chat" ? alias : signed || "anonymous" }).returning();
  if (kind === "chat") {
    const kept = db.select({ id: hiddenPostsTable.id }).from(hiddenPostsTable)
      .where(eq(hiddenPostsTable.kind, "chat")).orderBy(desc(hiddenPostsTable.id)).limit(CHAT_KEPT);
    await db.delete(hiddenPostsTable).where(and(eq(hiddenPostsTable.kind, "chat"), notInArray(hiddenPostsTable.id, kept)));
  }
  res.json(post);
});

router.delete("/hidden-room/:id", requireDeleteMessages, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id)) { res.status(400).json({ error: "bad id" }); return; }
  const [post] = await db.delete(hiddenPostsTable).where(eq(hiddenPostsTable.id, id)).returning();
  if (!post) { res.status(404).json({ error: "not found" }); return; }
  await audit("hidden-room", "delete", req.session.username || "admin", post.name, post.body);
  res.json({ ok: true });
});

export default router;
