import assert from "node:assert/strict";
import test from "node:test";
import { Simulation, blocks, open, sceneryOccludes } from "./simulation.js";
import { Player, maskOf } from "./player.js";
import { Connection } from "./client.js";
import { Ray, Vector3 } from "three";
import { forkliftCollision, vehicles } from "../src/world/props/forklift-collision.js";
const command = (s, a, extra = {}) => ({
  seq: a.lastSeq + 1,
  life: a.life,
  tick: s.tick,
  mask: 0,
  press: 0,
  flags: 0,
  pitch: 0,
  yaw: 0,
  ...extra,
});
function full() {
  const s = new Simulation();
  for (let j = 0; j < 8; j++) s.join(j === 0 ? 2 : 0);
  for (const a of s.actors) a.protectedUntil = 0; // Combat fixtures start exposed.
  return s;
}
function place(a, x, z) {
  a.player.reset(x, z);
  Object.assign(a.p, { x, z, eye: 1.65 });
}
function advance(s, n) {
  for (let i = 0; i < n; i++) s.advance();
}
test("the server passes shots through the cab and players over the exposed forks", () => {
  assert.equal(open(-29.36, -17, 0.2), true);
  assert.equal(open(-29, -19, 0.2), false);
  assert.equal(open(-29, -17.51, 0.39), true);
  assert.equal(open(-29, -20.83, 0.2), false);
  const cabRay = new Ray(new Vector3(-32, 1.65, -19.2), new Vector3(1, 0, 0));
  assert.equal(sceneryOccludes(cabRay, 6), false);
  const guardRay = new Ray(new Vector3(-32, 2.29, -19.2), new Vector3(1, 0, 0));
  assert.equal(sceneryOccludes(guardRay, 6), true);
});
test("multiplayer and training use the same exported lift collision snapshot", () => {
  const expected = forkliftCollision(vehicles);
  for (const shape of expected) {
    assert(blocks.some((b) =>
      ["x", "z", "w", "d", "h"].every((k) => Math.abs(b[k] - shape[k]) < 1e-10) &&
      (b.minY ?? 0) === (shape.minY ?? 0) && !!b.walkable === !!shape.walkable
    ), `missing exported forklift collision shape ${JSON.stringify(shape)}`);
  }
});
test("oblique lift shots pass through the cab and stop at the guard", () => {
  const ray = (y0, y1) => {
    const r = new Ray(new Vector3(-32, y0, -19.2), new Vector3(1, (y1-y0)/4, 0).normalize());
    return sceneryOccludes(r, 6);
  };
  assert.equal(ray(1.42, 1.8), false);
  assert.equal(ray(2.1, 2.45), true);
});
test("Eight seats, balanced teams, disconnect cleanup and bot replacement", () => {
  const s = full(),
    a = s.actors[0];
  assert.throws(() => s.join(1));
  assert.equal(s.actors.filter((x) => x.team).length, 4);
  s.hurt(a, s.actors[1], 20);
  s.replace(a, null);
  assert.ok(a.brain);
  assert.equal(a.player, null);
  assert.equal(s.actors[1].contributors.size, 0);
  advance(s, 30);
  assert.ok(s.join(3) === a);
  assert.equal(a.hp, 105);
});
test("Server only accepts bounded, sequenced commands and owns position, fire rate and inventory", () => {
  const s = full(),
    a = s.actors[2],
    z = a.p.z;
  for (const invalid of [
    { seq: -1 },
    { mask: -1 },
    { yaw: Infinity },
    { pitch: NaN },
    { tick: 3 },
    { life: -1 },
    { flags: 99 },
  ])
    assert.equal(s.input(a, command(s, a, invalid)), false);
  const cmd = command(s, a, { flags: 6, hp: 300, x: 500, z: -42, ammo: 200 });
  assert.ok(s.input(a, cmd));
  assert.equal(s.input(a, cmd), false);
  for (let j = 0; j < 20; j++) s.input(a, command(s, a, { flags: 6 }));
  assert.ok(a.queue.length <= 6);
  assert.equal(a.queue.at(-1).seq, 21);
  advance(s, 3);
  assert.equal(a.p.z, z);
  assert.equal(a.hp, 100);
  assert.equal(a.shots, 1);
  assert.equal(a.player.ammo[0], 29);
});
test("Delayed moving target hit uses history, reward, three-second respawn and life boundaries", () => {
  const s = full(),
    [a, b] = s.actors;
  place(a, 0, 5);
  place(b, 0, 1);
  for (let k = 0; k < 35; k++) {
    s.input(a, command(s, a, { flags: 1 }));
    s.advance();
  }
  const seen = s.tick;
  place(b, 1, 1);
  for (let j = 0; j < 5; j++) {
    s.input(a, command(s, a, { flags: 1 }));
    s.advance();
  }
  s.input(a, command(s, a, { flags: 5, tick: seen, pitch: -0.1 }));
  s.advance();
  assert.equal(b.hp, 0);
  assert.equal(a.stats.kills, 1);
  assert.equal(a.stats.damage, 100);
  assert.equal(b.stats.deaths, 1);
  assert.equal(a.hits, 1);
  assert.equal(s.snapshot().actors[0].stats.points, 100);
  const stale = command(s, b);
  advance(s, 180);
  assert.equal(b.hp, 100);
  assert.equal(s.input(b, stale), false);
  assert.equal(b.stats.deaths, 1);
});
test("Cover, teammates and shots outside the rewind window do not award hits", () => {
  const s = full(),
    [a, b, c] = s.actors;
  place(a, 0, 5);
  place(b, 0, 1);
  place(c, 0, 3);
  const shot = { kit: a.player.kits[0], focus: 1, radius: 0, yaw: 0, pitch: 0 };
  advance(s, 3);
  place(b, 2, 1);
  advance(s, 15);
  s.shoot(a, shot, 2);
  assert.equal(a.hits, 0);
  assert.equal(c.hp, 100);
  place(a, -16, 0);
  place(b, -16, -6);
  s.shoot(a, shot, s.tick + 1);
  assert.equal(b.hp, 100);
});
test("Scenery marks use the fired ray, exclude actor hits and cap shotgun work", () => {
  const s = full(), [a, b] = s.actors;
  place(a, 0, 5);
  place(b, 0, 1);
  const shot = { kit: a.player.kits[0], radius: 0, yaw: 0, pitch: 0 };
  s.shoot(a, shot, s.tick);
  assert.equal(a.hits, 1);
  assert.equal(s.snapshot().events[0].rays, undefined);
  shot.pitch = -Math.PI / 4;
  s.shoot(a, shot, s.tick);
  const [event] = s.snapshot().events;
  assert.deepEqual(event.rays, [0, 1650, 5000, 0, -23170, -23170]);
  shot.kit = new Player(3, open).kits[0];
  shot.radius = 0.1;
  s.shoot(a, shot, s.tick);
  assert.equal(s.snapshot().events[0].rays.length, 12);
  assert.equal(s.snapshot().events.length, 0);
});
test("Reconciliation replays only unacknowledged moves without losing jump, slide, swap or prone state", () => {
  const s = full(),
    a = s.actors[0],
    p = new Player(2, open);
  p.reset(0, 19);
  const connection = Object.assign(Object.create(Connection.prototype), {
    player: p,
    previousEye: p.eye.clone(),
    eyeOffset: new Vector3(),
    pending: [],
    life: a.life,
  });
  for (let j = 0; j < 110; j++) {
    const input = command(s, a, {
      mask: j < 42 ? maskOf({ KeyW: true, ShiftLeft: true }) : 0,
      press: maskOf({
        KeyC: j === 20,
        Space: j === 29,
        Digit2: j === 65,
        KeyZ: j === 88,
      }),
    });
    assert.ok(s.input(a, input));
    connection.pending.push(input);
    p.advance(input);
    if (j >= 5) s.advance();
    if (j % 7 === 6) {
      const expected = p.save();
      p.motion.body.x += 5;
      connection.latest = { ...s.snapshot(), ...s.personal(a) };
      connection.reconcile();
      assert.deepEqual(p.save(), expected);
    }
  }
});
test("Full match rotates, scores, ends and stops advancing", () => {
  const s = full();
  place(s.actors[0], 0, 0);
  advance(s, 3601);
  assert.equal(s.game.index, 1);
  assert.equal(s.game.score(0), 60);
  advance(s, 14400);
  assert.ok(s.game.finished);
  const tick = s.tick;
  s.advance();
  assert.equal(s.tick, tick);
});

