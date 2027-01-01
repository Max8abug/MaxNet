import { draw, emptyBoard, ink, wipe, type Board } from "./board";
import { no, shuffled, type Activity, type Now } from "./engine";
import { DOODLE_WORDS } from "./doodle-words";

interface State {
  phase: "choose" | "draw" | "shown" | "over"; board: Board; turns: string[]; turn: number; artist: string; choices: string[]; word: string; until: number; hints: number[];
  solved: Map<string, number>; said: { id: number; name: string; text: string; right?: boolean }[]; scores: Record<string, number>; count: number;
}
const CHOOSE = 15_000, DRAW = 80_000, SHOWN = 7_000;
const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
/** One letter wrong, missing or too many. */
export function close(a: string, b: string) {
  if (a === b || Math.abs(a.length - b.length) > 1 || b.length < 4) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const rest = (x: string, skip: number) => x.slice(i + skip);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1);
}
function say(state: State, name: string, text: string, right?: boolean) { state.said.push({ id: ++state.count, name, text, right }); if (state.said.length > 40) state.said.shift(); }
function begin(state: State, now: Now) {
  while (state.turn < state.turns.length && !now.people.includes(state.turns[state.turn])) state.turn++;
  if (state.turn >= state.turns.length) { state.phase = "over"; return; }
  wipe(state.board);
  Object.assign(state, { phase: "choose", artist: state.turns[state.turn], choices: [1, 2, 3].map(() => now.next("doodle", DOODLE_WORDS)), word: "", until: now.time + CHOOSE, hints: [], solved: new Map() });
}
function take(state: State, word: string, now: Now) { state.word = word; state.phase = "draw"; state.until = now.time + DRAW; }
function show(state: State, now: Now) {
  for (const [name, points] of state.solved) { state.scores[name] = (state.scores[name] ?? 0) + points; state.scores[state.artist] = (state.scores[state.artist] ?? 0) + 30; }
  state.phase = "shown"; state.until = now.time + SHOWN;
}
function order(now: Now) { const once = shuffled(now.people); return now.people.length > 4 ? once : [...once, ...once]; }

export const doodle: Activity<State> = {
  least: 2,
  start(now) { const state = { board: emptyBoard(), turns: order(now), turn: 0, said: [], scores: {}, count: 0 } as unknown as State; begin(state, now); return state; },
  act(state, who, move, now) {
    if (move.do === "again" && state.phase === "over") { Object.assign(state, { turns: order(now), turn: 0, scores: {}, said: [] }); begin(state, now); return; }
    if (move.do === "word" && state.phase === "choose") {
      if (who !== state.artist) return no("Somebody else is choosing.");
      const word = state.choices[Number(move.which)];
      if (!word) return no("That word isn't there.");
      take(state, word, now); return;
    }
    if (move.do === "guess") {
      const text = String(move.text ?? "").trim().slice(0, 80);
      if (!text || state.phase !== "draw") return;
      if (who === state.artist || state.solved.has(who)) return no("You already know the word.");
      if (plain(text) === plain(state.word)) { state.solved.set(who, 50 + Math.round(50 * Math.max(0, state.until - now.time) / DRAW)); say(state, who, "got it!", true); }
      else say(state, who, text);
      return;
    }
    if (["draw", "undo", "wipe"].includes(String(move.do))) {
      if (state.phase !== "draw") return; // the last bit of a line, just after the end
      if (who !== state.artist) return no("It isn't your turn to draw.");
      draw(state.board, who, move); return;
    }
    no("Unknown move.");
  },
  tick(state, now) {
    if (state.phase === "over") return false;
    const late = now.time >= state.until;
    for (const name of now.people) if (!state.turns.includes(name)) { state.turns.push(name); } // somebody new gets a turn at the end
    if (state.phase !== "shown" && !now.people.includes(state.artist)) { say(state, state.artist, "left"); state.turn++; begin(state, now); return true; }
    if (state.phase === "choose" && late) { take(state, state.choices[0], now); return true; }
    if (state.phase === "draw") {
      const guessers = now.people.filter((name) => name !== state.artist);
      if (late || (guessers.length > 0 && guessers.every((name) => state.solved.has(name)))) { show(state, now); return true; }
      const letters = [...state.word].flatMap((letter, i) => /[a-z0-9]/i.test(letter) ? [i] : []), part = 1 - (state.until - now.time) / DRAW;
      const wanted = part > 0.75 ? Math.ceil(letters.length * 0.4) : part > 0.45 ? Math.ceil(letters.length * 0.2) : 0;
      if (state.hints.length < wanted) { state.hints = [...state.hints, ...shuffled(letters.filter((i) => !state.hints.includes(i)))].slice(0, wanted); return true; }
    }
    if (state.phase === "shown" && late) { state.turn++; begin(state, now); return true; }
    return false;
  },
  view(state, who, now, seen) {
    const knows = who === state.artist || state.solved.has(who) || state.phase === "shown" || state.phase === "over";
    return {
      phase: state.phase, artist: state.artist, turn: state.turn + 1, turns: state.turns.length, left: state.until - now.time, ink: ink(state.board, seen), knows,
      choices: state.phase === "choose" && who === state.artist ? state.choices : [],
      word: !state.word ? "" : knows ? state.word : [...state.word].map((letter, i) => !/[a-z0-9]/i.test(letter) || state.hints.includes(i) ? letter : "_").join(""),
      // What others tried is only for those who can't get it from there.
      said: state.said.map((one) => ({ ...one, close: one.name === who && !one.right && state.phase === "draw" && close(plain(one.text), plain(state.word)) })),
      scores: now.people.concat(Object.keys(state.scores).filter((name) => !now.people.includes(name))).map((name) => ({ name, score: state.scores[name] ?? 0, done: state.solved.has(name) })),
    };
  },
};
