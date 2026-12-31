import { captureSeconds } from "../src/game/match.js";

// Per-seat memory. A new Environment starts empty. No opponent identities,
// hidden positions or privileged critic features enter this history.
export const memoryWidth = 24;
export const strategyWidth = memoryWidth + 16 + 8 + 6 + 3 + 3;
// Extension v6: two rule flags and three public capture-point records.
export const modeWidth = 20;
export function modeFeatures(game, actor, view) {
  const values = [+(game.mode === "ffa"), +(game.mode === "domination")];
  const { x, z } = actor.p,
    c = Math.cos(actor.yaw),
    s = Math.sin(actor.yaw);
  const side = (id) => (id == null || id < 0 ? 0 : id === actor.team ? 1 : -1);
  for (const [i, point] of (game.points ?? []).entries()) {
    const dx = point.x - x,
      dz = point.z - z;
    const state = view ? view.points?.[i] : point;
    values.push(
      (dx * c - dz * s) / 32,
      (-dx * s - dz * c) / 32,
      side(state?.owner),
      side(state?.capturing),
      (state?.progress ?? 0) / captureSeconds,
      +!!state?.contested,
    );
  }
  while (values.length < modeWidth) values.push(0);
  return values;
}
export const strategicTail = 56 + 6 + strategyWidth;

export function remember(history, a, tick, observation, angle) {
  // At most one sighting per half second and one damage record per decision.
  // Keep the injury *location* and HUD bearing separately. There is no range
  // estimate for an unseen shooter. A lethal hit is remembered across lives.
  if (history.tick !== tick) {
    history.tick = tick;
    while (history.events.length && tick - history.events[0].tick >= 5400)
      history.events.shift();
    const x = observation?.x;
    if (x?.[25] && tick >= (history.nextSight ?? 0)) {
      const yaw = a.yaw + x[26];
      history.events.push({
        tick,
        x: a.p.x - 32 * x[28] * Math.sin(yaw),
        z: a.p.z - 32 * x[28] * Math.cos(yaw),
        weight: 0.24,
      });
      history.nextSight = tick + 30;
    }
    if (a.hp <= 0 && history.deadLife !== a.life) {
      history.events.push({
        tick,
        x: a.p.x,
        z: a.p.z,
        weight: 1,
        damage: true,
      });
      history.deadLife = a.life;
    } else if (x?.[48] > 0) {
      history.events.push({
        tick,
        x: a.p.x,
        z: a.p.z,
        weight: Math.min(1, x[48] * 2),
        damage: true,
        angle: x[49] > 0 ? angle : null,
      });
    }
  }
  if (!observation) return;
  const bins = Array(memoryWidth).fill(0);
  const sector = (theta) => ((Math.round((theta * 4) / Math.PI) % 8) + 8) % 8;
  for (const event of history.events) {
    const dx = event.x - a.p.x,
      dz = event.z - a.p.z;
    const d = Math.hypot(dx, dz);
    const strength = event.weight * 2 ** ((event.tick - tick) / 1800);
    const i = (event.damage ? 8 : 0) + sector(Math.atan2(dx, -dz) + a.yaw);
    bins[i] += strength / (1 + d / 12);
    if (Number.isFinite(event.angle))
      bins[16 + sector(event.angle + a.yaw)] += strength / (1 + d / 6);
  }
  return bins.map(Math.tanh);
}
