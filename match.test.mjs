import test from "node:test";
import assert from "node:assert/strict";
import {
  spawn,
  footstep,
  hardpoint,
  clearPath,
  orders,
  resetBot,
  runBot,
} from "./match.js";
import { simulate } from "./tools/simulate.mjs";
import { makeBrain } from "./bots.js";
test("point scoring pauses on a contest and splits a rotation exactly", () => {
  const game = hardpoint();
  const blue = { team: 0, p: game.zone, hp: 1 },
    red = { team: 1, p: game.zone, hp: 1 };
  game.tick(58, [red, blue]);
  assert.equal(game.owner, 2);
  red.hp = 0;
  game.tick(3, [blue, red]);
  assert.deepEqual(game.scores, [2, 0]);
  assert.equal(game.remaining, 59);
  assert.equal(game.owner, -1);
  game.tick(300, []);
  assert.equal(game.seconds, 300);
  assert.equal(game.index, 4);
});
test("score limit ends the match even on a long tick", () => {
  const game = hardpoint();
  for (let i = 0; i < 3; i++) game.tick(60, [{ team: 1, p: game.zone, hp: 1 }]);
  assert.equal(game.score(1), 150);
  assert.equal(game.seconds, 150);
  assert(game.finished);
});
test("orders persist until rotation, with separate slots", () => {
  const game = hardpoint(),
    open = () => true;
  const actors = [0, 1, 2].map((slot) => ({
    p: { x: 4, z: 1 },
    hp: 100,
    team: 0,
    slot,
    brain: {},
  }));
  orders(game, actors, open);
  const first = actors[0].order;
  assert.notEqual(first.x, actors[1].order.x);
  orders(game, actors, open);
  assert.equal(first, actors[0].order);
  game.tick(60, actors);
  orders(game, actors, open);
  assert.notEqual(first, actors[0].order);
});
test("thin geometry blocks sight and the bot ignores teammates", () => {
  const world = {
    open: () => true,
    blocks: [{ x: 0, z: 5, w: 2, d: 0.01, h: 2 }],
  };
  const bot = { idx: 0, team: 0, p: { id: 0 } };
  resetBot(bot, { x: 0, z: -2 }, world.open, () => 0.5);
  const ally = { team: 0, p: { x: 0, z: 1 }, hp: 1 },
    enemy = { team: 1, p: { x: 0, z: 8 }, hp: 1 };
  const tick = () =>
    runBot(bot, [bot, ally, enemy], world, 0.05, {
      reaction: 0.6,
      rate: 1,
      accuracy: 1,
    });
  assert(!clearPath(bot.p, enemy.p, world.blocks));
  assert.equal(tick().target, null);
  world.blocks = [];
  tick();
  assert.equal(tick().target, enemy);
});
test("brief interruptions preserve awareness but switching actors resets reaction", () => {
  const brain = makeBrain(
    1,
    { x: 0, z: 0 },
    () => true,
    () => 0.72,
  );
  const tick = (clear, id = 1) =>
    brain.steer({ x: 0, z: 0 }, 0, { id, x: 0, z: 10 }, clear, false, 0.05, {
      reaction: 0.6,
    });
  for (let i = 0; i < 35; i++) tick(true);
  assert.equal(tick(false).canAct, false);
  const seen = tick(true);
  assert(seen.canAct);
  assert(Math.abs(seen.vx) > 0.1);
  assert(!tick(true, 2).canAct);
});
test("seeded Sector 07 match is repeatable and every bot reaches a point", () => {
  const run = simulate(7);
  assert.deepEqual(run, simulate(7));
  assert(run.participation.every((t) => t > 0));
  assert(run.worstStall < 2);
  assert(run.respawns > 0 && run.contested > 0);
});
import { resetStats, damage, standings } from "./standings.js";
test("standings count effective damage, assists, streaks and reset on replay", () => {
  const actors = [-1, 0, 1].map((idx) => ({
    idx,
    hp: 100,
    team: +(idx === 1),
  }));
  resetStats(actors, "Rook");
  const [player, ally, bot] = actors;
  const hit = (a, b, n, t) => {
    b.hp -= damage(a, b, n, t);
  };
  hit(player, ally, 80, 1);
  assert.equal(ally.hp, 100);
  hit(player, bot, 40, 2);
  hit(ally, bot, 80, 3);
  hit(player, bot, 10, 4);
  assert.equal(player.stats.assists, 1);
  assert.equal(player.stats.damage, 40);
  assert.equal(ally.stats.damage, 60);
  assert.equal(ally.stats.best, 1);
  assert.equal(bot.stats.deaths, 1);
  bot.hp = 100;
  hit(ally, bot, 40, 6);
  hit(player, bot, 100, 13);
  assert.equal(ally.stats.assists, 0);
  assert.equal(player.stats.kills, 1);
  assert.match(standings(actors, hardpoint(), 64, 4, 2, 0, true), /50%/);
  resetStats(actors, "Flux");
  assert.equal(player.stats.damage, 0);
  assert.equal(bot.stats.deaths, 0);
});

test("respawns preserve personality while clearing old observations", () => {
  const bot = { idx: 2, p: {}, lives: 0 };
  const open = () => true;
  resetBot(bot, spawn(0, 2), open, () => 0.2);
  const identity = bot.brain.personality;
  bot.brain.report(3, 4);
  bot.lives++;
  resetBot(bot, spawn(0, 2, 1), open, () => 0.9);
  assert.equal(bot.brain.personality, identity);
  assert.equal(
    bot.brain.steer(bot.p, 0, bot.p, false, false, 0.1, { reaction: 0.6 })
      .source,
    null,
  );
});

test("only a spare teammate rotates early, and the assignment survives movement", () => {
  const game = hardpoint(),
    open = () => true;
  const actors = [0, 1, 2].map((slot) => ({
    slot,
    brain: {},
    team: 0,
    hp: 100,
    p: { x: slot * -5, z: 0 },
  }));
  game.tick(58, actors);
  orders(game, actors, open);
  assert.deepEqual(
    actors.map((a) => a.order.early),
    [false, false, true],
  );
  actors[1].p.x = -13;
  orders(game, actors, open);
  assert(actors[2].order.early);
  game.tick(2, actors);
  orders(game, actors, open);
  assert(actors.every((a) => !a.order.early));
});

test("footfalls respect team, pace, crouching and walls", () => {
  const heard = [];
  const human = { team: 0, p: { x: 0, z: 0 } };
  const bot = {
    team: 1,
    hp: 100,
    p: { x: 0, z: 9 },
    brain: { hear: (...args) => heard.push(args) },
  };
  const actors = [human, bot, { ...bot, team: 0 }];
  footstep(human, actors, [], 0);
  footstep(human, actors, [], 1, true);
  footstep(human, actors, [{ x: 0, z: 5, w: 2, d: 0.1, h: 2 }], 1);
  assert.equal(heard.length, 0);
  footstep(human, actors, [], 1);
  assert.deepEqual(heard, [[0, 0, 9, true]]);
});
