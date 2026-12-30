import { inView, makeBrain, lossLifetime } from "./bots.js";
import { BotWeapons } from "./bot-weapons.js";
import { assignFlags, station } from "./tactics.js";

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

// A player already holding the point can cover a roaming bot. Otherwise
// give the post to a Sentry before tying down a Hunter.
function guardPriority(a) {
  if (!a.brain) return 3;
  const style = a.brain.personality?.style;
  return style === "Sentry" ? 2 : style === "Hunter" ? 0 : 1;
}
// Assign distinct spaces within the active objective. Stable assignments
// let the team spread out without renegotiating destinations every frame.
export function orders(game, actors, open) {
  const occupied = [0, 0];
  const guards = [null, null];
  // Remember where teammates fell, without revealing the shooter's position.
  for (const losses of game.losses)
    while (losses.length && game.seconds - losses[0].time >= lossLifetime)
      losses.shift();
  for (const a of actors) {
    if (a.hp > 0) {
      // The same countdown the player sees. Never read an opponent's timer.
      if (a.brain)
        a.shield = Math.max(0, (a.protectedUntil || 0) - game.seconds);
      if (game.inside(a.p)) {
        occupied[a.team]++;
        const guard = guards[a.team];
        if (
          !game.points &&
          game.runners[a.team] !== a.slot &&
          (!guard || guardPriority(a) > guardPriority(guard))
        )
          guards[a.team] = a;
      }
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
  const routeFor = (a, zone) => {
    const route = a.brain.chooseRoute?.(
      game.losses[a.team],
      a.slot,
      game.seconds,
    );
    if (!zone || !route || route.variance <= 1) return route;
    route.traffic = [];
    for (const ally of actors) {
      if (ally === a || ally.team !== a.team || ally.hp <= 0) continue;
      const { x, z } =
        ally.route?.reservedUntil > game.seconds ? ally.route.approach : ally.p;
      if (
        Math.hypot(x - zone.x, z - zone.z) < 5 ||
        Math.hypot(x - a.p.x, z - a.p.z) > 16
      )
        continue;
      route.traffic.push({ x, z, weight: a.brain.personality.flank ? 24 : 9 });
    }
    return route;
  };
  if (game.tdm || game.mode === "ffa") {
    for (const a of actors)
      if (a.brain && a.hp > 0 && (!a.route || game.seconds >= a.route.review))
        a.route = routeFor(a);
    return;
  }
  if (game.points) {
    for (let team = 0; team < 2; team++) {
      if (
        actors.some(
          (a) =>
            a.team === team &&
            a.brain &&
            a.hp > 0 &&
            (a.flag == null || game.changed || game.seconds >= a.reviewFlag),
        )
      )
        assignFlags(game, actors, team);
    }
  }
  // One volunteer per side can leave early, but never the sole occupant.
  // Lock the choice until rotation so crossing paths cannot swap assignments.
  const next = game.nextZone;
  const window = Math.min(
    8,
    1 + Math.hypot(next.x - game.zone.x, next.z - game.zone.z) / 4,
  );
  if (
    !game.points &&
    next !== game.zone &&
    game.remaining <= window &&
    game.seconds + game.remaining < game.duration - 1e-6
  ) {
    for (let team = 0; team < 2; team++) {
      if (
        game.runners[team] != null ||
        game.scores[team ^ 1] + game.remaining >= game.limit ||
        game.scores[team] + game.remaining >= game.limit
      )
        continue;
      let best = Infinity;
      for (const a of actors) {
        if (
          !a.brain ||
          a.team !== team ||
          a.hp <= 0 ||
          (occupied[team] === 1 && game.inside(a.p)) ||
          (game.owner !== team &&
            Math.hypot(game.zone.x - a.p.x, game.zone.z - a.p.z) <
              4 * game.remaining)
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
    const index = game.points ? a.flag : game.index;
    const zone = game.points?.[index] ?? (early ? next : game.zone);
    if (a.order?.index !== index || a.order.early !== early) {
      // Spread slots relative to their approach and look across the point.
      const start = spawn(a.team, a.slot);
      const approach = Math.atan2(start.x - zone.x, start.z - zone.z);
      a.route = routeFor(a, zone);
      a.order = {
        index,
        early,
        ...station(a, actors, zone, approach, game.radius, open),
        zone: { x: zone.x, z: zone.z, radius: game.radius },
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
        a.route = routeFor(a, zone);
    }
    if (a.route && !a.route.approach && a.brain.approachPoint) {
      a.route.approach = a.brain.approachPoint(a.p, a.order, a.route);
      a.route.reservedUntil = game.seconds + 2.5;
    }
    const inside = inZone(a.p, zone, game.radius);
    a.order.anchor =
      inside &&
      !early &&
      (game.points
        ? zone.owner !== a.team || zone.contested || zone.capturing >= 0
        : occupied[a.team] === 1 || guards[a.team] === a);
    a.order.urgent =
      !game.points &&
      !early &&
      (game.remaining < 3 || Math.max(...game.scores) >= game.limit - 3);
    // Let spare defenders work the entrances. Keep a body on Hardpoint and
    // recall everyone immediately when scoring or a capture is threatened.
    a.order.secure = game.points
      ? zone.owner === a.team && !zone.contested && zone.capturing < 0
      : game.owner === a.team;
    a.order.roam = 0;
    if (
      a.order.secure &&
      !early &&
      !a.order.urgent &&
      !a.order.anchor &&
      (game.points || guards[a.team])
    )
      a.order.roam = a.brain.personality?.style === "Hunter" ? 13 : 9;
    a.order.urgency =
      early ||
      occupied[a.team] === 0 ||
      game.owner === 2 ||
      (game.points && (zone.owner !== a.team || zone.contested))
        ? 1
        : a.slot === 0
          ? 0.9
          : 0.25;
  }
}
export function resetBot(a, p, open, random = Math.random) {
  const prior = (a.lives ?? a.round ?? 0) > 0 ? a.brain : null;
  if (prior?.history) prior.history.time += a.death || 0;
  a.p.x = p.x;
  a.p.z = p.z;
  a.yaw = Math.atan2(-p.x, -p.z);
  a.death = a.stagger = a.delay = a.turnRate = 0;
  a.target = null;
  a.order = null;
  a.flag = null;
  a.route = null;
  a.nextLook = 0;
  a.shield = 0;
  a.strideLeft = 1.5;
  a.brain = makeBrain(
    a.idx,
    p,
    open,
    random,
    prior?.personality,
    prior?.history,
  );
  a.arsenal = new BotWeapons(a.brain.personality.operator);
  a.hp = a.arsenal.kits[0].hp;
  a.recovering = 0;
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

// A route can test hundreds of candidate cells against one fixed mark.
// Partition the blockers by angle from that mark, then use the very same
// segment test as combat. A circle enclosing each box gives conservative
// angular bounds, including thin walls and boxes spanning several sectors.
const visibility = new WeakMap();
export function sightLines(blocks) {
  let clear = visibility.get(blocks);
  if (clear) return clear;
  clear = (p, q) => clearPath(p, q, blocks);
  clear.toward = (q) => {
    const slices = Array.from({ length: 32 }, () => []);
    const scale = slices.length / (Math.PI * 2);
    for (const b of blocks) {
      const dx = b.x - q.x,
        dz = b.z - q.z;
      const d = Math.hypot(dx, dz),
        r = Math.hypot(b.w, b.d);
      if (r >= d) {
        for (const slice of slices) slice.push(b);
        continue;
      }
      const angle = Math.atan2(dz, dx) * scale;
      const span = Math.asin(r / d) * scale + 1e-8;
      for (let i = Math.floor(angle - span); i <= angle + span; i++)
        slices[i & 31].push(b);
    }
    return (p) => {
      const angle = Math.atan2(p.z - q.z, p.x - q.x) * scale;
      return clearPath(p, q, slices[Math.floor(angle) & 31]);
    };
  };
  visibility.set(blocks, clear);
  return clear;
}
// A footfall is a discrete, anonymous cue. Walls muffle it and crouching
// shortens the audible radius. Both simulations call this on actual steps.
export function footstep(actor, actors, blocks, run, low = false) {
  notifySound(actor, actors, blocks, low ? 3 : 6 + 5 * run, true);
}
export function gunshot(actor, actors, blocks) {
  notifySound(actor, actors, blocks, 22, false);
  radarShot(actor, actors);
}
// Use the rotating 286 px HUD map, including its diagonal corners. A shot
// reveals a blip through walls, independently of audible gunfire. No
// shooter ID, ongoing tracking during the reveal, or team-wide broadcast.
export function radarShot(actor, actors) {
  const { x, z } = actor.p;
  for (const b of actors) {
    if (b.team === actor.team || !b.brain || b.hp <= 0) continue;
    const dx = x - b.p.x,
      dz = z - b.p.z;
    const sin = Math.sin(b.yaw),
      cos = Math.cos(b.yaw);
    if (
      Math.max(Math.abs(cos * dx - sin * dz), Math.abs(sin * dx + cos * dz)) <=
      143 / 6.1
    )
      b.brain.ping?.(x, z);
  }
}
// A bullet crossing within a couple of metres makes a directional cue.
// Project onto the fired ray, stopping at the first body or solid cover.
// This conveys neither shooter identity nor a world-space aim point.
export function passingShot(
  actor,
  actors,
  blocks,
  dx,
  dy,
  dz,
  limit = Infinity,
) {
  const length = Math.hypot(dx, dz);
  if (length < 0.01) return;
  const p = actor.p;
  dx /= length;
  dz /= length;
  for (const b of actors) {
    if (!b.brain || b.hp <= 0 || b.team === actor.team) continue;
    const x = b.p.x - p.x,
      z = b.p.z - p.z;
    const along = dx * x + dz * z;
    if (
      along < 1 ||
      along > limit * length + 0.3 ||
      Math.abs(dx * z - dz * x) > 1.8
    )
      continue;
    const eye = (p.eye ?? 1.43) + (dy * along) / length;
    if (eye < 0 || eye > (b.p.eye ?? 1.43) + 0.9) continue;
    const near = { x: p.x + dx * along, z: p.z + dz * along, eye };
    if (clearPath(p, near, blocks) && clearPath(near, b.p, blocks))
      b.brain.passing(Math.atan2(-dx, -dz));
  }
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
// Network players use camera yaw. Solo and scripted actors face along
// their model's forward axis. Only call for a visible opponent.
function facingUs(other, dx, dz, d) {
  const yaw = other.yaw + (other.player ? Math.PI : 0);
  const toward = -(dx * Math.sin(yaw) + dz * Math.cos(yaw));
  if (toward > d * 0.978) return true;
  return toward < d * 0.35 ? false : null;
}
export function runBot(a, actors, world, dt, rules, random = Math.random) {
  const { open, blocks } = world,
    p = a.p,
    weapon = a.arsenal;
  a.recovering -= dt;
  if (a.recovering <= 0 && a.hp < weapon.kits[0].hp)
    a.hp = Math.min(weapon.kits[0].hp, a.hp + 18 * dt);
  a.stagger = Math.max(0, a.stagger - dt);
  a.delay = Math.max(0, a.delay - dt);
  a.nextLook -= dt;
  // Stagger the costly candidate search. Recheck the chosen actor every tick.
  const bearing = a.brain.bearing();
  if (a.nextLook <= 0 || a.target?.hp <= 0 || (bearing != null && a.target)) {
    a.nextLook = 0.09 + 0.012 * (a.idx % 5);
    let best = Infinity,
      chosen = null;
    for (const other of actors) {
      if (other.team === a.team || other.hp <= 0) continue;
      const dx = other.p.x - p.x,
        dz = other.p.z - p.z,
        d = Math.hypot(dx, dz);
      const forward =
        (dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw)) / Math.max(d, 0.001);
      if (!inView(forward, d, other === a.target)) continue;
      const incoming =
        bearing != null && Math.cos(bearing - Math.atan2(dx, dz)) > 0.8;
      if (bearing != null && !incoming && d > 3) continue;
      if (!clearPath(p, other.p, blocks)) continue;
      const aimed = facingUs(other, dx, dz, d);
      // Favour a clear shot already lined up, especially on a contested point.
      // No invisible HP, weapon cooldown or other private enemy state.
      const onFlag =
        a.order?.zone && inZone(other.p, a.order.zone, a.order.zone.radius);
      const short = weapon.kits[0].profile.near < 10;
      const cost =
        Math.min(d, 10) +
        Math.max(0, d - 10) * (short ? 0.85 : 0.45) +
        6 * (1 - forward) -
        (incoming ? 12 : 0) -
        (aimed ? 7 : 0) -
        (other === a.target ? 4 : 0) -
        (onFlag ? 3 : 0) -
        (a.brain.focus(other.p.id, other.p) ? 2 : 0);
      if (cost >= best) continue;
      chosen = other;
      best = cost;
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
    a.hp,
    sightLines(blocks),
    {
      aimed:
        target &&
        facingUs(
          target,
          q.x - p.x,
          q.z - p.z,
          Math.hypot(q.x - p.x, q.z - p.z),
        ),
      cycling: !weapon.slot && a.delay > 0.28,
      shield: a.shield,
    },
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
  weapon.advance(
    dt,
    plan.seen ? distance : null,
    travel / dt,
    plan.rush || (plan.approach && !plan.seen),
  );
  const error = a.yaw - Math.atan2(q.x - p.x, q.z - p.z);
  const aimError = Math.atan2(Math.sin(error), Math.cos(error));
  // A last step into cover can break sight between the scan and the shot.
  const action =
    plan.canAct &&
    a.delay <= 0 &&
    weapon.ready(distance, aimError) &&
    clearPath(p, q, blocks);
  let amount = 0;
  if (action) {
    const shot = weapon.fire(distance, aimError, rules, random);
    amount = shot.amount;
    a.brain.fired();
    gunshot(a, actors, blocks);
    a.delay = shot.delay;
    if (!amount) {
      const angle =
        Math.atan2(q.x - p.x, q.z - p.z) + Math.atan2(shot.x, distance);
      passingShot(
        a,
        actors,
        blocks,
        Math.sin(angle),
        (shot.y - 0.38) / Math.max(1, distance),
        Math.cos(angle),
      );
    }
  }
  return { plan, target: a.target, action, hit: amount > 0, amount, gap };
}
