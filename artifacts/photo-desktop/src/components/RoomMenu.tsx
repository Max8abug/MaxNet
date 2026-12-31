import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import photo from "@/assets/monitor-room.webp";
import depth from "@/assets/monitor-room-depth.webp";
import glass from "@/assets/monitor-room-glass.webp";
import mist from "@/assets/monitor-room-mist.webp";
import places from "@/assets/monitor-room.json";
import { useAuth } from "@/lib/auth-store";
import { useVisitCount } from "@/lib/visits";
import { Marquee, Odometer, PixelGlobe, Rainbow } from "./VisitorSign";
import RoomBios from "./RoomBios";
import { startPc, type PcSound } from "./room-sound";
import "./RoomMenu.css";

// The picture and the screen corners in monitor-room.json are both produced by
// scripts/monitor-room/render.py; re-render there rather than editing them.
const W = 1600;
const H = 1000;

type ScreenId = keyof typeof places;
type Point = [number, number];

const CORNERS = Object.fromEntries(
  Object.entries(places).map(([id, points]) => [id, points.map(([x, y]) => [x * W, y * H])]),
) as Record<ScreenId, Point[]>;

// `start` is what the start-up screen says it is loading.
const SCREENS: { id: ScreenId; label: string; color: string; start: string }[] = [
  { id: "green", label: "Social monitor: open MaxNet Social", color: "#5dff94", start: "MaxNet Social" },
  { id: "amber", label: "Account monitor: sign in or manage your account", color: "#ffad3b", start: "MaxNet Accounts" },
  { id: "blue", label: "Videos monitor: open the tape shelf", color: "#8fb0ff", start: "MaxNet Videos" },
  { id: "desktop", label: "Main monitor: enter the MaxNet desktop", color: "#4ff0e4", start: "MaxNet OS" },
];
// The visitor counter also opens something, but only for administrators.
const MODERATION: (typeof SCREENS)[number] = { id: "visitors", label: "Visitor monitor: open moderation", color: "#ff8fe0", start: "MaxNet Moderation" };

// The desktop app's interface (artifacts/maxnet-desktop), served by the API server.
const SOCIAL_URL = `${import.meta.env.BASE_URL}companion/`;

// The grey disc in the middle of the smashed screen (bottom left) is a way
// through to the hidden room. In picture units, like CORNERS.
const HOLE = { x: 143.5, y: 858.5, r: 21 };

/** Screen outline with the slightly bowed sides of a picture tube. */
function tube(points: Point[], grow = 0) {
  const cx = points.reduce((sum, p) => sum + p[0], 0) / 4;
  const cy = points.reduce((sum, p) => sum + p[1], 0) / 4;
  const p = points.map(([x, y]) => [x + Math.sign(x - cx) * grow, y + Math.sign(y - cy) * grow]);
  const along = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return p.map((corner, i) => {
    const next = p[(i + 1) % 4];
    const start = along(corner, next, 0.06);
    const end = along(corner, next, 0.94);
    const after = along(next, p[(i + 2) % 4], 0.06);
    return `${i ? "" : `M${start}`} L${end} Q${next} ${after}`;
  }).join(" ") + " Z";
}

const centre = (points: Point[]): Point => [
  points.reduce((sum, p) => sum + p[0], 0) / 4,
  points.reduce((sum, p) => sum + p[1], 0) / 4,
];

function Choice({ id, label, color, onChoose }: {
  id: ScreenId; label: string; color: string; onChoose: () => void;
}) {
  const [x, y] = centre(CORNERS[id]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onChoose();
  };
  return (
    <g role="button" tabIndex={0} aria-label={label} className={`rm-choice rm-choice-${id}`} onClick={onChoose} onKeyDown={onKeyDown}>
      <ellipse className="rm-glow" cx={x} cy={y} rx="230" ry="190" fill={`url(#rm-glow-${id})`} />
      <path className="rm-hit" d={tube(CORNERS[id], 22)} />
      <path className="rm-tube" d={tube(CORNERS[id])} />
      <path className="rm-focus" d={tube(CORNERS[id], 7)} stroke={color} />
    </g>
  );
}

