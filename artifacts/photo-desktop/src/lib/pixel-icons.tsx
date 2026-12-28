import type { WindowType } from "../store";

/*
 * 16x16 icons drawn as blocks: a colour letter, then x y width height, painted
 * in order. The black outline round each shape is added when it is drawn.
 */
const INK: Record<string, string> = {
  w: "#ffffff", g: "#c0c0c0", d: "#808080", k: "#101010", n: "#1a2f9e", b: "#2f7ae5", c: "#67d8f5", r: "#d92b2b",
  o: "#ee8322", y: "#ffd944", v: "#35a53c", p: "#a457cf", t: "#a86f38", s: "#f5c79c", m: "#ff7ab5",
};

const ART = {
  app: "w 2 3 12 10;b 2 3 12 3;g 12 4 1 1;d 4 8 7 1;d 4 10 5 1",
  computer: "g 2 2 12 9;d 2 10 12 1;n 3 3 10 6;c 4 4 4 1;c 4 6 6 1;g 6 11 4 1;g 2 12 12 2;v 11 12 2 1;d 3 13 6 1",
  programs: "y 2 3 5 2;y 2 5 11 8;o 2 12 11 1;w 7 7 7 6;b 7 7 7 2;d 8 10 5 1",
  folder: "y 2 3 5 2;y 2 5 12 8;w 3 6 10 1;o 2 12 12 1",
  chat: "w 2 2 12 8;w 4 10 4 1;w 4 11 3 1;w 4 12 1 1;b 4 4 8 1;b 4 6 6 1;b 4 8 7 1",
  mail: "w 2 4 12 9;d 3 5 1 1;d 4 6 1 1;d 5 7 1 1;d 6 8 4 1;d 10 7 1 1;d 11 6 1 1;d 12 5 1 1;r 11 10 2 2",
  board: "t 2 2 12 12;y 3 4 5 4;w 9 3 4 5;c 5 9 6 4;r 5 4 1 1;r 11 3 1 1;r 8 9 1 1",
  globe: "b 5 2 6 12;b 3 3 10 10;b 2 5 12 6;v 5 3 4 3;v 4 5 3 3;v 9 7 4 3;v 6 10 3 2;c 10 3 2 1",
  users: "s 9 3 3 3;t 9 2 3 1;v 9 7 5 6;s 4 4 3 3;k 4 3 3 1;b 2 8 6 6",
  user: "t 6 2 4 2;s 6 4 4 3;b 4 8 8 6;b 3 10 10 4;w 7 8 2 2",
  tv: "d 5 2 1 2;d 10 2 1 2;r 2 4 12 9;w 6 6 2 5;w 8 7 1 3;w 9 8 1 1",
  music: "b 6 2 7 3;b 6 2 2 9;b 11 2 2 8;b 3 10 5 3;b 8 9 5 3;c 6 2 7 1",
  tape: "d 2 4 12 9;w 3 5 10 3;r 3 5 10 1;w 4 9 3 2;w 9 9 3 2;k 5 9 1 1;k 10 9 1 1",
  photo: "w 2 3 12 10;c 3 4 10 5;v 3 9 10 3;v 8 7 4 2;y 4 5 2 2",
  joystick: "d 2 11 12 3;g 2 10 12 1;g 7 5 2 5;r 6 2 4 4;w 7 3 1 1;y 3 11 2 1",
  paint: "t 4 3 9 10;t 2 5 12 6;r 4 5 2 2;y 7 4 2 2;v 10 5 2 2;b 4 8 2 2;w 8 9 3 2",
  pencil: "m 11 2 2 2;y 9 3 3 2;y 8 4 3 2;y 7 5 3 2;y 6 6 3 2;y 5 7 3 2;y 4 8 3 2;s 3 10 2 2;k 2 12 2 1",
  pixels: "w 2 2 12 12;r 2 2 3 3;y 8 2 3 3;b 5 5 3 3;m 11 5 3 3;o 8 8 3 3;v 2 8 3 3;c 5 11 3 3;p 11 11 3 3",
  chart: "w 2 2 12 12;r 4 8 2 5;b 7 4 2 9;v 10 6 2 7",
  calendar: "w 2 3 12 11;r 2 3 12 3;g 4 2 1 2;g 11 2 1 2;b 4 8 2 2;d 7 8 2 2;d 10 8 2 2;d 4 11 2 2;d 7 11 2 2",
  news: "w 2 2 12 12;k 3 3 10 2;b 3 6 4 4;d 8 6 5 1;d 8 8 5 1;d 3 11 10 1",
  gear: "g 6 2 4 12;g 2 6 12 4;g 4 4 8 8;w 6 2 4 1;w 4 4 2 1;d 6 6 4 4;k 7 7 2 2",
  note: "y 2 2 12 12;o 11 11 3 3;t 4 5 8 1;t 4 7 8 1;t 4 9 5 1",
  book: "r 2 3 12 11;w 3 3 4 10;w 9 3 4 10;d 4 5 2 1;d 4 7 2 1;d 10 5 2 1;d 10 7 2 1",
  counter: "g 2 4 12 8;k 3 5 10 6;v 4 6 2 4;k 4 7 1 2;v 7 6 2 4;v 10 6 2 4;k 10 7 1 1",
  shortcut: "w 2 2 12 12;b 6 4 6 2;b 10 4 2 5;b 8 6 2 2;b 6 7 2 2;b 5 9 2 3",
  shield: "y 3 2 10 7;y 4 9 8 2;y 5 11 6 1;y 7 12 2 1;r 7 3 2 8;r 4 5 8 2",
  key: "y 2 3 6 6;t 4 5 2 2;y 8 5 6 2;y 10 7 1 2;y 12 7 2 2",
  floppy: "b 2 2 12 12;g 5 2 6 4;n 8 3 2 2;w 4 8 8 6;d 5 10 6 1;d 5 12 6 1",
  pulse: "g 2 2 12 10;k 3 3 10 7;v 4 7 2 1;v 6 4 1 4;v 7 4 1 5;v 8 7 4 1;g 5 12 6 2",
  search: "g 3 3 7 7;c 4 4 5 5;w 5 5 2 1;t 9 9 3 3;t 11 11 3 3",
  power: "r 5 2 6 12;r 3 3 10 10;r 2 5 12 6;w 7 3 2 5;w 4 6 2 4;w 10 6 2 4;w 5 10 6 2",
  home: "r 7 2 2 1;r 6 3 4 1;r 5 4 6 1;r 4 5 8 1;r 3 6 10 1;r 2 7 12 1;w 3 8 10 6;t 7 10 3 4;c 4 9 2 2",
  signpost: "t 7 2 2 12;v 2 3 11 3;v 13 4 1 1;b 4 8 10 3;b 3 9 1 1",
  info: "b 5 2 6 12;b 3 3 10 10;b 2 5 12 6;w 7 4 2 2;w 7 7 2 5",
  download: "v 6 2 4 5;v 3 7 10 1;v 4 8 8 1;v 5 9 6 1;v 7 10 2 1;g 2 12 12 2;y 11 12 2 1",
  bell: "y 7 2 2 1;y 6 3 4 2;y 5 5 6 5;y 3 10 10 2;w 6 5 1 4;o 7 12 2 2",
  bomb: "d 4 6 7 8;d 3 7 9 6;w 5 8 2 2;t 8 4 1 2;t 9 3 2 1;y 11 2 2 2;r 12 3 1 1",
  door: "t 4 2 8 12;o 5 3 6 4;o 5 8 6 5;y 9 8 1 1",
  windows: "w 2 2 9 7;b 2 2 9 2;w 5 7 9 7;b 5 7 9 2;d 6 11 6 1",
  mycomputer: "g 2 2 9 8;n 3 3 7 5;c 4 4 4 1;c 4 6 2 1;g 5 10 3 1;g 2 11 9 2;d 3 12 7 1;g 11 4 3 9;d 12 5 1 1;d 12 7 1 1;v 12 11 1 1",
  chess: "w 6 2 4 2;w 5 4 6 3;w 3 5 3 2;w 7 7 4 3;w 5 10 7 2;w 4 12 9 2;k 7 4 1 1;d 10 4 1 6;d 4 13 9 1",
  cards: "w 2 2 7 10;r 4 5 3 2;r 5 7 1 1;d 8 4 6 10;w 9 5 5 9;k 11 8 1 3;k 10 9 3 1",
  bird: "y 4 5 8 6;y 3 7 2 3;w 9 4 3 3;k 11 5 1 1;o 11 8 3 2;w 3 8 4 2;o 5 11 5 1",
  cube: "y 2 2 12 12;o 2 12 12 2;c 4 5 3 3;c 9 5 3 3;k 4 10 8 1",
  chip: "r 5 2 6 12;r 3 3 10 10;r 2 5 12 6;w 7 2 2 2;w 7 12 2 2;w 2 7 2 2;w 12 7 2 2;w 6 6 4 4;r 7 7 2 2",
  block: "t 2 4 12 10;v 2 2 12 4;v 4 6 2 1;v 9 6 3 1;o 4 9 2 1;o 9 11 2 1;o 11 8 1 1;y 4 3 1 1;y 10 3 1 1",
  penguin: "n 5 2 6 11;n 3 6 10 5;w 6 7 4 6;w 6 4 1 1;w 9 4 1 1;o 7 5 2 1;o 4 13 3 1;o 9 13 3 1",
  tree: "v 5 2 6 7;v 3 3 10 5;y 5 4 1 1;y 9 6 1 1;t 7 8 2 6;v 2 13 12 1",
  hammer: "d 2 9 8 5;g 3 9 2 4;s 5 3 3 3;s 4 6 5 3;t 8 6 4 1;g 11 2 3 5",
  sunflower: "y 4 2 8 8;y 3 4 10 4;t 6 4 4 4;v 7 10 2 4;v 4 11 3 2;v 9 12 3 1",
  fish: "o 3 5 8 6;o 5 4 5 8;o 11 4 2 3;o 11 9 2 3;o 10 7 2 2;w 4 6 2 2;k 4 7 1 1;y 7 8 2 2",
  heart: "r 3 3 4 2;r 9 3 4 2;r 2 5 12 3;r 3 8 10 2;r 5 10 6 2;r 7 12 2 1;w 4 4 1 2",
  sliders: "g 2 2 12 12;d 4 4 1 8;d 8 4 1 8;d 11 4 1 8;r 3 5 3 2;b 7 8 3 2;v 10 4 3 2",
  cabinet: "d 3 2 10 12;g 4 3 8 5;g 4 9 8 4;w 4 3 8 1;w 4 9 8 1;k 7 5 2 1;k 7 11 2 1",
  pending: "d 2 2 10 11;y 4 4 6 4;w 8 8 6 6;k 10 9 1 3;k 10 11 3 1",
  palette: "g 2 2 12 12;b 3 3 5 5;y 8 3 5 5;r 3 8 5 5;v 8 8 5 5",
} as const;

