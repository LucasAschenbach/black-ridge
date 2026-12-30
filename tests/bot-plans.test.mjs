import test from "node:test";
import assert from "node:assert/strict";
import { makeBrain } from "../src/game/bots.js";
import { makeField } from "../src/game/navigation.js";
import {
  clearPath,
  hardpoint,
  orders,
  resetBot,
  runBot,
  traversable,
} from "../src/game/match.js";
import { difficulty } from "../multiplayer/rules.js";
import { Simulation, open as sectorOpen } from "../multiplayer/simulation.js";

const dt = 1 / 60;
const random = () => 0.5;
const start = { x: 0, z: 0 };
const wall = { x: -1.6, z: 2.4, w: 0.85, d: 0.45, h: 2.4 };
const rules = difficulty[1];
const blocks = [wall];
const open = (x, z, r) => traversable(blocks, x, z, r);
const clear = (a, b) => clearPath(a, b, blocks);

function duel(idx, scenery = blocks) {
  const bot = { idx, team: 0, slot: 0, p: { id: idx, eye: 1.43 } };
  const enemy = {
    idx: -1,
    team: 1,
    hp: 100,
    p: { id: -1, x: 0, z: 10, eye: 1.65 },
  };
  const world = {
    blocks: scenery,
    open: (x, z, r) => traversable(scenery, x, z, r),
  };
  resetBot(bot, start, world.open, random);
  bot.yaw = 0;
  function tick() {
    const result = runBot(bot, [bot, enemy], world, dt, rules, random);
    assert(world.open(bot.p.x, bot.p.z, 0.38));
    if (result.action) {
      assert(result.plan.seen);
      assert(clearPath(bot.p, enemy.p, scenery));
    }
    return result;
  }
  return { bot, enemy, tick };
}

test("both squad layouts mix four recognizable styles and keep them on respawn", () => {
  const sim = new Simulation(undefined, random);
  const styles = sim.actors.map((a) => a.brain.personality.style);
  assert.deepEqual(
    Object.fromEntries(sim.actors.map((a) => [a.stats.name, styles[a.idx]])),
    {
      Kestrel: "Hunter",
      Haze: "Trickster",
      Sable: "Flanker",
      Reed: "Sentry",
      Atlas: "Trickster",
      Knox: "Hunter",
      Echo: "Sentry",
      Lynx: "Flanker",
    },
  );
  for (const ids of [
    [0, 1, 2, 3],
    [0, 2, 4, 6],
    [1, 3, 5, 7],
  ])
    assert.deepEqual(ids.map((i) => styles[i]).sort(), [
      "Flanker",
      "Hunter",
      "Sentry",
      "Trickster",
    ]);
  const hunter = sim.actors[0];
  const profile = hunter.brain.personality;
  hunter.round = 1;
  sim.deploy(hunter);
  assert.equal(hunter.brain.personality, profile);
});

test("Trickster fires before withdrawing, waits in cover and peeks if ignored", () => {
  const { bot, enemy, tick } = duel(1);
  const phases = [];
  let firstShot,
    wait = 0,
    reply = false;
  for (let t = 0; t < 340; t++) {
    const { plan, action } = tick();
    if (action) firstShot ??= t;
    if (plan.intent === "bait") {
      assert(firstShot < t);
      if (phases.at(-1) !== plan.mode) phases.push(plan.mode);
      if (plan.mode === "ambush") {
        assert(!clear(bot.p, enemy.p));
        assert(!plan.canAct && !action);
        wait += dt;
      }
    } else if (action && wait > 0) reply = true;
  }
  assert.deepEqual(phases, ["withdraw", "ambush", "peek"]);
  assert(wait > 1 && wait < 4);
  assert(reply, "re-engages after peeking");
});

