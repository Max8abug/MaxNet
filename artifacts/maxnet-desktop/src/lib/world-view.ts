import { DEEPEST, satelliteFrame } from "./satellite";
import world from "./world.json";

/** Where the globe or map is looking. Longitudes and latitudes are in degrees. */
export interface Look { lon: number; lat: number; zoom: number }
export type Shape = "globe" | "map";
export interface Spot { x: number; y: number }
export interface View {
  /** Pixels on screen, or null when behind the globe. lift is a height above the ground, in globe radii; the map is flat. */
  project(lon: number, lat: number, lift?: number): Spot | null;
  /** The place under a pixel, or null beside the globe. */
  at(x: number, y: number): { lon: number; lat: number } | null;
  /** Degrees to turn for each pixel dragged. */
  drag: { lon: number; lat: number };
  /** Radius of the globe, or pixels per radian on the map. */
  scale: number;
}
const MAX_SCALE = 700_000; // as close as the satellite pictures stay sharp
const RAD = Math.PI / 180;
export const wrap = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180;

const lines: [number, number][][] = world.arcs.map((arc) => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => {
    x += dx!; y += dy!;
    return [x * world.scale[0]! + world.translate[0]!, y * world.scale[1]! + world.translate[1]!] as [number, number];
  });
});

// Coming closer brings out more: a low-poly ball, then one with more sides and
// every bend in the coast, then a smooth one with satellite pictures.
type Level = 0 | 1 | 2;
const levelOf = (zoom: number): Level => (zoom < 1.8 ? 0 : zoom < 3 ? 1 : 2);
const ramp = (from: number, to: number, value: number) => Math.min(1, Math.max(0, Math.log(value / from) / Math.log(to / from)));
/** How much of the satellite pictures shows, from none to all. */
export const satelliteShare = (zoom: number) => ramp(3, 5, zoom);