type ArtName = keyof typeof ART;
export type PixelIconName = ArtName | `cart:${string}`;

/** 3x5 letters, one octal digit a row. */
const LETTERS: Record<string, string> = {
  A: "25755", B: "65656", C: "34443", D: "65556", E: "74647", F: "74644", G: "34553", H: "55755", I: "72227", J: "11152",
  K: "55655", L: "44447", M: "57755", N: "65555", O: "25552", P: "65644", Q: "25563", R: "65655", S: "34216", T: "72222",
  U: "55557", V: "55552", W: "55775", X: "55255", Y: "55222", Z: "71247", 0: "75557", 1: "26227", 2: "61247", 3: "61216",
  4: "55711", 5: "74616", 6: "34652", 7: "71122", 8: "25252", 9: "25316",
};
const CASES = "rbvoptnd", LABELS = "wycsmg";

/** A game cartridge with initials on its label; `at` picks a different colouring for each game. */
export function cartridge(title: string, at: number): PixelIconName {
  const words = title.toUpperCase().replace(/^THE /, "").replace(/[^A-Z0-9 ]/g, "").split(" ").filter(Boolean);
  const initials = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return `cart:${initials}:${at}`;
}
function cartridgeArt(name: string) {
  const [, initials, at] = name.split(":");
  const casing = CASES[+at % CASES.length], label = LABELS[Math.floor(+at / CASES.length) % LABELS.length];
  const blocks = [`${casing} 2 2 12 11`, `${casing} 4 13 8 1`, "k 5 2 1 1", "k 7 2 1 1", "k 9 2 1 1", `${label} 3 4 10 7`];
  [...initials].forEach((letter, index) => {
    [...(LETTERS[letter] ?? "")].forEach((row, y) => {
      for (let x = 0; x < 3; x++) if (+row & (4 >> x)) blocks.push(`k ${4 + index * 5 + x} ${5 + y} 1 1`);
    });
  });
  return blocks.join(";");
}

