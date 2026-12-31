// All delays and motion limits are in 50 ms policy steps. Seed by seat, not
// simulation RNG, so perception never changes bullet dispersion or spawns.
import { bearing, range } from "./interface.js";
import { liveFeedback } from "./feedback.js";
import { clearPath } from "../src/game/match.js";
import { reloadCues } from "../src/weapons/weapon-motion.js";
import { spread } from "../src/game/combat.js";

const rad = Math.PI / 180;
const clip = (x, bound) => Math.max(-bound, Math.min(bound, x));
const bin = (x, step) => Math.round(x / step) * step;

export function profile(settings, seed, id) {
  if (!settings || settings.unrestricted?.includes(id)) return null;
  let hash = Math.imul(seed ^ Math.imul(id + 1, 0x9e3779b9), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 16), 0xc2b2ae35);
  let u = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  const p =
    settings.profiles.find((item) => (u -= item.weight) < 0) ??
    settings.profiles.at(-1);
  const ramp = settings.ramp ?? 1;
  return {
    name: p.name,
    vision: Math.round(p.vision * ramp),
    cue: Math.round(p.cue * ramp),
    speed: 0.73 * (1 - ramp) + rad * p.speed * ramp,
    acceleration: 1.46 * (1 - ramp) + rad * p.acceleration * ramp,
    noise: p.noise * ramp,
    persistence: settings.persistence,
    // Older exports tied smoothing to noise persistence.
    inertia: (settings.inertia ?? 0.5 * settings.persistence) * ramp,
    bins: settings.angularBinDeg.map((v) => v * rad * ramp),
    features: [(p.vision * ramp) / 5, p.noise * ramp * 5, ramp],
  };
}

// The sampled PPO action stays untouched. This is a deterministic transition
// given that action, the seat's motor state and its independent random stream.
export function execute(values, p, state, random) {
  const prior = (state.motion ??= [0, 0]);
  const error = (state.error ??= [0, 0]);
  const out = Array.from(values);
  const r = Math.sqrt(-2 * Math.log(1 - random()));
  const phi = 2 * Math.PI * random();
  const rho = p.persistence;
  const innovation = r * Math.sqrt(1 - rho * rho);
  for (let i = 0; i < 2; i++) {
    error[i] =
      rho * error[i] + innovation * (i ? Math.sin(phi) : Math.cos(phi));
    const requested = clip(out[i], i ? 0.4 : 0.6);
    out[i] = clip(
      requested + p.noise * Math.abs(requested) * error[i],
      i ? 0.4 : 0.6,
    );
  }
  const speed = Math.hypot(out[0], out[1]);
  if (speed > p.speed) for (let i = 0; i < 2; i++) out[i] *= p.speed / speed;
  const acceleration = Math.hypot(out[0] - prior[0], out[1] - prior[1]);
  // The acceleration limit still applies when smoothing is disabled.
  const fraction = Math.min(
    1 - p.inertia,
    p.acceleration / (acceleration || 1e-12),
  );
  for (let i = 0; i < 2; i++)
    out[i] = prior[i] += (out[i] - prior[i]) * fraction;
  return out;
}

function delay(queue, snapshot, steps, tick) {
  // Probe fixtures can replace the observation at the same tick.
  if (queue.at(-1)?.tick === tick) queue.pop();
  queue.push({ tick, snapshot });
  if (queue.length > steps + 1) queue.shift();
  return queue.length > steps ? queue[0].snapshot : undefined;
}

function estimate(p, b, profile) {
  if (!profile.bins[0]) return b;
  const d = range(p, b);
  const theta = p.yaw + bin(bearing(p, b), profile.bins[0]);
  const pitch =
    p.pitch +
    bin(Math.atan2(b.eye - 0.18 - p.eye, d) - p.pitch, profile.bins[1]);
  const distance = Math.max(0.25, bin(d, d < 10 ? 0.25 : d < 20 ? 0.5 : 1));
  return {
    id: b.id,
    life: b.life,
    team: b.team,
    x: p.x - distance * Math.sin(theta),
    z: p.z - distance * Math.cos(theta),
    eye: p.eye + 0.18 + distance * Math.tan(pitch),
  };
}

// Same local radar footprint and shot reveal as the network HUD. Coarse
// egocentric sectors encode team and range, never a fire-control target.
function radar(sim, a, p, state, events, blocks) {
  const revealed = (state.revealed ??= new Map());
  for (const e of events)
    if (e.kind === "shot") {
      const b = sim.actors[e.from];
      if (b) revealed.set(b.idx, { until: sim.tick + 69, life: b.life });
    }
  const bins = Array(16).fill(0);
  for (const b of sim.actors) {
    if (b === a || b.vacant || b.hp <= 0) continue;
    const theta = bearing(p, b.p),
      d = range(p, b.p);
    if (
      Math.max(Math.abs(Math.cos(theta)), Math.abs(Math.sin(theta))) * d >
      143 / 6.1
    )
      continue;
    const ping = revealed.get(b.idx);
    const enemy = b.team !== a.team;
    if (
      enemy &&
      !(ping?.life === b.life && ping.until > sim.tick) &&
      !(Math.cos(theta) > 0.72 && clearPath(p, b.p, blocks))
    )
      continue;
    const k = (enemy ? 0 : 8) + ((Math.round((theta * 4) / Math.PI) + 8) % 8);
    bins[k] = Math.max(bins[k], d < 6 ? 1 : d < 14 ? 0.66 : 0.33);
  }
  return bins;
}

