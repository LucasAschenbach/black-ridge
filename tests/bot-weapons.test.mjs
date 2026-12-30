import test from "node:test";
import assert from "node:assert/strict";
import { BotWeapons } from "../src/game/bot-weapons.js";
import { roster } from "../src/game/loadouts.js";
import { hitValue, reloadDuration } from "../src/game/combat.js";
import {
  clearPath,
  passingShot,
  resetBot,
  runBot,
  traversable,
} from "../src/game/match.js";
import { damage, resetStats } from "../src/game/standings.js";
import { Simulation, blocks } from "../multiplayer/simulation.js";
import { difficulty } from "../multiplayer/rules.js";
import { entity, recordingMeta } from "../recording/schema.js";

const dt = 1 / 60;
const veteran = difficulty[2];
const centre = () => 0;
const fixed = () => 0.5;

function advance(gun, seconds, distance = null, speed = 0) {
  for (let t = 0; t < Math.round(seconds / dt); t++)
    gun.advance(dt, distance, speed);
}
function duel(idx, { x = 0, z = 0, yaw = 0 } = {}, scenery = []) {
  const world = {
    blocks: scenery,
    open: (x, z, r) => traversable(scenery, x, z, r),
  };
  const a = { idx, team: 0, slot: 0, p: { id: idx, eye: 1.43 } };
  resetBot(a, { x, z }, world.open, fixed);
  a.yaw = yaw;
  const b = {
    team: 1,
    idx: -1,
    hp: 100,
    p: { id: -1, x: 0, z: 12, eye: 1.65 },
    yaw: Math.PI,
  };
  const actors = [a, b];
  resetStats(actors);
  const tick = () => runBot(a, actors, world, dt, veteran, fixed);
  return { a, b, actors, tick };
}

test("both team layouts mix operators, preserve roles on respawn and keep formation slots independent", () => {
  const sim = new Simulation(undefined, fixed);
  const ids = sim.actors.map((a) => a.arsenal.operator);
  for (const team of [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [0, 2, 4, 6],
    [1, 3, 5, 7],
  ])
    assert.deepEqual(team.map((i) => ids[i]).sort(), [0, 1, 2, 3]);
  const allowed = {
    Rook: ["Trickster"],
    Flux: ["Hunter", "Flanker"],
    Vale: ["Sentry"],
    Flint: ["Hunter", "Flanker"],
  };
  for (const a of sim.actors) {
    const kit = roster[ids[a.idx]];
    assert(allowed[kit.name].includes(a.brain.personality.style));
    assert.equal(a.hp, kit.hp);
    const profile = a.brain.personality;
    a.arsenal.ammo[0] = 0;
    a.round = 1;
    sim.deploy(a);
    assert.equal(a.brain.personality, profile);
    assert.equal(a.arsenal.held, kit);
    assert.equal(a.arsenal.ammo[0], kit.mag);
    assert.equal(a.slot, a.idx >> 1);
  }
});

test("bot loadouts and visible reloads replicate without giving scripts player or neural seats", () => {
  const sim = new Simulation(undefined, fixed);
  const a = sim.actors[3];
  advance(a.arsenal, 0.6, 3);
  a.arsenal.ammo[1] = 0;
  a.arsenal.ammo[0] = 0;
  a.arsenal.advance(dt, 3, 0);
  const state = sim.snapshot().actors[3];
  assert.equal(state.operator, -1);
  assert.equal(state.botOperator, 2);
  assert.equal(state.slot, 1);
  assert(state.loading > 0 && state.reloadMotion.chamber);
  assert(!("ammo" in state || "arsenal" in state || "target" in state));
  assert.equal(entity(state).human, 0);
  assert.equal(entity(state).operator, 2);
  assert.equal(recordingMeta("ffa").policy, "classical-v5");
  sim.replace(a, 0);
  const joined = sim.snapshot().actors[3];
  assert.equal(joined.botOperator, undefined);
  assert.equal(joined.operator, 0);
  assert.equal(joined.loading, 0);
  assert.equal(entity(joined).human, 1);
  sim.vacant(a);
  assert.equal(sim.snapshot().actors[3].botOperator, undefined);
});