// The low-poly ball is an icosahedron with every side cut into detail by detail
// triangles. Fewer makes it chunkier and less round.
type Vec = readonly [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vec): Vec => { const size = Math.hypot(...v); return [v[0] / size, v[1] / size, v[2] / size]; };
const onSphere = (lon: number, lat: number): Vec => {
  const l = lon * RAD, p = lat * RAD;
  return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
};
/** A flat side: its corners, the way it faces, and how far it is from the middle. */
interface Face { corners: [Vec, Vec, Vec]; normal: Vec; depth: number }
function ballOf(detail: number): Face[] {
  const tip = Math.atan(0.5) / RAD;
  const top = onSphere(0, 90), bottom = onSphere(0, -90);
  const upper = (i: number) => onSphere(i * 72, tip), lower = (i: number) => onSphere(i * 72 + 36, -tip);
  const sides = [0, 1, 2, 3, 4].flatMap((i) => [
    [top, upper(i), upper(i + 1)], [upper(i), lower(i), upper(i + 1)],
    [upper(i + 1), lower(i), lower(i + 1)], [lower(i), bottom, lower(i + 1)],
  ] as [Vec, Vec, Vec][]);
  return sides.flatMap(([a, b, c]) => {
    const at = (i: number, j: number) => {
      const k = detail - i - j;
      return unit([0, 1, 2].map((axis) => a[axis]! * k + b[axis]! * i + c[axis]! * j) as unknown as Vec);
    };
    const cut: Face[] = [];
    const add = (...corners: [Vec, Vec, Vec]) => {
      const [p, q, o] = corners;
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const, v = [o[0] - p[0], o[1] - p[1], o[2] - p[2]] as const;
      const normal = unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
      cut.push({ corners, normal, depth: dot(normal, p) });
    };
    for (let i = 0; i < detail; i++) for (let j = 0; i + j < detail; j++) {
      add(at(i, j), at(i + 1, j), at(i, j + 1));
      if (i + j < detail - 1) add(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
    }
    return cut;
  });
}
const balls = [ballOf(3), ballOf(6)];

/** Where a place is on the ball's flat sides. */
interface Ground { at: Vec; radius: number; normal: Vec }
function groundAt(lon: number, lat: number, level: Level): Ground {
  const at = onSphere(lon, lat), faces = balls[level];
  if (!faces) return { at, radius: 1, normal: at };
  let radius = Infinity, face = 0;
  for (let i = 0; i < faces.length; i++) {
    const towards = dot(faces[i]!.normal, at);
    if (towards > 0 && faces[i]!.depth / towards < radius) { radius = faces[i]!.depth / towards; face = i; }
  }
  return { at, radius, normal: faces[face]!.normal };
}

/** Turns the world so that a look faces the viewer: right, up, out. */
function turner(look: Look) {
  const sin = Math.sin(look.lat * RAD), cos = Math.cos(look.lat * RAD), sinLon = Math.sin(look.lon * RAD), cosLon = Math.cos(look.lon * RAD);
  return (v: Vec): Vec => {
    const c = v[0] * cosLon + v[1] * sinLon;
    return [v[1] * cosLon - v[0] * sinLon, cos * v[2] - sin * c, sin * v[2] + cos * c];
  };
}

// From afar the globe's coasts have fewer corners, to match. The map keeps them all.
const COARSE = 1.1; // degrees a coast may move
function simplify(line: [number, number][]): [number, number][] {
  const keep = new Set([0, line.length - 1]);
  const closed = line.length > 3 && line[0]![0] === line.at(-1)![0] && line[0]![1] === line.at(-1)![1];
  const split = (from: number, to: number, always: boolean) => {
    const [ax, ay] = line[from]!, [bx, by] = line[to]!;
    const length = Math.hypot(bx - ax, by - ay);
    let far = -1, most = 0;
    for (let i = from + 1; i < to; i++) {
      const x = line[i]![0] - ax, y = line[i]![1] - ay;
      const away = length ? Math.abs(x * (by - ay) - y * (bx - ax)) / length : Math.hypot(x, y);
      if (away > most) { most = away; far = i; }
    }
    if (far < 0 || (most < COARSE && !always)) return;
    keep.add(far);
    // An island keeps at least a triangle.
    split(from, far, always && closed && !length); split(far, to, false);
  };
  split(0, line.length - 1, closed);
  return line.filter((_, i) => keep.has(i));
}
/** Carries on past 180 instead of jumping to the other side. */
const unbroken = (line: [number, number][]) => {
  let last = line[0]![0];
  return line.map(([lon, lat]): [number, number] => [last += wrap(lon - last), lat]);
};
const coarseLines = lines.map((line) => simplify(unbroken(line)));

// Land as a picture of the whole world, three pixels to the degree, read back
// for every block that is drawn.
const MASK_W = 1080, MASK_H = 540;
type Coast = "coarse" | "full";
const masks: Partial<Record<Coast, Uint8Array>> = {};
function landMask(coast: Coast): Uint8Array {
  const made = masks[coast];
  if (made) return made;
  const coasts = coast === "coarse" ? coarseLines : lines;
  const canvas = document.createElement("canvas");
  canvas.width = MASK_W; canvas.height = MASK_H;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.beginPath();
  for (const polygon of world.polygons) for (const ring of polygon) {
    // Follow the coast across the date line, then draw it at both ends.
    let last: number | null = null;
    const points = ring.flatMap((arc) => (arc < 0 ? [...coasts[~arc]!].reverse() : coasts[arc]!))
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
  const mask = masks[coast] = new Uint8Array(MASK_W * MASK_H);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3]! > 127 ? 1 : 0;
  return mask;
}

/** How far a dot stands off the globe; one with a flag stands taller. */
export const liftOf = (flag: boolean) => (flag ? 0.11 : 0.045);

export function baseScale(shape: Shape, width: number, height: number): number {
  return shape === "globe" ? Math.min(width, height) * 0.42 : Math.min(width / 2, height) / Math.PI;
}

export function clampLook(look: Look, shape: Shape, width: number, height: number): Look {
  const zoom = Math.min(MAX_SCALE / baseScale(shape, width, height), Math.max(1, look.zoom));
  const edge = shape === "globe" ? 85 : Math.max(0, 90 - height / 2 / (baseScale(shape, width, height) * zoom) / RAD);
  return { lon: wrap(look.lon), lat: Math.min(edge, Math.max(-edge, look.lat)), zoom };
}

/** The whole map is as wide everywhere; up close it narrows away from the equator, so that places keep their shape. */
const squeeze = (look: Look) => 1 + (Math.max(0.05, Math.cos(look.lat * RAD)) - 1) * ramp(3, 12, look.zoom);

export function viewOf(look: Look, shape: Shape, width: number, height: number): View {
  const scale = baseScale(shape, width, height) * look.zoom, level = levelOf(look.zoom);
  const degree = 1 / scale / RAD;
  if (shape === "map") {
    const narrow = squeeze(look);
    return {
      scale, drag: { lon: degree / narrow, lat: degree },
      project: (lon, lat) => ({ x: width / 2 + wrap(lon - look.lon) * RAD * scale * narrow, y: height / 2 - (lat - look.lat) * RAD * scale }),
      at: (x, y) => ({ lon: look.lon + (x - width / 2) * degree / narrow, lat: look.lat - (y - height / 2) * degree }),
    };
  }
  const turn = turner(look), sin = Math.sin(look.lat * RAD), cos = Math.cos(look.lat * RAD);
  return {
    // Up close the ground has to stay under the finger, also far from the equator.
    scale, drag: { lon: degree / (1 + (Math.max(0.08, cos) - 1) * ramp(1.8, 4, look.zoom)), lat: degree },
    project: (lon, lat, lift = 0) => {
      const { at, radius, normal } = groundAt(lon, lat, level);
      const [x, y] = turn(at).map((part) => part * (radius + lift)) as [number, number, number];
      // Something tall still shows over the horizon.
      if (turn(normal)[2] <= 0 && (x * x + y * y < 1 || look.zoom > 8)) return null;
      return { x: width / 2 + scale * x, y: height / 2 - scale * y };
    },
    at: (px, py) => {
      const x = (px - width / 2) / scale, y = (height / 2 - py) / scale, far = x * x + y * y;
      if (far > 0.97) return null;
      const z = Math.sqrt(1 - far);
      return { lon: look.lon + Math.atan2(x, z * cos - y * sin) / RAD, lat: Math.asin(y * cos + z * sin) / RAD };
    },
  };
}

export interface Colors { sea: string; land: string; line: string; grid: string; air: string; /** One colour for satellite pictures, or empty for their own. */ photo: string }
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

/** Satellite pictures in shades of one colour, like on an old single-colour screen: the shade for every brightness. */
const shades = new Map<string, Uint32Array>();
function shadesOf(color: string): Uint32Array | null {
  if (!color) return null;
  let made = shades.get(color);
  if (!made) {
    const tint = rgb(color);
    shades.set(color, made = Uint32Array.from({ length: 256 }, (_, i) => {
      // From above the ground is mostly dark, so the dark end gets more room.
      const light = (i / 255) ** 0.72, glare = Math.max(0, light - 0.72) / 0.28 * 0.6;
      const [red, green, blue] = tint.map((part) => Math.round(Math.min(1, light / 0.8) * part * (1 - glare) + 255 * glare));
      return 0xff000000 | blue! << 16 | green! << 8 | red!;
    }));
  }
  return made;
}

// Towards the light, up and to the left of the viewer: right, up, out.
const LIGHT = [-0.51, 0.56, 0.65] as const;
const HALF = [-0.281, 0.308, 0.909] as const; // between the light and the viewer, for the shine
const BLOCKS = [3, 2, 1] as const; // land is drawn in chunky squares this many pixels wide, finer up close
let blocks: HTMLCanvasElement | null = null;

/** A line over the ground. Its place on each ball never changes, so it is worked out once. */
interface Line { points: [number, number][]; ground: Partial<Record<Level, Ground[]>> }
const gridLines: Line[] = [
  ...Array.from({ length: 12 }, (_, n) => ({ points: Array.from({ length: 41 }, (_, i) => [n * 30 - 180, i * 4 - 80] as [number, number]), ground: {} })),
  ...Array.from({ length: 5 }, (_, n) => ({ points: Array.from({ length: 91 }, (_, i) => [i * 4 - 180, n * 30 - 60] as [number, number]), ground: {} })),
];
// Not the cuts the data makes along the date line and the South Pole.
const drawn = (_: unknown, i: number) => !lines[i]!.every(([lon]) => Math.abs(lon) > 179.9) && !lines[i]!.every(([, lat]) => lat < -84);
/** Adds points along long stretches, so that they follow the ball round. */
const follow = (line: [number, number][]) => line.flatMap(([lon, lat], i): [number, number][] => {
  const [toLon, toLat] = line[i + 1] ?? [lon, lat];
  const steps = Math.max(1, Math.ceil(Math.hypot(toLon - lon, toLat - lat) / 2));
  return Array.from({ length: steps }, (_, step) => [lon + (toLon - lon) * step / steps, lat + (toLat - lat) * step / steps]);
});
const borders: Record<Coast, Line[]> = {
  full: lines.filter(drawn).map((points) => ({ points: follow(unbroken(points)), ground: {} })),
  coarse: coarseLines.filter(drawn).map((points) => ({ points: follow(points), ground: {} })),
};

/** Draws the sea, land, grid and borders. Dots go on top. */
export function drawWorld(pen: CanvasRenderingContext2D, look: Look, shape: Shape, width: number, height: number, colors: Colors) {
  const view = viewOf(look, shape, width, height);
  const { scale } = view;
  const level = levelOf(look.zoom), BLOCK = BLOCKS[level], faces = balls[level];
  const coast: Coast = shape === "globe" && level === 0 ? "coarse" : "full";
  const land = landMask(coast), landColor = rgb(colors.land), seaColor = rgb(colors.sea);
  const w = Math.ceil(width / BLOCK), h = Math.ceil(height / BLOCK);
  blocks ??= document.createElement("canvas");
  if (blocks.width !== w || blocks.height !== h) { blocks.width = w; blocks.height = h; }
  const brush = blocks.getContext("2d")!;
  const airColor = rgb(colors.air);
  const air = (alpha: number) => `rgb(${airColor[0]} ${airColor[1]} ${airColor[2]} / ${alpha})`;
  const around = look.zoom < 12; // the edge of the globe can be in view
  if (shape === "globe" && around) { // the atmosphere, brightest on the lit side
    const x = width / 2 + scale * LIGHT[0] * 0.08, y = height / 2 - scale * LIGHT[1] * 0.08;
    const haze = pen.createRadialGradient(x, y, scale * 0.94, x, y, scale * 1.22);
    haze.addColorStop(0, air(0.75)); haze.addColorStop(0.25, air(0.32)); haze.addColorStop(0.6, air(0.09)); haze.addColorStop(1, air(0));
    pen.fillStyle = haze; pen.fillRect(0, 0, width, height);
  }
  const image = brush.createImageData(w, h);
  const paint = (i: number, j: number, lon: number, lat: number, shade = 1, shine = 0, haze = 0) => {
    const row = Math.min(MASK_H - 1, Math.floor((90 - lat) * MASK_H / 180));
    const column = Math.floor((wrap(lon) + 180) * MASK_W / 360) % MASK_W;
    const ground = land[row * MASK_W + column];
    if (shape === "globe") {
      // Land stands above the sea: its lit coast is bright and the far one casts a shadow.
      const toLight = land[Math.max(0, row - 3) * MASK_W + (column + MASK_W - 3) % MASK_W];
      if (ground && !toLight) shade *= 1.45; else if (!ground && toLight) shade *= 0.5;
      shine *= ground ? 0.16 : 0.5; // water shines more
    }
    const color = ground ? landColor : seaColor, at = (j * w + i) * 4;
    for (let k = 0; k < 3; k++) image.data[at + k] = color[k]! * shade + airColor[k]! * haze + (255 - color[k]! * 0.5) * shine * (airColor[k]! / 255 * 0.6 + 0.4);
    image.data[at + 3] = 255;
  };
  const turn = turner(look);
  const facing = faces?.map((face) => turn(face.normal)) ?? [];
  const ball = new Path2D(), edge = new Path2D();
  if (level === 2) {
    paintClose(image, look, shape, width, height, view, land, landColor, seaColor, airColor, shadesOf(colors.photo));
    if (shape === "globe" && around) { ball.arc(width / 2, height / 2, scale, 0, Math.PI * 2); edge.addPath(ball); }
  } else if (shape === "map") {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const lat = look.lat + (height / 2 - (j + 0.5) * BLOCK) / scale / RAD, x = ((i + 0.5) * BLOCK - width / 2) / scale;
      if (Math.abs(lat) <= 90 && Math.abs(x) <= Math.PI) paint(i, j, look.lon + x / RAD, lat);
    }
  } else {
    const sin = Math.sin(look.lat * RAD), cos = Math.cos(look.lat * RAD);
    const rims = new Map<string, [Spot, Spot]>(); // edges with only one side in view
    faces!.forEach(({ corners, depth }, index) => {
      const normal = facing[index]!;
      if (normal[2] <= 0) return;
      const spots = corners.map((corner) => { const [x, y] = turn(corner); return { x: width / 2 + scale * x, y: height / 2 - scale * y }; });
      spots.forEach((spot, n) => {
        ball[n ? "lineTo" : "moveTo"](spot.x, spot.y);
        const next = spots[(n + 1) % 3]!, name = [spot, next].map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).sort().join(" ");
        if (!rims.delete(name)) rims.set(name, [spot, next]);
      });
      ball.closePath();
      // One light for the whole side, which is what makes it look flat.
      const shade = 0.34 + 0.95 * Math.max(0, dot(normal, LIGHT));
      const shine = Math.max(0, dot(normal, HALF)) ** 28 * 0.45, haze = (1 - normal[2]) ** 3 * shade * 0.6;
      const [a, b, c] = spots as [Spot, Spot, Spot];
      const across = (from: Spot, to: Spot, x: number, y: number) => (to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x);
      const block = (value: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(value / BLOCK)));
      const right = block(Math.max(a.x, b.x, c.x), w), low = block(Math.max(a.y, b.y, c.y), h);
      for (let j = block(Math.min(a.y, b.y, c.y), h); j <= low; j++) for (let i = block(Math.min(a.x, b.x, c.x), w); i <= right; i++) {
        const px = (i + 0.5) * BLOCK, py = (j + 0.5) * BLOCK;
        // Corners run anticlockwise, and the screen's y points down.
        if (across(a, b, px, py) > 0 || across(b, c, px, py) > 0 || across(c, a, px, py) > 0) continue;
        const x = (px - width / 2) / scale, y = (height / 2 - py) / scale, z = (depth - normal[0] * x - normal[1] * y) / normal[2];
        paint(i, j, look.lon + Math.atan2(x, z * cos - y * sin) / RAD, Math.asin((y * cos + z * sin) / Math.hypot(x, y, z)) / RAD, shade, shine, haze);
      }
    });
    for (const [from, to] of rims.values()) { edge.moveTo(from.x, from.y); edge.lineTo(to.x, to.y); }
  }
  brush.putImageData(image, 0, 0);
  pen.imageSmoothingEnabled = false;
  pen.drawImage(blocks, 0, 0, w * BLOCK, h * BLOCK);

  const stroke = (line: Line) => {
    let last: Spot | null = null;
    const next = (spot: Spot | null) => {
      // A line leaving one side of the map comes back in on the other.
      if (spot && last && Math.abs(spot.x - last.x) < scale * 2.5) pen.lineTo(spot.x, spot.y);
      else if (spot) pen.moveTo(spot.x, spot.y);
      last = spot;
    };
    if (shape === "map") for (const [lon, lat] of line.points) next(view.project(lon, lat));
    else for (const { at, radius, normal } of line.ground[level] ??= line.points.map(([lon, lat]) => groundAt(lon, lat, level))) {
      if (turn(normal)[2] <= 0) { next(null); continue; }
      const [x, y] = turn(at);
      next({ x: width / 2 + scale * radius * x, y: height / 2 - scale * radius * y });
    }
  };
  // The lines are too rough to lie on a close picture, so they make way for it.
  const faint = 1 - ramp(4, 11, look.zoom);
  if (faint) {
    pen.globalAlpha = faint;
    pen.lineWidth = 1;
    pen.strokeStyle = colors.grid;
    pen.beginPath();
    gridLines.forEach(stroke);
    pen.stroke();
    pen.strokeStyle = colors.line;
    pen.beginPath();
    borders[coast].forEach(stroke);
    pen.stroke();
    pen.globalAlpha = 1;
  }
  if (shape === "globe" && around) {
    // Night falls over the borders too, and the edge catches the light.
    const x = width / 2 + scale * LIGHT[0] * 0.7, y = height / 2 - scale * LIGHT[1] * 0.7;
    const dark = pen.createRadialGradient(x, y, scale * 0.5, x, y, scale * 1.75);
    dark.addColorStop(0, "rgb(0 0 0 / 0)"); dark.addColorStop(0.5, "rgb(0 0 0 / .14)"); dark.addColorStop(1, "rgb(0 0 0 / .5)");
    pen.fillStyle = dark;
    pen.fill(ball);
    const rim = pen.createLinearGradient(width / 2 - scale * 0.7, height / 2 - scale * 0.7, width / 2 + scale * 0.7, height / 2 + scale * 0.7);
    rim.addColorStop(0, air(0.95)); rim.addColorStop(0.55, air(0.35)); rim.addColorStop(1, air(0.1));
    pen.strokeStyle = rim; pen.lineWidth = 2; pen.lineCap = "round";
    pen.stroke(edge);
  }
  return view;
}