test("operator choice changes the kit only at respawn and keeps the same seat", () => {
  const sim = new Simulation();
  const a = sim.join(0), b = sim.join(1);
  for (const seat of sim.actors.slice(2)) sim.vacant(seat);
  const life = a.life;
  advance(sim, 151);
  a.stats.name = "Orion";
  a.stats.kills = 4;
  a.hp = 42;
  a.player.ammo[0] = 9;
  a.player.fit(18);
  sim.queueOperator(a, 2);
  sim.queueOperator(a, 0);
  assert.equal(sim.personal(a).nextOperator, undefined);
  sim.queueOperator(a, 2);
  sim.queueOperator(a, 99);
  assert.equal(sim.personal(a).nextOperator, 2);
  assert.equal(a.hp, 42);
  assert.equal(a.player.ammo[0], 9);
  assert.equal(a.player.build, 18);
  sim.hurt(b, a, 999);
  for (let i=0;i<179;i++) sim.advance();
  assert.equal(a.operator, 0);
  assert.equal(a.hp, 0);
  sim.queueOperator(a, 3);
  sim.advance();
  assert.equal(a.life, life + 1);
  assert.equal(a.stats.name, "Orion");
  assert.equal(a.stats.kills, 4);
  assert.equal(a.stats.deaths, 1);
  assert.equal(a.operator, 3);
  assert.equal(a.hp, 105);
  assert.equal(a.player.build, 0);
  assert.equal(a.player.ammo[0], 6);
  assert.equal(a.nextOperator, undefined);
  const player = new Player(0, open);
  const net = Object.assign(Object.create(Connection.prototype), {
    player, life, previousEye: player.eye.clone(), eyeOffset: new Vector3(),
    latest: {...sim.snapshot(), ...sim.personal(a)},
  });
  assert.equal(net.reconcile(), true);
  assert.equal(player.kits[0].art, "shotgun");
  assert.equal(player.motion.pace, a.player.motion.pace);
  assert.deepEqual(player.ammo, a.player.ammo);
  sim.queueOperator(a, 1);
  sim.replace(a, 0);
  assert.equal(a.operator, 0);
  assert.equal(a.nextOperator, undefined);
});

