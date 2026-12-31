// Run through run-rename-tests.mjs, which supplies a disposable database.
import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { pool, storageJournalPool } from "@workspace/db";
import app from "../src/app";
import { ensureSchema } from "../src/lib/ensure-schema";
import { locate } from "../src/lib/places";

const PASSWORD = "disposable-password";
// Public addresses whose cities are far apart, and one that is private.
const FROM = { california: "8.8.8.8", berlin: "141.20.1.1", sydney: "129.78.5.8", v6: "2a00:1450:4001:81b::200e", nowhere: "203.0.113.9" };
const server = app.listen(0, "127.0.0.1");
let base = "";
const cookies: Record<string, string> = { guest: "" };

async function send(who: string, method: string, route: string, body?: unknown, ip = FROM.california) {
  const response = await fetch(base + route, {
    method, headers: { "Content-Type": "application/json", Cookie: cookies[who]!, "X-Forwarded-For": ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, json: await response.json() as any, cookies: response.headers.getSetCookie() };
}
async function enter(who: string, ip: string, action = "login") {
  const result = await send("guest", "POST", `/auth/${action}`, { username: who, password: PASSWORD }, ip);
  assert.equal(result.status, 200, JSON.stringify(result.json));
  cookies[who] = result.cookies.map((line) => line.split(";")[0]).join("; ");
  // The address is saved just after the reply.
  for (let i = 0; i < 100; i++) {
    if ((await pool.query("SELECT 1 FROM user_ips WHERE username = $1 AND ip = $2 AND hits > 1", [who, ip])).rowCount) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("the sign-in was not recorded");
}
const globe = async (who = "guest", ip?: string) => (await send(who, "GET", "/globe", undefined, ip)).json;
const people = async (key: string) => (await globe()).places.find((place: any) => place.key === key)?.people ?? 0;
let california: any, berlin: any;

before(async () => {
  await ensureSchema();
  if (!server.listening) await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  [california, berlin] = [await locate(FROM.california), await locate(FROM.berlin)];
  await enter("boss", FROM.berlin, "signup");
  await pool.query("UPDATE users SET is_admin = true WHERE username = 'boss'");
  await enter("boss", FROM.berlin);
  await enter("ann", FROM.california, "signup");
  await enter("bob", FROM.california, "signup");
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await pool.end();
  await storageJournalPool.end();
});

test("addresses give the main city of their area", async () => {
  assert.equal(california.country, "US");
  assert(Math.hypot(california.lat - 37.4, california.lon + 122.1) < 1.5, JSON.stringify(california));
  assert.equal(berlin.city, "Berlin");
  assert.equal((await locate(FROM.sydney))?.city, "Sydney");
  assert.equal((await locate(FROM.v6))?.country, "DE");
  assert.equal(await locate(FROM.nowhere), null);
  for (const odd of ["", "unknown", "0.0.0.0", "::", "255.255.255.255", "ffff:ffff:ffff::1"]) assert.equal(await locate(odd), null, odd);
});

test("dots count people and never give names or addresses", async () => {
  await enter("ann", FROM.california);
  const seen = await globe();
  assert.equal(await people(california.key), 2);
  assert.equal(await people(berlin.key), 1);
  assert.equal(seen.me, null);
  const text = JSON.stringify(seen);
  for (const secret of ["ann", "bob", "boss", ...Object.values(FROM)]) assert(!text.includes(secret), secret);
});

test("a note goes only where its author has been", async () => {
  assert.equal((await send("guest", "POST", "/globe/notes", { place: california.key, body: "hi" })).status, 401);
  assert.equal((await send("ann", "POST", "/globe/notes", { place: berlin.key, body: "hi" })).status, 400);
  assert.equal((await send("ann", "POST", "/globe/notes", { place: california.key, body: "  " })).status, 400);
  assert.equal((await send("ann", "POST", "/globe/notes", { place: california.key, body: "x".repeat(141) })).status, 413);
  assert.equal((await send("ann", "POST", "/globe/notes", { place: california.key, body: "first" })).status, 200);
  assert.equal((await send("ann", "POST", "/globe/notes", { place: california.key, body: "second" })).status, 200);
  const { notes } = await globe();
  assert.deepEqual(notes.map((note: any) => [note.author, note.body, note.place]), [["ann", "second", california.key]]);
  // Being somewhere new is enough, without signing in again there.
  const { me } = await globe("ann", FROM.berlin);
  assert.deepEqual([me.here, me.places.map((place: any) => place.key)], [berlin.key, [berlin.key, california.key]]);
  assert.equal((await send("ann", "POST", "/globe/notes", { place: berlin.key, body: "travelling" }, FROM.berlin)).status, 200);
  assert.equal(await people(berlin.key), 2);
});

test("hiding removes a person's dots and notes until they return", async () => {
  assert.equal((await send("ann", "PATCH", "/globe/visibility", { visible: false })).status, 200);
  assert.equal((await globe()).notes.length, 0);
  assert.equal(await people(california.key), 1);
  assert.equal((await send("ann", "POST", "/globe/notes", { place: california.key, body: "hi" })).status, 409);
  await send("ann", "PATCH", "/globe/visibility", { visible: true });
  assert.equal((await globe()).notes.length, 2);
});

test("notes follow bans, mutes, removal and deleted accounts", async () => {
  await pool.query("INSERT INTO chat_mutes (username, muted_by) VALUES ('bob', 'boss')");
  assert.equal((await send("bob", "POST", "/globe/notes", { place: california.key, body: "hi" })).status, 403);
  await pool.query("DELETE FROM chat_mutes");
  assert.equal((await send("bob", "POST", "/globe/notes", { place: california.key, body: "bob here" })).status, 200);

  const mine = (await globe()).notes.find((note: any) => note.author === "ann" && note.place === california.key);
  assert.equal((await send("bob", "DELETE", `/globe/notes/${mine.id}`)).status, 403);
  assert.equal((await send("ann", "DELETE", `/globe/notes/${mine.id}`)).status, 200);
  const other = (await globe()).notes.find((note: any) => note.author === "ann");
  assert.equal((await send("boss", "DELETE", `/globe/notes/${other.id}`)).status, 200);
  assert.equal((await pool.query("SELECT 1 FROM chat_audit_log WHERE area = 'globe' AND target = 'ann'")).rowCount, 1);

  await pool.query("INSERT INTO banned_users (username, banned_by) VALUES ('bob', 'boss')");
  assert.equal((await globe()).notes.length, 0);
  assert.equal(await people(california.key), 2); // ann, and boss, who has used the site from here
  await pool.query("DELETE FROM banned_users");
  assert.equal((await globe()).notes[0].author, "bob");
  await pool.query("DELETE FROM users WHERE username = 'bob'");
  assert.equal((await globe()).notes.length, 0);
  assert.equal(await people(california.key), 2);
});
const placesOf = async (who: string) => (await pool.query("SELECT ip FROM user_ips WHERE username = $1 ORDER BY id", [who])).rows.map((row) => row.ip);
const settle = async (done: () => Promise<boolean>) => { for (let i = 0; i < 100 && !await done(); i++) await new Promise((resolve) => setTimeout(resolve, 20)); };
test("using any part of the site counts, not only signing in", async () => {
  await enter("cat", FROM.california, "signup");
  await send("cat", "GET", "/guestbook", undefined, FROM.sydney);
  await settle(async () => (await placesOf("cat")).length > 1);
  await send("cat", "GET", "/guestbook", undefined, FROM.sydney);
  await enter("cat", FROM.california);
  assert.deepEqual(await placesOf("cat"), [FROM.california, FROM.sydney]); // each address once
  assert.equal(await people((await locate(FROM.sydney))!.key), 1);
});
test("a second proxy on this machine does not hide visitors, and nobody can pretend to be elsewhere", async () => {
  await enter("dan", FROM.berlin, "signup");
  const here = async (chain: string) => (await globe("dan", chain)).me.here;
  assert.equal(await here(`${FROM.berlin}, 127.0.0.1`), berlin.key);
  assert.equal(await here(`${FROM.berlin}, ::ffff:127.0.0.1`), berlin.key);
  assert.equal(await here(`${FROM.california}, ${FROM.berlin}`), berlin.key);
  assert.equal(await here(`${FROM.california}, ${FROM.berlin}, 127.0.0.1`), berlin.key);
  assert.equal(await here(`${FROM.california}, 192.168.1.1`), null); // a router, not a proxy: do not believe what comes before it
});
test("private addresses put nobody on the globe and cannot be banned", async () => {
  await enter("eve", "192.168.1.1", "signup");
  const before = JSON.stringify((await globe()).places);
  await pool.query("DELETE FROM user_ips WHERE username = 'eve'");
  assert.equal(JSON.stringify((await globe()).places), before);
  await enter("eve", "192.168.1.1");
  assert.equal((await send("boss", "POST", "/ip-bans", { ip: "192.168.1.1" })).status, 400);
  assert.equal((await send("boss", "POST", "/users/eve/ban-everything")).json.bannedIps, 0);
  await pool.query("INSERT INTO ip_bans (ip) VALUES ('192.168.1.1')"); // from before they were refused
  await enter("ann", "192.168.1.1");
  await pool.query("DELETE FROM ip_bans");
  assert.equal((await send("boss", "GET", "/moderation/panel/summary")).json.addresses, null); // real addresses do arrive here
});
