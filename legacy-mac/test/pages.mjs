// Uses the pages for old browsers in an engine from their time, against a running copy of the site.
//   SITE=http://localhost:3000 PHANTOMJS=/path/to/phantomjs-1.9.8/bin/phantomjs node legacy-mac/test/pages.mjs
// THROUGH=http://127.0.0.1:48613 opens the pages through the app's connection (src/bridge.c).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { largePicture, setUp, sidewaysPhoto } from "./people.mjs";

const output = path.join(path.dirname(fileURLToPath(import.meta.url)), "output");
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const { ask, act, admin, user, friend, password, adminPassword, room } = await setUp(process.env.SITE);
const seen = async () => (await ask("friend", "GET", "/api/users")).find((one) => one.username === user).lastSeen;

writeFileSync(path.join(output, "large.png"), largePicture(2600, 1300));

const phantom = spawn(process.env.PHANTOMJS, [path.join(path.dirname(output), "pages.phantom.js"), JSON.stringify({ site: process.env.THROUGH ?? process.env.SITE, admin, user, friend, password, adminPassword, room: room.name, output })],
  { env: { ...process.env, OPENSSL_CONF: "/dev/null", QT_QPA_PLATFORM: "" }, stdio: ["ignore", "pipe", "inherit"] });
let before;
phantom.stdout.on("data", async (text) => {
  for (const line of String(text).trimEnd().split("\n")) {
    if (line === "DO message") { await new Promise((done) => setTimeout(done, 1500)); before = await seen(); await ask("friend", "POST", "/companion/api/desktop/action", { action: "send", source: "dm", target: user, body: "ping from the friend" }); }
    else if (line === "DO invite") { const made = await act("friend", { action: "createRoom", name: room.name + " two" }); await act("friend", { action: "invite", target: made.id, username: user }); }
    else if (line === "DO join") { // the friend accepts the newest invitation
      const invites = (await ask("friend", "GET", "/companion/api/desktop/state")).notifications.filter((one) => one.kind === "invite" && one.inviteCode);
      for (const one of invites) await act("friend", { action: "joinRoom", code: one.inviteCode });
    }
    else if (line === "DO flag") await act("friend", { action: "send", source: "global", body: `kys, friend of ${user}` });
    else if (line === "DO photo") await act("friend", { action: "send", source: "dm", target: user, body: "from my phone", mediaDataUrl: sidewaysPhoto });
    else if (line === "DO report") {
      const sent = (await ask("friend", "GET", `/api/dms/${user}`)).find((one) => one.fromUser === user);
      await ask("friend", "POST", "/api/dms/report", { messageId: sent.id, reason: `reported by a test ${user}` });
    }
    else if (line === "DO away") { const now = await seen(); if (now === before) writeFileSync(path.join(output, "away-ok"), ""); else console.log(`      last seen moved from ${before} to ${now}`); }
    else console.log(line);
  }
});
assert.equal(await new Promise((done) => phantom.on("exit", done)), 0);
