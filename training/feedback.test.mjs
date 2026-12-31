import test from "node:test";
import assert from "node:assert/strict";
import {
  liveFeedback,
  recordedFeedback,
  feedbackNames,
  feedbackVersion,
} from "./feedback.js";
import { evaluateEncounters } from "./encounters.mjs";
import { names, buttons } from "./interface.js";

test("Damage arrow is world-fixed after a hit, rotates with view and expires", () => {
  const a = { idx: 0, p: { x: 0, z: 0 }, hp: 100, yaw: 0 },
    b = { idx: 1, p: { x: 0, z: 5 } },
    sim = { tick: 0, actors: [a, b] },
    state = {};
  assert.deepEqual(liveFeedback(sim, a, state, [], null), [0, 0, 0, 0, 0, 0]);
  a.hp = 65;
  sim.tick = 3;
  const hit = liveFeedback(
    sim,
    a,
    state,
    [{ kind: "hit", from: 1, to: 0 }],
    null,
  );
  assert.equal(hit[0], 0.35);
  assert.equal(hit[3], -1);
  b.p.z = -10;
  sim.tick = 6;
  assert.equal(liveFeedback(sim, a, state, [], null)[3], -1);
  a.yaw = Math.PI;
  assert.equal(liveFeedback(sim, a, state, [], null)[3], 1);
  sim.tick = 84;
  assert.equal(liveFeedback(sim, a, state, [], null)[1], 0);
  assert.equal(
    liveFeedback(sim, a, state, [{ kind: "hit", from: 0, to: 1 }], null)[4],
    1,
  );
});
test("Reconstruction uses only hit-time snapshots and never guesses missing directions", () => {
  const world = [
    { us: 20, id: 0, x: 0, z: 0 },
    { us: 20, id: 1, x: 4, z: 0 },
    { us: 30, id: 1, x: -4, z: 0 },
  ];
  const sample = recordedFeedback(
    world,
    [{ us: 20, kind: "hit", actor: 1, target: 0 }],
    0,
  );
  const obs = { hp: 75, blood: 0.85, yaw: 0 };
  assert.equal(sample({ ...obs, us: 19 })[2], 0);
  assert.equal(sample({ ...obs, us: 35 })[2], 1);
  assert.equal(sample({ ...obs, us: 45, incoming: -Math.PI / 2 })[2], -1);
  assert.equal(sample({ ...obs, us: 1500000 })[2], 0);
});

test("Straight-line policy passes visible contacts and ignores hits in matched trials", () => {
  const zeros = (n) => Array(n).fill(0);
  const model = {
    epoch: 1,
    architecture: "GRU",
    hidden: 1,
    schema: {
      version: feedbackVersion,
      names: [...names, ...feedbackNames],
      buttons,
    },
    weights: {
      "gru.weight_ih_l0": Array.from({ length: 3 }, () => zeros(54)),
      "gru.weight_hh_l0": [[0], [0], [0]],
      "gru.bias_ih_l0": zeros(3),
      "gru.bias_hh_l0": zeros(3),
      "head.weight": Array.from({ length: 17 }, () => [0]),
      "head.bias": [0, 0, 100, ...Array(14).fill(-100)],
    },
  };
  const { rows } = evaluateEncounters(model, 2);
  assert.equal(rows.length, 12);
  for (const t of rows) {
    if (t.kind === "shot") {
      assert.equal(t.displacement, 0);
      assert.equal(t.extraTurn, 0);
      assert(!t.low && !t.cover && !t.returned);
    } else {
      assert(t.visibleMs >= 150);
      assert(t.ignored && t.passed && !t.fired);
      assert(
        rows.some(
          (other) =>
            other.mode === t.mode &&
            other.kind !== t.kind &&
            other.kind !== "shot" &&
            other.seed === t.seed &&
            other.offset === t.offset,
        ),
      );
    }
  }
});
