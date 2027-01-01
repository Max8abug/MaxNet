// Uses the test build of the app on a Mac the way a person would. Newer Macs only stand in for 10.6 here:
// they show that it starts, connects and works, not that 10.6 itself is happy.
//   SITE=http://localhost:3000 node legacy-mac/test/app.mjs path/to/test/MaxNet.app
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { largePicture, setUp } from "./people.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), output = path.join(here, "output"), folder = mkdtempSync(path.join(tmpdir(), "maxnet-app-"));
mkdirSync(output, { recursive: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const { user, friend, password, room, ask, act } = await setUp(process.env.SITE);
async function until(what, check, seconds = 25) {
  let last;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(250)) { last = await check(); if (last) return last; }
  throw new Error("Timed out waiting: " + what);
}
let front, port;
async function startFront(at = "") {
  front = spawn(process.execPath, [path.join(here, "front.mjs"), folder, String(at)], { stdio: ["ignore", "pipe", "inherit"] });
  return Number(await new Promise((done) => front.stdout.once("data", (text) => done(String(text)))));
}
port = await startFront();
const app = spawn(path.join(process.argv[2], "Contents", "MacOS", "MaxNet"), [], { env: { ...process.env, MAXNET_PORT: String(port), MAXNET_ROOTS: path.join(folder, "front.pem"), MAXNET_TEST_DIR: folder } });
let printed = "", ended = null;
for (const stream of [app.stdout, app.stderr]) stream.on("data", (text) => { printed += text; });
app.on("exit", (code, signal) => { ended = signal ?? code; });
async function tell(step) {
  const said = path.join(folder, "said");
  rmSync(said, { force: true });
  writeFileSync(path.join(folder, "step.new"), step); renameSync(path.join(folder, "step.new"), path.join(folder, "step"));
  await until("an answer to " + step.slice(0, 60), () => { assert.equal(ended, null, `the app ended (${ended}): ` + printed.slice(-1500)); return existsSync(said); });
  return readFileSync(said, "utf8");
}
const js = (code) => tell("js:" + code), text = (where) => js(`(document.querySelector(${JSON.stringify(where)})||{}).textContent||""`);
const shows = (words, where = "body") => until(`"${words}" in ${where}`, async () => (await text(where)).includes(words));
const press = (where, words) => js(`(function(){var a=document.querySelectorAll(${JSON.stringify(where)}),i;for(i=0;i<a.length;i++)if(a[i].textContent.indexOf(${JSON.stringify(words)})>=0){a[i].click?a[i].click():a[i].onclick();return "yes"}return ""}())`).then((done) => assert.equal(done, "yes", `nothing to press: ${words}`));
const picture = (name) => tell("picture:" + path.join(output, name + ".png"));
const notes = () => printed.split("\n").filter((line) => line.includes("NOTE "));

const tests = {
  "starts, connects securely and shows the site": async () => { await shows("online", "#status"); await shows("MaxNet for old Macs says hi", "#page"); assert.match(await js("navigator.userAgent"), /MaxNetMac\//); },
  "signs in": async () => {
    await press("#me button", "Sign in");
    await js(`document.querySelector("#field-name").value=${JSON.stringify(user)};document.querySelector("#field-password").value=${JSON.stringify(password)};""`);
    await press("#page button", "Sign in"); await shows(friend, "#chats"); await shows(room.name, "#chats"); await wait(500); await picture("app-1");
  },
  "shows how much is unread on its Dock icon": () => until("the badge", async () => Number(await tell("badge")) > 0),
  "sends a message": async () => { await js(`document.querySelector("#words").value="from the app, ${user}";document.querySelector("#writer").onsubmit();""`); await shows("from the app, " + user, "#page"); },
  "chooses a picture, makes it small enough and sends it": async () => { // everything but the panel itself
    const about = (where) => js(`(function(){var a=document.querySelectorAll(${JSON.stringify(where)}),i=a[a.length-1];return i&&i.complete&&i.naturalWidth?[i.naturalWidth,i.naturalHeight,i.src.slice(0,16)].join():""})()`);
    const choose = async (name, data) => { writeFileSync(path.join(folder, name), data); await tell("choose:" + path.join(folder, name)); await press("#extras button", ""); };
    await press("#chats .item", friend); await shows("are you around?", "#page");
    await choose("notes.jpg", "not a picture"); await shows("can't read that picture", "#notice");
    await choose("large.png", largePicture(2600, 1300));
    assert.equal(await until("the picture, ready to send", () => about("#attached img")), "2048,1024,data:image/jpeg;");
    await js(`document.querySelector("#writer").onsubmit();""`);
    assert.match(await until("the picture in the conversation", () => about("#page .picture")), /^2048,1024,/); await picture("app-picture");
    await until("it to be sent", () => js(`document.querySelectorAll("#page .message").length && !document.querySelectorAll("#page .waiting").length ? "yes" : ""`));
    // The page goes on showing its own copy, so this asks for what the others get.
    const sent = (await ask("friend", "GET", `/api/dms/${user}`)).filter((one) => one.fromUser === user && one.imageUrl).pop();
    await js(`window.served=new Image();served.src=${JSON.stringify(sent.imageUrl)};""`);
    await until("the site's copy", async () => (await js(`[served.naturalWidth,served.naturalHeight].join()`)) === "2048,1024");
  },
  "makes a profile picture square": async () => {
    await press("#menu .item", "Settings"); await until("the button", () => text("#mypicture button")); await press("#mypicture button", "Change picture");
    await until("the new picture", async () => (await js(`(function(){var i=document.querySelector("#mypicture .face img");return i?[i.naturalWidth,i.naturalHeight].join():""})()`)) === "384,384");
    await picture("app-settings");
  },
  "closing the window keeps it running": async () => { assert.equal(await tell("close"), "closed"); },
  "a message pops up, and clicking it opens the window at the conversation": async () => {
    await js(`legacyTest.idle();""`);
    await act("friend", { action: "send", source: "dm", target: user, body: "are you at the iMac?" });
    await until("the notification", async () => { await js(`legacyTest.refresh();""`); return notes().some((line) => line.includes("are you at the iMac?")); });
    assert.equal(await tell("count"), "1");
    await tell("note:" + path.join(output, "app-note.png"));
    await tell("open"); await shows("are you at the iMac?", "#page"); await shows(friend, "#title");
  },
  "fills the screen and comes back": async () => { const big = await tell("full"); await wait(800); await picture("app-2-full"); const small = await tell("full"); assert.notEqual(big, small); },
  "can keep the screen on": async () => { assert.equal(await tell("awake"), "on"); assert.equal(await tell("awake"), "off"); },
  "says when the site is down, recovers, and stays signed in": async () => {
    front.kill(); await wait(500);
    await js(`location.reload();""`); await shows("NO SIGNAL"); await wait(300); await picture("app-3-down");
    await startFront(port); await shows("Sign out", "#me", 40);
  },
};
let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try { await run(); console.log("ok    " + name); }
  catch (error) { failed++; console.log(`FAIL  ${name}\n      ${error.message}`); if (ended !== null) break; await picture("app-fail-" + failed).catch(() => {}); }
}
if (failed) console.log(printed.slice(-3000));
console.log(failed + " failed");
app.kill(); front.kill();
process.exit(failed ? 1 : 0);
