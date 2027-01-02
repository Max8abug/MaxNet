import assert from "node:assert/strict";
import test from "node:test";
import { contrast, rankColors, rgb } from "../src/companion/lib/rank-color.ts";

test("any colour can be read on light and dark screens", () => {
  for (const color of ["#000000", "#ffffff", "#c0c0c0", "#303945", "#ff3030", "#3070ff", "#a040ff", "#ffff00", "#00ff00", "#0000ff", "#888888"]) {
    const found = rankColors([{ name: "x", color }])({ rank: "x" });
    assert(contrast(rgb(found.light), [0xc0, 0xc0, 0xc0]) >= 4.5, `${color} on light: ${found.light}`);
    for (const dark of [[0x30, 0x39, 0x45], [2, 10, 4]]) assert(contrast(rgb(found.dark), dark) >= 4.5, `${color} on dark: ${found.dark}`);
  }
});
test("a colour that can be read already stays as it is", () => {
  assert.deepEqual(rankColors([{ name: "x", color: "#ffff00" }])({ rank: "x" }).dark, "#ffff00");
  assert.deepEqual(rankColors([{ name: "x", color: "#400080" }])({ rank: "x" }).light, "#400080");
});
test("administrators first, and nothing without a rank", () => {
  const color = rankColors([{ name: "vip", color: "#a040ff" }, { name: "bad", color: "red;x" }]);
  assert.deepEqual(color({ isAdmin: true, rank: "vip" }), color({ isAdmin: true }));
  assert.notDeepEqual(color({ isAdmin: true }), color({ rank: "vip" }));
  for (const user of [{}, { rank: null }, { rank: "gone" }, { rank: "bad" }]) assert.equal(color(user), null);
  assert.equal(rankColors(undefined)({ rank: "vip" }), null);
});
