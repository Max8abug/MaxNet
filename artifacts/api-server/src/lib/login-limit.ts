import { isIPv6 } from "node:net";

// Matches the companion's sign-in limit. In-memory is sufficient: the
// self-hosted site is a single process, and a restart only resets counters.
const MAX_FAILURES = 20;
const WINDOW_MS = 15 * 60_000;
const failures = new Map<string, { count: number; until: number }>();

// One IPv6 customer controls a whole /64, so count that rather than one address.
export function limitKey(ip: string): string {
  if (!isIPv6(ip)) return ip || "unknown";
  const [head = "", tail] = ip.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(":") : [];
    while (groups.length + end.length < 8) groups.push("0");
    groups.push(...end);
  }
  return groups.slice(0, 4).map(group => parseInt(group, 16).toString(16)).join(":") + "::/64";
}

/**
 * Counts a password attempt before it is checked, so parallel guesses cannot
 * slip past the limit. Returns null when blocked; otherwise a function to call
 * once the password proves correct, which gives that attempt back.
 */
export function beginPasswordAttempt(ip: string, now = Date.now()): (() => void) | null {
  const key = limitKey(ip);
  let entry = failures.get(key);
  if (!entry || entry.until <= now) {
    if (failures.size > 10_000) {
      for (const [k, value] of failures) if (value.until <= now) failures.delete(k);
    }
    entry = { count: 0, until: now + WINDOW_MS };
    failures.set(key, entry);
  }
  if (entry.count >= MAX_FAILURES) return null;
  entry.count++;
  const current = entry;
  return () => { current.count--; };
}

export const TOO_MANY_ATTEMPTS = "Too many sign-in attempts. Please wait 15 minutes.";