const drawn = new Map<string, { x: number; y: number; w: number; fill: string }[]>();
function draw(name: PixelIconName) {
  let runs = drawn.get(name);
  if (runs) return runs;
  const grid: string[][] = Array.from({ length: 16 }, () => Array<string>(16).fill(""));
  for (const block of (name.startsWith("cart:") ? cartridgeArt(name) : ART[name as ArtName]).split(";")) {
    const [ink, ...at] = block.split(" ");
    const [x, y, w, h] = at.map(Number);
    for (let row = y; row < y + h; row++) grid[row].fill(INK[ink], x, x + w);
  }
  const outlined = grid.map((row, y) => row.map((fill, x) => fill
    || (row[x - 1] || row[x + 1] || grid[y - 1]?.[x] || grid[y + 1]?.[x] ? "#000" : "")));
  runs = [];
  outlined.forEach((row, y) => {
    for (let x = 0; x < 16;) {
      const start = x, fill = row[x];
      while (x < 16 && row[x] === fill) x++;
      if (fill) runs!.push({ x: start, y, w: x - start, fill });
    }
  });
  drawn.set(name, runs);
  return runs;
}

/** Whole multiples of 16 keep the pixels square. */
export function PixelIcon({ name, size = 16 }: { name: PixelIconName; size?: number }) {
  return (
    <svg className="pixel-icon shrink-0" width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      {draw(name).map((run) => <rect key={`${run.x},${run.y}`} x={run.x} y={run.y} width={run.w} height={1} fill={run.fill} />)}
    </svg>
  );
}

