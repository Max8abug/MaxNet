import { useState } from "react";
import { Brush, Club, Image, Layers, Pencil, X } from "lucide-react";
import type { Game } from "@/lib/use-activity";
import { Whiteboard } from "./board";
import { Cards } from "./cards";
import { Doodle } from "./doodle";
import { Eights } from "./eights";
import { Gifs } from "./gifs";
import { small, type Act } from "./parts";

const KINDS = [
  { kind: "gifs", name: "GIF It Up", icon: Image, least: 2, about: "Find the GIF that fits the prompt best, then vote." },
  { kind: "cards", name: "Cards Against MaxNet", icon: Layers, least: 2, about: "Fill the gap with your worst card. The judge picks the funniest." },
  { kind: "eights", name: "Crazy Eights", icon: Club, least: 2, about: "Match the suit or number. Eights are wild." },
  { kind: "doodle", name: "Doodle Dash", icon: Pencil, least: 2, about: "One draws, everybody else guesses." },
  { kind: "whiteboard", name: "Whiteboard", icon: Brush, least: 1, about: "Everybody draws on the same board." },
] as const;

export default function Activities({ game, people, me, start, stop, act, onClose }: { game: Game | null; people: number; me: string; start: (kind: string) => Promise<boolean>; stop: () => Promise<boolean>; act: Act; onClose: () => void }) {
  const [starting, setStarting] = useState(false), [ending, setEnding] = useState(false);
  if (!game) return (
    <div className="scroll-thin h-full overflow-y-auto p-1" data-testid="activity-picker">
      <div className="mb-3 flex items-center justify-between"><h3 className="font-display text-xl font-extrabold">What do you want to play?</h3><button type="button" onClick={onClose} aria-label="Close" className="grid h-11 w-11 place-items-center"><X className="h-5 w-5" /></button></div>
      <div className="grid gap-2.5 min-[520px]:grid-cols-2">
        {KINDS.map(({ kind, name, icon: Icon, least, about }) => (
          <button key={kind} type="button" disabled={starting || people < least} onClick={() => { setStarting(true); void start(kind).finally(() => setStarting(false)); }} className="sticker sticker-hover flex items-center gap-3 bg-card p-3 text-left disabled:opacity-55" data-testid={"button-start-" + kind}>
            <span className="grid h-12 w-12 shrink-0 place-items-center border-2 border-foreground bg-primary text-primary-foreground"><Icon className="h-6 w-6" /></span>
            <span className="min-w-0"><b className="block">{name}</b><span className="block text-xs text-muted-foreground">{people < least ? `Needs ${least} people in the call.` : about}</span></span>
          </button>
        ))}
      </div>
    </div>
  );
  const about = KINDS.find((one) => one.kind === game.kind);
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid={"activity-" + game.kind}>
      <div className="flex shrink-0 items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-bold">{about?.name}</h3>
        {ending ? <><span className="text-xs">End it for everybody?</span><button type="button" className={small + " !min-h-8 border-destructive text-destructive"} onClick={() => { setEnding(false); void stop(); }} data-testid="button-end-activity">End</button><button type="button" className={small + " !min-h-8"} onClick={() => setEnding(false)}>Keep playing</button></>
          : <button type="button" className={small + " !min-h-8"} onClick={() => setEnding(true)} data-testid="button-stop-activity"><X className="h-4 w-4" />End</button>}
      </div>
      <div className="min-h-0 flex-1" key={game.id}>
        {game.kind === "whiteboard" ? <Whiteboard game={game} act={act} /> : game.kind === "gifs" ? <Gifs game={game} act={act} me={me} /> : game.kind === "cards" ? <Cards game={game} act={act} me={me} /> : game.kind === "eights" ? <Eights game={game} act={act} me={me} /> : <Doodle game={game} act={act} me={me} />}
      </div>
    </div>
  );
}