test("following a feint triggers an ambush with normal reaction and line-of-sight checks", () => {
  const { enemy, tick } = duel(1);
  let waiting = false,
    noticed,
    fired;
  for (let t = 0; t < 250; t++) {
    if (waiting) enemy.p.z = Math.max(0, enemy.p.z - 0.08);
    const { plan, action } = tick();
    if (plan.mode === "ambush") waiting = true;
    if (!waiting) continue;
    assert.notEqual(plan.mode, "peek");
    if (plan.seen) noticed ??= t;
    if (action) {
      fired = t;
      break;
    }
  }
  assert(fired > noticed + 5);
});

test("Trickster will not pretend to hide on an empty field", () => {
  const { tick } = duel(1, []);
  for (let t = 0; t < 270; t++) assert.notEqual(tick().plan.intent, "bait");
});

test("Flanker rounds the wall and re-engages from a second lane", () => {
  const { bot, tick } = duel(2);
  let crossed = false,
    outOfSight = false,
    returned = false;
  for (let i = 0; i < 180; i++) {
    const { plan, action } = tick();
    if (plan.mode === "cross") crossed = true;
    if (crossed && !plan.seen) outOfSight = true;
    if (outOfSight && action && plan.mode === "intercept") {
      returned = true;
      assert(bot.p.x < wall.x - wall.w && bot.p.z > wall.z);
    }
  }
  assert(returned);
});

test("a Hunter breaks a direct pursuit to cross behind cover against a held angle", () => {
  const screen = { ...wall, x: -1.5, z: 5 };
  const { bot, enemy, tick } = duel(0, [screen]);
  enemy.p.z = 16;
  enemy.yaw = Math.PI;
  let pressed = false,
    crossed = false,
    hidden = false;
  for (let i = 0; i < 180; i++) {
    const { plan, action } = tick();
    if (plan.mode === "press") pressed = true;
    if (plan.mode === "cross") {
      assert(pressed && i * dt >= 0.48);
      assert.equal(plan.read, "hold");
      assert(!clearPath(plan.destination, enemy.p, [screen]));
      crossed = true;
    }
    if (crossed && !clearPath(bot.p, enemy.p, [screen])) {
      assert(!action);
      hidden = true;
    }
    if (hidden && action && plan.mode === "intercept") {
      assert(bot.p.x < screen.x - screen.w);
      return;
    }
  }
  assert.fail("Hunter did not re-engage from the far side of the screen");
});

test("a moving target or missing cover cannot trigger a held-angle crossing", () => {
  for (const moving of [true, false]) {
    const { enemy, tick } = duel(0, moving ? [{ ...wall, x: -1.5, z: 5 }] : []);
    enemy.yaw = Math.PI;
    for (let i = 0; i < 55; i++) {
      enemy.p.z = 16 + (moving ? i * 0.075 : 0);
      assert.notEqual(tick().plan.read, "hold");
    }
  }
});

// Inject only the observations that the actor could have made. Different
// hidden positions must have no effect on a pursuit, even on a later leg.
function step(ai, p, q, seen, order = null, dt = 0.05) {
  return ai.steer(
    p,
    0,
    q,
    seen,
    false,
    dt,
    rules,
    null,
    order,
    undefined,
    100,
    clear,
  );
}
test("hunts survive reacquisition, check one exit from observed motion and time out", () => {
  const trail = (hiddenX) => {
    const ai = makeBrain(0, start, open, random);
    const visible = { id: -1, x: 0, z: 10 };
    const hidden = { id: -1, x: hiddenX, z: -13 };
    const p = { ...start };
    function advance(q, seen) {
      const plan = step(ai, p, q, seen);
      p.x += plan.vx * 0.05;
      p.z += plan.vz * 0.05;
      return plan;
    }
    for (let i = 0; i < 10; i++) advance(visible, true);
    const first = advance(hidden, false);
    assert.equal(first.mode, "pursue");
    const next = advance(visible, true);
    assert.equal(next.mode, "press");
    assert(next.planTime > first.planTime);
    for (let i = 0; i < 8; i++) advance({ ...visible, x: i * 0.2 }, true);
    const path = Array.from({ length: 135 }, () => advance(hidden, false));
    assert(path.every((p) => !p.canAct && !p.seen));
    const exit = path.find((p) => p.mode === "cutoff");
    assert(exit?.destination.x > 4);
    assert(path.some((p) => p.mode === "sweep"));
    const cleared = path.filter((p) => p.mode === "sweep").at(-1);
    assert.equal(cleared.source, null);
    assert(
      !path
        .slice(path.lastIndexOf(cleared) + 1)
        .some((p) => p.mode === "investigate"),
    );
    assert.notEqual(path.at(-1).intent, "hunt");
    return path;
  };
  assert.deepEqual(trail(-15), trail(15));
});

