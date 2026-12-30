import assert from "node:assert/strict";
import test from "node:test";
import { difficulty } from "../multiplayer/rules.js";
import { blocks } from "../multiplayer/simulation.js";
import { makePosts } from "../src/game/bot-posts.js";
import {
  clearPath,
  freeForAll,
  gunshot,
  orders,
  radarShot,
  resetBot,
  runBot,
  sightLines,
  traversable,
} from "../src/game/match.js";

const dt = 1 / 60;
const random = () => 0.45;
const start = { x: 0, z: 0 };
const wall = { x: -2.7, z: 9, w: 1.65, d: 5, h: 3 };

test("the faster route visibility query agrees with combat at every angle and height", () => {
  const clear = sightLines(blocks);
  for (const [x, z, eye] of [
    [16.1, 20.2, 1.43],
    [24.9, -15.3, 1.65],
    [-12, 3, 0.7],
    [0, 0, 2.4],
  ]) {
    const q = { x, z, eye };
    const toward = clear.toward(q);
    for (let i = 0; i < 256; i++) {
      const angle = (i * Math.PI) / 128;
      for (const d of [1, 5, 15, 29, 48]) {
        const p = {
          x: x + d * Math.cos(angle),
          z: z + d * Math.sin(angle),
          eye: i % 2 ? 1.43 : 1.65,
        };
        assert.equal(toward(p), clearPath(p, q, blocks));
      }
    }
  }
});

function lane(idx, blocks = [wall]) {
  const world = {
    blocks,
    open: (x, z, r, h) => traversable(blocks, x, z, r, h),
  };
  const bot = { idx, team: 0, slot: 0, p: { id: idx, eye: 1.43 }, lives: 0 };
  const enemy = {
    idx: -1,
    team: 1,
    hp: 110,
    p: { id: -1, x: 0, z: 20, eye: 1.65 },
    yaw: Math.PI,
  };
  const actors = [bot, enemy];
  resetBot(bot, start, world.open, random);
  bot.yaw = 0;
  return {
    bot,
    enemy,
    actors,
    world,
    respawn() {
      bot.lives++;
      bot.death = 3;
      resetBot(bot, start, world.open, random);
    },
    learn() {
      radarShot(enemy, actors);
      bot.brain.history.time += 3.5;
      radarShot(enemy, actors);
    },
    tick() {
      return runBot(bot, actors, world, dt, difficulty[2], random);
    },
  };
}

test("a shot blip has a local rotating footprint, independent of muffled audio", () => {
  const events = [];
  const brain = {
    ping: (...args) => events.push(args),
    hear: () => assert.fail("muffled"),
  };
  const enemy = { p: { x: 0, z: 20 }, team: 1 };
  const bot = { team: 0, hp: 100, brain, p: start, yaw: 0 };
  const actors = [enemy, bot, { ...bot, team: 1 }, { ...bot, hp: 0 }];
  const blocks = [{ ...wall, x: 0 }];
  gunshot(enemy, actors, blocks);
  assert.deepEqual(events, [[0, 20]]);
  enemy.p.z = 28;
  gunshot(enemy, actors, blocks);
  assert.equal(events.length, 1);
  bot.yaw = Math.PI / 4;
  gunshot(enemy, actors, blocks);
  assert.deepEqual(events[1], [0, 28]);
  enemy.p.z = 35;
  gunshot(enemy, actors, blocks);
  assert.equal(events.length, 2);
});

test("one burst and scattered shots are weak evidence, repeated fire matures after a delay", () => {
  const h = { time: 0 };
  const posts = makePosts(h, () => true, 0.9);
  for (let i = 0; i < 12; i++) {
    h.time += 0.09;
    posts.ping(1, 15);
  }
  h.time = 4;
  assert(!posts.best(start));
  posts.ping(1, 15);
  assert(!posts.best(start));
  h.time++;
  const q = posts.best(start);
  assert(q && q.id == null && q.x !== 1);
  for (let i = 0; i < 24; i++) {
    h.time += 0.25;
    posts.ping(i - 12, -12);
  }
  assert(h.posts.length <= 8);
  assert.equal(posts.best(start), q);
  h.time = 27;
  assert(!posts.best(start, true));
});

test("firsthand contact leaves a longer lane warning but no stale pursuit or identity tracking", () => {
  const h = { time: 0 };
  const posts = makePosts(h, () => true, 0.9);
  posts.ping(0, 20);
  h.time = 4;
  const sight = { id: -1, x: 0, z: 20, bearing: 0 };
  posts.fought(sight);
  h.time = 5;
  assert(posts.best(start));
  assert(posts.lanes(start).some((q) => q.weight > 0 && q.z < 14));
  sight.x = 15;
  assert.equal(posts.best(start).x, 0);
  h.time = 40;
  assert(!posts.best(start));
  assert(posts.best(start, true));
  posts.sighting(sight, false);
  assert(!posts.best(start, true));
});

test("a flood of anonymous fire cannot erase a recent duel before the second encounter", () => {
  const h = { time: 0 };
  const posts = makePosts(h, () => true, 0.9);
  const sight = { id: 0, x: 0.1, z: 15, bearing: 0 };
  posts.fought(sight);
  for (let i = 0; i < 12; i++) {
    h.time += 0.25;
    posts.ping(-18 + 3 * i, -10);
  }
  assert.equal(h.posts.length, 8);
  posts.fought(sight);
  h.time++;
  assert.equal(posts.best(start)?.id, 0);
  posts.forget(0);
  assert(!posts.best(start, true));
});

