import test from "node:test";
import assert from "node:assert/strict";
import { Environment } from "./environment.js";
import { buttons, names, label, version } from "./interface.js";
import { policy } from "./policy.js";
import { extract } from "./convert.mjs";
import { archive, compress } from "../recording/codec.js";
import { actions } from "../multiplayer/player.js";
import { versions } from "../recording/schema.js";

const action = (dy = 0) => [
  dy,
  0,
  ...buttons.map((k) => +(k === "fire" || k === "KeyW")),
];
test("external controls share player motion, ammo and the 60 Hz clock", () => {
  const e = new Environment({ scenario: "duel" }),
    a = e.sim.actors[0];
  const start = a.p.z,
    rounds = a.player.ammo[0];
  assert.equal(e.controllers.get(0).obs.x.length, names.length);
  assert.equal(e.step({ 0: action(0.06) }).tick, 3);
  assert(Math.abs(a.yaw - 0.06) < 1e-6);
  assert(a.p.z < start);
  assert.equal(a.player.ammo[0], rounds - 1);
});
test("cannot observe silent movement behind the player or through cover", () => {
  for (const scenario of ["cover", "behind"]) {
    const e = new Environment({ scenario });
    const c = e.controllers.get(0);
    assert.deepEqual(c.obs.visible, []);
    const before = c.obs.x;
    e.sim.actors[1].p.x += 0.15;
    e.observe();
    assert.deepEqual(c.obs.x, before);
  }
});
test("seeded spread, movement, damage and death replay exactly across branches", () => {
  const a = new Environment({ seed: 123, mode: "tdm" });
  for (let i = 0; i < 94; i++) a.step({ 0: action() });
  const b = Environment.restore(JSON.parse(JSON.stringify(a.save())));
  assert.deepEqual(a.frameData(), b.frameData());
  for (let i = 0; i < 80; i++)
    assert.deepEqual(a.step({ 0: action(0.01) }), b.step({ 0: action(0.01) }));
  assert.deepEqual(a.frameData(), b.frameData());
});
test("scripted tactics replay in the inspector and stay out of network snapshots", () => {
  const env = new Environment({ seed: 7, seats: [], mode: "tdm" });
  const hunter = env.sim.actors[0];
  for (let i = 0; i < 300 && hunter.plan?.intent !== "hunt"; i++) env.step();
  const frame = env.frameData().actors[0];
  assert.equal(frame.scripted.style, "Hunter");
  assert.equal(frame.intent, "hunt");
  assert.equal(frame.scripted.phase, hunter.plan.mode);
  assert(frame.scripted.elapsed >= 0);
  assert(env.sim.snapshot().actors.every((a) => !a.scripted && !a.intent));
  const saved = structuredClone(frame);
  const replay = Environment.restore(env.save());
  assert.deepEqual(replay.frameData(), env.frameData());
  for (let i = 0; i < 120; i++) {
    env.step();
    replay.step();
  }
  assert.deepEqual(replay.frameData(), env.frameData());
  assert.deepEqual(frame, saved);
});
test("an old sighting decays independently of hidden position", () => {
  const e = new Environment({ scenario: "duel" });
  const c = e.controllers.get(0);
  assert.deepEqual(c.obs.visible, [1]);
  e.sim.actors[1].p.z = 10;
  e.observe();
  assert.equal(c.obs.x[25], 0);
  assert.equal(c.obs.memory.z, -3);
  e.sim.tick = 300;
  e.observe();
  assert.equal(c.obs.x[31], 0);
});
test("schema rejects reordered controls and ignores Enter in demonstrations", () => {
  assert.throws(() =>
    policy({
      schema: { version, names, buttons: [...buttons].reverse() },
      hidden: 4,
    }),
  );
  const a = { yaw: Math.PI - 0.01, pitch: 0 },
    b = { yaw: -Math.PI + 0.01, pitch: 0.1 };
  const y = label(a, b, (1 << 13) | (1 << 15));
  assert(Math.abs(y[0] - 0.02) < 1e-6);
  assert.deepEqual(y.slice(-2), [0, 1]);
});
test("private and malformed recordings cannot enter the training set", async () => {
  const blob = archive(
    {
      ...versions,
      actions: [...actions, "aim", "fire"],
      personal: true,
      share: true,
      online: true,
      mode: "tdm",
      end: "finished",
      created: 1,
      session: "abc",
    },
    {},
    [await compress({ inputs: [{ tick: 1 }] })],
  );
  assert.throws(() => extract(Buffer.from([0, 0, 0, 0])));
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.throws(() => extract(bytes), /unsupported/);
});
test("shuffled rotations expose the actual destination through a transition and restore", () => {
  const env = new Environment({ seats: [0], rotation: [3, 4, 0, 2, 1] });
  const check = (e, x, z) => {
    const obs = e.controllers.get(0).obs.x,
      a = e.sim.actors[0];
    assert(
      Math.abs(
        Math.hypot(obs[19], obs[20]) * 32 - Math.hypot(x - a.p.x, z - a.p.z),
      ) < 1e-6,
    );
  };
  check(env, -26, 1);
  env.sim.game.remaining = 1 / 60;
  env.step();
  check(env, 23, -7);
  const resumed = Environment.restore(
    new Environment({ rotation: [3, 4, 0, 2, 1] }).save(),
  );
  check(resumed, -26, 1);
  assert.throws(() => new Environment({ rotation: [0, 1, 1, 3, 4] }));
});
test("v3 sight uses stance, zoom and real line of sight", async () => {
  const { inCamera } = await import("./perception.js");
  const p = { x: 0, z: 0, pitch: 0, yaw: 0, zoom: 0, slot: 0, eye: 1.6 },
    q = { x: 8, z: -10, eye: 1.6 };
  const pl = { motion: { fov: 0 }, kits: [{ fov: 20 }], slot: 0 };
  assert(inCamera(p, q, pl, []));
  assert(!inCamera({ ...p, zoom: 1 }, q, pl, []));
  assert(!inCamera(p, { ...q, z: 10 }, pl, []));
  assert(
    !inCamera({ ...p, eye: 0.7 }, { ...q, x: 0 }, pl, [
      { x: 0, z: -2, w: 1, d: 0.5, h: 1.2 },
    ]),
  );
});
test("v3 hidden entities cannot update tracks and memory expires", async () => {
  const { extras } = await import("./perception.js");
  const p = { x: 0, z: 0, yaw: 0, eye: 1.6, team: 0 },
    q = { x: 1, z: -5, eye: 1.6, team: 1, id: 1 };
  const g = {
    scores: [0, 0],
    limit: 150,
    duration: 300,
    seconds: 0,
    tdm: false,
  };
  const state = {};
  extras(p, [q], state, g, 0);
  q.x = 50;
  const h = extras(p, [], state, g, 1);
  assert.equal(h[1], 0.75);
  assert.equal(h[4], Math.hypot(1, 5) / 32);
  assert(
    extras(p, [], state, g, 4)
      .slice(0, 56)
      .every((v) => v === 0),
  );
  const env = new Environment({ modern: true, scenario: "behind" });
  assert.deepEqual(env.controllers.get(0).obs.visible, []);
  assert(env.controllers.get(0).obs.extra.every(Number.isFinite));
});

