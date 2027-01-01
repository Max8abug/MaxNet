// Uses the app on a running emulator the way a person would, against a fresh laptop copy of the site.
//   node android/test/run.mjs      (needs adb, playwright, and an app built with -Psite=http://localhost:3000)
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

process.env.DEBUG ??= "pw:android"; // when the driver's helper on the phone starts
const { _android } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", ".."), output = path.join(here, "output");
mkdirSync(output, { recursive: true });
const APP = "net.moonbat.maxnet.debug", PASSWORD = "phone-password-1", ADMIN = "Max8abug", ANN = "PhoneAnn", BOB = "PhoneBob";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const adb = (...args) => execFileSync("adb", args, { encoding: "utf8", maxBuffer: 1e8 });
const shell = (command) => adb("shell", command);
async function until(what, check, seconds = 20) {
  let last;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(400)) {
    try { const value = await check(); if (value) return value; } catch (error) { last = error; }
  }
  throw new Error(`Timed out waiting: ${what}${last ? ` (${last.message})` : ""}`);
}

// ---- the site
const site = spawn("bash", [path.join(root, "local", "start.sh"), "--no-open"]);
let printed = "";
for (const stream of [site.stdout, site.stderr]) stream.on("data", (text) => { printed += text; });
await until("the site", () => /Ready: {2}http:\/\/localhost:(\d+)/.test(printed) || site.exitCode !== null, 900);
const port = Number(printed.match(/Ready: {2}http:\/\/localhost:(\d+)/)?.[1]);
assert(port, printed.slice(-3000));
const local = `http://localhost:${port}`;
// The phone reaches the site through this, so the test can cut it off.
const open = new Set();
let cut = false, offered = null, refusing = true, refused = 0;
const relay = net.createServer((from) => {
  if (cut) { from.destroy(); return; }
  const to = net.connect(port, "localhost");
  from.on("data", (text) => { // turns the phone away when it first says where pushes go
    if (!refusing || !text.toString("latin1", 0, 64).startsWith("POST /companion/api/desktop/phone")) return;
    refused++; from.unpipe(to); to.destroy();
    from.end("HTTP/1.1 503 Service Unavailable\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
  });
  from.on("data", (text) => { // the copy offers no app, so the test does that itself
    if (!offered || !text.toString("latin1", 0, 16).startsWith("GET /api/android")) return;
    const file = text.includes("MaxNet.apk") ? readFileSync(offered.file) : Buffer.from(JSON.stringify({ app: { code: offered.code, version: offered.version, size: 1 } }));
    from.unpipe(to); to.removeAllListeners("data"); to.unpipe(from); to.on("error", () => {});
    from.end(Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Length: ${file.length}\r\nConnection: close\r\n\r\n`), file]), () => to.destroy());
  });
  for (const [socket, other] of [[from, to], [to, from]]) { open.add(socket); socket.pipe(other); socket.on("error", () => other.destroy()); socket.on("close", () => { open.delete(socket); other.destroy(); }); }
});
await new Promise((done) => relay.listen(0, "127.0.0.1", done));

const cookies = {};
async function ask(who, method, route, body) {
  const reply = await fetch(local + route, { method, headers: { "Content-Type": "application/json", Origin: local, cookie: cookies[who] ?? "" }, body: body && JSON.stringify(body) });
  const text = await reply.text();
  assert(reply.ok, `${method} ${route}: ${reply.status} ${text}`);
  if (/auth/.test(route)) cookies[who] = reply.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
  return JSON.parse(text);
}

// ---- the phone
const [device] = await _android.devices();
let page;
const launch = () => shell(`am start -W -n ${APP}/net.moonbat.maxnet.MainActivity`);
const attach = async () => { page = await (await device.webView({ pkg: APP }, { timeout: 30_000 })).page(); page.setDefaultTimeout(15_000); return page; };
const front = () => shell("dumpsys activity activities | grep -m1 -E 'topResumedActivity|ResumedActivity'");
const inFront = () => front().includes(APP);
const notes = () => shell("dumpsys notification --noredact").split("NotificationRecord(").filter((note) => note.includes(`pkg=${APP}`));
const calling = () => /isForeground=true/.test(shell(`dumpsys activity services ${APP}/net.moonbat.maxnet.CallService`));
const ringing = () => /isForeground=true/.test(shell(`dumpsys activity services ${APP}/net.moonbat.maxnet.RingService`));
/** What the phone does when Google's push arrives. Sending a real one needs the site owner's key, so this hands the app the same thing Google's part of Android would. */
let pushes = 0;
// In the background: it ends only once the app has dealt with it, for which this test has to pass on what the app asks the site.
const push = () => shell(`su 0 am broadcast -a com.google.android.c2dm.intent.RECEIVE -n ${APP}/com.google.firebase.iid.FirebaseInstanceIdReceiver --es google.message_id test-${Date.now()}-${++pushes} --es google.delivered_priority high --es google.original_priority high --es look 1 >/dev/null 2>&1 &`);
const pushLog = () => shell("logcat -d -s maxnet:I | grep -i push || true");
const press = (key) => shell(`input keyevent ${key}`);
const allow = (id) => device.tap({ res: `com.android.permissioncontroller:id/${id}` }, { timeout: 20_000 });
const picture = (name) => device.screenshot({ path: path.join(output, `${name}.png`) });
const id = (name) => page.getByTestId(name);
const signedIn = () => page.locator("[data-testid=phone-layout]:not(:has([data-testid=button-open-login]))", { hasText: "online" }).waitFor();
const onTab = (name) => page.locator(`[data-testid=tab-${name}][aria-current=page]`).waitFor();
const tests = [];
if (process.env.SIGNED_APK) tests.push(["a phone accepts the app as the site signs it", async () => {
  adb("install", process.env.SIGNED_APK);
  assert.match(shell("pm path net.moonbat.maxnet"), /base\.apk/); // not opened: that would visit the real site
  adb("uninstall", "net.moonbat.maxnet");
}]);
const test = (name, run) => tests.push([name, run]);

test("opens Social, without a way to the monitor room", async () => {
  launch();
  await attach();
  await id("text-app-title").waitFor();
  assert.equal(await id("link-quit").count(), 0);
  assert.match(await page.evaluate(() => navigator.userAgent), /MaxNetApp\/\d/);
  await wait(1500); await picture("1-signed-out");
});
test("signs in, asks about notifications once and starts looking for them", async () => {
  await id("button-open-login").click();
  await id("input-username").fill(ANN); await id("input-password").fill(PASSWORD);
  await id("button-login").click();
  await allow("permission_allow_button");
  await device.wait({ text: "Get messages and calls on time?" }, { timeout: 20_000 }); await picture("2-on-time");
  await device.tap({ text: /^(Continue|CONTINUE)$/ }, { timeout: 15_000 });
  await device.tap({ text: /^(Allow|ALLOW)$/ }, { timeout: 20_000 });
  await until("the exemption", () => shell("dumpsys deviceidle whitelist").includes(APP));
  await until("the app", inFront);
  await signedIn();
  await until("the job", () => shell("dumpsys jobscheduler").includes(`${APP}/net.moonbat.maxnet.AlertsJob`));
  // Google's own part of Android gives the app an address for pushes, and the app tells the site, which refuses for now.
  await until("the phone to tell the site", () => refused > 0, 90).catch((error) => { throw new Error(error.message + ": " + pushLog()); });
  assert.doesNotMatch(pushLog(), /push is on/);
  await wait(1500); await picture("2-signed-in");
});
test("the account page opens inside, and its Quit returns to Social", async () => {
  await id("tab-you").click();
  await id("link-account").click();
  await page.waitForURL(/\/account$/);
  await id("button-account-quit").click({ timeout: 60_000 });
  await page.waitForURL(/\/companion\/$/);
  await signedIn();
  await wait(1500);
});
test("Back closes a dialog, then a page, then the app", async () => {
  await id("button-open-create").click();
  await id("input-room-name").waitFor();
  press("BACK"); // may only close the keyboard
  await wait(1000);
  if (await id("input-room-name").count()) press("BACK");
  await id("input-room-name").waitFor({ state: "detached" });
  await id("tab-explore").click();
  await id("button-pane-users").click();
  await id("button-phone-back").waitFor(); await wait(500); await picture("2b-users");
  press("BACK"); await onTab("explore"); await picture("2c-explore");
  press("BACK"); await onTab("chats");
  assert(inFront());
  press("BACK");
  await until("the app to leave", () => !inFront());
});
test("messages are announced while it is closed, without making anyone look online", async () => {
  const seen = async () => (await ask("admin", "GET", "/api/users")).find((user) => user.username === ANN).lastSeen;
  await wait(4000); // what the page asked while the app was still sliding away counts as being there
  const before = await seen();
  await ask("admin", "POST", "/companion/api/desktop/action", { action: "send", source: "dm", target: ANN, body: "are you there?" });
  await ask("admin", "POST", "/companion/api/desktop/action", { action: "send", source: "global", body: `hello @${ANN}` });
  // The site keeps the public chat for 15 seconds, and writes down when somebody was there at most every 30.
  await wait(Math.max(16_000, Date.parse(before) + 32_000 - Date.now()));
  // The emulator's Wi-Fi drops out at times. A phone would look again later, and so does this.
  await until("both notifications", async () => {
    shell(`cmd jobscheduler run -f ${APP} 1`); await wait(5000);
    const all = notes().join(); return all.includes("are you there?") && all.includes(`hello @${ANN}`);
  }, 90);
  assert.equal(await seen(), before, "looking for messages is not being online");
  const count = notes().length;
  shell("cmd statusbar expand-notifications"); await wait(1500); await picture("3-notifications");
  shell("cmd statusbar collapse");
  shell(`cmd jobscheduler run -f ${APP} 1`); await wait(4000);
  assert.equal(notes().length, count, "nothing is announced twice");
});
test("a phone that was turned away at first gets pushes without being opened", async () => {
  refusing = false; // first, or everything after this fails too when this does
  assert(!inFront());
  await until("the phone to be known to the site", async () => { shell(`cmd jobscheduler run -f ${APP} 1`); await wait(4000); return pushLog().includes("push is on"); }, 90)
    .catch((error) => { throw new Error(error.message + ": " + pushLog()); });
});
test("tapping several folded together shows them in the Pinboard", async () => {
  shell("cmd statusbar expand-notifications"); await wait(1500);
  await device.tap({ text: /are you there\?/ }, { timeout: 15_000 });
  await until("the app", inFront);
  await onTab("pinboard");
  await page.getByText("are you there?").first().waitFor();
  await until("the notifications to go", () => notes().length === 0);
  await wait(1000); await picture("4-pinboard");
});
test("tapping a single one opens that conversation", async () => {
  // Just before leaving, when the page hasn't looked again yet.
  await ask("admin", "POST", "/companion/api/desktop/action", { action: "send", source: "dm", target: ANN, body: "second message" });
  press("HOME");
  await until("the notification", async () => { shell(`cmd jobscheduler run -f ${APP} 1`); await wait(5000); return notes().join().includes("second message"); }, 90);
  assert.equal(notes().length, 1, "only what is new");
  shell("cmd statusbar expand-notifications"); await wait(1500);
  await device.tap({ text: /second message/ }, { timeout: 15_000 });
  await until("the app", inFront);
  await until("the conversation", async () => (await id("text-chat-title").textContent()).includes(ADMIN));
  await page.getByText("second message").last().waitFor();
  await wait(1000); await picture("4-conversation");
});
test("a push brings a message within seconds", async () => {
  press("HOME"); await until("the app to leave", () => !inFront()); await wait(1500);
  await ask("admin", "POST", "/companion/api/desktop/action", { action: "send", source: "dm", target: ANN, body: "right away" });
  const began = Date.now(); push();
  await until("the notification", () => notes().join().includes("right away"), 15);
  console.log(`      after ${Date.now() - began} ms`);
  launch(); await until("the app", inFront);
});
let room;
test("voice asks for the microphone and goes on in the background", async () => {
  room = await ask("ann", "POST", "/companion/api/desktop/action", { action: "createRoom", name: "Phone room" });
  await ask("ann", "POST", "/companion/api/desktop/action", { action: "createChannel", target: room.id, name: "talk", kind: "voice" });
  await page.reload();
  await id(`button-room-${room.id}`).click();
  await page.locator("[data-testid^=button-channel-]", { hasText: "talk" }).click();
  await id("button-voice-join").click();
  await allow("permission_allow_foreground_only_button");
  await id("button-voice-leave").waitFor();
  assert.equal(await id("button-voice-screen-share").count(), 0, "Android web pages cannot share the screen");
  await until("the call service", calling);
  await wait(1000); await picture("5-voice");
  press("HOME");
  await wait(50_000); // people who stop answering are removed from a call after 35 seconds
  assert(calling());
  const state = await ask("ann", "GET", "/companion/api/desktop/state");
  const channel = state.rooms.find((one) => one.id === room.id).channels.find((one) => one.name === "talk");
  const { participants } = await ask("ann", "GET", `/companion/api/desktop/voice?room=${room.id}&channel=${channel.id}&after=0`);
  assert.deepEqual(participants, [ANN], "still in the call");
});
test("its notification leaves the call", async () => {
  shell("cmd statusbar expand-notifications"); await wait(1500); await picture("6-call-notification");
  await device.tap({ text: "Leave" }, { timeout: 15_000 });
  await until("the call to end", () => !calling());
  await until("the app", inFront);
  await id("button-voice-join").waitFor();
});
test("someone calls, and answering starts the call", async () => {
  const ring = async (reply) => {
    const call = await ask("admin", "POST", "/companion/api/desktop/call", { action: "start", to: ANN });
    await id("incoming-call").waitFor({ timeout: 15_000 });
    if (reply === "accept") await picture("6a-called");
    await id(`button-${reply}-call`).click();
    return call.id;
  };
  const state = async (call) => (await ask("admin", "GET", `/companion/api/desktop/call?id=${call}`)).state;
  const declined = await ring("decline");
  await until("declined", async () => (await state(declined)) === "declined");
  const call = await ring("accept");
  await until("the call", calling); assert.equal(await state(call), "answered");
  await id("text-call-with").waitFor(); await picture("6b-on-a-call");
  await id("button-voice-leave").click();
  await until("the end", async () => !calling() && (await state(call)) === "ended");
});
let bobs;
const callAnn = async () => {
  if (bobs) await ask("bob", "POST", "/companion/api/desktop/call", { action: "end", id: bobs }); // still going if a test failed
  return bobs = (await ask("bob", "POST", "/companion/api/desktop/call", { action: "start", to: ANN })).id;
};
const callState = async (call) => (await ask("bob", "GET", `/companion/api/desktop/call?id=${call}`)).state;
test("a call rings while the app is closed, and can be declined there", async () => {
  press("HOME"); await until("the app to leave", () => !inFront()); await wait(1500);
  const call = await callAnn(); push();
  await until("ringing", () => ringing() && notes().join().includes(BOB), 15);
  await wait(1500); await picture("6c-rings");
  shell("input tap 306 427"); // the driver sees nothing of a notification over the screen, so this is where the button is (6c-rings.png)
  await until("declined", async () => (await callState(call)) === "declined");
  await until("quiet", () => !ringing() && !notes().some((note) => note.includes("channel=ring")));
  assert(!inFront(), "nothing opens");
});
test("it stops when the caller gives up, and says who called", async () => {
  const call = await callAnn(); push();
  await until("ringing", ringing, 15);
  await ask("bob", "POST", "/companion/api/desktop/call", { action: "end", id: call }); push();
  await until("quiet", () => !ringing(), 15);
  await until("the missed call", () => notes().join().includes(`Missed call from ${BOB}`), 15);
});
test("it lights up a locked phone, and answering there starts the call", async () => {
  shell("locksettings set-pin 2580");
  try {
    press("POWER");
    await until("the lock", () => /deviceLocked=1/.test(shell("dumpsys trust"))); await wait(2000);
    const call = await callAnn(); push();
    await until("the call screen", () => /CallActivity/.test(front()) && /mWakefulness=Awake/.test(shell("dumpsys power")), 20);
    await wait(1500); await picture("6d-locked");
    assert.match(shell("dumpsys trust"), /deviceLocked=1/, "still locked");
    await device.tap({ text: /^(Answer|ANSWER)$/, clazz: "android.widget.Button" }, { timeout: 15_000 });
    await wait(3000); await picture("6d-pin");
    assert.equal(await callState(call), "ringing", "not answered before the phone is unlocked");
    shell("input text 2580"); press("ENTER");
    await until("the app", () => inFront() && /MainActivity/.test(front()), 20);
    assert.match(shell("dumpsys trust"), /deviceLocked=0/);
    await until("the call", calling, 40); assert.equal(await callState(call), "answered");
    assert(!ringing());
    await id("text-call-with").waitFor(); await picture("6e-answered");
    await wait(1000); await id("button-voice-leave").click();
    await until("the end", async () => !calling() && (await callState(call)) === "ended");
  } finally { shell("locksettings clear --old 2580"); }
});
test("attaching opens the phone's picker", async () => {
  await id("button-phone-back").click();
  await id("button-conversation-global").click();
  await page.locator("[data-testid$=-attach]").first().click();
  await device.wait({ text: "Take a photo" }); await wait(500); await picture("7-choices");
  press("BACK"); await wait(1000);
  await page.locator("[data-testid$=-attach]").first().click(); // still works after changing one's mind
  await device.tap({ text: "Browse files" }, { timeout: 15_000 });
  await until("the picker", () => /documentsui|photopicker|mediamodule|providers\.media/i.test(front()));
  await wait(1000); await picture("7-picker");
  press("BACK");
  await until("the app", inFront);
});
/** Sends what is attached, and says how large the picture is that others then get. */
const sendPicture = async (words) => {
  await page.locator("[data-testid^=preview-][data-testid$=-attachment] img").waitFor({ timeout: 30_000 });
  await page.locator("textarea[data-testid^=input-]").first().fill(words);
  await page.locator("button[data-testid$=-send]:not([disabled])").first().click({ timeout: 30_000 });
  const sent = await until("the picture in the chat", async () => (await ask("admin", "GET", "/companion/api/desktop/messages?source=global")).find((one) => one.body === words && one.imageUrl), 40);
  return page.evaluate(async (url) => { const image = new Image(); image.src = url; await image.decode(); const file = await (await fetch(url)).blob(); return { width: image.naturalWidth, height: image.naturalHeight, size: file.size, type: file.type }; }, sent.imageUrl);
};
test("a photo is taken with the phone's camera and sent", async () => {
  const camera = shell("cmd package resolve-activity --brief -a android.media.action.IMAGE_CAPTURE | tail -1").trim().split("/")[0];
  for (const permission of ["CAMERA", "RECORD_AUDIO", "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"]) try { shell(`pm grant ${camera} android.permission.${permission} 2>/dev/null`); } catch { /* this camera app doesn't ask for it */ }
  await page.locator("[data-testid$=-attach]").first().click();
  await device.tap({ text: "Take a photo" }, { timeout: 15_000 });
  await until("the camera", () => front().includes(camera)); await wait(4000); await picture("7a-camera");
  const done = { res: /.*:id\/(done_button|btn_done|shutter_button_done)/ };
  await until("a photo", async () => { press("CAMERA"); await wait(3000); await device.tap(done, { timeout: 6000 }).catch(() => {}); return inFront(); }, 60).catch(async (error) => { await picture("7a-stuck"); console.log("      " + shell("uiautomator dump /sdcard/ui.xml >/dev/null; cat /sdcard/ui.xml").match(/resource-id="[^"]+"/g)?.join(" ").slice(0, 1500)); throw error; });
  const got = await sendPicture("from the camera");
  console.log("      " + JSON.stringify(got)); assert(got.width > 200 && got.height > 200); await wait(1000); await picture("7b-camera-sent");
});
test("a photo too large for the site is chosen from the phone's photos and sent smaller", async () => {
  const width = 1800, height = 1400, rows = Buffer.alloc((width * 3 + 1) * height); // noise, which doesn't get smaller as a PNG
  for (let y = 0; y < height; y++) randomBytes(width * 3).copy(rows, y * (width * 3 + 1) + 1);
  const part = (name, data) => { const all = Buffer.alloc(data.length + 12); all.writeUInt32BE(data.length); all.write(name, 4, "latin1"); data.copy(all, 8); all.writeUInt32BE(crc32(all.subarray(4, data.length + 8)), data.length + 8); return all; };
  const size = Buffer.alloc(13); size.writeUInt32BE(width); size.writeUInt32BE(height, 4); size.set([8, 2], 8);
  const file = path.join(output, "large.png");
  writeFileSync(file, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", size), part("IDAT", deflateSync(rows, { level: 1 })), part("IEND", Buffer.alloc(0))]));
  adb("push", file, "/sdcard/Pictures/large.png");
  shell("content call --uri content://media --method scan_volume --arg external_primary"); await wait(2000);
  const said = [], hear = (message) => { if (message.type() === "warning") said.push(message.text()); };
  page.on("console", hear);
  for (let turn = 1; turn <= 8; turn++) { // it once failed one time in three
    await page.locator("[data-testid$=-attach]").first().click();
    await device.tap({ text: "Choose from your photos" }, { timeout: 15_000 });
    await until("the phone's photos", () => /photopicker|mediamodule|providers\.media/i.test(front())); await wait(turn === 1 ? 3000 : 1000); if (turn === 1) await picture("7c-photos");
    await device.tap({ res: /.*:id\/icon_thumbnail/ }, { timeout: 15_000 });
    await until("the app", inFront);
    shell("touch /sdcard/Pictures/large.png; content call --uri content://media --method scan_volume --arg external_primary >/dev/null"); // the gallery changes its record
    await page.locator("[data-testid^=preview-][data-testid$=-attachment] img").waitFor({ timeout: 20_000 }).catch((error) => { throw new Error(`time ${turn}: ${said.join() || error.message}`); });
    if (turn < 8) await page.locator("[data-testid$=-remove-attachment]").first().click();
  }
  page.off("console", hear);
  const got = await sendPicture("from my photos");
  console.log("      " + JSON.stringify(got));
  assert(got.size <= 3 * 1024 * 1024); assert.equal(got.width / got.height > 1.2, true); assert.equal(got.type, "image/jpeg");
});
test("other sites open in the browser, not in the app", async () => {
  await page.evaluate(() => { location.href = "https://example.com/"; });
  await until("another app", () => !inFront());
  await wait(6000); // a new phone's browser shows a welcome page first
  await picture("8-browser");
  press("HOME"); launch();
  await until("the app", inFront);
  assert.match(page.url(), /\/companion\/$/);
});
test("turns with the phone", async () => {
  shell("settings put system accelerometer_rotation 0"); shell("settings put system user_rotation 1");
  await until("landscape", () => page.evaluate(() => innerWidth > innerHeight));
  await wait(1000); await picture("9-landscape");
  shell("settings put system user_rotation 0");
  await until("portrait", () => page.evaluate(() => innerWidth < innerHeight));
});
test("says when the site is down, recovers, and stays signed in", async () => {
  cut = true; for (const socket of open) socket.destroy();
  shell(`am force-stop ${APP}`); launch();
  await device.wait({ text: "NO SIGNAL" }, { timeout: 30_000 });
  await picture("10-offline");
  cut = false;
  await device.tap({ text: /^(Try again|TRY AGAIN)$/ });
  await attach();
  await signedIn();
});
test("an invite, a missed call and a newer version are announced while it is closed", async () => {
  press("HOME"); // and at once, before Android has stopped the app
  offered = { version: "9.9.9", code: 999999, file: "" };
  const { id: den } = await ask("admin", "POST", "/companion/api/desktop/action", { action: "createRoom", name: "The Den" });
  await ask("admin", "POST", "/companion/api/desktop/action", { action: "invite", target: den, username: ANN });
  const { id: call } = await ask("admin", "POST", "/companion/api/desktop/call", { action: "start", to: ANN });
  await ask("admin", "POST", "/companion/api/desktop/call", { action: "end", id: call });
  console.log(`      phone ${shell("date +%s.%N").trim()}, computer ${Date.now() / 1000}`);
  await until("all three", async () => {
    shell(`cmd jobscheduler run -f ${APP} 1`); await wait(5000);
    const all = notes().join(); return all.includes("Invitation to The Den") && all.includes(`Missed call from ${ADMIN}`) && all.includes("MaxNet 9.9.9 is out");
  }, 90).catch((error) => { console.log("      job: " + shell(`dumpsys jobscheduler ${APP} | grep -E 'JOB #|Standby|Restricted|Pending' | head -12 || true`)); throw new Error(error.message + "; shown: " + notes().map((note) => note.match(/android\.title=\S* ?\((.*?)\)/)?.[1]).join(" | ")); });
  shell("cmd statusbar expand-notifications"); await wait(1500); await picture("8-announced"); shell("cmd statusbar collapse"); await wait(1000);
  offered = null;
  launch(); await attach();
  await page.locator("[data-testid=button-phone-back], [data-testid=tab-chats]").first().click(); await id("tab-chats").click();
  await page.locator("button", { hasText: ADMIN }).first().click();
  await id("button-accept-room-invite").click();
  await until("the room", async () => (await id("text-chat-title").textContent()).includes("The Den")); await picture("8a-joined");
  await id("button-phone-back").click();
});
test("signing out stops the notifications", async () => {
  await id("tab-you").click();
  await id("button-logout").click();
  await id("button-open-login").waitFor();
  await until("the site to forget this phone", () => shell("logcat -d -s maxnet:I").includes("push is off"), 30);
  await until("the job to stop", () => !shell("dumpsys jobscheduler").match(new RegExp(`JOB #\\S+: \\S+ ${APP}/net\\.moonbat\\.maxnet\\.AlertsJob`)));
});

if (process.env.NEWER_APKS) {
  const installed = () => shell(`dumpsys package ${APP}`).match(/versionName=(\S+)/)?.[1];
  const offer = (version) => { offered = { version, code: Number(version.split(".")[1]) * 100, file: path.join(process.env.NEWER_APKS, `${version}.apk`) }; };
  // The driver ignores the i of a pattern, so these name both spellings.
  /** Agrees in the app, then to whatever Android itself wants to know. Returns what that was. */
  const update = async (version) => {
    shell(`am force-stop ${APP}`); shell(`run-as ${APP} rm -f shared_prefs/maxnet.xml`); // as if an hour had passed
    // The page from the last time can lie under the app, and would show when the update closes that, looking like a new question.
    shell("am force-stop com.android.settings");
    offer(version); launch();
    await device.wait({ text: "Update available" }, { timeout: 30_000 }); await picture(`11-update-${version}`);
    await device.tap({ text: /^(Update|UPDATE)$/, clazz: "android.widget.Button" }, { timeout: 15_000 });
    const asked = [];
    await until(version, async () => {
      if (installed() === version) return true;
      const now = front();
      if (!/packageinstaller|com\.android\.settings/i.test(now)) return false;
      await wait(1000); await picture(`11-asks-${version}-${asked.length}`);
      if (now.includes("com.android.settings")) { asked.push("allow"); await device.tap({ text: "Allow from this source" }, { timeout: 5000 }).catch((error) => console.log("      no switch: " + error.message.split("\n")[0])); await wait(1000); await picture(`11-allowed-${version}`); if (front().includes("com.android.settings")) press("BACK"); }
      else { const button = await Promise.any([/^(Settings|SETTINGS)$/, /^(Update|UPDATE|Install|INSTALL)$/].map((text) => device.tap({ text }, { timeout: 5000 }).then(() => text.source))).catch(() => "nothing"); asked.push(button); }
      await wait(1500);
      return false;
    }, 90).finally(() => console.log(`      ${version}: Android asked ${asked.join(", ") || "nothing"}`));
    return asked;
  };
  test("looks for a newer version when someone asks", async () => {
    offered = null; await id("tab-you").click();
    assert.match(await id("text-app-version").textContent(), /^Version \d+\.\d+\.\d+/);
    await id("button-check-update").click(); await page.getByText("You have the newest version.").waitFor(); await picture("11-no-update");
    offer("0.2.0"); await id("button-check-update").click();
    await device.wait({ text: "Update available" }, { timeout: 30_000 }); await picture("11-asked-update");
    press("BACK"); await id("tab-chats").click();
  });
  test("a newer version is offered and installs", async () => {
    await update("0.2.0");
    await until("a notification to open it again", () => notes().join().includes("now version 0.2.0")); await picture("11-updated");
  });
  test("the next one installs without a question from Android", async () => {
    await wait(31_000); // Android wants half a minute between two
    assert.deepEqual(await update("0.3.0"), []);
    // The driver can't get back into an app that was replaced, so its log has to tell that the page came up.
    const came = () => shell("logcat -d -s maxnet:I").split(`"type":"ready"`).length; const before = came(); launch();
    await until("the page in the new version", () => inFront() && came() > before, 40); await picture("11-newest");
  });
}
test("never crashed or stopped responding", async () => {
  assert.equal(shell(`logcat -d -b crash,events | grep -E 'am_crash|am_anr|FATAL' | grep ${APP} || true`).trim(), "");
});

let failed = 0;
try {
  await ask("admin", "POST", "/api/auth/signup", { username: ADMIN, password: PASSWORD });
  await ask("ann", "POST", "/api/auth/signup", { username: ANN, password: PASSWORD });
  await ask("bob", "POST", "/api/auth/signup", { username: BOB, password: PASSWORD });
  // A slow emulator's home screen can stop responding, and the box about it covers the app.
  shell("settings put global hide_error_dialogs 1");
  adb("reverse", "tcp:3000", `tcp:${relay.address().port}`);
  adb("install", "-r", path.join(here, "..", "app", "build", "outputs", "apk", "debug", "app-debug.apk"));
  // The first tap installs the driver's helper on the phone, which can take longer than a tap may.
  const began = Date.now();
  for (let turn = 1; ; turn++) {
    shell("am start -W -a android.settings.SETTINGS");
    try { await device.wait({ pkg: "com.android.settings" }, { timeout: 60_000 }); break; }
    catch (error) {
      console.log("      no settings yet, in front: " + shell("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' || true").trim().replace(/\s+/g, " "));
      await picture(`fail-settings-${turn}`).catch(() => {});
      if (turn === 4) throw error;
      press("HOME");
    }
  }
  console.log(`      the helper took ${Math.round((Date.now() - began) / 1000)} s to start`);
  press("HOME");
  for (const [name, run] of tests) {
    let late;
    try {
      await Promise.race([run(), new Promise((_, stop) => { late = setTimeout(() => stop(new Error("Took more than 5 minutes")), 300_000); })]);
      console.log(`ok    ${name}`);
    }
    catch (error) {
      failed++;
      console.log(`FAIL  ${name}\n      ${String(error.stack).split("\n").slice(0, 8).join("\n      ")}`);
      console.log("      in front: " + shell("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' || true").trim().replace(/\s+/g, " "));
      await picture(`fail-${failed}`).catch(() => {});
      press("WAKEUP"); shell("wm dismiss-keyguard"); shell("cmd statusbar collapse"); launch(); await Promise.race([attach().catch(() => {}), wait(60_000)]);
    } finally { clearTimeout(late); }
  }
  console.log(shell("logcat -d -s maxnet:I | tail -200"));
  if (failed) console.log(shell("logcat -d | grep -E 'GCM|Checkin|FirebaseM|FirebaseI|AUTHENTICATION_FAILED' | tail -60 || true"));
  if (failed) console.log(shell("logcat -d -t 400 | grep -E 'AndroidRuntime|chromium' | tail -60 || true"));
} finally {
  relay.close();
  site.stdin.write("q\n");
  await until("the site to stop", () => site.exitCode !== null, 30).catch(() => site.kill());
}
console.log(failed ? `${failed} failed` : "PASS");
process.exit(failed ? 1 : 0);
