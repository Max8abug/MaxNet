import { useId, type CSSProperties } from "react";
import "./VisitorSign.css";

// The parts of an old home page hit counter, drawn as SVG so the desktop window
// and the monitor in the room menu (RoomMenu.tsx) show the same sign.

const DIGITS = Array.from({ length: 10 }, (_, digit) => digit);

/** Mechanical counter: every digit is a drum that rolls to its number. 84 wide per digit, 124 high. */
export function Odometer({ count, x = 0, y = 0 }: { count: string | null; x?: number; y?: number }) {
  const id = useId();
  const drums = count ?? "-------";
  return (
    <g transform={`translate(${x} ${y})`}>
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop offset="0" stopOpacity=".85" /><stop offset=".3" stopOpacity="0" /><stop offset=".7" stopOpacity="0" /><stop offset="1" stopOpacity=".85" />
        </linearGradient>
      </defs>
      <rect x="-12" y="-12" width={drums.length * 84 + 20} height="148" rx="6" fill="#ff5fd2" />
      <rect x="-6" y="-6" width={drums.length * 84 + 8} height="136" rx="3" fill="#2a0a3c" />
      {[...drums].map((digit, i) => (
        // Keyed from the right, so the units stay the units if the number grows a digit.
        <svg key={drums.length - i} x={i * 84} y="0" width="80" height="124">
          <rect width="80" height="124" fill="#07120a" />
          {digit === "-" ? <text className="vs-digit" x="40" y="97">-</text> : (
            <g className="vs-drum" style={{ transform: `translateY(${-124 * Number(digit)}px)` }}>
              {DIGITS.map((n) => <text key={n} className="vs-digit" x="40" y={97 + n * 124}>{n}</text>)}
            </g>
          )}
          <rect width="80" height="124" fill={`url(#${id})`} />
        </svg>
      ))}
    </g>
  );
}

// A very rough world, 32 x 16.
const WORLD = [
  "................................",
  "....####..###.........###.......",
  ".########.##....#..###########..",
  ".#######........##############..",
  "...#####.......###############..",
  "...#####.......##.###########...",
  "....###.......######.########...",
  "....##........######..##.##.....",
  ".....###.......#####..#..##.....",
  "......####......###.......##....",
  "......#####.....###........#....",
  "......####......###.#.....####..",
  ".......##........#........####..",
  ".......##..................#....",
  ".......#........................",
  "...##########################...",
];
const LAND = WORLD.flatMap((row, y) => [...row].flatMap((c, x) => (c === "#" ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
const DISC = [3, 5, 6, 7, 7, 8, 8, 8, 8, 8, 8, 7, 7, 6, 5, 3].map((r, y) => `M${8 - r} ${y}h${r * 2}v1h${-r * 2}z`).join("");

/** The spinning globe every such page had. `size` across. */
export function PixelGlobe({ x = 0, y = 0, size }: { x?: number; y?: number; size: number }) {
  const id = useId();
  return (
    <g transform={`translate(${x} ${y}) scale(${size / 16})`} shapeRendering="crispEdges">
      <defs>
        <clipPath id={`${id}c`}><path d={DISC} /></clipPath>
        <radialGradient id={`${id}s`} cx=".35" cy=".3" r=".75">
          <stop offset=".2" stopColor="#fff" stopOpacity=".3" /><stop offset=".5" stopOpacity="0" /><stop offset="1" stopColor="#0a0030" stopOpacity=".75" />
        </radialGradient>
      </defs>
      <g clipPath={`url(#${id}c)`}>
        <rect width="16" height="16" fill="#2f7dff" />
        <g className="vs-spin" fill="#4dff6a"><path d={LAND} /><path d={LAND} transform="translate(-32)" /></g>
        <rect width="16" height="16" fill={`url(#${id}s)`} />
      </g>
    </g>
  );
}

const RAINBOW = ["#ff4d5e", "#ff9a3d", "#ffe45c", "#4dff6a", "#4dc3ff", "#b46bff"];
/** The rainbow line that split up the page. */
export function Rainbow({ x = 0, y, width }: { x?: number; y: number; width: number }) {
  const id = useId();
  return (
    <g>
      <defs><linearGradient id={id}>{RAINBOW.map((color, i) => <stop key={color} offset={i / 5} stopColor={color} />)}</linearGradient></defs>
      <rect x={x} y={y} width={width} height="12" rx="6" fill={`url(#${id})`} />
    </g>
  );
}

const NEWS = "★ WELCOME TO MAXNET ★ THANKS FOR STOPPING BY ★ SIGN THE GUESTBOOK ★ TELL YOUR FRIENDS ";
/** Scrolling text, repeated so there is never a gap. */
export function Marquee({ x = 0, y, width }: { x?: number; y: number; width: number }) {
  // A set length for the text keeps the loop seamless in any font.
  const length = NEWS.length * 30;
  return (
    <svg x={x} y={y} width={width} height="64" aria-hidden="true">
      <g className="vs-marquee" style={{ "--vs-loop": `${-length}px` } as CSSProperties}>
        {[0, 1].map((i) => <text key={i} className="vs-news" x={i * length} y="46" textLength={length} xmlSpace="preserve">{NEWS}</text>)}
      </g>
    </svg>
  );
}