/** Moving TV static on the lit glass. The mask keeps it behind cables that hang in front. */
function Static() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const tile = document.createElement("canvas");
    tile.width = tile.height = 256;
    const tileCtx = tile.getContext("2d")!;
    const grain = tileCtx.createImageData(256, 256);
    for (let i = 0; i < grain.data.length; i += 4) {
      const value = Math.random();
      grain.data[i] = grain.data[i + 1] = grain.data[i + 2] = value * 255;
      grain.data[i + 3] = 90 + Math.random() * 165;
    }
    tileCtx.putImageData(grain, 0, 0);
    const pattern = ctx.createPattern(tile, "repeat")!;
    const screens = Object.entries(CORNERS).map(([id, points], index) => {
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const x = Math.min(...xs) - 6;
      const y = Math.min(...ys) - 6;
      return { id, index, x, y, w: Math.max(...xs) + 6 - x, h: Math.max(...ys) + 6 - y };
    });
    const mask = new Image();

    const draw = (time: number) => {
      ctx.clearRect(0, 0, W, H);
      for (const { id, index, x, y, w, h } of screens) {
        // Reception drifts, with a short burst of heavy snow every few seconds.
        const burst = (time / 1000 + index * 1.9) % 6.5 < 0.35;
        const level = burst ? 0.62 : (id === "desktop" ? 0.3 : 0.36) + 0.07 * Math.sin(time / 700 + index * 2);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.globalAlpha = level;
        pattern.setTransform(new DOMMatrix([2.1, 0, 0, 1.5, Math.random() * 512, Math.random() * 512]));
        ctx.fillStyle = pattern;
        ctx.fillRect(x, y, w, h);
        // A pale bar rolls down the tube and a few torn lines jump about.
        const bar = y - 50 + ((time / 26 + index * 90) % (h + 100));
        const fade = ctx.createLinearGradient(0, bar - 34, 0, bar + 34);
        fade.addColorStop(0, "rgb(255 255 255 / 0)");
        fade.addColorStop(0.5, "rgb(255 255 255 / .4)");
        fade.addColorStop(1, "rgb(255 255 255 / 0)");
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = fade;
        ctx.fillRect(x, bar - 34, w, 68);
        ctx.fillStyle = "#fff";
        for (let i = burst ? 7 : 2; i > 0; i--) {
          ctx.globalAlpha = 0.1 + Math.random() * 0.3;
          ctx.fillRect(x + Math.random() * w * 0.5, y + Math.random() * h, w * (0.2 + Math.random() * 0.6), 1.5);
        }
        ctx.restore();
      }
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(mask, 0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";
    };

    let frame = 0;
    let last = -Infinity;
    const still = reducedMotion();
    const tick = (time: number) => {
      if (time - last >= 50) { last = time; draw(still ? 1000 : time); }
      if (still) return; // one frozen frame
      frame = requestAnimationFrame(tick);
    };
    mask.onload = () => { frame = requestAnimationFrame(tick); };
    mask.src = glass;
    return () => { mask.onload = null; cancelAnimationFrame(frame); };
  }, []);

  return <canvas ref={canvasRef} className="rm-static" width={W} height={H} aria-hidden="true" />;
}

