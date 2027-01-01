import { no, shuffled, type Activity, type Now } from "./engine";

/** Cards are written as rank and suit: "10H", "8S", "QD". */
interface State {
  phase: "play" | "over"; players: string[]; hands: Map<string, string[]>; deck: string[]; pile: string[]; suit: string; turn: number; drawn: number; passes: number;
  until: number; said: string; winner: string | null; wins: Record<string, number>;
}
const SUITS = ["S", "H", "D", "C"], RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"], TURN = 45_000, DRAWS = 3;
export const SUIT_NAMES: Record<string, string> = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" };
const suitOf = (card: string) => card.slice(-1), rankOf = (card: string) => card.slice(0, -1);
const top = (state: State) => state.pile[state.pile.length - 1];
const fits = (state: State, card: string) => rankOf(card) === "8" || suitOf(card) === state.suit || rankOf(card) === rankOf(top(state));

function deal(state: State, now: Now) {
  const one = SUITS.flatMap((suit) => RANKS.map((rank) => rank + suit));
  state.players = shuffled(now.people).slice(0, 8);
  const deck = shuffled(state.players.length > 4 ? [...one, ...one] : one);
  state.hands = new Map(state.players.map((name) => [name, deck.splice(0, state.players.length === 2 ? 7 : 5)]));
  const first = deck.findIndex((card) => rankOf(card) !== "8"); // the first card can't be wild
  state.pile = deck.splice(first, 1);
  Object.assign(state, { phase: "play", deck, suit: suitOf(state.pile[0]), turn: 0, drawn: 0, passes: 0, until: now.time + TURN, winner: null, said: `${state.players[0]} begins.` });
}
function win(state: State, name: string, said: string) { state.phase = "over"; state.winner = name; state.wins[name] = (state.wins[name] ?? 0) + 1; state.said = said; }
function onward(state: State, now: Now) { state.turn = (state.turn + 1) % state.players.length; state.drawn = 0; state.until = now.time + TURN; }
/** One card from the deck, which the played cards fill up again. */
function take(state: State, name: string) {
  if (!state.deck.length) state.deck = shuffled(state.pile.splice(0, state.pile.length - 1));
  const card = state.deck.pop();
  if (card) state.hands.get(name)!.push(card);
  return card;
}
function skip(state: State, now: Now, said: string) {
  state.said = said; state.passes++;
  if (state.passes >= state.players.length && !state.deck.length && state.pile.length < 2) { // nobody can do anything any more
    const least = [...state.hands].sort((a, b) => a[1].length - b[1].length)[0][0];
    win(state, least, `Nobody can play. ${least} has the fewest cards and wins!`);
  } else onward(state, now);
}

export const eights: Activity<State> = {
  least: 2,
  start(now) { const state = { wins: {} } as State; deal(state, now); return state; },
  act(state, who, move, now) {
    if (move.do === "again" && state.phase === "over") { if (now.people.length < 2) return no("This needs at least 2 people in the call.", 409); deal(state, now); return; }
    if (state.phase !== "play") return no("This game is over.", 409);
    if (!state.hands.has(who)) return no("You are in from the next game on.", 409);
    if (state.players[state.turn] !== who) return no("It isn't your turn.", 409);
    const hand = state.hands.get(who)!;
    if (move.do === "play") {
      const card = String(move.card), at = hand.indexOf(card), wild = rankOf(card) === "8";
      if (at < 0) return no("That card isn't in your hand.");
      if (!fits(state, card)) return no(`Play ${SUIT_NAMES[state.suit]}, another ${rankOf(top(state))}, or an 8.`);
      if (wild && !SUITS.includes(String(move.suit))) return no("Choose a suit for your 8.");
      hand.splice(at, 1); state.pile.push(card); state.suit = wild ? String(move.suit) : suitOf(card); state.passes = 0;
      if (!hand.length) { win(state, who, `${who} is out of cards and wins!`); return; }
      state.said = wild ? `${who} played an 8 and wants ${SUIT_NAMES[state.suit]}.` : hand.length === 1 ? `${who} has one card left!` : `${who} played.`;
      onward(state, now);
    } else if (move.do === "draw") {
      if (state.drawn >= DRAWS) return no("You have drawn enough. Play or pass.");
      const card = take(state, who);
      if (!card) { skip(state, now, `${who} passed. There are no cards left to draw.`); return; }
      state.drawn++; state.said = `${who} drew ${state.drawn === 1 ? "a card" : state.drawn + " cards"}.`;
      if (state.drawn === DRAWS && !hand.some((one) => fits(state, one))) skip(state, now, `${who} drew three cards and has to pass.`);
    } else if (move.do === "pass") {
      if (state.drawn < DRAWS) return no("Draw first. After three cards you can pass.");
      skip(state, now, `${who} passed.`);
    } else no("Unknown move.");
  },
  tick(state, now) {
    if (state.phase !== "play") return false;
    let changed = false;
    for (const name of state.players.filter((one) => !now.people.includes(one))) {
      const at = state.players.indexOf(name), turn = state.players[state.turn];
      state.deck = shuffled([...state.deck, ...state.hands.get(name)!]);
      state.hands.delete(name); state.players.splice(at, 1); state.said = `${name} left.`; changed = true;
      if (!state.players.length) { state.phase = "over"; return true; }
      if (turn === name) { state.turn = at % state.players.length; state.drawn = 0; state.until = now.time + TURN; } else state.turn = state.players.indexOf(turn);
      if (state.players.length === 1) { win(state, state.players[0], `Everybody else left. ${state.players[0]} wins!`); return true; }
    }
    if (now.time >= state.until) { const name = state.players[state.turn]; if (!state.drawn) take(state, name); skip(state, now, `${name} took too long.`); return true; }
    return changed;
  },
  view: (state, who, now) => ({
    phase: state.phase, top: top(state), suit: state.suit, turn: state.phase === "play" ? state.players[state.turn] : null, left: state.until - now.time, said: state.said, winner: state.winner, deck: state.deck.length,
    drawn: state.drawn, draws: DRAWS, hand: state.hands.get(who) ?? null, playable: (state.hands.get(who) ?? []).filter((card) => fits(state, card)),
    players: state.players.map((name) => ({ name, cards: state.hands.get(name)!.length, wins: state.wins[name] ?? 0 })), waiting: now.people.filter((name) => !state.players.includes(name)),
    hands: state.phase === "over" ? Object.fromEntries(state.hands) : undefined,
  }),
};