test("stock falloff, independent pellets, burst pauses and calibrated difficulty apply to the held gun", () => {
  const gun = new BotWeapons(0);
  advance(gun, 1, 27);
  const shots = Array.from({ length: 3 }, () =>
    gun.fire(27, 0, veteran, centre),
  );
  assert(shots.every((s) => s.amount === hitValue(roster[0], 27, false)));
  assert.equal(shots[0].delay, roster[0].interval);
  assert(shots[2].delay > shots[0].delay + 0.15);
  assert.equal(gun.ammo[0], 27);
  advance(gun, 0.25, 27);
  assert.equal(gun.burst, 0);
  assert(gun.fire(27, 0, difficulty[0], centre).amount < shots[0].amount);
  const pump = new BotWeapons(3);
  advance(pump, 1, 3);
  const blast = pump.fire(3, 0, veteran, centre);
  assert.equal(blast.amount, roster[3].profile.pellets * roster[3].damage);
  assert(blast.delay >= roster[3].interval);
  assert.equal(pump.ammo[0], 5);
  assert(!pump.ready(10, 0.33));
});

test("Vale must plant and shoulder for a charged shot, then rebuild focus", () => {
  const gun = new BotWeapons(2);
  advance(gun, 0.25, 25);
  assert(!gun.ready(25, 0));
  advance(gun, 0.3, 25);
  assert.equal(gun.focus, 1);
  assert(gun.ready(25, 0));
  assert.equal(gun.fire(25, 0, veteran, centre).amount, 100);
  assert.equal(gun.focus, 0);
  advance(gun, 1, 25, 2.3);
  assert.equal(gun.focus, 0);
  assert.equal(gun.fire(25, 0, veteran, centre).amount, 85);
  advance(gun, 1, 25);
  advance(gun, dt, null);
  assert.equal(gun.focus, 0);
});

test("a switch takes time, resists threshold chatter and does not refill either magazine", () => {
  for (const [op, d, middle, back] of [
    [2, 4, 8, 18],
    [3, 16, 11, 4],
  ]) {
    const gun = new BotWeapons(op);
    gun.ammo[0]--;
    advance(gun, 0.3, d);
    assert.equal(gun.slot, 1);
    assert(!gun.ready(d, 0));
    advance(gun, 0.25, d);
    assert(gun.ready(d, 0));
    assert.equal(gun.held, roster[op].secondary);
    gun.fire(d, 0, veteran, centre);
    advance(gun, 1, middle);
    assert.equal(gun.slot, 1);
    advance(gun, 0.55, back);
    assert.equal(gun.slot, 0);
    assert.deepEqual(gun.ammo, [
      roster[op].mag - 1,
      roster[op].secondary.mag - 1,
    ]);
  }
});

test("dry primary draws a loaded sidearm, then reloads the stowed rifle when safe", () => {
  const gun = new BotWeapons(0);
  gun.ammo[0] = 0;
  advance(gun, 0.5, 10);
  assert.equal(gun.held, roster[0].secondary);
  assert(gun.ready(10, 0));
  advance(gun, 1.6);
  assert.equal(gun.slot, 0);
  assert(gun.loading > 0 && !gun.ready(10, 0));
  assert.equal(gun.ammo[0], 0);
  advance(gun, reloadDuration(roster[0]));
  assert.equal(gun.ammo[0], 30);
  assert.equal(gun.reserve[0], 120);
});

test("Flint seats an actual shell before interrupting an empty reload", () => {
  const gun = new BotWeapons(3);
  gun.ammo = [0, 0];
  advance(gun, 0.2, 3);
  assert(!gun.ready(3, 0));
  advance(gun, 0.2, 3);
  assert.equal(gun.ammo[0], 1);
  assert.equal(gun.reserve[0], 29);
  assert(!gun.ready(3, 0));
  advance(gun, 0.15, 3);
  assert(gun.ready(3, 0));
});

