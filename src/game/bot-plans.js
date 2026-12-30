import { makePosts } from "./bot-posts.js";
import { roster } from "./loadouts.js";

// Callsign order in standings.js. Give both alternating online teams and
// the first four solo opponents one of each operator and one of each style.
// The two close-range operators can both pursue or take a side route.
export const squad = [
  { style: "Hunter", operator: 3 }, // Kestrel · Flint
  { style: "Trickster", operator: 0 }, // Haze · Rook
  { style: "Flanker", operator: 1 }, // Sable · Flux
  { style: "Sentry", operator: 2 }, // Reed · Vale
  { style: "Trickster", operator: 0 }, // Atlas · Rook
  { style: "Hunter", operator: 1 }, // Knox · Flux
  { style: "Sentry", operator: 2 }, // Echo · Vale
  { style: "Flanker", operator: 3 }, // Lynx · Flint
];

const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angle = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const offset = (p, yaw, d) => ({
  x: p.x + Math.sin(yaw) * d,
  z: p.z + Math.cos(yaw) * d,
  eye: p.eye,
});

// Keep a few coarse approach lanes across lives. Seeing someone for 100
// frames is still just one encounter. Never retain a live actor.
function notice(lanes, sight, now) {
  for (let i = lanes.length - 1; i >= 0; i--)
    if (now - lanes[i].time > 45) lanes.splice(i, 1);
  const lane = lanes.find((l) => range(l, sight) < 4);
  if (lane) {
    if (now - lane.time > 3) {
      lane.time = now;
      lane.visits = Math.min(4, lane.visits + 1);
    }
    return;
  }
  if (lanes.length === 6) {
    lanes.sort((a, b) => a.time - b.time);
    lanes.shift();
  }
  lanes.push({
    x: Math.round(sight.x / 3) * 3,
    z: Math.round(sight.z / 3) * 3,
    visits: 1,
    time: now,
  });
}

// Two distinct encounters are needed to infer a tendency. Count motion
// along the original line of sight so a stationary player never looks like
// a rusher just because the bot moved. Nothing here survives the match.
function learn(history, last, p, sight) {
  const now = history.time;
  const prior = history.reads.get(sight.id);
  const score = prior && now - prior.time < 45 ? prior.score : 0;
  if (!last.origin || now - last.time > 0.18)
    last.origin = { x: sight.x, z: sight.z, yaw: angle(p, sight) };
  const origin = last.origin;
  const progress =
    (origin.x - sight.x) * Math.sin(origin.yaw) +
    (origin.z - sight.z) * Math.cos(origin.yaw);
  if (
    !last.counted &&
    Math.abs(progress) > 1.5 &&
    (!prior || now - prior.time > 3)
  ) {
    last.counted = true;
    const next = Math.max(-3, Math.min(3, score + Math.sign(progress)));
    history.reads.set(sight.id, { score: next, time: now });
    return next;
  }
  return score;
}

// Short moves must be directly walkable. A blind corner across a wall
// that takes a ten-metre detour to reach makes a poor ambush.
function walkable(p, q, open) {
  const steps = Math.ceil(range(p, q) / 0.4);
  for (let i = steps; i > 0; i--)
    if (
      !open(
        p.x + ((q.x - p.x) * i) / steps,
        p.z + ((q.z - p.z) * i) / steps,
        0.42,
      )
    )
      return false;
  return true;
}

function permitted(order, q) {
  if (!order) return true;
  return order.roam > 0 && range(order.zone, q) <= order.roam;
}

// Withdraw from a real exchange to a blind spot with a view of the
// approach. Watch the corner a pursuer would round, not the hidden target.
function lure(p, enemy, hand, order, open, clear) {
  const yaw = angle(p, enemy);
  const approach = offset(p, yaw, Math.min(2.4, range(p, enemy) * 0.38));
  let best,
    score = -Infinity;
  for (const sign of [hand, -hand]) {
    for (const back of [0.25, 1.8, 3.4]) {
      for (const side of [0.85, 1.6, 2.6, 3.8]) {
        const q = offset(
          offset(p, yaw, -back),
          yaw + (sign * Math.PI) / 2,
          side,
        );
        if (!permitted(order, q) || !walkable(p, q, open) || clear(q, enemy))
          continue;
        const entry = clear(q, approach) ? approach : { x: p.x, z: p.z };
        const value =
          -Math.abs(2.5 - range(p, q)) +
          back * 0.22 +
          (entry === approach ? 1 : 0) +
          (sign === hand ? 0.25 : 0);
        if (value > score) {
          best = { goal: q, watch: entry, peek: { x: p.x, z: p.z } };
          score = value;
        }
      }
    }
  }
  return best;
}