test("private deathmatch only scores eliminations and stops at the cap", () => {
  const sim = new Simulation({
    mode: "tdm",
    duration: 60,
    limit: 5,
    difficulty: 1,
  });
  const a = sim.join(0),
    b = sim.join(1);
  for (const seat of sim.actors.slice(2)) sim.vacant(seat);
  Object.assign(a.p, sim.game.zone);
  sim.game.tick(10, sim.actors);
  assert.equal(sim.game.score(0), 0);
  for (let n = 1; n <= 5; n++) {
    advance(sim, 151);
    sim.hurt(a, b, 999);
    assert.equal(sim.game.score(0), n);
    assert.equal(sim.game.finished, n === 5);
    if (n < 5) sim.deploy(b);
  }
});

test("private hardpoint respects longer clocks and configurable caps", () => {
  const sim = new Simulation({
    mode: "hardpoint",
    duration: 600,
    limit: 30,
    difficulty: 1,
  });
  sim.game.tick(420, []);
  assert.equal(sim.game.finished, false);
  const a = sim.join(0);
  Object.assign(a.p, sim.game.zone);
  sim.game.tick(31, [a]);
  assert.equal(sim.game.score(0), 30);
  assert.equal(sim.game.finished, true);
});

test("burst catchup preserves tap and newest movement without extra simulation steps", () => {
  const s = full(),
    a = s.actors[0];
  for (let i = 0; i < 7; i++)
    s.input(
      a,
      command(s, a, {
        mask: i === 6 ? 1 : 0,
        press: i === 1 ? maskOf({ Space: true }) : 0,
        flags: i === 0 ? 4 : 0,
      }),
    );
  assert.equal(a.queue.length, 3);
  assert.equal(a.queue[0].flags, 4);
  assert.equal(a.queue[0].press, maskOf({ Space: true }));
  assert.equal(a.queue.at(-1).mask, 1);
  const advance = a.player.advance.bind(a.player);
  let steps = 0;
  a.player.advance = (...args) => {
    steps++;
    return advance(...args);
  };
  s.advance();
  assert.equal(steps, 1);
  assert.equal(a.ack, 5);
});
test("a bounded inspection pose cannot change movement or delay firing", () => {
  const s = full(),
    control = full();
  const a = s.actors[0],
    b = control.actors[0];
  const pose = (inspect, flags = 0) => {
    assert.ok(s.input(a, command(s, a, { inspect, flags })));
    assert.ok(control.input(b, command(control, b, { flags })));
    s.advance();
    control.advance();
    assert.deepEqual(a.player.save(), b.player.save());
    return s.snapshot().actors[0].inspect;
  };
  for (const n of [1, 37, 113, -32, -109]) assert.equal(pose(n), n);
  for (const n of [null, 0, "1", 999, -128, 0.3, NaN])
    assert.equal(pose(n), undefined);
  assert.equal(pose(92), 92);
  assert.equal(pose(96, 4), undefined);
  assert.equal(a.shots, 1);
  assert.equal(pose(101, 1), undefined);
  s.deploy(a);
  assert.equal(s.snapshot().actors[0].inspect, undefined);
});
test("damage interrupts a check in the hit snapshot and rejects stale poses in flight", () => {
  const s = full();
  const [shooter, target] = s.actors;
  const phase = () => s.snapshot().actors[target.idx].inspect;
  assert.ok(s.input(target, command(s, target, { inspect: 15 })));
  s.advance();
  assert.equal(phase(), 15);
  s.hurt(shooter, target, 18);
  assert.equal(phase(), undefined);
  // The target may have already sent a few frames before hearing about the hit.
  for (const inspect of [16, 17, 18]) {
    assert.ok(s.input(target, command(s, target, { inspect })));
    s.advance();
    assert.equal(phase(), undefined);
  }
  advance(s, 65);
  assert.ok(s.input(target, command(s, target, { inspect: -1 })));
  s.advance();
  assert.equal(phase(), -1);
});
test("public reload motion shows only the performed action", () => {
  const s = new Simulation();
  const { player, idx } = s.join(3);
  const visible = () => s.snapshot().actors[idx];
  assert.equal(visible().reloadMotion, undefined);
  player.loading = 1;
  player.ammo[0] = player.kits[0].mag - 1;
  assert.deepEqual(visible().reloadMotion, { shells: 1 });
  player.ammo[0] = 0;
  player.reserve[0] = 2;
  assert.deepEqual(visible().reloadMotion, { shells: 2 });
  player.slot = 1;
  assert.deepEqual(visible().reloadMotion, { chamber: false });
  player.ammo[1] = 0;
  assert.equal(visible().slideOpen, true);
  assert.deepEqual(visible().reloadMotion, { chamber: true });
  player.loading = 0;
  assert.equal(visible().reloadMotion, undefined);
  player.ammo[1] = 1;
  assert.equal(visible().slideOpen, undefined);
});
test("multiplayer shotgun commits reserve on each contact and saves its original clock", () => {
  const player = new Player(3, open);
  const kit = player.kits[0];
  player.ammo[0] = kit.mag - 2;
  player.reserve[0] = 4;
  assert.ok(Math.abs(player.loadingDuration - 0.9) < 1e-8);
  const input = {
    seq: 1,
    tick: 0,
    mask: 0,
    press: 1 << 10,
    flags: 0,
    yaw: 0,
    pitch: 0,
  };
  player.advance(input);
  assert.ok(player.loading > 0);
  assert.ok(player.loading < player.loadingDuration);
  assert.equal(player.ammo[0], kit.mag - 2);
  assert.equal(player.reserve[0], 4);
  const idle = { ...input, press: 0 };
  for (let n = 1; n < 25; n++) player.advance(idle);
  assert.equal(player.ammo[0], kit.mag - 1);
  assert.equal(player.reserve[0], 3);
  assert.deepEqual(player.reloadMotion, { shells: 2 });
  assert.ok(Math.abs(player.loadingDuration - 0.9) < 1e-8);
  const predicted = new Player(3, open);
  predicted.restore(player.save());
  for (let n = 0; player.loading && n < 100; n++) {
    player.advance(idle);
    predicted.advance(idle);
    assert.deepEqual(predicted.ammo, player.ammo);
    assert.deepEqual(predicted.reserve, player.reserve);
    assert.equal(predicted.loadingDuration, player.loadingDuration);
  }
  assert.equal(player.ammo[0], kit.mag);
  assert.equal(player.reserve[0], 2);
});
test("an interrupted short-reserve B-6 reload keeps only rounds already seated", () => {
  const player = new Player(3, open);
  player.ammo[0] = 0;
  player.reserve[0] = 3;
  const idle = { mask: 0, press: 0, flags: 0, yaw: 0, pitch: 0 };
  player.advance({ ...idle, press: maskOf({ KeyR: true }) });
  for (let n = 0; n < 47; n++) player.advance(idle);
  assert.equal(player.ammo[0], 2);
  assert.deepEqual(player.reloadMotion, { shells: 3 });
  player.advance({ ...idle, press: maskOf({ Digit2: true }) });
  for (let n = 0; n < 70; n++) player.advance(idle);
  assert.equal(player.slot, 1);
  assert.equal(player.ammo[0], 2);
  assert.equal(player.reserve[0], 1);
  assert.equal(player.loading, 0);
});
test("the B-6 can fire between shells or after the first empty-tube contact", () => {
  const idle = { mask: 0, press: 0, flags: 0, yaw: 0, pitch: 0 };
  for (const [initial, at, seated] of [
    [0, 3, 1],
    [1, 4, 0],
    [1, 25, 1],
    [0, 47, 2],
  ]) {
    const player = new Player(3, open);
    player.ammo[0] = initial;
    player.reserve[0] = 9;
    player.advance({ ...idle, press: maskOf({ KeyR: true }) });
    for (let n = 1; n < at; n++) player.advance(idle);
    assert.equal(player.advance({ ...idle, flags: 6 }), undefined);
    const predicted = new Player(3, open);
    predicted.restore(player.save());
    const shots = [];
    for (let n = 0; n < 100; n++) {
      const shot = player.advance(idle);
      assert.equal(!!predicted.advance(idle), !!shot);
      if (shot) shots.push(n);
    }
    assert.equal(shots.length, 1);
    assert.ok(shots[0] >= 6 && shots[0] < 31);
    assert.equal(player.loading, 0);
    assert.equal(player.ammo[0], initial + seated - 1);
    assert.equal(player.reserve[0], 9 - seated);
    assert.deepEqual(player.save(), predicted.save());
  }
});
test("a held pump trigger cannot start another load or fire again after emptying the tube", () => {
  const player = new Player(3, open);
  const fire = { mask: 0, press: 0, flags: 2, yaw: 0, pitch: 0 };
  player.ammo[0] = 1;
  assert.ok(player.advance({ ...fire, flags: 6 }));
  for (let n = 0; n < 60; n++) assert.equal(player.advance(fire), undefined);
  assert.equal(player.loading, 0);
  assert.equal(player.ammo[0], 0);
  player.advance({ ...fire, flags: 0 });
  player.advance({ ...fire, flags: 6 });
  let shots = 0;
  for (let n = 0; n < 160; n++) if (player.advance(fire)) shots++;
  assert.equal(shots, 1);
  assert.equal(player.ammo[0], 0);
  assert.equal(player.reserve[0], 29);
  assert.equal(player.loading, 0);
});
test("a pre-shell snapshot restores its own remaining rounds before inferring reload length", () => {
  const player = new Player(3, open);
  player.ammo[0] = 2;
  player.reserve[0] = 3;
  player.loading = 0.9;
  const saved = player.save();
  saved.state.splice(-2);
  const restored = new Player(3, open);
  restored.restore(saved);
  assert.equal(restored.loadingCount, 3);
  assert.deepEqual(restored.reloadMotion, { shells: 3 });
  assert.equal(restored.aimHeld, 0);
  assert.equal(restored.ammo[0], 2);
  assert.equal(restored.reserve[0], 3);
  // Two of the three contacts have passed at this point on the old clock.
  player.loading = 0.35;
  const halfway = player.save();
  halfway.state.splice(-2);
  restored.restore(halfway);
  assert.equal(restored.ammo[0], 4);
  assert.equal(restored.reserve[0], 1);
  restored.restore(restored.save());
  assert.equal(restored.ammo[0], 4);
  const idle = { mask: 0, press: 0, flags: 0, yaw: 0, pitch: 0 };
  for (let n = 0; n < 60; n++) restored.advance(idle);
  assert.equal(restored.ammo[0], 5);
  assert.equal(restored.reserve[0], 0);
});
test("fresh aim or reload can end a top-up without firing or losing the next shell", () => {
  const idle = { mask: 0, press: 0, flags: 0, yaw: 0, pitch: 0 };
  const load = { ...idle, press: maskOf({ KeyR: true }) };
  for (const cancel of [load, { ...idle, flags: 1 }]) {
    const player = new Player(3, open);
    player.ammo[0] = 1;
    player.advance(load);
    for (let n = 0; n < 28; n++) player.advance(idle);
    assert.equal(player.advance(cancel), undefined);
    assert.equal(player.loading, 0);
    for (let n = 0; n < 28; n++) assert.equal(player.advance(idle), undefined);
    assert.equal(player.ammo[0], 2);
    assert.equal(player.reserve[0], 29);
    player.advance(load);
    assert.equal(player.loadingCount, 4);
  }
  const rifle = new Player(0, open);
  rifle.ammo[0]--;
  rifle.advance(load);
  rifle.advance({ ...idle, flags: 7 });
  assert.ok(rifle.loading > 0);
});
test("remote reload playback advances between packets without winding backwards across interruptions", () => {
  const state = full().snapshot().actors[0];
  const halfway = (from, to, patch) => {
    const latest = { tick: 30, actors: [{ ...state, loading: to, ...patch }] };
    const net = Object.assign(Object.create(Connection.prototype), {
      frames: [{ tick: 27, actors: [{ ...state, loading: from }] }, latest],
      latest,
      received: 100,
    });
    return net.sample(125)[0].loading;
  };
  assert.equal(halfway(1, 0.95), 0.975);
  assert.equal(halfway(0, 1.8), 1.8);
  assert.equal(halfway(0.7, 0), 0);
  assert.equal(halfway(1, 0.5, { slot: 1 }), 0.5);
  assert.equal(halfway(1, 0.5, { life: state.life + 1 }), 0.5);
});
test("steady interpolation saves two ticks and never reverses during jitter", () => {
  const net = Object.assign(Object.create(Connection.prototype), {
    frames: [
      { tick: 27, actors: [] },
      { tick: 30, actors: [] },
    ],
    received: 100,
  });
  net.latest = net.frames[1];
  net.sample(100);
  assert.equal(net.viewTick, 27);
  net.jitter = 30;
  net.sample(101);
  assert.equal(net.viewTick, 27);
  net.latest = { tick: 33, actors: [] };
  net.received = 150;
  net.sample(150);
  assert.equal(net.viewTick, 29);
  assert.ok(net.displayTick >= 29.76 - 1e-8 && net.displayTick <= 30);
});
test("bursty snapshots steer playback without jumps, extrapolation or stale lives", () => {
  const net = Object.assign(Object.create(Connection.prototype), {
    frames: [],
  });
  const receive = (tick, time, life = 1) => {
    net.received = time;
    net.latest = { tick, actors: [{ life, x: tick, hp: 100 }] };
    net.frames.push(net.latest);
  };
  receive(27, 0);
  receive(30, 50);
  net.sample(50);
  for (let time = 60; time <= 200; time += 10) {
    if (time === 90) receive(33, time);
    if (time === 170) {
      receive(36, time);
      receive(39, time);
    }
    const before = net.displayTick;
    const [actor] = net.sample(time);
    assert.ok(actor.x >= before && actor.x <= before + 0.6 * 1.08 + 1e-8);
    assert.ok(actor.x <= net.latest.tick);
  }
  assert.equal(net.sample(400)[0].x, 39);
  receive(42, 405, 2);
  receive(45, 406, 2);
  assert.equal(net.sample(410)[0].life, 2);
  receive(90, 900, 2);
  net.sample(900);
  assert.equal(net.viewTick, 87);
});
test("120 Hz camera moves between 60 Hz inputs and resets on respawn", () => {
  const player = new Player(0, () => true);
  let sends = 0;
  const net = Object.assign(Object.create(Connection.prototype), {
    player,
    previousEye: player.eye.clone(),
    eyeOffset: new Vector3(),
    room: {
      send() {
        sends++;
      },
    },
    latest: { tick: 30, state: {} },
    life: 1,
    pending: [],
    bank: 0,
    seq: 0,
    press: 0,
    tap: 0,
  });
  const eye = new Vector3();
  for (let i = 0; i < 120; i++) {
    const x = eye.x;
    net.advance(1 / 120, { KeyD: true }, 0, 0, false, false);
    net.renderEye(eye, 1 / 120);
    if (i > 10) assert.ok(eye.x > x);
    assert.ok(eye.x <= player.eye.x);
  }
  assert.equal(sends, 60);
  const corrected = player.save();
  corrected.eye[0] -= 0.3;
  corrected.motion.body[0] -= 0.3;
  net.latest = {
    id: 0,
    actors: [{ life: 1, hp: 100 }],
    state: corrected,
    ack: 60,
  };
  const before = eye.x;
  net.reconcile();
  assert.equal(player.eye.x, corrected.eye[0]);
  // The server correction is immediate, but the camera eases back.
  net.renderEye(eye, 1 / 120);
  assert.ok(eye.x < before && eye.x > before - 0.06);
  for (let i = 0; i < 40; i++) net.renderEye(eye, 1 / 120);
  assert.ok(Math.abs(eye.x - (before - 0.3)) < 0.001);
  player.motion.open = () => false;
  net.eyeOffset.set(0.2, 0, 0);
  net.renderEye(eye, 1 / 120);
  assert.equal(net.eyeOffset.lengthSq(), 0);
  net.eyeOffset.set(0.2, 0, 0);
  const spawned = new Player(0, () => true);
  spawned.reset(-5, 2);
  net.latest = {
    id: 0,
    actors: [{ life: 2, hp: 100 }],
    state: spawned.save(),
    ack: 60,
  };
  net.reconcile();
  assert.deepEqual(net.renderEye(eye, 1 / 120), spawned.eye);
});
import { ProbeWindow } from "./telemetry.js";
test("probes record round trip, count timeouts once and recover", () => {
  const p = new ProbeWindow();
  p.receive(p.send(0), 32);
  const late = p.send(1000);
  p.expire(3000);
  p.receive(late, 3100);
  assert.deepEqual(p.summary(), { ping: 32, loss: 50 });
  for (let i = 4; i < 34; i++) p.receive(p.send(i * 1000), i * 1000 + 65);
  assert.deepEqual(p.summary(), { ping: 65, loss: 0 });
});

