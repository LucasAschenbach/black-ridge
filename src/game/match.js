import { inView, makeBrain, lossLifetime } from "./bots.js";

export const zones = [
  { name: "Crane Lane", x: 0, z: 0 },
  { name: "Freight Hall", x: -12, z: 3 },
  { name: "Turbine Hall", x: 14, z: -7 },
  { name: "West Transfer", x: -26, z: 1 },
  { name: "Spillway", x: 23, z: -7 },
];
const starts = [
  [
    [0, 19],
    [-9, 14],
    [5, 14],
    [-4, 15],
  ],
  [
    [6, -17],
    [4, -14],
    [-6, -14],
    [13, -14],
  ],
];
export function spawn(team, slot, round = 0) {
  const [x, z] = starts[team][(slot + round) % 4];
  return { x, z };
}
export function hardpoint({
  duration = 300,
  limit = 150,
  rotation = zones,
  period = 60,
} = {}) {
  const game = {
    mode: "hardpoint",
    duration,
    limit,
    seconds: 0,
    index: 0,
    zone: rotation[0],
    nextZone: rotation[1] ?? rotation[0],
    runners: [null, null],
    losses: [[], []],
    radius: 3.25,
    scores: [0, 0],
    owner: -1,
    remaining: period,
    finished: false,
    changed: true,
  };
  game.tick = (dt, actors) => {
    if (game.finished) return;
    game.changed = false;
    while (dt > 1e-8 && !game.finished) {
      const occupied = [false, false];
      for (const a of actors)
        if (a.hp > 0 && game.inside(a.p)) occupied[a.team] = true;
      game.owner = occupied[0] ? (occupied[1] ? 2 : 0) : occupied[1] ? 1 : -1;
      const scoring = game.owner === 0 || game.owner === 1;
      const slice = Math.min(
        dt,
        game.remaining,
        duration - game.seconds,
        scoring ? limit - game.scores[game.owner] : Infinity,
      );
      if (scoring) {
        const i = game.owner;
        game.scores[i] += slice;
        if (game.scores[i] > limit - 1e-7) game.scores[i] = limit;
      }
      dt -= slice;
      game.seconds += slice;
      game.remaining -= slice;
      game.finished =
        game.seconds >= duration - 1e-7 ||
        Math.max(...game.scores) >= limit - 1e-7;
      if (!game.finished && game.remaining < 1e-7) {
        game.index = (game.index + 1) % rotation.length;
        game.zone = rotation[game.index];
        game.nextZone = rotation[(game.index + 1) % rotation.length];
        game.runners.fill(null);
        game.remaining = period;
        game.owner = -1;
        game.changed = true;
      }
    }
  };
  game.inside = (p) =>
    Math.hypot(p.x - game.zone.x, p.z - game.zone.z) <= game.radius;
  game.score = (team) => Math.floor(game.scores[team] + 1e-7);
  return game;
}
// Deathmatches share the clock. Only lethal hits advance the score.
export function teamDeathmatch({ duration = 300, limit = 30 } = {}) {
  const game = hardpoint({ duration, limit });
  game.mode = "tdm";
  game.tdm = true;
  game.inside = () => false;
  game.changed = false;
  game.tick = (dt) => {
    if (game.finished) return;
    game.seconds = Math.min(duration, game.seconds + dt);
    game.finished = game.seconds >= duration - 1e-7;
  };
  return game;
}

const soloStarts = [
  [0, 19], [6, -17], [-26, 10], [20, -14],
  [-12, 3], [21, 4], [-26, -10], [-18, 18],
  [-6, -14], [14, 0], [5, 14], [-12, -4],
];
export function individualSpawn(id, round, actors) {
  // Spread the initial seats, then respawn away from live opponents.
  let best = -1, point;
  for (let i = 0; i < soloStarts.length; i++) {
    const [x, z] = soloStarts[(id + round + i) % soloStarts.length];
    if (!round) return { x, z };
    let nearest = Infinity;
    for (const a of actors)
      if (a.team !== id && a.hp > 0)
        nearest = Math.min(nearest, Math.hypot(x - a.p.x, z - a.p.z));
    if (nearest > best) {
      best = nearest;
      point = { x, z };
    }
  }
  return point;
}

