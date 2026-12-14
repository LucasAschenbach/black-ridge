import { makeBrain } from "./bots.js";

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
    duration,
    limit,
    seconds: 0,
    index: 0,
    zone: rotation[0],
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
// Assign distinct spaces within the active objective. Stable assignments
// let the team spread out without renegotiating destinations every frame.
export function orders(game, actors, open) {
  const occupied = [0, 0];
  for (const a of actors) if (a.hp > 0 && game.inside(a.p)) occupied[a.team]++;
  for (const a of actors) {
    if (!a.brain || a.hp <= 0) continue;
    if (a.order?.index !== game.index) {
      const angle = a.slot * Math.PI * 0.5 + game.index * 1.3 + a.team * 0.72;
      const r = a.slot === 0 ? 0.35 : 1.65;
      let x = game.zone.x + Math.sin(angle) * r,
        z = game.zone.z + Math.cos(angle) * r;
      if (!open(x, z, 0.55)) {
        x = game.zone.x;
        z = game.zone.z;
      }
      a.order = {
        index: game.index,
        x,
        z,
        radius: game.radius - r,
        look: angle,
        changed: true,
      };
    } else a.order.changed = false;
    a.order.urgency =
      occupied[a.team] === 0 || game.owner === 2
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
  a.nextLook = 0;
  a.brain = makeBrain(a.idx, p, open, random);
}
// Use segment/box intervals to avoid frame-dependent gaps along thin walls.
export function clearPath(p, q, blocks) {
  const dx = q.x - p.x,
    dz = q.z - p.z,
    dy = (q.eye ?? 1.43) - 1.43;
  for (const b of blocks) {
    if (b.h <= Math.min(1.43, 1.43 + dy)) continue;
    const x = b.x - p.x,
      z = b.z - p.z;
    if ((!dx && Math.abs(x) > b.w) || (!dz && Math.abs(z) > b.d)) continue;
    const u = dx ? x / dx : 0,
      v = dz ? z / dz : 0;
    const w = dx ? Math.abs(b.w / dx) : Infinity,
      d = dz ? Math.abs(b.d / dz) : Infinity;
    const enter = Math.max(0, u - w, v - d),
      exit = Math.min(1, u + w, v + d);
    if (enter < exit && 1.43 + dy * (dy < 0 ? exit : enter) < b.h) return false;
  }
  return true;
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
      if (
        d > 3.6 &&
        forward < d * (other === a.target ? -0.16 : 0.28) &&
        !a.stagger
      )
        continue;
      if (clearPath(p, other.p, blocks)) {
        chosen = other;
        best = cost;
      }
    }
    a.target = chosen;
  }
  const target = a.target;
  const q = target?.p ?? p;
  const clear = !!target && target.hp > 0 && clearPath(p, q, blocks);
  const plan = a.brain.steer(
    p,
    a.yaw,
    q,
    clear,
    a.stagger > 0,
    dt,
    rules,
    (x, z) => !clearPath({ x, z }, q, blocks),
    a.order,
  );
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
    nearest?.brain.report(q.x, q.z);
  }
  const move = (dx, dz) => {
    if (open(p.x + dx, p.z, 0.38)) p.x += dx;
    if (open(p.x, p.z + dz, 0.38)) p.z += dz;
  };
  move(plan.vx * dt, plan.vz * dt);
  for (const other of actors) {
    if (a === other || other.hp <= 0) continue;
    const dx = other.p.x - p.x,
      dz = other.p.z - p.z,
      d = Math.hypot(dx, dz);
    if (d <= 0 || d >= 1.55) continue;
    const nx = dx / d,
      nz = dz / d;
    const shift = nx * plan.vx + nz * plan.vz > 0.3 ? (1.55 - d) * 1.5 : 0;
    const push = Math.max(0, 0.94 - d) * 4;
    move((nz * shift - nx * push) * dt, (-nx * shift - nz * push) * dt);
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
    a.delay = a.brain.cadence(rules.rate);
    hit = random() < (0.61 - distance * 0.011) * rules.accuracy * plan.tracking;
  }
  return { plan, target, action, hit, gap };
}
