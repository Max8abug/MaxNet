import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { siteConnection } from "./site-connection";

export const SITE_URL = "https://moonbat.ddns.net";
const COOKIE_NAME = "maxnet_companion";
const LIFETIME = 30 * 24 * 60 * 60 * 1000;

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new HttpError(503, "Server session encryption is not configured.");
  return createHash("sha256").update(secret).digest();
}

function seal(cookie: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({ cookie, expires: Date.now() + LIFETIME })), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

// The website's own cookies. On the self-hosted server both apps share one
// address, so the companion uses the website's session: signing in or out in
// either place counts for both.
const SESSION_COOKIE = "connect.sid";
const DEVICE_COOKIE = "pd_device";

function pickCookies(header: string | undefined, names: string[]) {
  return (header ?? "").split(";").map(s => s.trim())
    .filter(part => names.some(name => part.startsWith(`${name}=`) && part.length > name.length + 1)).join("; ");
}

/** The browser's website session, when this server is also the website. */
function sharedCookie(req: Request): string {
  return siteConnection() && pickCookies(req.headers.cookie, [SESSION_COOKIE])
    ? pickCookies(req.headers.cookie, [SESSION_COOKIE, DEVICE_COOKIE]) : "";
}

/** Identifies the browser for a new sign-in, without reusing its old session. */
export function deviceCookie(req: Request): string {
  return siteConnection() ? pickCookies(req.headers.cookie, [DEVICE_COOKIE]) : "";
}

/** Gives the browser the website's own cookies. False when there is no session to share. */
export function shareSession(res: Response, setCookies: string[]): boolean {
  const lines = setCookies.filter(line => pickCookies(line.split(";")[0], [SESSION_COOKIE, DEVICE_COOKIE]));
  if (!siteConnection() || !lines.some(line => line.startsWith(`${SESSION_COOKIE}=`))) return false;
  for (const line of lines) res.append("Set-Cookie", line);
  clearSiteCookie(res);
  return true;
}

/** Turns a sign-in made before sessions were shared into the shared one. */
export function adoptOldSession(req: Request, res: Response) {
  if (!siteConnection() || sharedCookie(req)) return;
  const old = sealedCookie(req);
  if (!pickCookies(old, [SESSION_COOKIE])) return;
  const names = deviceCookie(req) ? [SESSION_COOKIE] : [SESSION_COOKIE, DEVICE_COOKIE];
  const secure = process.env.COOKIE_SECURE === "true" ? "; Secure" : "";
  shareSession(res, pickCookies(old, names).split("; ").map(pair => {
    const age = pair.startsWith(`${DEVICE_COOKIE}=`) ? 365 * 24 * 60 * 60 : LIFETIME / 1000;
    return `${pair}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure}`;
  }));
}

/** Every session this browser holds, so signing out leaves none behind. */
export function allSiteCookies(req: Request): string[] {
  return [sharedCookie(req), sealedCookie(req)].filter(Boolean);
}

export function clearAllSiteCookies(res: Response) {
  if (siteConnection()) res.clearCookie(SESSION_COOKIE, { path: "/" });
  clearSiteCookie(res);
}

export function siteCookie(req: Request): string {
  return sharedCookie(req) || sealedCookie(req);
}

function sealedCookie(req: Request): string {
  try {
    const raw = req.headers.cookie?.split(";").map(s => s.trim()).find(s => s.startsWith(COOKIE_NAME + "="))?.slice(COOKIE_NAME.length + 1);
    if (!raw) return "";
    const data = Buffer.from(raw, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    const value = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString());
    return value.expires > Date.now() && typeof value.cookie === "string" ? value.cookie : "";
  } catch { return ""; }
}

export function saveSiteCookie(req: Request, res: Response, cookie: string) {
  res.cookie(COOKIE_NAME, seal(cookie), {
    httpOnly: true,
    secure: req.secure || req.headers["x-forwarded-proto"] === "https",
    sameSite: "lax",
    maxAge: LIFETIME,
    path: "/companion",
  });
}

export function clearSiteCookie(res: Response) { res.clearCookie(COOKIE_NAME, { path: "/companion" }); }

