import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pool } from "@workspace/db";
import webpush from "web-push";
import { invalidatePublicSite } from "../companion/lib/maxnet";
import { logger } from "./logger";
import { ensureVapid } from "./vapid";

// Wakes the Android app through Google's push service (Firebase). Google learns only that a phone
// should look at this site. The app then asks the site itself what is new, or who is calling.
// The key stays on this computer. Without one, phones look by themselves about every 15 minutes.
// MaxNet Social on an iPhone's Home Screen is woken the same way, through its browser's push service, which needs no key.
const keyFile = () => path.resolve(process.env.FIREBASE_KEY_FILE || path.join(homedir(), ".local/share/photo-desktop/firebase-key.json"));
const TOKENS = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const RECHECK = 60_000;
const MOST_PHONES = 10;

type Pass = { project: string; token: string; until: number };
let pass: Pass | null = null;
let asking: Promise<Pass | null> | null = null;
let failedAt = 0;
let said = "";
const say = (problem: string) => { if (problem !== said) { said = problem; logger.warn(`Phone notifications: ${problem}`); } };

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function askForPass(): Promise<Pass | null> {
  let text: string;
  try { text = await readFile(keyFile(), "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") say(`${keyFile()} can't be read.`);
    return null; // not set up
  }
  try {
    const key = JSON.parse(text) as Record<string, unknown>;
    if (key.type !== "service_account" || typeof key.private_key !== "string" || typeof key.client_email !== "string" || !/^[a-z0-9-]+$/.test(String(key.project_id)))
      throw new Error(`${keyFile()} isn't a private key from Firebase.`);
    const now = Math.floor(Date.now() / 1000);
    const claim = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: key.client_email, scope: SCOPE, aud: TOKENS, iat: now, exp: now + 3600 })}`;
    const signature = createSign("RSA-SHA256").update(claim).sign(key.private_key, "base64url");
    const answer = await fetch(TOKENS, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${claim}.${signature}` }),
    });
    const reply = await answer.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: string };
    if (!answer.ok || !reply.access_token) throw new Error(`Google refused the key (${answer.status} ${reply.error ?? ""}).`);
    said = "";
    return { project: String(key.project_id), token: reply.access_token, until: Date.now() + Math.max(60, (reply.expires_in ?? 3600) - 300) * 1000 };
  } catch (error) { say(error instanceof Error ? error.message : "failed"); return null; } // never the key itself
}

async function getPass(): Promise<Pass | null> {
  if (pass && pass.until > Date.now()) return pass;
  pass = null;
  if (Date.now() - failedAt < RECHECK) return null;
  asking ??= askForPass().then((got) => { pass = got; if (!got) failedAt = Date.now(); return got; }).finally(() => { asking = null; });
  return asking;
}

/** Whether phones can be woken at once: the key is in place and Google accepts it. */
export const phonePushReady = async () => !!(await getPass());

export async function addPhone(userId: number, token: string): Promise<void> {
  // A phone belongs to whoever signed in on it last.
  await pool.query(`INSERT INTO companion_phones (token,user_id) VALUES ($1,$2)
    ON CONFLICT (token) DO UPDATE SET user_id=$2,seen_at=now()`, [token, userId]);
  await pool.query("DELETE FROM companion_phones WHERE user_id=$1 AND token NOT IN (SELECT token FROM companion_phones WHERE user_id=$1 ORDER BY seen_at DESC LIMIT $2)", [userId, MOST_PHONES]);
}
/** The token is known only to the phone and Google, so it is enough to take that phone off. */
export const removePhone = async (token: string): Promise<void> => { await pool.query("DELETE FROM companion_phones WHERE token=$1", [token]); };

// The push services of the browsers there are. This computer sends nothing anywhere else, whatever it is told.
const BROWSERS = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)\/[\w\-./:=?&%~]{10,1500}$/;
/** Where a browser can be woken, as it is kept among the phones. Null when it isn't one. */
export function browserToken(said: unknown): string | null {
  const { endpoint, keys } = (said ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const key = (value: unknown, bytes: number) => typeof value === "string" && /^[\w-]+=*$/.test(value) && Buffer.from(value, "base64url").length === bytes;
  if (typeof endpoint !== "string" || !BROWSERS.test(endpoint) || !key(keys?.p256dh, 65) || !key(keys?.auth, 16)) return null;
  return "web:" + JSON.stringify({ endpoint, keys: { p256dh: keys!.p256dh, auth: keys!.auth } });
}
async function wakeBrowser(token: string, urgent: boolean): Promise<void> {
  if (!(await ensureVapid())) return;
  // Kept for a day: unlike the Android app, it never looks by itself.
  try { await webpush.sendNotification(JSON.parse(token.slice(4)), "look", { TTL: 86_400, urgency: urgent ? "high" : "normal", timeout: 15_000 }); }
  catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) await removePhone(token); // taken off that phone
    else logger.warn({ status }, "Waking a browser failed");
  }
}

async function wake(token: string, urgent: boolean, again = true): Promise<void> {
  if (token.startsWith("web:")) return wakeBrowser(token, urgent);
  const now = await getPass();
  if (!now) return;
  let answer: Response;
  try {
    answer = await fetch(`https://fcm.googleapis.com/v1/projects/${now.project}/messages:send`, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${now.token}`, "Content-Type": "application/json" },
      // A phone that was off for longer looks by itself. No collapse_key: Google allows those only once every three minutes.
      body: JSON.stringify({ message: { token, data: { look: "1" }, android: { priority: urgent ? "HIGH" : "NORMAL", ttl: "600s" } } }),
    });
  } catch {
    if (again) return wake(token, urgent, false);
    say("Google can't be reached.");
    return;
  }
  if (answer.ok) { await answer.body?.cancel(); said = ""; return; }
  const reply = await answer.json().catch(() => ({})) as { error?: { status?: string; details?: { errorCode?: string }[] } };
  const reason = reply.error?.details?.find((one) => one.errorCode)?.errorCode ?? reply.error?.status ?? "";
  if (answer.status === 404 || reason === "UNREGISTERED") { await removePhone(token); return; } // the app was removed from it
  if (answer.status === 401 && again) { pass = null; return wake(token, urgent, false); }
  if (answer.status >= 500 && again) { await new Promise((done) => setTimeout(done, 1000)); return wake(token, urgent, false); }
  say(`Google answered ${answer.status} ${reason}.`);
}

/** Lets someone's phones look for what is new. `urgent` also gets through to a sleeping phone at once. */
export async function wakePhones(who: { username: string } | { id: number }, urgent: boolean): Promise<void> {
  // The app asks within a second, so it must not get what the site remembered from before.
  for (const kept of ["/chat?", "/news"]) invalidatePublicSite(kept);
  try {
    const { rows } = "id" in who
      ? await pool.query("SELECT token FROM companion_phones WHERE user_id=$1", [who.id])
      : await pool.query("SELECT p.token FROM companion_phones p JOIN users u ON u.id=p.user_id WHERE u.username=$1", [who.username]);
    await Promise.all(rows.map((row) => wake(row.token, urgent)));
  } catch (error) { logger.warn({ err: error }, "Phone notification failed"); }
}
