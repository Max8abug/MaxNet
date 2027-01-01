import { useEffect, useState } from "react";
import { Check, Crown } from "lucide-react";
import type { Move, Score } from "@/lib/use-activity";
import { cn } from "@/lib/utils";

export type Act = (move: Move) => Promise<boolean>;
export const big = "sticker sticker-hover flex min-h-11 items-center justify-center gap-2 bg-primary px-5 font-bold text-primary-foreground disabled:opacity-50";
export const small = "flex min-h-10 items-center justify-center gap-1.5 border-2 border-foreground/50 px-3 text-sm font-bold hover:border-foreground disabled:opacity-40";

/** Seconds left, and a bar that runs out. */
export function Left({ until, whole }: { until: number; whole: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(timer); }, []);
  const left = Math.max(0, until - Date.now()), seconds = Math.ceil(left / 1000);
  return (
    <div className="flex items-center gap-2" role="timer" aria-label={seconds + " seconds left"}>
      <div className="h-2 flex-1 border border-foreground/50"><div className={cn("h-full transition-[width] duration-300 ease-linear", seconds <= 10 ? "bg-destructive" : "bg-primary")} style={{ width: Math.min(100, left / whole * 100) + "%" }} /></div>
      <span className={cn("w-8 text-right font-mono text-sm font-bold tabular-nums", seconds <= 10 && "text-destructive")}>{seconds}</span>
    </div>
  );
}

export function Scores({ scores, mark, markLabel }: { scores: Score[]; mark?: string; markLabel?: string }) {
  return (
    <ul className="scroll-none flex shrink-0 gap-1.5 overflow-x-auto" data-testid="list-scores">
      {[...scores].sort((a, b) => b.score - a.score).map((one) => (
        <li key={one.name} className={cn("flex h-8 shrink-0 items-center gap-1.5 border px-2 text-xs", one.name === mark ? "border-foreground bg-accent text-accent-foreground" : "border-foreground/35")}>
          <b className="max-w-28 truncate">{one.name}</b><span className="font-mono">{one.score}</span>
          {one.name === mark && <span className="text-[10px]">{markLabel}</span>}
          {one.done && <Check className="h-3.5 w-3.5 text-[#00a33c]" aria-label="done" />}
        </li>
      ))}
    </ul>
  );
}

/** The end of a game, with everybody in order. */
export function Podium({ scores, act }: { scores: Score[]; act: Act }) {
  const order = [...scores].sort((a, b) => b.score - a.score), best = order[0]?.score ?? 0, winners = order.filter((one) => one.score === best && best > 0);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 overflow-y-auto p-4 text-center" data-testid="podium">
      <Crown className="h-12 w-12 text-[#d9a400]" />
      <h3 className="font-display text-2xl font-extrabold">{winners.length === 0 ? "Nobody scored!" : winners.map((one) => one.name).join(" and ") + (winners.length > 1 ? " win!" : " wins!")}</h3>
      <ol className="w-full max-w-xs space-y-1">
        {order.map((one) => <li key={one.name} className={cn("flex items-center gap-3 border-2 px-3 py-1.5", winners.includes(one) ? "border-foreground font-bold" : "border-foreground/30")}><span className="font-mono text-muted-foreground">{order.findIndex((other) => other.score === one.score) + 1}</span><span className="min-w-0 flex-1 truncate text-left">{one.name}</span><span className="font-mono">{one.score}</span></li>)}
      </ol>
      <button type="button" className={big} onClick={() => void act({ do: "again" })} data-testid="button-again">Play again</button>
    </div>
  );
}