export function mergeCookies(current: string, incoming: string[]) {
  const jar = new Map(current.split(";").filter(Boolean).map(part => {
    const at = part.indexOf("=");
    return [part.slice(0, at).trim(), part.slice(at + 1)] as const;
  }));
  for (const line of incoming) {
    const part = line.split(";")[0]!;
    const at = part.indexOf("=");
    if (at > 0) jar.set(part.slice(0, at), part.slice(at + 1));
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

export async function siteFetch(path: string, cookie = "", method = "GET", payload?: unknown) {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.includes("..")) {
    throw new HttpError(400, "Invalid site API path.");
  }
  let response: globalThis.Response;
  const local = siteConnection();
  try {
    response = await fetch(`${local?.origin ?? SITE_URL}/api${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
        ...(payload !== undefined ? { "Content-Type": "application/json" } : {}),
        // This is a loopback-only, server-created proxy hop to the website's
        // existing auth/session middleware. Preserve secure-cookie handling
        // and IP-ban/account-audit behavior without trusting client headers.
        ...(local ? {
          "X-Forwarded-Host": new URL(SITE_URL).host,
          "X-Forwarded-Proto": "https",
          ...(local.clientIp ? { "X-Forwarded-For": local.clientIp } : {}),
          ...(local.background ? { "X-MaxNet-Background": "1" } : {}),
        } : {}),
      },
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(18000),
    });
  } catch { throw new HttpError(502, "MaxNet is unreachable. Your website or network may be offline; try again shortly."); }
  if (!response.headers.get("content-type")?.includes("application/json")) throw new HttpError(502, "This feature is not available from the current MaxNet server.");
  const data: any = await response.json();
  if (!response.ok) throw new HttpError(response.status, typeof data?.error === "string" ? data.error : "MaxNet rejected the request.");
  const setCookies = response.headers.getSetCookie();
  return { data, setCookies, cookie: mergeCookies(cookie, setCookies) };
}

export type MaxNetServicePreference = "website" | "companion_app" | "both";
export interface Identity {
  id: number;
  username: string;
  avatarUrl?: string | null;
  bio?: string | null;
  timeZone?: string | null;
  servicePreference?: MaxNetServicePreference | null;
  isAdmin?: boolean;
}

export async function identity(req: Request): Promise<Identity | null> {
  const cookie = siteCookie(req);
  if (!cookie) return null;
  const { data } = await siteFetch("/auth/me", cookie);
  return data.user && Number.isInteger(data.user.id) && typeof data.user.username === "string" ? data.user : null;
}

export async function requireIdentity(req: Request) {
  const user = await identity(req);
  if (!user) throw new HttpError(401, "Sign in with your MaxNet account to continue.");
  return user;
}

// Only public responses are cached. Never share authenticated responses between users.
const publicCache = new Map<string, { until: number; data: unknown }>();
const publicPending = new Map<string, Promise<unknown>>();
export function invalidatePublicSite(prefix: string) {
  for (const path of publicCache.keys()) if (path.startsWith(prefix)) publicCache.delete(path);
  // A read already on its way may hold what was just changed, so it is not kept.
  for (const path of publicPending.keys()) if (path.startsWith(prefix)) publicPending.delete(path);
}
export async function publicSite(path: string, ttl = 15000): Promise<any> {
  const cached = publicCache.get(path);
  if (cached && cached.until > Date.now()) return cached.data;
  const pending = publicPending.get(path);
  if (pending) return pending;
  const task: Promise<unknown> = siteFetch(path).then(({ data }) => {
    if (publicPending.get(path) === task) publicCache.set(path, { until: Date.now() + ttl, data });
    return data;
  }).finally(() => { if (publicPending.get(path) === task) publicPending.delete(path); });
  publicPending.set(path, task);
  return task;
}

// The site names its own files without its address, which a companion running elsewhere has to add.
const onSite = (url: unknown) => typeof url !== "string" ? null : url.startsWith("/api/") && !siteConnection() ? SITE_URL + url : url;

export const normalizedUser = (u: any) => ({
  username: String(u.username),
  online: !!u.lastSeen && Date.now() - new Date(u.lastSeen).getTime() < 5 * 60_000,
  avatarUrl: onSite(u.avatarUrl),
  bio: typeof u.bio === "string" ? u.bio : null,
  timeZone: typeof u.timeZone === "string" ? u.timeZone : null,
  servicePreference: u.servicePreference === "website" || u.servicePreference === "companion_app" || u.servicePreference === "both"
    ? u.servicePreference
    : null,
  isAdmin: !!u.isAdmin,
});

export const normalizedMessage = (m: any) => ({
  id: String(m.id), author: String(m.author ?? m.fromUser ?? ""), body: String(m.body ?? ""),
  createdAt: new Date(m.createdAt).toISOString(),
  imageUrl: onSite(m.imageUrl),
  videoUrl: onSite(m.videoUrl),
  ...(m.roomInvite ? { roomInvite: m.roomInvite } : {}),
});
