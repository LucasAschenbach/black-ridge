import { makeField } from "./navigation.js";
import { makePlanner, squad } from "./bot-plans.js";
import { roster } from "./loadouts.js";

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
  // Distant silhouettes need to be closer to the centre of attention.
  // No dead zone between the old 31 m firing and 34 m spotting limits.
  if (distance > 34) return distance < 56 && forward > (tracking ? 0.45 : 0.75);
  return forward > (tracking ? 0.14 : distance < 4 ? 0.24 : 0.45);
}

export const lossLifetime = 32;

// Traits and coarse habits survive respawns. Live tracks and plans never do.
export function makeProfile(random = Math.random, index = 0) {
  const drive = random(),
    patience = random(),
    curiosity = random(),
    { style, operator } = squad[index % squad.length];
  const hunter = style === "Hunter",
    sentry = style === "Sentry",
    kit = roster[operator];
  return Object.freeze({
    style,
    operator,
    pace: kit.pace * (0.9 + drive * 0.2),
    curiosity: 0.8 + curiosity * 0.4 + (hunter ? 0.12 : sentry ? -0.1 : 0),
    commitment: 0.6 + patience * 0.6,
    range: kit.scoped
      ? 24 - drive * 6
      : kit.art === "shotgun"
        ? 5.6 - drive * 2
        : kit.profile.near * (0.89 - drive * 0.23),
    pause: 0.35 + patience * (sentry ? 2 : hunter ? 0.65 : 1.25),
    flank: style === "Flanker" || (!sentry && drive + curiosity > 1.55),
    hand: random() <= 0.5 ? -1 : 1,
  });
}

