// Waking phones through Google's push service, with Google played by this test.
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import webpush from "web-push";
import { pool } from "@workspace/db";
import { ensureCompanionSchema } from "../src/companion/schema";
import { ensureSchema } from "../src/lib/ensure-schema";
import { addPhone, browserToken, phonePushReady, removePhone, wakePhones } from "../src/lib/phone-push";
import { sendPushToUser } from "../src/lib/push";

const file = path.join(tmpdir(), `firebase-${process.pid}.json`);
process.env.FIREBASE_KEY_FILE = file;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const sent: any[] = [];
let passes = 0, answers: [number, object][] = [];
const real = globalThis.fetch, clock = Date.now;
globalThis.fetch = async (url: any, options: any) => {
  if (String(url) === "https://oauth2.googleapis.com/token") {
    const [head, claim, signature] = new URLSearchParams(options.body).get("assertion")!.split(".");
    assert(createVerify("RSA-SHA256").update(`${head}.${claim}`).verify(publicKey, signature!, "base64url"), "signed with the key");
    assert.equal(JSON.parse(Buffer.from(claim!, "base64url").toString()).iss, "push@maxnet-test.iam.gserviceaccount.com");
    return Response.json({ access_token: `pass-${++passes}`, expires_in: 3600 });
  }
  assert.equal(String(url), "https://fcm.googleapis.com/v1/projects/maxnet-test/messages:send");
  sent.push({ ...JSON.parse(options.body).message, pass: options.headers.Authorization, text: options.body });
  const [status, body] = answers.shift() ?? [200, {}];
  return Response.json(body, { status });
};
const settled = async () => { for (let last = -1; last !== sent.length;) { last = sent.length; await new Promise((done) => setTimeout(done, 150)); } };
const tokens = async () => (await pool.query("SELECT token,user_id FROM companion_phones ORDER BY token")).rows;
let identity = ""; const details = webpush.setVapidDetails; (webpush as any).setVapidDetails = (who: string, ...keys: [string, string]) => { identity = who; details(who, ...keys); };
try {
  await ensureSchema(); await ensureCompanionSchema();
  const person = async (name: string) => (await pool.query("INSERT INTO users (username,password_hash) VALUES ($1,'x') RETURNING id", [name])).rows[0].id as number;
  const ann = await person("PushAnn"), bob = await person("PushBob");
  const phone = (n: number) => `phone-${String(n).padStart(2, "0")}:${"a".repeat(40)}`;

  await addPhone(ann, phone(1));
  await wakePhones({ username: "PushAnn" }, true);
  assert.equal(sent.length, 0, "nothing is sent without a key"); assert.equal(await phonePushReady(), false);
  writeFileSync(file, JSON.stringify({ type: "service_account", project_id: "maxnet-test", private_key: privateKey, client_email: "push@maxnet-test.iam.gserviceaccount.com" }));
  assert.equal(await phonePushReady(), false, "not asked again at once");
  Date.now = () => clock() + 61_000;
  assert.equal(await phonePushReady(), true, "found without a restart");

  await sendPushToUser("PushAnn", { title: "New message from PushBob", body: "a secret", kind: "dm", tag: "dm:PushBob" }); await settled();
  assert.equal(sent.length, 1); assert.equal(sent[0].token, phone(1)); assert.equal(sent[0].android.priority, "HIGH");
  assert.doesNotMatch(sent[0].text, /secret|Push|message from/, "Google isn't told what or who");
  await sendPushToUser("PushAnn", { title: "x", body: "x", kind: "chat-message" });
  await sendPushToUser("PushAnn", { title: "x", body: "x", kind: "dm", tag: "dm-group:1" }); await settled();
  assert.equal(sent.length, 1, "not for what the app doesn't show");
  await sendPushToUser("PushAnn", { title: "x", body: "x", kind: "site-news" }); await settled();
  assert.equal(sent[1].android.priority, "NORMAL"); assert.equal(passes, 1, "one pass for many messages");
  await pool.query(`UPDATE users SET notification_preferences='{"push":{"directMessages":false}}' WHERE id=$1`, [ann]);
  await sendPushToUser("PushAnn", { title: "x", body: "x", kind: "dm" }); await settled();
  assert.equal(sent.length, 2, "turned off in the settings");

  answers = [[401, {}]]; await wakePhones({ id: ann }, true);
  assert.equal(sent.length, 4); assert.equal(sent[3].pass, "Bearer pass-2", "a new pass when Google wants one");
  answers = [[503, {}]]; await wakePhones({ id: ann }, true); assert.equal(sent.length, 6, "tries once more");
  answers = [[403, { error: { status: "PERMISSION_DENIED" } }]]; await wakePhones({ id: ann }, true);
  assert.equal((await tokens()).length, 1, "a refusal doesn't forget the phone");
  answers = [[404, { error: { details: [{ errorCode: "UNREGISTERED" }] } }]]; await wakePhones({ id: ann }, true);
  assert.equal((await tokens()).length, 0, "the app was removed from that phone");

  await addPhone(ann, phone(1)); await addPhone(bob, phone(1));
  assert.deepEqual(await tokens(), [{ token: phone(1), user_id: bob }], "belongs to who signed in last");
  await removePhone(phone(1));
  for (let n = 1; n <= 12; n++) await addPhone(ann, phone(n));
  assert.equal((await tokens()).length, 10); assert.equal((await tokens())[0].token, phone(3), "the oldest go");

  // MaxNet Social on a Home Screen, woken through its browser. The push service is played by this test too.
  const browser = (endpoint: string) => ({ endpoint, expirationTime: null, keys: { p256dh: Buffer.alloc(65, 4).toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") } });
  const apple = "https://web.push.apple.com/QGuQyavXutnMH-abcdef";
  for (const bad of ["http://web.push.apple.com/abcdefghijkl", "https://web.push.apple.com.evil.example/abcdefghijkl", "https://127.0.0.1/abcdefghijklmn", "https://evil.example/web.push.apple.com/abcdef", "https://web.push.apple.com@evil.example/abcdefgh"]) assert.equal(browserToken(browser(bad)), null, bad);
  assert.equal(browserToken({ endpoint: apple, keys: { p256dh: "short", auth: "x" } }), null); assert.equal(browserToken(null), null);
  const woken: any[] = []; let refuse = 0;
  (webpush as any).sendNotification = async (subscription: any, text: string, options: any) => { woken.push({ subscription, text, options }); if (refuse) throw Object.assign(new Error("gone"), { statusCode: refuse }); };
  await addPhone(bob, browserToken(browser(apple))!);
  const before = sent.length;
  await sendPushToUser("PushBob", { title: "New message from PushAnn", body: "a secret", kind: "dm", tag: "dm:PushAnn" }); await settled();
  assert.equal(sent.length, before, "Google isn't asked for a browser"); assert.equal(woken.length, 1);
  assert.equal(woken[0].subscription.endpoint, apple); assert.equal(woken[0].options.urgency, "high"); assert.doesNotMatch(woken[0].text, /secret|Push/);
  assert.match(identity, /^(https:|mailto:(?!.*\.local$))/, "Apple refuses made-up addresses");
  refuse = 500; await wakePhones({ id: bob }, true); assert.equal((await tokens()).filter((one) => one.user_id === bob).length, 1, "a hiccup doesn't forget it");
  refuse = 410; await wakePhones({ id: bob }, true); assert.equal((await tokens()).filter((one) => one.user_id === bob).length, 0, "taken off the Home Screen");
  console.log("PASS: phones are woken without telling Google what for, and only while they are known");
} finally { globalThis.fetch = real; Date.now = clock; rmSync(file, { force: true }); await pool.end(); }
