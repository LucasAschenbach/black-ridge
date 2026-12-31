import test from "node:test";
import assert from "node:assert/strict";
import { Environment } from "./environment.js";
import { execute, profile } from "./mechanics.js";
import calibration from "./configs/human-calibration.json" with { type: "json" };
const settings = calibration.mechanics;
function setup(scenario = "duel", index = 1) {
  const mechanics = {
    ...settings,
    profiles: [{ ...settings.profiles[index], weight: 1 }],
  };
  const e = new Environment({
    scenario,
    human: 1,
    strategic: true,
    mechanics,
    mode: "tdm",
  });
  const [a, b] = e.sim.actors;
  a.protectedUntil = b.protectedUntil = 0;
  return { e, a, b, c: e.controllers.get(0) };
}

test("Visual target, weapon cue, entities, radar and memory arrive from the same delayed snapshot", () => {
  for (let i = 0; i < 3; i++) {
    const { e, c, b } = setup("duel", i);
    assert.deepEqual(c.raw.visible, [1]);
    // The target ducks away before the visual delay has elapsed.
    b.player.reset(0, 9);
    b.p.z = 9;
    for (let n = 0; n < c.profile.vision; n++) {
      assert.equal(c.obs.x[25], 0);
      assert.equal(c.obs.x[31], 0);
      assert.equal(c.obs.extra[0], 0);
      assert.equal(c.obs.extra[72 + 14], 0);
      assert.equal(c.obs.extra.slice(128, 168).some(Boolean), false);
      e.step();
    }
    assert.equal(c.raw.yaw, null);
    assert.equal(c.obs.x[25], 1);
    assert.equal(c.obs.x[28], 8 / 32);
    assert.equal(c.obs.extra[0], 1);
    assert.equal(c.obs.extra[72 + 14], 1);
    assert(c.obs.extra[128] > 0);
    assert(c.obs.extra[152] > 0);
    e.step();
    assert.equal(c.obs.x[25], 0);
    assert.equal(c.obs.memory.z, -3);
  }
});
test("A rear shot reveals only a delayed radar sector, expires after 1.15s and preserves HUD bearing", () => {
  const { e, c, a, b } = setup("behind");
  const hp = a.hp;
  e.sim.events.push({ kind: "shot", from: b.idx });
  e.sim.hurt(b, a, 25);
  e.step();
  assert.equal(c.obs.x[8], hp / 100);
  assert.equal(c.obs.x[35], 0);
  assert.equal(c.obs.x[48], 0);
  assert(!c.history.events.length);
  e.step();
  assert.equal(c.obs.x[8], (hp - 25) / 100);
  assert(c.obs.x[35] > 0 && c.obs.x[48] > 0 && c.obs.x[51] < -0.99);
  assert(c.history.events[0].damage);
  assert(!c.obs.extra.slice(152, 160).some(Boolean));
  e.step();
  assert(!c.obs.extra.slice(152, 160).some(Boolean));
  e.step();
  assert.equal(c.obs.extra[156], 1);
  assert.equal(c.obs.x[25], 0);
  assert(!c.obs.memory);
  for (let i = 0; i < 22; i++) e.step();
  assert.equal(c.obs.extra[156], 1);
  e.step();
  assert.equal(c.obs.extra[156], 0);
});
test("Kill, critical, reserve and score wait for player feedback", () => {
  const { e, c, a, b } = setup();
  const reserve = c.obs.x[10];
  e.sim.hurt(a, b, 500, true);
  e.step();
  assert.equal(c.obs.x[10], reserve);
  assert.equal(c.obs.x[52], 0);
  assert.equal(c.obs.extra[126], 0);
  assert.deepEqual(c.obs.extra.slice(168, 170), [0, 0]);
  e.step();
  assert(c.obs.x[10] > reserve);
  assert.equal(c.obs.x[52], 1);
  assert.deepEqual(c.obs.extra.slice(168, 170), [1, 1]);
  e.step();
  e.step();
  assert(c.obs.extra[126] > 0);
});
test("Motor state obeys joint limits, scales error and preserves the sampled action", () => {
  const p = profile(settings, 99, 1),
    state = {};
  let last = [0, 0];
  for (let i = 0; i < 100; i++) {
    const action = [i % 9 < 4 ? 1 : -1, 0.8, 1, 0, 1];
    const v = execute(action, p, state, () => 0.42);
    assert(Math.hypot(v[0], v[1]) <= p.speed + 1e-9);
    assert(Math.hypot(v[0] - last[0], v[1] - last[1]) <= p.acceleration + 1e-9);
    assert.deepEqual(v.slice(2), action.slice(2));
    assert.equal(action[1], 0.8);
    last = v;
  }
  assert.equal(execute([0, 0], p, {}, () => 0.42)[0], 0);
  const a = execute([0.01, 0], p, {}, () => 0.42),
    b = execute([0.02, 0], p, {}, () => 0.42);
  assert.equal(a[0] * 2, b[0]);
  const fresh = profile({ ...settings, ramp: 0 }, 99, 1);
  assert.equal(fresh.vision, 0);
  assert.deepEqual(
    execute([0.12, -0.05], fresh, {}, () => 0.5),
    [0.12, -0.05],
  );
  assert.equal(profile({ ...settings, unrestricted: [1] }, 99, 1), null);
});
test("Zero inertia removes smoothing but retains acceleration and correlated error", () => {
  const legacy = profile(settings, 99, 1);
  const p = profile({ ...settings, inertia: 0 }, 99, 1);
  assert.equal(legacy.inertia, settings.persistence / 2);
  assert.equal(p.persistence, legacy.persistence);
  const state = {};
  const still = () => 0;
  assert.deepEqual(execute([0.01, 0], p, state, still), [0.01, 0]);
  assert.deepEqual(execute([0, 0], p, state, still), [0, 0]);
  assert(
    Math.abs(execute([0.6, 0], p, state, still)[0] - p.acceleration) < 1e-12,
  );
  assert(execute([0.01, 0], legacy, {}, still)[0] < 0.01);
});
test("Replay restores motor and sensory queues exactly, respawn clears them", () => {
  const e = new Environment({
      scenario: "duel",
      seats: [0, 1],
      strategic: true,
      mechanics: settings,
    }),
    a = e.sim.actors[0],
    c = e.controllers.get(0);
  const actions = { 0: [0.05, -0.015, ...Array(15).fill(0)] };
  for (let i = 0; i < 9; i++) e.step(actions);
  const restored = Environment.restore(e.save());
  for (let i = 0; i < 12; i++)
    assert.deepEqual(restored.step(actions), e.step(actions));
  const original = c.profile;
  e.sim.deploy(a);
  e.observe();
  assert.equal(c.profile, original);
  assert.equal(c.state.visionQueue.length, 1);
  assert.equal(c.state.motion, undefined);
  assert(!c.obs.x[25]);
});
test("Facing, visible reload and muzzle flash use the original pose, never the current hidden one", () => {
  const { e, c, b } = setup();
  b.player.loading = b.player.loadingDuration * 0.7;
  e.events = [{ kind: "shot", from: 1 }];
  e.observe();
  b.player.loading = 0;
  b.yaw = 0;
  assert.deepEqual(c.obs.extra.slice(176, 180), [0, 0, 0, 0]);
  for (let n = 0; n < c.profile.vision; n++) e.step();
  assert.deepEqual(c.obs.extra.slice(176, 180), [1, 0, 1, 1]);
  e.step();
  assert.deepEqual(c.obs.extra.slice(176, 180), [-1, 0, 0, 0]);
});
test("A reload behind the player provides a delayed anonymous sound, never a visual target", () => {
  const { e, c, b } = setup("behind");
  b.player.loading = b.player.loadingDuration * 0.96;
  e.observe();
  assert.equal(c.obs.extra[181], 0);
  e.step();
  assert(c.obs.extra[181] > 0);
  assert(!c.obs.x[25]);
  assert.deepEqual(c.obs.extra.slice(176, 180), [0, 0, 0, 0]);
});
