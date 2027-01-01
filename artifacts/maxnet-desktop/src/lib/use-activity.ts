import { useCallback, useEffect, useRef, useState } from "react";
import { errMsg } from "@/lib/maxnet";
import { useToast } from "@/hooks/use-toast";

export interface Score { name: string; score: number; done: boolean }
export interface Piece { line: string; color: string; size: number; points: number[] }
export interface Ink { page: number; pieces: Piece[] }
export interface Gif { url: string; preview: string; title: string }
interface Base { id: string; by: string; version: number; people: string[]; /** When this phase ends, by this computer's clock. */ until: number }
export interface Whiteboard extends Base { kind: "whiteboard"; board: Ink }
export interface Gifs extends Base { kind: "gifs"; phase: "find" | "vote" | "result" | "over"; round: number; rounds: number; prompt: string; scores: Score[]; mine: Gif | null; skipped: boolean; skips: number; gifs: (Gif & { own: boolean; by?: string; votes?: string[] })[]; chosen: number | null; ownAllowed: boolean }
export interface Cards extends Base { kind: "cards"; phase: "answer" | "judge" | "result" | "over"; round: number; goal: number; question: string; judge: string; hand: string[]; mine: string | null; canRedeal: boolean; winner: string | null; scores: Score[]; cards: { text: string; own: boolean; by?: string }[] }
export interface Eights extends Base { kind: "eights"; phase: "play" | "over"; top: string; suit: string; turn: string | null; said: string; winner: string | null; deck: number; drawn: number; draws: number; hand: string[] | null; playable: string[]; players: { name: string; cards: number; wins: number }[]; waiting: string[]; hands?: Record<string, string[]> }
export interface Doodle extends Base { kind: "doodle"; phase: "choose" | "draw" | "shown" | "over"; artist: string; turn: number; turns: number; board: Ink; knows: boolean; choices: string[]; word: string; said: { id: number; name: string; text: string; right?: boolean; close: boolean }[]; scores: Score[] }
export type Game = Whiteboard | Gifs | Cards | Eights | Doodle;
export type Move = Record<string, unknown>;

const URL_ = `${import.meta.env.BASE_URL}api/desktop/activity`;
async function post(body: object) {
  const response = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "That didn't work. Try again.");
}

/** What the people in this call are playing. Changes arrive as they happen: each question waits at the site for news. */
export function useActivity(room: string, channel: string) {
  const [game, setGame] = useState<Game | null>(null);
  const { toast } = useToast();
  const now = useRef(game); now.current = game;
  const wake = useRef<() => void>(() => undefined);

  useEffect(() => {
    const control = new AbortController();
    let board: Ink | null = null, seen = "", id = "", version = 0;
    const rest = (ms: number) => new Promise<void>((done) => { const timer = setTimeout(done, ms); wake.current = () => { clearTimeout(timer); done(); }; });
    void (async () => {
      while (!control.signal.aborted) {
        try {
          const response = await fetch(`${URL_}?${new URLSearchParams({ room, channel, id, after: String(version), seen })}`, { signal: control.signal, cache: "no-store" });
          if (!response.ok) throw new Error(String(response.status));
          const { activity } = await response.json();
          if (!activity) { id = ""; version = 0; board = null; seen = ""; setGame(null); await rest(2000); continue; }
          if (activity.id !== id) { board = null; id = activity.id; }
          version = activity.version;
          const { ink, left, time: _time, ...others } = activity;
          if (ink) {
            const undone = new Set(ink.undone as string[]);
            board = { page: ink.page, pieces: ink.since && board ? [...(undone.size ? board.pieces.filter((one) => !undone.has(one.line)) : board.pieces), ...ink.pieces] : ink.pieces };
            seen = ink.seen;
          } else seen = "";
          setGame({ ...others, ...(board ? { board } : {}), until: Date.now() + (left ?? 0) });
        } catch { if (!control.signal.aborted) await rest(2500); }
      }
    })();
    return () => { control.abort(); setGame(null); };
  }, [room, channel]);

  const attempt = useCallback(async (body: object) => {
    try { await post({ room, channel, ...body }); wake.current(); return true; }
    catch (problem) { toast({ title: errMsg(problem), variant: "destructive" }); return false; }
  }, [room, channel, toast]);
  return {
    game,
    start: (kind: string) => attempt({ action: "start", kind }),
    stop: () => attempt({ action: "stop", id: now.current?.id }),
    act: useCallback((move: Move) => attempt({ action: "act", id: now.current?.id, move }), [attempt]),
  };
}
