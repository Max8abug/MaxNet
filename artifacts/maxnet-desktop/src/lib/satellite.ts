/**
 * Satellite pictures for the globe, in the usual 256 pixel squares: level 0 is
 * the whole world in one, and every level after cuts each square into four.
 * Sentinel-2 cloudless (2016) by EOX is CC BY 4.0, so the credit has to be shown.
 */
const SIZE = 256;
export const DEEPEST = 14; // about ten metres to the pixel, which is all the satellite sees
const KEEP = 180, AT_ONCE = 8, RETRY = 15_000;
const address = (level: number, x: number, y: number) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${level}/${y}/${x}.jpg`;

export interface Tile { level: number; pixels: Uint32Array }
const tiles = new Map<string, Tile>(); // the last used is at the end
const loading = new Set<string>(), failed = new Map<string, number>();
let queue: [number, number, number][] = [];
let changed = () => {};
/** Calls back whenever a picture arrives or could not be fetched. */
export function onSatellite(callback: () => void) { changed = callback; return () => { if (changed === callback) { changed = () => {}; queue = []; } }; }
export const satelliteDown = () => tiles.size === 0 && failed.size > 0;

const name = (level: number, x: number, y: number) => `${level}/${x}/${y}`;

async function load(level: number, x: number, y: number) {
  const key = name(level, x, y);
  loading.add(key);
  try {
    const picture = new Image();
    picture.crossOrigin = "anonymous";
    picture.referrerPolicy = "no-referrer";
    picture.src = address(level, x, y);
    await picture.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const pen = canvas.getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(picture, 0, 0, SIZE, SIZE);
    tiles.set(key, { level, pixels: new Uint32Array(pen.getImageData(0, 0, SIZE, SIZE).data.buffer) });
    failed.clear();
    for (const old of tiles.keys()) { if (tiles.size <= KEEP) break; tiles.delete(old); }
  } catch { failed.set(key, Date.now()); }
  loading.delete(key);
  changed();
  next();
}
function next() {
  while (loading.size < AT_ONCE && queue.length) {
    const [level, x, y] = queue.shift()!, key = name(level, x, y);
    if (tiles.has(key) || loading.has(key) || Date.now() - (failed.get(key) ?? 0) < RETRY) continue;
    void load(level, x, y);
  }
}

/** One frame's worth of looking things up. Call done() after, to fetch what was missing. */
export function satelliteFrame(level: number) {
  const across = 2 ** level;
  const found = new Map<number, Tile | null>();
  const missing: [number, number, number][] = [];
  let last = -1, tile: Tile | null = null, wide = 0;
  const find = (x: number, y: number): Tile | null => {
    for (let up = 0; up <= level; up++) {
      const key = name(level - up, x >> up, y >> up), ready = tiles.get(key);
      if (!ready) continue;
      tiles.delete(key); tiles.set(key, ready);
      if (up) missing.push([level, x, y]);
      return ready;
    }
    // Nothing at all here yet, so a rough picture of a wider area comes first.
    const up = Math.min(3, level);
    missing.unshift([level - up, x >> up, y >> up]);
    missing.push([level, x, y]);
    return null;
  };
  return {
    /** The colour at a spot of the square world, 0 to 1 both ways, or 0 while it is not here. */
    pixel(u: number, v: number): number {
      const x = Math.min(across - 1, (u * across) | 0), y = Math.min(across - 1, (v * across) | 0), id = y * across + x;
      if (id !== last) {
        last = id;
        const known = found.get(id);
        if (known === undefined) found.set(id, tile = find(x, y)); else tile = known;
        wide = tile ? 2 ** tile.level * SIZE : 0;
      }
      if (!tile) return 0;
      return tile.pixels[((v * wide) & 255) * SIZE + ((u * wide) & 255)]!;
    },
    done() { queue = missing; next(); },
  };
}