// Keep only snapshots. No actor references survive a sensor update.
function makeMemory(open) {
  const tracks = new Map();
  let time = 0,
    pending = null;
  function put(id, source, x, z, life, weight, eye) {
    const old = tracks.get(id);
    const age = old ? time - old.time : Infinity;
    const gain =
      source === "sight" && age > 0 && age < 0.16 ? 1 - Math.exp(-age * 10) : 0;
    const velocity = (axis, value, previous) =>
      gain
        ? old[axis] * (1 - gain) + clamp((value - previous) / age, -6, 6) * gain
        : 0;
    tracks.set(id, {
      id,
      eye,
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
      put(p.id ?? -1, "sight", p.x, p.z, life, 1, p.eye);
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
    eliminate(id) {
      const last = tracks.get(id);
      if (!last) return;
      tracks.delete(id);
      // Discard redundant footsteps and reports near the confirmed kill,
      // while preserving independent sightings elsewhere.
      for (const [key, t] of tracks)
        if (t.source !== "sight" && Math.hypot(t.x - last.x, t.z - last.z) < 2)
          tracks.delete(key);
    },
    clear(track) {
      if (track && tracks.get(track.id) === track) tracks.delete(track.id);
    },
  };
}

export function makeBrain(
  index,
  home,
  open,
  random = Math.random,
  personality = makeProfile(random, index),
  history,
) {
  const kit = roster[personality.operator ?? 0],
    closeQuarters = kit.profile.near < 10,
    field = makeField(open),
    travelField = makeField(open, false, closeQuarters),
    memory = makeMemory(open),
    planner = makePlanner(
      personality,
      open,
      random,
      memory.clear,
      field.approach,
      history,
    );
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
    if (order?.anchor || order?.urgent || order?.early)
      return d > order.radius ? "contest" : "occupy";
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
    radio = 0;
  let focusX = 0,
    focusZ = 0;
  const { flank, hand } = personality;
  function report(x, z, delay = 0) {
    memory.report(x, z, delay);
  }
  function confirmed(id, reason) {
    planner.confirmed(id, reason);
    memory.eliminate(id);
    if (knownId !== id) return;
    contact = commit = look = 0;
    if (!goal?.escape) goal = null;
  }
  function choose(p, heading, blocked, wounded, order) {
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
          const offPoint =
            order?.zone &&
            Math.hypot(x - order.zone.x, z - order.zone.z) >
              order.zone.radius - 0.3;
          if (offPoint && order.anchor) continue;
          const travel = Math.hypot(across, along);
          // A nearby wall is of little use if we have to go around it first.
          if (
            wounded &&
            (!safe || travel > 3.8 || !open((p.x + x) / 2, (p.z + z) / 2, 0.4))
          )
            continue;
          const weight =
            (safe ? (wounded ? 10 : flank ? -2 : 5) : 0) -
            (offPoint ? 3 : 0) +
            (wounded
              ? -travel * 2
              : flank
                ? across * 0.63 + along * 0.65
                : -across * 0.56 - Math.abs(along) * 0.35) +
            (sign === hand ? 0.65 : 0) +
            random();
          if (weight > score) {
            best = { x, z, safe, escape: wounded, life: wounded ? 1.35 : 3.15 };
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
  let impactTime = 0,
    impactYaw = 0,
    warning = 0,
    startled = 0,
    dodge = 0,
    evade = hand;
  let soundTime = 0,
    soundX,
    soundZ,
    loud = false;
  function impact(angle) {
    if (!Number.isFinite(angle)) return;
    if (impactTime <= 0) evade = random() < 0.5 ? hand : -hand;
    impactTime = 1.15;
    impactYaw = angle;
    warning = 0;
    dodge = 0.58;
  }
  // A passing round carries a rough bearing only. Give hits priority and
  // debounce a burst, so a stream of pellets can't keep resetting the turn.
  function passing(angle) {
    if (impactTime > 0 || warning > 0 || startled > 0) return;
    warning = 0.09 + random() * 0.13;
    impactYaw = angle + (random() - 0.5) * 0.33;
    startled = 1.25;
  }
  function hear(x, z, distance, step = false) {
    if (distance > 22) return;
    const spread = 0.6 + distance * 0.12;
    const dx = (random() - 0.5) * spread,
      dz = (random() - 0.5) * spread;
    if (!open(x + dx, z + dz, 0.4)) {
      if (!open(x - dx, z - dz, 0.4)) return;
      x -= dx;
      z -= dz;
    } else {
      x += dx;
      z += dz;
    }
    memory.hear(x, z, step);
    if (distance < (step ? 5 : 18) && !(step && loud && soundTime > 0)) {
      soundTime = step ? 0.8 : 1;
      soundX = x;
      soundZ = z;
      loud = !step;
    }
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
    hp = 100,
    clearBetween,
    { aimed = null, cycling = false, shield = 0 } = {},
  ) {
    impactTime -= dt;
    startled -= dt;
    if (warning > 0 && (warning -= dt) <= 0) {
      impactTime = 0.98;
      dodge = 0.55;
      evade = random() < 0.5 ? hand : -hand;
    }
    dodge -= dt;
    soundTime -= dt;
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
    if (
      commit <= 0 ||
      hit ||
      (seen && first) ||
      order?.changed ||
      ((order?.anchor || order?.urgent || order?.early) &&
        intent === "investigate")
    ) {
      intent = decide(order, distance, seen, order?.urgency || 0, d, hit);
      commit = 0.32 * personality.commitment;
    }
    let pursuing = order && (intent === "contest" || intent === "occupy");
    if (pursuing && (!goal?.escape || order.urgent || order.changed)) {
      goal = null;
      if (order.anchor || order.changed || order.urgent) hide = 0;
    }
    if (
      Math.hypot(vx, vz) > 0.45 &&
      Math.hypot(p.x - lastX, p.z - lastZ) < dt * 0.18
    )
      stalled += dt;
    else stalled = 0;
    lastX = p.x;
    lastZ = p.z;
    const stuck = stalled > 0.55;
    if (stuck) {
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
    // The planner only ever gets a visual snapshot, never the actor or the
    // fallback "player" position used by reactive steering while blind.
    const interruption = stuck
      ? "blocked"
      : goal?.escape || hide > 0
        ? "cover"
        : (!seen && impactTime > 0) || (seen && hit && hp <= 56)
          ? "hurt"
          : null;
    const strategy = planner.step(
      p,
      clue,
      seen,
      dt,
      order,
      hp,
      clearBetween,
      interruption,
      seen && aimed,
      yaw,
    );
    if (strategy) {
      goal = null;
      // Give a bot emerging from a feint time to aim before another
      // discretionary relocation. Wounds can still prompt an immediate break.
      rethink = Math.max(rethink, 1.15);
    }
    if (seen) {
      const follow = first
        ? 1
        : 1 - Math.exp(((-dt * 4.5) / rules.reaction) * 0.6);
      // Compensate for tracking and turn lag using only successive sightings.
      // An abrupt reversal or a new contact must still throw off the burst.
      const lead = Math.min(0.22, contact * 0.4, rules.reaction * 0.24 + 0.1);
      focusX += (player.x + clue.track.vx * lead - focusX) * follow;
      focusZ += (player.z + clue.track.vz * lead - focusZ) * follow;
      if (impactTime > 0 && Math.cos(impactYaw - Math.atan2(dx, dz)) > 0.8)
        impactTime = 0;
      soundTime = 0;
      const retreat = hit && hp <= 56 && d > 3 && !order?.urgent;
      if (
        !strategy &&
        (retreat ||
          (order ? !pursuing && !order.urgent : intent === "relocate")) &&
        blocked &&
        !goal &&
        !hide &&
        (rethink <= 0 || (hit && rethink < 2.7))
      ) {
        choose(p, Math.atan2(dx, dz), blocked, hit, order);
        rethink = goal ? 3.7 + random() * 2.2 : 3;
      }
    }
    if (goal?.escape || hide > 0) pursuing = false;
    lost = seen ? 0 : lost + dt;
    // Preserve a blink of uninterrupted tracking. After a longer gap,
    // keep some readiness for this opponent but require fresh aim time.
    if (seen) contact = Math.min(2, contact + dt);
    else if (lost > 0.18) {
      const readiness = 0.52 * Math.max(0, 1 - (lost - 0.18) / 2.2);
      contact = Math.min(contact, rules.reaction * readiness);
    } else contact = Math.max(0, contact - dt * 0.9);

    let speed = 0,
      heading = yaw,
      side = 0,
      rush = false,
      mode = "investigate";
    // Reactive priority selector. A completed relocation falls through to
    // hold/search in the same tick. Exactly one branch owns movement.
    if (seen) {
      // The muzzle lags a turning body. Account for our own lateral motion
      // as well as the observed target motion, especially on fast strafes.
      const lead = Math.min(0.115, contact * 0.45, d * 0.025);
      heading = Math.atan2(focusX - p.x - vx * lead, focusZ - p.z - vz * lead);
    }
    const breaching = kit.art === "shotgun" && seen && shield > 0.1 && d > 6.3;
    if (strategy) execute();
    else if (pursuing) objective();
    else if (seen && d < 2.5) {
      speed = -1.65;
      mode = contact < rules.reaction ? "notice" : "engage";
    } else if (!goal || !relocate()) {
      if (seen) engage();
      else if (hide > 0) hold();
      else explore();
    }
    // Don't give up spawn protection to start a pistol duel across the
    // yard. Use the remaining time to reach the next piece of cover.
    if (breaching) rush = true;
    function execute() {
      if (strategy.phase === "press" && seen) {
        engage();
        if (!rush) mode = "press";
        return;
      }
      mode = strategy.phase;
      const { goal: waypoint, watch } = strategy;
      if (!seen) heading = Math.atan2(watch.x - p.x, watch.z - p.z);
      if (mode === "sweep" || mode === "guard")
        heading = scan(heading, dt, mode === "sweep" ? 1.35 : 0.52);
      if (!waypoint) return;
      let next = waypoint;
      if (!strategy.path) {
        field.refresh(waypoint.x, waypoint.z);
        next = field.path(p.x, p.z);
      }
      const course = Math.atan2(next.x - p.x, next.z - p.z);
      if (strategy.path) {
        // Scan the route while screened. Turn to the remembered angle
        // before stepping out. Visual contact still controls every shot.
        if (!seen) {
          const ahead =
            strategy.path[
              Math.min(strategy.cursor + 3, strategy.path.length - 1)
            ];
          if (!clearBetween(p, watch) && !clearBetween(ahead, watch))
            heading = course;
        }
        rush = seen && mode === "close" && (d > 9 || breaching) && !hit;
      }
      const pace =
        mode === "close" && (!seen || rush)
          ? 7.05
          : mode === "peek"
            ? 2.45
            : closeQuarters && !seen && mode !== "sweep"
              ? 6.45
              : strategy.kind === "flank"
                ? 3.85
                : 4.45;
      speed = Math.cos(course - heading) * pace;
      side = Math.sin(course - heading) * pace;
    }
    function sidestep() {
      decision -= dt;
      if (decision <= 0) {
        decision = 0.46 + random() * 0.82;
        strafe = random() < 0.16 ? 0 : random() < 0.5 ? -1 : 1;
      }
      if (contact < 0.2) return 0;
      if (kit.scoped && d > 8 && !hit) {
        // Change the return angle while the action cycles. Stop again
        // before scoping. The next shot still has to earn its focus.
        return cycling && aimed ? (strafe || hand) * 2.65 : 0;
      }
      if (kit.art === "shotgun" && d < 10)
        return (strafe || hand) * (cycling ? 3.25 : 1.15);
      const pace = kit.pace > 1 ? 2.65 : d < 8 ? 2.25 : 1.85;
      return strafe * pace;
    }
    function engage() {
      // Different preferred distances prevent the group collapsing into one line.
      const preferred = personality.range;
      // Only sprint on a clear read that the opponent is looking away.
      // Hold fire while closing. The running footsteps are still audible.
      if (
        closeQuarters &&
        !hit &&
        (aimed === false || breaching) &&
        dodge <= 0 &&
        d > (kit.art === "shotgun" ? 5.7 : 7) &&
        (breaching || d < (kit.art === "shotgun" ? 21 : 16)) &&
        open(p.x + dx / d, p.z + dz / d, 0.42)
      ) {
        rush = true;
        speed = 7.1;
        mode = "rush";
        return;
      }
      const settingUp = personality.flank && contact < rules.reaction && d > 7;
      if (settingUp) {
        // Keep the entrance available for a crossing instead of charging
        // past the corner before the first burst.
        speed = 1.1;
      } else if (kit.scoped) {
        // Plant for a focused shot. A close push forces a pistol draw.
        speed = d < 8 ? -2.2 : 0;
      } else if (kit.art === "shotgun" && d < 10) {
        // Use the pump stroke to move. Slow down to tighten the pattern
        // when the next shell is ready.
        speed = d > 5.5 ? 4.2 : d > preferred ? (cycling ? 3.6 : 1.98) : 0;
      } else if (d > preferred + 2) {
        speed = closeQuarters ? (d > 10 ? 4.05 : 2.45) : 1.15;
      } else speed = d < preferred - 3 ? -1.3 : 0;
      side = settingUp ? 0 : sidestep();
      if (aimed && d > preferred + 4 && !kit.scoped && !settingUp && !side)
        side = hand * 2.1;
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
          remember
            ? closeQuarters && dist > 5
              ? 5.6
              : 2.15 + remember * 1.15
            : dist > 6
              ? closeQuarters
                ? 4.4
                : 3.15
              : 1.85,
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
        // Make up the detour behind cover. Slow down before the final
        // corner so the weapon is ready on entry to the scoring circle.
        const closing = closeQuarters && distance > 4 && (!seen || breaching);
        const pace = onPoint
          ? 1.8
          : closing
            ? 7.05
            : seen
              ? 3.15
              : distance > 7
                ? 4.7
                : 3.65;
        speed = Math.cos(course - heading) * pace;
        side = Math.sin(course - heading) * pace;
      } else {
        speed = side = 0;
        if (seen) side = sidestep();
        else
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
        const pace = goal.escape ? 4.35 : goal.safe ? 2.94 : 2.32;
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
    const lane =
      !seen &&
      !strategy &&
      impactTime <= 0 &&
      lost > 0.65 &&
      (soundTime <= 0 || Math.hypot(soundX - p.x, soundZ - p.z) > 7) &&
      planner.glance(p, yaw, clearBetween);
    // Turn all the way back to check a fresh sighting, even while running
    // toward a point. Only the remembered snapshot can guide this turn.
    if (impactTime > 0 && (!seen || d > 3)) {
      gaze = impactYaw;
    } else if (lane) {
      gaze = Math.atan2(lane.x - p.x, lane.z - p.z);
    } else if (
      !seen &&
      soundTime > 0 &&
      (!strategy?.post || Math.hypot(soundX - p.x, soundZ - p.z) < 7) &&
      (lost > 0.65 || !contact || (loud && lost > 0.32))
    ) {
      gaze = Math.atan2(soundX - p.x, soundZ - p.z);
    } else if (
      !seen &&
      !strategy &&
      clue?.source === "sight" &&
      lost <= 1.6 &&
      Math.hypot(tx - p.x, tz - p.z) > 0.5
    ) {
      gaze = Math.atan2(tx - p.x, tz - p.z);
    } else if (
      !seen &&
      !strategy &&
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
    // Break the line of fire without abandoning a capture or dodging into steel.
    if (dodge > 0 && !goal) {
      const lateral = impactYaw + (evade * Math.PI) / 2;
      const safe = (angle) => {
        const x = p.x + Math.sin(angle) * 0.95;
        const z = p.z + Math.cos(angle) * 0.95;
        return (
          open(x, z, 0.42) &&
          (!order?.anchor ||
            !order.zone ||
            Math.hypot(x - order.zone.x, z - order.zone.z) < order.zone.radius)
        );
      };
      if (!safe(lateral) && safe(lateral + Math.PI)) evade *= -1;
      const angle = impactYaw + (evade * Math.PI) / 2;
      if (safe(angle)) {
        speed = speed * 0.45 + Math.cos(angle - heading) * 2.65;
        side = side * 0.45 + Math.sin(angle - heading) * 2.65;
      }
    }
    const pace = Math.min(
      personality.pace,
      ((seen && !rush ? 4.65 : 7.45) * kit.pace) /
        Math.max(1, Math.hypot(speed, side)),
    );
    speed *= pace;
    side *= pace;
    const gain = 1 - Math.exp(-dt * 8);
    vx += (Math.sin(heading) * speed + Math.cos(heading) * side - vx) * gain;
    vz += (Math.cos(heading) * speed - Math.sin(heading) * side - vz) * gain;
    if (
      side &&
      (mode === "engage" || mode === "occupy") &&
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
      destination: strategy
        ? (strategy.goal ?? null)
        : goal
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
      intent: strategy?.kind ?? intent,
      ...(lane && {
        camp: true,
        read: "camp",
        watch: { x: lane.x, z: lane.z },
      }),
      ...(strategy && {
        camp: !!strategy.post,
        approach: strategy.phase === "close",
        planTime: planner.history.time - strategy.start,
        read: strategy.read,
        watch: { x: strategy.watch.x, z: strategy.watch.z },
      }),
      alerted: impactTime > 0 || dodge > 0,
      rush,
      canAct:
        seen &&
        !rush &&
        contact >= rules.reaction &&
        (impactTime <= 0 || d <= 3) &&
        mode !== "relocate" &&
        forward > 0.9 &&
        !hit,
    };
  }
  function chooseRoute(losses, slot, now) {
    const bold = random() < 0.18;
    const caution = bold ? 0.18 : 0.7 + random() * 0.8;
    return {
      review: now + 12 + slot,
      phase: random() * 2 * Math.PI,
      variance: bold ? 1 : personality.flank ? 7 : 4,
      cover: closeQuarters && !bold ? 12 : 0,
      shelter: closeQuarters && !bold ? (kit.art === "shotgun" ? 5 : 2) : 0,
      danger: losses
        .map(({ x, z, time, slot: fallen }) => ({
          x,
          z,
          weight:
            (fallen === slot ? 85 : 38) *
            caution *
            (1 - (now - time) / lossLifetime),
        }))
        .concat(bold ? [] : planner.lanes({ x: lastX, z: lastZ })),
    };
  }
  // Publish only the intended corridor. Later teammates can choose a
  // different entrance. The same field drives movement until the next order.
  function approachPoint(p, order, route) {
    travelField.refresh(order.x, order.z, route);
    return travelField.path(p.x, p.z, 13);
  }
  return {
    hear,
    ping: planner.ping,
    impact,
    passing,
    bearing: () => (impactTime > 0 ? impactYaw : null),
    confirmed,
    replaced(id) {
      confirmed(id, "left");
      planner.history.reads.delete(id);
    },
    outcome: planner.outcome,
    steer,
    report,
    fired: planner.shot,
    personality,
    history: planner.history,
    focus: planner.focus,
    chooseRoute,
    approachPoint,
  };
}
