import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import bcrypt from "bcryptjs";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { RequestHandler } from "express";
import { noteUserAddress } from "./ip-tracking";

const ADMIN_USERNAME = "Max8abug";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    username?: string;
    isAdmin?: boolean;
    /** Has opened the little door in the hidden room. */
    doorOpen?: boolean;
  }
}

const PgSession = connectPgSimple(session);

const databaseUrl = process.env["DATABASE_URL"];
if (!databaseUrl) throw new Error("DATABASE_URL required");

// Anyone who knows the secret can forge session cookies, so never fall back to
// a value published in this repository outside local development.
const configuredSecret = process.env["SESSION_SECRET"]?.trim();
const secretMissing = !configuredSecret || configuredSecret === "replace_with_random_secret";
if (secretMissing && process.env["NODE_ENV"] !== "development") {
  throw new Error(
    "SESSION_SECRET is missing or still the example value. Set it in selfhost/.env (generate one with: openssl rand -hex 32).",
  );
}
const secret = secretMissing ? "dev-insecure-secret" : configuredSecret!;

// COOKIE_SECURE must be set to "true" explicitly — only when the site is
// served over HTTPS. Tying this to NODE_ENV was wrong: self-hosted setups
// run NODE_ENV=production over plain HTTP, and a Secure cookie on HTTP is
// silently dropped by every browser, making logins appear to succeed while
// the session is never actually stored.
const cookieSecure = process.env["COOKIE_SECURE"] === "true";

export const sessionMiddleware: RequestHandler = session({
  store: new PgSession({
    conObject: { connectionString: databaseUrl },
    tableName: "session",
    // The session table is created idempotently by `ensureSchema()` at
    // startup (see lib/ensure-schema.ts). We deliberately do NOT use
    // connect-pg-simple's `createTableIfMissing` here: that option reads
    // the library's bundled `table.sql` from disk, but esbuild does not
    // copy that file into our `dist/` output, so the runtime fallback
    // crashes with ENOENT on every session write. The visible symptom
    // was logins appearing to succeed while the session row was never
    // persisted, which broke every auth-required route (drawing pad,
    // chat, etc.) with a 401 "Login required".
    createTableIfMissing: false,
  }),
  secret,
  resave: false,
  saveUninitialized: false,
  // Only set Secure=true when explicitly configured AND you're serving HTTPS.
  // Plain HTTP + Secure=true = browser silently drops every session cookie.
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure,
    maxAge: 1000 * 60 * 60 * 24 * 30,
  },
});

// Applies when a password is set. Existing shorter passwords still sign in.
export const MIN_PASSWORD_LENGTH = 8;
export const PASSWORD_LENGTH_ERROR = `Password must be ${MIN_PASSWORD_LENGTH}-128 chars`;
export function isValidPasswordLength(password: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH && password.length <= 128;
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function isAdminUsername(username: string): boolean {
  return username === ADMIN_USERNAME || username === "sladenator";
}

// A session remembers the username it signed in with, but routes use that name
// to decide whose messages and posts to show. Take the current one from the
// account on every request, so a rename made elsewhere applies at once and a
// deleted account's session cannot go on using its name.
export const refreshSessionUser: RequestHandler = async (req, _res, next) => {
  if (req.session.userId) {
    const [user] = await db.select({ username: usersTable.username }).from(usersTable)
      .where(eq(usersTable.id, req.session.userId)).limit(1);
    if (!user) {
      delete req.session.userId;
      delete req.session.username;
      delete req.session.isAdmin;
    } else if (req.session.username !== user.username) {
      req.session.username = user.username;
    }
  }
  next();
};

// Throttled "last seen" bump: every authenticated request runs through this
// middleware, but we only actually hit the database at most once per user per
// PRESENCE_BUMP_MS. Anything more frequent would flood the DB on a busy site
// with no real benefit (the user list refreshes once per minute anyway).
const PRESENCE_BUMP_MS = 30_000;
const lastBumpedAt = new Map<number, number>();

export const trackPresence: RequestHandler = async (req, _res, next) => {
  const uid = req.session.userId;
  // The phone app looking for new messages by itself is not someone using the site.
  if (uid && !req.headers["x-maxnet-background"]) {
    // Finished first, so that a rename by this request finds the new row too.
    await noteUserAddress(req);
    const now = Date.now();
    const prev = lastBumpedAt.get(uid) || 0;
    if (now - prev > PRESENCE_BUMP_MS) {
      lastBumpedAt.set(uid, now);
      // Fire-and-forget — don't block the request on the write. If the bump
      // fails (e.g. transient DB hiccup) we'll just try again on the next
      // request after the throttle window.
      db.update(usersTable)
        .set({ lastSeen: new Date(now) })
        .where(eq(usersTable.id, uid))
        .catch(() => {});
    }
  }
  next();
};

export const requireAuth: RequestHandler = (req, res, next) => {
  if (!req.session.userId) {
    res.status(401).json({ error: "Login required" });
    return;
  }
  next();
};

export const requireAdmin: RequestHandler = (req, res, next) => {
  if (!req.session.userId || !req.session.isAdmin) {
    res.status(403).json({ error: "Admin only" });
    return;
  }
  next();
};

export async function findUserByUsername(username: string) {
  const [u] = await db.select().from(usersTable).where(eq(usersTable.username, username)).limit(1);
  return u;
}
