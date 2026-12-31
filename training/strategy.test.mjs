import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { Environment } from "./environment.js";
import { remember } from "./strategy.js";
import { range } from "./interface.js";
import { open } from "../multiplayer/simulation.js";
import { makeField } from "../src/game/navigation.js";

test("All training modes send a finite deathmatch flag", () => {
  for (const mode of ["hardpoint", "tdm", "elimination"]) {
    const e = new Environment({ strategic: true, mode });
    const { extra } = e.controllers.get(0).obs;
    assert(extra.every(Number.isFinite));
    assert.equal(extra[70], +(mode !== "hardpoint"));
  }
});

test("Strategic bins use historical bearings and expire without a live target", () => {
  const a = { p: { x: 0, z: 0 }, hp: 80, yaw: 0, life: 1 },
    x = Array(54).fill(0);
  x[25] = 1;
  x[28] = 0.25;
  x[48] = 0.2;
  x[49] = 1;
  const history = { events: [] };
  const initial = remember(history, a, 0, { x }, Math.PI / 2);
  assert(initial[0] > 0 && initial[18] > 0);
  x.fill(0);
  a.yaw = Math.PI / 2;
  const later = remember(history, a, 1800, { x }, -Math.PI / 2);
  assert(later[2] > 0 && later[2] < initial[0]);
  assert(later[20] > 0 && later[20] < initial[18]);
  assert.deepEqual(remember(history, a, 5400, { x }), Array(24).fill(0));
});
test("A death clears tactical state but persists in private match history across lives", () => {
  const config = {
    strategic: true,
    seats: [0, 1, 2],
    active: [0, 1, 2],
    mode: "tdm",
  };
  const e = new Environment(config);
  const [a, b] = e.sim.actors,
    seat = e.controllers.get(0);
  a.protectedUntil = 0;
  const old = seat.state;
  e.sim.hurt(b, a, 500);
  for (let i = 0; i < 62; i++) e.step();
  assert(a.hp > 0);
  assert.notEqual(seat.state, old);
  assert.equal(seat.history.events.filter((v) => v.damage).length, 1);
  assert(seat.obs.extra.slice(136, 144).some((v) => v > 0));
  assert(!e.controllers.get(2).obs.extra.slice(136, 152).some(Boolean));
  assert(
    !new Environment(config).controllers
      .get(0)
      .obs.extra.slice(136, 152)
      .some(Boolean),
  );
  assert.deepEqual(seat.obs.extra.slice(-3), [0, 0.5, 0.25]);
});
test("One-life elimination ends on wipe and never redeploys a fallen teammate", () => {
  const e = new Environment({
    strategic: true,
    mode: "elimination",
    active: [0, 1, 2],
    seats: [0, 1, 2],
  });
  const [a, b, c] = e.sim.actors;
  assert.deepEqual(e.controllers.get(0).obs.extra.slice(-3), [1, 0.5, 0.25]);
  const life = a.life;
  a.protectedUntil = 0;
  e.sim.hurt(b, a, 999);
  for (let i = 0; i < 80; i++) e.step();
  assert.equal(a.life, life);
  assert.equal(a.hp, 0);
  assert(!e.sim.game.finished);
  assert.deepEqual(e.sim.game.scores, [0, 0.5]);
  e.sim.hurt(c, b, 999);
  e.step();
  assert(e.sim.game.finished);
  assert.deepEqual(e.sim.game.scores, [1, 0.5]);
});
test("Random starts are reachable, separated and reproducible including later spawns", () => {
  const f = makeField(open);
  f.refresh(0, 19);
  for (let seed = 1; seed <= 20; seed++) {
    const config = {
      strategic: true,
      seed,
      mode: "tdm",
      start: "random",
      seats: [0, 1, 2, 3, 4, 5, 6, 7],
    };
    const e = new Environment(config),
      actors = e.sim.actors;
    for (const a of actors) {
      assert(f.reachable(a.p.x, a.p.z) && open(a.p.x, a.p.z, 0.42));
      for (const b of actors)
        if (a !== b) assert(range(a.p, b.p) >= (a.team === b.team ? 2 : 8));
    }
    assert.deepEqual(
      actors.map((a) => a.p),
      new Environment(config).sim.actors.map((a) => a.p),
    );
    const pos = { ...actors[0].p };
    e.sim.deploy(actors[0]);
    assert(range(pos, actors[0].p) > 0.01);
  }
});
test("Contact variants present visible and out-of-view threats to both teams", () => {
  for (const start of ["contact", "flank"])
    for (let seed = 1; seed <= 20; seed++) {
      const pair = seed % 2 ? [1, 0] : [0, 1];
      const e = new Environment({
        seed,
        start,
        strategic: true,
        active: [0, 1],
        seats: [0, 1],
        pair,
      });
      assert(e.scenario.contact);
      assert.equal(
        e.controllers.get(pair[0]).obs.visible.includes(pair[1]),
        start === "contact",
      );
      assert.equal(e.sim.actors[0].protectedUntil, 0);
    }
});

test("Free-for-All exposes own and best rival score for shuffled seats", () => {
  const active = [2, 4, 7];
  const e = new Environment({
    mode: "ffa",
    active,
    seats: active,
    strategic: true,
    multimode: true,
  });
  const g = e.sim.game;
  g.scores[2] = 3;
  g.scores[4] = 6;
  g.scores[7] = 1;
  e.observe();
  for (const id of active) {
    const { x, extra } = e.controllers.get(id).obs;
    assert.equal(extra.length, 208);
    assert.deepEqual(extra.slice(126, 128), [
      g.scores[id] / 20,
      (id === 4 ? 3 : 6) / 20,
    ]);
    assert.deepEqual(extra.slice(185, 190), [0, 0.25, 0.5, 1, 0]);
    assert(extra.slice(190).every((x) => x === 0));
    assert(x.slice(19, 25).every((value) => value === 0));
  }
});

test("Domination has three ordered points with delayed team-relative ownership", () => {
  const { mechanics } = JSON.parse(
    readFileSync("training/configs/human-calibration.json"),
  );
  const e = new Environment({
    mode: "domination",
    strategic: true,
    multimode: true,
    mechanics,
    seats: [0, 1],
  });
  const g = e.sim.game;
  g.points[0].owner = 1;
  g.points[2].owner = 0;
  e.observe();
  const seats = [0, 1].map((id) => e.controllers.get(id));
  for (let i = 0; i <= Math.max(...seats.map((c) => c.profile.vision)); i++) {
    for (const [id, c] of seats.entries()) {
      const { x, extra } = c.obs;
      assert(x.slice(19, 25).every((value) => value === 0));
      assert.equal(extra.length, 208);
      assert.deepEqual(extra.slice(188, 190), [0, 1]);
      const visible = i >= c.profile.vision;
      assert.deepEqual(
        [extra[192], extra[198], extra[204]],
        visible ? [id ? 1 : -1, 0, id ? -1 : 1] : [0, 0, 0],
      );
    }
    e.step();
  }
});
