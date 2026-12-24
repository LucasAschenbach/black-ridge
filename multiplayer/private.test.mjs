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
async function enter(name, id, token, reopen) {
  const opts = { name, operator: 0, reopen };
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
  const guestReady = () => h.state.members[1].ready;
  h.send("start");
  await until(() => h.notice?.includes("ready"), "premature start blocked");
  assert.equal(h.state.phase, "waiting");
  g.send("ready", true);
  await until(guestReady, "guest ready");
  g.send("ready", false);
  await until(() => !guestReady(), "guest cancels");
  g.send("ready", true);
  await until(guestReady, "ready again");
  h.send("configure", 60, "duration");
  await until(() => !guestReady(), "settings invalidate readiness");
  g.send("ready", true);
  await until(guestReady, "guest accepts rules");
  g.send("operator", 2);
  await until(() => h.state.members[1].operator === 2, "operator");
  assert.equal(guestReady(), false);
  g.send("ready", true);
  await until(guestReady, "guest ready after operator change");
  h.send("start");
  await until(
    () => h.frame?.round === 1 && g.frame?.round === 1,
    "simultaneous start",
  );
  assert.ok(h.state.members.every((m) => m.deployed && !m.ready));
  assert.equal(g.frame.actors.filter((a) => !a.vacant).length, 2);
  assert.equal(g.frame.actors[g.frame.id].stats.name, "Guest");
  assert.equal(g.frame.actors[g.frame.id].operator, 2);
  const late = await enter("Late", id);
  assert.equal(late.state.phase, "playing");
  late.send("end");
  await until(() => late.notice?.includes("host"), "guest can't end round");
  late.send("operator", 3);
  late.send("ready", true);
  late.send("deploy");
  late.r.send("record", { round: 1 });
  await until(
    () =>
      late.notice?.includes("next match") && h.state.members[2]?.operator === 3,
    "lobby only",
  );
  assert.equal(late.state.members[2].ready, false);
  h.r.send("nextOperator", { operator: 3, round: 1 });
  await until(() => h.frame.nextOperator === 3, "private respawn selection");
  assert.equal(h.frame.actors[h.frame.id].operator, 0);
  assert.equal(g.frame.nextOperator, undefined);
  h.r.send("nextOperator", { operator: 1, round: 0 });
  h.r.send("nextOperator", { operator: -1, round: 1 });
  const initialExpiry = h.frame.protectedUntil;
  const token = h.r.reconnectionToken;
  await h.r.leave(false);
  rooms.delete(h.r);
  await until(() => late.state.host === g.r.sessionId, "online successor");
  const back = await enter("Host", id, token);
  assert.equal(back.r.sessionId, h.r.sessionId);
  assert.equal(back.state.host, g.r.sessionId);
  await until(() => back.frame?.round === 1, "automatic recovery");
  assert.equal(back.frame.actors[back.frame.id].stats.name, "Host");
  assert.equal(back.frame.ack, 0);
  assert.equal(back.frame.protectedUntil, initialExpiry > back.frame.game.seconds ? initialExpiry : undefined);
  assert.equal(back.frame.actors[back.frame.id].operator, 0);
  assert.equal(back.frame.nextOperator, 3);
  assert.equal(late.frame, undefined);
  back.send("return");
  await until(() => g.frame.actors[back.frame.id].vacant, "voluntary return");
  assert.equal(g.state.phase, "playing");
  back.send("deploy");
  await until(
    () => back.notice?.includes("next match"),
    "return cannot redeploy",
  );
  g.send("return");
  await until(() => late.state.phase === "results", "last return");
  assert.ok(late.state.members.every((m) => !m.ready && !m.deployed));
  g.send("configure", 2, "fill");
  g.send("configure", 75, "limit");
  await until(
    () => [back, late].every((p) => p.state.settings.limit === 75),
    "new rules",
  );
  back.send("ready", true);
  await until(() => g.state.members[0].ready, "former host is a guest");
  g.send("start");
  await until(() => g.notice?.includes("ready"), "new arrival must also ready");
  late.send("ready", true);
  await until(() => g.state.members[2].ready, "late guest ready");
  g.send("start");
  await until(
    () => [back, g, late].every((p) => p.frame?.round === 2),
    "all in rematch",
  );
  assert.equal(late.frame.game.limit, 75);
  assert.equal(late.frame.actors[late.frame.id].operator, 3);
  assert.equal(
    late.frame.actors.filter((a) => !a.vacant && a.operator < 0).length,
    1,
  );
  g.r.send("lobby", { action: "end", round: 1 });
  const before = late.frame.tick;
  await until(() => late.frame.tick > before, "stale end ignored");
  g.send("return");
  await until(() => !late.state.members[1].deployed, "host in lobby");
  g.send("end");
  await until(() => late.state.phase === "results", "host ends from lobby");
  await g.r.leave();
  rooms.delete(g.r);
  await until(
    () =>
      late.state.host === back.r.sessionId && late.state.members.length === 2,
    "host left",
  );
  const extras = [];
  for (let i = 0; i < 6; i++) extras.push(await enter("Extra" + i, id));
  await assert.rejects(client.joinById(id, { name: "Ninth", operator: 0 }));
  await assert.rejects(
    client.create("squad", { name: "Duplicate", operator: 0, reopen: id }),
  );
  await extras[0].r.leave();
  rooms.delete(extras[0].r);
  await until(() => late.state.members.length === 7, "slot released");
  const eighth = await enter("Eighth", id);
  assert.equal(eighth.state.host, back.r.sessionId);
  await Promise.all([...rooms].map((r) => r.leave()));
  rooms.clear();
  await wait(100);
  await assert.rejects(
    client.joinById(id, { name: "Reopen", operator: 0 }),
    /not found/,
  );
  const fresh = await enter("Reopen", undefined, undefined, id);
  assert.equal(fresh.r.roomId, id);
  assert.equal(fresh.state.phase, "waiting");
  assert.equal(fresh.state.host, fresh.r.sessionId);
  const second = await enter("Second", id);
  fresh.send("configure", "royale", "mode");
  await until(() => fresh.notice?.includes("Invalid"), "unreleased mode rejected");
  assert.equal(fresh.state.settings.mode, "hardpoint");
  second.send("team", 0);
  fresh.send("configure", 0, "fill");
  await until(() => fresh.state.members.every((m) => !m.team) && !fresh.state.settings.fill, "same team");
  for (const mode of ["ffa", "domination"]) {
    fresh.send("configure", mode, "mode");
    await until(() => second.state.settings.mode === mode, "new mode");
    if (mode === "domination") {
      second.send("team", 1);
      await until(() => fresh.state.members[1].team === 1, "teams restored");
    }
    second.send("ready", true);
    await until(() => fresh.state.members[1].ready, "mode accepted");
    fresh.send("start");
    await until(() => [fresh, second].every((p) => p.frame?.game.mode === mode), "both deployed");
    const { actors, game } = fresh.frame;
    assert.equal(actors.filter(a => !a.vacant).length, 2);
    assert.notEqual(actors[fresh.frame.id].team, actors[second.frame.id].team);
    if (mode === "domination") assert.equal(game.points.length, 3);
    else assert.equal(game.scores.length, 8);
    fresh.send("end");
    await until(() => second.state.phase === "results", "host ends new mode");
  }
  console.log(
    "Ready checks, automatic start, waiting lobby, recovery, rematch, capacity and invite reuse passed",
  );
} finally {
  await Promise.all([...rooms].map((r) => r.leave()));
}
