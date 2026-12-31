import test from "node:test";
import assert from "node:assert/strict";
import {
  spawn,
  footstep,
  gunshot,
  zones,
  hardpoint,
  domination,
  teamDeathmatch,
  freeForAll,
  clearPath,
  orders,
  resetBot,
  runBot,
} from "../src/game/match.js";
import { simulate, world as sector } from "../tools/simulate.mjs";
import { makeBrain } from "../src/game/bots.js";
test("lift cab clearance respects pillar gaps and overhead height", () => {
  const cab = [
    { x: -0.56, z: 0, w: 0.075, d: 0.1, h: 2.34 },
    { x: 0.56, z: 0, w: 0.075, d: 0.1, h: 2.34 },
    { x: 0, z: 0, w: 0.54, d: 0.79, minY: 1.9, h: 2.1 },
  ];
  assert.equal(clearPath({ x: -2, z: 0 }, { x: 2, z: 0 }, cab), false);
  assert.equal(
    clearPath({ x: -2, z: 0, eye: 1.65 }, { x: 2, z: 0, eye: 1.65 }, [cab[2]]),
    true,
  );
  assert.equal(
    clearPath({ x: -2, z: 0, eye: 2.05 }, { x: 2, z: 0, eye: 2.05 }, [cab[2]]),
    false,
  );
});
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
import { resetStats, damage, standings } from "../src/game/standings.js";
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

