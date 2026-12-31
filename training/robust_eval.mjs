// Fixed diagnostic fixtures. Never used to generate rollouts or gradient targets.
import { readFileSync, writeFileSync } from "node:fs";
import { Environment } from "./environment.js";
import { packet } from "./interface.js";
import { feedbackVersion } from "./feedback.js";
const [file, heldout, destination, n = "24"] = process.argv.slice(2);
const load = (p) => JSON.parse(readFileSync(p));
const model = load(file),
  foe = heldout === "--drills" ? null : load(heldout);
const rows = [],
  stats = { "robust/trials": +n };
if (!Number.isInteger(+n) || +n < 4 || +n % 2)
  throw Error("Expected an even trial count >=4");
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
function drill(mode, seed, kind) {
  const masked = kind === "masked";
  const offset = kind === "diagonal" ? (seed % 2 ? 2 : -2) : 0;
  const env = new Environment(
    { scenario: "behind", human: 1, mode, seed },
    model,
  );
  const [a, b] = env.sim.actors;
  for (const [v, x, z] of [
    [a, 0, 16],
    [b, offset, 19],
  ]) {
    // This is a mid-life ambush. Spawn protection would suppress the stimulus.
    v.protectedUntil = 0;
    v.player.reset(x, z);
    Object.assign(v.p, { x, z });
  }
  b.yaw = Math.atan2(offset, 3);
  // Replace the initial sight and stride history after staging.
  env.controllers.get(0).state = {};
  env.observe();
  let turn = null,
    sight = null,
    hit = false,
    heard = false;
  const life = a.life;
  for (let j = 0; j < 40; j++) {
    // Keep health, flash, sounds, hit events and RNG identical. Remove only
    // the two bearing components before the next decision.
    if (masked) env.controllers.get(0).obs.x.fill(0, 50, 52);
    for (let tick = 0; tick < 3; tick++) {
      if (kind === "walk" || (!tick && (j === 0 || j === 25))) {
        const u = Array(17).fill(0);
        if (kind === "walk") u[2] = +(j < 8);
        if (kind === "rear" || kind === "diagonal" || masked) {
          u[16] = 1;
          if (j === 25) b.yaw = Math.atan2(b.p.x - a.p.x, b.p.z - a.p.z);
        }
        if (b.hp > 0) env.sim.input(b, packet(b, u, env.sim.tick, {}));
      }
      env.tick();
    }
    if (j === 0) hit = a.hp < 100;
    if (a.hp <= 0 || a.life !== life) break;
    const o = env.controllers.get(0).obs;
    heard ||= o.x[35] > 0;
    if (Math.cos(a.yaw) < 0) turn ??= (j + 1) * 50;
    if (o.visible.includes(1)) sight ??= (j + 1) * 50;
  }
  return {
    mode,
    seed,
    kind,
    turn,
    sight,
    heard,
    hit,
    alive: a.life === life && a.hp > 0,
  };
}
// Stationary aiming probe. Hide the target from observation without generating
// a death, sound or hit event. Only yaw and pitch actions are applied.
function cover(mode, seed, gap) {
  const e = new Environment(
    { scenario: "behind", human: 1, mode, seed },
    model,
  );
  const [a, b] = e.sim.actors,
    c = e.controllers.get(0);
  const x = seed % 2 ? 2 : -2;
  for (const [actor, X, z] of [
    [a, 0, 3],
    [b, x, -3],
  ]) {
    actor.player.reset(X, z);
    Object.assign(actor.p, { x: X, z });
  }
  c.state = {};
  const goal = Math.atan2(-x, 6);
  const error = () =>
    (Math.acos(Math.max(-1, Math.min(1, Math.cos(goal - a.yaw)))) * 180) /
    Math.PI;
  const end = 6 + gap;
  let pre,
    drift,
    latency = null;
  for (let j = 0; j <= end + 10; j++) {
    b.hp = j >= 6 && j < end ? 0 : 100;
    e.observe();
    if (j === 0 && !c.obs.visible.includes(1))
      throw Error("Cover fixture starts hidden");
    if (j === 6) pre = error();
    if (j === end) drift = error();
    if (j >= end && error() < 10 && c.obs.visible.includes(1))
      latency ??= (j - end) * 50;
    const u = c.net.act(c.obs.x, c.obs.extra).values;
    a.yaw += Math.max(-0.6, Math.min(0.6, u[0]));
    a.pitch = Math.max(
      -1.4,
      Math.min(1.4, a.pitch + Math.max(-0.4, Math.min(0.4, u[1]))),
    );
    e.sim.tick += 3;
  }
  return { kind: "cover", mode, seed, gap, pre, drift, latency };
}
function match(mode, seed, side) {
  const seats = [0, 1, 2, 3, 4, 5, 6, 7];
  const e = new Environment(
    { mode, seed, seats, duration: 90 },
    side ? [foe, model] : [model, foe],
  );
  const { actors, game } = e.sim;
  let entries = 0,
    unseen = 0;
  const inBase = new Set(),
    routes = [];
  while (!game.finished) {
    for (let tick = 0; tick < 3; tick++) e.tick();
    if (e.sim.tick === 180)
      for (const a of actors) if (a.team === side) routes.push([a.p.x, a.p.z]);
    for (const a of actors) {
      if (a.team === side) continue;
      if (a.hp <= 0 || a.p.z * (1 - 2 * side) < 13) {
        inBase.delete(a.idx);
        continue;
      }
      if (inBase.has(a.idx)) continue;
      inBase.add(a.idx);
      entries++;
      if (
        !actors.some(
          (b) =>
            b.team === side &&
            e.controllers.get(b.idx).obs?.visible.includes(a.idx),
        )
      )
        unseen++;
    }
  }
  return {
    mode,
    seed,
    side,
    kind: "holdout",
    entries,
    unseen,
    routes,
    points: (1 + Math.sign(game.scores[side] - game.scores[1 - side])) / 2,
  };
}
for (const mode of ["tdm", "hardpoint"]) {
  const put = (key, v) => (stats["robust/" + mode + "_" + key] = v);
  const kinds = ["rear", "diagonal", "walk", "silent"];
  if (model.schema.version === feedbackVersion) kinds.push("masked");
  for (const kind of kinds) {
    const trials = Array.from({ length: +n }, (_, i) =>
      drill(mode, 156001 + i, kind),
    );
    rows.push(...trials);
    put(kind + "_heard", mean(trials.map((t) => +t.heard)));
    put(kind + "_turn", mean(trials.map((t) => +(t.turn !== null))));
    put(kind + "_sight", mean(trials.map((t) => +(t.sight !== null))));
    if (["rear", "diagonal", "masked"].includes(kind)) {
      if (trials.some((t) => !t.hit))
        throw Error("Ambush failed to deal damage");
      put(kind + "_hit", mean(trials.map((t) => +t.hit)));
      put(kind + "_survival", mean(trials.map((t) => +t.alive)));
      // Restricted time to turn. A death or missed response costs the full window.
      put(kind + "_ms", mean(trials.map((t) => t.turn ?? 2000)));
    }
  }
  for (const gap of [10, 20]) {
    const trials = Array.from({ length: +n }, (_, i) =>
      cover(mode, 167001 + i, gap),
    );
    rows.push(...trials);
    put("cover_" + gap, mean(trials.map((t) => +(t.latency === 0))));
    put("cover_" + gap + "_error", mean(trials.map((t) => t.drift)));
    put("cover_" + gap + "_pre", mean(trials.map((t) => t.pre)));
    put(
      "cover_" + gap + "_reacquire",
      mean(trials.map((t) => +(t.latency !== null))),
    );
  }
  if (!foe) continue;
  const games = [];
  for (let i = 0; i < +n / 2; i++)
    for (const side of [0, 1]) games.push(match(mode, 1619000 + i, side));
  rows.push(...games);
  put("points", mean(games.map((g) => g.points)));
  put("breaches", mean(games.map((g) => g.entries)));
  put("unseen", mean(games.map((g) => g.unseen)));
  const distances = [];
  for (const side of [0, 1])
    for (let seat = 0; seat < 4; seat++) {
      const pts = games
        .filter((g) => g.side === side)
        .map((g) => g.routes[seat]);
      const gaps = pts.flatMap(([x, z], i) =>
        pts.slice(0, i).map(([a, b]) => Math.hypot(x - a, z - b)),
      );
      distances.push(median(gaps));
    }
  put("route_m", mean(distances));
}
writeFileSync(
  destination,
  JSON.stringify({ epoch: model.epoch, n: +n, stats, rows }),
);
console.log(JSON.stringify(stats));
