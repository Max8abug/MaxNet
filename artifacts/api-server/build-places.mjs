// Rebuilds data/places.bin, which turns a network address into the main city of
// its area for the globe. Only needed to refresh the data:
//   npm pack @ip-location-db/dbip-city-mmdb   (unpack it somewhere)
//   node build-places.mjs <folder with dbip-city-ipv4.mmdb and dbip-city-ipv6.mmdb>
//
// The result is deliberately coarse: an address gives the busiest city of its
// one degree square (about 100 km) and country, never the town itself.
// Format, after brotli: uint32 length, JSON { places, v4, v6 }, then for each of
// v4 and v6 the starts (as gaps) and the place numbers (0 = unknown), all varints.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

const folder = process.argv[2];
if (!folder) throw new Error("Usage: node build-places.mjs <folder with the .mmdb files>");
const V4_BITS = 24;
const V6_BITS = 48;

function openMmdb(file) {
  const b = readFileSync(file);
  const marker = Buffer.concat([Buffer.from([0xab, 0xcd, 0xef]), Buffer.from("MaxMind.com")]);
  let base = b.lastIndexOf(marker) + marker.length;
  function decode(o) {
    const control = b[o++];
    let type = control >> 5;
    if (type === 1) {
      const size = (control >> 3) & 3, high = control & 7;
      if (size === 0) return [decode(base + (high << 8 | b[o]))[0], o + 1];
      if (size === 1) return [decode(base + (high << 16 | b.readUInt16BE(o)) + 2048)[0], o + 2];
      if (size === 2) return [decode(base + high * 2 ** 24 + b.readUIntBE(o, 3) + 526336)[0], o + 3];
      return [decode(base + b.readUInt32BE(o))[0], o + 4];
    }
    if (type === 0) type = 7 + b[o++];
    let n = control & 31;
    if (n === 29) n = 29 + b[o++];
    else if (n === 30) { n = 285 + b.readUInt16BE(o); o += 2; }
    else if (n === 31) { n = 65821 + b.readUIntBE(o, 3); o += 3; }
    if (type === 7 || type === 11) {
      const items = [];
      for (let i = 0; i < (type === 7 ? n * 2 : n); i++) { let v; [v, o] = decode(o); items.push(v); }
      return [type === 11 ? items : Object.fromEntries(items.flatMap((v, i) => (i % 2 ? [] : [[v, items[i + 1]]]))), o];
    }
    if (type === 2) return [b.toString("utf8", o, o + n), o + n];
    if (type === 3) return [b.readDoubleBE(o), o + 8];
    if (type === 15) return [b.readFloatBE(o), o + 4];
    if (type === 14) return [!!n, o];
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + b[o + i];
    return [v, o + n];
  }
  const meta = decode(base)[0];
  if (meta.record_size !== 28) throw new Error(`Unexpected record size ${meta.record_size}`);
  const nodes = meta.node_count;
  base = nodes * 7 + 16;
  const child = (n, side) => {
    const o = n * 7;
    return side ? (b[o + 3] & 15) * 2 ** 24 + b.readUIntBE(o + 4, 3) : (b[o + 3] >> 4) * 2 ** 24 + b.readUIntBE(o, 3);
  };
  return { nodes, child, record: (n) => decode(base + n - nodes - 16)[0], built: meta.build_epoch };
}

// Area (square + country) -> how many addresses each of its cities has.
const areas = new Map();
function reader(file, bits, countCities) {
  const db = openMmdb(file);
  const seen = new Map();
  const areaOf = (node) => {
    let found = seen.get(node);
    if (!found) {
      const r = db.record(node);
      const known = Number.isFinite(r.latitude) && (r.latitude || r.longitude) && r.country_code;
      const key = known ? `${Math.floor(r.latitude)},${Math.floor(r.longitude)},${r.country_code}` : "";
      const city = known ? { name: r.city.replace(/\s*\(.*\)\s*/g, "").trim(), lat: r.latitude, lon: r.longitude } : null;
      seen.set(node, found = { key, city });
    }
    return found;
  };
  function add(node, share) {
    const { key, city } = areaOf(node);
    if (!key) return;
    if (!areas.has(key)) areas.set(key, new Map());
    const cities = areas.get(key);
    const entry = cities.get(city.name) ?? { ...city, size: 0 };
    entry.size += share;
    cities.set(city.name, entry);
  }
  // The area with the most addresses inside a block that is cut short.
  function largest(node) {
    const sizes = new Map();
    (function visit(n, share) {
      if (n > db.nodes) sizes.set(areaOf(n).key, (sizes.get(areaOf(n).key) ?? 0) + share);
      else if (n < db.nodes && share > 1e-5) for (const side of [0, 1]) visit(db.child(n, side), share / 2);
    })(node, 1);
    sizes.delete("");
    return [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  }
  const starts = [], keys = [];
  (function walk(node, depth, start) {
    if (countCities && node > db.nodes) add(node, 2 ** -depth);
    if (node >= db.nodes || depth === bits) {
      if (countCities && node < db.nodes) (function visit(n, share) {
        if (n > db.nodes) add(n, share);
        else if (n < db.nodes) for (const side of [0, 1]) visit(db.child(n, side), share / 2);
      })(node, 2 ** -depth);
      const key = node === db.nodes ? "" : node > db.nodes ? areaOf(node).key : largest(node);
      if (key !== keys.at(-1)) { starts.push(start); keys.push(key); }
      return;
    }
    walk(db.child(node, 0), depth + 1, start);
    walk(db.child(node, 1), depth + 1, start + 2 ** (bits - depth - 1));
  })(0, 0, 0);
  return { starts, keys, built: db.built, add, areaOf };
}

const v4 = reader(path.join(folder, "dbip-city-ipv4.mmdb"), V4_BITS, true);
const v6 = reader(path.join(folder, "dbip-city-ipv6.mmdb"), V6_BITS, false);
const used = [...new Set([...v4.keys, ...v6.keys])].filter((key) => key && areas.has(key));
const number = new Map(used.map((key, i) => [key, i + 1]));
const round = (value) => Math.round(value * 100) / 100;
const places = used.map((key) => {
  const city = [...areas.get(key).values()].sort((a, b) => b.size - a.size)[0];
  return [round(city.lat), round(city.lon), key.split(",")[2], city.name];
});

const bytes = [];
const varint = (value) => { while (value > 127) { bytes.push(value % 128 | 128); value = Math.floor(value / 128); } bytes.push(value); };
const counts = [v4, v6].map(({ starts, keys }) => {
  const rows = starts.map((start, i) => [start, number.get(keys[i]) ?? 0]).filter((row, i, all) => !i || row[1] !== all[i - 1][1]);
  let previous = 0;
  for (const [start] of rows) { varint(start - previous); previous = start; }
  for (const [, place] of rows) varint(place);
  return rows.length;
});
const header = Buffer.from(JSON.stringify({ built: new Date(v4.built * 1000).toISOString().slice(0, 10), v4: counts[0], v6: counts[1], places }));
const length = Buffer.alloc(4);
length.writeUInt32LE(header.length);
const raw = Buffer.concat([length, header, Buffer.from(bytes)]);
const out = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
mkdirSync(new URL("./data/", import.meta.url), { recursive: true });
writeFileSync(new URL("./data/places.bin", import.meta.url), out);
console.log(`${places.length} places, ${counts[0]} IPv4 and ${counts[1]} IPv6 ranges, ${out.length} bytes`);
