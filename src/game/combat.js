// Game balance in world units. Spread is a radius on a plane one unit away.
function profile(
  hip,
  aimed,
  near,
  far,
  floor,
  critical,
  kick,
  focus,
  pellets = 1,
) {
  return { hip, aimed, near, far, floor, critical, kick, focus, pellets };
}
export const profiles = {
  assault: profile(0.038, 0.001, 19, 42, 0.56, 2, 0.006, 17),
  runner: profile(0.019, 0.005, 7, 23, 0.36, 1.55, 0.005, 23),
  scout: profile(0.084, 0, 44, 76, 0.87, 1.85, 0.024, 10),
  breach: profile(0.056, 0.037, 5, 15, 0.1, 1.2, 0.034, 15, 9),
  light: profile(0.027, 0.003, 9, 27, 0.46, 1.7, 0.009, 22),
  heavy: profile(0.039, 0.002, 13, 36, 0.5, 1.95, 0.016, 18),
};
// The first reach includes shouldering the gun over. Once the hand reaches
// the port, the shell carrier, both cameras and sound keep a steady beat.
export const shellClock = {
  open: 0.18,
  period: 0.36,
  start: 0.1,
  span: 0.88,
  seat: 0.529,
  recover: 0.12,
};
export const shellContact =
  shellClock.start + shellClock.span * shellClock.seat;

export function reloadDuration(kit, shells = kit.mag) {
  if (kit.art !== "shotgun") return 1.85;
  return shells > 0 ? shellClock.open + shellClock.period * shells : 0;
}

export function shellPhase(t, count) {
  if (t <= 0 || t >= 1 || count < 1) return t;
  const { open, period } = shellClock;
  const travel = period * count;
  const elapsed = t * (open + travel);
  // Ease the extra time out before the first contact. The slope at
  // the join is one, so the wrist doesn't hitch as it gathers speed.
  const u = Math.min(1, elapsed / (open + period * shellContact));
  return (elapsed - open * u * (2 - u)) / travel;
}

export function reloadTransfer(kit, count, before, after) {
  if (kit.art !== "shotgun") return after <= 0 ? count : 0;
  // The one-time reach is at the start, so contacts counted back from
  // the end are exactly one period apart even across a long frame.
  // Remaining magazine space changes at each contact and isn't a clock.
  const { period } = shellClock;
  const pending = (time) =>
    Math.max(
      0,
      Math.min(count, Math.ceil(time / period + shellContact - 1 - 1e-9)),
    );
  return pending(before) - pending(after);
}

// A trigger edge can stop the pump mid-pass. An empty tube must first
// accept one round. This is shared by solo, prediction and the server.
export function advanceReload(
  kit,
  count,
  before,
  dt,
  ammo,
  queued,
  cool,
  stop = false,
) {
  const pump = kit.art === "shotgun";
  const waiting = pump && queued > 0;
  const abort = pump && (stop || (waiting && ammo > 0));
  const next = Math.max(0, before - dt);
  const put = abort ? 0 : reloadTransfer(kit, count, before, next);
  if (abort || (waiting && put)) {
    // Let the receiver come level first. Never shorten the pump lockout
    // or buffer a shot through an entire preceding pump cycle.
    cool = Math.max(cool, shellClock.recover);
    queued = waiting && !stop ? shellClock.recover + 0.09 : 0;
    return { loading: 0, put: Math.min(1, put), queued, cool };
  }
  if (waiting) queued = 0.14;
  return { loading: next, put, queued, cool };
}
// Burst length is measured in shots. A deliberate pause resets the pattern
// even when the trigger was held across a frame boundary.
export function burstSpread(p, count) {
  if ((p.base ?? p) === profiles.assault)
    return Math.min(0.021, Math.max(0, count - 2) * 0.0042);
  if ((p.base ?? p) === profiles.runner)
    return Math.min(0.036, Math.max(0, count - 3) * 0.0045);
  return 0;
}
export function advanceFocus(value, dt, zoom, motion) {
  if (
    zoom < 0.84 ||
    motion.stride > 0.15 ||
    motion.height - (motion.ground ?? 0) > 0 ||
    motion.slide ||
    motion.vault
  )
    return 0;
  return Math.min(1, value + dt / 0.24);
}
export function spread(p, zoom, motion, recovery, count = 0) {
  const focus = zoom * zoom;
  const movement =
    motion.stride * ((p.base ?? p) === profiles.runner ? 0.14 : 0.43) +
    motion.skid +
    (motion.height - (motion.ground ?? 0) > 0.03 ? 1 : 0);
  const stance = 1 - 0.16 * motion.crouch - 0.2 * motion.proneWeight;
  return (
    (p.hip * (1 - focus) + p.aimed * focus) * stance +
    p.hip * movement * (1 - 0.79 * focus) +
    recovery * (0.48 - 0.35 * focus) +
    burstSpread(p, count) * (p.burst ?? 1) * stance
  );
}
export function hitValue(kit, distance, critical, focus = 0) {
  const p = kit.profile;
  if ((p.base ?? p) === profiles.scout && focus >= 1) return 100;
  const t = Math.max(0, Math.min(1, (distance - p.near) / (p.far - p.near)));
  return Math.round(
    kit.damage * (1 - t * (1 - p.floor)) * (critical ? p.critical : 1),
  );
}
// Each ring gets a new rotation, keeping the center and edges represented.
export function pattern(p, radius, visit, random = Math.random) {
  if (p.pellets === 1) {
    const a = random() * 2 * Math.PI,
      r = Math.sqrt(random()) * radius;
    visit(Math.cos(a) * r, Math.sin(a) * r);
    return;
  }
  visit(0, 0);
  const a = random() * 2 * Math.PI;
  for (let i = 1; i < p.pellets; i++) {
    const angle = a + i * 2.399963 + random() * 0.28;
    const r = radius * Math.sqrt((i + random()) / p.pellets);
    visit(Math.cos(angle) * r, Math.sin(angle) * r);
  }
}
export function danger(health) {
  return health <= 0 ? 0 : Math.max(0, 1 - health / 0.55);
}
