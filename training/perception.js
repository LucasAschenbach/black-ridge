// The local player defaults to 66 degrees vertical FOV. Use a fixed 16:9
// reference viewport so the same policy has the same inputs on every host.
import { bearing, range, ray } from "./interface.js";
import { clearPath, rivalScore } from "../src/game/match.js";

export function inCamera(p, q, pl, blocks) {
  const dx = q.x - p.x,
    dz = q.z - p.z,
    dy = q.eye - p.eye;
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw),
    f = -dx * s - dz * c;
  const pitch = p.pitch + (pl.recovery ?? 0) + 0.19 * (pl.kick ?? 0);
  const depth = f * Math.cos(pitch) + dy * Math.sin(pitch);
  const fov =
    (66 + (pl.motion.fov || 0)) * (1 - p.zoom) + pl.kits[p.slot].fov * p.zoom;
  const half = depth * Math.tan((fov * Math.PI) / 360);
  if (
    depth <= 0 ||
    Math.abs(dx * c - dz * s) > (half * 16) / 9 ||
    Math.abs(dy * Math.cos(pitch) - f * Math.sin(pitch)) > half
  )
    return false;
  return clearPath(p, q, blocks);
}

// Reconstruct the loudest anonymous cue from the same gain curves as foley.js.
// Private stride accumulators never enter the policy.
export function listen(sim, a, state, events, blocks) {
  const steps = (state.steps ??= new Map());
  let sound;
  const p = { ...a.p, yaw: a.yaw };
  for (const b of sim.actors) {
    if (a === b || b.vacant) continue;
    const old = steps.get(b.idx),
      stride = 0.68 + (b.idx % 4) * 0.035;
    const phase = old?.life === b.life ? old.phase + range(old, b.p) : 0;
    steps.set(b.idx, {
      life: b.life,
      x: b.p.x,
      z: b.p.z,
      phase: phase % stride,
    });
    const shot = events.some((e) => e.kind === "shot" && e.from === b.idx);
    const d = range(p, b.p);
    if (!shot && (phase < stride || d >= 23 || b.hp <= 0)) continue;
    const clear = clearPath(b.p, p, blocks);
    const gain = shot
      ? Math.min(0.56, 6 / (d + 6)) * (clear ? 1 : 0.55)
      : 0.51 * (1 - d / 23) ** 1.65 * (clear ? 1 : 0.41);
    if (gain > (sound?.gain ?? 0))
      sound = { gain, pan: -Math.sin(bearing(p, b.p)), shot };
  }
  return sound;
}

export function extras(p, visible, state, g, time, sound) {
  const tracks = (state.tracks ??= new Map());
  for (const v of visible) {
    const last = tracks.get(v.id),
      dt = time - (last?.time ?? -10);
    const velocity = dt > 0 && dt < 0.09;
    tracks.set(v.id, {
      ...v,
      time,
      vx: velocity ? (v.x - last.x) / dt : 0,
      vz: velocity ? (v.z - last.z) / dt : 0,
    });
  }
  const features = [];
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw);
  for (const [id, v] of tracks) {
    const age = time - v.time;
    if (age >= 4) {
      tracks.delete(id);
      continue;
    }
    const b = bearing(p, v);
    features.push(
      v.team === p.team ? -1 : 1,
      1 - age / 4,
      Math.sin(b),
      Math.cos(b),
      range(p, v) / 32,
      v.eye - p.eye,
      (v.vx * c - v.vz * s) / 6,
      (-v.vx * s - v.vz * c) / 6,
    );
  }
  while (features.length < 56) features.push(0);
  for (let i = 0; i < 12; i++)
    features.push(ray(p, p.yaw + ((i + 0.5) * Math.PI) / 6));
  features.push(
    (g.scores[p.team] -
      (g.mode === "ffa" ? rivalScore(g, p.team) : g.scores[1 - p.team])) /
      g.limit,
    1 - g.seconds / g.duration,
    +!!g.tdm,
    sound ? (sound.shot ? 1 : -1) : 0,
  );
  return features.map((v) => Math.max(-3, Math.min(3, v)));
}
