import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { spawn, hardpoint, orders, resetBot, runBot } from "../match.js";
const blocks = JSON.parse(
  readFileSync(new URL("sector07.json", import.meta.url)),
);
const open = (x, z, r) =>
  !blocks.some(
    (b) =>
      b.h > 0 && Math.abs(x - b.x) < r + b.w && Math.abs(z - b.z) < r + b.d,
  );
export const world = { open, blocks };
const rules = { rate: 0.86, reaction: 0.51, accuracy: 1.1 };
export function simulate(seed, seconds = 300, trace = null) {
  let state = seed;
  const random = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const game = hardpoint(),
    actors = Array.from({ length: 8 }, (_, idx) => {
      const team = idx < 4 ? 1 : 0,
        slot = idx % 4;
      const a = {
        idx,
        team,
        slot,
        p: { id: idx },
        lives: 0,
        visits: 0,
        idle: 0,
        stuck: 0,
      };
      resetBot(a, spawn(team, slot), open, random);
      return a;
    });
  const dt = 0.05;
  let contested = 0,
    empty = 0;
  while (!game.finished && game.seconds < seconds) {
    game.tick(dt, actors);
    if (game.owner === 2) contested += dt;
    if (game.owner === -1) empty += dt;
    orders(game, actors, open);
    for (const a of actors) {
      if (a.hp <= 0) {
        a.death += dt;
        if (a.death >= 3) {
          a.mode = null;
          resetBot(a, spawn(a.team, a.slot, ++a.lives), open, random);
        }
        continue;
      }
      const { x, z } = a.p;
      const { plan, target, hit } = runBot(a, actors, world, dt, rules, random);
      if (!open(a.p.x, a.p.z, 0.38))
        throw Error("Collision at " + JSON.stringify(a.p));
      if (trace && (a.mode !== plan.mode || a.source !== plan.source)) {
        trace({
          time: +game.seconds.toFixed(2),
          bot: a.idx,
          life: a.lives,
          mode: plan.mode,
          intent: plan.intent,
          source: plan.source,
          confidence: +plan.confidence.toFixed(2),
          destination: plan.destination,
        });
      }
      a.mode = plan.mode;
      a.source = plan.source;
      if (game.inside(a.p)) a.visits += dt;
      if (Math.hypot(a.p.x - x, a.p.z - z) < 0.01 && plan.mode === "contest")
        a.idle += dt;
      else a.idle = 0;
      a.stuck = Math.max(a.stuck, a.idle);
      if (hit) {
        target.hp -= 22;
        target.stagger = 0.12;
      }
    }
  }
  return {
    seed,
    scores: [game.score(0), game.score(1)],
    duration: Math.round(game.seconds),
    empty: Math.round(empty),
    contested: Math.round(contested),
    respawns: actors.reduce((n, a) => n + a.lives, 0),
    participation: actors.map((a) => Math.round(a.visits)),
    worstStall: +Math.max(...actors.map((a) => a.stuck)).toFixed(2),
  };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  // npm run simulate -- --trace 7 2   (seed 7, bot 2)
  if (process.argv[2] === "--trace") {
    const bot = Number(process.argv[4] ?? 0);
    const summary = simulate(Number(process.argv[3] ?? 1), 300, (event) => {
      if (event.bot === bot) console.log(JSON.stringify(event));
    });
    console.log(JSON.stringify(summary));
  } else {
    for (let i = 1; i <= Number(process.argv[2] || 3); i++)
      console.log(JSON.stringify(simulate(i)));
  }
}