/** The live sign on the visitor monitor. The number stays left of the cable. Administrators get a Choice on top. */
function Visitors() {
  const count = useVisitCount();
  const [tl, tr, br, bl] = CORNERS.visitors;
  // Lays a 1024 x 768 sheet, the size of the screen pictures, over the slanted glass.
  const slope = (a: Point, b: Point, c: Point, d: Point, axis: 0 | 1, size: number) => (b[axis] - a[axis] + d[axis] - c[axis]) / 2 / size;
  const [cx, cy] = centre(CORNERS.visitors);
  const matrix = [slope(tl, tr, bl, br, 0, 1024), slope(tl, tr, bl, br, 1, 1024), slope(tl, bl, tr, br, 0, 768), slope(tl, bl, tr, br, 1, 768), cx, cy];
  return (
    <svg className="rm-visitors" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={count === null ? "Visitor counter" : `Visitors: ${Number(count)}`}
      style={{ "--rm-glass": `url(${glass})` } as CSSProperties}>
      <g transform={`matrix(${matrix.join(" ")}) translate(-512 -384)`}>
        <text className="vs-title" x="60" y="132">YOU ARE</text>
        <text className="vs-title" x="60" y="238">VISITOR</text>
        <Rainbow x={48} y={290} width={928} />
        <g transform="translate(52 396) scale(.94)"><Odometer count={count} /></g>
        <PixelGlobe x={702} y={330} size={216} />
        <Marquee x={40} y={620} width={944} />
      </g>
    </svg>
  );
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function RoomMenu({ onEnter, onGone, onAccount, onHidden, onVideos, onModerate }: { onEnter: () => void; onGone: () => void; onAccount: () => void; onHidden: () => void; onVideos: () => void; onModerate: () => void }) {
  const admin = useAuth((state) => !!state.user?.isAdmin);
  const screens = admin ? [...SCREENS, MODERATION] : SCREENS;
  const roomRef = useRef<HTMLElement>(null);
  const soundRef = useRef<PcSound | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const [phase, setPhase] = useState<"room" | "zoom" | "fade" | "crawl">("room");
  const [zoom, setZoom] = useState<CSSProperties>();
  const [machine, setMachine] = useState<ScreenId | null>(null);
  const [booting, setBooting] = useState(false);

  useEffect(() => { void useAuth.getState().refresh(); }, []);
  useEffect(() => () => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    soundRef.current?.stop(0.3); // does nothing if the fans are already winding down
  }, []);
  const later = (run: () => void, ms: number) => { timers.current.push(window.setTimeout(run, ms)); };

  // Browsers can bring this page back exactly as it was left when someone
  // presses Back from another page; start again instead of showing a dead screen.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBooting(false);
      setMachine(null);
      setZoom(undefined);
      setPhase("room");
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  // On tall screens the room is wider than the window: start in the middle, swipe to look around.
  useLayoutEffect(() => {
    const middle = () => { const room = roomRef.current; if (room) room.scrollLeft = (room.scrollWidth - room.clientWidth) / 2; };
    middle();
    window.addEventListener("resize", middle);
    return () => window.removeEventListener("resize", middle);
  }, []);

  /** Moves part of the picture to the middle of the window, grown to `cover` times the window. */
  const zoomInto = (target: Element, cover: number) => {
    const box = target.getBoundingClientRect();
    const stage = stageRef.current!.getBoundingClientRect();
    const scale = Math.max(window.innerWidth / box.width, window.innerHeight / box.height) * cover;
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    setZoom({
      transformOrigin: `${cx - stage.left}px ${cy - stage.top}px`,
      transform: `translate(${window.innerWidth / 2 - cx}px, ${window.innerHeight / 2 - cy}px) scale(${scale})`,
    });
  };

  // This monitor is dead, so there is nothing to boot: climb through the hole.
  const crawl = () => {
    const hole = roomRef.current?.querySelector(".rm-hole");
    if (phase !== "room" || !hole || !stageRef.current) return;
    const quick = reducedMotion();
    if (!quick) zoomInto(hole, 0.4);
    setPhase("crawl");
    later(onHidden, quick ? 0 : 1250);
  };

  const powerOn = (id: ScreenId) => {
    const glassPath = roomRef.current?.querySelector(`.rm-choice-${id} .rm-tube`);
    if (phase !== "room" || !glassPath || !stageRef.current) return;
    soundRef.current = startPc();
    setMachine(id);
    const quick = reducedMotion();
    if (!quick) {
      // Move the monitor's screen to the middle and grow it past the viewport edges.
      zoomInto(glassPath, 1.12);
    }
    setPhase("zoom");
    later(() => setBooting(true), quick ? 0 : 950);
  };

  const booted = () => {
    if (machine === "desktop") {
      soundRef.current?.stop(2.5);
      onEnter();
      setPhase("fade");
      later(() => {
        onGone();
        // Still here only if the visitor already pressed Back: start fresh.
        setBooting(false);
        setMachine(null);
        setZoom(undefined);
        setPhase("room");
      }, 450);
      return;
    }
    if (machine === "amber") {
      soundRef.current?.stop(1.2);
      onAccount();
      return;
    }
    if (machine === "visitors") {
      soundRef.current?.stop(1.2);
      onModerate();
      return;
    }
    if (machine === "green") {
      // A separate app: the start-up screen stays up until it has loaded.
      soundRef.current?.stop(0.4);
      later(() => window.location.assign(SOCIAL_URL), 420);
      return;
    }
    soundRef.current?.stop(1.2);
    onVideos();
  };

  return (
    <main ref={roomRef} className={`rm-room rm-${phase}`}>
      <h1 className="sr-only">MaxNet: choose a glowing screen</h1>
      <div ref={stageRef} className="rm-stage" style={zoom}>
        <img className="rm-photo" src={photo} alt="" draggable={false} />
        <Static />
        <div className="rm-fog" aria-hidden="true" style={{ "--rm-depth": `url(${depth})`, "--rm-mist": `url(${mist})` } as CSSProperties}>
          <div className="rm-haze" />
          <div className="rm-far"><i /></div>
          <div className="rm-near"><i /></div>
        </div>
        <Visitors />
        <div className="rm-dark" aria-hidden="true" style={{ "--rm-glass": `url(${glass})` } as CSSProperties} />
        <svg className="rm-scene" viewBox={`0 0 ${W} ${H}`}>
          <defs>
            {screens.map(({ id, color }) => (
              <radialGradient key={id} id={`rm-glow-${id}`}>
                <stop offset="0" stopColor={color} stopOpacity=".42" /><stop offset=".5" stopColor={color} stopOpacity=".14" /><stop offset="1" stopColor={color} stopOpacity="0" />
              </radialGradient>
            ))}
          </defs>
          {screens.map(({ id, label, color }) => (
            <Choice key={id} id={id} label={label} color={id === "desktop" ? "#fff" : color} onChoose={() => powerOn(id)} />
          ))}
          <circle className="rm-hole" cx={HOLE.x} cy={HOLE.y} r={HOLE.r} role="button" tabIndex={0} aria-label="Smashed monitor: something is behind it"
            onClick={crawl} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); crawl(); } }} />
        </svg>
      </div>
      <div className="rm-vignette" />
      <div className="rm-dust" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} />)}</div>
      {booting && <RoomBios start={[...SCREENS, MODERATION].find((screen) => screen.id === machine)!.start} sound={soundRef.current} onDone={booted} />}
    </main>
  );
}
