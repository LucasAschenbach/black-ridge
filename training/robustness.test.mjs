import test from "node:test";
import assert from "node:assert/strict";
import { style, cues } from "./robustness.js";

test("Damage and stereo traces decay without hidden source updates", () => {
  const state = {},
    flags = { memory: true, style: false },
    traits = [-1, 1];
  assert.deepEqual(cues(state, 100, null, flags, traits), Array(8).fill(0));
  const hit = cues(
    state,
    65,
    { gain: 0.5, pan: -0.5, shot: true },
    flags,
    traits,
  );
  assert.deepEqual(hit, [0.35, 0.35, -0.25, 0.5, 0, 0, 0, 0]);
  const step = cues(
    state,
    70,
    { gain: 0.2, pan: 1, shot: false },
    flags,
    traits,
  );
  assert.equal(step[0], 0);
  assert(step[1] < 0.35 && step[1] > 0);
  assert.deepEqual(step.slice(2), [-0.225, 0.45, 0.2, 0.2, 0, 0]);
  assert.deepEqual(cues({}, 100, null, flags, traits), Array(8).fill(0));
});
test("Per-life styles use only spawn key, and disabled channels stay zero", () => {
  const keys = new Set();
  for (let id = 0; id < 8; id++)
    for (let life = 1; life <= 4; life++) {
      const t = style(601, id, life);
      assert.deepEqual(t, style(601, id, life));
      keys.add(t.join());
      assert.deepEqual(
        cues({}, 40, { gain: 1, pan: -1, shot: true }, { style: true }, t),
        [0, 0, 0, 0, 0, 0, ...t],
      );
    }
  assert.equal(keys.size, 4);
});
