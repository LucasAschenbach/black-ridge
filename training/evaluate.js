import { Environment } from "./environment.js";
import { wrap } from "./interface.js";
export function evaluate(config, model) {
  const env = new Environment({ ...config, seats: model ? [0] : [] }, model);
  const a = env.sim.actors[0];
  let shots = 0,
    hits = 0,
    turn = 0,
    steps = 0,
    moving = 0,
    distance = 0,
    fire = 0,
    visible = 0,
    stalled = 0,
    maxStall = 0;
  const cells = new Set();
  while (!env.sim.game.finished) {
    const x = a.p.x,
      z = a.p.z,
      yaw = a.yaw,
      life = a.life;
    const seen = env.controllers.get(0)?.obs?.x[25];
    env.step();
    for (const e of env.events)
      if (e.from === 0) {
        shots += +(e.kind === "shot");
        hits += +(e.kind === "hit");
      }
    if (a.life !== life || a.hp <= 0) {
      stalled = 0;
      continue;
    }
    const delta = Math.hypot(a.p.x - x, a.p.z - z);
    steps++;
    turn += Math.abs(wrap(a.yaw - yaw));
    distance += delta;
    visible += +!!seen;
    fire += +!!env.controllers.get(0)?.action?.values[16];
    moving += +(delta > 0.02);
    stalled = delta < 0.01 ? stalled + 1 : 0;
    maxStall = Math.max(maxStall, stalled);
    cells.add(Math.floor(a.p.x / 2) + "," + Math.floor(a.p.z / 2));
  }
  const [blue, red] = env.sim.game.scores;
  return {
    ...config,
    kind: model ? (model.architecture ?? "GRU") : "Scripted",
    kills: a.stats.kills,
    deaths: a.stats.deaths,
    damage: a.stats.damage,
    held: a.stats.held,
    shots,
    accuracy: hits / Math.max(1, shots),
    win: +(blue > red),
    margin: blue - red,
    distance,
    cells: cells.size,
    maxStall: maxStall / 20,
    moveRate: moving / Math.max(1, steps),
    yawDegrees: (turn * 180) / Math.PI / Math.max(1, steps),
    ...(model
      ? {
          fireRate: fire / Math.max(1, steps),
          visibleRate: visible / Math.max(1, steps),
        }
      : {}),
  };
}
export function suite(seeds = [7, 17, 47], duration = 60) {
  return seeds.flatMap((seed) =>
    ["match", "duel", "cover", "behind", "reload", "crossfire", "tdm"].map(
      (name) => ({
        seed,
        scenario: name === "tdm" ? "match" : name,
        mode: name === "match" ? "hardpoint" : "tdm",
        duration: ["match", "tdm"].includes(name) ? duration : 12,
      }),
    ),
  );
}