const GLYPHS = {
  min: "M1 6h5v2H1z",
  max: "M0 0h9v9H0zM1 2v6h7V2z",
  restore: "M2 0h7v6H7v3H0V3h2zM3 2v1h4v2h1V2zM1 5v3h5V5z",
  close: "M0 1h2v1h1v1h2V2h1V1h2v1H7v1H6v1H5v1h1v1h1v1h1v1H6V7H5V6H3v1H2v1H0V7h1V6h1V5h1V4H2V3H1V2H0z",
};
export function WindowGlyph({ name }: { name: keyof typeof GLYPHS }) {
  return <svg width="9" height="9" viewBox="0 0 9 9" shapeRendering="crispEdges" fill="currentColor" fillRule="evenodd" aria-hidden="true"><path d={GLYPHS[name]} /></svg>;
}

const WINDOW_ICONS: Partial<Record<WindowType, PixelIconName>> = {
  chat: "chat", dms: "mail", forum: "board", browser: "globe", userlist: "users", mypage: "user", userpage: "user",
  youtube: "tv", music: "music", personalplaylists: "tape", sharedphotos: "photo", photo: "photo", gallery: "photo",
  gamesmanager: "joystick", gameportreview: "pending", portedgame: "joystick", blackjack: "cards", flappy: "bird",
  geometry: "cube", poker: "chip", chess: "chess", eaglercraft: "block", newcp: "penguin", terraria: "tree",
  gettingoverit: "hammer", pvz: "sunflower", webfishing: "fish", undertale: "heart", mycomputer: "mycomputer",
  pixelboard: "pixels", maxpaint: "paint", drawing: "pencil", polls: "chart", planner: "calendar", news: "news",
  settings: "gear", sitesettings: "sliders", featurearchive: "cabinet", text: "note", guestbook: "book", visits: "counter",
  link: "shortcut", ranksadmin: "shield", accountadmin: "key", themelab: "palette", sitebackup: "floppy",
  diagnostics: "pulse", iplookup: "search",
};
export const windowIcon = (type: string): PixelIconName => WINDOW_ICONS[type as WindowType] ?? "app";
