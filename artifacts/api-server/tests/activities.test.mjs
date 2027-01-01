// The rules of what people can play in a voice call. No database, no site: time and people are made up here.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), folder = await mkdtemp(path.join(tmpdir(), "maxnet-activities-"));
await build({
  stdin: { contents: `export { ACTIVITIES } from "./src/companion/activities"; export * as engine from "./src/companion/activities/engine"; export * as gifTexts from "./src/companion/activities/gif-prompts"; export * as cardTexts from "./src/companion/activities/card-texts"; export { DOODLE_WORDS } from "./src/companion/activities/doodle-words"; export { close } from "./src/companion/activities/doodle"; export { HOUSE, GOAL } from "./src/companion/activities/cards"; export { ROUNDS } from "./src/companion/activities/gifs";`, resolveDir: root, loader: "ts" },
  outfile: path.join(folder, "activities.mjs"), bundle: true, platform: "node", format: "esm", logLevel: "silent",
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  plugins: [{ name: "no-database", setup(one) { one.onResolve({ filter: /^@workspace\/db$/ }, () => ({ path: "db", namespace: "none" })); one.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export const pool = {};" })); } }],
});
const { ACTIVITIES, engine, gifTexts, cardTexts, DOODLE_WORDS, close, HOUSE, GOAL, ROUNDS } = await import(pathToFileURL(path.join(folder, "activities.mjs")).href);
test.after(() => rm(folder, { recursive: true, force: true }));

/** A game with these people, whose clock only moves when told to. */
function play(kind, people) {
  const game = ACTIVITIES[kind], piles = {}, now = { people, time: 1_000_000, next: (pile, all) => { if (!piles[pile]?.length) piles[pile] = engine.shuffled(all); return piles[pile].pop(); } };
  const state = game.start(now);
  return {
    now, state, see: (who, seen = "") => game.view(state, who, now, seen),
    act(who, move) { game.act(state, who, move, now); game.tick(state, now); },
    wait(seconds) { now.time += seconds * 1000; return game.tick(state, now); },
    refuses(who, move, words) { assert.throws(() => game.act(state, who, move, now), words); },
  };
}
const gif = (name) => ({ do: "find", url: `https://static.klipy.com/${name}.gif`, preview: `https://static.klipy.com/${name}-small.gif`, title: name });

test("texts are usable", () => {
  for (const [name, list] of Object.entries({ ...gifTexts, ...cardTexts, DOODLE_WORDS })) {
    assert.equal(new Set(list).size, list.length, name + " has a double");
    for (const one of list) {
      assert.equal(one, one.trim());
      if (name.startsWith("QUESTIONS")) assert.equal(one.split("____").length, 2, one);
      assert.equal(/\{(name|other)\}/.test(one), name.endsWith("WITH_NAMES"), one);
    }
  }
  assert(gifTexts.GIF_PROMPTS.length > 100 && cardTexts.ANSWERS.length > 150 && DOODLE_WORDS.length > 200);
});
test("names of people in the call come up, and nothing else in braces", () => {
  const now = { people: ["ann", "bob"], time: 0, next: (_pile, all) => engine.pick(all) };
  const all = Array.from({ length: 400 }, () => engine.line(now, "x", gifTexts.GIF_PROMPTS, gifTexts.GIF_PROMPTS_WITH_NAMES));
  const named = all.filter((one) => /\b(ann|bob)\b/.test(one)).length;
  assert(named > 80 && named < 220, String(named)); assert(!all.join().includes("{"));
});

test("GIF game: find, vote, result, and the winner at the end", () => {
  const game = play("gifs", ["ann", "bob", "cat"]);
  game.refuses("ann", { do: "find", url: "https://evil.example/a.gif" }, /from the search/);
  game.act("ann", gif("a")); game.act("bob", gif("b"));
  assert.equal(game.see("cat").phase, "find"); assert.equal(game.see("cat").mine, null); assert.deepEqual(game.see("cat").gifs, [], "nobody sees the others' before the vote");
  game.act("ann", gif("a2")); game.act("cat", gif("c"));
  let view = game.see("ann");
  assert.equal(view.phase, "vote"); assert.equal(view.gifs.length, 3); assert(view.gifs.every((one) => one.by === undefined && one.votes === undefined), "no names during the vote");
  const which = (who) => game.see(who).gifs.findIndex((one) => one.own);
  assert(view.gifs[which("ann")].url.endsWith("a2.gif"));
  game.refuses("ann", { do: "vote", which: which("ann") }, /yours/);
  game.act("ann", { do: "vote", which: which("bob") }); game.act("cat", { do: "vote", which: which("bob") }); game.act("bob", { do: "vote", which: which("cat") });
  view = game.see("ann"); assert.equal(view.phase, "result");
  assert.deepEqual(view.scores.map((one) => [one.name, one.score]), [["ann", 0], ["bob", 2], ["cat", 1]]);
  for (const who of ["ann", "bob", "cat"]) game.act(who, { do: "next" });
  assert.equal(game.see("ann").round, 2);
  game.wait(80); assert.equal(game.see("ann").round, 3, "nobody found one: next prompt");
  game.act("ann", gif("x")); game.wait(80); assert.equal(game.see("ann").phase, "result", "the only one wins it");
  while (game.see("ann").phase !== "over") game.wait(80);
  assert.equal(game.state.round, ROUNDS);
  game.act("bob", { do: "again" }); assert.equal(game.see("ann").round, 1); assert.equal(game.see("ann").scores[1].score, 0);
});
test("GIF game: two people may vote for their own, and most can skip a prompt", () => {
  const game = play("gifs", ["ann", "bob"]), first = game.see("ann").prompt;
  game.act("ann", { do: "skip" }); assert.equal(game.see("ann").prompt, first); game.act("bob", { do: "skip" }); assert.notEqual(game.see("ann").prompt, first); assert.equal(game.see("ann").round, 1);
  game.act("ann", gif("a")); game.act("bob", gif("b"));
  game.act("ann", { do: "vote", which: game.see("ann").gifs.findIndex((one) => one.own) }); game.act("bob", { do: "vote", which: 0 });
  assert.equal(game.see("ann").phase, "result");
});
test("GIF game: nobody waits for somebody who left", () => {
  const game = play("gifs", ["ann", "bob", "cat"]);
  game.act("ann", gif("a")); game.act("bob", gif("b")); game.now.people = ["ann", "bob"]; game.wait(1);
  assert.equal(game.see("ann").phase, "vote");
});

test("card game: the judge chooses without knowing whose is whose", () => {
  const game = play("cards", ["ann", "bob", "cat"]), judge = game.see("ann").judge, [x, y] = ["ann", "bob", "cat"].filter((one) => one !== judge);
  assert.equal(game.see(x).hand.length, 7);
  game.refuses(judge, { do: "play", card: game.see(judge).hand[0] }, /judge/); game.refuses(x, { do: "play", card: "made up" }, /your hand/);
  const [first, second] = game.see(x).hand;
  game.act(x, { do: "play", card: first }); game.act(x, { do: "play", card: second });
  assert(game.see(x).hand.includes(first) && !game.see(x).hand.includes(second), "swapping gives the first one back");
  assert.deepEqual(game.see(judge).cards, []);
  game.act(y, { do: "play", card: game.see(y).hand[0] });
  const view = game.see(judge); assert.equal(view.phase, "judge"); assert.equal(view.cards.length, 2); assert(view.cards.every((one) => one.by === undefined));
  game.refuses(x, { do: "choose", which: 0 }, /Only the judge/);
  game.act(judge, { do: "choose", which: view.cards.findIndex((one) => one.text === second) });
  assert.equal(game.see(y).winner, x); assert.equal(game.see(y).scores.find((one) => one.name === x).score, 1);
  game.wait(13); assert.notEqual(game.see(x).judge, judge); assert.equal(game.see(x).hand.length, 7, "a new card for the one played");
});
test("card game: with two the house plays along, a judge who leaves is replaced, and somebody wins", () => {
  const game = play("cards", ["ann", "bob"]);
  for (let round = 0; game.see("ann").phase !== "over" && round < 50; round++) {
    const { judge } = game.see("ann"), other = judge === "ann" ? "bob" : "ann";
    game.act(other, { do: "play", card: game.see(other).hand[0] });
    assert.equal(game.see(judge).cards.length, 2);
    game.act(judge, { do: "choose", which: game.see(other).cards.findIndex((one) => round % 4 ? one.own : !one.own) });
    if (!(round % 4)) assert.equal(game.see("ann").winner, HOUSE);
    game.wait(13);
  }
  assert.equal(Math.max(...game.see("ann").scores.map((one) => one.score)), GOAL);
  const three = play("cards", ["ann", "bob", "cat"]), judge = three.see("ann").judge;
  three.now.people = ["ann", "bob", "cat"].filter((one) => one !== judge); three.wait(1);
  assert(three.now.people.includes(three.see("ann").judge)); assert.equal(three.see(three.see("ann").judge).phase, "answer");
  three.now.people = [...three.now.people, "dan"]; three.act("dan", { do: "redeal" }); assert.equal(three.see("dan").hand.length, 7, "somebody new can play at once"); three.refuses("dan", { do: "redeal" }, /once a game/);
});

test("crazy eights: every card is somewhere, hands stay secret, and the rules hold", () => {
  for (let turn = 0; turn < 60; turn++) {
    const people = ["ann", "bob", "cat", "dan", "eve", "fay"].slice(0, 2 + turn % 5), game = play("eights", [...people]), whole = people.length > 4 ? 104 : 52;
    let moves = 0;
    while (game.state.phase === "play" && moves++ < 3000) {
      const { turn: who, suit, top } = game.see("ann"), other = people.find((one) => one !== who), { hand, playable, drawn, draws } = game.see(who);
      assert.equal(game.state.deck.length + game.state.pile.length + [...game.state.hands.values()].flat().length, whole);
      assert.equal(game.see(other).hands, undefined);
      if (moves === 1) { assert.notEqual(top.slice(0, -1), "8"); game.refuses(other, { do: "draw" }, /your turn/); game.refuses(who, { do: "pass" }, /Draw first/); }
      const bad = hand.find((card) => !playable.includes(card));
      if (bad) { assert(!bad.startsWith("8") && bad.slice(-1) !== suit && bad.slice(0, -1) !== top.slice(0, -1)); game.refuses(who, { do: "play", card: bad }, /or an 8/); }
      if (playable.length && (moves % 7 || drawn === draws)) {
        const card = playable[0], wild = card.startsWith("8");
        if (wild) game.refuses(who, { do: "play", card }, /Choose a suit/);
        game.act(who, { do: "play", card, suit: "D" }); assert.equal(game.state.suit, wild ? "D" : card.slice(-1));
      } else if (drawn < draws) game.act(who, { do: "draw" }); else game.act(who, { do: "pass" });
    }
    assert.equal(game.state.phase, "over", "it ends"); assert(people.includes(game.state.winner));
  }
});
test("crazy eights: slow people are passed over, and whoever leaves gives the cards back", () => {
  const game = play("eights", ["ann", "bob", "cat"]), first = game.see("ann").turn;
  game.wait(46); assert.notEqual(game.see("ann").turn, first); assert.match(game.see("ann").said, /too long/); assert.equal(game.see(first).hand.length, 6);
  const turn = game.see("ann").turn; game.now.people = ["ann", "bob", "cat"].filter((one) => one !== turn); game.wait(1);
  assert(game.now.people.includes(game.see("ann").turn)); assert.equal(game.state.deck.length + game.state.pile.length + [...game.state.hands.values()].flat().length, 52);
  const left = game.see("ann").turn; game.now.people = [left]; game.wait(1); assert.equal(game.state.phase, "over"); assert.equal(game.state.winner, left);
});

test("whiteboard: only what is new is sent, undo takes the own last line, and nonsense is refused", () => {
  const game = play("whiteboard", ["ann", "bob"]), line = (name, ...points) => ({ do: "draw", line: name, color: "#111111", size: 6, points });
  game.act("ann", line("1", 0, 0, 10, 10)); game.act("bob", line("1", 5, 5)); game.act("ann", line("1", 10, 10, 20, 20));
  const all = game.see("ann").ink; assert.equal(all.pieces.length, 3); assert.equal(all.since, 0);
  game.act("bob", line("2", 7, 7)); const news = game.see("ann", all.seen).ink; assert.deepEqual(news.pieces.map((one) => one.line), ["bob/2"]);
  game.act("ann", { do: "undo" }); const after = game.see("ann", news.seen).ink; assert.deepEqual(after.undone, ["ann/1"]); assert.deepEqual(after.pieces, []); assert.equal(game.see("bob").ink.pieces.length, 2, "both halves of the line went, not the other's line with the same name");
  game.act("bob", { do: "wipe" }); const wiped = game.see("ann", after.seen).ink; assert.equal(wiped.since, 0); assert.notEqual(wiped.page, after.page); assert.deepEqual(wiped.pieces, []);
  for (const bad of [{ color: "red" }, { size: 1e9 }, { points: [1] }, { points: ["a", 1] }, { points: [NaN, 1] }, { line: "../x y" }]) game.refuses("ann", { ...line("3", 1, 1), ...bad }, /can't be drawn/);
});

test("doodle: only the artist knows the word, and guessing it scores", () => {
  const game = play("doodle", ["ann", "bob", "cat"]), { artist } = game.see("ann"), [x, y] = ["ann", "bob", "cat"].filter((one) => one !== artist);
  assert.deepEqual(game.see(x).choices, []); game.refuses(x, { do: "word", which: 0 }, /Somebody else/);
  const word = game.see(artist).choices[1]; game.act(artist, { do: "word", which: 1 });
  assert.equal(game.see(artist).word, word); assert.match(game.see(x).word, /^[_ -]+$/); assert.equal(game.see(x).word.length, word.length);
  game.refuses(x, { do: "draw", line: "1", color: "#111111", size: 6, points: [1, 1] }, /your turn to draw/); game.act(artist, { do: "draw", line: "1", color: "#111111", size: 6, points: [1, 1] });
  assert.equal(game.see(x).ink.pieces.length, 1);
  game.act(x, { do: "guess", text: "surely not this" }); assert.equal(game.see(y).said.at(-1).text, "surely not this");
  game.act(x, { do: "guess", text: ` ${word.toUpperCase()}! ` }); assert(!JSON.stringify(game.see(y)).toLowerCase().includes(word), "the answer isn't given away"); assert.equal(game.see(x).word, word);
  game.refuses(artist, { do: "guess", text: word }, /already know/);
  game.wait(70); assert(!/^[_ -]+$/.test(game.see(y).word), "a hint"); game.wait(11);
  assert.equal(game.see(y).phase, "shown"); assert.equal(game.see(y).word, word);
  const points = Object.fromEntries(game.see(y).scores.map((one) => [one.name, one.score])); assert(points[x] >= 90 && points[artist] === 30 && points[y] === 0);
  let turns = 1; for (; game.state.phase !== "over" && turns < 60; turns++) game.wait(90);
  assert.equal(game.state.phase, "over"); assert.equal(game.state.turns.length, 6);
  assert(close("giraff", "giraffe") && close("girafge", "giraffe") && close("giraaffe", "giraffe") && !close("giraffe", "giraffe") && !close("horse", "giraffe") && !close("cat", "bat"));
});

test("somebody waiting for news gets it at once, and it ends when everybody is gone", async () => {
  let people = ["ann", "bob"]; const there = async () => people, place = "test";
  assert.throws(() => engine.start(place, "gifs", ACTIVITIES.gifs, ["ann"], "ann", there), /at least 2/);
  engine.start(place, "whiteboard", ACTIVITIES.whiteboard, people, "ann", there);
  const never = new AbortController().signal, first = (await engine.look(place, "bob", "", 0, "", 20_000, never)).activity;
  assert.equal(first.kind, "whiteboard");
  const began = Date.now(), next = engine.look(place, "bob", first.id, first.version, first.ink.seen, 20_000, never);
  setTimeout(() => engine.act(place, first.id, "ann", people, { do: "draw", line: "1", color: "#111111", size: 6, points: [1, 1] }), 100);
  const news = (await next).activity; assert(Date.now() - began < 1000); assert.equal(news.ink.pieces.length, 1);
  assert.equal((await engine.look(place, "bob", news.id, news.version, news.ink.seen, 50, never)).activity.version, news.version, "nothing new: answers after the wait");
  const gone = new AbortController(), left = engine.look(place, "bob", news.id, news.version, "", 20_000, gone.signal); gone.abort(); await left;
  assert.throws(() => engine.act(place, "another", "ann", people, { do: "wipe" }), /already over/);
  const over = engine.look(place, "bob", news.id, news.version, "", 20_000, never); engine.stop(place, news.id); assert.equal((await over).activity, null);
});
