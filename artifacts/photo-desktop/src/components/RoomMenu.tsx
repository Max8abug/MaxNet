import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import "./RoomMenu.css";

// Experimental front page: a dim storeroom of old monitors. Lit screens are the
// menu. To add a destination, give a monitor in MONITORS a `lit` screen and
// handle its id in `choose`; everything else (glow, light spill, keyboard
// access) follows from that.

type Glow = "green" | "amber" | "blue";
type Shape = "square" | "wide" | "slot" | "terminal";
interface Monitor {
  id: string; x: number; base: number; w: number; h: number;
  shape: Shape; tone: 0 | 1 | 2 | 3; tilt?: number; note?: string;
  lit?: Glow; label?: string;
}

const W = 1600;
const H = 1000;
const SHELVES = [300, 650, 952];
const POSTS = [34, 528, 1056, 1550];
const TV = { x: 582, y: 372, w: 436, h: 278 };
const TV_SCREEN = { x: 612, y: 400, w: 292, h: 212 };

const TONES = [
  ["#cdbf9c", "#9a8c6b", "#5f5540"],
  ["#c4b58c", "#8d7d57", "#554a31"],
  ["#d3cbb4", "#a09880", "#625c4b"],
  ["#b9a477", "#857145", "#4f4227"],
] as const;
const GLOW: Record<Glow, string> = { green: "#52e08a", amber: "#ffb347", blue: "#7fb4ff" };

const MONITORS: Monitor[] = [
  { id: "a1", x: 70, base: 300, w: 212, h: 196, shape: "square", tone: 1 },
  { id: "a2", x: 296, base: 300, w: 222, h: 208, shape: "wide", tone: 2, tilt: -1.2 },
  { id: "a3", x: 556, base: 300, w: 204, h: 188, shape: "terminal", tone: 3 },
  { id: "a4", x: 806, base: 300, w: 236, h: 214, shape: "wide", tone: 0, note: "dead?" },
  { id: "a5", x: 1086, base: 300, w: 206, h: 192, shape: "slot", tone: 1, lit: "amber", label: "Amber monitor" },
  { id: "a6", x: 1314, base: 300, w: 222, h: 204, shape: "square", tone: 2 },
  { id: "b1", x: 66, base: 650, w: 232, h: 222, shape: "slot", tone: 0, lit: "green", label: "Green monitor" },
  { id: "b2", x: 314, base: 650, w: 200, h: 186, shape: "square", tone: 3, tilt: 1.4 },
  { id: "b3", x: 1084, base: 650, w: 238, h: 226, shape: "wide", tone: 1 },
  { id: "b4", x: 1338, base: 650, w: 200, h: 190, shape: "terminal", tone: 2 },
  { id: "c1", x: 72, base: 952, w: 214, h: 200, shape: "wide", tone: 2 },
  { id: "c2", x: 302, base: 952, w: 212, h: 204, shape: "terminal", tone: 0, note: "keep" },
  { id: "c3", x: 552, base: 952, w: 230, h: 216, shape: "square", tone: 1 },
  { id: "c4", x: 806, base: 952, w: 234, h: 212, shape: "slot", tone: 3 },
  { id: "c5", x: 1090, base: 952, w: 210, h: 198, shape: "square", tone: 0 },
  { id: "c6", x: 1316, base: 952, w: 222, h: 212, shape: "wide", tone: 1, lit: "blue", label: "Blue monitor" },
];

// Glass bulges slightly on every side, like a real tube.
function tube(x: number, y: number, w: number, h: number) {
  const b = Math.min(w, h) * 0.035;
  const r = Math.min(w, h) * 0.09;
  return `M${x + r},${y} Q${x + w / 2},${y - b} ${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r}
    Q${x + w + b},${y + h / 2} ${x + w},${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h}
    Q${x + w / 2},${y + h + b} ${x + r},${y + h} Q${x},${y + h} ${x},${y + h - r}
    Q${x - b},${y + h / 2} ${x},${y + r} Q${x},${y} ${x + r},${y} Z`;
}