test("live standings and the report share placements and handle rank rollover", () => {
  const game = teamDeathmatch();
  game.scores = [7, 3];
  const actors = [-1, 0, 1].map((idx) => ({ idx, team: +(idx === 1) }));
  resetStats(actors, 'A&B"<1>');
  const [player, ally, rival] = actors;
  Object.assign(player.stats, { kills: 2, deaths: 1, points: 250 });
  ally.stats.kills = 5;
  rival.stats.kills = 3;
  const live = standings(actors, game, 72, 10, 3, 1, false, {
    difficulty: "Veteran",
  });
  const report = standings(actors, game, 72, 10, 3, 1, true, {
    difficulty: "Veteran",
    progress: { xp: 2120, earned: 250, personalBest: true },
  });
  for (const html of [live, report]) {
    assert.equal(html.match(/<table /g).length, 2);
    assert.equal(html.match(/class="mvp"/g).length, 1);
    assert.ok(html.indexOf("Kestrel") < html.indexOf('class="mvp"'));
    assert.ok(html.indexOf('class="mvp"') < html.indexOf("A&amp;B"));
    assert.match(html, /statrow self">\s*<td>2<\/td>/);
    assert.match(html, /A&amp;B&quot;&lt;1&gt;/);
    assert.match(html, /01:12/);
    assert.match(html, /30%.*3\/10 hits/);
    assert.match(html, /<span>7<\/span>\s*<i>\/<\/i>\s*<span>3<\/span>/);
    assert.match(html, /Sector 07<\/span>\s*<span>Veteran/);
    assert.match(html, /Allies \(7\)/);
    assert.match(html, /Opposition \(3\)/);
  }
  assert.deepEqual(actors, [player, ally, rival]);
  assert.doesNotMatch(live, /<progress|Personal best|XP/);
  assert.match(live, /<span>Best streak<\/span>/);
  assert.doesNotMatch(report, /<span>Best streak<\/span>/);
  assert.match(report, /Rank 2/);
  assert.match(report, /value="120" max="2000"/);
  assert.match(report, /Personal best/);
  assert.match(report, /<strong>\+250 XP<\/strong>/);
});

test("workshop reports escape the custom map name and omit rank progress", () => {
  const actors = [{ idx: -1, team: 0 }, { idx: 0, team: 1 }];
  resetStats(actors, "Falcon");
  const report = standings(actors, null, 42, 0, 0, 0, true, {
    map: "Dock <4> & Yard",
    difficulty: "Regular",
  });
  assert.match(report, /Dock &lt;4&gt; &amp; Yard/);
  assert.match(report, /Playtest · No XP or records/);
  assert.doesNotMatch(report, /Sector 07|<progress|Personal best/);
});

test("FFA, objectives and range report their own scores without spurious awards", () => {
  const actors = [-1, 0, 1].map((idx) => ({ idx, team: idx + 1, hp: 100 }));
  resetStats(actors, "Rook");
  const game = freeForAll();
  const empty = standings(actors, game, 0, 0, 0, 0, false);
  assert.doesNotMatch(empty, /MVP|NaN|Infinity/);
  game.scores = [4, 6, 2];
  actors.forEach((a, i) => {
    a.stats.kills = game.scores[i];
  });
  actors[0].stats.points = 750;
  const ffa = standings(actors, game, 15, 6, 4, 0, true);
  assert.equal(ffa.match(/<table /g).length, 1);
  assert.match(ffa, /4<small>You/);
  assert.match(ffa, /6<small>Best rival/);
  assert.ok(ffa.indexOf("Kestrel") < ffa.indexOf("Rook"));
  assert.doesNotMatch(ffa, /<progress/);
  actors[2].team = 1;
  actors[2].hp = 0;
  actors[1].stats.held = 64.9;
  const hp = standings(actors, hardpoint(), 70, 6, 4, 0, false);
  assert.match(hp, /<td>01:04<\/td>/);
  assert.match(hp, /<span>Time held<\/span>/);
  const range = standings(actors, null, 70, 6, 4, 0, false, {
    range: true,
    map: "Dock <4>",
    difficulty: "Regular",
  });
  assert.match(range, /<b>Range<\/b>\s*<span>Dock &lt;4&gt;<\/span>/);
  assert.match(range, /1<small>Targets/);
  assert.match(range, /Targets \(1\)/);
  assert.doesNotMatch(range, /MVP|Time held|Regular|Sector 07/);
  const solo = standings(actors, null, 70, 6, 4, 0, false);
  assert.match(solo, /4<small>Kills<\/small><\/span>\s*<i>\/<\/i>/);
  assert.match(solo, /2<small>Enemies/);
  assert.match(solo, /Opposition \(2\)/);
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

test("close range and damage do not reveal an enemy behind the bot", () => {
  const world = { open: () => true, blocks: [] };
  const bot = { team: 0, idx: 0, p: { id: 0 } };
  const enemy = { team: 1, hp: 100, p: { id: 1, x: 0, z: -2 } };
  resetBot(bot, { x: 0, z: 0 }, world.open, () => 0.5);
  bot.yaw = 0;
  bot.stagger = 0.15;
  const tick = () => runBot(bot, [bot, enemy], world, 0.05, { reaction: 0.5 });
  const first = tick();
  assert.equal(first.target, null);
  assert.equal(first.plan.source, null);
  gunshot(enemy, [bot, enemy], world.blocks);
  const next = tick();
  assert.equal(next.plan.source, "sound");
  assert(!next.plan.seen && !next.action);
  enemy.p.z = 9;
  bot.nextLook = 0;
  assert.equal(tick().target, enemy);
  world.blocks.push({ x: 0, z: 4, w: 3, d: 0.1, h: 3 });
  assert.equal(tick().target, null);
});

test("distant shots are muffled by cover", () => {
  const heard = [];
  const shooter = { team: 0, p: { x: 0, z: 0 } };
  const bot = {
    team: 1,
    hp: 100,
    p: { x: 0, z: 17 },
    brain: { hear: (...args) => heard.push(args) },
  };
  gunshot(shooter, [bot], [{ x: 0, z: 8, w: 3, d: 0.1, h: 3 }]);
  assert.equal(heard.length, 0);
  gunshot(shooter, [bot], []);
  assert.deepEqual(heard, [[0, 0, 17, false]]);
});

test("Sector 07 pushes vary and avoid a recent loss more often than chance", () => {
  // Pair identical seeds and spawn points, changing only the loss history.
  function returns(team, slot, zone, seed, learn) {
    let state = seed * 701;
    const random = () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    const game = hardpoint({ rotation: [zone] });
    const start = spawn(team, slot),
      bot = { idx: slot, slot, team, p: { id: slot }, lives: 0 },
      actors = [bot];
    function push() {
      resetBot(bot, start, sector.open, random);
      const path = [];
      for (let i = 0; i < 300 && !game.inside(bot.p); i++) {
        game.tick(0.05, actors);
        orders(game, actors, sector.open);
        runBot(bot, actors, sector, 0.05, { reaction: 0.5 }, random);
        path.push({ ...bot.p });
      }
      assert(game.inside(bot.p));
      return path;
    }
    const first = push(),
      spot = first[Math.floor(first.length * 0.56)];
    Object.assign(bot.p, spot);
    bot.hp = 0;
    bot.lives++;
    orders(game, actors, sector.open);
    orders(game, actors, sector.open);
    assert.equal(game.losses[team].length, 1);
    assert.equal(game.losses[1 - team].length, 0);
    if (!learn) game.losses[team].length = 0;
    game.tick(3, actors);
    return push().some((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < 2);
  }
  let control = 0,
    repeated = 0,
    total = 0;
  for (const zone of zones)
    for (let team = 0; team < 2; team++)
      for (let slot = 0; slot < 4; slot++)
        for (let seed = 1; seed <= 6; seed++) {
          control += returns(team, slot, zone, seed, false);
          repeated += returns(team, slot, zone, seed, true);
          total++;
        }
  assert(control < total * 0.9);
  assert(repeated < control * 0.7);
  assert(repeated > 0);
});

test("a dangerous single entrance stays passable and loss history expires", () => {
  const world = {
    open: (x, z) => Math.abs(x) < 0.6 && Math.abs(z) < 14,
    blocks: [],
  };
  const game = hardpoint({ rotation: [{ x: 0, z: 10 }] });
  const bot = { team: 0, idx: 0, p: { id: 0 }, slot: 0 };
  const actors = [bot];
  resetBot(bot, { x: 0, z: 0 }, world.open, () => 0.5);
  orders(game, actors, world.open);
  bot.hp = 0;
  orders(game, actors, world.open);
  resetBot(bot, { x: 0, z: -10 }, world.open, () => 0.5);
  for (let i = 0; i < 160 && !game.inside(bot.p); i++) {
    game.tick(0.05, actors);
    orders(game, actors, world.open);
    runBot(bot, actors, world, 0.05, { reaction: 0.5 });
  }
  assert(game.inside(bot.p));
  game.tick(33, actors);
  orders(game, actors, world.open);
  assert.equal(game.losses[0].length, 0);
});

test("a second loss warns approaching teammates after a delay", () => {
  const game = hardpoint(),
    open = () => true;
  const actors = [0, 1, 2, 3].map((slot) => {
    const a = { slot, idx: slot, team: 0, p: { id: slot } };
    resetBot(a, { x: slot, z: slot === 0 ? 18 : 4 }, open, () => 0.5);
    return a;
  });
  orders(game, actors, open);
  const approach = actors[0].route,
    near = actors[1].route;
  actors[2].hp = actors[3].hp = 0;
  orders(game, actors, open);
  assert.equal(actors[0].route, approach);
  game.tick(2, actors);
  orders(game, actors, open);
  assert.equal(actors[0].route.danger.length, 2);
  assert.equal(actors[1].route, near);
});

test("deathmatch scores enemy kills once, ignores zone time and ends at the limit", () => {
  const match = teamDeathmatch({ limit: 2 });
  const [a, b, enemy] = [0, 0, 1].map((team, idx) => ({ team, idx, hp: 100, p: zones[0] }));
  resetStats([a, b, enemy]);
  match.tick(65, [a, b]);
  assert.equal(match.inside(a.p), false);
  assert.equal(match.owner, -1);
  assert.equal(damage(a, b, 100, 65, match), 0);
  enemy.hp -= damage(a, enemy, 90, 65, match);
  assert.deepEqual(match.scores, [0, 0]);
  enemy.hp -= damage(b, enemy, 20, 66, match);
  assert.equal(damage(b, enemy, 20, 66, match), 0);
  assert.deepEqual(match.scores, [1, 0]);
  assert.equal(a.stats.assists, 1);
  enemy.hp = 100;
  enemy.hp -= damage(a, enemy, 100, 70, match);
  assert.equal(match.finished, true);
  assert.equal(match.score(0), 2);
});

test("deathmatch ends on time with either team leading or tied", () => {
  for (const team of [0, 1, null]) {
    const game = teamDeathmatch({ duration: 60 });
    if (team !== null) game.scores[team]++;
    game.tick(61);
    assert.equal(game.seconds, 60);
    assert.equal(game.finished, true);
    assert.deepEqual(game.scores, [Number(team === 0), Number(team === 1)]);
  }
});

test("a rear hit turns a pushing bot toward the impact, without live shooter tracking", () => {
  const world = { open: () => true, blocks: [] };
  function run(hiddenX) {
    const bot = { idx: 0, team: 0, slot: 0, p: { id: 0 } };
    const shooter = { idx: 1, team: 1, hp: 100, p: { id: 1, x: 0, z: -9 } };
    const actors = [bot, shooter];
    resetBot(bot, { x: 0, z: 0 }, world.open, () => 0.5);
    resetStats(actors);
    bot.yaw = 0;
    bot.order = { x: 0, z: 14, radius: 2, urgency: 1 };
    bot.hp -= damage(shooter, bot, 22, 0);
    shooter.p.x = hiddenX;
    const frames = [];
    for (let i = 0; i < 60; i++) {
      const { plan, action } = runBot(bot, actors, world, 1 / 60, {
        reaction: 0.5,
      });
      if (plan.seen) return frames;
      assert(!action);
      frames.push([bot.yaw, bot.p.x, bot.p.z]);
    }
    return frames;
  }
  const a = run(-1),
    b = run(1);
  assert(a.length > 10 && a.length < 60);
  assert.deepEqual(a.slice(0, 10), b.slice(0, 10));
  assert(Math.abs(a[9][1]) > 0.1 && a[9][2] > 0);
});

test("Domination reassigns the nearest available bot and accounts for a human cap", () => {
  const game = domination(),
    open = () => true;
  const bots = [0, 1].map((slot) => ({
    team: 0,
    slot,
    brain: {},
    hp: 100,
    p: { x: slot ? 13 : -14, z: 0 },
  }));
  const human = { team: 0, hp: 100, p: { x: 0, z: 0 } };
  const actors = [...bots, human];
  game.tick(0.1, actors);
  orders(game, actors, open);
  assert.deepEqual(
    bots.map((b) => b.order.index),
    [0, 2],
  );
  // Lose the middle defender. Public capture progress should prompt a
  // response, but no opponent coordinates are included in the decision.
  human.hp = 0;
  game.points[0].owner = game.points[1].owner = 0;
  game.points[1].capturing = 1;
  game.points[1].progress = 1;
  game.seconds += 1;
  orders(game, actors, open);
  assert.deepEqual(
    bots.map((b) => b.order.index),
    [1, 2],
  );
});

test("a sole Hardpoint defender stays when the current point can end the match", () => {
  const game = hardpoint({ limit: 60 });
  const actors = [0, 1].map((slot) => ({
    team: 0,
    slot,
    brain: {},
    hp: 100,
    p: { x: slot * -12, z: 0 },
  }));
  game.tick(58, actors);
  orders(game, actors, () => true);
  assert(actors[0].order.anchor && actors[0].order.urgent);
  assert(actors.every((a) => !a.order.early));
});
