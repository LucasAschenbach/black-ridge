import assert from "node:assert/strict";
import test from "node:test";
import { Simulation, open } from "./simulation.js";
import { Player, maskOf } from "./player.js";
import { Connection } from "./client.js";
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
  return s;
}
function place(a, x, z) {
  a.player.reset(x, z);
  Object.assign(a.p, { x, z, eye: 1.65 });
}
function advance(s, n) {
  for (let i = 0; i < n; i++) s.advance();
}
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
test("Reconciliation replays only unacknowledged moves without losing jump, slide, swap or prone state", () => {
  const s = full(),
    a = s.actors[0],
    p = new Player(2, open);
  p.reset(0, 19);
  const connection = Object.assign(Object.create(Connection.prototype), {
    player: p,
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
  assert.equal(net.viewTick, 28);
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
