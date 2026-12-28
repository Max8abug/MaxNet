import world from "./world.json";

/** Where the globe or map is looking. Longitudes and latitudes are in degrees. */
export interface Look { lon: number; lat: number; zoom: number }
export type Shape = "globe" | "map";
export interface Spot { x: number; y: number }
export interface View {
  /** Pixels on screen, or null when behind the globe. lift is a height above the ground, in globe radii; the map is flat. */
  project(lon: number, lat: number, lift?: number): Spot | null;
  /** Radius of the globe, or pixels per radian on the map. */
  scale: number;
}
const MAX_ZOOM = 8;
const RAD = Math.PI / 180;
export const wrap = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180;

const lines: [number, number][][] = world.arcs.map((arc) => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => {
    x += dx!; y += dy!;
    return [x * world.scale[0]! + world.translate[0]!, y * world.scale[1]! + world.translate[1]!] as [number, number];
  });
});

// Land as a picture of the whole world, three pixels to the degree, read back
// for every block that is drawn.
const MASK_W = 1080, MASK_H = 540;
let mask: Uint8Array | null = null;
function landMask(): Uint8Array {
  if (mask) return mask;
  const canvas = document.createElement("canvas");
  canvas.width = MASK_W; canvas.height = MASK_H;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.beginPath();
  for (const polygon of world.polygons) for (const ring of polygon) {
    // Follow the coast across the date line, then draw it at both ends.
    let last: number | null = null;
    const points = ring.flatMap((arc) => (arc < 0 ? [...lines[~arc]!].reverse() : lines[arc]!))
      .map(([lon, lat]) => [last = last === null ? lon : last + wrap(lon - last), lat] as const);
    for (const shift of [-360, 0, 360]) {
      points.forEach(([lon, lat], i) => pen[i ? "lineTo" : "moveTo"]((lon + shift + 180) * MASK_W / 360, (90 - lat) * MASK_H / 180));
      pen.closePath();
    }
  }
  pen.fill("evenodd");
  // The lines stop short of the South Pole.
  pen.fillRect(0, (90 + 84) * MASK_H / 180, MASK_W, MASK_H);
  const { data } = pen.getImageData(0, 0, MASK_W, MASK_H);
  mask = new Uint8Array(MASK_W * MASK_H);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3]! > 127 ? 1 : 0;
  return mask;
}

/** How far a dot stands off the globe; one with a flag stands taller. */
export const liftOf = (flag: boolean) => (flag ? 0.11 : 0.045);

export function baseScale(shape: Shape, width: number, height: number): number {
  return shape === "globe" ? Math.min(width, height) * 0.42 : Math.min(width / 2, height) / Math.PI;
}

export function clampLook(look: Look, shape: Shape, width: number, height: number): Look {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, look.zoom));
  const edge = shape === "globe" ? 85 : Math.max(0, 90 - height / 2 / (baseScale(shape, width, height) * zoom) / RAD);
  return { lon: wrap(look.lon), lat: Math.min(edge, Math.max(-edge, look.lat)), zoom };
}

export function viewOf(look: Look, shape: Shape, width: number, height: number): View {
  const scale = baseScale(shape, width, height) * look.zoom;
  const sin = Math.sin(look.lat * RAD), cos = Math.cos(look.lat * RAD);
  return {
    scale,
    project: shape === "map"
      ? (lon, lat) => ({ x: width / 2 + wrap(lon - look.lon) * RAD * scale, y: height / 2 - (lat - look.lat) * RAD * scale })
      : (lon, lat, lift = 0) => {
        const l = (lon - look.lon) * RAD, p = lat * RAD, c = Math.cos(p) * Math.cos(l), s = Math.sin(p);
        const x = (1 + lift) * Math.cos(p) * Math.sin(l), y = (1 + lift) * (cos * s - sin * c);
        // Something tall still shows over the horizon.
        if (sin * s + cos * c < 0 && x * x + y * y < 1) return null;
        return { x: width / 2 + scale * x, y: height / 2 - scale * y };
      },
  };
}

export interface Colors { sea: string; land: string; line: string; grid: string; air: string }
const parsed = new Map<string, number[]>();
function rgb(color: string): number[] {
  let value = parsed.get(color);
  if (!value) {
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    pen.fillStyle = color; pen.fillRect(0, 0, 1, 1);
    parsed.set(color, value = [...pen.getImageData(0, 0, 1, 1).data]);
  }
  return value;
}

// Towards the light, up and to the left of the viewer: right, up, out.
const LIGHT = [-0.51, 0.56, 0.65] as const;
const HALF = [-0.281, 0.308, 0.909] as const; // between the light and the viewer, for the shine
const BLOCK = 3; // land is drawn in chunky squares this many pixels wide
let blocks: HTMLCanvasElement | null = null;

