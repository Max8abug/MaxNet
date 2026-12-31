import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { signApk } from "./apk-signing.ts";

// GitHub builds the Android app whenever its code changes (.github/workflows/android-release.yml)
// but cannot sign it. This site does, with a key it makes once and that never leaves this computer.
// Phones only accept updates signed with that same key.
const RELEASE = "https://github.com/Max8abug/MaxNet/releases/download/android/";
const CHECK_EVERY = 10 * 60_000;
const LARGEST = 100 * 1024 * 1024;

export type AndroidApp = { code: number; version: string; build: string; size: number };
const folder = () => path.resolve(process.env.ANDROID_APP_DIR || path.join(homedir(), ".local/share/photo-desktop/android"));
const file = (name: string) => path.join(folder(), name);
export const androidAppFile = (app: AndroidApp) => file(`MaxNet-${app.build}.apk`);

async function signingKey() {
  const read = () => Promise.all([readFile(file("key/key.pem"), "utf8"), readFile(file("key/certificate.pem"), "utf8")]);
  try { return await read(); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  // Made aside and moved into place whole. The move fails if a key is there after all, so one is never replaced.
  const made = await mkdtemp(file("making-key-"));
  try {
    await promisify(execFile)("openssl", ["req", "-x509", "-newkey", "rsa:3072", "-sha256", "-nodes", "-days", "12000", "-subj", "/CN=MaxNet",
      "-keyout", path.join(made, "key.pem"), "-out", path.join(made, "certificate.pem")], { timeout: 60_000 });
    await rename(made, file("key"));
  } finally { await rm(made, { recursive: true, force: true }); }
  return read();
}

async function get(name: string) {
  const answer = await fetch(RELEASE + name, { signal: AbortSignal.timeout(60_000) });
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${name}.`);
  if (Number(answer.headers.get("content-length")) > LARGEST) throw new Error(`${name} is too large.`);
  return Buffer.from(await answer.arrayBuffer());
}

let current: AndroidApp | null = null;
let checked = 0;
let checking: Promise<void> | null = null;

async function check() {
  await mkdir(folder(), { recursive: true, mode: 0o700 });
  current ??= await readFile(file("app.json"), "utf8").then((text) => JSON.parse(text) as AndroidApp, () => null);
  const newest = await get("version.txt");
  if (!newest) return; // nothing has been built yet
  const found = /^(\d+) (\d+\.\d+\.\d+) ([a-f0-9]{64})$/.exec(newest.toString("utf8").trim());
  if (!found) throw new Error("The newest version could not be read.");
  const [, code, version, build] = found;
  if (current && (current.build === build || Number(code) <= current.code)) return;
  const unsigned = await get("android-unsigned.apk");
  if (!unsigned || createHash("sha256").update(unsigned).digest("hex") !== build) throw new Error("The newest app is still being published.");
  const [key, certificate] = await signingKey();
  const signed = signApk(unsigned, key, certificate);
  const next: AndroidApp = { code: Number(code), version, build, size: signed.length };
  await writeFile(androidAppFile(next) + ".part", signed);
  await rename(androidAppFile(next) + ".part", androidAppFile(next));
  await writeFile(file("app.json.part"), JSON.stringify(next));
  await rename(file("app.json.part"), file("app.json"));
  const old = current;
  current = next;
  if (old) await rm(androidAppFile(old), { force: true });
}

/** The newest app this site can offer, or null. Looks for a newer one at most every ten minutes. */
export async function androidApp(): Promise<AndroidApp | null> {
  if (process.env.ANDROID_APP === "off") return null;
  if (Date.now() - checked >= CHECK_EVERY) {
    checking ??= check()
      .catch((error) => console.error("Android app:", error instanceof Error ? error.message : error))
      .finally(() => { checked = Date.now(); checking = null; });
    // With one to offer already, nobody waits for the next.
    if (!current) await checking;
  }
  return current;
}
