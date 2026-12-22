import { open, blocks } from "../multiplayer/simulation.js";
import { clearPath } from "../src/game/match.js";

// One random preference per life, independent of the action sampler or enemy state.
export function style(seed, id, life) {
  let n =
    (seed ^ Math.imul(id + 1, 0x9e3779b9) ^ Math.imul(life, 0x85ebca6b)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return [n & 1 ? 1 : -1, n & 2 ? 1 : -1];
}
export function cues(state, hp, sound, options, traits) {
  const values = (state.cues ??= [0, 0, 0, 0, 0, 0]);
  if (options.memory) {
    const drop = Math.max(0, ((state.hp ?? hp) - hp) / 100);
    state.hp = hp;
    values[0] = drop;
    values[1] = Math.max(drop, values[1] * 0.94);
    // Store the pan at hearing time, never recompute from hidden positions.
    for (const i of [2, 4]) {
      values[i] *= 0.9;
      values[i + 1] *= 0.9;
      if (sound && sound.shot === (i === 2) && sound.gain >= values[i + 1]) {
        values[i] = sound.pan * sound.gain;
        values[i + 1] = sound.gain;
      }
    }
  }
  return [...values, ...(options.style ? traits : [0, 0])];
}
export function placePair(sim, { defender, attacker, ids }) {
  const poses = [defender, attacker];
  const free = (x, z) =>
    Math.abs(x) < 30.8 &&
    Math.abs(z) < 21.5 &&
    open(x, z, 0.4) &&
    sim.actors.every(
      (a) =>
        ids.includes(a.idx) || a.vacant || Math.hypot(a.p.x - x, a.p.z - z) > 1,
    );
  if (
    !poses.every(
      ([x, z, yaw]) => [x, z, yaw].every(Number.isFinite) && free(x, z),
    )
  )
    return false;
  if (!clearPath(...poses.map(([x, z]) => ({ x, z })), blocks)) return false;
  for (const [j, id] of ids.entries()) {
    const a = sim.actors[id],
      [x, z, yaw] = poses[j];
    a.player.reset(x, z);
    Object.assign(a.p, { x, z });
    a.yaw = yaw;
  }
  return true;
}