/** Draws the sea, land, grid and borders. Dots go on top. */
export function drawWorld(pen: CanvasRenderingContext2D, look: Look, shape: Shape, width: number, height: number, colors: Colors) {
  const view = viewOf(look, shape, width, height);
  const { scale } = view;
  const land = landMask(), landColor = rgb(colors.land), seaColor = rgb(colors.sea);
  const w = Math.ceil(width / BLOCK), h = Math.ceil(height / BLOCK);
  blocks ??= document.createElement("canvas");
  if (blocks.width !== w || blocks.height !== h) { blocks.width = w; blocks.height = h; }
  const brush = blocks.getContext("2d")!;
  const airColor = rgb(colors.air);
  const air = (alpha: number) => `rgb(${airColor[0]} ${airColor[1]} ${airColor[2]} / ${alpha})`;
  if (shape === "globe") { // the atmosphere, brightest on the lit side
    const x = width / 2 + scale * LIGHT[0] * 0.08, y = height / 2 - scale * LIGHT[1] * 0.08;
    const haze = pen.createRadialGradient(x, y, scale * 0.94, x, y, scale * 1.22);
    haze.addColorStop(0, air(0.75)); haze.addColorStop(0.25, air(0.32)); haze.addColorStop(0.6, air(0.09)); haze.addColorStop(1, air(0));
    pen.fillStyle = haze; pen.fillRect(0, 0, width, height);
  }
  const image = brush.createImageData(w, h);
  const sin = Math.sin(look.lat * RAD), cos = Math.cos(look.lat * RAD);
  for (let j = 0, at = 0; j < h; j++) {
    const y = (height / 2 - (j + 0.5) * BLOCK) / scale;
    for (let i = 0; i < w; i++, at += 4) {
      const x = ((i + 0.5) * BLOCK - width / 2) / scale;
      let lon: number, lat: number, shade = 1, shine = 0, haze = 0;
      if (shape === "map") {
        lat = look.lat + y / RAD; lon = look.lon + x / RAD;
        if (lat > 90 || lat < -90 || Math.abs(x) > Math.PI) continue;
      } else {
        const r = x * x + y * y;
        if (r > 1) continue;
        const z = Math.sqrt(1 - r);
        lat = Math.asin(y * cos + z * sin) / RAD;
        lon = look.lon + Math.atan2(x, z * cos - y * sin) / RAD;
        shade = 0.34 + 0.95 * Math.max(0, x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2]);
        shine = Math.max(0, x * HALF[0] + y * HALF[1] + z * HALF[2]) ** 28;
        haze = (1 - z) ** 3 * shade * 0.6;
      }
      const row = Math.min(MASK_H - 1, Math.floor((90 - lat) * MASK_H / 180));
      const column = Math.floor((wrap(lon) + 180) * MASK_W / 360) % MASK_W;
      const ground = land[row * MASK_W + column];
      if (shape === "globe") {
        // Land stands above the sea: its lit coast is bright and the far one casts a shadow.
        const toLight = land[Math.max(0, row - 3) * MASK_W + (column + MASK_W - 3) % MASK_W];
        if (ground && !toLight) shade *= 1.45; else if (!ground && toLight) shade *= 0.5;
        shine *= ground ? 0.16 : 0.5; // water shines more
      }
      const color = ground ? landColor : seaColor;
      for (let k = 0; k < 3; k++) image.data[at + k] = color[k]! * shade + airColor[k]! * haze + (255 - color[k]! * 0.5) * shine * (airColor[k]! / 255 * 0.6 + 0.4);
      image.data[at + 3] = 255;
    }
  }
  brush.putImageData(image, 0, 0);
  pen.imageSmoothingEnabled = false;
  pen.drawImage(blocks, 0, 0, w * BLOCK, h * BLOCK);

  const stroke = (points: Iterable<[number, number]>) => {
    let last: Spot | null = null;
    for (const [lon, lat] of points) {
      const spot = view.project(lon, lat);
      // A line leaving one side of the map comes back in on the other.
      if (spot && last && Math.abs(spot.x - last.x) < scale * 2.5) pen.lineTo(spot.x, spot.y);
      else if (spot) pen.moveTo(spot.x, spot.y);
      last = spot;
    }
  };
  pen.lineWidth = 1;
  pen.strokeStyle = colors.grid;
  pen.beginPath();
  for (let lon = -180; lon < 180; lon += 30) stroke(Array.from({ length: 41 }, (_, i) => [lon, i * 4 - 80] as [number, number]));
  for (let lat = -60; lat <= 60; lat += 30) stroke(Array.from({ length: 91 }, (_, i) => [i * 4 - 180, lat] as [number, number]));
  pen.stroke();
  pen.strokeStyle = colors.line;
  pen.beginPath();
  for (const line of lines) {
    // Not the cuts the data makes along the date line and the South Pole.
    if (line.every(([lon]) => Math.abs(lon) > 179.9) || line.every(([, lat]) => lat < -84)) continue;
    stroke(line);
  }
  pen.stroke();
  if (shape === "globe") {
    // Night falls over the borders too, and the edge catches the light.
    const x = width / 2 + scale * LIGHT[0] * 0.7, y = height / 2 - scale * LIGHT[1] * 0.7;
    const dark = pen.createRadialGradient(x, y, scale * 0.5, x, y, scale * 1.75);
    dark.addColorStop(0, "rgb(0 0 0 / 0)"); dark.addColorStop(0.5, "rgb(0 0 0 / .14)"); dark.addColorStop(1, "rgb(0 0 0 / .5)");
    pen.fillStyle = dark;
    pen.beginPath(); pen.arc(width / 2, height / 2, scale + 1, 0, Math.PI * 2); pen.fill();
    const rim = pen.createLinearGradient(width / 2 - scale * 0.7, height / 2 - scale * 0.7, width / 2 + scale * 0.7, height / 2 + scale * 0.7);
    rim.addColorStop(0, air(0.95)); rim.addColorStop(0.55, air(0.35)); rim.addColorStop(1, air(0.1));
    pen.strokeStyle = rim; pen.lineWidth = 2;
    pen.beginPath(); pen.arc(width / 2, height / 2, scale, 0, Math.PI * 2); pen.stroke();
  }
  return view;
}
