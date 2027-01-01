import { useEffect, useState } from "react";
import type { Eights as Game } from "@/lib/use-activity";
import { cn } from "@/lib/utils";
import { big, Left, small, type Act } from "./parts";

const SIGNS: Record<string, string> = { S: "♠", H: "♥", D: "♦", C: "♣" }, NAMES: Record<string, string> = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" };
const ORDER = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const red = (suit: string) => suit === "H" || suit === "D";
const nameOf = (card: string) => card.slice(0, -1) + " of " + NAMES[card.slice(-1)];

function Face({ card, large }: { card: string; large?: boolean }) {
  const suit = card.slice(-1);
  return (
    <span className={cn("relative flex flex-col items-center justify-center border-2 border-black bg-white font-sans font-bold leading-none", red(suit) ? "text-[#c81e1e]" : "text-black", large ? "h-28 w-20 text-3xl min-[900px]:[@media(min-height:960px)]:h-44 min-[900px]:[@media(min-height:960px)]:w-[7.5rem] min-[900px]:[@media(min-height:960px)]:text-5xl" : "h-[5.5rem] w-[3.9rem] text-2xl")}>
      <span>{card.slice(0, -1)}</span><span className="mt-1" style={{ fontFamily: "serif" }}>{SIGNS[suit]}{"\uFE0E"}</span>
    </span>
  );
}

/** Crazy Eights: match the suit or the number. An eight goes on anything and names the next suit. */
export function Eights({ game, act, me }: { game: Game; act: Act; me: string }) {
  const [eight, setEight] = useState<string | null>(null);
  useEffect(() => setEight(null), [game.turn, game.phase]);
  const mine = game.turn === me, hand = [...(game.hand ?? [])].sort((a, b) => "SHCD".indexOf(a.slice(-1)) - "SHCD".indexOf(b.slice(-1)) || ORDER.indexOf(a.slice(0, -1)) - ORDER.indexOf(b.slice(0, -1)));
  return (
    <div className="scroll-thin flex h-full min-h-0 flex-col gap-2 overflow-y-auto">
      <ul className="scroll-none flex shrink-0 gap-1.5 overflow-x-auto" data-testid="list-players">
        {game.players.map((one) => (
          <li key={one.name} className={cn("flex h-10 shrink-0 items-center gap-2 border-2 px-2.5 text-xs", one.name === game.turn ? "border-foreground bg-accent text-accent-foreground" : "border-foreground/35")} aria-current={one.name === game.turn || undefined}>
            <b className="max-w-28 truncate">{one.name}</b><span className="whitespace-nowrap font-mono">{one.cards} 🂠</span>{one.wins > 0 && <span className="whitespace-nowrap font-mono text-[#b98900]">{one.wins}★</span>}
          </li>
        ))}
      </ul>
      {game.phase === "play" && <Left until={game.until} whole={45_000} />}
      <p className="shrink-0 text-center text-sm font-bold" role="status" data-testid="text-eights-said">{game.said}{mine && <span className="text-primary"> Your turn!</span>}</p>
      <div className="flex min-h-[8.5rem] flex-1 items-center justify-center gap-5">
        <button type="button" disabled={!mine || game.drawn >= game.draws} onClick={() => void act({ do: "draw" })} className="flex h-28 w-20 min-[900px]:[@media(min-height:960px)]:h-44 min-[900px]:[@media(min-height:960px)]:w-[7.5rem] flex-col items-center justify-center gap-1 border-2 border-foreground text-sm font-bold text-white enabled:hover:outline enabled:hover:outline-4 enabled:hover:outline-primary disabled:opacity-60" style={{ background: "repeating-linear-gradient(45deg,#14326b 0 8px,#1d4491 8px 16px)" }} data-testid="button-draw"><span>Draw</span><span className="font-mono text-xs font-normal">{game.deck} left</span></button>
        <div className="relative" data-testid="card-top" data-card={game.top}><Face card={game.top} large />
          {game.suit !== game.top.slice(-1) && <span className={cn("absolute -right-4 -top-4 grid h-12 w-12 place-items-center border-2 border-black bg-white text-3xl", red(game.suit) ? "text-[#c81e1e]" : "text-black")} style={{ fontFamily: "serif" }} title={"Now " + NAMES[game.suit]} data-testid="text-suit">{SIGNS[game.suit]}{"\uFE0E"}</span>}
        </div>
      </div>
      {game.phase === "over" ? (
        <div className="flex shrink-0 flex-col items-center gap-2 pb-2">
          <button type="button" onClick={() => void act({ do: "again" })} className={big} data-testid="button-again">Deal again</button>
        </div>
      ) : eight ? (
        <div className="shrink-0 border-2 border-foreground p-3 text-center" role="group" aria-label="Choose a suit">
          <p className="mb-2 text-sm font-bold">Which suit should the next one play?</p>
          <div className="flex justify-center gap-2">{["S", "H", "D", "C"].map((suit) => <button key={suit} type="button" aria-label={NAMES[suit]} onClick={() => void act({ do: "play", card: eight, suit })} className={cn("h-14 w-14 border-2 border-black bg-white text-4xl hover:outline hover:outline-4 hover:outline-primary", red(suit) ? "text-[#c81e1e]" : "text-black")} style={{ fontFamily: "serif" }} data-testid={"button-suit-" + suit}>{SIGNS[suit]}{"\uFE0E"}</button>)}<button type="button" onClick={() => setEight(null)} className={small}>Back</button></div>
        </div>
      ) : mine && game.drawn >= game.draws && <button type="button" onClick={() => void act({ do: "pass" })} className={cn(small, "mx-auto shrink-0")} data-testid="button-pass">Pass</button>}
      {game.hand ? (
        <div className="scroll-thin flex max-h-[45%] shrink-0 flex-wrap content-start justify-center gap-1.5 overflow-y-auto p-1.5" data-testid="list-hand">
          {hand.map((card, i) => {
            const may = mine && game.playable.includes(card);
            return <button key={card + i} type="button" disabled={!may} aria-label={nameOf(card)} onClick={() => card.slice(0, -1) === "8" ? setEight(card) : void act({ do: "play", card })} className={cn("transition-transform", may ? "outline outline-[3px] outline-[#3ddc5f] hover:-translate-y-1" : mine && "opacity-45")} data-testid={"card-" + card}><Face card={card} /></button>;
          })}
        </div>
      ) : <p className="shrink-0 p-3 text-center text-sm text-muted-foreground">You're in from the next game on.</p>}
    </div>
  );
}
