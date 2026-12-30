import test from "node:test";
import assert from "node:assert/strict";
import { makeBrain } from "../src/game/bots.js";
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
  assert(moved.heading > 0 && moved.heading < Math.atan2(2, 12));
});

test("the last observed motion predicts briefly, then stops at a wall", () => {
  const ai = makeBrain(
    0,
    home,
    (x) => x < 1.55,
    () => 0.5,
  );
  const step = (x, seen) =>
    ai.steer(home, 0, { id: 3, x, z: 10 }, seen, false, 0.1, rules);
  step(0, true);
  step(1, true);
  const first = step(-12, false);
  assert(first.destination.x > 1 && first.destination.x < 1.55);
  let later;
  for (let i = 0; i < 8; i++) later = step(22, false);
  assert(later.destination.x < 1.55);
  assert(later.confidence < first.confidence);
  assert(!later.canAct);
});

test("checking one location leaves an older independent sighting to investigate", () => {
  const ai = make();
  const one = { id: 1, x: 4, z: 10 },
    two = { id: 2, x: -4, z: 10 };
  ai.steer(home, 0, one, true, false, 0.1, rules);
  ai.steer(home, 0, two, true, false, 0.1, rules);
  for (let i = 0; i < 14; i++) ai.steer(two, 0, home, false, false, 0.1, rules);
  const plan = ai.steer(two, 0, home, false, false, 0.1, rules);
  assert.equal(plan.source, "sight");
  assert.deepEqual(plan.destination, { x: 4, z: 10 });
});

test("radio has travel time and cannot overwrite fresh visual evidence", () => {
  const ai = make();
  const tick = (clear = false) =>
    ai.steer(home, 0, player, clear, false, 0.1, rules);
  ai.report(9, 3, 0.25);
  assert.equal(tick().source, null);
  assert.equal(tick().source, null);
  assert.equal(tick().source, "report");
  tick(true);
  ai.hear(1, 1, 1, true);
  assert.equal(tick().source, "sight");
});

test("a moving bot can glance sideways without changing its route", () => {
  const ai = makeBrain(
    0,
    home,
    () => true,
    () => 0.9,
  );
  const order = { x: 0, z: 12, radius: 2, urgency: 1 };
  const plan = ai.steer(home, 0, player, false, false, 0.1, rules, null, order);
  assert.equal(plan.vx, 0);
  assert(plan.vz > 0 && plan.heading > 0.2);
});

test("a recent sighting behind a push gets a full look back without stopping", () => {
  const ai = make(),
    order = { x: 0, z: 12, look: 0, radius: 2, urgency: 1 };
  const tick = (yaw, x, clear) =>
    ai.steer(
      home,
      yaw,
      { id: 5, x, z: -10 },
      clear,
      false,
      0.05,
      rules,
      null,
      order,
    );
  tick(Math.PI, 0, true);
  for (let i = 0; i < 20; i++) {
    const plan = tick(0, 9, false);
    assert(plan.vz > 0 && Math.abs(plan.heading) > 3);
    assert(!plan.canAct && !plan.seen);
  }
  let later;
  for (let i = 0; i < 20; i++) later = tick(0, 9, false);
  assert(Math.abs(later.heading) < 1.3);
});

test("reacquiring a familiar opponent still needs aim time and the advantage fades", () => {
  function delay(gap, id) {
    const ai = make();
    const tick = (clear, id) =>
      ai.steer(home, 0, { ...player, id }, clear, false, 0.05, rules);
    for (let i = 0; i < 20; i++) tick(true, 1);
    for (let i = 0; i < gap; i++) assert(!tick(false, 1).canAct);
    for (let i = 1; i <= 20; i++) if (tick(true, id).canAct) return i;
    assert.fail("never reacquired");
  }
  const quick = delay(12, 1),
    fresh = delay(12, 2);
  assert(quick > 1 && quick < fresh);
  assert.equal(delay(60, 1), fresh);
});

test("a close footfall gets a full look behind without revealing a target", () => {
  const ai = make();
  ai.hear(0, -4, 4, true);
  const order = { x: 0, z: 12, radius: 2, urgency: 1 };
  const plan = ai.steer(
    home,
    0,
    player,
    false,
    false,
    0.05,
    rules,
    null,
    order,
  );
  assert(plan.vz > 0 && Math.abs(plan.heading) > 3);
  assert(!plan.seen && !plan.canAct);
});

test("confirmed eliminations clear only that opponent's track", () => {
  const ai = make();
  const one = { id: 1, x: 1, z: 8 };
  const two = { id: 2, x: -1, z: 4 };
  for (const p of [one, two]) ai.steer(home, 0, p, true, false, 0.05, rules);
  ai.confirmed(2);
  const plan = ai.steer(home, 0, home, false, false, 0.05, rules);
  assert.deepEqual(plan.destination, { x: 1, z: 8 });
  assert(!plan.canAct);
});

test("a wounded bot can break off a push for cover unless the last seconds matter", () => {
  function outcome(urgent) {
    const order = { x: 0, z: 12, radius: 2, urgency: 1, urgent };
    return make().steer(
      home,
      0,
      player,
      true,
      true,
      0.1,
      rules,
      () => true,
      order,
      undefined,
      35,
    );
  }
  assert.equal(outcome(false).mode, "relocate");
  assert.equal(outcome(true).mode, "contest");
});
