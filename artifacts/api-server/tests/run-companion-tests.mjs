// No configured database or external website calls. SQL is exercised separately
// against a new private PostgreSQL cluster, never DATABASE_URL.
import { build } from "esbuild";
import express from "express";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

process.env.KLIPY_APP_KEY = "";
process.env.FIREBASE_KEY_FILE = "/nowhere/firebase-key.json";
const directory = await mkdtemp(path.join(tmpdir(), "maxnet-companion-"));
let server;
let postgresStarted = false;
const command = (name, args, input) => {
  const r = spawnSync(name, args, { encoding: "utf8", input });
  assert.equal(r.status, 0, `${name}: ${r.stderr || r.stdout}`);
  return r.stdout;
};
try {
  const outfile = path.join(directory, "companion.mjs");
  await build({
    stdin: {
      contents: `export { createCompanionApp } from "./src/companion/app";
export { companionSchema, ensureCompanionSchema } from "./src/companion/schema";
export { loopbackSiteOrigin, useLocalSite, siteConnection } from "./src/companion/lib/site-connection";
export { saveSiteCookie, clearSiteCookie, siteCookie } from "./src/companion/lib/maxnet";`,
      resolveDir: process.cwd(), loader: "ts",
    },
    outfile, bundle: true, platform: "node", format: "esm",
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    plugins: [{
      name: "isolated-companion-dependencies",
      setup(build) {
        build.onResolve({ filter: /^@workspace\/db$/ }, () => ({ path: "db", namespace: "test" }));
        build.onLoad({ filter: /.*/, namespace: "test" }, () => ({
          contents: `const client = {query: async () => ({rows: []}), release() {}};
export const pool = {query: async (sql) => {
  if (sql.startsWith("INSERT INTO companion_profiles")) return {rows: []};
  if (/^(DELETE FROM|UPDATE|INSERT INTO) companion_notifications\\b/.test(sql)) return {rows: []};
  if (/^\\s*SELECT\\b[^;]*\\bFROM companion_(rooms|members|notifications)\\b/.test(sql)) return {rows: []};
  throw Error("Unexpected database access");
}, connect: async () => client};`,
        }));
      },
    }],
  });
  // Production logging avoids background transport workers in this test.
  process.env.NODE_ENV = "production";
  const { createCompanionApp, companionSchema, ensureCompanionSchema, saveSiteCookie, clearSiteCookie,
    loopbackSiteOrigin, useLocalSite, siteConnection } =
    await import(pathToFileURL(outfile).href);
  const html = "<!doctype html><title>Companion fixture</title>";
  await writeFile(path.join(directory, "index.html"), html);
  const app = express();
  app.set("trust proxy", 1);
  app.get(/^\/companion$/, (_req, res) => res.redirect(308, "/companion/"));
  app.use("/companion", createCompanionApp(directory));
  app.get("/api/healthz", (_req, res) => res.json({ website: true }));
  app.get("/", (_req, res) => res.send("Original website"));
  server = await new Promise(resolve => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (p, options) => fetch(`${base}${p}`, options);
  let res = await request("/companion", { redirect: "manual" });
  assert.equal(res.status, 308);
  assert.equal(res.headers.get("location"), "/companion/");
  assert.equal(await (await request("/companion/")).text(), html);
  res = await request("/companion/api/healthz");
  assert.deepEqual(await res.json(), { status: "ok" });
  assert.equal(res.headers.get("x-maxnet-service"), "companion");
  res = await request("/companion/api/desktop/gif-config");
  assert.deepEqual(await res.json(), { enabled: false, appKey: null });
  // Phones: nobody can be woken without a key, and only members' phones are kept.
  assert.deepEqual(await (await request("/companion/api/desktop/phone")).json(), { ready: false });
  const phone = (body) => request("/companion/api/desktop/phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await phone({ token: "x".repeat(40), on: true })).status, 401);
  for (const body of [{}, { token: "short", on: true }, { token: "x".repeat(40) }, { token: "no spaces here please, thank you", on: false }]) assert.equal((await phone(body)).status, 400);
  // GIFs for old Macs: only for members, and only from KLIPY.
  assert.equal((await request("/companion/api/desktop/gifs?q=cat")).status, 401);
  for (const url of ["https://evil.example/a.gif", "http://static.klipy.com/a.gif", "https://static.klipy.com/a.html", "http://127.0.0.1/a.gif"])
    assert.equal((await request("/companion/api/desktop/gif?url=" + encodeURIComponent(url))).status, 400);
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (url, options) => String(url).startsWith("https://static.klipy.com/")
      ? Promise.resolve(new Response(String(url).includes("page") ? "<html>" : "GIF89a", { headers: { "content-type": String(url).includes("page") ? "text/html" : "image/gif" } })) : realFetch(url, options);
    res = await request("/companion/api/desktop/gif?url=" + encodeURIComponent("https://static.klipy.com/a.gif"));
    assert.equal(res.headers.get("content-type"), "image/gif");
    assert.equal(await res.text(), "GIF89a");
    assert.equal((await request("/companion/api/desktop/gif?url=" + encodeURIComponent("https://static.klipy.com/page.gif"))).status, 502);
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual(await (await request("/api/healthz")).json(), { website: true });
  assert.equal(await (await request("/")).text(), "Original website");
  res = await request("/companion/api/unknown");
  assert.equal(res.status, 404);
  assert.match(res.headers.get("content-type"), /json/);
  assert.equal((await request("/companion/assets/missing.js")).status, 404);
  res = await request("/companion/api/desktop/action", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "createRoom", name: "unauthorized" }),
  });
  assert.equal(res.status, 401);
  res = await request("/companion/api/desktop/action", {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
    body: JSON.stringify({ action: "logout" }),
  });
  assert.equal(res.status, 403);
  res = await request("/companion/api/desktop/action", { method: "POST", body: "not json" });
  assert.equal(res.status, 415);
  res = await request("/companion/api/desktop/action", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: '{"action":"logout"}',
  });
  assert.equal(res.status, 200);
  const largeAction = JSON.stringify({ action: "logout", padding: "x".repeat(7 * 1024 * 1024) });
  res = await request("/companion/api/desktop/action", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: largeAction,
  });
  assert.equal(res.status, 200, "desktop actions accept attachment-sized JSON bodies");
  assert.match(res.headers.get("set-cookie"), /Path=\/companion;/);
  const cookies = [];
  const fakeResponse = {
    cookie: (...args) => cookies.push(args),
    clearCookie: (...args) => cookies.push(args),
  };
  // Test a generated disposable secret, not the configured host/session key.
  process.env.SESSION_SECRET = "disposable-companion-test-secret";
  saveSiteCookie({ secure: true, headers: {} }, fakeResponse, "test=value");
  clearSiteCookie(fakeResponse);
  assert.equal(cookies[0][2].path, "/companion");
  assert.equal(cookies[0][2].httpOnly, true);
  assert.equal(cookies[0][2].secure, true);
  assert.equal(cookies[1][1].path, "/companion");
  // Reproduce the co-hosted case without public DNS, TLS or router loopback.
  // These fixture routes mimic the website's existing session API.
  const fixtureIps = [];
  let fixtureNews = [];
  app.get("/api/news", (_req, res) => res.json(fixtureNews));
  for (const path of ["/api/news", "/api/news/:id"]) for (const method of ["post", "patch"]) {
    app[method](path, express.json({ limit: "10mb" }), (req, res) => {
      fixtureNews = [{ id: 123, title: req.body.title, body: "", author: "fixture-user", createdAt: new Date() }];
      res.json({ ok: true });
    });
  }
  app.delete("/api/news/:id", (_req, res) => { fixtureNews = []; res.json({ ok: true }); });
  for (const path of ["/api/news/comments/:id", "/api/forum/posts/:id", "/api/forum/threads/:id", "/api/drawings/:id", "/api/social/posts/:id"]) {
    app.delete(path, (_req, res) => res.json({ ok: true }));
  }
  app.patch("/api/forum/threads/:id/pin", express.json(), (_req, res) => res.json({ ok: true }));
  app.patch("/api/youtube/queue", express.json(), (_req, res) => res.status(403).json({ error: "Need YouTube Master" }));
  app.get("/api/users", (_req, res) => res.json([
    { username: "boss", isAdmin: true, rank: "vip" }, { username: "vee", isAdmin: false, rank: "vip" },
    { username: "plain", isAdmin: false, rank: null }, { username: "gone", isAdmin: false, rank: "deleted-rank" },
  ]));
  app.get("/api/ranks", (_req, res) => res.json([{ name: "admin", color: "#ff3030" }, { name: "vip", color: "#a040ff" }, { name: "bad", color: "red;x" }]));
  app.get("/api/chat", (_req, res) => res.json([]));
  app.get("/api/moderation/capabilities", (_req, res) => res.json({ canOpen: false }));
  app.get("/api/bans", (_req, res) => res.status(403).json({ error: "Admin only" }));
  app.post("/api/bans", express.json(), (_req, res) => res.status(403).json({ error: "Need ban permission" }));
  app.post("/api/social/posts/:id/comments", express.json(), (_req, res) => res.json({ ok: true }));
  app.post("/api/social/posts/:id/repost", express.json(), (_req, res) => res.json({ ok: true }));
  app.post("/api/social/comments/:id/like", express.json(), (_req, res) => res.json({ ok: true }));
  app.post("/api/social/comments/:id/repost", express.json(), (_req, res) => res.json({ ok: true }));
  app.post("/api/social/follow/:username", express.json(), (_req, res) => res.json({ ok: true }));
  app.delete("/api/social/follow/:username", (_req, res) => res.json({ ok: true }));
  app.post("/api/news/:id/comments", express.json(), (_req, res) => res.json({ ok: true }));
  const live = new Set(["old-session"]);
  const fixtureSession = (req) => /(?:^|; )connect\.sid=([^;]+)/.exec(req.headers.cookie || "")?.[1];
  app.get("/api/auth/me", (req, res) => {
    assert.doesNotMatch(req.headers.cookie || "", /unrelated|maxnet_companion/, "only the website's own cookies are passed on");
    if (!req.headers.cookie?.includes("pd_device=")) res.cookie("pd_device", "new-device", { httpOnly: true });
    res.json({ user: live.has(fixtureSession(req)) ? { id: 1001, username: "fixture-user" } : null });
  });
  app.post("/api/auth/logout", express.json(), (req, res) => { live.delete(fixtureSession(req)); res.json({ ok: true }); });
  const devices = [];
  app.post("/api/auth/login", express.json(), (req, res) => {
    assert.equal(req.secure, true, "preserve HTTPS secure-session handling over the internal hop");
    assert.equal(req.hostname, "moonbat.ddns.net");
    assert.equal(req.body.username, "fixture-user");
    fixtureIps.push(req.ip);
    assert.equal(fixtureSession(req), undefined, "a sign-in never reuses the browser's previous session");
    devices.push(/pd_device=([^;]+)/.exec(req.headers.cookie)[1]);
    live.add("fixture-session");
    res.cookie("connect.sid", "fixture-session", { httpOnly: true, secure: true, sameSite: "lax" });
    res.json({ ok: true });
  });
  app.use("/cohost", createCompanionApp(directory, { siteOrigin: base }));
  const originalFetch = globalThis.fetch;
  let companionCookie = "";
  globalThis.fetch = (url, options) => {
    if (String(url).startsWith("https://moonbat.ddns.net")) {
      throw new Error("The public site hostname cannot be reached from this host");
    }
    return originalFetch(url, options);
  };
  try {
    const state = await (await request("/cohost/api/desktop/state")).json();
    assert.equal(state.connected, true);
    assert.equal(state.siteUrl, "https://moonbat.ddns.net");
    const rankColor = Object.fromEntries(state.users.map(one => [one.username, one.rankColor]));
    assert.equal(rankColor.plain, null);
    assert.equal(rankColor.gone, null, "a rank that no longer exists has no colour");
    assert.match(rankColor.vee.light, /^#[0-9a-f]{6}$/);
    assert.match(rankColor.vee.dark, /^#[0-9a-f]{6}$/);
    assert.notDeepEqual(rankColor.boss, rankColor.vee, "an administrator has the administrators' colour, whatever their rank");
    for (const ip of ["198.51.100.11", "198.51.100.22"]) {
      const login = await request("/cohost/api/desktop/action", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": `spoofed, ${ip}` },
        body: JSON.stringify({ action: "login", username: "fixture-user", password: "fixture-password" }),
      });
      assert.equal(login.status, 200);
      const lines = login.headers.getSetCookie();
      const session = lines.find(line => line.startsWith("connect.sid="));
      assert.match(session, /Path=\/;.*HttpOnly; Secure; SameSite=Lax/, "the browser gets the website's own session, unchanged");
      assert.ok(lines.some(line => line.startsWith("pd_device=new-device; Path=/;")));
      assert.ok(lines.some(line => line.startsWith("maxnet_companion=;")), "no second sign-in is kept");
      companionCookie = session.split(";")[0];
    }
    assert.deepEqual(fixtureIps, ["198.51.100.11", "198.51.100.22"]);
    const stateFor = async (cookie) => {
      const response = await request("/cohost/api/desktop/state", { headers: { Cookie: cookie } });
      return { user: (await response.json()).user?.username ?? null, cookies: response.headers.getSetCookie() };
    };
    const act = (body, cookie) => request("/cohost/api/desktop/action", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body),
    });
    // A website sign-in is a companion sign-in, with nothing extra to store.
    assert.deepEqual(await stateFor("unrelated=1; connect.sid=fixture-session; pd_device=mine"), { user: "fixture-user", cookies: [] });
    res = await act({ action: "login", username: "fixture-user", password: "x" }, "connect.sid=someone-else; pd_device=mine");
    assert.equal(res.status, 200);
    assert.equal(devices.at(-1), "mine", "device checks see the browser's real device");
    // Sign-ins from before sessions were shared become the shared one.
    const sealed = [];
    saveSiteCookie({ secure: true, headers: {} }, { cookie: (name, value) => sealed.push(`${name}=${value}`) }, "pd_device=old-device; connect.sid=old-session");
    let adopted = await stateFor(sealed[0]);
    assert.equal(adopted.user, "fixture-user");
    assert.ok(adopted.cookies.some(line => /^connect\.sid=old-session; Path=\/; .*HttpOnly; SameSite=Lax/.test(line)));
    assert.ok(adopted.cookies.some(line => line.startsWith("pd_device=old-device;")));
    assert.ok(adopted.cookies.some(line => line.startsWith("maxnet_companion=;")));
    adopted = await stateFor(`${sealed[0]}; pd_device=mine`);
    assert.ok(!adopted.cookies.some(line => line.startsWith("pd_device=")), "the browser's own device is never replaced");
    // The website's session wins, so signing out there cannot be undone by an old sign-in.
    assert.deepEqual(await stateFor(`${sealed[0]}; connect.sid=signed-out`), { user: null, cookies: [] });
    // Signing out ends every session this browser holds.
    res = await act({ action: "logout" }, `${sealed[0]}; connect.sid=fixture-session`);
    assert.equal(res.status, 200);
    assert.deepEqual([...live], []);
    assert.deepEqual(res.headers.getSetCookie().map(line => line.replace(/; Expires.*/, "")),
      ["connect.sid=; Path=/", "maxnet_companion=; Path=/companion"]);
    live.add("fixture-session");
    // Without the self-hosted bridge there is no website session to share.
    res = await request("/companion/api/desktop/action", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: "connect.sid=fixture-session" },
      body: JSON.stringify({ action: "createRoom", name: "no bridge" }),
    });
    assert.equal(res.status, 401);
    const bridgeHeaders = { Cookie: companionCookie };
    res = await request(`/cohost/api/desktop/site?path=${encodeURIComponent("/moderation/capabilities")}`, { headers: bridgeHeaders });
    assert.equal(res.status, 200, "the scoped capability endpoint is exposed through the companion bridge");
    assert.deepEqual(await res.json(), { canOpen: false });
    res = await request(`/cohost/api/desktop/site?path=${encodeURIComponent("/bans")}`, { headers: bridgeHeaders });
    assert.equal(res.status, 403, "the upstream admin-only ban list stays protected");
    res = await request(`/cohost/api/desktop/site?path=${encodeURIComponent("/ip-bans")}`, { headers: bridgeHeaders });
    assert.equal(res.status, 400, "unlisted admin endpoints cannot be proxied");
    res = await request("/cohost/api/desktop/site", {
      method: "POST",
      headers: { ...bridgeHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ path: "/bans", method: "POST", payload: { username: "member" } }),
    });
    assert.equal(res.status, 403, "the companion cannot bypass the website's ban permission check");
    res = await request("/cohost/api/desktop/site", {
      method: "POST",
      headers: { ...bridgeHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ path: "/ip-bans", method: "POST", payload: { ip: "192.0.2.20" } }),
    });
    assert.equal(res.status, 400, "unlisted moderation writes are rejected by the bridge");
    for (const [path, method] of [
      ["/social/posts/123/repost", "POST"],
      ["/social/comments/456/like", "POST"],
      ["/social/comments/456/repost", "POST"],
      ["/social/posts/123/comments", "POST"],
      ["/social/follow/fixture-member", "POST"],
      ["/social/follow/fixture-member", "DELETE"],
      ["/news/123/comments", "POST"],
      ["/news/comments/5", "DELETE"],
      ["/forum/posts/5", "DELETE"],
      ["/forum/threads/5", "DELETE"],
      ["/forum/threads/5/pin", "PATCH"],
      ["/drawings/5", "DELETE"],
      ["/social/posts/5", "DELETE"],
    ]) {
      res = await request("/cohost/api/desktop/site", {
        method: "POST",
        headers: { ...bridgeHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ path, method, payload: { body: "fixture comment" } }),
      });
      assert.equal(res.status, 200, `${method} ${path} should reach its existing MaxNet route`);
      assert.deepEqual(await res.json(), { ok: true });
    }
    const write = (path, method, payload = {}) => request("/cohost/api/desktop/site", {
      method: "POST", headers: { ...bridgeHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ path, method, payload }),
    });
    const newsTitles = async () => (await (await request("/cohost/api/desktop/state", { headers: bridgeHeaders })).json()).news.map(item => item.title);
    assert.deepEqual(await newsTitles(), []);
    assert.equal((await write("/news", "POST", { title: "First", images: ["x".repeat(7 * 1024 * 1024)] })).status, 200, "news can carry its pictures");
    assert.deepEqual(await newsTitles(), ["First"], "posted news is not hidden by the shared cache");
    assert.equal((await write("/news/123", "PATCH", { title: "Edited" })).status, 200);
    assert.deepEqual(await newsTitles(), ["Edited"], "edits show at once");
    assert.equal((await write("/news/123", "DELETE")).status, 200);
    assert.deepEqual(await newsTitles(), [], "deleted news is gone at once");
    assert.equal((await write("/youtube/queue", "PATCH", { queue: [] })).status, 403, "the website still decides who runs the player");
    assert.equal((await write("/chat", "DELETE")).status, 400, "clearing the whole chat is not exposed");
    assert.equal(siteConnection(), undefined, "request connection context must not leak");
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(loopbackSiteOrigin("3000"), "http://127.0.0.1:3000");
  for (const port of [undefined, "", "0", "65536", "3000/evil", "http://evil"]) {
    assert.throws(() => loopbackSiteOrigin(port));
  }
  for (const origin of ["https://evil.example", "http://localhost:3000", "http://127.0.0.1:3000/companion/",
    "http://user:pass@127.0.0.1:3000", "http://127.0.0.1:3000/?destination=evil"]) {
    assert.throws(() => useLocalSite(origin));
  }
  console.log("PASS: self-hosted state and sign-in work with public hostname unavailable; secure cookies and client IPs preserved");
  await ensureCompanionSchema();
  console.log("PASS: companion routing, API isolation, auth gates, cookies and missing assets");
  // Bootstrap twice alongside a sentinel website table in a disposable cluster.
  const pgData = path.join(directory, "postgres");
  command("initdb", ["-D", pgData, "-A", "trust", "-U", "companion_test", "--no-locale"]);
  command("pg_ctl", ["-D", pgData, "-l", path.join(directory, "postgres.log"),
    "-o", `-F -h '' -k ${directory} -p 55487`, "-w", "start"]);
  postgresStarted = true;
  const psql = ["-h", directory, "-p", "55487", "-U", "companion_test", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At"];
  command("psql", psql, `CREATE TABLE website_sentinel (value text); INSERT INTO website_sentinel VALUES ('preserved');\nBEGIN;\n${companionSchema}\nCOMMIT;\nBEGIN;\n${companionSchema}\nCOMMIT;`);
  const rows = command("psql", psql, "SELECT value FROM website_sentinel; SELECT count(*) FROM pg_tables WHERE tablename LIKE 'companion_%';");
  assert.equal(rows.trim(), "preserved\n14");
  command("psql", psql, `INSERT INTO companion_rooms (id,name,owner_id,owner,avatar_media_key,avatar_media_type)
    VALUES ('room-test','Test room',1,'owner','companion-room-avatar/test.png','image/png');
    INSERT INTO companion_members (room_id,user_id,username) VALUES
      ('room-test',1,'owner'),('room-test',2,'moderator'),('room-test',3,'muted');
    INSERT INTO companion_room_moderators (room_id,user_id,assigned_by) VALUES ('room-test',2,1);
    INSERT INTO companion_room_mutes (room_id,user_id,muted_by) VALUES ('room-test',3,1);
    DELETE FROM companion_members WHERE room_id='room-test' AND user_id IN (2,3);`);
  const cleanup = command("psql", psql, `SELECT count(*) FROM companion_room_moderators;
    SELECT count(*) FROM companion_room_mutes;
    SELECT count(*) FROM information_schema.columns WHERE table_name='companion_rooms'
      AND column_name IN ('avatar_media_key','avatar_media_type');`);
  assert.equal(cleanup.trim(), "0\n0\n2", "leaving a room clears roles and the avatar metadata remains");
  console.log("PASS: real PostgreSQL bootstrap is idempotent and preserves unrelated website data");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  if (postgresStarted) command("pg_ctl", ["-D", path.join(directory, "postgres"), "-m", "immediate", "-w", "stop"]);
  await rm(directory, { recursive: true, force: true });
}