// Pick a different firing lane. Prefer a crossing that goes behind cover
// and opens up again on the far side. Only test map geometry.
function flank(p, enemy, hand, order, open, clear, screened = false) {
  const yaw = angle(p, enemy);
  const advance = Math.min(6, range(p, enemy) * 0.6);
  let best,
    score = -Infinity;
  for (const sign of [hand, -hand]) {
    for (const width of [3.2, 5, 7]) {
      for (const forward of screened ? [6, 3, 1.2, -1.5] : [1.2, -1.5]) {
        if (screened && forward > advance) continue;
        const q = offset(
          offset(p, yaw, forward),
          yaw + (sign * Math.PI) / 2,
          width,
        );
        if (!permitted(order, q) || !walkable(p, q, open)) continue;
        const covered = !clear(q, enemy);
        if (screened && !covered) continue;
        for (const along of [advance, advance * 0.6, 0]) {
          if (screened && forward + along > range(p, enemy) - 2) continue;
          const end = along ? offset(q, yaw, along) : q;
          if (
            !permitted(order, end) ||
            !walkable(q, end, open) ||
            !clear(end, enemy)
          )
            continue;
          // Against someone holding the original angle, favour advancing
          // behind the obstacle. A second exposed strafe is no improvement.
          const approach =
            screened && along
              ? !clear(offset(q, yaw, along * 0.5), enemy)
              : false;
          const value =
            (covered ? 4 : 0) +
            (approach ? 3 : 0) +
            (forward + along) * 0.35 +
            (sign === hand ? 0.8 : 0) -
            Math.abs(width - 5) * 0.55;
          if (value > score) {
            best = { goal: q, turn: along ? end : null };
            score = value;
          }
          break;
        }
      }
    }
  }
  return best;
}

// Check a single plausible exit along the last observed direction of travel.
function exit(p, last, hand, order, open) {
  const yaw =
    Math.hypot(last.vx, last.vz) > 1.3
      ? Math.atan2(last.vx, last.vz)
      : last.bearing;
  for (const turn of [
    0,
    hand * 0.85,
    -hand * 0.85,
    hand * 1.57,
    -hand * 1.57,
  ]) {
    const q = offset(last, yaw + turn, 4);
    if (permitted(order, q) && walkable(p, q, open)) return q;
  }
}

// Find an overlook with nearby cover, preferably off the centreline.
// The watch point is a coarse high-traffic area, never an unseen opponent.
function overlook(p, lane, order, open, clear) {
  const yaw = angle(p, lane);
  let best,
    score = clear(p, lane) ? 0 : -Infinity;
  for (const sign of [-1, 1]) {
    const side = yaw + (sign * Math.PI) / 2;
    for (const d of [1.5, 3, 4.5]) {
      const q = offset(p, side, d);
      if (!permitted(order, q) || !walkable(p, q, open) || !clear(q, lane))
        continue;
      const edge = offset(q, side, 1.25);
      const value = (open(edge.x, edge.z, 0.4) ? 0 : 2) - d * 0.25;
      if (value > score) {
        best = q;
        score = value;
      }
    }
  }
  if (score > -Infinity) return { goal: best ?? null, watch: lane };
}

