import assert from "node:assert/strict";
import test from "node:test";
import { checkText, severityOf } from "../src/lib/moderation-rules.ts";

const rules = (text, blocked) => checkText(text, blocked).map(({ rule }) => rule);

test("harmful text is flagged, tricks included", () => {
  for (const [rule, ...texts] of [
    ["threat", "I'm going to kill you", "imma stab him", "gonna beat you up", "he said he will shoot up the school", "i know where you live"],
    ["encourage", "kys", "K Y S", "k.y.s", "kill yourself", "k1ll y0urself", "KILL  YOURSELF!!", "go die", "kill_yourself"],
    ["selfharm", "i want to die", "I\u2019ve been cutting myself", "i dont want to live anymore", "im suicidal"],
    ["child", "dont tell your parents about this", "im 13 yo send nudes", "how old are you? send pics", "send me nudes"],
    ["hate", "n1gger", "sieg heil", "f a g g o t", "kill all jews"],
    ["harass", "you're so fucking pathetic", "nobody likes you", "shut the fuck up"],
    ["scam", "FREE NITRO here", "https://grabify.link/abc", "http://45.33.32.156/login", "https://x.example/setup.exe", "what's your password"],
    ["drugs", "selling weed dm me", "plug for some xanax"],
    ["personal", "mail me at bob.smith@example.com", "call 555-123-4567", "(555) 123-4567", "I live at 12 Oak Tree Lane", "card 4111 1111 1111 1111", "his ip is 73.12.44.9"],
    ["shortlink", "look https://bit.ly/3abc"],
  ]) for (const text of texts) assert.ok(rules(text).includes(rule), `${text} -> ${rules(text)}`);
});

test("ordinary talk is left alone", () => {
  for (const text of [
    "I beat you at chess again", "this boss keeps killing me", "im gonna die laughing", "gg well played", "kill the dragon then go north",
    "my cat is 13 years old", "you're so good at this", "I hurt my knee", "meet me in the cafe", "suicide squad was a bad movie", "Scunthorpe United won",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "v1.2.3.4 is out", "server on 127.0.0.1:5000", "order 1234567890123456", "1999-12-31 23:59",
    "a b c d e f g", "raccoons in the yard", "I will find you a better server", "class of 2024", "grape juice", "",
  ]) assert.deepEqual(rules(text), [], text);
});

test("the site's own blocked words, and how serious a match is", () => {
  assert.deepEqual(checkText("buy a B4NANA now", ["banana"]), [{ rule: "blocked", match: "banana" }]);
  assert.equal(severityOf(checkText("kys https://bit.ly/x")), 3);
  assert.equal(severityOf(checkText("https://bit.ly/x")), 1);
});

test("very long and awkward text is quick", () => {
  const start = performance.now();
  for (const piece of ["a ", "1 ", "n", "i'm gonna ", "a.b@", "(", "http://", "9 yo ", "selling "]) checkText(piece.repeat(20_000));
  const took = performance.now() - start;
  assert.ok(took < 2000, `${Math.round(took)} ms`);
});