test("a brief diversion does not lose the trail or extend a Hunter's original deadline", () => {
  const ai = makeBrain(0, start, open, random);
  const prey = { id: 1, x: 0, z: 10 },
    threat = { id: 5, x: 1, z: 3 };
  const p = { ...start };
  function tick(q, seen = true) {
    const plan = step(ai, p, q, seen);
    p.x += plan.vx * 0.05;
    p.z += plan.vz * 0.05;
    return plan;
  }
  for (let i = 0; i < 10; i++) tick(prey);
  const before = tick(prey, false);
  assert.equal(before.mode, "pursue");
  assert.notEqual(tick(threat).intent, "hunt");
  assert.equal(ai.outcome().reason, "threat");
  assert(ai.outcome().paused);
  ai.confirmed(threat.id);
  const resume = tick(threat, false);
  assert.equal(resume.mode, "pursue");
  assert.equal(ai.outcome(), undefined);
  assert.deepEqual(resume.destination, before.destination);
  assert(resume.planTime > before.planTime);
  // The same target can break sight multiple times before time runs out.
  const follow = () => tick({ id: prey.id, x: p.x, z: p.z + 8 });
  for (let i = 0; i < 180; i++) follow();
  assert.equal(follow().intent, "hunt");
  for (let i = 0; i < 12; i++) follow();
  assert.notEqual(follow().intent, "hunt");
});

test("a Sentry takes over the post until a Hunter becomes the sole defender", () => {
  const game = hardpoint();
  const bots = [0, 6].map((idx, slot) => ({
    idx,
    slot,
    team: 0,
    p: { id: idx },
  }));
  for (const a of bots) resetBot(a, start, open, random);
  const [hunter, sentry] = bots;
  function tick() {
    game.tick(dt, bots);
    orders(game, bots, open);
  }
  tick();
  tick();
  assert(sentry.order.anchor && !sentry.order.roam);
  assert(!hunter.order.anchor && hunter.order.roam > 10);
  const target = { id: 1, x: 0, z: 8 };
  for (let i = 0; i < 9; i++)
    step(hunter.brain, hunter.p, target, true, hunter.order);
  assert.equal(
    step(hunter.brain, hunter.p, target, false, hunter.order).intent,
    "hunt",
  );
  sentry.hp = 0;
  tick();
  assert(hunter.order.anchor && !hunter.order.roam);
  assert.notEqual(
    step(hunter.brain, hunter.p, target, false, hunter.order).intent,
    "hunt",
  );
});

test("a confirmed kill, an urgent rotation or a sole defense ends a hunt immediately", () => {
  for (const reason of ["kill", "urgent", "anchor", "early"]) {
    const ai = makeBrain(0, start, open, random);
    const q = { id: -1, x: 0, z: 10 };
    for (let i = 0; i < 10; i++) step(ai, start, q, true);
    assert.equal(step(ai, start, q, false).intent, "hunt");
    const order = {
      x: 0,
      z: 0,
      radius: 2,
      look: 0,
      zone: { x: 0, z: 0, radius: 3.25 },
      roam: 0,
      [reason]: true,
    };
    if (reason === "kill") ai.confirmed(-1);
    const after = step(ai, start, q, false, reason === "kill" ? null : order);
    assert.notEqual(after.intent, "hunt");
    assert.equal(ai.outcome().reason, reason === "kill" ? "kill" : "objective");
    if (reason === "kill") assert.equal(after.source, null);
    else assert.deepEqual(after.destination, start);
  }
});

