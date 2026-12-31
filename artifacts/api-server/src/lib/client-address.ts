import { networkInterfaces } from "node:os";

/** Addresses that only mean something on their own network. They say nothing about who or where a visitor is. */
export const LOCAL = /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe[89ab])/i;
export const isLocal = (ip: string) => LOCAL.test(ip);
export const plainAddress = (ip: string) => ip.trim().replace(/^::ffff:/i, "").split("%")[0]!;

const extra = new Set((process.env["TRUSTED_PROXIES"] ?? "").split(/[\s,]+/).filter(Boolean).map(plainAddress));
let own: { until: number; addresses: Set<string> } | undefined;
/** Whether this is one of this machine's own addresses. */
export function isThisMachine(address: string): boolean {
  const ip = plainAddress(address);
  if (/^(?:127\.|::1$)/.test(ip)) return true;
  if (!own || own.until < Date.now()) {
    const addresses = Object.values(networkInterfaces()).flatMap((list) => list ?? []).map((entry) => plainAddress(entry.address));
    own = { until: Date.now() + 60_000, addresses: new Set(addresses) };
  }
  return own.addresses.has(ip);
}

/**
 * Which proxies to believe about where a request came from, for Express's
 * "trust proxy". The one connecting to us, as before, and any others on this
 * machine: with two in a row, the nearest only reports the other one. Proxies
 * on other machines must be named in TRUSTED_PROXIES. Private addresses are
 * not trusted in general, because behind a router that hides visitors'
 * addresses anyone could then claim to be somebody else.
 */
export const trustProxy = (address: string, hop: number): boolean =>
  hop === 0 || isThisMachine(address) || extra.has(plainAddress(address));
