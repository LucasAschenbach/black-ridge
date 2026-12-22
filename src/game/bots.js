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
// A target near the edge is easier to keep following than to acquire.
// Neither damage nor proximity grants vision behind the bot.
export function inView(forward, distance, tracking) {
  return (
    distance < 34 && forward > (tracking ? 0.14 : distance < 4 ? 0.24 : 0.45)
  );
}

export const lossLifetime = 32;

// Traits belong to a seat for the match. Observations and commitments belong to a life.
export function makeProfile(random = Math.random) {
  const drive = random(),
    patience = random(),
    curiosity = random();
  return Object.freeze({
    pace: 0.88 + drive * 0.24,
    curiosity: 0.8 + curiosity * 0.4,
    commitment: 0.6 + patience * 0.6,
    range: 11.4 - drive * 4.4,
    pause: 0.35 + patience * 1.25,
    flank: drive + curiosity > 1.2,
    hand: random() <= 0.5 ? -1 : 1,
  });
}

// Keep only snapshots. No actor references survive a sensor update.
function makeMemory(open) {
  const tracks = new Map();
  let time = 0,
    pending = null;
  function put(id, source, x, z, life, weight) {
    const old = tracks.get(id);
    const age = old ? time - old.time : Infinity;
    const gain =
      source === "sight" && age > 0 && age < 0.35 ? 1 - Math.exp(-age * 8) : 0;
    const velocity = (axis, value, previous) =>
      gain
        ? old[axis] * (1 - gain) + clamp((value - previous) / age, -6, 6) * gain
        : 0;
    tracks.set(id, {
      source,
      x,
      z,
      vx: velocity("vx", x, old?.x),
      vz: velocity("vz", z, old?.z),
      time,
      life,
      weight,
    });
  }
  function best() {
    let choice = null,
      score = 0;
    for (const t of tracks.values()) {
      const age = time - t.time;
      const confidence = t.weight * (1 - age / t.life);
      if (confidence <= score) continue;
      score = confidence;
      choice = t;
    }
    if (!choice) return null;
    const { x, z, vx, vz, source } = choice;
    // Stop extrapolating after a few steps, and never project through a wall.
    let lead = Math.min(time - choice.time, 0.28);
    for (let t = 0; t < lead; t += 0.06) {
      if (
        !open(
          x + vx * Math.min(t + 0.06, lead),
          z + vz * Math.min(t + 0.06, lead),
          0.4,
        )
      ) {
        lead = t;
        break;
      }
    }
    return {
      x: x + vx * lead,
      z: z + vz * lead,
      source,
      confidence: score,
      track: choice,
    };
  }
  return {
    advance(dt) {
      time += dt;
      for (const [id, t] of tracks)
        if (time - t.time >= t.life) tracks.delete(id);
      if (pending && time >= pending.due) {
        put("radio", "report", pending.x, pending.z, 4.5, 0.64);
        pending = null;
      }
    },
    see(p, life) {
      put(p.id ?? -1, "sight", p.x, p.z, life, 1);
    },
    hear(x, z, step) {
      if (step) put("step", "footstep", x, z, 1.8, 0.36);
      else put("noise", "sound", x, z, 3.8, 0.48);
    },
    report(x, z, delay) {
      if (!delay) put("radio", "report", x, z, 4.5, 0.64);
      else if (!pending) pending = { x, z, due: time + delay };
    },
    best,
    clear(track) {
      for (const [id, t] of tracks) if (track === t) tracks.delete(id);
    },
  };
}

