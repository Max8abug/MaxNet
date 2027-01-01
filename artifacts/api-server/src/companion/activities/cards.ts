import { line, no, pick, shuffled, withNames, type Activity, type Now } from "./engine";
import { ANSWERS, ANSWERS_WITH_NAMES, QUESTIONS, QUESTIONS_WITH_NAMES } from "./card-texts";

interface State {
  phase: "answer" | "judge" | "result" | "over"; round: number; question: string; until: number; judge: string; turns: string[];
  hands: Map<string, string[]>; played: Map<string, string>; order: string[]; scores: Record<string, number>; winner: string | null; ready: Set<string>; redealt: Set<string>;
}
/** Plays a random card when there are only two people. Nobody can have this name on the site. */
export const HOUSE = "The House";
export const GOAL = 5;
const HAND = 7, ANSWER = 75_000, JUDGE = 75_000, RESULT = 12_000;

const deal = (now: Now) => Math.random() < 0.08 ? withNames(now.next("answers names", ANSWERS_WITH_NAMES), now.people) : now.next("answers", ANSWERS);
function fill(state: State, now: Now) {
  for (const name of now.people) {
    const hand = state.hands.get(name) ?? [];
    while (hand.length < HAND) { const card = deal(now); if (!hand.includes(card)) hand.push(card); }
    state.hands.set(name, hand);
  }
}
function begin(state: State, now: Now) {
  // Everybody judges in turn. Whoever came later waits for theirs.
  state.turns = [...state.turns.filter((name) => now.people.includes(name)), ...now.people.filter((name) => !state.turns.includes(name))];
  const judge = state.turns.shift()!;
  state.turns.push(judge);
  Object.assign(state, { phase: "answer", round: state.round + 1, judge, question: line(now, "questions", QUESTIONS, QUESTIONS_WITH_NAMES), until: now.time + ANSWER, played: new Map(), order: [], winner: null, ready: new Set() });
  fill(state, now);
}
function toJudge(state: State, now: Now) {
  if (now.people.length < 3) state.played.set(HOUSE, pick(ANSWERS.filter((card) => ![...state.played.values()].includes(card))));
  state.order = shuffled([...state.played.keys()]);
  state.phase = "judge"; state.until = now.time + JUDGE;
}

export const cards: Activity<State> = {
  least: 2,
  start(now) { const state = { round: 0, turns: shuffled(now.people), hands: new Map(), scores: {}, redealt: new Set() } as unknown as State; begin(state, now); return state; },
  act(state, who, move, now) {
    if (move.do === "play" && state.phase === "answer") {
      if (who === state.judge) return no("You are the judge this round.");
      fill(state, now); // also for somebody who just came in
      const hand = state.hands.get(who)!, card = String(move.card);
      if (!hand.includes(card)) return no("That card isn't in your hand.");
      const before = state.played.get(who);
      state.hands.set(who, [...hand.filter((one) => one !== card), ...(before ? [before] : [])]);
      state.played.set(who, card);
    } else if (move.do === "redeal" && state.phase === "answer") {
      if (state.redealt.has(who)) return no("You can only change your hand once a game.");
      if (state.played.has(who)) return no("You have already played a card.");
      state.redealt.add(who); state.hands.set(who, []); fill(state, now);
    } else if (move.do === "choose" && state.phase === "judge") {
      if (who !== state.judge) return no("Only the judge chooses.");
      const winner = state.order[Number(move.which)];
      if (!winner) return no("That card isn't there.");
      state.winner = winner; state.scores[winner] = (state.scores[winner] ?? 0) + 1;
      state.phase = "result"; state.until = now.time + RESULT;
    } else if (move.do === "next" && state.phase === "result") state.ready.add(who);
    else if (move.do === "again" && state.phase === "over") { state.round = 0; state.scores = {}; state.redealt.clear(); state.hands.clear(); begin(state, now); }
    else no("Too late for that. The game has moved on.", 409);
  },
  tick(state, now) {
    if (state.phase === "over" || now.people.length < 2) return false;
    const late = now.time >= state.until;
    if (state.phase === "result") {
      if (!late && !now.people.every((name) => state.ready.has(name))) return false;
      if (state.winner && state.scores[state.winner] >= GOAL) state.phase = "over"; else begin(state, now);
      return true;
    }
    if (!now.people.includes(state.judge)) { begin(state, now); return true; } // the judge left
    if (state.phase === "answer" && (late || now.people.every((name) => name === state.judge || state.played.has(name)))) {
      if (state.played.size) toJudge(state, now); else begin(state, now);
      return true;
    }
    if (state.phase === "judge" && late) { begin(state, now); return true; } // nobody waits for a judge who fell asleep
    return false;
  },
  view(state, who, now) {
    const names = now.people.concat(Object.keys(state.scores).filter((name) => !now.people.includes(name)));
    return {
      phase: state.phase, round: state.round, goal: GOAL, question: state.question, judge: state.judge, left: state.until - now.time,
      hand: state.hands.get(who) ?? [], mine: state.played.get(who) ?? null, canRedeal: !state.redealt.has(who), winner: state.winner,
      scores: names.map((name) => ({ name, score: state.scores[name] ?? 0, done: state.phase === "answer" ? state.played.has(name) : state.phase === "result" && state.ready.has(name) })),
      cards: state.phase === "answer" ? [] : state.order.map((name) => ({ text: state.played.get(name)!, own: name === who, ...(state.phase === "judge" ? {} : { by: name }) })),
    };
  },
};
