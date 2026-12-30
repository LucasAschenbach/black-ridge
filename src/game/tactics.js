// Only public flag state and live teammates enter the assignment. A teammate
// already capping counts even if a human or a learned policy controls them.
export function assignFlags(game, actors, team) {
  const squad = actors.filter((a) => a.team === team && a.hp > 0);
  const available = squad.filter((a) => a.brain);
  if (!available.length) return;
  const flags = game.points;
  const coverage = flags.map(
    (point) =>
      squad.filter(
        (a) =>
          !a.brain &&
          Math.hypot(point.x - a.p.x, point.z - a.p.z) <= game.radius,
      ).length,
  );
  const owned = flags.filter((p) => p.owner === team).length;
  // Compare entire assignments (at most 3^4). Taking the closest defender
  // first can strand the only teammate near a different vulnerable flag.
  const penalty = [];
  const scores = flags.map((point, i) => {
    const friendly = point.owner === team;
    const threat = point.contested || point.capturing === (team ^ 1);
    let value = point.owner < 0 ? 36 : 39;
    if (friendly) value = owned >= 2 ? 23 : 12;
    if (threat) value = friendly ? 48 : 41;
    penalty[i] = threat ? 14 : friendly ? 25 : 20;
    return available.map((bot) => {
      const dist = Math.hypot(point.x - bot.p.x, point.z - bot.p.z);
      const stay = bot.order?.index === i ? 6 : 0;
      const finish =
        dist <= game.radius && (point.capturing === team || point.contested)
          ? 26
          : 0;
      const travel =
        Math.max(0, dist - game.radius) / (bot.brain.personality?.pace ?? 1);
      // Break close calls in favour of the usual defender. A threatened
      // flag, a capture in progress or a shorter route still wins out.
      const style = bot.brain.personality?.style;
      const guard =
        friendly && !threat
          ? style === "Sentry"
            ? 3
            : style === "Hunter"
              ? -2
              : 0
          : 0;
      return value + stay + finish + guard - travel * 0.75;
    });
  });
  const assignment = [];
  let best = -Infinity;
  function compare(j, score) {
    if (j === available.length) {
      if (score > best) {
        best = score;
        for (let k = 0; k < j; k++) available[k].flag = assignment[k];
      }
      return;
    }
    for (let i = 0; i < flags.length; i++) {
      assignment[j] = i;
      const marginal = scores[i][j] - coverage[i] * penalty[i];
      coverage[i]++;
      compare(j + 1, score + marginal);
      coverage[i]--;
    }
  }
  compare(0, 0);
  for (const bot of available) bot.reviewFlag = game.seconds + 0.75;
}

// Find separated firing positions inside the scoring circle. Look toward
// an open entrance rather than staring at the nearest container. Sample only
// when taking a new assignment, never during the per-frame aim update.
export function station(bot, actors, zone, approach, radius, open) {
  const phase = bot.route?.phase ?? 0;
  const angle =
    approach + [0, -1.35, 2.95, 1.35][bot.slot] + Math.sin(phase) * 0.55;
  const preferred = approach + Math.PI + [0, -0.95, 0.32, 0.95][bot.slot];
  let best = -Infinity;
  let result = { x: zone.x, z: zone.z, radius: 1, look: preferred };
  for (const offset of [0, 0.65, -0.65, 1.3, -1.3, Math.PI]) {
    for (const r of [2.15, 1.15]) {
      const x = zone.x + Math.sin(angle + offset) * r;
      const z = zone.z + Math.cos(angle + offset) * r;
      if (!open(x, z, 0.55)) continue;
      let separation = 2.6;
      for (const ally of actors) {
        if (ally === bot || ally.team !== bot.team || ally.hp <= 0) continue;
        const anchor = ally.order ?? ally.p;
        separation = Math.min(
          separation,
          Math.hypot(x - anchor.x, z - anchor.z),
        );
      }
      let look = preferred,
        sight = -Infinity;
      for (const turn of [0, 0.68, -0.68, 1.4, -1.4]) {
        const yaw = preferred + turn;
        let length = 1;
        while (
          length < 10 &&
          open(
            x + Math.sin(yaw) * length,
            z + Math.cos(yaw) * length,
            0.22,
            1.4,
          )
        )
          length += 1.5;
        const value = length - 3 * Math.abs(turn);
        if (value > sight) {
          sight = value;
          look = yaw;
        }
      }
      const score = separation * 2 + sight * 0.32 - Math.abs(offset) + r * 0.3;
      if (score > best) {
        best = score;
        result = { x, z, radius: radius - r, look };
      }
    }
  }
  return result;
}
