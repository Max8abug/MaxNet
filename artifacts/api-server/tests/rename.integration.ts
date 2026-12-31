// Run through run-rename-tests.mjs, which supplies a disposable database.
import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import * as schema from "@workspace/db";
import { pool, storageJournalPool } from "@workspace/db";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import app from "../src/app";
import { ensureSchema } from "../src/lib/ensure-schema";
import { ensureCompanionSchema } from "../src/companion/schema";

const PASSWORD = "disposable-password";
const server = app.listen(0, "127.0.0.1");
let base = "";

before(async () => {
  await ensureSchema();
  await ensureCompanionSchema();
  await pool.query(`INSERT INTO ranks (name, permissions) VALUES ('member', '["dm","createHtmlPage"]')`);
  if (!server.listening) await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await pool.end();
  await storageJournalPool.end();
});

const rows = async (sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows;

/** One browser, with its own cookies. */
class Browser {
  private jar = new Map<string, string>();
  async send(method: string, route: string, body?: unknown) {
    const response = await fetch(base + route, {
      method,
      headers: { "Content-Type": "application/json", Cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      this.jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    return { status: response.status, body: await response.json() as any };
  }
  async ok(method: string, route: string, body?: unknown) {
    const result = await this.send(method, route, body);
    assert.equal(result.status, 200, `${method} ${route}: ${JSON.stringify(result.body)}`);
    return result.body;
  }
  rename(username: string) { return this.send("PATCH", "/auth/username", { currentPassword: PASSWORD, username }); }
}
async function signUp(username: string) {
  const browser = new Browser();
  await browser.ok("POST", "/auth/signup", { username, password: PASSWORD });
  await pool.query("UPDATE users SET rank = 'member' WHERE username = $1", [username]);
  return browser;
}
async function logIn(username: string) {
  const browser = new Browser();
  await browser.ok("POST", "/auth/login", { username, password: PASSWORD });
  return browser;
}
const signUpStatus = async (username: string) =>
  (await new Browser().send("POST", "/auth/signup", { username, password: PASSWORD })).status;
const bodies = (messages: any[]) => messages.map((message) => message.body);

test("direct messages follow the renamed user", async () => {
  const alice = await signUp("alice");
  const bob = await signUp("bob");
  await alice.ok("POST", "/dms/bob", { body: "secret from alice" });
  await bob.ok("POST", "/dms/alice", { body: "secret from bob" });
  await signUp("carol");
  const group = await alice.ok("POST", "/dms/groups", { name: "Trio", members: ["bob", "carol"] });
  assert.equal((await alice.rename("alice2")).status, 200);

  assert.deepEqual(bodies(await alice.ok("GET", "/dms/bob")), ["secret from alice", "secret from bob"]);
  assert.deepEqual((await alice.ok("GET", "/dms/groups")).map((g: any) => g.id), [group.id]);
  assert.deepEqual((await bob.ok("GET", "/dms")).map((d: any) => d.partner), ["alice2"]);
  await bob.ok("POST", "/dms/alice2", { body: "still here" });
  assert.equal((await alice.ok("GET", "/dms/bob")).length, 3);
});

test("nobody else can take a freed name and read its messages", async () => {
  const dana = await signUp("dana");
  const erin = await signUp("erin");
  await dana.ok("POST", "/dms/erin", { body: "private to erin" });
  assert.equal((await dana.rename("dana2")).status, 200);

  const stranger = new Browser();
  const signup = await stranger.send("POST", "/auth/signup", { username: "dana", password: PASSWORD });
  const read = await stranger.send("GET", "/dms/erin");
  assert.deepEqual(signup.status === 200 ? bodies(read.body) : [], [], "a stranger who signed up as dana read her messages");
  assert.equal(signup.status, 409);
  assert.equal(read.status, 401);

  const mallory = await signUp("mallory");
  assert.equal((await mallory.rename("dana")).status, 409);
  const owner = await signUp("Max8abug");
  assert.equal((await owner.send("PATCH", "/users/mallory/credentials", { username: "dana" })).status, 409);
  assert.deepEqual(await rows("SELECT 1 FROM users WHERE username = 'dana'"), []);

  // The person who gave it up may have it back, and it then protects the other name.
  assert.equal((await dana.rename("dana")).status, 200);
  assert.deepEqual(bodies(await dana.ok("GET", "/dms/erin")), ["private to erin"]);
  assert.equal(await signUpStatus("dana2"), 409);
});

test("a freed name cannot be claimed while the rename is running", async () => {
  for (let i = 0; i < 8; i++) {
    const user = await signUp(`racer${i}`);
    const [rename, ...signups] = await Promise.all([
      user.rename(`racer${i}-new`), signUpStatus(`racer${i}`), signUpStatus(`racer${i}`), signUpStatus(`racer${i}`),
    ]);
    assert.equal(rename.status, 200);
    assert.deepEqual(signups, [409, 409, 409]);
  }
  // Two renames of one account at once: one wins and no name is left half moved.
  const user = await signUp("twice");
  const results = await Promise.all([user.rename("twice-a"), user.rename("twice-b")]);
  assert(results.some((r) => r.status === 200));
  const [row] = await rows("SELECT username FROM users WHERE username LIKE 'twice%'");
  assert.equal((await user.ok("GET", "/auth/me")).user.username, row.username);
  assert.equal(await signUpStatus("twice"), 409);
});

test("other live sessions act under the new name", async () => {
  const phone = await signUp("frank");
  await signUp("gina");
  const laptop = await logIn("frank");
  const [{ count }] = await rows(`SELECT count(*)::int FROM "session" WHERE sess->>'username' = 'frank'`);
  assert.equal(count, 2);
  await phone.ok("POST", "/dms/gina", { body: "before" });
  assert.equal((await phone.rename("frank2")).status, 200);

  assert.deepEqual(bodies(await laptop.ok("GET", "/dms/gina")), ["before"]);
  await laptop.ok("POST", "/dms/gina", { body: "from the laptop" });
  assert.deepEqual(await rows("SELECT DISTINCT from_user FROM dms WHERE to_user = 'gina'"), [{ from_user: "frank2" }]);
  assert.deepEqual(await rows(`SELECT 1 FROM "session" WHERE sess->>'username' = 'frank'`), []);

  // An admin's rename reaches the person's sessions too.
  const owner = await logIn("Max8abug");
  await owner.ok("PATCH", "/users/frank2/credentials", { username: "frank3" });
  await phone.ok("POST", "/dms/gina", { body: "after the admin" });
  assert.deepEqual(await rows("SELECT DISTINCT from_user FROM dms WHERE to_user = 'gina'"), [{ from_user: "frank3" }]);
  assert.equal(await signUpStatus("frank2"), 409);

  // A deleted account has no name left to act under.
  await owner.ok("DELETE", "/users/frank3", {});
  assert.equal((await laptop.send("GET", "/dms/gina")).status, 401);
});

// Text columns that hold a username, recognised by name so that a new one is
// covered by this test (and fails it) without anyone remembering to add it.
const NAMED = /user|author|actor|owner|creator|_by$|uploader|recipient|reporter|follow|winner/;
const NOT_NAMES = new Set(["push_subscriptions.user_agent"]);
// Every JSON column has been looked at. These hold usernames...
const JSON_NAMES: Record<string, (name: string) => unknown> = {
  "drawings.votes": (n) => ({ [n]: 1, other: -1 }),
  "polls.votes": (n) => ({ [n]: 2, other: 0 }),
  "user_pages.votes": (n) => ({ [n]: true, other: true }),
  "youtube_sync.skip_votes": (n) => ({ [n]: "skip", other: "keep" }),
  "youtube_sync.queue": (n) => [{ id: "1", addedBy: "other" }, { id: "2", addedBy: n }],
  "chess_lobbies.chat": (n) => [{ author: n, body: "hi" }, { author: "other", body: "yo" }],
  "blackjack_tables.state": (n) => ({ phase: "playing", players: [{ username: "other", bet: 10 }, { username: n, bet: 10 }] }),
};
// ...and these do not.
const JSON_OTHER = new Set([
  "moderation_flags.reasons", // why a flag was raised, including who reported it at the time
 
  "users.notification_preferences", "users.cafe_avatar", "ranks.permissions", "maxos_sync_codes.payload", "music_playlists.track_ids",
  "polls.options", "chess_lobbies.moves", "user_pages.elements", "cafe_presence.avatar", "news_posts.images", "session.sess",
  "site_settings.custom_buttons", "site_settings.archived_features", "site_settings.game_port_approvals", "site_settings.game_port_icons",
  "site_settings.username_blocked_phrases", "site_settings.chat_blocked_phrases", "site_settings.forum_blocked_phrases",
  "personal_youtube_playlists.tracks", "companion_voice_signals.payload",
]);
// The log is history and says who had which name; retired_usernames is the list of old names.
const KEEPS_OLD_NAME = ["chat_audit_log", "retired_usernames"];

test("every username column moves, including bans and companion rooms", async () => {
  const OLD = "zz-old-name", NEW = "zz-new-name";
  const user = await signUp(OLD);
  const [{ id }] = await rows("SELECT id FROM users WHERE username = $1", [OLD]);
  const tables = Object.values(schema).filter((value) => value instanceof PgTable).map((table) => getTableConfig(table as PgTable));
  const parents = ["companion_rooms", "companion_channels", "companion_members"];
  tables.sort((a, b) => Number(parents.includes(b.name)) - Number(parents.includes(a.name)) || parents.indexOf(a.name) - parents.indexOf(b.name));
  const seeded = new Map<string, string[]>();
  for (const table of tables) {
    if (["users", "session", ...KEEPS_OLD_NAME].includes(table.name)) continue;
    const values: Record<string, unknown> = {};
    const named: string[] = [];
    for (const column of table.columns) {
      const key = `${table.name}.${column.name}`;
      if (column.dataType === "json") {
        assert(key in JSON_NAMES || JSON_OTHER.has(key), `${key} is new: does it hold usernames?`);
        if (key in JSON_NAMES) { values[column.name] = JSON.stringify(JSON_NAMES[key](OLD)); named.push(column.name); }
        else if (column.notNull && !column.hasDefault) values[column.name] = "{}";
      } else if (column.dataType === "string" && NAMED.test(column.name) && !NOT_NAMES.has(key)) {
        values[column.name] = OLD;
        named.push(column.name);
      } else if (column.notNull && !column.hasDefault) {
        values[column.name] = /(^|_)(user|owner|author)_id$/.test(column.name) ? id
          : column.dataType === "number" ? 1 : column.dataType === "date" ? new Date() : column.name === "day" ? "2026-01-02" : "value";
      }
    }
    if (!named.length && !table.name.startsWith("companion_")) continue;
    if (table.name === "planner_entries") values.kind = "note";
    // Someone else's inbox entry and read marker for a conversation with this user.
    if (table.name === "companion_notifications") {
      Object.assign(values, { user_id: 999, source: "dm", target: OLD, id: `dm:${OLD}:2026`, title: `${OLD} sent you a message` });
      named.push("target", "id", "title");
    }
    if (table.name === "companion_reads") { Object.assign(values, { user_id: 999, scope: `dm:${OLD}` }); named.push("scope"); }
    const columns = Object.keys(values);
    await pool.query(`DELETE FROM "${table.name}" WHERE "${table.name}"::text LIKE '%${OLD}%'`);
    await pool.query(`INSERT INTO "${table.name}" (${columns.map((c) => `"${c}"`)}) VALUES (${columns.map((_, i) => `$${i + 1}`)})`, Object.values(values));
    if (named.length) seeded.set(table.name, named);
  }
  for (const name of ["dms", "hosted_sites", "hosted_site_files", "social_follows", "companion_members", "companion_rooms", "banned_users"]) {
    assert(seeded.has(name), `${name} was not exercised`);
  }

  assert.deepEqual(await user.rename(NEW), { status: 200, body: { ok: true, username: NEW } });

  const left: string[] = [];
  for (const table of tables) {
    if (KEEPS_OLD_NAME.includes(table.name)) continue;
    if ((await rows(`SELECT 1 FROM "${table.name}" WHERE "${table.name}"::text LIKE '%${OLD}%'`)).length) left.push(table.name);
  }
  assert.deepEqual(left, [], "tables still holding the old name");
  for (const [name, columns] of seeded) {
    const found = await rows(`SELECT 1 FROM "${name}" WHERE ${columns.map((c) => `"${c}"::text LIKE '%${NEW}%'`).join(" AND ")}`);
    // Using the site also saves the address it was used from.
    assert.equal(found.length, name === "user_ips" ? 2 : 1, `${name} (${columns}) did not move`);
  }
  for (const [key, value] of Object.entries(JSON_NAMES)) {
    const [table, column] = key.split(".");
    const [row] = await rows(`SELECT "${column}" AS value FROM "${table}" WHERE "${column}"::text LIKE '%${NEW}%'`);
    assert.deepEqual(row.value, value(NEW), key);
  }
  // Renaming is not a way out of a ban.
  const login = await new Browser().send("POST", "/auth/login", { username: NEW, password: PASSWORD });
  assert.deepEqual([login.status, login.body.code], [403, "ACCOUNT_BANNED"]);
});

test("names with someone else's ban, page or site are refused; stray rows are not fatal", async () => {
  const henry = await signUp("henry");
  await pool.query("INSERT INTO banned_users (username, banned_by) VALUES ('banned-name', 'Max8abug')");
  await pool.query("INSERT INTO hosted_sites (username, active) VALUES ('site-name', true)");
  await pool.query("INSERT INTO user_pages (username, data_url) VALUES ('page-name', 'x')");
  for (const name of ["banned-name", "site-name", "page-name"]) assert.equal((await henry.rename(name)).status, 409, name);
  assert.equal((await henry.ok("GET", "/auth/me")).user.username, "henry");

  await pool.query(`INSERT INTO cafe_presence (username) VALUES ('henry'), ('henry2')`);
  await pool.query(`INSERT INTO chat_mutes (username, muted_by) VALUES ('henry', 'Max8abug'), ('henry2', 'Max8abug')`);
  await pool.query(`INSERT INTO companion_profiles (user_id, username) SELECT id, 'henry' FROM users WHERE username = 'henry'`);
  await pool.query(`INSERT INTO companion_profiles (user_id, username) VALUES (99999, 'henry2')`);
  await pool.query(`INSERT INTO social_follows (follower, following) VALUES ('henry', 'ivy'), ('henry2', 'ivy'), ('henry', 'henry2'), ('ivy', 'henry')`);
  await pool.query(`INSERT INTO social_post_likes (post_id, username) VALUES (77, 'henry'), (77, 'henry2')`);
  assert.equal((await henry.rename("henry2")).status, 200);
  assert.deepEqual(await rows("SELECT follower, following FROM social_follows WHERE 'henry2' IN (follower, following) ORDER BY 1"),
    [{ follower: "henry2", following: "ivy" }, { follower: "ivy", following: "henry2" }]);
  assert.equal((await rows("SELECT 1 FROM chat_mutes WHERE username = 'henry2'")).length, 1);
});

test("shared placeholder names keep their anonymous posts", async () => {
  const anon = await signUp("anon");
  await pool.query("INSERT INTO guestbook_entries (author, body) VALUES ('anon', 'from a visitor')");
  assert.equal((await anon.rename("not-anon")).status, 200);
  assert.deepEqual(await rows("SELECT author FROM guestbook_entries WHERE body = 'from a visitor'"), [{ author: "anon" }]);
});

test("a deleted account's name stays reserved after its ban is lifted", async () => {
  const olga = await signUp("olga");
  const pete = await signUp("pete");
  await olga.ok("POST", "/dms/pete", { body: "private to pete" });
  const owner = await logIn("Max8abug");
  await owner.ok("DELETE", "/users/olga", {});
  assert.equal(await signUpStatus("olga"), 403, "still banned");
  await owner.ok("DELETE", "/bans/olga");
  assert.equal(await signUpStatus("olga"), 409);
  assert.equal((await pete.rename("olga")).status, 409);
  assert.equal((await owner.send("PATCH", "/users/pete/credentials", { username: "olga" })).status, 409);
  assert.deepEqual(bodies(await pete.ok("GET", "/dms/olga")), ["private to pete"], "the other person keeps the conversation");
});

test("names freed before this protection existed are reserved at start-up", async () => {
  await pool.query(`INSERT INTO chat_audit_log (area, action, actor, target, body) VALUES
    ('user', 'username', 'legacy-self', 'somebody', 'username changed by account owner'),
    ('user', 'credentials', 'Max8abug', 'legacy-admin', 'username changed to somebody; password changed'),
    ('user', 'credentials', 'Max8abug', 'only-password', 'password changed'),
    ('user', 'delete', 'Max8abug', 'legacy-deleted', 'Account deleted by admin'),
    ('user', 'username', 'in-use', 'somebody', 'username changed by account owner')`);
  await signUp("in-use");
  await ensureSchema();
  await ensureSchema();
  assert.equal(await signUpStatus("legacy-self"), 409);
  assert.equal(await signUpStatus("legacy-admin"), 409);
  assert.equal(await signUpStatus("legacy-deleted"), 409);
  assert.equal(await signUpStatus("only-password"), 200);
  await logIn("in-use");
});