test("mixed loadouts expose both magazines and execute both weapon keys", () => {
  const operators = [0, 3, 1, 2, 2, 1, 3, 0];
  const e = new Environment({
    weapons: true,
    operators,
    seats: operators.map((_, i) => i),
  });
  for (const [id, c] of e.controllers) {
    const w = c.obs.extra.slice(72);
    assert.equal(w.length, 16);
    assert.equal(w[operators[id]], 1);
    assert.deepEqual(w.slice(4, 8), [1, 1, 1, 1]);
  }
  const pl = e.sim.actors[0].player;
  const press = (key) => [0, 0, ...buttons.map((k) => +(k === key))];
  for (const key of ["Digit2", "Digit1"]) {
    e.step({ 0: press(key) });
    assert(e.controllers.get(0).obs.extra[80] > 0);
    for (let i = 0; i < 10; i++) e.step();
    assert.equal(pl.slot, +(key === "Digit2"));
    if (pl.slot) {
      e.step({ 0: press("fire") });
      assert.equal(pl.ammo[1], pl.kits[1].mag - 1);
      assert.equal(pl.ammo[0], pl.kits[0].mag);
    }
  }
});

test("adaptive inputs describe both kits and rules without changing stock matches", () => {
  const standard = new Environment({ seats: [0, 1], adaptive: true });
  const rules = { period: 601, radius: 3.75, kill: 1, inside: 3 };
  const e = new Environment({
    seats: [0, 1],
    adaptive: true,
    domain: "novel",
    rules,
    limit: 4,
  });
  const features = e.controllers.get(0).obs.extra.slice(72);
  assert.equal(features.length, 56);
  assert(features.every(Number.isFinite));
  assert.equal(features[16], e.sim.actors[0].player.kits[0].damage / 100);
  assert.equal(features[35], 1);
  assert.deepEqual(features.slice(48, 53), [1, 0.25, 0.75, 0.75, 2]);
  assert.equal(standard.sim.actors[0].player.kits[0].mag, 30);
  assert.equal(standard.sim.game.radius, 3.25);
  const [a, b] = e.sim.actors;
  Object.assign(a.p, { x: 0, z: 0 });
  e.sim.hurt(a, b, 500);
  assert.equal(b.hp, 100);
  b.protectedUntil = 0;
  e.sim.hurt(a, b, 500);
  assert.equal(e.sim.game.scores[0], 4);
  assert(e.sim.game.finished);
  assert.throws(() => new Environment({ rules: { ...rules, period: 0 } }));
});
test("procedural loadouts replay exactly and stay separate from challenge weapons", () => {
  for (let operator = 0; operator < 4; operator++) {
    const e = new Environment({
      seed: 359,
      adaptive: true,
      operator,
      domain: "train",
      rules: { period: 45, radius: 3, kill: 2, inside: 0 },
    });
    const held = new Environment({
      seed: 359,
      adaptive: true,
      operator,
      domain: "novel",
    });
    assert.notEqual(
      e.sim.actors[0].player.kits[1].mode,
      held.sim.actors[0].player.kits[1].mode,
    );
    for (let i = 0; i < 5; i++) e.step({ 0: action() });
    const restored = Environment.restore(JSON.parse(JSON.stringify(e.save())));
    assert.deepEqual(
      e.controllers.get(0).obs.extra,
      restored.controllers.get(0).obs.extra,
    );
  }
});
