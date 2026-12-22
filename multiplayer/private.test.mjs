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
async function enter(name, id, token) {
  const opts = { name, operator: 0 };
  const r = token
    ? await client.reconnect(token)
    : id
      ? await client.joinById(id, opts)
      : await client.create("squad", opts);
  rooms.add(r);
  const p = {
    r,
    send: (action, value, key) =>
      r.send("lobby", { action, key, value, round: p.state.round }),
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
  await until(() => h.state.round === 1 && g.state.round === 1, "ready");
  h.send("deploy");
  g.send("deploy");
  await until(
    () => g.frame?.round === 1 && g.frame.actors[0].operator === 0,
    "live",
  );
  assert.equal(g.frame.actors.filter((a) => !a.vacant).length, 2);
  assert.equal(g.frame.actors[g.frame.id].stats.name, "Guest");
  assert.equal(g.frame.actors[g.frame.id].operator, 2);
  const late = await enter("Late", id);
  assert.equal(late.state.phase, "playing");
  const tick = g.frame.tick;
  late.send("end");
  await until(() => late.notice?.includes("host"), "guest can't end round");
  late.send("operator", 3);
  late.send("deploy");
  await until(
    () => late.frame?.tick > tick && h.frame.actors[2].operator === 3,
    "late deploy",
  );
  assert.equal(late.frame.round, 1);
  assert.equal(late.frame.id, 2);
  assert.equal(late.frame.actors[2].stats.name, "Late");
  late.send("return");
  await until(() => h.frame.actors[2].vacant, "return leaves no avatar");
  assert.equal(h.state.phase, "playing");
  await g.r.leave();
  rooms.delete(g.r);
  await until(() => h.state.phase === "results", "opponent left");
  h.send("configure", 2, "fill");
  h.send("configure", 60, "duration");
  h.send("configure", 75, "limit");
  h.send("start");
  await until(() => h.state.round === 2, "second round ready");
  h.send("deploy");
  await until(() => h.frame?.round === 2, "rematch");
  assert.equal(h.frame.game.duration, 60);
  assert.equal(h.frame.game.limit, 75);
  assert.equal(
    h.frame.actors.filter((a) => !a.vacant && a.operator < 0).length,
    3,
  );
  const friend = await enter("Friend", id);
  friend.send("deploy");
  await until(() => friend.frame?.round === 2, "replace bot");
  assert.equal(
    friend.frame.actors.filter((a) => !a.vacant && a.operator < 0).length,
    2,
  );
  h.r.send("lobby", { action: "end", round: 1 });
  const before = friend.frame.tick;
  await until(() => friend.frame.tick > before, "ignore stale end");
  const token = h.r.reconnectionToken;
  await h.r.leave(false);
  rooms.delete(h.r);
  await until(() => late.state.host === late.r.sessionId, "online successor");
  const reconnected = await enter("Host", id, token);
  assert.equal(reconnected.r.sessionId, h.r.sessionId);
  assert.equal(reconnected.state.host, late.r.sessionId);
  reconnected.send("deploy");
  await until(() => reconnected.frame?.round === 2, "rejoin live");
  assert.equal(
    reconnected.frame.actors[reconnected.frame.id].stats.name,
    "Host",
  );
  assert.equal(reconnected.frame.ack, 0);
  late.send("end");
  await until(() => friend.state.phase === "results", "host ends round");
  assert.ok(friend.state.members.every((m) => !m.deployed));
  late.send("start");
  await until(() => friend.state.round === 3, "rematch after early end");
  friend.send("deploy");
  await until(() => friend.frame.round === 3, "third round");
  await late.r.leave();
  rooms.delete(late.r);
  await until(() => friend.state.host === reconnected.r.sessionId, "host left");
  assert.equal(friend.state.phase, "playing");
  friend.send("return");
  await until(() => reconnected.state.phase === "results", "all in lobby");
  assert.equal(reconnected.state.members.length, 2);
  reconnected.send("start");
  await until(() => friend.state.round === 4, "room reusable");
  const extras = [];
  for (let i = 0; i < 6; i++) extras.push(await enter("Extra" + i, id));
  await assert.rejects(client.joinById(id, { name: "Ninth", operator: 0 }));
  await extras[0].r.leave();
  rooms.delete(extras[0].r);
  await until(() => friend.state.members.length === 7, "slot released");
  const eighth = await enter("Eighth", id);
  eighth.send("deploy");
  await until(() => eighth.frame?.round === 4, "join after full");
  console.log(
    "Mid-round joins, reconnect, host succession, early end, empty round, rematch and capacity passed",
  );
} finally {
  await Promise.all([...rooms].map((r) => r.leave()));
}