function screenOf(m: Monitor) {
  const side = m.shape === "terminal" ? m.w * 0.24 : m.w * 0.11;
  const left = m.w * 0.11;
  const chin = m.shape === "terminal" ? m.h * 0.17 : m.h * 0.25;
  return { x: m.x + left, y: m.base - m.h + m.h * 0.105, w: m.w - left - side, h: m.h - m.h * 0.105 - chin };
}

function Casing({ m }: { m: Monitor }) {
  const [light, , dark] = TONES[m.tone];
  const top = m.base - m.h;
  const s = screenOf(m);
  const bottom = m.base - 12;
  const chinY = s.y + s.h + m.h * 0.055;
  const right = m.x + m.w;
  return (
    <g transform={m.tilt ? `rotate(${m.tilt} ${m.x + m.w / 2} ${m.base})` : undefined}>
      {/* rear housing, seen just above the front bezel */}
      <path d={`M${m.x + 16},${top + 10} L${m.x + 34},${top - 11} H${right - 34} L${right - 16},${top + 10} Z`} fill={dark} />
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} d={`M${m.x + m.w * (0.3 + i * 0.05)},${top - 8} v7`} stroke="#1c180f" strokeWidth="2" opacity=".7" />
      ))}
      <path d={`M${m.x + m.w * 0.22},${m.base} L${m.x + m.w * 0.27},${bottom - 2} H${right - m.w * 0.27} L${right - m.w * 0.22},${m.base} Z`} fill={dark} />
      <rect x={m.x} y={top} width={m.w} height={m.h - 12} rx="9" fill={`url(#rm-tone${m.tone})`} />
      <rect x={m.x} y={top} width={m.w} height={m.h - 12} rx="9" fill="url(#rm-side)" />
      <path d={`M${m.x + 9},${top + 1.5} H${right - 9}`} stroke={light} strokeWidth="3" strokeLinecap="round" opacity=".8" />
      {/* recessed bezel */}
      <rect x={s.x - 11} y={s.y - 11} width={s.w + 22} height={s.h + 22} rx="13" fill="url(#rm-recess)" />
      <rect x={s.x - 11} y={s.y - 11} width={s.w + 22} height={s.h + 22} rx="13" fill="none" stroke={light} strokeOpacity=".35" strokeWidth="1.5" />
      <path d={tube(s.x, s.y, s.w, s.h)} fill="url(#rm-glass)" stroke="#0c0d0b" strokeWidth="3" />
      <path d={`M${s.x + s.w * 0.08},${s.y + s.h * 0.5} L${s.x + s.w * 0.1},${s.y + s.h * 0.1} Q${s.x + s.w * 0.3},${s.y + s.h * 0.04} ${s.x + s.w * 0.52},${s.y + s.h * 0.05} Z`} fill="#dfe9e0" opacity=".07" />
      {m.shape === "terminal" ? (
        <g>
          {[0, 1].map((i) => <circle key={i} cx={right - m.w * 0.095} cy={s.y + 14 + i * 27} r="9" fill={dark} stroke={light} strokeOpacity=".4" />)}
          {Array.from({ length: 6 }, (_, i) => <path key={i} d={`M${right - m.w * 0.15},${s.y + 66 + i * 8} h${m.w * 0.11}`} stroke="#2a2417" strokeWidth="3" />)}
        </g>
      ) : (
        <g>
          <path d={`M${m.x + 6},${chinY} H${right - 6}`} stroke="#2a2417" strokeOpacity=".55" strokeWidth="2" />
          <rect x={m.x + m.w * 0.11} y={chinY + 9} width={m.w * 0.17} height="8" rx="1.5" fill={dark} opacity=".75" />
          <rect x={right - m.w * 0.2} y={chinY + 6} width={m.w * 0.1} height="13" rx="2" fill={light} stroke={dark} />
          <circle cx={right - m.w * 0.25} cy={chinY + 13} r="2.6" fill={m.lit ? "#7dff8a" : "#2c2a1c"} />
          {m.shape === "slot" && <path d={`M${m.x + m.w * 0.36},${chinY + 13} h${m.w * 0.28}`} stroke="#19160e" strokeWidth="6" strokeLinecap="round" />}
          {m.shape === "wide" && Array.from({ length: 5 }, (_, i) => <circle key={i} cx={m.x + m.w * (0.42 + i * 0.055)} cy={chinY + 13} r="3.4" fill={dark} />)}
        </g>
      )}
      {m.note && (
        <g transform={`rotate(-4 ${s.x + s.w - 30} ${s.y + 20})`}>
          <rect x={s.x + s.w - 62} y={s.y - 4} width="58" height="44" fill="#c9b45a" />
          <text x={s.x + s.w - 33} y={s.y + 23} textAnchor="middle" className="rm-hand" fontSize="17">{m.note}</text>
        </g>
      )}
    </g>
  );
}

