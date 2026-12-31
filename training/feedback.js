// Inputs rendered to the player. Keep only the bearing at impact, never track
// the attacker's movement after the cue. A missing bearing stays unknown.
export const feedbackVersion = "ridge-2";
export const feedbackNames = [
  "damageTaken",
  "damageFlash",
  "threatRight",
  "threatFront",
  "hitMarker",
  "soundType",
];
export function angleAtImpact(victim, shooter) {
  return Math.atan2(shooter.x - victim.x, victim.z - shooter.z);
}
export function feedback(hp, previous, yaw, flash, angle, marker, sound) {
  const strength = Math.min(1, Math.max(0, flash || 0) * 1.7);
  const direction = Number.isFinite(angle) ? strength : 0;
  const relative = direction ? angle + yaw : 0;
  return [
    Math.max(0, (previous - hp) / 100),
    strength,
    Math.sin(relative) * direction,
    Math.cos(relative) * direction,
    +(marker > 0),
    sound == null ? 0 : sound.shot ? 1 : -1,
  ];
}
export function liveFeedback(sim, a, state, events, sound) {
  const time = sim.tick / 60;
  for (const e of events) {
    if (e.kind !== "hit") continue;
    if (e.to === a.idx) {
      state.impact = time;
      state.angle = angleAtImpact(a.p, sim.actors[e.from].p);
    }
    if (e.from === a.idx)
      state.markerUntil = time + (e.dead || e.critical ? 0.26 : 0.15);
  }
  const result = feedback(
    a.hp,
    state.prevHp ?? a.hp,
    a.yaw,
    0.85 - 0.7 * (time - (state.impact ?? -10)),
    state.angle,
    (state.markerUntil ?? 0) - time,
    sound,
  );
  state.prevHp = a.hp;
  return result;
}
// Historical network snapshots have hit events and poses but no HUD bearing.
// Use the most recent pose at or before the hit, only once the flash is visible.
export function recordedFeedback(world, events, self) {
  const hits = events.filter((e) => e.kind === "hit" && e.target === self);
  const poses = new Map();
  let i = 0,
    j = 0,
    angle,
    last = -Infinity;
  return (p, prev, sound) => {
    while (i < hits.length && hits[i].us <= p.us) {
      const hit = hits[i++];
      while (j < world.length && world[j].us <= hit.us) {
        const v = world[j++];
        poses.set(v.id, v);
      }
      const a = poses.get(self),
        b = poses.get(hit.actor);
      angle =
        a && b && Math.min(a.us, b.us) >= hit.us - 100000
          ? angleAtImpact(a, b)
          : null;
      last = hit.us;
    }
    const bearing = Number.isFinite(p.incoming)
      ? p.incoming
      : p.us - last <= 1220000
        ? angle
        : null;
    return feedback(
      p.hp,
      prev?.hp ?? p.hp,
      p.yaw,
      p.blood,
      bearing,
      p.hitTime,
      sound,
    );
  };
}