// Only sound events the network client actually plays. No actor ID, team,
// ammo, progress or reload duration reaches the listener.
function handling(sim, a, p, state, blocks) {
  const progress = (state.reloads ??= new Map());
  let pan = 0,
    gain = 0;
  for (const b of sim.actors) {
    const pl = b.player;
    if (!pl || b === a) continue;
    if (b.vacant || b.hp <= 0 || !pl.loading) {
      progress.delete(b.idx);
      continue;
    }
    const now = 1 - pl.loading / pl.loadingDuration,
      prev = progress.get(b.idx) ?? 0;
    progress.set(b.idx, now);
    const d = range(p, b.p);
    if (d >= 13) continue;
    const motion = pl.reloadMotion,
      kit = pl.kits[pl.slot];
    reloadCues(
      kit,
      prev,
      now,
      motion.shells ?? kit.mag,
      motion.chamber ?? true,
      (_, strength) => {
        const volume =
          0.47 *
          (1 - d / 13) ** 2 *
          (clearPath(p, b.p, blocks) ? 1 : 0.32) *
          strength;
        if (volume > gain) {
          gain = volume;
          pan = -Math.sin(bearing(p, b.p));
        }
      },
    );
  }
  const level = bin(gain, 1 / 64);
  return [level ? bin(pan, 1 / 16) : 0, level];
}

// Sample the remote animation while actually in view, before buffering.
// Facing is coarse and relative to the observer at that instant.
function pose(p, b, events) {
  const yaw = b.player ? b.yaw : b.yaw + Math.PI;
  const facing = Math.cos(bearing({ ...b.p, yaw }, p));
  const motion = b.player?.motion;
  return [
    facing > 0.7 ? 1 : facing < -0.7 ? -1 : 0,
    motion?.proneWeight > 0.5
      ? 1
      : motion?.crouch > 0.5 || motion?.skid > 0.5
        ? 0.5
        : 0,
    +!!b.player?.loading,
    +events.some((e) => e.kind === "shot" && e.from === b.idx),
  ];
}

export function perceive(
  sim,
  a,
  p,
  visible,
  sound,
  state,
  events,
  blocks,
  profile,
) {
  const pl = a.player,
    game = sim.game;
  const feedback = liveFeedback(sim, a, state, events, sound);
  for (const e of events)
    if (e.kind === "hit" && e.from === a.idx) {
      if (e.dead) state.kill = sim.tick + 63;
      state.critical = e.critical;
    }
  const visual = delay(
    (state.visionQueue ??= []),
    {
      visible: visible.map((b) => ({
        ...estimate(p, b, profile),
        pose: pose(p, sim.actors[b.id], events),
      })),
      radar: radar(sim, a, p, state, events, blocks),
      scores: [...game.scores],
      points: game.points?.map(({ owner, capturing, progress, contested }) => ({
        owner,
        capturing,
        progress: Math.round(progress * 100) / 100,
        contested,
      })),
      owner: game.owner,
      zone: game.zone,
    },
    profile.vision,
    sim.tick,
  );
  const cue = delay(
    (state.cueQueue ??= []),
    {
      sound: sound && {
        ...sound,
        pan: bin(sound.pan, 1 / 16),
        gain: bin(sound.gain, 1 / 64),
      },
      feedback,
      angle: Number.isFinite(state.angle)
        ? bin(state.angle, Math.PI / 16)
        : null,
      handling: handling(sim, a, p, state, blocks),
      hp: a.hp,
      reserve: [...pl.reserve],
      critical: +!!(feedback[4] && state.critical),
      kill: +(state.kill > sim.tick),
    },
    profile.cue,
    sim.tick,
  );
  state.initial ??= { hp: a.hp, reserve: [...pl.reserve] };
  p.hp = cue?.hp ?? state.initial.hp;
  const reserves = cue?.reserve ?? state.initial.reserve;
  p.reserve = reserves[pl.slot];
  const f = cue?.feedback.slice() ?? Array(6).fill(0);
  if (Number.isFinite(cue?.angle)) {
    f[2] = f[1] * Math.sin(cue.angle + a.yaw);
    f[3] = f[1] * Math.cos(cue.angle + a.yaw);
  }
  // Score, reserve rewards and damage all have latency too. Otherwise the
  // policy could infer a hit immediately from a different input channel.
  const scores = visual?.scores ?? game.scores.map(() => 0);
  const owner = visual?.zone === game.zone ? visual.owner : -1;
  const bloom =
    spread(pl.kits[pl.slot].profile, 0, pl.motion, pl.recovery, pl.burst) * 14 +
    pl.kick * 6;
  return {
    visible: visual?.visible ?? [],
    sound: cue?.sound,
    feedback: f,
    angle: cue?.angle,
    scores,
    points: visual?.points,
    owner,
    reserves,
    extra: [
      ...(visual?.radar ?? Array(16).fill(0)),
      cue?.critical ?? 0,
      cue?.kill ?? 0,
      Math.max(0, Math.ceil(a.protectedUntil - game.seconds)) / 3,
      pl.zoom > 0.62 && pl.kits[pl.slot].scoped ? 0 : clip(bloom, 3),
      +!!pl.motion.vault,
      +!!pl.motion.slide,
      pl.motion.lean,
      pl.kick,
    ],
    handling: cue?.handling ?? [0, 0],
  };
}