test("an unobstructed 36 m lane allows counterfire after sight and reaction, never through cover", () => {
  const { a, b, tick } = duel(6, { x: -17.3, z: 10, yaw: 1.34 }, blocks);
  Object.assign(b.p, { x: 18.2, z: 18 });
  assert(clearPath(a.p, b.p, blocks));
  let fired;
  for (let n = 1; n < 70; n++) {
    const step = tick();
    if (step.action) {
      fired = n * dt;
      break;
    }
  }
  assert(fired >= veteran.reaction && fired < 1);
  const blocked = duel(6, {}, [{ x: 0, z: 9, w: 9, d: 0.05, h: 3 }]);
  blocked.b.p.z = 36;
  for (let i = 0; i < 45; i++) assert(!blocked.tick().action);
});

test("a rear near miss breaks tunnel vision, with a delay, without revealing the shooter", () => {
  function run(hidden) {
    const { a, b, actors, tick } = duel(1);
    for (let i = 0; i < 14; i++) tick();
    const c = {
      idx: 7,
      team: 2,
      hp: 100,
      p: { id: 7, x: a.p.x + 0.65, z: -18, eye: 1.65 },
    };
    actors.push(c);
    passingShot(c, actors, [], 0, 0, 1);
    c.p.x = hidden;
    const path = [];
    for (let i = 0; i < 30; i++) {
      const { plan, action, target } = tick();
      if (i < 5) assert.equal(target, b);
      if (i >= 15) assert(!action);
      path.push([a.p.x, a.p.z, a.yaw, plan.alerted]);
    }
    assert(path.some((x) => x[3]));
    assert(Math.abs(a.yaw) > 1);
    return path.slice(0, 20);
  }
  assert.deepEqual(run(-2), run(2));
});

test("rounds stopped before the listener, passing overhead, or behind a wall carry no alert", () => {
  const { a, b, actors, tick } = duel(1);
  b.p.z = -15;
  passingShot(b, actors, [], 0, 0, 1, 7);
  passingShot(b, actors, [], 0, 0.7, 0.71);
  passingShot(b, actors, [], 0, 0, -1);
  passingShot(b, actors, [{ x: 0, z: -7, w: 2, d: 0.15, h: 3 }], 0, 0, 1);
  for (let n = 0; n < 25; n++) assert(!tick().plan.alerted);
  assert.equal(a.target, null);
});

test("Flint closes on a distracted target without firing or drawing a pistol mid-sprint", () => {
  const { a, b, tick } = duel(0);
  b.p.z = 16;
  b.yaw = 0;
  for (let n = 0; n < 45; n++) {
    const { action, plan } = tick();
    assert(plan.rush && !action);
    assert.equal(a.arsenal.slot, 0);
  }
  b.yaw = Math.PI;
  assert(!tick().plan.rush);
});

test("a visible opponent aiming down the lane can outrank a closer distracted opponent", () => {
  const { a, b, actors, tick } = duel(1);
  b.p.z = 15;
  const c = {
    idx: 5,
    team: 2,
    hp: 1,
    yaw: 0,
    p: { id: 5, x: 2, z: 8, eye: 1.6 },
  };
  actors.push(c);
  assert.equal(tick().target, b);
  c.hp = 100;
  b.hp = 1;
  a.nextLook = 0;
  assert.equal(tick().target, b);
});

test("shot feedback starts regeneration only after four uninterrupted seconds and caps at operator HP", () => {
  const { a, b, actors, tick } = duel(3);
  a.hp -= damage(b, a, 42, 0);
  actors.pop();
  for (let n = 0; n < 230; n++) tick();
  assert.equal(a.hp, 68);
  for (let n = 0; n < 20; n++) tick();
  assert(a.hp > 68 && a.hp < 75);
  for (let n = 0; n < 200; n++) tick();
  assert.equal(a.hp, 110);
});
