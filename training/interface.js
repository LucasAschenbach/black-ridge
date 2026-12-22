// Both recorded and live observations use this body-relative, causal interface.
import { actions } from "../multiplayer/player.js";
import { zones } from "../src/game/match.js";
import blocks from "../tools/sector07.json" with { type: "json" };
export const buttons = [...actions.slice(0, 13), "aim", "fire"];
export const version = "ridge-1";
export const names = [
  "x",
  "z",
  "sinYaw",
  "cosYaw",
  "pitch",
  "rightSpeed",
  "forwardSpeed",
  "vertical",
  "hp",
  "ammo",
  "reserve",
  "secondary",
  "reload",
  "zoom",
  "cooldown",
  "crouch",
  "prone",
  "grounded",
  "sprint",
  "pointRight",
  "pointForward",
  "pointTime",
  "friendly",
  "hostile",
  "contested",
  "visible",
  "targetYaw",
  "targetPitch",
  "range",
  "memoryYaw",
  "memoryRange",
  "memoryConfidence",
  "allyYaw",
  "allyRange",
  "soundPan",
  "soundGain",
  ...Array.from({ length: 12 }, (_, i) => "depth" + i),
];
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, r = 1) => Math.max(-r, Math.min(r, v));
export const bearing = (p, t) => wrap(Math.atan2(p.x - t.x, p.z - t.z) - p.yaw);
export const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function ray(p, angle) {
  const dx = -Math.sin(angle) || 1e-9,
    dz = -Math.cos(angle) || 1e-9;
  let d = 24;
  for (const b of blocks) {
    if (b.h < 0.35 || b.minY > (p.eye ?? 1.65)) continue;
    const x = (b.x - p.x) / dx,
      z = (b.z - p.z) / dz,
      w = Math.abs(b.w / dx),
      h = Math.abs(b.d / dz);
    const enter = Math.max(0, x - w, z - h);
    if (enter < d && enter < Math.min(x + w, z + h)) d = enter;
  }
  return d / 24;
}
export function observe(p, visible, game, state, time, sound) {
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw);
  const right = (x, z) => x * c - z * s,
    forward = (x, z) => -x * s - z * c;
  const goal = game && zones[game.zone],
    gx = goal ? goal.x - p.x : 0,
    gz = goal ? goal.z - p.z : 0;
  const foes = visible
    .filter((v) => v.team !== p.team)
    .sort((a, b) => Math.abs(bearing(p, a)) - Math.abs(bearing(p, b)));
  const ally = visible
    .filter((v) => v.team === p.team)
    .sort((a, b) => range(a, p) - range(b, p))[0];
  const t = foes[0];
  if (t) state.last = { x: t.x, z: t.z, time };
  const m = state.last && time - state.last.time < 4 ? state.last : null;
  const vector = [
    p.x / 32,
    p.z / 24,
    s,
    c,
    p.pitch,
    right(p.vx, p.vz) / 6,
    forward(p.vx, p.vz) / 6,
    p.vy / 6,
    p.hp / 100,
    p.ammo / 30,
    p.reserve / 150,
    p.slot,
    +!!p.loading,
    p.zoom,
    p.cool,
    p.low,
    p.prone,
    p.grounded,
    p.run,
    right(gx, gz) / 32,
    forward(gx, gz) / 32,
    goal ? game.remaining / 60 : 0,
    +(!!goal && game.owner === p.team),
    +(!!goal && [0, 1].includes(game.owner) && game.owner !== p.team),
    +(!!goal && game.owner === 2),
    +!!t,
    t ? bearing(p, t) : 0,
    t ? Math.atan2(t.eye - 0.18 - p.eye, range(p, t)) - p.pitch : 0,
    t ? range(p, t) / 32 : 0,
    m ? bearing(p, m) / Math.PI : 0,
    m ? range(p, m) / 32 : 0,
    m ? 1 - (time - m.time) / 4 : 0,
    ally ? bearing(p, ally) : 0,
    ally ? range(p, ally) / 32 : 0,
    sound?.pan ?? 0,
    sound?.gain ?? 0,
  ];
  for (let i = 0; i < 12; i++) vector.push(ray(p, p.yaw + (i * Math.PI) / 6));
  if (vector.length !== names.length || !vector.every(Number.isFinite))
    throw Error("invalid observation");
  return vector.map((v) => clamp(v, 3));
}
export function label(before, after, mask) {
  return [
    clamp(wrap(after.yaw - before.yaw), 0.6),
    clamp(after.pitch - before.pitch, 0.4),
    ...buttons.map((_, i) => (mask >> (i < 13 ? i : i + 1)) & 1),
  ];
}
export function packet(a, values, tick, previous) {
  let mask = 0;
  for (let i = 0; i < 13; i++) if (values[2 + i]) mask |= 1 << i;
  const flags = +!!values[15] + 2 * !!values[16];
  return {
    seq: a.lastSeq + 1,
    life: a.life,
    tick,
    mask,
    press: mask & ~previous.mask,
    flags: flags | (flags & 2 && !(previous.flags & 2) ? 4 : 0),
    yaw: a.yaw + clamp(values[0], 0.6) / 3,
    pitch: clamp(a.pitch + clamp(values[1], 0.4) / 3, 1.4),
  };
}
