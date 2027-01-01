import { useState } from "react";
import { Check, Loader2, Search, SkipForward } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useGifSearch } from "@/lib/gif-search";
import type { Gifs as Game } from "@/lib/use-activity";
import { cn } from "@/lib/utils";
import { big, Left, Podium, Scores, small, type Act } from "./parts";

/** A prompt, and everybody looks for the GIF that fits it best. */
export function Gifs({ game, act, me }: { game: Game; act: Act; me: string }) {
  if (game.phase === "over") return <Podium scores={game.scores} act={act} />;
  const most = Math.max(0, ...game.gifs.map((one) => one.votes?.length ?? 0));
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <Scores scores={game.scores} />
      <div className="shrink-0 border-2 border-foreground bg-card px-3 py-2.5 text-center lg:py-4">
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Round {game.round} of {game.rounds} · {game.phase === "find" ? "find a GIF for" : game.phase === "vote" ? "vote for the best" : "the winner for"}</p>
        <h3 className="mt-1 text-balance font-display text-lg font-extrabold leading-snug lg:text-2xl" data-testid="text-gif-prompt">{game.prompt}</h3>
      </div>
      <Left until={game.until} whole={game.phase === "find" ? 75_000 : game.phase === "vote" ? 40_000 : 14_000} />
      {game.phase === "find" ? <Find key={game.round + game.prompt} game={game} act={act} /> : (
        <>
          <div className={cn("grid min-h-0 flex-1 auto-rows-max content-start gap-2 overflow-y-auto", game.gifs.length > 1 && "grid-cols-2", game.gifs.length > 4 && "lg:grid-cols-3")} data-testid="list-gifs">
            {game.gifs.map((one, i) => {
              const voting = game.phase === "vote", won = !voting && most > 0 && one.votes?.length === most;
              return (
                <button key={one.url + i} type="button" disabled={!voting || (one.own && !game.ownAllowed)} aria-pressed={game.chosen === i} onClick={() => void act({ do: "vote", which: i })}
                  className={cn("relative flex flex-col border-4 bg-black text-left", voting ? game.chosen === i ? "border-primary" : "border-foreground/30 enabled:hover:border-foreground" : won ? "border-[#d9a400]" : "border-foreground/30")} data-testid={"button-vote-" + i}>
                  <img src={one.url} alt={one.title} className="h-36 w-full object-contain lg:h-52" />
                  {voting ? one.own && <span className="absolute left-1 top-1 bg-black/75 px-1.5 text-xs font-bold text-white">yours</span>
                    : <span className="flex flex-wrap items-center gap-x-2 bg-background px-2 py-1 text-xs"><b>{one.by}</b><span className="ml-auto font-mono">{one.votes!.length === 1 ? "1 vote" : one.votes!.length + " votes"}</span>{one.votes!.length > 0 && <span className="w-full truncate text-muted-foreground">from {one.votes!.join(", ")}</span>}</span>}
                  {game.chosen === i && <Check className="absolute right-1 top-1 h-6 w-6 bg-primary p-0.5 text-primary-foreground" aria-label="your vote" />}
                </button>
              );
            })}
          </div>
          {game.phase === "result" && <button type="button" disabled={game.scores.find((one) => one.name === me)?.done} onClick={() => void act({ do: "next" })} className={cn(big, "shrink-0")} data-testid="button-next">{game.round === game.rounds ? "See who won" : "Next round"}</button>}
        </>
      )}
    </div>
  );
}

function Find({ game, act }: { game: Game; act: Act }) {
  const [words, setWords] = useState("");
  const { results, loading, error, ready, checking } = useGifSearch(true, words);
  return (
    <>
      <div className="flex shrink-0 gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
          <Input value={words} onChange={(event) => setWords(event.target.value)} placeholder="Search KLIPY" aria-label="Search KLIPY" className="h-11 border-2 border-foreground bg-background pl-9 text-base" data-testid="input-gif-game" />
        </div>
        <button type="button" disabled={game.skipped} onClick={() => void act({ do: "skip" })} title="Ask for another prompt. It changes when most of you want it to." className={small} data-testid="button-skip"><SkipForward className="h-4 w-4" />Skip{game.skips > 0 && ` (${game.skips})`}</button>
      </div>
      {game.mine && <div className="flex shrink-0 items-center gap-3 border-2 border-primary p-1.5 text-sm" data-testid="text-gif-picked"><img src={game.mine.preview} alt={game.mine.title} className="h-14 w-20 bg-black object-contain" /><span><b>This one's in.</b> You can still change it until everybody is ready.</span></div>}
      <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-3 content-start gap-1.5 overflow-y-auto lg:grid-cols-4">
        {loading && !results.length ? <Loader2 className="col-span-full mx-auto mt-6 h-6 w-6 animate-spin" />
          : error || (!checking && !ready) ? <p className="col-span-full p-4 text-center text-sm text-destructive">{error ?? "GIF search isn't set up on this site."}</p>
          : !results.length ? <p className="col-span-full p-4 text-center text-sm text-muted-foreground">{words.trim() ? "Nothing found. Try another word." : "Type something that fits the prompt. Nobody sees your GIF before the vote."}</p>
          : results.filter((one) => one.mediaUrl).map((one) => (
            <button key={one.id} type="button" onClick={() => void act({ do: "find", url: one.mediaUrl, preview: one.previewUrl, title: one.title })} className={cn("border-2 bg-black", game.mine?.url === one.mediaUrl ? "border-primary" : "border-foreground/25 hover:border-foreground")} data-testid="button-gif-result">
              <img src={one.previewUrl ?? one.mediaUrl!} alt={one.title} className="h-20 w-full object-cover lg:h-28" />
            </button>
          ))}
      </div>
    </>
  );
}
