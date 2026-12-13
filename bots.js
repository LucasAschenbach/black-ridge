import { makeField } from "./navigation.js";

// Each actor has its own navigation target. Only observations can update the
// remembered location, so disappearing around a corner actually breaks contact.
const patrols = [
  [-1, 10],
  [2, 5],
  [-12, 5],
  [14, -4],
  [-2, -6],
  [14, 1],
  [-12, 11],
  [-25, -10],
];
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
export function makeBrain(index, home, open, random = Math.random) {
  const field = makeField(open);
  const personality = {
    pace: 0.88 + random() * 0.24,
    curiosity: 0.8 + random() * 0.4,
    commitment: 0.6 + random() * 0.6,
  };
  const route = [
    patrols[index],
    [home.x, home.z],
    patrols[(index + 1 + Math.floor(random() * 5)) % patrols.length],
  ];
  let intent = "patrol",
    commit = 0,
    lost = 0,
    knownId,
    routeTime = 0,
    stalled = 0,
    lastX = home.x,
    lastZ = home.z;
  // Score long-running actions separately from animation and immediate reactions.
  function decide(order, d, seen, urgency, range, hit) {
    const scores = {
      patrol: !remember && !seen && !order ? 0.6 : 0,
      investigate: remember && !seen ? 0.67 * personality.curiosity : 0,
      contest: order && d > order.radius ? 0.84 + urgency * 0.46 : 0,
      occupy: order && d <= order.radius ? 0.94 : 0,
      relocate:
        !order && seen && (hit || rethink <= 0 || goal)
          ? hit
            ? 1.6
            : flank
              ? 1.35
              : 1.09
          : 0,
      engage: seen ? 1.19 - Math.min(0.44, range * 0.021) : 0,
    };
    if (scores[intent]) scores[intent] += 0.13;
    return Object.keys(scores).reduce((a, b) =>
      scores[b] > scores[a] ? b : a,
    );
  }
  let patrol = 0,
    remember = 0,
    tx = home.x,
    tz = home.z,
    look = 0,
    decision = 0,
    strafe = 0,
    still = 0.5 + index * 0.15;
  let vx = 0,
    vz = 0,
    contact = 0;
  // Movement commitments survive loss of sight, but expire if a route stalls.
  let goal = null,
    hide = 0,
    rethink = 1.6 + index * 0.23,
    radio = 0,
    burst = 0;
  let focusX = 0,
    focusZ = 0;
  const flank = index % 3 === 1,
    hand = index % 2 ? 1 : -1;
  function report(x, z) {
    if (!contact && !remember && !goal) observe(x, z, 4.5);
  }
  function choose(p, heading, blocked, wounded) {
    const sin = Math.sin(heading),
      cos = Math.cos(heading);
    let best = null,
      score = -Infinity;
    for (const sign of [hand, -hand]) {
      for (const across of [1.6, 3.2, 5]) {
        for (const along of [-1.5, 0, 2.5]) {
          const x =
            Math.round(2 * (p.x + sign * cos * across + sin * along)) / 2;
          const z =
            Math.round(2 * (p.z - sign * sin * across + cos * along)) / 2;
          if (!open(x, z, 0.48)) continue;
          const safe = blocked(x, z);
          const weight =
            (safe ? (wounded ? 10 : flank ? -2 : 5) : 0) +
            (flank
              ? across * 0.63 + along * 0.65
              : -across * 0.56 - Math.abs(along) * 0.35) +
            (sign === hand ? 0.65 : 0) +
            random();
          if (weight > score) {
            best = { x, z, safe, life: 3.15 };
            score = weight;
          }
        }
      }
    }
    if (best) {
      field.refresh(best.x, best.z);
      if (field.reachable(p.x, p.z)) goal = best;
    }
  }
  function observe(x, z, duration) {
    remember = duration;
    tx = x;
    tz = z;
    look = 0;
  }
  function hear(x, z, distance) {
    if (contact || goal || distance > 22) return;
    const dx = (random() - 0.5) * 3,
      dz = (random() - 0.5) * 3;
    if (open(x + dx, z + dz, 0.4)) observe(x + dx, z + dz, 3.8);
    else observe(x, z, 3.8);
  }
  function steer(p, yaw, player, clear, hit, dt, rules, blocked, order = null) {
    const dx = player.x - p.x,
      dz = player.z - p.z,
      d = Math.max(0.001, Math.hypot(dx, dz));
    const forward = (Math.sin(yaw) * dx + Math.cos(yaw) * dz) / d;
    const seen =
      clear && (d < 3.6 || forward > (contact ? -0.16 : 0.28) || hit) && d < 34;
    if (seen && knownId !== player.id) {
      contact = 0;
      knownId = player.id;
    }
    const first = contact === 0;
    const distance = order ? Math.hypot(order.x - p.x, order.z - p.z) : 0;
    commit -= dt;
    if (commit <= 0 || hit || (seen && first) || (order && order.changed)) {
      intent = decide(order, distance, seen, order?.urgency || 0, d, hit);
      commit = 0.32 * personality.commitment;
    }
    const pursuing = order && (intent === "contest" || intent === "occupy");
    if (pursuing) {
      goal = null;
      hide = 0;
    }
    if (
      Math.hypot(vx, vz) > 0.45 &&
      Math.hypot(p.x - lastX, p.z - lastZ) < dt * 0.18
    )
      stalled += dt;
    else stalled = 0;
    lastX = p.x;
    lastZ = p.z;
    if (stalled > 0.55) {
      goal = null;
      decision = 0;
      stalled = 0;
      commit = 0;
      patrol = (patrol + 1) % route.length;
    }

    radio -= dt;
    rethink -= dt;
    hide = Math.max(0, hide - dt);
    const signal = seen && contact > 0.35 && radio <= 0;
    if (signal) radio = 3.6;
    if (seen) {
      const follow = first
        ? 1
        : 1 - Math.exp(((-dt * 4.5) / rules.reaction) * 0.6);
      focusX += (player.x - focusX) * follow;
      focusZ += (player.z - focusZ) * follow;
      if (
        (order ? !pursuing : intent === "relocate") &&
        blocked &&
        !goal &&
        !hide &&
        (rethink <= 0 || (hit && rethink < 2.7))
      ) {
        choose(p, Math.atan2(dx, dz), blocked, hit);
        rethink = 3.7 + random() * 2.2;
      }
    }
    lost = seen ? 0 : lost + dt;
    // One missed frame should not erase the whole reaction. An unseen
    // opponent still cannot be acted on, even while awareness decays.
    contact = seen
      ? Math.min(2, contact + dt)
      : lost > 0.18
        ? 0
        : Math.max(0, contact - dt * 0.9);
    remember = Math.max(0, remember - dt);
    let speed = 0,
      heading = yaw,
      side = 0,
      mode = "investigate";
    if (seen) {
      observe(player.x, player.z, 5 + (index % 3));
      heading = Math.atan2(dx, dz);
      decision -= dt;
      if (decision <= 0) {
        decision = 0.72 + random() * 1.45;
        strafe = random() < 0.32 ? 0 : random() < 0.5 ? -1 : 1;
      }
      // Different preferred distances prevent the group collapsing into one line.
      const preferred = 7 + (index % 3) * 2.1;
      speed = d > preferred + 2 ? 1.35 : d < preferred - 3 ? -0.84 : 0;
      side = contact > 1.45 && d < 14 ? strafe * 0.92 : 0;
      if (hit) {
        speed = -0.65;
        side = 0;
      }
      mode = contact < rules.reaction ? "notice" : "engage";
    } else if (!pursuing && !goal && !hide) {
      if (!remember) {
        [tx, tz] = route[patrol];
        look = 0;
      }
      const dist = Math.hypot(tx - p.x, tz - p.z);
      if (dist < 1.05 || look > 0) {
        if (remember) {
          mode = "search";
          look += dt;
          heading = yaw + dt * 1.4 * Math.cos(look * 2);
        } else {
          mode = "patrol";
          still -= dt;
          if (still <= 0) {
            patrol = (patrol + 1) % route.length;
            routeTime = 0;
            still = 1.2 + random() * 2;
          }
        }
      } else {
        mode = remember ? "investigate" : "patrol";
        if (!remember && (routeTime += dt) > 14) {
          patrol = (patrol + 1) % route.length;
          routeTime = 0;
        }
        field.refresh(tx, tz);
        const next = field.path(p.x, p.z);
        heading = Math.atan2(next.x - p.x, next.z - p.z);
        speed = remember ? 1.95 : 1.04;
      }
    }
    if (pursuing) {
      const onPoint = distance < order.radius;
      if (!onPoint || distance > 1.1) {
        field.refresh(order.x, order.z);
        const next = field.path(p.x, p.z);
        const course = Math.atan2(next.x - p.x, next.z - p.z);
        if (!seen) heading = course;
        const pace = onPoint ? 1.4 : seen ? 2.3 : 3.65;
        speed = Math.cos(course - heading) * pace;
        side = Math.sin(course - heading) * pace;
      } else {
        speed = side = 0;
        if (!seen) heading = order.look;
      }
      mode = onPoint ? "occupy" : "contest";
    }
    if (goal) {
      const dist = Math.hypot(goal.x - p.x, goal.z - p.z);
      goal.life -= dt;
      if (dist < 0.48 || goal.life <= 0) {
        if (dist < 0.48 && goal.safe && !seen) hide = 0.55 + random() * 0.82;
        goal = null;
      } else {
        field.refresh(goal.x, goal.z);
        const next = field.path(p.x, p.z);
        const course = Math.atan2(next.x - p.x, next.z - p.z);
        if (!seen) heading = course;
        const pace = goal.safe ? 2.94 : 2.32;
        speed = Math.cos(course - heading) * pace;
        side = Math.sin(course - heading) * pace;
        mode = goal.safe ? "relocate" : "shift";
      }
    }
    if (hide > 0 && !seen) {
      speed = side = 0;
      mode = "hold";
      heading = Math.atan2(tx - p.x, tz - p.z);
    }
    if (!pursuing && seen && d < 2.5) {
      speed = -1.65;
      side = 0;
      heading = Math.atan2(dx, dz);
    }
    speed *= personality.pace;
    side *= personality.pace;
    const gain = 1 - Math.exp(-dt * 8);
    vx += (Math.sin(heading) * speed + Math.cos(heading) * side - vx) * gain;
    vz += (Math.cos(heading) * speed - Math.sin(heading) * side - vz) * gain;
    if (side && !open(p.x + vx * 0.32, p.z + vz * 0.32, 0.39)) {
      strafe = -strafe;
      decision = 0.64;
    }
    return {
      vx,
      vz,
      heading,
      mode,
      seen,
      signal,
      intent,
      tracking: seen
        ? 1 / (1 + 1.15 * ((focusX - player.x) ** 2 + (focusZ - player.z) ** 2))
        : 0,
      canAct:
        seen &&
        contact >= rules.reaction &&
        mode !== "relocate" &&
        forward > 0.9 &&
        !hit,
    };
  }
  function cadence(rate) {
    if (!burst) burst = random() < 0.65 ? 2 : 3;
    return --burst ? 0.145 + random() * 0.075 : (1.3 + random() * 1.18) * rate;
  }
  return { hear, steer, report, cadence };
}
