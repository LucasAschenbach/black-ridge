import { test } from "node:test";
import assert from "node:assert/strict";
import { blocks, interval } from "./strength.js";
const games = [1, 2].flatMap((seed) =>
  ["tdm", "hardpoint"].flatMap((mode) =>
    [0, 1].map((side) => ({
      seed,
      mode,
      side,
      margin: mode === "tdm" ? 1 : side ? -1 : 0,
    })),
  ),
);
test("bootstrap keeps side swaps, modes and repeated seeds together", () => {
  const both = blocks(games, 2, "both");
  assert.equal(both.size, 2);
  assert.deepEqual(interval(both), [0.625, 0.625]);
  const hp = blocks(games.toReversed(), 2, "hardpoint");
  assert.deepEqual(interval(both, hp), [0.375, 0.375]);
  assert.deepEqual(interval(both, both), [0, 0]);
});
test("missing and unmatched seeds do not produce paired uncertainty", () => {
  assert.equal(blocks(games.slice(1), 2, "both"), null);
  assert.equal(
    blocks(
      games.map((g) => (g.mode === "tdm" ? { ...g, seed: g.seed + 1 } : g)),
      2,
      "both",
    ),
    null,
  );
  assert.equal(
    interval(
      blocks(games, 2, "tdm"),
      new Map([
        ["2", 1],
        ["3", 0],
      ]),
    ),
    null,
  );
});
test("FFA scores pair individual placements even when the kill margin disagrees", () => {
  const games = [0, 1].map((side) => ({
    seed: 1,
    mode: "ffa",
    side,
    margin: 1,
    placement: side ? 0.5 : 0.25,
  }));
  assert.equal(blocks(games, 1, "ffa").get("1"), 0.375);
  delete games[1].placement;
  assert.equal(blocks(games, 1, "ffa"), null);
});
