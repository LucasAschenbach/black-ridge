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
const novel = ["novel", "joint"].includes(suite);
const scripted = reference === "league";
function play(mode, seed, side, index) {
  const all = [0, 1, 2, 3, 4, 5, 6, 7],
    ids = all.filter((i) => i % 2 === side);
  const e = new Environment(
    {
      seed,
      ...(novel && { domain: "novel" }),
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
    for (let i = 0; i < 3; i++) e.tick();
    if (!game.tdm) {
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
      live++;
      if (h.keys && h.keys.some((b, i) => v[i + 2] !== b)) changes++;
      h.keys = v.slice(2, 6);
      fire += v[16];
      blind += v[16] * (1 - x[25]);
      if (x[25] && !h.visible && !v[16]) h.contact = e.sim.tick;
      if (!x[25]) h.contact = null;
      if (v[16] && h.contact != null) {
        latency += (e.sim.tick - h.contact) / 60;
        contacts++;
        h.contact = null;
      }
      h.visible = x[25];
      stall += +(Math.hypot(x[5], x[6]) < 0.03);
      visits.add(Math.floor(x[0] * 16) + "," + Math.floor(x[1] * 12));
      if (!game.tdm && Math.hypot(x[19], x[20]) * 32 <= game.radius)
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
    margin: scores[side] - scores[1 - side],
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
for (const mode of staticZone ? ["hardpoint"] : ["tdm", "hardpoint"])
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