test("first spawn and respawns block damage until timeout or a real shot", () => {
  const s = new Simulation(), a = s.join(2), b = s.join(0);
  for (const bot of s.actors.slice(2)) s.vacant(bot);
  place(a, 0, 5);
  place(b, 0, 1);
  assert.equal(s.personal(b).protectedUntil, 2.5);
  const shot = {kit:a.player.kits[0], radius:0, yaw:0, pitch:0};
  s.shoot(a, shot, 0);
  assert.equal(a.hits, 0);
  assert.equal(b.hp, 100);
  assert.equal(s.personal(a).protectedUntil, undefined);
  s.hurt(b, a, 18);
  assert.equal(a.hp, 92);
  advance(s, 149);
  s.hurt(a, b, 999);
  assert.equal(b.hp, 100);
  s.advance();
  s.hurt(a, b, 999);
  assert.equal(b.hp, 0);
  advance(s, 180);
  s.hurt(a, b, 999);
  assert.equal(b.hp, 100);
  assert.equal(b.stats.deaths, 1);
});
test("all covered cars support standing and prone with server reconciliation", () => {
  for (const [x,z,height,depth] of [[-17.8,-20.9,1.48,.93], [17.85,10.65,1.53,2.25], [-9,21.6,1.5,.935]]) {
    const s = full(), a = s.actors[0];
    place(a, x, z + depth + .51);
    for(let i=0;i<42;i++) {
      s.input(a,command(s,a,{mask:maskOf({KeyW:true}),press:i===0?maskOf({Space:true}):0}));
      s.advance();
    }
    assert.equal(a.player.motion.ground,height);
    const predicted = new Player(2,open);
    predicted.restore(s.personal(a).state);
    assert(predicted.motion.grounded);
    const input=command(s,a,{press:maskOf({KeyZ:true})});
    s.input(a,input);
    s.advance();
    predicted.advance(input);
    assert(predicted.motion.prone);
    assert.deepEqual(predicted.eye,a.player.eye);
  }
});