test("a Sentry remembers a busy lane across lives but never an exact hidden target", () => {
  const bot = { p: { id: 3 }, idx: 3, lives: 0 };
  resetBot(bot, start, open, random);
  const q = { id: 1, x: 0.5, z: 10 };
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 20; j++) step(bot.brain, start, q, true);
    bot.brain.confirmed(1);
    for (let j = 0; j < 65; j++) step(bot.brain, start, q, false);
  }
  bot.lives++;
  resetBot(bot, start, open, random);
  const watch = step(bot.brain, start, q, false);
  assert.equal(watch.intent, "watch");
  assert.equal(watch.source, null);
  assert.deepEqual(watch.watch, { x: 0, z: 9 });
  assert(!watch.canAct);
  assert.equal(step(bot.brain, start, q, false, null, 50).mode, "patrol");
  bot.lives = 0;
  resetBot(bot, start, open, random);
  assert.equal(bot.brain.history.lanes.length, 0);
});

test("two observed retreats change a Trickster's response, independently for each opponent", () => {
  function action(retreats, id) {
    const ai = makeBrain(1, start, open, random);
    for (let n = 0; n < retreats; n++) {
      for (let j = 0; j < 18; j++)
        step(ai, start, { id: 5, x: 0, z: 7 + j * 0.18 }, true);
      ai.confirmed(5);
      for (let j = 0; j < 65; j++) step(ai, start, start, false);
    }
    const q = { id, x: 0, z: 10 };
    for (let j = 0; j < 14; j++) step(ai, start, q, true);
    for (let shot = 0; shot < 3; shot++) ai.fired();
    const plan = step(ai, start, q, true);
    return [plan.intent, plan.read];
  }
  assert.deepEqual(action(1, 5), ["bait", undefined]);
  assert.deepEqual(action(2, 5), ["flank", "retreat"]);
  assert.deepEqual(action(2, 6), ["bait", undefined]);
});

test("a multiplayer seat replacement discards the departing player's tendencies", () => {
  const sim = new Simulation(undefined, random);
  const bot = sim.actors[0],
    rival = sim.actors[1];
  for (let i = 0; i < 15; i++)
    step(bot.brain, start, { id: 1, x: 0, z: 12 - i * 0.18 }, true);
  assert(bot.brain.history.reads.has(1));
  sim.replace(rival, 0);
  assert(!bot.brain.history.reads.has(1));
  assert(!bot.brain.focus(1));
  assert.equal(step(bot.brain, start, start, false).source, null);
});

test("a strafe into a narrow gap can return to a walkable route without clipping cover", () => {
  const field = makeField(sectorOpen);
  field.refresh(0, 0);
  // Recorded stalls next to the post, crates and barriers in Sector 07.
  for (const [x, z] of [
    [10.52, 15],
    [2.86, -12.05],
    [19.71, -15.5],
    [6.7, 10.72],
  ]) {
    assert(sectorOpen(x, z, 0.38));
    const next = field.path(x, z);
    assert(field.reachable(next.x, next.z));
    assert(Math.hypot(next.x - x, next.z - z) <= 2);
    for (let i = 1; i <= 40; i++)
      assert(
        sectorOpen(
          x + ((next.x - x) * i) / 40,
          z + ((next.z - z) * i) / 40,
          0.38,
        ),
      );
  }
});

test("a radio call can prompt a flank, but cannot authorize a shot", () => {
  const ai = makeBrain(2, start, open, random);
  ai.report(0, 10, 0.3);
  const hidden = { id: 5, x: 4, z: 9 };
  for (let i = 0; i < 5; i++)
    assert.equal(step(ai, start, hidden, false).source, null);
  const plan = step(ai, start, hidden, false);
  assert.equal(plan.intent, "flank");
  assert.equal(plan.source, "report");
  assert.deepEqual(plan.watch, { x: 0, z: 10 });
  assert(!plan.canAct && !plan.seen);
});
