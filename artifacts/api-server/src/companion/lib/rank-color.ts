/** A rank's colour for names on light and on dark screens. */
export interface RankColor { light: string; dark: string }
type Rgb = [number, number, number];

const LIGHT: Rgb = [0xc0, 0xc0, 0xc0], DARK: Rgb = [0x30, 0x39, 0x45]; // what names stand on in Social's grey and dark screens
const ADMIN = "#cc0000";

function brightness(color: Rgb): number {
  const [r, g, b] = color.map((part) => { const c = part / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [brightness(a), brightness(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
export const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;

/** Moves a colour towards black or white, only as far as it takes to read it. */
function readable(hex: string, on: Rgb, towards: 0 | 255): string {
  const from = rgb(hex);
  let color = from;
  for (let step = 1; step <= 20 && contrast(color, on) < 4.5; step++) color = from.map((part) => Math.round(part + (towards - part) * step / 20)) as Rgb;
  return "#" + color.map((part) => part.toString(16).padStart(2, "0")).join("");
}

/** Gives the colour of someone's rank, or null without one. Administrators come before any other rank, as on the main site. */
export function rankColors(ranks: unknown): (user: { isAdmin?: unknown; rank?: unknown }) => RankColor | null {
  const known = new Map<string, RankColor>();
  const add = (name: string, color: string) => known.set(name, { light: readable(color, LIGHT, 0), dark: readable(color, DARK, 255) });
  add("admin", ADMIN);
  for (const rank of Array.isArray(ranks) ? ranks : []) if (typeof rank?.name === "string" && /^#[0-9a-f]{6}$/i.test(rank.color)) add(rank.name, rank.color);
  return (user) => known.get(user.isAdmin ? "admin" : String(user.rank ?? "")) ?? null;
}
