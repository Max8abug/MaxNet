// Run through run-rename-tests.mjs, which supplies a disposable database.
import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { pool, storageJournalPool } from "@workspace/db";
import app from "../src/app";
import { ensureCompanionSchema } from "../src/companion/schema";
import { ensureSchema } from "../src/lib/ensure-schema";
import { SOURCES, activeSources, scan } from "../src/lib/moderation-watch";

const server = app.listen(0, "127.0.0.1");
let base = "";
const cookies: Record<string, string> = { guest: "" };
async function send(who: string, method: string, route: string, body?: unknown) {
  const response = await fetch(base + route, { method, headers: { "Content-Type": "application/json", Cookie: cookies[who]! }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, json: (() => { try { return JSON.parse(text); } catch { return null; } })(), type: response.headers.get("content-type"), cookies: response.headers.getSetCookie() };
}
async function enter(who: string, action = "login") {
  const result = await send("guest", "POST", `/auth/${action}`, { username: who, password: "disposable-password" });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  cookies[who] = result.cookies.map((line) => line.split(";")[0]).join("; ");
}
const run = async () => assert.deepEqual((await scan()).failed, []);
const flags = async (query = "") => (await send("boss", "GET", `/moderation/panel/flags${query}`)).json as any[];
const one = async (sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows[0];
const PNG = "data:image/png;base64,iVBORw0KGgo=";
let said = 0;
/** Different each time, so it does not also count as repeating. */
const die = () => `kill yourself ${++said}`;

before(async () => {
  await ensureSchema();
  if (!server.listening) await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  await enter("boss", "signup");
  await pool.query("UPDATE users SET is_admin = true WHERE username = 'boss'");
  await enter("boss");
  for (const who of ["ann", "bob", "mod"]) await enter(who, "signup");
  await pool.query(`INSERT INTO ranks (name, permissions) VALUES ('staff', '["ban","deleteMessages"]')`);
  await pool.query("UPDATE users SET rank = 'staff' WHERE username = 'mod'");
});
after(async () => {
  server.close();
  await pool.end();
  await storageJournalPool.end().catch(() => {});
});

test("only administrators can use it, not even staff", async () => {
  for (const who of ["guest", "ann", "mod"]) {
    for (const path of ["summary", "flags", "feed", "people", "picture/drawing/1"]) assert.equal((await send(who, "GET", `/moderation/panel/${path}`)).status, 403, `${who} ${path}`);
    assert.equal((await send(who, "POST", "/moderation/panel/review", { flag: 1, status: "dismissed" })).status, 403);
    assert.equal((await send(who, "DELETE", "/moderation/content/bio/1")).status, 403);
  }
});

test("works before Social exists, then every kind of post is flagged and can be removed", async () => {
  await run();
  assert.ok(!(await activeSources()).some(([key]) => key === "room"));
  await ensureCompanionSchema();
  const ann = (await one("SELECT id FROM users WHERE username = 'ann'")).id;
  await pool.query("INSERT INTO chat_messages (author, body) VALUES ('ann', $1)", [die()]);
  const { id: thread } = await one("INSERT INTO forum_threads (title, author) VALUES ($1, 'ann') RETURNING id", [die()]);
  await pool.query("INSERT INTO forum_posts (thread_id, author, body, image_url) VALUES ($1, 'ann', $2, $3)", [thread, die(), PNG]);
  const { id: post } = await one("INSERT INTO social_posts (author, body) VALUES ('ann', $1) RETURNING id", [die()]);
  await pool.query("INSERT INTO social_post_comments (post_id, author, body) VALUES ($1, 'ann', $2)", [post, die()]);
  await pool.query("INSERT INTO news_comments (news_post_id, author, body) VALUES (1, 'ann', $1)", [die()]);
  await pool.query("INSERT INTO guestbook_entries (author, body) VALUES ('boss', $1)", [die()]);
  await pool.query("INSERT INTO polls (question, creator, options) VALUES ('Well?', 'ann', $1)", [JSON.stringify([{ id: 0, label: "ok" }, { id: 1, label: die() }])]);
  await pool.query("INSERT INTO tracks (uploader, title, data_url) VALUES ('ann', $1, 'data:audio/mpeg;base64,AA==')", [die()]);
  await pool.query("INSERT INTO cafe_chat (author, body) VALUES ('ann', $1)", [die()]);
  await pool.query("INSERT INTO hidden_posts (kind, name, body) VALUES ('pin', 'anonymous', $1)", [die()]);
  await pool.query("INSERT INTO globe_notes (user_id, place, lat, lon, city, country, body) VALUES ($1, '1,1', 1, 1, 'Town', 'XX', $2)", [ann, die()]);
  await pool.query("INSERT INTO user_pages (username, data_url, elements) VALUES ('ann', $1, $2)", [PNG, JSON.stringify([{ type: "text", text: die() }, { type: "image", src: PNG }])]);
  await pool.query("UPDATE users SET bio = $1 WHERE id = $2", [die(), ann]);
  await pool.query("INSERT INTO dms (from_user, to_user, body) VALUES ('ann', 'bob', $1), ('ann', 'bob', 'our secret plan')", [die()]);
  await pool.query("INSERT INTO companion_rooms (id, name, owner_id, owner) VALUES ('r', 'Den', $1, 'ann')", [ann]);
  await pool.query("INSERT INTO companion_channels (id, room_id, name, kind) VALUES ('c', 'r', 'general', 'text')");
  await pool.query("INSERT INTO companion_messages (channel_id, author_id, author, body) VALUES ('c', $1, 'ann', $2)", [ann, die()]);
  await run();
  await run(); // reading everything twice adds nothing

  const open = await flags();
  assert.deepEqual(open.map((flag) => flag.source).sort(), Object.keys(SOURCES).filter((key) => !["drawing", "username"].includes(key)).sort());
  assert.ok(open.every((flag) => flag.severity === 3 && flag.reasons[0].rule === "encourage" && flag.remove));
  const guestbook = open.find((flag) => flag.source === "guestbook");
  assert.equal(guestbook.unverified, true); // signed with the administrator's name by a visitor
  assert.equal(open.find((flag) => flag.source === "room").place, "Den #general");
  assert.equal((await send("boss", "GET", "/moderation/panel/summary")).json.urgent, open.length);

  const feed = (await send("boss", "GET", "/moderation/panel/feed")).json;
  assert.ok(feed.items.length >= 12);
  assert.ok(!feed.items.some((item: any) => ["dm", "room", "bio"].includes(item.source)), "private messages are not listed");
  const picture = feed.items.find((item: any) => item.source === "forum").picture;
  assert.equal((await send("boss", "GET", picture.slice(4))).type, "image/png");
  assert.equal((await send("boss", "GET", "/moderation/panel/feed?source=chat")).json.items.length, 1);
  assert.ok((await send("boss", "GET", "/moderation/panel/feed?author=ann")).json.items.every((item: any) => item.author === "ann"));

  const chat = async (source: string) => {
    const { id } = open.find((flag) => flag.source === source);
    return (await send("boss", "GET", `/moderation/panel/flags/${id}/chat`)).json;
  };
  const secret = await chat("dm");
  assert.deepEqual(secret.items.map((item: any) => [item.body === "our secret plan", item.flagged]), [[false, true], [true, false]]);
  await chat("dm");
  assert.equal((await one("SELECT count(*)::int AS n FROM chat_audit_log WHERE action = 'read-private-chat'")).n, 1);
  for (const source of ["chat", "forum", "room", "cafe", "hidden", "comment", "news", "thread", "network"]) assert.equal((await chat(source)).items.length, 1, source);
  assert.equal((await chat("bio")).error, "There is no chat to show for this flag.");
  assert.equal((await send("mod", "GET", `/moderation/panel/flags/${open[0].id}/chat`)).status, 403);

  // The topic goes last, because removing it takes its replies along.
  for (const flag of open.sort((a, b) => Number(["thread", "network"].includes(a.source)) - Number(["thread", "network"].includes(b.source)))) {
    assert.equal((await send("boss", "DELETE", flag.remove)).status, 200, flag.source);
    assert.equal((await send("boss", "POST", "/moderation/panel/review", { source: flag.source, itemId: flag.itemId, status: "removed" })).json.closed, 1);
  }
  await run();
  assert.deepEqual(await flags(), []);
  assert.equal((await one("SELECT bio FROM users WHERE id = $1", [ann])).bio, "");
  assert.equal((await one("SELECT count(*)::int AS n FROM dms")).n, 1);
  const done = await flags("?status=reviewed");
  assert.ok(done.length === open.length && done.every((flag) => flag.reviewedBy === "boss" && flag.status === "removed"));
});

test("a dismissed text stays dismissed, but a changed one is looked at again", async () => {
  await pool.query("UPDATE users SET bio = 'call me 555-123-4567' WHERE username = 'bob'");
  await run();
  const [flag] = await flags();
  assert.equal(flag.reasons[0].match, "555-123-4567");
  await send("boss", "POST", "/moderation/panel/review", { flag: flag.id, status: "dismissed" });
  await run();
  assert.deepEqual(await flags(), []);
  await pool.query("UPDATE users SET bio = 'nobody likes you' WHERE username = 'bob'");
  await run();
  assert.equal((await flags())[0].source, "bio");
  await send("boss", "POST", "/moderation/panel/review", { flag: flag.id, status: "open" });
  assert.equal((await flags()).length, 2);
  for (const { id } of await flags()) await send("boss", "POST", "/moderation/panel/review", { flag: id, status: "handled" });
  assert.equal((await send("boss", "POST", "/moderation/panel/review", { flag: 99999, status: "handled" })).status, 404);
  assert.equal((await send("boss", "POST", "/moderation/panel/review", { status: "handled" })).status, 400);
});

test("a reported message shows who said what, and settles both ways", async () => {
  const { id } = await one("SELECT id FROM dms LIMIT 1");
  assert.equal((await send("bob", "POST", "/dms/report", { messageId: id, reason: "creepy" })).status, 200);
  await run();
  const [flag] = await flags();
  assert.equal(flag.reasons[0].match, "bob: creepy");
  assert.equal(flag.body, "our secret plan");
  await send("boss", "POST", "/moderation/panel/review", { flag: flag.id, status: "handled" });
  assert.equal((await one("SELECT status FROM dm_reports")).status, "resolved");
  await send("ann", "POST", "/dms/report", { messageId: id });
  await run();
  const [again] = (await send("boss", "GET", "/dms/moderation/reports")).json;
  await send("boss", "PATCH", `/dms/moderation/reports/${again.id}`, { status: "dismissed" });
  await run();
  assert.deepEqual(await flags(), []);
});

test("what accounts do: flooding, repeating, mass messages, blocked words and new accounts after a ban", async () => {
  await pool.query("INSERT INTO chat_messages (author, body) SELECT 'bob', 'line ' || n FROM generate_series(1, 25) n");
  await pool.query("INSERT INTO chat_messages (author, body) SELECT 'ann', 'Buy my hat' FROM generate_series(1, 6)");
  await pool.query("INSERT INTO chat_messages (author, body) SELECT 'boss', 'admin line' FROM generate_series(1, 30)");
  await pool.query("INSERT INTO dms (from_user, to_user, body) SELECT 'mod', 'user' || n, 'hi ' || n FROM generate_series(1, 9) n");
  await pool.query("INSERT INTO chat_audit_log (area, action, actor, body) SELECT 'chat', 'blocked-word', 'mod', 'banana' FROM generate_series(1, 3)");
  await pool.query("INSERT INTO user_ips (username, ip) VALUES ('gone', '9.9.9.9')");
  await pool.query("INSERT INTO banned_users (username, banned_by) VALUES ('gone', 'boss')");
  await enter("fresh", "signup");
  await pool.query("INSERT INTO user_ips (username, ip) VALUES ('fresh', '9.9.9.9'), ('ann', '9.9.9.9')");
  await run();
  await run();
  const found = (await flags()).map((flag) => `${flag.author} ${flag.reasons[0].rule}`).sort();
  assert.deepEqual(found, ["ann repeat", "bob flood", "fresh evasion", "mod attempts", "mod massdm"]);
  const people = (await send("boss", "GET", "/moderation/panel/people")).json;
  assert.equal(people[0].username, "mod");
  assert.equal(people[0].flags, 2);
  assert.equal((await send("boss", "GET", "/moderation/panel/people?find=%25")).json.length, 0);
});

test("a long chat can be read in both directions, even after the flagged message is gone, and stays within one conversation", async () => {
  await pool.query("INSERT INTO dms (from_user, to_user, body) SELECT CASE n % 2 WHEN 0 THEN 'x1' ELSE 'x2' END, CASE n % 2 WHEN 0 THEN 'x2' ELSE 'x1' END, CASE n WHEN 100 THEN 'kys' ELSE 'm' || n END FROM generate_series(1, 200) n");
  await pool.query("INSERT INTO dms (from_user, to_user, body) VALUES ('x1', 'x3', 'elsewhere')");
  await run();
  const flag = (await flags()).find((row) => row.author === "x1" && row.source === "dm");
  assert.equal(flag.hasChat, true);
  const read = async (query = "") => (await send("boss", "GET", `/moderation/panel/flags/${flag.id}/chat${query}`)).json;
  for (const gone of [false, true]) {
    if (gone) await send("boss", "DELETE", flag.remove);
    let chat = await read();
    assert.equal(chat.items.some((item: any) => item.flagged), !gone);
    const all = [...chat.items];
    while (chat.older) { chat = await read(`?before=${all[0].id}`); all.unshift(...chat.items); }
    chat = { newer: true };
    while (chat.newer) { chat = await read(`?after=${all.at(-1).id}`); all.push(...chat.items); }
    assert.deepEqual(all.map((item) => item.body), Array.from({ length: 200 }, (_, n) => n === 99 ? "kys" : `m${n + 1}`).filter((body) => !gone || body !== "kys"));
  }
});

test("a rename carries flags along, and old reviewed text is wiped", async () => {
  assert.equal((await send("boss", "PATCH", "/users/bob/credentials", { username: "robert" })).status, 200);
  assert.ok((await flags()).some((flag) => flag.author === "robert"));
  await pool.query("UPDATE moderation_flags SET reviewed_at = now() - interval '40 days' WHERE status <> 'open'");
  await run();
  assert.equal((await one("SELECT count(*)::int AS n FROM moderation_flags WHERE status <> 'open' AND body <> ''")).n, 0);
});
