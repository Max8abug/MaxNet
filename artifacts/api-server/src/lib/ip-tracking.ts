import type { Request } from "express";
import { db, userIpsTable, ipBansTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { isLocal, isThisMachine, plainAddress } from "./client-address";

// Normalize Express's req.ip into a canonical form. Express trust-proxy is
// already set in app.ts so this gives us the real client IP, but IPv6 addresses
// commonly arrive as the IPv4-mapped form "::ffff:1.2.3.4" — strip that prefix
// so admin views show the friendlier IPv4 address and so IP bans match.
export function getClientIp(req: Request): string {
  let ip = plainAddress((req.ip || (req.socket && req.socket.remoteAddress) || "").toString());
  if (ip === "::1") ip = "127.0.0.1";
  return ip;
}

// Upsert a (username, ip) sighting. Cheap and idempotent: bumps hits + lastSeen
// on every login, inserts a new row only the first time we see that pairing.
export async function recordUserIp(username: string, ip: string): Promise<void> {
  if (!username || !ip) return;
  try {
    await db.execute(sql`
      INSERT INTO user_ips (username, ip) SELECT ${username}, ${ip}
      WHERE NOT EXISTS (SELECT 1 FROM user_ips WHERE username = ${username} AND ip = ${ip})
    `);
  } catch {
    // Don't let IP tracking failures break the request.
  }
  // Bump lastSeen + hits whether the row already existed or was just inserted.
  try {
    await db.execute(sql`
      UPDATE user_ips
      SET last_seen = NOW(), hits = hits + 1
      WHERE username = ${username} AND ip = ${ip}
    `);
  } catch {
    // Don't let IP tracking failures break the auth path.
  }
}

// Where each signed-in person was last seen, and what the proxies reported.
// Kept in memory only, to notice when visitors' addresses are not arriving.
const recent = new Map<number, { ip: string; chain: string; at: number }>();
const HOUR = 60 * 60_000;

/** Notes where a signed-in person is using the site from, whichever part of it they use. */
export async function noteUserAddress(req: Request): Promise<void> {
  const { userId, username } = req.session;
  if (!userId || !username) return;
  const ip = getClientIp(req), last = recent.get(userId);
  if (!ip || (last?.ip === ip && Date.now() - last.at < HOUR)) return;
  if (recent.size > 5_000) recent.clear();
  recent.set(userId, { ip, chain: String(req.headers["x-forwarded-for"] ?? ""), at: Date.now() });
  await recordUserIp(username, ip);
}

/** What is wrong when nobody's real address reaches the site, or null. `home` is the server's own public address. */
export function addressProblem(home: string | null): string | null {
  const seen = [...recent.values()];
  if (seen.length < 3 || seen.some(({ ip }) => !isLocal(ip) && ip !== home)) return null;
  const { ip, chain } = seen.sort((a, b) => b.at - a.at)[0]!;
  const start = "Visitors' real addresses are not reaching the site, so the globe and address bans cannot work.";
  if (!chain) return `${start} The web server in front of it (Apache) is not passing them on. Check that its settings do not turn ProxyAddHeaders off or remove X-Forwarded-For.`;
  if (isThisMachine(ip)) return `${start} Everyone seems to connect from this computer itself (${ip}), so another program, such as a tunnel, must be passing visitors to Apache without saying where they came from.`;
  return `${start} Everyone arrives as ${ip}, which is usually the router. Look in the router's port forwarding for a setting that replaces visitors' addresses (often called masquerade, SNAT or NAT loopback). If ${ip} is a proxy you run, set TRUSTED_PROXIES=${ip} in selfhost/.env.`;
}

export async function isIpBanned(ip: string): Promise<boolean> {
  // Everyone can end up sharing a local address, so a ban on one would lock everyone out.
  if (!ip || isLocal(ip)) return false;
  const [row] = await db.select().from(ipBansTable).where(eq(ipBansTable.ip, ip)).limit(1);
  return !!row;
}

// Returns the username records sharing each provided IP. Useful for the
// "scan IPs" lookup — given the list of IPs we've seen for user X, find every
// other username that also logged in from any of those IPs (those are alts).
export async function findAltsForIps(ip: string, excludeUsername: string) {
  const rows = await db
    .select()
    .from(userIpsTable)
    .where(and(eq(userIpsTable.ip, ip)));
  return rows.filter((r) => r.username !== excludeUsername);
}
