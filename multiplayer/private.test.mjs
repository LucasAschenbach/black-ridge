import assert from "node:assert/strict";
import { Client } from "colyseus.js";
import { setTimeout as wait } from "node:timers/promises";
const client = new Client("ws://127.0.0.1:2567");
const rooms = new Set();
async function until(predicate, label) {
  for (let n = 0; n < 250; n++) {
    if (predicate()) return;
    await wait(20);
  }
  throw Error(label);
}
async function enter(name, id) {
  const opts = { name, operator: 0 };
  const r = id
    ? await client.joinById(id, opts)
    : await client.create("squad", opts);
  rooms.add(r);
  const p = {
    r,
    send: (action, value, key) => r.send("lobby", { action, key, value }),
  };
  r.onMessage("lobby", (s) => (p.state = s));
  r.onMessage("notice", (n) => (p.notice = n));
  r.onMessage("frame", (f) => (p.frame = f));
  r.send("requestState");
  await until(() => p.state, "initial state");
  return p;
}
try {
  const h = await enter("Host"),
    id = h.r.roomId;
  assert.match(id, /^[A-F0-9]{12}$/);
  const g = await enter("Guest", id);
  g.send("configure", 0, "fill");
  await until(() => g.notice?.includes("host"), "guest permissions");
  assert.equal(g.state.settings.fill, 4);
  h.send("configure", -1, "duration");
  await until(() => h.notice?.includes("Invalid"), "bad duration");
  h.send("configure", 0, "fill");
  g.send("team", 0);
  await until(
    () => h.state.members.every((m) => m.team === 0) && !h.state.settings.fill,
    "switch",
  );
  h.send("start");
  await until(() => h.notice?.includes("Both"), "empty team");
  g.send("team", 1);
  g.send("operator", 2);
  await until(() => h.state.members[1].operator === 2, "operator");
  h.send("start");
  await until(() => g.frame?.round === 1, "live");
  assert.equal(g.frame.actors.filter((a) => !a.vacant).length, 2);
  assert.equal(g.frame.actors[g.frame.id].stats.name, "Guest");
  assert.equal(g.frame.actors[g.frame.id].operator, 2);
  await assert.rejects(client.joinById(id, { name: "Late", operator: 0 }));
  await g.r.leave();
  rooms.delete(g.r);
  await until(() => h.state.phase === "results", "opponent left");
  h.send("configure", 2, "fill");
  h.send("configure", 60, "duration");
  h.send("configure", 75, "limit");
  h.send("start");
  await until(() => h.frame?.round === 2, "rematch");
  assert.equal(h.frame.game.duration, 60);
  assert.equal(h.frame.game.limit, 75);
  assert.equal(
    h.frame.actors.filter((a) => !a.vacant && a.operator < 0).length,
    3,
  );
  console.log(
    "Private room permissions, teams, roster, lock, rematch and bot fill passed",
  );
} finally {
  await Promise.all([...rooms].map((r) => r.leave()));
}
