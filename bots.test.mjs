import test from "node:test";
import assert from "node:assert/strict";
import { makeBrain } from "./bots.js";
const home = { x: 0, z: 0 },
  player = { x: 0, z: 12 },
  rules = { reaction: 0.6 };
const make = () =>
  makeBrain(
    0,
    home,
    () => true,
    () => 0.5,
  );
test("awareness requires facing and continuous visibility", () => {
  const ai = make();
  const tick = (clear = true, hit = false, angle = 0) =>
    ai.steer(home, angle, player, clear, hit, 0.2, rules);
  assert.equal(tick(true, false, Math.PI).mode, "patrol");
  assert.equal(tick().canAct, false);
  tick();
  assert(tick().canAct);
  assert.equal(tick(false).mode, "investigate");
  assert.equal(tick().canAct, false);
  tick();
  assert(!tick(true, true).canAct);
});
test("a hidden player cannot change an investigation target", () => {
  const a = make(),
    b = make();
  for (const brain of [a, b])
    brain.steer(home, 0, player, true, false, 0.1, rules);
  for (let i = 0; i < 20; i++) {
    const step = (brain, x) =>
      brain.steer(home, 0, { x, z: 8 }, false, false, 0.1, rules);
    assert.deepEqual(step(a, 16), step(b, -16));
  }
  assert.equal(
    a.steer(player, 0, home, false, false, 0.1, rules).mode,
    "search",
  );
  assert.equal(a.steer(home, 0, player, false, false, 5, rules).mode, "patrol");
});
test("nearby noise creates temporary interest without granting sight", () => {
  const ai = make(),
    tick = () => ai.steer(home, 0, player, false, false, 0.1, rules);
  ai.hear(0, 30, 30);
  assert.equal(tick().mode, "patrol");
  ai.hear(0, 12, 12);
  assert.equal(tick().mode, "investigate");
  assert.equal(tick().canAct, false);
  for (let j = 0; j < 40; j++) tick();
  assert.equal(tick().mode, "patrol");
});
test("a hit triggers relocation, followed by a limited hold and a search", () => {
  const ai = make();
  const move = ai.steer(home, 0, player, true, true, 0.1, rules, () => true);
  assert.equal(move.mode, "relocate");
  const cover = { x: -1.5, z: 0 };
  const tick = () => ai.steer(cover, 0, player, false, false, 0.1, rules);
  assert.equal(tick().mode, "hold");
  for (let j = 0; j < 14; j++) tick();
  assert.equal(tick().mode, "investigate");
});
test("sighting reports expire and motion breaks tracking", () => {
  const ai = make();
  ai.report(0, 12);
  assert.equal(
    ai.steer(home, 0, player, false, false, 0.1, rules).mode,
    "investigate",
  );
  ai.steer(home, 0, player, true, false, 0.1, rules);
  const moved = ai.steer(home, 0, { x: 2, z: 12 }, true, false, 0.04, rules);
  assert(moved.tracking < 0.3);
  assert(ai.cadence(1) < 0.25);
  assert(ai.cadence(1) > 1);
});
