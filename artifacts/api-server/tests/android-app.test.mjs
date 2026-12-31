import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { mock } from "node:test";

const dir = await mkdtemp(path.join(tmpdir(), "android-app-"));
test.after(() => rm(dir, { recursive: true, force: true }));
process.env.ANDROID_APP_DIR = path.join(dir, "android");
mock.timers.enable({ apis: ["Date"], now: 1e12 });
mock.method(console, "error", () => {});
const later = () => mock.timers.tick(11 * 60_000);

// An empty zip with some bytes in front is enough to sign.
const unsigned = (text) => {
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0);
  const entries = Buffer.alloc(2_500_000, text); end.writeUInt32LE(entries.length, 16);
  return Buffer.concat([entries, end]);
};
const sum = (bytes) => createHash("sha256").update(bytes).digest("hex");
let release = {}, asked = 0;
mock.method(globalThis, "fetch", async (url) => {
  asked++;
  const body = release[String(url).split("/").pop()];
  return body === undefined ? new Response("", { status: 404 }) : new Response(body);
});
const publish = (code, version, app, hash = sum(app)) => { release = { "android-unsigned.apk": app, "version.txt": `${code} ${version} ${hash}\n` }; };
const { androidApp, androidAppFile } = await import("../src/lib/android-app.ts");
const settle = () => new Promise((done) => setTimeout(done, 300));

test("nothing is offered until GitHub has built it, and GitHub is not asked again at once", async () => {
  assert.equal(await androidApp(), null);
  assert.equal(await androidApp(), null);
  assert.equal(asked, 1);
});

let key;
test("a new build is signed with a key made once and kept private", async () => {
  later(); publish(101, "0.1.1", unsigned("a"));
  const [app, same] = await Promise.all([androidApp(), androidApp()]);
  assert.deepEqual(app, same);
  assert.equal(app.version, "0.1.1");
  const signed = await readFile(androidAppFile(app));
  assert.equal(signed.length, app.size);
  const directory = signed.readUInt32LE(signed.length - 6);
  assert.equal(signed.toString("latin1", directory - 16, directory), "APK Sig Block 42");
  assert.equal(signed.readUInt32LE(signed.length - 22), 0x06054b50);
  key = await readFile(path.join(dir, "android/key/key.pem"), "utf8");
  assert.equal((await stat(path.join(dir, "android/key"))).mode & 0o077, 0);
});

test("a damaged or half-published build leaves the last one in place", async () => {
  later(); publish(102, "0.1.2", unsigned("b"), sum("something else"));
  await androidApp(); await settle();
  assert.equal((await androidApp()).version, "0.1.1");
});

test("an update uses the same key and clears the old file away", async () => {
  later(); publish(102, "0.1.2", unsigned("b"));
  assert.equal((await androidApp()).version, "0.1.1", "nobody waits for the update");
  await settle();
  assert.equal((await androidApp()).version, "0.1.2");
  assert.equal(await readFile(path.join(dir, "android/key/key.pem"), "utf8"), key);
  assert.equal((await readdir(path.join(dir, "android"))).filter((name) => name.endsWith(".apk")).length, 1);
});

test("an older build is ignored", async () => {
  later(); publish(101, "0.1.1", unsigned("a"));
  await androidApp(); await settle();
  assert.equal((await androidApp()).version, "0.1.2");
});
