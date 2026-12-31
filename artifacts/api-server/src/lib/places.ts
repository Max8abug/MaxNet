import { lookup } from "node:dns/promises";
import { readFile } from "node:fs/promises";
import { isIPv4, isIPv6 } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliDecompress } from "node:zlib";
import { SITE_URL } from "../companion/lib/maxnet";
import { isLocal } from "./client-address";
import { logger } from "./logger";

// Turns a network address into the main city of its area, using only a file on
// this server: visitors' addresses are never sent anywhere. build-places.mjs
// makes the file and describes its format.
export interface Place { key: string; lat: number; lon: number; country: string; city: string }
interface Ranges { starts: Float64Array | Uint32Array; places: Uint16Array }
interface Data { places: Place[]; v4: Ranges; v6: Ranges }

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "places.bin");

async function load(): Promise<Data | null> {
  try {
    const raw = await promisify(brotliDecompress)(await readFile(FILE));
    const headerEnd = 4 + raw.readUInt32LE(0);
    const header = JSON.parse(raw.toString("utf8", 4, headerEnd));
    let at = headerEnd;
    const varint = () => {
      let value = 0, scale = 1, byte: number;
      do { byte = raw[at++]!; value += (byte & 127) * scale; scale *= 128; } while (byte & 128);
      return value;
    };
    const ranges = (starts: Float64Array | Uint32Array): Ranges => {
      let start = 0;
      for (let i = 0; i < starts.length; i++) starts[i] = start += varint();
      const places = new Uint16Array(starts.length);
      for (let i = 0; i < places.length; i++) places[i] = varint();
      return { starts, places };
    };
    return {
      places: header.places.map(([lat, lon, country, city]: [number, number, string, string]) => ({ key: `${lat},${lon}`, lat, lon, country, city })),
      v4: ranges(new Uint32Array(header.v4)),
      v6: ranges(new Float64Array(header.v6)),
    };
  } catch (err) {
    logger.error({ err }, "The globe's location data could not be read");
    return null;
  }
}
let loading: Promise<Data | null> | undefined;

/** The first 24 bits of an IPv4 address or 48 bits of an IPv6 one. */
function prefix(ip: string): number {
  if (isIPv4(ip)) { const [a, b, c] = ip.split(".").map(Number); return a! * 65536 + b! * 256 + c!; }
  const [head = "", tail] = ip.split("%")[0]!.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  const [a, b, c] = groups.map((group) => parseInt(group, 16));
  return a! * 2 ** 32 + b! * 65536 + c!;
}

function find({ starts, places }: Ranges, value: number): number {
  let low = 0, high = starts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (starts[middle]! <= value) low = middle + 1; else high = middle;
  }
  return low ? places[low - 1]! : 0;
}

// The server's own public address, which is where someone on its network is. Found through the site's (dynamic) name.
let home: { until: number; ip: Promise<string | null> } | undefined;
export function homeIp(): Promise<string | null> {
  if (!home || home.until < Date.now()) {
    const slow = new Promise<null>((resolve) => setTimeout(resolve, 2_000, null).unref());
    const found = lookup(new URL(SITE_URL).hostname).then(({ address }) => (isLocal(address) ? null : address), () => null);
    home = { until: Date.now() + 10 * 60_000, ip: Promise.race([found, slow]) };
  }
  return home.ip;
}

/**
 * Null when the address says nothing about a location. A private address means
 * the server's own network only if the caller has reason to think so
 * (`atHome`): a router or proxy can make everybody look local.
 */
export async function locate(ip: string, atHome = false): Promise<Place | null> {
  const address = !isLocal(ip) ? ip : atHome ? await homeIp() : null;
  if (!address || !(isIPv4(address) || isIPv6(address))) return null;
  const data = await (loading ??= load());
  if (!data) return null;
  return data.places[find(isIPv4(address) ? data.v4 : data.v6, prefix(address)) - 1] ?? null;
}