// Long-running decisions own movement and search direction. Aiming,
// seeing, weapon timing, damage reactions and collision stay in the brain.
export function makePlanner(
  personality,
  open,
  random,
  clearTrack,
  approach,
  history = { lanes: [], reads: new Map(), time: 0 },
) {
  const { style, hand, commitment } = personality;
  const posts = makePosts(history, open, commitment);
  const kit = roster[personality.operator ?? 0];
  const short = kit.profile.near < 10;
  // Leave a little room for a moving target inside full damage range.
  // For a scoped rifle, stop before the distant spotting cone tightens.
  const reach = kit.scoped
    ? 34
    : kit.profile.near - (short && kit.art !== "shotgun" ? 0.5 : 1);
  let last,
    plan,
    trail,
    cooldown = 0,
    review = 0,
    positionAt = 0,
    checkAt = 0,
    glance,
    report,
    outcome;
  const sentry = style === "Sentry";
  const hunter = style === "Hunter";

  function finish(reason, delay = 2) {
    if (!plan) return;
    if (plan.post) plan.post.retry = history.time + delay;
    cooldown = history.time + delay;
    outcome = {
      kind: plan.kind,
      reason,
      time: history.time,
      paused: plan === trail?.plan,
    };
    plan = null;
  }
  function start(kind, phase, seconds, goal, watch) {
    plan = {
      kind,
      phase,
      goal,
      watch,
      id: last?.id,
      start: history.time,
      until: history.time + seconds,
    };
    if (last?.tendency >= 2) plan.read = "push";
    if (last?.tendency <= -2) plan.read = "retreat";
    if (kind === "hunt") plan.deadline = plan.until;
  }
  function observe(p, sight, now, aimed) {
    if (plan?.kind === "position") {
      if (range(plan.watch, sight) < 4) plan.id = sight.id;
      // A distant passer-by needn't derail a covered approach. An
      // immediate threat or actually seeing the mark leave its post does.
      else if (
        plan.phase !== "close" ||
        aimed ||
        range(p, sight) <= 14 ||
        plan.id === sight.id
      )
        finish("threat", 0.5);
    }
    if (!last || last.id !== sight.id || now - last.time > 1.6) {
      if (plan && plan.kind !== "position" && plan.id !== sight.id) {
        // A closer threat takes priority. Preserve one interrupted hunt
        // briefly, with its original deadline and last real observation.
        if (hunter && plan.kind === "hunt" && now - last.time < 2)
          trail = { last, plan };
        finish("threat", 0.5);
      }
      last = { id: sight.id, first: now, shots: 0 };
    }
    last.tendency = learn(history, last, p, sight);
    // A quick read of a held angle needs continuous sight. Long-term
    // suspicions use a separate, coarse record of repeated evidence.
    if (!aimed || now - last.time > 0.18) last.post = null;
    if (aimed && (!last.post || range(last.post, sight) > 1.1))
      last.post = { x: sight.x, z: sight.z, since: now };
    last.holding = !!last.post && now - last.post.since >= 0.48;
    posts.sighting(sight, last.holding);
    last.track = sight;
    last.x = sight.x;
    last.z = sight.z;
    last.eye = sight.eye;
    last.vx = sight.vx;
    last.vz = sight.vz;
    last.bearing = angle(p, last);
    last.time = now;
    if (!last.noticed && now - last.first >= 0.2) {
      last.noticed = true;
      notice(history.lanes, last, now);
    }
  }
  function cross(p, mark, order, clear, screened = false) {
    const path = flank(p, mark, hand, order, open, clear, screened);
    if (!path) return;
    start("flank", "cross", 3.1, path.goal, mark);
    plan.turn = path.turn;
    plan.id = mark.id;
    if (mark.source === "report") plan.read = undefined;
    if (screened) plan.read = "hold";
  }
  function tryMove(p, order, clear, visible) {
    const d = range(p, last);
    if (d < 2 || d > 23) return;
    const rush = last.tendency >= 2;
    const retreats = last.tendency <= -2;
    if (hunter && !last.pursued && permitted(order, last) && !rush) {
      last.pursued = true;
      start(
        "hunt",
        visible ? "press" : "pursue",
        8 + 2 * commitment,
        visible ? null : { x: last.x, z: last.z },
        last,
      );
      return;
    }
    if (
      visible &&
      (last.shots >= 3 || (last.shots && (rush || last.tendency))) &&
      (style === "Trickster" || (rush && !sentry)) &&
      !last.holding &&
      !retreats &&
      d >= 3 &&
      d < 17 &&
      (!last.tryAt ||
        (last.shots >= 3 && range(p, last.tryAt) > 1.5 && !last.retry))
    ) {
      last.retry = !!last.tryAt;
      last.tryAt = { x: p.x, z: p.z };
      const trap = lure(p, last, hand, order, open, clear);
      if (trap) {
        start("bait", "withdraw", 1.8, trap.goal, trap.watch);
        plan.peek = trap.peek;
        return;
      }
    }
    if (
      (style === "Flanker" || (retreats && style === "Trickster")) &&
      d >= 5 &&
      !last.triedFlank
    ) {
      last.triedFlank = true;
      cross(p, last, order, clear);
      if (plan) return;
    }
    if (visible) return;
    if (!sentry && !rush && (retreats || random() < 0.38)) {
      if (!permitted(order, last)) return;
      start("hunt", "pursue", 5, { x: last.x, z: last.z }, last);
    } else if (sentry || rush || style === "Trickster") {
      start("watch", "ambush", 1.5 + 2 * commitment, null, last);
    }
  }
  function busyLane(p, now) {
    let best,
      value = 0;
    for (const lane of history.lanes) {
      const age = now - lane.time,
        d = range(p, lane);
      if (lane.visits < 2 || age > 35 || d < 3 || d > 40) continue;
      const priority = (lane.visits * (1 - age / 45)) / (6 + d);
      if (priority > value) {
        best = lane;
        value = priority;
      }
    }
    return best;
  }

  // Flank to a range where the primary can finish the fight, or find a
  // firing angle for a longer weapon. The search owns a fixed snapshot.
  // A footstep or a passing bullet alone cannot start a long pursuit.
  function position(p, mark, order, clear, post, id) {
    const d = range(p, mark);
    if (d < 2 || (!post && (d > 29 || d < (short ? 9 : 11)))) return;
    const watch = {
      x: mark.x,
      z: mark.z,
      eye: mark.eye,
      bearing: post?.bearing,
    };
    const side = post?.attempts % 2 ? -hand : hand;
    const inRange = d <= reach && clear(p, watch);
    positionAt = history.time + 1.5;
    const route =
      !inRange &&
      approach(p, watch, reach, side, clear, (q) => permitted(order, q));
    // Keep the sidearm option in an open field. Never call an uncovered
    // charge a flank or stand checking a position through a wall.
    if (!inRange && (!route || (short && route.sheltered < 5))) return;
    const path = route?.path;
    if (post) post.attempts++;
    start(
      "position",
      path ? (short ? "close" : "angle") : "check",
      path ? Math.min(9, 2 + path.length * 0.15) : 1.5,
      path?.[0],
      watch,
    );
    plan.path = path;
    plan.cursor = 0;
    plan.id = id;
    plan.post = post;
    plan.read = post ? "camp" : undefined;
  }

  function checkedEmpty(state, p, yaw, clear, duration) {
    const now = history.time;
    const q = state.post;
    if (
      now - q.time <= 1 ||
      Math.cos(angle(p, q) - yaw) <= 0.9 ||
      !clear(p, q)
    ) {
      state.checked = null;
      return false;
    }
    state.checked ??= now;
    if (now - state.checked <= duration) return false;
    posts.cleared(q);
    return true;
  }

  function reposition(p, seen, now, yaw, clear) {
    if (plan.post && !posts.active(plan.post)) return finish("cold", 0.5);
    if (seen && (!short || range(p, last) <= reach + 1))
      return finish("contact", 0.5);
    if (now >= plan.until) return finish("timeout");
    // Follow the actual screened path, not a new shortest path to its end.
    // Look a stride ahead, without cutting a corner on an inside turn.
    if (plan.path) {
      const path = plan.path;
      while (plan.cursor < path.length && range(p, path[plan.cursor]) < 0.62) {
        if (
          plan.cursor === path.length - 1 &&
          !clear(p, plan.watch) &&
          range(p, path[plan.cursor]) > 0.15
        )
          break;
        plan.cursor++;
      }
      if (plan.cursor < path.length) {
        let i = plan.cursor;
        while (
          i < plan.cursor + 2 &&
          i + 1 < path.length &&
          walkable(p, path[i + 1], open)
        )
          i++;
        plan.goal = path[i];
        return;
      }
      plan.path = plan.goal = null;
      plan.phase = "check";
      plan.until = now + 1.2;
    }
    if (plan.post && !seen && checkedEmpty(plan, p, yaw, clear, 0.65))
      finish("checked");
  }
  function hunt(p, order, seen, arrived, now) {
    // Preserve the original deadline even after several reacquisitions.
    if (now >= plan.deadline || (!seen && now >= plan.until)) {
      if (!seen) clearTrack(last.track);
      return finish(seen ? "timeout" : "cold");
    }
    if (seen) {
      if (!permitted(order, last)) return finish("objective");
      last.pursued = true;
      plan.until = plan.deadline;
      plan.phase = "press";
      plan.watch = last;
      plan.goal = null;
    } else if (plan.phase === "press") {
      if (!permitted(order, last)) return finish("objective");
      plan.phase = "pursue";
      plan.goal = { x: last.x, z: last.z };
    } else if (arrived) {
      // We have cleared this position. Keep the guess in the plan, but
      // don't send the ordinary investigation back to the same spot.
      clearTrack(last.track);
      const next = plan.phase === "pursue" && exit(p, last, hand, order, open);
      plan.goal = next || null;
      plan.watch = next || offset(p, last.bearing, 3);
      plan.phase = next ? "cutoff" : "sweep";
      plan.until = Math.min(plan.until, now + (next ? 2.8 : 1.35));
    }
  }

  function bait(seen, arrived, order, now) {
    if (plan.phase === "withdraw") {
      if (now >= plan.until) return finish("timeout");
      if (!arrived || seen) return;
      plan.phase = "ambush";
      plan.goal = null;
      plan.until = now + 1.5 + 1.2 * commitment + random() * 0.65;
    } else if (seen || arrived) {
      // A real sighting hands control back to combat, including its normal aim delay.
      finish(seen ? "contact" : "checked", 3);
    } else if (now >= plan.until) {
      if (plan.phase !== "ambush") return finish("timeout");
      if (!permitted(order, plan.peek)) return finish("objective");
      plan.phase = "peek";
      plan.goal = plan.peek;
      plan.watch = last;
      plan.until = now + 1.8;
    }
  }

  function advance(p, order, seen, now, yaw, clear) {
    const arrived = plan.goal && range(p, plan.goal) < 0.65;
    switch (plan.kind) {
      case "position":
        return reposition(p, seen, now, yaw, clear);
      case "hunt":
        return hunt(p, order, seen, arrived, now);
      case "bait":
        return bait(seen, arrived, order, now);
      case "flank":
        if (now >= plan.until) return finish("timeout");
        if (!arrived) return;
        if (!plan.turn) return finish("angle", 3);
        if (!permitted(order, plan.turn)) return finish("objective", 3);
        plan.phase = "intercept";
        plan.goal = plan.turn;
        plan.turn = null;
        plan.until = now + 2.3;
        return;
      case "watch":
        if (seen || now >= plan.until)
          return finish(seen ? "contact" : "checked");
        if (arrived) {
          plan.phase = "guard";
          plan.goal = null;
          plan.until = now + 2 + 2 * commitment;
        }
    }
  }

  function step(p, clue, seen, dt, order, hp, clear, interrupted, aimed, yaw) {
    history.time += dt;
    const now = history.time;
    if (
      trail &&
      (now - trail.last.time > 3.5 ||
        now >= trail.plan.deadline ||
        !permitted(order, trail.last) ||
        !permitted(order, p))
    )
      trail = null;
    if (
      trail &&
      (seen ? clue.track.id === trail.last.id : !last || now - last.time > 0.4)
    ) {
      // Resume an interrupted search only once the immediate danger is gone.
      last = trail.last;
      plan = trail.plan;
      trail = null;
    }
    if (seen) observe(p, clue.track, now, aimed);
    const gap = last ? now - last.time : Infinity;
    if (
      interrupted ||
      hp <= 22 ||
      order?.early ||
      order?.urgent ||
      order?.changed
    ) {
      trail = null;
      return finish(interrupted || (hp <= 22 ? "hurt" : "objective"));
    }
    // A sentry can watch a lane from its assigned station even when there
    // are no spare teammates. It must not walk off a contested point.
    const stationed = sentry && order?.secure && range(p, order) <= 1.1;
    if (
      plan &&
      !(stationed && plan.kind === "watch" && !plan.goal) &&
      (!permitted(order, p) || (plan.goal && !permitted(order, plan.goal)))
    )
      return finish("objective");
    if (plan) advance(p, order, seen, now, yaw, clear);
    if (
      clear &&
      !trail &&
      now >= cooldown &&
      now >= positionAt &&
      (!plan || plan.phase === "press") &&
      permitted(order, p)
    ) {
      const post = posts.best(p);
      if (
        post &&
        (!seen
          ? gap > 0.55 || range(last, post) < 4
          : short && range(p, last) > reach + 2 && range(last, post) < 4)
      ) {
        position(p, post, order, clear, post, post.id);
      } else if (
        seen &&
        short &&
        aimed !== false &&
        last.noticed &&
        (range(p, last) > 17 ||
          (range(p, last) > 11 && now - last.first > 0.6)) &&
        !last.routed
      ) {
        last.routed = true;
        position(p, last, order, clear, null, last.id);
      } else if (
        !seen &&
        gap > 1 &&
        clue?.source === "sound" &&
        clue.confidence > 0.36 &&
        !order
      ) {
        position(p, clue, order, clear);
      }
    }
    // A held long lane changes the approach even during a committed hunt.
    // Rifles can trade from range. Short guns need cover to gain ground.
    if (
      seen &&
      clear &&
      !sentry &&
      !trail &&
      last.holding &&
      (!plan || plan.phase === "press") &&
      now >= cooldown &&
      permitted(order, p) &&
      range(p, last) > personality.range + 4 &&
      (!last.screen ||
        (now - last.screen.time > 2 && range(last.screen, p) > 3))
    ) {
      last.screen = { x: p.x, z: p.z, time: now };
      cross(p, last, order, clear, true);
    }
    if (plan || trail || now < cooldown || !clear) return plan;
    if (!stationed && !permitted(order, p)) return;
    if (last?.noticed && seen && (hunter || last.shots >= 1))
      tryMove(p, order, clear, true);
    if (!seen && last?.noticed && gap >= 0.22 && gap < 0.6 && !last.pursued) {
      tryMove(p, order, clear, false);
      last.pursued = true;
    }
    if (
      !plan &&
      !seen &&
      style === "Flanker" &&
      clue?.source === "report" &&
      clue.track !== report &&
      clue.confidence > 0.48
    ) {
      report = clue.track;
      if (range(p, report) >= 5 && range(p, report) < 20)
        cross(p, report, order, clear);
    }
    if (!plan && !seen && sentry && gap > 4 && now >= review) {
      review = now + 1;
      const lane = busyLane(p, now);
      const post = lane && overlook(p, lane, order, open, clear);
      if (post) {
        start(
          "watch",
          post.goal ? "position" : "guard",
          post.goal ? 2 : 2 + 2 * commitment,
          post.goal,
          post.watch,
        );
        plan.id = undefined;
        plan.read = undefined;
        review = now + 12;
      }
    }
    return plan;
  }
  return {
    history,
    step,
    ping: posts.ping,
    lanes: posts.lanes,
    shot() {
      if (!last) return;
      last.shots++;
      posts.fought(last);
    },
    glance(p, yaw, clear) {
      if (!clear) return;
      const now = history.time;
      if (now >= checkAt) {
        checkAt = now + 0.18;
        const post = posts.best(p, true, clear);
        if (post) {
          glance = { post, until: now + 0.85 };
          checkAt = now + 3.5;
        }
      }
      if (
        glance &&
        now < glance.until &&
        history.posts.includes(glance.post) &&
        !checkedEmpty(glance, p, yaw, clear, 0.55)
      )
        return glance.post;
    },
    outcome() {
      return !plan && outcome && history.time - outcome.time < 2
        ? outcome
        : undefined;
    },
    confirmed(id, reason = "kill") {
      posts.forget(id);
      if (trail?.last.id === id) trail = null;
      if (last?.id === id) last = null;
      if (plan?.id === id) finish(reason, 1);
    },
    focus(id, sight) {
      return (
        (hunter && plan?.kind === "hunt" && plan.id === id) ||
        (!!sight && posts.matches(sight))
      );
    },
  };
}