test("a visible firing lane can still be checked when a closer one is behind a wall", () => {
  const h = { time: 0 };
  const posts = makePosts(h, () => true, 0.9);
  for (const time of [0, 4]) {
    h.time = time;
    posts.ping(0, 6);
    posts.ping(15, 6);
  }
  h.time = 5;
  assert.equal(posts.best(start).x, 0);
  assert.equal(posts.best(start, true, (_, q) => q.x > 10).x, 15);
});

test("clearing a seat or confirming a kill cancels the response, including after respawn", () => {
  for (const end of ["confirmed", "replaced"]) {
    const { bot, enemy, learn, respawn, tick } = lane(0);
    learn();
    bot.brain.history.time++;
    const { plan } = tick();
    assert(plan.seen && plan.camp);
    bot.brain[end](enemy.idx);
    enemy.hp = 0;
    respawn();
    assert(!tick().plan.camp);
    assert.equal(bot.brain.history.posts.length, 0);
  }
});

test("a remembered position cannot reveal movement or authorize a shot through cover", () => {
  function trace(hiddenX) {
    const { bot, enemy, learn, respawn, tick } = lane(0, [
      { ...wall, x: 0, w: 5 },
    ]);
    learn();
    respawn();
    enemy.p.x = hiddenX;
    const path = [];
    for (let n = 0; n < 45; n++) {
      const { plan, action, target } = tick();
      assert(!action && !target && !plan.seen && !plan.canAct);
      path.push([plan.heading, plan.vx, plan.vz, plan.watch]);
    }
    assert.equal(bot.brain.history.posts[0].id, undefined);
    assert(path.some(([, , , watch]) => watch));
    return path;
  }
  assert.deepEqual(trace(-7), trace(7));
});

test("an unreachable blip cannot make a bot stare through a solid divider", () => {
  const { bot, learn, respawn, tick } = lane(0, [{ ...wall, x: 0, w: 40 }]);
  learn();
  respawn();
  for (let i = 0; i < 60; i++) {
    const { plan, action } = tick();
    assert(!action && !plan.seen && !plan.camp);
    assert(Number.isFinite(plan.heading));
  }
  assert(Math.hypot(bot.p.x, bot.p.z) > 1);
});

test("a lone defender checks an old angle without leaving the objective", () => {
  const { bot, enemy, learn, respawn, tick } = lane(0);
  learn();
  respawn();
  enemy.hp = 0;
  bot.order = {
    ...start,
    zone: start,
    anchor: true,
    roam: 0,
    radius: 3,
    look: 0,
  };
  let checked = false;
  for (let n = 0; n < 180; n++) {
    const { plan, action } = tick();
    if (plan.read === "camp") checked = true;
    assert(!action && !plan.approach);
    assert.equal(plan.intent, "occupy");
    assert.equal(Math.hypot(bot.p.x, bot.p.z), 0);
  }
  assert(checked);
  assert.equal(bot.brain.history.posts.length, 0);
});

test("both Flint styles use the far side of cover and reach full shotgun range", () => {
  for (const idx of [0, 7]) {
    const { bot, enemy, world, learn, respawn, tick } = lane(idx);
    learn();
    respawn();
    let hidden = 0,
      wide = false,
      close = false;
    for (let n = 0; n < 260; n++) {
      const { plan, action } = tick();
      const p = bot.p;
      assert(world.open(p.x, p.z, 0.38));
      if (!clearPath(p, enemy.p, world.blocks)) {
        hidden++;
        assert(!action);
      }
      if (p.x < wall.x - wall.w && p.z > wall.z) wide = true;
      if (action) {
        assert(plan.seen && wide && hidden > 60);
        assert.equal(bot.arsenal.slot, 0);
        if (Math.hypot(p.x, p.z - 20) <= 5) {
          close = true;
          break;
        }
      }
    }
    assert(close);
  }
});

test("Flux closes to SMG range while Rook and Vale keep a firing lane", () => {
  for (const idx of [1, 2, 3]) {
    const { bot, learn, respawn, tick } = lane(idx);
    learn();
    respawn();
    let first;
    for (let n = 0; n < 240 && !first; n++)
      if (tick().action) first = Math.hypot(bot.p.x, bot.p.z - 20);
    assert.equal(bot.arsenal.slot, 0);
    assert(idx === 2 ? first <= 8 : first > 14);
  }
});

test("Flint uses his own shield to advance but can still draw in an open long lane", () => {
  const { bot, enemy, actors, world, tick } = lane(0, []);
  const game = freeForAll();
  bot.protectedUntil = 2.5;
  enemy.p.z = 23;
  for (let n = 0; n < 45; n++) {
    game.tick(dt, actors);
    orders(game, actors, world.open);
    assert(!tick().action);
    assert(!bot.arsenal.slot && !bot.arsenal.swap);
  }
  assert(bot.p.z > 3);
  bot.protectedUntil = 0;
  orders(game, actors, world.open);
  for (let n = 0; n < 18; n++) tick();
  assert.equal(bot.arsenal.slot, 1);
});

test("Flint and Flux sprint to the point, then recover before entering it", () => {
  for (const idx of [0, 2, 1, 3]) {
    const { bot, enemy, tick } = lane(idx, []);
    enemy.hp = 0;
    bot.order = {
      x: 0,
      z: 16,
      zone: { x: 0, z: 16, radius: 3.25 },
      radius: 2,
      urgency: 1,
      roam: 0,
      look: 0,
    };
    const short = idx === 0 || idx === 2;
    let fastest = 0;
    for (let n = 0; n < 320 && bot.p.z < 14; n++) {
      const { plan } = tick();
      assert.equal(plan.intent, "contest");
      fastest = Math.max(fastest, Math.hypot(plan.vx, plan.vz));
    }
    assert.equal(fastest > 5.5, short);
    assert(bot.p.z >= 14);
    assert.equal(bot.arsenal.recover, 0);
  }
});
