import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { Cards as Game } from "@/lib/use-activity";
import { cn } from "@/lib/utils";
import { big, Left, Podium, Scores, small, type Act } from "./parts";

const paper = "flex min-h-28 flex-col justify-between border-2 bg-white p-2.5 text-left text-[13px] font-bold leading-snug text-black lg:min-h-36 lg:p-3 lg:text-[15px]";

/** A question with a gap. Everybody plays the card that fills it best, and the judge picks the funniest. */
export function Cards({ game, act, me }: { game: Game; act: Act; me: string }) {
  const [chosen, setChosen] = useState<string | number | null>(null);
  useEffect(() => setChosen(null), [game.round, game.phase]);
  if (game.phase === "over") return <Podium scores={game.scores} act={act} />;
  const judging = game.judge === me, winner = game.cards.find((one) => one.by && one.by === game.winner);
  const [before, after] = game.question.split("____");
  const say = game.phase === "answer" ? judging ? "You are the judge. The others are choosing a card." : game.mine ? "Your card is in. You can still swap it while the others think." : "Which card fills the gap best?"
    : game.phase === "judge" ? judging ? "Pick the funniest one." : `${game.judge} is choosing the funniest.` : `${game.winner} takes the point!`;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <Scores scores={game.scores} mark={game.judge} markLabel="judge" />
      <div className="shrink-0 border-2 border-foreground bg-black px-4 py-4 text-white lg:py-6">
        <h3 className="mx-auto max-w-2xl text-balance text-center font-display text-lg font-extrabold leading-snug lg:text-2xl" data-testid="text-question">
          {before}<u className="underline-offset-4">{winner && game.phase === "result" ? winner.text.replace(/\.$/, "") : "\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0"}</u>{after}
        </h3>
      </div>
      <Left until={game.until} whole={game.phase === "result" ? 12_000 : 75_000} />
      <p className="shrink-0 text-center text-sm font-bold" role="status">{say} <span className="font-normal text-muted-foreground">First to {game.goal} wins.</span></p>
      <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-2 content-start gap-2 overflow-y-auto p-1 min-[520px]:grid-cols-3 xl:grid-cols-4" data-testid="list-cards">
        {game.phase === "answer" ? judging ? null : <>
          {game.mine && <div className={cn(paper, "border-primary outline outline-4 outline-primary")} data-testid="card-mine">{game.mine}<span className="text-[10px] uppercase tracking-wider">played</span></div>}
          {game.hand.map((card) => <button key={card} type="button" aria-pressed={chosen === card} onClick={() => setChosen(chosen === card ? null : card)} className={cn(paper, chosen === card ? "-translate-y-1 border-black outline outline-4 outline-[#d9a400]" : "border-foreground/40 hover:border-foreground")} data-testid="card-hand">{card}</button>)}
        </> : game.cards.map((card, i) => (
          <button key={i} type="button" disabled={game.phase !== "judge" || !judging} aria-pressed={chosen === i} onClick={() => setChosen(i)}
            className={cn(paper, card.by && card.by === game.winner ? "border-black outline outline-4 outline-[#d9a400]" : chosen === i ? "-translate-y-1 border-black outline outline-4 outline-[#d9a400]" : "border-foreground/40")} data-testid="card-played">
            {card.text}<span className="text-[11px] font-normal text-neutral-600">{card.by ?? (card.own ? "yours" : "")}</span>
          </button>
        ))}
      </div>
      <div className="flex shrink-0 gap-2 empty:hidden">
        {game.phase === "answer" && !judging && <>
          {game.canRedeal && !game.mine && <button type="button" onClick={() => void act({ do: "redeal" })} title="Once a game" className={small} data-testid="button-redeal"><RefreshCw className="h-4 w-4" />New hand</button>}
          <button type="button" disabled={chosen === null} onClick={() => void act({ do: "play", card: chosen }).then(() => setChosen(null))} className={cn(big, "flex-1")} data-testid="button-play-card">{game.mine ? "Play this one instead" : "Play this card"}</button>
        </>}
        {game.phase === "judge" && judging && <button type="button" disabled={chosen === null} onClick={() => void act({ do: "choose", which: chosen })} className={cn(big, "flex-1")} data-testid="button-choose-card">This one wins</button>}
        {game.phase === "result" && <button type="button" disabled={game.scores.find((one) => one.name === me)?.done} onClick={() => void act({ do: "next" })} className={cn(big, "flex-1")} data-testid="button-next">Next round</button>}
      </div>
    </div>
  );
}
