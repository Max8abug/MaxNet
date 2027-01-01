import { useEffect, useRef, useState } from "react";
import { Download, Eraser, Trash2, Undo2 } from "lucide-react";
import type { Ink, Piece, Whiteboard as Game } from "@/lib/use-activity";
import { cn } from "@/lib/utils";
import type { Act } from "./parts";

const WIDE = 1600, HIGH = 1000, PAPER = "#ffffff";
const COLORS = ["#111111", "#e03131", "#f08c00", "#ffd43b", "#2f9e44", "#1c7ed6", "#7048e8", "#f06595", "#8d5524", "#868e96"], SIZES = [6, 14, 32, 70];

function put(canvas: HTMLCanvasElement, { color, size, points }: Pick<Piece, "color" | "size" | "points">) {
  const pen = canvas.getContext("2d")!;
  pen.strokeStyle = pen.fillStyle = color; pen.lineWidth = size; pen.lineCap = pen.lineJoin = "round";
  pen.beginPath();
  if (points.length === 2) { pen.arc(points[0], points[1], size / 2, 0, 7); pen.fill(); return; }
  pen.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) pen.lineTo(points[i], points[i + 1]);
  pen.stroke();
}

/** A board that several people draw on at the same time. */
export function Board({ board, act, mayDraw, children }: { board: Ink; act: Act; mayDraw: boolean; children?: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<{ page: number; pieces: Piece[] }>({ page: -1, pieces: [] });
  const [color, setColor] = useState(COLORS[0]), [size, setSize] = useState(SIZES[1]), [erasing, setErasing] = useState(false);
  const pen = useRef<{ line: string; pointer: number; waiting: number[]; last: number[] } | null>(null);
  const line = useRef<Promise<unknown>>(Promise.resolve()), lines = useRef(0);

  useEffect(() => {
    const before = shown.current, all = board.pieces, paper = canvas.current!;
    // Only what is new, unless something was taken away.
    const goesOn = before.page === board.page && all.length >= before.pieces.length && before.pieces.at(-1) === all[before.pieces.length - 1] && before.pieces[0] === all[0];
    if (!goesOn) { const ink = paper.getContext("2d")!; ink.fillStyle = PAPER; ink.fillRect(0, 0, WIDE, HIGH); }
    for (const piece of goesOn ? all.slice(before.pieces.length) : all) put(paper, piece);
    shown.current = { page: board.page, pieces: all };
  }, [board]);

  const drawn = { color: erasing ? PAPER : color, size: erasing ? size * 2 : size };
  const look = useRef(drawn); if (!pen.current) look.current = drawn;
  const flush = () => {
    const now = pen.current;
    if (!now?.waiting.length) return;
    const points = [...now.last, ...now.waiting], name = now.line;
    now.last = points.slice(-2); now.waiting = [];
    line.current = line.current.then(() => act({ do: "draw", line: name, ...look.current, points })); // one after the other, so a line stays in order
  };
  useEffect(() => { const timer = setInterval(flush, 90); return () => clearInterval(timer); });
  const at = (event: { clientX: number; clientY: number }) => { const box = canvas.current!.getBoundingClientRect(); return [Math.round((event.clientX - box.left) / box.width * WIDE), Math.round((event.clientY - box.top) / box.height * HIGH)]; };
  const end = (event: React.PointerEvent) => { if (pen.current?.pointer !== event.pointerId) return; flush(); pen.current = null; };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {children}
      <div className="grid min-h-0 flex-1 place-items-center [container-type:size]">
        <canvas ref={canvas} width={WIDE} height={HIGH} className={cn("touch-none border-2 border-foreground bg-white", mayDraw && "cursor-crosshair")} style={{ width: "min(100cqw, 160cqh)", aspectRatio: "8 / 5" }} data-testid="canvas-board"
          onPointerDown={(event) => {
            if (!mayDraw || pen.current || event.button) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            const point = at(event);
            pen.current = { line: `${Date.now().toString(36)}-${++lines.current}`, pointer: event.pointerId, waiting: point, last: [] };
            put(canvas.current!, { ...look.current, points: point });
          }}
          onPointerMove={(event) => {
            const now = pen.current;
            if (now?.pointer !== event.pointerId) return;
            for (const one of event.nativeEvent.getCoalescedEvents?.().length ? event.nativeEvent.getCoalescedEvents() : [event.nativeEvent]) {
              const point = at(one), from = now.waiting.length ? now.waiting.slice(-2) : now.last;
              if (from[0] === point[0] && from[1] === point[1]) continue;
              put(canvas.current!, { ...look.current, points: [...from, ...point] });
              now.waiting.push(...point);
            }
          }}
          onPointerUp={end} onPointerCancel={end} />
      </div>
      {mayDraw && (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1.5" role="toolbar" aria-label="Drawing tools">
          <div className="flex flex-wrap justify-center gap-1">{COLORS.map((one) => <button key={one} type="button" aria-label={"Color " + one} aria-pressed={color === one && !erasing} onClick={() => { setColor(one); setErasing(false); }} className={cn("h-7 w-7 border-2 lg:h-8 lg:w-8", color === one && !erasing ? "border-foreground outline outline-2 outline-foreground" : "border-foreground/40")} style={{ background: one }} />)}</div>
          <div className="flex gap-1">{SIZES.map((one, i) => <button key={one} type="button" aria-label={"Pen " + (i + 1) + " of " + SIZES.length} aria-pressed={size === one} onClick={() => setSize(one)} className={cn("grid h-9 w-9 place-items-center border-2", size === one ? "border-foreground bg-accent" : "border-foreground/35")}><i className="rounded-full bg-foreground" style={{ width: 4 + i * 6, height: 4 + i * 6 }} /></button>)}</div>
          <div className="flex gap-1">
            <Tool label="Eraser" on={erasing} onClick={() => setErasing(!erasing)}><Eraser className="h-4 w-4" /></Tool>
            <Tool label="Undo" onClick={() => void line.current.then(() => act({ do: "undo" }))}><Undo2 className="h-4 w-4" /></Tool>
            <Tool label="Clear the board" onClick={() => void line.current.then(() => act({ do: "wipe" }))}><Trash2 className="h-4 w-4" /></Tool>
            <Tool label="Save as a picture" onClick={() => { const link = document.createElement("a"); link.href = canvas.current!.toDataURL("image/png"); link.download = "maxnet-board.png"; link.click(); }}><Download className="h-4 w-4" /></Tool>
          </div>
        </div>
      )}
    </div>
  );
}
function Tool({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={on} onClick={onClick} className={cn("grid h-9 w-9 place-items-center border-2", on ? "border-foreground bg-accent" : "border-foreground/35 hover:border-foreground")}>{children}</button>;
}

export function Whiteboard({ game, act }: { game: Game; act: Act }) { return <Board board={game.board} act={act} mayDraw />; }