test("free for all has unique sides, independent scores and safe respawns", () => {
  const sim = new Simulation({ mode: "ffa", duration: 60, limit: 2, difficulty: 1 });
  const a = sim.join(0);
  sim.join(1);
  const b = sim.join(2); // Would be allied with a in a team mode.
  assert.equal(new Set(sim.actors.map(p => p.team)).size, 8);
  assert.equal(new Set(sim.actors.map(({p}) => p.x + "," + p.z)).size, 8);
  for (const {p} of sim.actors) assert(open(p.x, p.z, .55));
  sim.game.tick(3);
  sim.hurt(b, a, 200);
  assert.deepEqual(sim.game.scores, [0,0,1,0,0,0,0,0]);
  a.round++;
  sim.deploy(a);
  assert(open(a.p.x, a.p.z, .55));
  sim.hurt(b, a, 200);
  assert.equal(a.hp, 100);
  sim.game.tick(3);
  sim.hurt(b, a, 200);
  const {game} = sim.snapshot();
  assert.equal(game.mode, "ffa");
  assert.equal(game.scores[b.idx], 2);
  assert(game.finished);
});

test("domination replicates captures, freezes contests and keeps unattended flags", () => {
  const sim = new Simulation({ mode: "domination", duration: 60, limit: 4, difficulty: 1 });
  const a = sim.join(0), b = sim.join(1);
  const {game} = sim;
  const [west, center] = game.points;
  Object.assign(a.p, west);
  game.tick(2, [a]);
  const early = sim.snapshot().game;
  assert.equal(early.points[0].progress, 2);
  Object.assign(b.p, west);
  game.tick(1, [a,b]);
  assert(west.contested);
  assert.equal(west.progress, 2);
  Object.assign(b.p, center);
  game.tick(3, [a,b]);
  assert.deepEqual(game.points.map(p => p.owner), [0,1,-1]);
  assert.deepEqual(game.scores, [1,1]);
  assert.equal(early.points[0].owner, -1);
  game.tick(3, []);
  assert.deepEqual(game.scores, [2,2]);
  Object.assign(a.p, center);
  game.tick(3, [a,b]);
  assert.deepEqual(game.scores, [3,2]);
  b.hp = 0;
  game.tick(10, [a,b]);
  assert.equal(center.owner, 0);
  assert.deepEqual(game.scores, [4,2]);
  assert(game.finished);
  assert.equal(game.seconds, 15);
});

