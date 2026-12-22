// Run through the real matchmaker and socket transport without a renderer.
// Create an independent room so players in the local playtest are unaffected.
import assert from "node:assert/strict";
import { Client } from "colyseus.js";
import { setTimeout as wait } from "node:timers/promises";
const endpoint = "ws://127.0.0.1:2567";
const seats = [];
async function until(test, label, timeout = 6500) {
  const end = performance.now() + timeout;
  while (!test()) {
    if (performance.now() > end) throw Error("Timed out: " + label);
    await wait(20);
  }
}
async function join(i) {
  const client = new Client(endpoint);
  const room = i
    ? await client.joinById(seats[0].room.roomId, { operator: 0 })
    : await client.create("hardpoint", { operator: 2 });
  const seat = { room, events: [], ticks: [] };
  seats.push(seat);
  room.onMessage("frame", (f) => {
    seat.frame = f;
    seat.events.push(...f.events);
    seat.ticks.push(f.tick);
  });
}
try {
  for (let i = 0; i < 8; i++) await join(i);
  await until(
    () => seats.every((s) => s.frame?.actors.every((a) => a.operator >= 0)),
    "eight seats",
  );
  const [first, second] = seats,
    life = second.frame.actors[1].life;
  let seq = 0;
  const send = (flags) => {
    const f = first.frame;
    const [a, b] = f.actors;
    first.room.send("input", {
      seq: ++seq,
      life: a.life,
      mask: 0,
      press: 0,
      flags,
      yaw: Math.atan2(a.x - b.x, a.z - b.z),
      pitch: Math.atan2(1.36 - a.eye, Math.hypot(b.x - a.x, b.z - a.z)),
      tick: Math.max(0, f.tick - 5),
    });
  };
  async function aimedShot() {
    for (let i = 0; i < 37; i++) {
      send(1);
      await wait(16);
    }
    send(5);
  }
  assert.ok(second.frame.protectedUntil > second.frame.game.seconds);
  await aimedShot();
  await until(() => first.frame.shots === 1, "protected shot");
  assert.equal(first.frame.hits, 0);
  assert.equal(first.frame.protectedUntil, undefined);
  assert.equal(second.frame.actors[1].hp, 100);
  await until(() => !second.frame.protectedUntil, "spawn protection expires");
  await aimedShot();
  await until(
    () =>
      seats.every((s) =>
        s.events.some(
          (e) => e.kind === "hit" && e.from === 0 && e.to === 1 && e.dead,
        ),
      ),
    "shared elimination",
  );
  for (const { frame } of seats) {
    assert.equal(frame.actors[0].stats.kills, 1);
    assert.equal(frame.actors[1].stats.deaths, 1);
    assert.equal(frame.actors[1].hp, 0);
  }
  assert.equal(first.frame.shots, 2);
  assert.equal(first.frame.hits, 1);
  await until(
    () => seats.every((s) => s.frame.actors[1].life === life + 1),
    "shared respawn",
  );
  assert.ok(second.frame.protectedUntil > second.frame.game.seconds);
  for (const { frame, ticks } of seats) {
    assert.equal(frame.actors[1].hp, 100);
    assert.ok(ticks.slice(1).every((t, j) => t - ticks[j] === 3));
  }
  console.log(
    "8 sockets, shared hit and elimination, respawn and 20 Hz snapshots passed",
  );
} finally {
  await Promise.all(seats.map((s) => s.room.leave()));
}
