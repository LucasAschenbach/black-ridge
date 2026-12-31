// Side-swapped tests with separate v2, v3 and parent comparison seed banks.
// Use the same scripted seeds as the full five-point v1 diagnostic.
import { readFileSync } from "node:fs";
import { Environment } from "./environment.js";
const [dir, source, pairs, duration, reference, shard, shards, suite = "v2"] =
  process.argv.slice(2);
const load = (p) => JSON.parse(readFileSync(p));
const challenger = load(dir + "/model.json"),
  opponent = load(source);
const staticZone = ["static", "joint"].includes(suite);
const strategic = suite.startsWith("strategic");
const novel = ["novel", "joint", "strategic-novel"].includes(suite);
const scripted = reference === "league";
function play(mode, seed, side, index) {
  const all = [0, 1, 2, 3, 4, 5, 6, 7],
    ids = all.filter((i) => i % 2 === side);
  const e = new Environment(
    {
      seed,
      ...(novel && { domain: "novel" }),
      ...(strategic && novel && { start: "random" }),
      ...(strategic &&
        novel &&
        mode === "hardpoint" && {
          rules: { period: 601, radius: 3.75, kill: 1, inside: 3 },
        }),
      ...(staticZone && {
        rules: { period: 601, radius: 3.75, kill: 1, inside: 3 },
      }),
      operator: suite === "v2" ? 0 : index % 4,
      rotation:
        suite === "v2"
          ? undefined
          : Array.from({ length: 5 }, (_, j) => (index + j) % 5),
      mode,
      duration: Number(duration),
      difficulty: 1,
      seats: scripted ? ids : all,
    },
    side ? [opponent, challenger] : [challenger, opponent],
  );
  const game = e.sim.game;
  const points = [],
    entered = [],
    visits = new Set();
  const traces = [];
  const history = ids.map(() => ({}));
  let live = 0,
    changes = 0,
    fire = 0,
    blind = 0,
    stall = 0,
    latency = 0,
    contacts = 0;
  let draws = 0,
    returns = 0,
    secondaryShots = 0,
    primaryShots = 0;
  while (!game.finished) {
    const zone = e.config.rotation[game.index],
      score = game.scores[side],
      other = game.scores[1 - side];
    const before = ids.map((id) => e.controllers.get(id).obs?.x);
    const camera =
      strategic &&
      ids.map((id) => ({
        ...e.controllers.get(id).raw,
        beforeYaw: e.sim.actors[id].yaw,
        beforePitch: e.sim.actors[id].pitch,
      }));
    for (let i = 0; i < 3; i++) e.tick();
    if (mode === "hardpoint") {
      const p = (points[zone] ??= { score: 0, conceded: 0, seconds: 0 });
      p.score += game.scores[side] - score;
      p.conceded += game.scores[1 - side] - other;
      p.seconds += 0.05;
    }
    ids.forEach((id, j) => {
      const x = before[j],
        c = e.controllers.get(id),
        v = c.action?.values;
      if (!x || !v) {
        history[j] = {};
        return;
      }
      const pl = e.sim.actors[id].player;
      if (c.life === e.sim.actors[id].life) {
        if (x[11] !== pl.slot) {
          if (pl.slot) draws++;
          else returns++;
        } else if (pl.ammo[pl.slot] < Math.round(30 * x[9])) {
          if (pl.slot) secondaryShots++;
          else primaryShots++;
        }
      }
      const h = history[j];
      const visible = strategic ? camera[j].yaw !== null : x[25];
      if (strategic) {
        // Temporary evaluation data. The trainer aggregates by life, then
        // discards frame traces before writing results or sending metrics.
        if (!h.trace) traces.push((h.trace = []));
        const raw = camera[j];
        const events = e.events.filter((ev) => ev.from === id);
        h.trace.push([
          +visible,
          raw.yaw ?? 0,
          x[9],
          x[12],
          +raw.damage,
          raw.right ?? 0,
          e.sim.actors[id].yaw - raw.beforeYaw,
          e.sim.actors[id].pitch - raw.beforePitch,
          v[16],
          +events.some((ev) => ev.kind === "shot"),
          +events.some((ev) => ev.kind === "hit"),
        ]);
      }
      live++;
      if (h.keys && h.keys.some((b, i) => v[i + 2] !== b)) changes++;
      h.keys = v.slice(2, 6);
      fire += v[16];
      blind += v[16] * (1 - visible);
      if (visible && !h.visible && (strategic || !v[16]))
        h.contact = e.sim.tick;
      if (!visible) h.contact = null;
      if (v[16] && h.contact != null) {
        latency += (e.sim.tick - h.contact) / 60;
        contacts++;
        h.contact = null;
      }
      h.visible = visible;
      stall += +(Math.hypot(x[5], x[6]) < 0.03);
      visits.add(Math.floor(x[0] * 16) + "," + Math.floor(x[1] * 12));
      if (mode === "hardpoint" && Math.hypot(x[19], x[20]) * 32 <= game.radius)
        entered[zone] ??= points[zone].seconds;
    });
  }
  const scores = game.scores;
  const sum = (k) => ids.reduce((s, i) => s + e.sim.actors[i].stats[k], 0);
  return {
    mode,
    seed,
    operator: e.config.operator,
    side,
    ...(strategic && { traces }),
    // Every FFA seat fights every other seat. Compare all 16 cross-policy
    // placements within this match, counting a tie as half a point.
    ...(mode === "ffa"
      ? {
          margin:
            ids.reduce((s, i) => s + scores[i], 0) / 4 -
            all
              .filter((i) => i % 2 !== side)
              .reduce((s, i) => s + scores[i], 0) /
              4,
          placement:
            ids.reduce(
              (s, i) =>
                s +
                all
                  .filter((j) => j % 2 !== side)
                  .reduce(
                    (v, j) => v + (1 + Math.sign(scores[i] - scores[j])) / 2,
                    0,
                  ),
              0,
            ) / 16,
        }
      : { margin: scores[side] - scores[1 - side] }),
    scores: [...scores],
    points,
    entered,
    draws_per_min: (1200 * draws) / Math.max(1, live),
    returns_per_min: (1200 * returns) / Math.max(1, live),
    secondary_shots: secondaryShots,
    primary_shots: primaryShots,
    kills: sum("kills"),
    deaths: sum("deaths"),
    held: sum("held"),
    key_changes_sec: (20 * changes) / Math.max(1, live),
    idle: stall / Math.max(1, live),
    fire_rate: fire / Math.max(1, live),
    fire_without_sight: blind / Math.max(1, fire),
    cells: visits.size,
    contact_to_fire: contacts ? latency / contacts : null,
  };
}
const rows = [];
for (const mode of strategic
  ? [
      "tdm",
      "hardpoint",
      "elimination",
      ...(challenger.selfplay?.multimode ? ["ffa", "domination"] : []),
    ]
  : staticZone
    ? ["hardpoint"]
    : ["tdm", "hardpoint"])
  for (let i = Number(shard); i < Number(pairs); i += Number(shards))
    for (const side of [0, 1])
      rows.push(
        play(
          mode,
          (staticZone || novel
            ? 1830000000
            : suite === "v2"
              ? 1930020000
              : suite === "duel"
                ? 1750000000
                : 1680000000) +
            (i + 1) * 17123,
          side,
          i,
        ),
      );
console.log(JSON.stringify(rows));