// Places are worked out for every STEP pixels and the ones between are shared
// out, which is far quicker than working out each and just as good up close.
const STEP = 8;
/** The ground up close, one pixel at a time: the drawn world, then satellite pictures over it. */
function paintClose(image: ImageData, look: Look, shape: Shape, width: number, height: number, view: View, land: Uint8Array, landColor: number[], seaColor: number[], airColor: number[], tones: Uint32Array | null) {
  const { width: w, height: h } = image, out = new Uint32Array(image.data.buffer);
  const share = satelliteShare(look.zoom);
  const wanted = Math.log2(view.scale * Math.max(0.09, Math.cos(look.lat * RAD)) * 2 * Math.PI / 256);
  const pictures = share > 0 ? satelliteFrame(Math.min(DEEPEST, Math.max(1, Math.round(wanted)))) : null;
  const columns = Math.ceil(w / STEP) + 1;
  // Per corner: how far round the world (0 to 1, relative to the look), latitude,
  // how far down the square world, light, and haze.
  type Corner = [number, number, number, number, number];
  const middle = (look.lon + 180) / 360;
  const corner = (x: number, y: number): Corner | null => {
    const place = view.at(x + 0.5, y + 0.5);
    if (!place || Math.abs(place.lat) > 90 || (shape === "map" && Math.abs(place.lon - look.lon) > 180)) return null;
    const p = Math.max(-85.05, Math.min(85.05, place.lat)) * RAD;
    let shade = 1, haze = 0;
    if (shape === "globe") {
      const a = (x + 0.5 - width / 2) / view.scale, b = (height / 2 - y - 0.5) / view.scale, c = Math.sqrt(Math.max(0, 1 - a * a - b * b));
      shade = 0.34 + 0.95 * Math.max(0, a * LIGHT[0] + b * LIGHT[1] + c * LIGHT[2]);
      haze = (1 - c) ** 3 * shade * 0.6;
    }
    const east = shape === "map" ? place.lon - look.lon : wrap(place.lon - look.lon);
    return [east / 360, place.lat, 0.5 - Math.log(Math.tan(Math.PI / 4 + p / 2)) / (2 * Math.PI), shade, haze];
  };
  const [airRed, airGreen, airBlue] = airColor as [number, number, number];
  const put = (at: number, east: number, lat: number, v: number, shade: number, haze: number) => {
    let u = middle + east;
    if (u < 0) u += 1; else if (u >= 1) u -= 1;
    let picture = pictures ? pictures.pixel(u, v) : 0;
    if (picture && tones) picture = tones[((picture & 255) * 77 + (picture >> 8 & 255) * 150 + (picture >> 16 & 255) * 29) >> 8]!;
    let red = picture & 255, green = picture >> 8 & 255, blue = picture >> 16 & 255;
    if (!picture || share < 1) {
      const row = Math.min(MASK_H - 1, ((90 - lat) * MASK_H / 180) | 0);
      const color = land[row * MASK_W + Math.min(MASK_W - 1, (u * MASK_W) | 0)] ? landColor : seaColor, part = picture ? share : 0;
      red = color[0]! + (red - color[0]!) * part; green = color[1]! + (green - color[1]!) * part; blue = color[2]! + (blue - color[2]!) * part;
    }
    red = red * shade + airRed * haze; green = green * shade + airGreen * haze; blue = blue * shade + airBlue * haze;
    out[at] = 0xff000000 | (blue > 255 ? 255 : blue) << 16 | (green > 255 ? 255 : green) << 8 | (red > 255 ? 255 : red);
  };
  let above: (Corner | null)[] = [];
  for (let top = 0; top < h + STEP; top += STEP) {
    const below = Array.from({ length: columns }, (_, i) => corner(i * STEP, top));
    if (top) for (let i = 0; i < columns - 1; i++) {
      const a = above[i], b = above[i + 1], c = below[i], d = below[i + 1];
      const left = i * STEP, right = Math.min(w, left + STEP), upper = top - STEP;
      const even = a && b && c && d && Math.max(Math.abs(b[0] - a[0]), Math.abs(d[0] - c[0]), Math.abs(c[0] - a[0]), Math.abs(d[0] - b[0])) < 0.011;
      for (let y = upper; y < Math.min(h, top); y++) {
        if (!even) {
          for (let x = left; x < right; x++) { const exact = corner(x, y); if (exact) put(y * w + x, ...exact); }
          continue;
        }
        const t = (y - upper) / STEP;
        let east = a[0] + (c[0] - a[0]) * t, lat = a[1] + (c[1] - a[1]) * t, v = a[2] + (c[2] - a[2]) * t, shade = a[3] + (c[3] - a[3]) * t, haze = a[4] + (c[4] - a[4]) * t;
        const eastBy = (b[0] + (d[0] - b[0]) * t - east) / STEP, latBy = (b[1] + (d[1] - b[1]) * t - lat) / STEP, vBy = (b[2] + (d[2] - b[2]) * t - v) / STEP;
        const shadeBy = (b[3] + (d[3] - b[3]) * t - shade) / STEP, hazeBy = (b[4] + (d[4] - b[4]) * t - haze) / STEP;
        for (let x = left; x < right; x++) {
          put(y * w + x, east, lat, v, shade, haze);
          east += eastBy; lat += latBy; v += vBy; shade += shadeBy; haze += hazeBy;
        }
      }
    }
    above = below;
  }
  pictures?.done();
}