export function freeForAll({ duration = 300, limit = 20 } = {}) {
  const game = teamDeathmatch({ duration, limit });
  game.mode = "ffa";
  game.tdm = false;
  game.scores = Array(8).fill(0);
  game.losses = game.scores.map(() => []);
  return game;
}

// Scores in the renderer are relative to the viewer. FFA compares the
// viewer with the best other player, including when several players tie.
export function rivalScore(game, self = 0) {
  if (game.mode !== "ffa") return Math.floor(game.scores[self ^ 1] + 1e-7);
  let best = 0;
  for (let i = 0; i < game.scores.length; i++)
    if (i !== self) best = Math.max(best, game.scores[i]);
  return best;
}

export const dominationZones = [zones[3], zones[0], zones[4]];
export const captureSeconds = 3;
export function domination({ duration = 300, limit = 150 } = {}) {
  const game = hardpoint({ duration, limit });
  game.mode = "domination";
  game.points = dominationZones.map((zone) => ({
    ...zone, owner: -1, capturing: -1, progress: 0, contested: false,
  }));
  game.inside = (p) => game.points.some((zone) => inZone(p, zone, game.radius));
  // A point stays owned after players leave. Contest freezes the capture
  // and scoring. Score both sides together every three seconds.
  let nextScore = 3;
  game.tick = (dt, actors) => {
    game.changed = false;
    while (!game.finished && dt > 1e-8) {
      const step = Math.min(dt, nextScore - game.seconds, duration - game.seconds);
      for (const point of game.points) {
        let sides = 0;
        for (const actor of actors)
          if (actor.hp > 0 && inZone(actor.p, point, game.radius))
            sides |= 1 << actor.team;
        point.contested = sides === 3;
        if (point.contested) continue;
        const team = sides - 1;
        if (team < 0 || team === point.owner) {
          point.progress = Math.max(0, point.progress - step);
          if (!point.progress) point.capturing = -1;
        } else {
          if (point.capturing !== team) point.progress = 0;
          point.capturing = team;
          point.progress += step;
          if (point.progress >= captureSeconds - 1e-7) {
            point.owner = team;
            point.capturing = -1;
            point.progress = 0;
            game.changed = true;
          }
        }
      }
      game.seconds += step;
      dt -= step;
      if (game.seconds >= nextScore - 1e-7) {
        for (const { owner, contested } of game.points)
          if (owner >= 0 && !contested && game.scores[owner] < limit)
            game.scores[owner]++;
        nextScore += 3;
      }
      game.finished = game.seconds >= duration - 1e-7 || Math.max(...game.scores) >= limit;
    }
  };
  return game;
}

export function createMatch(settings) {
  switch (settings.mode) {
    case "tdm": return teamDeathmatch(settings);
    case "ffa": return freeForAll(settings);
    case "domination": return domination(settings);
    default: return hardpoint(settings);
  }
}
export function inZone(p, zone, radius) {
  return Math.hypot(p.x - zone.x, p.z - zone.z) <= radius;
}
export function defending(game, actor) {
  if (actor.hp <= 0) return false;
  if (!game.points) return game.owner === actor.team && game.inside(actor.p);
  return game.points.some((point) =>
    !point.contested && point.owner === actor.team && inZone(actor.p, point, game.radius));
}

