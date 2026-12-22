import test from "node:test";
import assert from "node:assert/strict";
import { rank, estimate, pairs } from "./stats.js";
const games = ["tdm", "hardpoint"].flatMap((mode, i) =>
  [0, 1].map((side) => ({
    seed: 200,
    mode,
    side,
    margin: i ? 0 : 1,
    operator: 0,
  })),
);
const run = {
  seed: 601,
  variant: "legacy",
  budget: 10,
  pairs: 1,
  games,
  ms: 0.6,
};
test("rank only complete paired evaluations, half credit for draws", () => {
  const list = rank(
    [
      run,
      run,
      { ...run, variant: "v30", games: games.slice(1) },
      { ...run, role: "runner", variant: "runner" },
    ],
    "both",
  );
  assert.equal(list.length, 1);
  assert.equal(list[0].score.count, 4);
  assert.equal(list[0].score.value, 0.75);
  assert.equal(list[0].hp, 0.5);
  assert.equal(list[0].tdm, 1);
  assert.equal(pairs([games[0], games[0]], 1, "tdm"), null);
});
test("paired deltas match training and evaluation seeds, independent of order", () => {
  const ref = { ...run, games: games.toReversed() };
  const d = estimate([run, { ...run, seed: 602 }], "both", "games", [ref]);
  assert.deepEqual(d, { value: 0, low: 0, high: 0, count: 4, seeds: 1 });
  assert.equal(
    estimate([run], "both", "games", [{ ...ref, budget: 12 }]),
    null,
  );
  assert.equal(
    estimate([run], "both", "games", [
      { ...ref, games: games.map((g) => ({ ...g, seed: 400 })) },
    ]),
    null,
  );
});
test("resampling keeps both sides and modes of a seed together", () => {
  const r = {
    ...run,
    pairs: 2,
    games: games
      .concat(games.map((g) => ({ ...g, seed: 201 })))
      .map((g) => ({
        ...g,
        margin: (g.mode === "tdm") === (g.seed === 200) ? 1 : -1,
      })),
  };
  const d = estimate([r], "both");
  assert.equal(d.low, 0.5);
  assert.equal(d.high, 0.5);
});
