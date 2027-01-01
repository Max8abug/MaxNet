import { isKlipyGifUrl } from "../../lib/chat-attachments";
import { line, no, shuffled, type Activity, type Now } from "./engine";
import { GIF_PROMPTS, GIF_PROMPTS_WITH_NAMES } from "./gif-prompts";

interface Gif { url: string; preview: string; title: string }
interface State {
  phase: "find" | "vote" | "result" | "over"; round: number; prompt: string; until: number;
  scores: Record<string, number>; found: Map<string, Gif>; order: string[]; votes: Map<string, string>; skips: Set<string>; ready: Set<string>;
}
export const ROUNDS = 6;
const FIND = 75_000, VOTE = 40_000, RESULT = 14_000;

function begin(state: State, now: Now) {
  Object.assign(state, { phase: "find", round: state.round + 1, until: now.time + FIND, prompt: line(now, "gif", GIF_PROMPTS, GIF_PROMPTS_WITH_NAMES), found: new Map(), order: [], votes: new Map(), skips: new Set(), ready: new Set() });
}
/** With only two, a vote for the other would decide nothing. */
const ownAllowed = (state: State, now: Now) => Math.max(now.people.length, state.order.length) <= 2;
const votesFor = (state: State, name: string) => [...state.votes].filter(([, chosen]) => chosen === name).map(([voter]) => voter);
function result(state: State, now: Now) {
  const alone = state.order.length === 1;
  for (const name of state.order) state.scores[name] = (state.scores[name] ?? 0) + (alone ? 1 : votesFor(state, name).length);
  state.phase = "result"; state.until = now.time + RESULT; state.ready.clear();
}

export const gifs: Activity<State> = {
  least: 2,
  start(now) { const state = { round: 0, scores: {} } as State; begin(state, now); return state; },
  act(state, who, move, now) {
    if (move.do === "find" && state.phase === "find") {
      const url = isKlipyGifUrl(move.url), preview = isKlipyGifUrl(move.preview) ?? url;
      if (!url || !preview) return no("Choose a GIF from the search.");
      state.found.set(who, { url, preview, title: String(move.title ?? "GIF").slice(0, 200) });
    } else if (move.do === "skip" && state.phase === "find") {
      state.skips.add(who);
      if (state.skips.size * 2 > now.people.length) { state.round--; begin(state, now); }
    } else if (move.do === "vote" && state.phase === "vote") {
      const name = state.order[Number(move.which)];
      if (!name) return no("That GIF isn't there.");
      if (name === who && !ownAllowed(state, now)) return no("That one is yours. Vote for another.");
      state.votes.set(who, name);
    } else if (move.do === "next" && state.phase === "result") state.ready.add(who);
    else if (move.do === "again" && state.phase === "over") { state.round = 0; state.scores = {}; begin(state, now); }
    else no("Too late for that. The game has moved on.", 409);
  },
  tick(state, now) {
    const late = now.time >= state.until, all = (set: { has(name: string): boolean }) => now.people.length > 0 && now.people.every((name) => set.has(name));
    if (state.phase === "find" && (late || all(state.found))) {
      if (!state.found.size) { if (state.round >= ROUNDS) state.phase = "over"; else begin(state, now); return true; }
      state.order = shuffled([...state.found.keys()]);
      if (state.order.length === 1) result(state, now);
      else { state.phase = "vote"; state.until = now.time + VOTE; }
      return true;
    }
    // Whoever can only vote for their own needn't be waited for.
    if (state.phase === "vote" && (late || now.people.every((name) => state.votes.has(name) || (!ownAllowed(state, now) && state.order.every((one) => one === name))))) { result(state, now); return true; }
    if (state.phase === "result" && (late || all(state.ready))) { if (state.round >= ROUNDS) state.phase = "over"; else begin(state, now); return true; }
    return false;
  },
  view: (state, who, now) => ({
    phase: state.phase, round: state.round, rounds: ROUNDS, prompt: state.prompt, left: state.until - now.time,
    scores: now.people.concat(Object.keys(state.scores).filter((name) => !now.people.includes(name))).map((name) => ({ name, score: state.scores[name] ?? 0,
      done: state.phase === "find" ? state.found.has(name) : state.phase === "vote" ? state.votes.has(name) : state.ready.has(name) })),
    mine: state.found.get(who) ?? null, skipped: state.skips.has(who), skips: state.skips.size,
    gifs: state.phase === "vote" || state.phase === "result" ? state.order.map((name) => ({ ...state.found.get(name)!, own: name === who,
      ...(state.phase === "result" ? { by: name, votes: votesFor(state, name) } : {}) })) : [],
    chosen: state.votes.has(who) ? state.order.indexOf(state.votes.get(who)!) : null, ownAllowed: ownAllowed(state, now),
  }),
};
