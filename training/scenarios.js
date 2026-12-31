// Lab-only scenarios. The live multiplayer rules and spawn tables stay intact.
import { open, blocks } from "../multiplayer/simulation.js";
import { clearPath, resetBot } from "../src/game/match.js";
import { makeField } from "../src/game/navigation.js";
import { range } from "./interface.js";

let field;
function reachable(x, z) {
  if (!field) {
    field = makeField(open);
    field.refresh(0, 19);
  }
  return (
    Math.abs(x) < 26 &&
    Math.abs(z) < 21 &&
    open(x, z, 0.5) &&
    field.reachable(x, z)
  );
}
function position(sim, a, p, yaw) {
  if (a.player) {
    a.player.reset(p.x, p.z);
    Object.assign(a.p, p);
    a.yaw = yaw;
  } else {
    resetBot(a, p, open, sim.random);
    a.yaw = yaw + Math.PI;
  }
}
function randomSpawn(sim, a, random) {
  // Prefer occlusion. Keep a safe, separated fallback if all lanes are exposed.
  let fallback;
  for (let i = 0; i < 64; i++) {
    const p = {
      x: random() * 42 - 21,
      z: (8 + random() * 12) * (a.team ? -1 : 1),
    };
    if (!reachable(p.x, p.z)) continue;
    const others = sim.actors.filter((b) => b !== a && !b.vacant && b.hp > 0);
    if (others.some((b) => range(p, b.p) < (b.team === a.team ? 2 : 8)))
      continue;
    fallback = p;
    if (!others.some((b) => b.team !== a.team && clearPath(p, b.p, blocks)))
      break;
  }
  if (fallback)
    position(
      sim,
      a,
      fallback,
      Math.atan2(fallback.x, fallback.z) + 0.9 * (random() - 0.5),
    );
}

// Put a live opponent in the learner's base or on its flank. No scripted
// hit/forced turn. Both agents decide from the first simulation tick.
function contact(sim, config, random) {
  const [a, b] = config.pair.map((i) => sim.actors[i]);
  if (!a.player || !b.player || a.team === b.team || a.vacant || b.vacant)
    throw Error("Invalid encounter pair");
  for (let i = 0; i < 100; i++) {
    const yaw = a.team * Math.PI + (random() - 0.5) * 1.2;
    const flank = config.start === "flank";
    const theta =
      yaw +
      (random() < 0.5 ? -1 : 1) *
        (flank ? 1.7 + random() * 1.3 : 0.1 + random() * 0.55);
    const distance = 2.5 + random() * 4;
    const p = {
      x: random() * 32 - 16,
      z: (a.team ? -1 : 1) * (flank ? random() * 14 : 15 + random() * 5),
    };
    const q = {
      x: p.x - distance * Math.sin(theta),
      z: p.z - distance * Math.cos(theta),
    };
    if (
      !reachable(p.x, p.z) ||
      !reachable(q.x, q.z) ||
      !clearPath(p, q, blocks)
    )
      continue;
    if (
      sim.actors.some(
        (v) =>
          v !== a &&
          v !== b &&
          !v.vacant &&
          Math.min(range(p, v.p), range(q, v.p)) < 1.6,
      )
    )
      continue;
    position(sim, a, p, yaw);
    position(sim, b, q, theta + Math.PI + (random() - 0.5) * 0.4);
    a.protectedUntil = b.protectedUntil = 0;
    if (random() < 0.5) a.hp = Math.ceil(a.hp * (0.45 + 0.4 * random()));
    return true;
  }
  return false;
}

export function prepare(sim, config, random) {
  const { active, start } = config;
  if (active)
    for (const a of sim.actors) if (!active.includes(a.idx)) sim.vacant(a);
  if (config.mode === "ffa") {
    const count = sim.actors.filter((a) => !a.vacant).length;
    if (count < 2) throw Error("Need multiple FFA participants");
    // Use the game's spread-out spawns and live-player-aware respawns.
    return { sizes: [1, count - 1], contact: false };
  }
  const sizes = [0, 1].map(
    (side) => sim.actors.filter((a) => a.team === side && !a.vacant).length,
  );
  if (sizes.includes(0)) throw Error("Empty team");
  if (start && start !== "stock") {
    for (const a of sim.actors) if (!a.vacant) randomSpawn(sim, a, random);
    const deploy = sim.deploy.bind(sim);
    sim.deploy = (a) => {
      deploy(a);
      if (!a.vacant) randomSpawn(sim, a, random);
    };
  }
  if (config.mode === "elimination") {
    // Reuse team combat and the clock. Dead seats stay out until the next
    // match. Fraction eliminated gives symmetric scoring in outnumbered games.
    const advance = sim.advance.bind(sim);
    sim.advance = () => {
      if (sim.game.finished) return;
      advance();
      const alive = [0, 0];
      for (const a of sim.actors) {
        if (a.hp <= 0) a.vacant = true;
        else alive[a.team]++;
      }
      if (alive.includes(0)) sim.game.finished = true;
      // Use one scoring convention throughout. Changing units on the last
      // tick would turn earlier kills into a negative terminal score delta.
      sim.game.scores[0] = 1 - alive[1] / sizes[1];
      sim.game.scores[1] = 1 - alive[0] / sizes[0];
    };
  }
  return {
    sizes,
    contact:
      start === "contact" || start === "flank"
        ? contact(sim, config, random)
        : false,
  };
}