test("a tap during sprint survives prediction until the weapon comes up", () => {
  const input = {
    mask: maskOf({ KeyW: true, ShiftLeft: true }),
    press: 0, flags: 0, yaw: 0, pitch: 0,
  };
  for (const index of [0, 1, 2, 3]) {
    const p = new Player(index, open);
    p.reset(0, 19);
    for (let i = 0; i < 24; i++) p.advance(input);
    const rounds = p.ammo[0];
    assert(p.motion.run > .95);
    assert(!p.advance({ ...input, flags: 4 }));
    const replay = new Player(index, open);
    replay.restore(JSON.parse(JSON.stringify(p.save())));
    for (let tick = 2; tick <= 15; tick++) {
      const shot = p.advance(input);
      assert.deepEqual(replay.advance(input), shot);
      if (shot) {
        assert.equal(p.motion.run, 0);
        assert.equal(tick, 6);
      }
    }
    assert.equal(p.ammo[0], rounds - 1);
    assert.deepEqual(replay.save(), p.save());
  }
});
test("prediction resumes an airborne catch and a vault at the same point", () => {
  const move = { mask: maskOf({ KeyW: true, ShiftLeft: true }), press: 0,
    flags: 0, pitch: 0, yaw: 0 };
  const server = new Player(0, open);
  server.reset(-4, 14.5);
  server.advance({ ...move, press: maskOf({ Space: true }) });
  assert(server.motion.catchTime && !server.motion.vault);
  const replay = new Player(0, open);
  replay.restore(JSON.parse(JSON.stringify(server.save())));
  let crossed = false;
  for (let frame = 1; frame < 60; frame++) {
    server.advance(move);
    replay.advance(move);
    assert.deepEqual(replay.save(), server.save());
    if (!crossed && server.motion.vaultWeight > .65) {
      crossed = true;
      replay.reset(0, 0);
      replay.restore(JSON.parse(JSON.stringify(server.save())));
    }
  }
  assert(crossed && server.motion.grounded && server.motion.body.z < 11);
});

test("endpoint-only vault snapshots from an older room finish without stale timers", () => {
  for (const extra of [{}, { base: 0, top: 1.35 }]) {
    const player = new Player(0, () => true);
    player.reset(0, 0);
    const packet = player.save();
    const m = player.motion;
    m.recover = m.stepOffset = m.catchTime = .14;
    for (const key of ["recover", "stepOffset", "catchTime"]) delete packet.motion[key];
    packet.motion.vault = {
      time: .23, duration: .6, from: [0, 0, 0], to: [0, 0, -1.8], ...extra,
    };
    player.restore(packet);
    assert.equal(m.recover + m.stepOffset + m.catchTime, 0);
    for (let frame = 0; frame < 23; frame++) {
      player.advance({ mask: 0, press: 0, flags: 0, yaw: 0, pitch: 0 });
      assert(Number.isFinite(player.eye.length()));
    }
    assert(m.grounded && m.body.z <= -1.8 && m.height === (extra.top ?? 0));
  }
});
