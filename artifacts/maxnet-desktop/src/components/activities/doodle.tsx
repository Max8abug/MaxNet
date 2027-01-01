import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { Doodle as Game } from "@/lib/use-activity";
import { cn } from "@/lib/utils";
import { Board } from "./board";
import { big, Left, Podium, Scores, type Act } from "./parts";

/** One draws, the others guess. */
export function Doodle({ game, act, me }: { game: Game; act: Act; me: string }) {
  const [guess, setGuess] = useState("");
  const log = useRef<HTMLDivElement>(null), last = game.said.at(-1)?.id;
  useEffect(() => { const place = log.current; if (place) place.scrollTop = place.scrollHeight; }, [last]);
  useEffect(() => setGuess(""), [game.turn]);
  if (game.phase === "over") return <Podium scores={game.scores} act={act} />;
  const drawing = game.artist === me;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <Scores scores={game.scores} mark={game.artist} markLabel="draws" />
      <Left until={game.until} whole={game.phase === "choose" ? 15_000 : game.phase === "draw" ? 80_000 : 7_000} />
      {game.phase === "choose" ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 text-center">
          <h3 className="font-display text-xl font-extrabold">{drawing ? "What do you want to draw?" : `${game.artist} is choosing what to draw…`}</h3>
          {drawing && <div className="flex flex-wrap justify-center gap-2">{game.choices.map((word, i) => <button key={word} type="button" onClick={() => void act({ do: "word", which: i })} className={big} data-testid={"button-word-" + i}>{word}</button>)}</div>}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 xl:flex-row">
          <div className="min-h-0 min-w-0 flex-1">
            <Board board={game.board} act={act} mayDraw={drawing && game.phase === "draw"}>
              <p className="shrink-0 text-center font-mono text-xl font-bold" data-testid="text-word">{game.phase === "shown" ? <>It was <b className="text-primary">{game.word}</b>!</> : drawing ? <>Draw: <b className="text-primary">{game.word}</b></> : game.knows ? <b className="text-primary">{game.word}</b> : <span aria-label={game.word.length + " letters"} className="whitespace-pre tracking-[0.35em]">{game.word}</span>}</p>
            </Board>
          </div>
          <div className="flex max-h-36 min-h-0 shrink-0 flex-col border-2 border-foreground/40 xl:max-h-none xl:w-52">
            <div ref={log} className="scroll-thin min-h-10 flex-1 overflow-y-auto px-2 py-1 text-sm" aria-live="polite" data-testid="list-guesses">
              {game.said.map((one) => <p key={one.id} className={cn("break-words", one.right && "font-bold text-[#00a33c]")}><b>{one.name}</b> {one.text}{one.close && <span className="text-xs text-primary"> (so close!)</span>}</p>)}
            </div>
            {!drawing && !game.knows && (
              <form className="flex border-t-2 border-foreground/40" onSubmit={(event) => { event.preventDefault(); if (!guess.trim()) return; void act({ do: "guess", text: guess }); setGuess(""); }}>
                <Input value={guess} onChange={(event) => setGuess(event.target.value)} placeholder="Your guess" aria-label="Your guess" maxLength={80} autoComplete="off" autoCapitalize="off" className="h-11 border-0 bg-background text-base" data-testid="input-guess" />
                <button type="submit" aria-label="Guess" className="grid h-11 w-11 shrink-0 place-items-center bg-primary text-primary-foreground"><Send className="h-4 w-4" /></button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