// Assign distinct spaces within the active objective. Stable assignments
// let the team spread out without renegotiating destinations every frame.
export function orders(game, actors, open) {
  const occupied = [0, 0];
  // Remember where teammates fell, without revealing the shooter's position.
  for (const losses of game.losses)
    while (losses.length && game.seconds - losses[0].time >= lossLifetime)
      losses.shift();
  for (const a of actors) {
    if (a.hp > 0) {
      if (game.inside(a.p)) occupied[a.team]++;
    } else if (a.brain && a.route) {
      const losses = game.losses[a.team];
      // A second nearby loss warrants a delayed warning. Stagger the
      // response so the whole squad doesn't change lanes in lockstep.
      if (
        losses.some(
          (l) =>
            game.seconds - l.time < 10 &&
            Math.hypot(l.x - a.p.x, l.z - a.p.z) < 5,
        )
      ) {
        for (const ally of actors)
          if (ally.team === a.team && ally.hp > 0 && ally.route)
            ally.route.review = Math.min(
              ally.route.review,
              game.seconds + 0.7 + 0.35 * ally.slot,
            );
      }
      losses.push({ x: a.p.x, z: a.p.z, slot: a.slot, time: game.seconds });
      if (losses.length > 16) losses.shift();
      a.route = null;
      a.order = null;
    }
  }
  const routeFor = (a) =>
    a.brain.chooseRoute?.(game.losses[a.team], a.slot, game.seconds);
  if (game.tdm || game.mode === "ffa") {
    for (const a of actors)
      if (a.brain && a.hp > 0 && (!a.route || game.seconds >= a.route.review))
        a.route = routeFor(a);
    return;
  }
  // One volunteer per side can leave early, but never the sole occupant.
  // Lock the choice until rotation so crossing paths cannot swap assignments.
  const next = game.nextZone;
  const window = Math.min(
    8,
    1 + Math.hypot(next.x - game.zone.x, next.z - game.zone.z) / 4,
  );
  if (
    next !== game.zone &&
    game.remaining <= window &&
    game.seconds + game.remaining < game.duration - 1e-6
  ) {
    for (let team = 0; team < 2; team++) {
      if (game.runners[team] != null || !occupied[team] || game.owner !== team)
        continue;
      let best = Infinity;
      for (const a of actors) {
        if (
          !a.brain ||
          a.team !== team ||
          a.hp <= 0 ||
          (occupied[team] === 1 && game.inside(a.p))
        )
          continue;
        const cost =
          Math.hypot(next.x - a.p.x, next.z - a.p.z) /
          (a.brain.personality?.pace ?? 1);
        if (cost < best) {
          best = cost;
          game.runners[team] = a.slot;
        }
      }
    }
  }
  for (const a of actors) {
    if (!a.brain || a.hp <= 0) continue;
    const early = !game.points && game.runners[a.team] === a.slot;
    // Cover both flanks and the central lane. The fourth seat reinforces
    // an unowned or contested flag instead of camping a secure point.
    let index = game.index;
    if (game.points) {
      const flank = a.team ? 2 : 0;
      index = [1, flank, 2 - flank, 1][a.slot];
      if (a.slot === 3) {
        const threat = game.points.findIndex((p) => p.contested || p.capturing === (a.team ^ 1));
        const target = game.points.findIndex((p) => p.owner !== a.team);
        index = threat >= 0 ? threat : target >= 0 ? target : 1;
      }
    }
    const zone = game.points?.[index] ?? (early ? next : game.zone);
    if (a.order?.index !== index || a.order.early !== early) {
      // Spread slots relative to their approach and look across the point.
      const start = spawn(a.team, a.slot);
      const approach = Math.atan2(start.x - zone.x, start.z - zone.z);
      const angle = approach + [0, -1.35, 0, 1.35][a.slot];
      const r = a.slot === 0 ? 0.35 : 1.65;
      let x = zone.x + Math.sin(angle) * r,
        z = zone.z + Math.cos(angle) * r;
      if (!open(x, z, 0.55)) {
        x = zone.x;
        z = zone.z;
      }
      a.route = routeFor(a);
      a.order = {
        index,
        early,
        x,
        z,
        radius: game.radius - r,
        look: approach + Math.PI + (angle - approach) * 0.6,
        changed: true,
      };
    } else {
      a.order.changed = false;
      // Finish the final approach instead of turning back at the entrance.
      if (
        a.route &&
        game.seconds >= a.route.review &&
        Math.hypot(a.p.x - zone.x, a.p.z - zone.z) > 6
      )
        a.route = routeFor(a);
    }
    a.order.urgency =
      early || occupied[a.team] === 0 || game.owner === 2 ||
        (game.points && (zone.owner !== a.team || zone.contested))
        ? 1
        : a.slot === 0
          ? 0.9
          : 0.25;
  }
}
export function resetBot(a, p, open, random = Math.random) {
  a.p.x = p.x;
  a.p.z = p.z;
  a.hp = 100;
  a.yaw = Math.atan2(-p.x, -p.z);
  a.death = a.stagger = a.delay = a.turnRate = 0;
  a.target = null;
  a.order = null;
  a.route = null;
  a.nextLook = 0;
  a.strideLeft = 1.5;
  const profile =
    (a.lives ?? a.round ?? 0) > 0 ? a.brain?.personality : undefined;
  a.brain = makeBrain(a.idx, p, open, random, profile);
}
// Only a live shot cancels protection. Use simulation time so solo pause,
// packet jitter and reconnects cannot extend or restart it.
export const spawnShield = 2.5;
export function protectedAt(actor, time) {
  return actor.protectedUntil > time + 1e-8;
}