export function makeBrain(
  index,
  home,
  open,
  random = Math.random,
  personality = makeProfile(random),
) {
  const field = makeField(open),
    travelField = makeField(open),
    memory = makeMemory(open);
  const route = [
    patrols[(index + Math.floor(random() * 3)) % patrols.length],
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
      investigate:
        remember && !seen
          ? (0.52 + 0.48 * remember) * personality.curiosity
          : 0,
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
    still = personality.pause;
  let vx = 0,
    vz = 0,
    contact = 0;
  // Movement commitments survive loss of sight, but expire if a route stalls.
  let goal = null,
    hide = 0,
    rethink = 1.5 + personality.pause,
    radio = 0,
    burst = 0;
  let focusX = 0,
    focusZ = 0;
  const { flank, hand } = personality;
  function report(x, z, delay = 0) {
    memory.report(x, z, delay);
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
  function hear(x, z, distance, step = false) {
    if (distance > 22) return;
    const spread = 0.6 + distance * 0.12;
    const dx = (random() - 0.5) * spread,
      dz = (random() - 0.5) * spread;
    if (open(x + dx, z + dz, 0.4)) memory.hear(x + dx, z + dz, step);
    else if (open(x - dx, z - dz, 0.4)) memory.hear(x - dx, z - dz, step);
  }
  let attention = null,
    glance = 0,
    offset = 0,
    scanBase = 0,
    approach = 0;
  function scan(yaw, dt, arc) {
    glance -= dt;
    if (glance <= 0) {
      glance = (0.45 + random() * 0.85) * personality.commitment;
      offset = random() < 0.35 ? 0 : (random() * 2 - 1) * arc;
    }
    return yaw + offset;
  }
  function steer(
    p,
    yaw,
    player,
    clear,
    hit,
    dt,
    rules,
    blocked,
    order = null,
    travelRoute = undefined,
  ) {
    const dx = player.x - p.x,
      dz = player.z - p.z,
      d = Math.max(0.001, Math.hypot(dx, dz));
    const forward = (Math.sin(yaw) * dx + Math.cos(yaw) * dz) / d;
    const seen = clear && inView(forward, d, contact && knownId === player.id);
    if (seen && knownId !== player.id) {
      contact = 0;
      knownId = player.id;
    }
    memory.advance(dt);
    if (seen) memory.see(player, 5 + (personality.commitment - 0.6) * 3);
    const clue = memory.best();
    remember = clue?.confidence ?? 0;
    if (clue) {
      tx = clue.x;
      tz = clue.z;
    }
    if (attention !== clue?.track || (!seen && lost === 0 && contact > 0)) {
      attention = clue?.track;
      look = 0;
      if (!seen) commit = 0;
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
    // Preserve a blink of uninterrupted tracking. After a longer gap,
    // keep some readiness for this opponent but require fresh aim time.
    if (seen) contact = Math.min(2, contact + dt);
    else if (lost > 0.18) {
      const readiness = 0.65 * Math.max(0, 1 - (lost - 0.18) / 2.2);
      contact = Math.min(contact, rules.reaction * readiness);
    } else contact = Math.max(0, contact - dt * 0.9);

    let speed = 0,
      heading = yaw,
      side = 0,
      mode = "investigate";
    // Reactive priority selector. A completed relocation falls through to
    // hold/search in the same tick. Exactly one branch owns movement.
    if (seen) heading = Math.atan2(focusX - p.x, focusZ - p.z);
    if (pursuing) objective();
    else if (seen && d < 2.5) {
      speed = -1.65;
      mode = contact < rules.reaction ? "notice" : "engage";
    } else if (!goal || !relocate()) {
      if (seen) engage();
      else if (hide > 0) hold();
      else explore();
    }
    function engage() {
      decision -= dt;
      if (decision <= 0) {
        decision = 0.72 + random() * 1.45;
        strafe = random() < 0.32 ? 0 : random() < 0.5 ? -1 : 1;
      }
      // Different preferred distances prevent the group collapsing into one line.
      const preferred = personality.range;
      speed = d > preferred + 2 ? 1.35 : d < preferred - 3 ? -0.84 : 0;
      side = contact > 1.45 && d < 14 ? strafe * 0.92 : 0;
      if (hit) {
        speed = -0.65;
        side = 0;
      }
      mode = contact < rules.reaction ? "notice" : "engage";
    }
    function explore() {
      if (!remember) {
        [tx, tz] = route[patrol];
        look = 0;
      }
      const dist = Math.hypot(tx - p.x, tz - p.z);
      if (dist < 1.05 || look > 0) {
        if (remember) {
          mode = "search";
          if (!look) scanBase = yaw;
          look += dt;
          const sweep = look / (1.4 * personality.commitment);
          heading =
            scanBase +
            hand * (sweep < 0.35 ? 0.95 : sweep < 0.8 ? -1.15 : 0.15);
          if (sweep >= 1) memory.clear(attention);
        } else {
          mode = "patrol";
          if (still > 0 && !approach) {
            scanBase = yaw;
            approach = 1;
          }
          heading = scan(scanBase, dt, 1.35);
          still -= dt;
          if (still <= 0) {
            patrol = (patrol + 1) % route.length;
            routeTime = 0;
            still = personality.pause * (0.8 + random());
            approach = 0;
            // Vary the next excursion instead of looping over three markers forever.
            if (patrol === 2)
              route[2] =
                patrols[
                  (index + 1 + Math.floor(random() * (patrols.length - 1))) %
                    patrols.length
                ];
          }
        }
      } else {
        mode = remember ? "investigate" : "patrol";
        if (!remember && (routeTime += dt) > 14) {
          patrol = (patrol + 1) % route.length;
          routeTime = 0;
        }
        const navigation = remember ? field : travelField;
        navigation.refresh(tx, tz, remember ? undefined : travelRoute);
        const next = navigation.path(p.x, p.z);
        heading = Math.atan2(next.x - p.x, next.z - p.z);
        speed = Math.min(
          dist * 1.7,
          remember ? 2.15 + remember * 1.15 : dist > 6 ? 3.15 : 1.85,
        );
      }
    }
    function objective() {
      const onPoint = distance < order.radius;
      if (!onPoint || distance > 1.1) {
        travelField.refresh(order.x, order.z, travelRoute);
        const next = travelField.path(p.x, p.z);
        const course = Math.atan2(next.x - p.x, next.z - p.z);
        if (!seen) heading = course;
        const pace = onPoint ? 1.4 : seen ? 2.3 : distance > 7 ? 4.7 : 3.65;
        speed = Math.cos(course - heading) * pace;
        side = Math.sin(course - heading) * pace;
      } else {
        speed = side = 0;
        if (!seen)
          heading =
            remember && Math.hypot(tx - p.x, tz - p.z) > 1
              ? Math.atan2(tx - p.x, tz - p.z)
              : scan(order.look, dt, 1.25);
      }
      mode = order.early ? "rotate" : onPoint ? "occupy" : "contest";
    }
    function relocate() {
      const dist = Math.hypot(goal.x - p.x, goal.z - p.z);
      goal.life -= dt;
      if (dist < 0.48 || goal.life <= 0) {
        if (dist < 0.48 && goal.safe && !seen) hide = 0.55 + random() * 0.82;
        goal = null;
        return false;
      } else {
        field.refresh(goal.x, goal.z);
        const next = field.path(p.x, p.z);
        const course = Math.atan2(next.x - p.x, next.z - p.z);
        if (!seen) heading = course;
        const pace = goal.safe ? 2.94 : 2.32;
        speed = Math.cos(course - heading) * pace;
        side = Math.sin(course - heading) * pace;
        mode = goal.safe ? "relocate" : "shift";
        return true;
      }
    }
    function hold() {
      speed = side = 0;
      mode = "hold";
      heading = Math.atan2(tx - p.x, tz - p.z);
    }
    // Keep the travel vector independent of attention. Look into a bend before
    // the feet change direction, or glance toward a recent cue while rotating.
    let gaze = heading;
    // Turn all the way back to check a fresh sighting, even while running
    // toward a point. Only the remembered snapshot can guide this turn.
    if (
      !seen &&
      clue?.source === "sight" &&
      lost <= 1.6 &&
      Math.hypot(tx - p.x, tz - p.z) > 0.5
    ) {
      gaze = Math.atan2(tx - p.x, tz - p.z);
    } else if (
      !seen &&
      speed > 0 &&
      !side &&
      (pursuing || mode === "patrol" || mode === "investigate")
    ) {
      const ahead = (mode === "investigate" ? field : travelField).preview(
        p.x,
        p.z,
      );
      const desired =
        pursuing && remember && Math.hypot(tx - p.x, tz - p.z) > 1
          ? Math.atan2(tx - p.x, tz - p.z)
          : scan(
              Math.atan2(ahead.x - p.x, ahead.z - p.z),
              dt,
              mode === "investigate" ? 0.18 : 0.55,
            );
      const diff = desired - heading;
      gaze += clamp(Math.atan2(Math.sin(diff), Math.cos(diff)), -1.2, 1.2);
    }
    speed *= personality.pace;
    side *= personality.pace;
    const gain = 1 - Math.exp(-dt * 8);
    vx += (Math.sin(heading) * speed + Math.cos(heading) * side - vx) * gain;
    vz += (Math.cos(heading) * speed - Math.sin(heading) * side - vz) * gain;
    if (
      side &&
      mode === "engage" &&
      !open(p.x + vx * 0.32, p.z + vz * 0.32, 0.39)
    ) {
      strafe = -strafe;
      decision = 0.64;
    }
    return {
      vx,
      vz,
      heading: gaze,
      source: clue?.source ?? null,
      destination: goal
        ? { x: goal.x, z: goal.z }
        : pursuing
          ? { x: order.x, z: order.z }
          : !seen
            ? { x: tx, z: tz }
            : null,
      confidence: remember,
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
  function chooseRoute(losses, slot, now) {
    const bold = random() < 0.18;
    const caution = bold ? 0.18 : 0.7 + random() * 0.8;
    return {
      review: now + 12 + slot,
      phase: random() * 2 * Math.PI,
      variance: bold ? 1 : personality.flank ? 7 : 4,
      danger: losses.map(({ x, z, time, slot: fallen }) => ({
        x,
        z,
        weight:
          (fallen === slot ? 85 : 38) *
          caution *
          (1 - (now - time) / lossLifetime),
      })),
    };
  }
  return { hear, steer, report, cadence, personality, chooseRoute };
}