const TERMINAL_LINES: Record<Glow, number[]> = {
  green: [0.62, 0.4, 0.74, 0.28, 0.55, 0.2],
  amber: [0.35, 0.7, 0.5, 0.66, 0.24],
  blue: [0.5, 0.5, 0.3, 0.68, 0.44, 0.58],
};

function LitScreen({ m, message, onChoose }: { m: Monitor; message: boolean; onChoose: () => void }) {
  const s = screenOf(m);
  const color = GLOW[m.lit!];
  const step = s.h / 8.5;
  return (
    <Choice label={`${m.label}: nothing connected yet`} onChoose={onChoose} outline={s}>
      <g className={`rm-tube rm-tube-${m.lit}`}>
        <path d={tube(s.x, s.y, s.w, s.h)} fill={`url(#rm-lit-${m.lit})`} />
        {message ? (
          <text x={s.x + s.w / 2} y={s.y + s.h / 2 + 7} textAnchor="middle" className="rm-crt-text" fontSize="21" fill={color}>NO SIGNAL</text>
        ) : (
          <g fill={color}>
            {TERMINAL_LINES[m.lit!].map((length, i) => (
              <rect key={i} x={s.x + s.w * 0.1} y={s.y + step * (i + 1)} width={s.w * length} height={step * 0.36} opacity=".8" />
            ))}
            <rect className="rm-cursor" x={s.x + s.w * 0.1} y={s.y + step * (TERMINAL_LINES[m.lit!].length + 1)} width={step * 0.45} height={step * 0.7} />
          </g>
        )}
        <path d={tube(s.x, s.y, s.w, s.h)} fill="url(#rm-scan)" />
        <path d={tube(s.x, s.y, s.w, s.h)} fill="url(#rm-curve)" />
      </g>
    </Choice>
  );
}

function Choice({ label, onChoose, outline, children }: {
  label: string; onChoose: () => void; outline: { x: number; y: number; w: number; h: number }; children: ReactNode;
}) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onChoose();
  };
  return (
    <g className="rm-choice" role="button" tabIndex={0} aria-label={label} onClick={onChoose} onKeyDown={onKeyDown}>
      {children}
      <rect className="rm-focus" x={outline.x - 9} y={outline.y - 9} width={outline.w + 18} height={outline.h + 18} rx="14" />
    </g>
  );
}

