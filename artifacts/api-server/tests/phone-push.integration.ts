// Waking phones through Google's push service, with Google played by this test.
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pool } from "@workspace/db";
import { ensureCompanionSchema } from "../src/companion/schema";
import { ensureSchema } from "../src/lib/ensure-schema";
import { addPhone, phonePushReady, removePhone, wakePhones } from "../src/lib/phone-push";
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
  console.log("PASS: phones are woken without telling Google what for, and only while they are known");
} finally { globalThis.fetch = real; Date.now = clock; rmSync(file, { force: true }); await pool.end(); }