// Highest supporting surface beneath the feet. Use the same footprint as
// horizontal collision so stepping off a lip never traps the body inside it.
export function surfaceHeight(blocks, x, z, r, ceiling) {
  let top = 0;
  for (const b of blocks)
    if (b.h > top && b.h <= ceiling && !b.walkable &&
        Math.abs(x-b.x) < r+b.w && Math.abs(z-b.z) < r+b.d) top = b.h;
  return top;
}

// Shared by prediction, authority, local motion and navigation. Low steel
// tines still intercept bullets but are below the actor's step height.
export function traversable(blocks, x, z, r, above = 0) {
  for (const b of blocks)
    if (b.h > above && Math.abs(x-b.x)<r+b.w && Math.abs(z-b.z)<r+b.d &&
        !b.walkable && (b.minY ?? 0)<above+1.85) return false;
  return true;
}
// Use segment/box intervals to avoid frame-dependent gaps along thin walls.
export function clearPath(p, q, blocks) {
  const dx = q.x - p.x,
    dz = q.z - p.z,
    y0 = p.eye ?? 1.43,
    dy = (q.eye ?? 1.43) - y0;
  for (const b of blocks) {
    if (b.h <= Math.min(y0, y0 + dy)) continue;
    const x = b.x - p.x,
      z = b.z - p.z;
    if ((!dx && Math.abs(x) > b.w) || (!dz && Math.abs(z) > b.d)) continue;
    const u = dx ? x / dx : 0,
      v = dz ? z / dz : 0;
    const w = dx ? Math.abs(b.w / dx) : Infinity,
      d = dz ? Math.abs(b.d / dz) : Infinity;
    const enter = Math.max(0, u - w, v - d),
      exit = Math.min(1, u + w, v + d);
    if (enter >= exit) continue;
    const lo = y0 + dy * (dy < 0 ? exit : enter);
    const hi = y0 + dy * (dy < 0 ? enter : exit);
    if (lo < b.h && hi >= (b.minY ?? 0)) return false;
  }
  return true;
}
// A footfall is a discrete, anonymous cue. Walls muffle it and crouching
// shortens the audible radius. Both simulations call this on actual steps.
export function footstep(actor, actors, blocks, run, low = false) {
  notifySound(actor, actors, blocks, low ? 3 : 6 + 5 * run, true);
}
export function gunshot(actor, actors, blocks) {
  notifySound(actor, actors, blocks, 22, false);
}
function notifySound(actor, actors, blocks, radius, step) {
  const { x, z } = actor.p;
  for (const other of actors) {
    if (other.team === actor.team || !other.brain || other.hp <= 0) continue;
    const d = Math.hypot(other.p.x - x, other.p.z - z);
    if (
      d > radius ||
      (d > radius * 0.55 && !clearPath(other.p, actor.p, blocks))
    )
      continue;
    other.brain.hear(x, z, d, step);
  }
}
export function runBot(a, actors, world, dt, rules, random = Math.random) {
  const { open, blocks } = world,
    p = a.p;
  a.stagger = Math.max(0, a.stagger - dt);
  a.delay = Math.max(0, a.delay - dt);
  a.nextLook -= dt;
  // Stagger the costly candidate search. Recheck the chosen actor every tick.
  if (a.nextLook <= 0 || a.target?.hp <= 0) {
    a.nextLook = 0.09 + 0.012 * (a.idx % 5);
    let best = Infinity,
      chosen = null;
    for (const other of actors) {
      if (other.team === a.team || other.hp <= 0) continue;
      const dx = other.p.x - p.x,
        dz = other.p.z - p.z,
        d = Math.hypot(dx, dz);
      const cost = d * (other === a.target ? 0.76 : 1);
      if (cost >= best || d >= 34) continue;
      const forward = dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw);
      if (!inView(forward / Math.max(d, 0.001), d, other === a.target))
        continue;
      if (clearPath(p, other.p, blocks)) {
        chosen = other;
        best = cost;
      }
    }
    a.target = chosen;
  }
  if (a.target && !clearPath(p, a.target.p, blocks)) a.target = null;
  const target = a.target;
  const q = target?.p ?? p;
  const plan = a.brain.steer(
    p,
    a.yaw,
    q,
    !!target,
    a.stagger > 0,
    dt,
    rules,
    (x, z) => !clearPath({ x, z }, q, blocks),
    a.order,
    a.route,
  );
  if (!plan.seen) a.target = null;
  if (plan.signal) {
    let nearest = null,
      range = 12;
    for (const ally of actors) {
      if (ally === a || !ally.brain || ally.hp <= 0 || a.team !== ally.team)
        continue;
      const dist = Math.hypot(ally.p.x - p.x, ally.p.z - p.z);
      if (dist < range) {
        range = dist;
        nearest = ally;
      }
    }
    nearest?.brain.report(
      q.x + (random() - 0.5) * 2,
      q.z + (random() - 0.5) * 2,
      0.3 + random() * 0.45,
    );
  }
  const move = (dx, dz) => {
    if (open(p.x + dx, p.z, 0.38)) p.x += dx;
    if (open(p.x, p.z + dz, 0.38)) p.z += dz;
  };
  const startX = p.x,
    startZ = p.z;
  move(plan.vx * dt, plan.vz * dt);
  for (const other of actors) {
    if (a === other || other.hp <= 0) continue;
    const dx = other.p.x - p.x,
      dz = other.p.z - p.z,
      d = Math.hypot(dx, dz);
    if (d <= 0 || d >= 1.55 || !clearPath(p, other.p, blocks)) continue;
    const nx = dx / d,
      nz = dz / d;
    const shift = nx * plan.vx + nz * plan.vz > 0.3 ? (1.55 - d) * 1.5 : 0;
    const push = Math.max(0, 0.94 - d) * 4;
    move((nz * shift - nx * push) * dt, (-nx * shift - nz * push) * dt);
  }
  const travel = Math.hypot(p.x - startX, p.z - startZ);
  a.strideLeft -= travel;
  if (a.strideLeft <= 0) {
    const run = Math.min(1, Math.max(0, (travel / dt - 3) / 2));
    footstep(a, actors, blocks, run);
    a.strideLeft += 1.5 + 0.35 * run;
  }
  const turn = plan.heading - a.yaw;
  const gap = Math.atan2(Math.sin(turn), Math.cos(turn)),
    limit = plan.seen ? 5.65 : 4.7;
  a.turnRate +=
    (Math.max(-limit, Math.min(limit, gap * 8)) - a.turnRate) *
    (1 - Math.exp(-dt * 17));
  a.yaw += a.turnRate * dt;
  const distance = Math.hypot(q.x - p.x, q.z - p.z);
  const action = plan.canAct && distance < 31 && a.delay <= 0;
  let hit = false;
  if (action) {
    gunshot(a, actors, blocks);
    a.delay = a.brain.cadence(rules.rate);
    hit = random() < (0.61 - distance * 0.011) * rules.accuracy * plan.tracking;
  }
  return { plan, target: a.target, action, hit, gap };
}