function TvSet() {
  const { x, y, w, h } = TV;
  const right = x + w;
  return (
    <g>
      <g stroke="#8f9390" strokeWidth="3.5" strokeLinecap="round">
        <path d={`M${x + 210},${y + 2} L${x + 92},${y - 62}`} />
        <path d={`M${x + 226},${y + 2} L${x + 352},${y - 66}`} />
      </g>
      <circle cx={x + 92} cy={y - 62} r="4" fill="#b9bdb9" /><circle cx={x + 352} cy={y - 66} r="4" fill="#b9bdb9" />
      <path d={`M${x + 186},${y + 2} q32,-34 64,0 Z`} fill="#1d1a16" />
      <rect x={x + 34} y={y + h - 12} width="26" height="12" fill="#14100b" /><rect x={right - 60} y={y + h - 12} width="26" height="12" fill="#14100b" />
      <rect x={x} y={y} width={w} height={h - 10} rx="12" fill="url(#rm-wood)" />
      {Array.from({ length: 13 }, (_, i) => (
        <path key={i} d={`M${x + 6},${y + 12 + i * 20} q${w * 0.25},${i % 2 ? 7 : -6} ${w * 0.5},0 t${w * 0.5 - 12},${i % 3 ? 3 : -4}`} fill="none" stroke="#2a1508" strokeOpacity=".4" strokeWidth={i % 3 ? 1.5 : 3} />
      ))}
      <path d={`M${x + 12},${y + 1.5} H${right - 12}`} stroke="#c98b52" strokeWidth="2.5" opacity=".7" />
      <rect x={x + 12} y={y + 12} width={w - 24} height={h - 34} rx="8" fill="#1b1916" stroke="#8a8272" strokeWidth="2" />
      <path d={tube(TV_SCREEN.x - 7, TV_SCREEN.y - 7, TV_SCREEN.w + 14, TV_SCREEN.h + 14)} fill="#050505" stroke="#38342c" strokeWidth="3" />
      {/* control panel */}
      <rect x={right - 102} y={y + 22} width="80" height={h - 54} rx="4" fill="url(#rm-panel)" />
      {[0, 1].map((i) => (
        <g key={i} transform={`translate(${right - 62} ${y + 58 + i * 64})`}>
          <circle r="25" fill="#0f0e0c" />
          {Array.from({ length: 12 }, (_, n) => <path key={n} d="M0,-24 v5" stroke="#cfc6b0" strokeOpacity=".6" strokeWidth="1.5" transform={`rotate(${n * 30})`} />)}
          <circle r="16" fill="url(#rm-knob)" />
          <rect x="-2.5" y="-15" width="5" height="17" rx="2" fill="#e8e0cc" transform={`rotate(${i ? -50 : 35})`} />
        </g>
      ))}
      {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${right - 92},${y + 166 + i * 7.5} h60`} stroke="#090807" strokeWidth="3.5" />)}
    </g>
  );
}

function TvPicture() {
  const { x, y, w, h } = TV_SCREEN;
  return (
    <g className="rm-tube rm-tv-picture">
      <clipPath id="rm-tv-clip"><path d={tube(x, y, w, h)} /></clipPath>
      <g clipPath="url(#rm-tv-clip)">
        <rect x={x - 10} y={y - 10} width={w + 20} height={h + 20} fill="#0a8f8c" />
        {[0, 1, 2, 3].map((i) => (
          <g key={i} transform={`translate(${x + 18} ${y + 18 + i * 40})`}>
            <rect width="20" height="16" fill={["#f3e27a", "#e9eef0", "#9fd0ff", "#ffb6a3"][i]} stroke="#063b3a" />
            <rect x="-3" y="21" width="26" height="4" fill="#dff" opacity=".85" />
          </g>
        ))}
        <g transform={`translate(${x + 72} ${y + 36})`}>
          <rect x="5" y="5" width="180" height="112" fill="#033" opacity=".45" />
          <rect width="180" height="112" fill="#c9c9c6" />
          <path d="M0,112 V0 H180" fill="none" stroke="#fff" strokeWidth="2.5" />
          <rect x="4" y="4" width="172" height="17" fill="#0b2a8f" />
          <text x="10" y="17" className="rm-ui-text" fontSize="12.5" fill="#fff">MaxNet</text>
          <rect x="161" y="7" width="12" height="11" fill="#d6d6d2" />
          <text x="90" y="60" textAnchor="middle" className="rm-ui-text" fontSize="19" fill="#111">Enter desktop</text>
          <rect x="52" y="76" width="76" height="22" fill="#dcdcd8" stroke="#222" />
          <path d="M54,96 V78 H126" fill="none" stroke="#fff" strokeWidth="2" />
          <text x="90" y="92" textAnchor="middle" className="rm-ui-text" fontSize="13" fill="#111">OK</text>
        </g>
        <rect x={x - 10} y={y + h - 24} width={w + 20} height="34" fill="#c9c9c6" />
        <path d={`M${x - 10},${y + h - 24} h${w + 20}`} stroke="#fff" strokeWidth="2" />
        <rect x={x + 12} y={y + h - 19} width="46" height="14" fill="#dcdcd8" stroke="#555" />
        <text x={x + 35} y={y + h - 8} textAnchor="middle" className="rm-ui-text" fontSize="10.5" fill="#111">Start</text>
        <rect className="rm-roll" x={x - 10} y={y - 60} width={w + 20} height="46" fill="#fff" opacity=".07" />
      </g>
      <path d={tube(x, y, w, h)} fill="url(#rm-scan)" />
      <path d={tube(x, y, w, h)} fill="url(#rm-curve)" />
      <path d={`M${x + 20},${y + 96} L${x + 24},${y + 20} Q${x + 80},${y + 6} ${x + 158},${y + 8} Z`} fill="#fff" opacity=".08" />
    </g>
  );
}

// [x at ceiling, sag x, sag y, end x, end y, thickness]
const BACK_WIRES = [
  [180, 260, 210, 420, -20, 5], [420, 700, 270, 980, -20, 4], [900, 1090, 190, 1300, -20, 6], [1180, 1420, 250, 1640, 40, 4],
];
const FRONT_WIRES = [
  { x: 296, d: "M0,-20 C-14,150 26,300 4,470 q-10,50 18,66", w: 7, plug: "translate(22 516) rotate(-62)" },
  { x: 150, d: "M0,-20 C22,90 -20,190 8,262", w: 5, plug: "translate(8 262)" },
  { x: 548, d: "M0,-20 C-22,120 24,230 -6,396 c-8,40 14,60 4,96", w: 6, plug: "translate(-2 472) rotate(12)" },
  { x: 1068, d: "M0,-20 C24,110 -18,210 10,352", w: 5, plug: "translate(10 352) rotate(-5)" },
  { x: 1302, d: "M0,-20 C-26,170 22,300 -8,452 q-10,58 24,60 q30,-4 18,-52", w: 6, plug: "translate(34 460) rotate(166)" },
  { x: 1492, d: "M0,-20 C16,120 -26,260 6,400 c12,60 -14,120 2,196", w: 8, plug: "translate(8 596) rotate(-6)" },
];
const SWAGS = [
  "M-20,40 C240,190 420,170 640,-20", "M520,-20 C700,130 980,150 1190,-20", "M980,-20 C1200,210 1420,170 1640,60",
];

function Defs() {
  return (
    <defs>
      <linearGradient id="rm-wall" x2="0" y2="1"><stop stopColor="#1f2523" /><stop offset=".55" stopColor="#39413b" /><stop offset="1" stopColor="#262a25" /></linearGradient>
      <linearGradient id="rm-steel" x2="0" y2="1"><stop stopColor="#7c8580" /><stop offset=".25" stopColor="#59625d" /><stop offset="1" stopColor="#2f3633" /></linearGradient>
      <linearGradient id="rm-post"><stop stopColor="#3b4340" /><stop offset=".4" stopColor="#77807b" /><stop offset="1" stopColor="#2b312e" /></linearGradient>
      <linearGradient id="rm-under" x2="0" y2="1"><stop stopColor="#000" stopOpacity=".75" /><stop offset="1" stopColor="#000" stopOpacity="0" /></linearGradient>
      {TONES.map(([light, mid, dark], i) => (
        <linearGradient key={i} id={`rm-tone${i}`} x2="0" y2="1"><stop stopColor={light} /><stop offset=".6" stopColor={mid} /><stop offset="1" stopColor={dark} /></linearGradient>
      ))}
      <linearGradient id="rm-side"><stop stopColor="#000" stopOpacity=".32" /><stop offset=".07" stopColor="#000" stopOpacity="0" /><stop offset=".9" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".42" /></linearGradient>
      <linearGradient id="rm-recess" x2="0" y2="1"><stop stopColor="#2e2a20" /><stop offset="1" stopColor="#8b8067" /></linearGradient>
      <radialGradient id="rm-glass" cx=".4" cy=".3" r=".9"><stop stopColor="#46504a" /><stop offset=".55" stopColor="#1f2622" /><stop offset="1" stopColor="#0c0f0d" /></radialGradient>
      <linearGradient id="rm-wood" x2="0" y2="1"><stop stopColor="#a4622f" /><stop offset=".5" stopColor="#7a431d" /><stop offset="1" stopColor="#46230e" /></linearGradient>
      <linearGradient id="rm-panel" x2="0" y2="1"><stop stopColor="#5d574b" /><stop offset="1" stopColor="#2e2a23" /></linearGradient>
      <radialGradient id="rm-knob" cx=".35" cy=".3"><stop stopColor="#9b9482" /><stop offset="1" stopColor="#2f2b24" /></radialGradient>
      <radialGradient id="rm-lit-green"><stop stopColor="#0f4a2b" /><stop offset="1" stopColor="#062012" /></radialGradient>
      <radialGradient id="rm-lit-amber"><stop stopColor="#573408" /><stop offset="1" stopColor="#261503" /></radialGradient>
      <radialGradient id="rm-lit-blue"><stop stopColor="#23479c" /><stop offset="1" stopColor="#0d1c4a" /></radialGradient>
      <radialGradient id="rm-curve" r=".72"><stop offset=".6" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".5" /></radialGradient>
      <pattern id="rm-scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1.4" fill="#000" opacity=".2" /></pattern>
      <pattern id="rm-holes" width="20" height="26" patternUnits="userSpaceOnUse"><rect x="7" y="8" width="6" height="11" rx="3" fill="#121513" /></pattern>
      <pattern id="rm-block" width="200" height="92" patternUnits="userSpaceOnUse">
        <path d="M0,1 H200 M0,47 H200 M50,1 V47 M150,47 V92" stroke="#141816" strokeWidth="3" opacity=".6" />
        <path d="M0,4 H200 M0,50 H200" stroke="#5a645d" strokeWidth="1" opacity=".35" />
      </pattern>
      <radialGradient id="rm-hole"><stop stopColor="#000" stopOpacity=".95" /><stop offset=".45" stopColor="#000" stopOpacity=".6" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
      {(Object.keys(GLOW) as Glow[]).map((name) => (
        <radialGradient key={name} id={`rm-spill-${name}`}><stop stopColor={GLOW[name]} stopOpacity=".42" /><stop offset=".4" stopColor={GLOW[name]} stopOpacity=".14" /><stop offset="1" stopColor={GLOW[name]} stopOpacity="0" /></radialGradient>
      ))}
      <radialGradient id="rm-spill-tv"><stop stopColor="#7ff5ea" stopOpacity=".5" /><stop offset=".4" stopColor="#4fd6cc" stopOpacity=".17" /><stop offset="1" stopColor="#4fd6cc" stopOpacity="0" /></radialGradient>
      <mask id="rm-dark-mask" maskUnits="userSpaceOnUse" x="-20" y="-20" width={W + 40} height={H + 40}>
        <rect x="-20" y="-20" width={W + 40} height={H + 40} fill="#fff" />
        <ellipse cx={TV_SCREEN.x + TV_SCREEN.w / 2 + 40} cy={TV_SCREEN.y + TV_SCREEN.h / 2} rx="560" ry="440" fill="url(#rm-hole)" />
        {MONITORS.filter((m) => m.lit).map((m) => {
          const s = screenOf(m);
          return <ellipse key={m.id} cx={s.x + s.w / 2} cy={s.y + s.h / 2} rx="290" ry="250" fill="url(#rm-hole)" />;
        })}
      </mask>
    </defs>
  );
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function RoomMenu({ onEnter, onGone }: { onEnter: () => void; onGone: () => void }) {
  const roomRef = useRef<HTMLDivElement>(null);
  const tvRef = useRef<SVGPathElement>(null);
  const timers = useRef<number[]>([]);
  const [phase, setPhase] = useState<"room" | "zoom" | "fade">("room");
  const [zoom, setZoom] = useState<CSSProperties>();
  const [noSignal, setNoSignal] = useState<string | null>(null);

  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);
  const later = (run: () => void, ms: number) => { timers.current.push(window.setTimeout(run, ms)); };

  // Nearby cables drift against the shelf as the pointer moves.
  const onPointerMove = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse" || phase !== "room" || reducedMotion()) return;
    roomRef.current?.style.setProperty("--rm-x", String(event.clientX / window.innerWidth - 0.5));
  };

  const enter = () => {
    if (phase !== "room" || !tvRef.current) return;
    const box = tvRef.current.getBoundingClientRect();
    const quick = reducedMotion();
    if (!quick) {
      // Move the TV screen to the middle and grow it past the viewport edges.
      const scale = Math.max(window.innerWidth / box.width, window.innerHeight / box.height) * 1.12;
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      setZoom({
        transformOrigin: `${cx}px ${cy}px`,
        transform: `translate(${window.innerWidth / 2 - cx}px, ${window.innerHeight / 2 - cy}px) scale(${scale})`,
      });
    }
    setPhase("zoom");
    later(() => { onEnter(); setPhase("fade"); later(onGone, 450); }, quick ? 0 : 1000);
  };

  const choose = (id: string) => {
    if (phase !== "room") return;
    setNoSignal(id);
    later(() => setNoSignal((current) => (current === id ? null : current)), 2200);
  };

  const lit = MONITORS.filter((m) => m.lit);
  return (
    <main ref={roomRef} className={`rm-room rm-${phase}`} onPointerMove={onPointerMove}>
      <h1 className="sr-only">MaxNet: choose a glowing screen</h1>
      <p className="sr-only" role="status">{noSignal ? "No signal. This screen is not connected yet." : ""}</p>
      <svg className="rm-scene" style={zoom} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
        <Defs />
        <rect x="-900" y="-20" width={W + 1800} height={H + 40} fill="url(#rm-wall)" />
        <rect x="-900" y="-20" width={W + 1800} height={H + 40} fill="url(#rm-block)" />
        <path d="M150,-10 c20,180 -16,300 6,520 M1010,-10 c-14,120 18,240 -4,380 M1430,-10 c26,200 -14,340 10,610" stroke="#131715" strokeWidth="26" opacity=".25" fill="none" />

        <g fill="none" stroke="#151817" strokeLinecap="round">
          {BACK_WIRES.map(([x, sx, sy, ex, ey, t]) => <path key={x} d={`M${x},-20 Q${sx},${sy! * 2} ${ex},${ey}`} strokeWidth={t} />)}
        </g>

        {POSTS.map((x) => (
          <g key={x}><rect x={x - 11} y="-20" width="22" height={H + 40} fill="url(#rm-post)" /><rect x={x - 10} y="-20" width="20" height={H + 40} fill="url(#rm-holes)" /></g>
        ))}
        {SHELVES.map((y) => (
          <g key={y}>
            <rect x="16" y={y + 26} width={W - 32} height="86" fill="url(#rm-under)" />
            <rect x="16" y={y - 7} width={W - 32} height="8" fill="#3d4541" />
            <rect x="14" y={y} width={W - 28} height="26" rx="2" fill="url(#rm-steel)" />
            <path d={`M14,${y + 1.5} H${W - 14}`} stroke="#aab4ad" strokeWidth="2" opacity=".6" />
            {POSTS.map((x) => <circle key={x} cx={x} cy={y + 13} r="5" fill="#252b28" stroke="#8b958f" />)}
          </g>
        ))}

        {MONITORS.map((m) => (
          <g key={m.id}>
            <ellipse cx={m.x + m.w / 2} cy={m.base - 1} rx={m.w * 0.5} ry="7" fill="#000" opacity=".6" />
            <Casing m={m} />
          </g>
        ))}
        <ellipse cx={TV.x + TV.w / 2} cy={TV.y + TV.h} rx={TV.w * 0.51} ry="7" fill="#000" opacity=".65" />
        <TvSet />

        {/* power leads trailing over the shelf edges */}
        <g fill="none" stroke="#1a1916" strokeLinecap="round" strokeWidth="6">
          <path d="M288,296 C284,380 330,404 300,468" /><path d="M1070,646 C1052,720 1090,760 1064,846" />
          <path d="M540,646 C520,700 566,744 542,812" /><path d="M776,296 C764,322 790,338 780,366" strokeWidth="5" />
        </g>

        <rect x="-900" y="-20" width={W + 1800} height={H + 40} fill="#050807" opacity=".84" mask="url(#rm-dark-mask)" />
        <g className="rm-spill">
          <ellipse cx={TV_SCREEN.x + TV_SCREEN.w / 2} cy={TV_SCREEN.y + TV_SCREEN.h / 2} rx="470" ry="360" fill="url(#rm-spill-tv)" />
          {lit.map((m) => {
            const s = screenOf(m);
            return <ellipse key={m.id} cx={s.x + s.w / 2} cy={s.y + s.h / 2} rx="240" ry="205" fill={`url(#rm-spill-${m.lit})`} />;
          })}
        </g>

        {lit.map((m) => <LitScreen key={m.id} m={m} message={noSignal === m.id} onChoose={() => choose(m.id)} />)}
        <Choice label="Television: enter the MaxNet desktop" onChoose={enter} outline={TV_SCREEN}>
          <rect x={TV.x} y={TV.y} width={TV.w} height={TV.h} fill="transparent" />
          <path ref={tvRef} d={tube(TV_SCREEN.x, TV_SCREEN.y, TV_SCREEN.w, TV_SCREEN.h)} fill="#0a8f8c" />
          <TvPicture />
        </Choice>

        <g className="rm-near" aria-hidden="true">
          <g fill="none" stroke="#070908" strokeLinecap="round">
            {SWAGS.map((d, i) => <path key={d} d={d} strokeWidth={9 - i} />)}
          </g>
          {FRONT_WIRES.map((wire, i) => (
            <g key={wire.x} transform={`translate(${wire.x} 0)`}>
              <g className="rm-sway" style={{ animationDelay: `${i * -1.7}s`, animationDuration: `${7 + (i % 3) * 1.6}s` }}>
                <path d={wire.d} fill="none" stroke="#070908" strokeWidth={wire.w} strokeLinecap="round" />
                <path d={wire.d} fill="none" stroke="#6f8a82" strokeOpacity=".28" strokeWidth="1.2" transform={`translate(${wire.w / 2 - 1} 0)`} />
                <g transform={wire.plug}>
                  <path d="M-8,0 h16 l3,22 h-22 Z" fill="#0b0d0c" /><path d="M-5,22 v13 M5,22 v13" stroke="#7d837d" strokeWidth="3" />
                </g>
              </g>
            </g>
          ))}
        </g>
      </svg>
      <div className="rm-vignette" />
    </main>
  );
}
