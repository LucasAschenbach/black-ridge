import { MathUtils, Vector3 } from "three";

export const radius = 0.37;
export const stepHeight = 0.52;
const stride = 0.06;
const { smoothstep } = MathUtils;
const up = new Vector3(0, 1, 0);
const approaches = [0, -12.5, 12.5, -25, 25].map(MathUtils.degToRad);

// Probe from the same footprint the walker collides with, not the centre
// of the camera. Never use a jump's height as a second free reach boost.
function route(open, from, dx, dz, base, reach, stopOnTop) {
  const ceiling = base + 2;
  let lip,
    top,
    landing,
    support = 0;
  for (let d = stride; d < 3.25; d += stride) {
    const x = from.x + d * dx,
      z = from.z + d * dz;
    if (lip === undefined) {
      if (d > reach + 1e-6) return false; // No obstacle in this direction.
      if (open(x, z, radius, base)) continue;
      top = open.surface(x, z, radius, ceiling);
      if (top <= base + stepHeight || !open(from.x, from.z, radius, top + 0.08))
        break;
      lip = d - stride;
    }
    // A cabinet can stand on the back of a pallet, or a drum can meet a
    // barrier. Reach the higher lip only within the original arm span.
    if (!open(x, z, radius, top)) {
      const higher = open.surface(x, z, radius, ceiling);
      if (d - lip > 1.32 || higher <= top || !open(x, z, radius, higher)) break;
      top = higher;
      support = 0;
      landing = undefined;
    }
    // At a drum next to a slightly higher barrier the shoulder needs to
    // clear the higher edge. The hand can still push off the lower lid.
    if (open.surface(x, z, 0, top) >= top - 0.18) {
      support += stride;
      // The centre and both feet must have somewhere to land. A glancing
      // collision with the edge of a prop isn't an invitation to climb it.
      if (!landing && support >= 0.24 && supported(open, x, z, top))
        landing = d;
    }
    // At rest against a lip, climb only to the first safe footing. A
    // moving vault over low cover still needs space on the far side.
    if (stopOnTop || top - base > 1.3 || (landing && support >= 1.02)) {
      if (landing) return { lip, top, distance: landing };
    } else if (
      support >= 0.12 &&
      open(x, z, radius + 0.14, base) &&
      (!base || supported(open, x, z, base))
    ) {
      // Allow room to unfold after passing the trailing edge. Don't
      // require the extra runout in a tight lane.
      let distance = d;
      for (let i = 1; i <= 7; i++) {
        const run = d + i * stride;
        const rx = from.x + run * dx,
          rz = from.z + run * dz;
        if (
          !open(rx, rz, radius + 0.08, base) ||
          (base && !supported(open, rx, rz, base))
        )
          break;
        distance = run;
      }
      return { lip, top, distance, exit: d - 0.12 };
    }
  }
}

function supported(open, x, z, height) {
  for (const ox of [-0.19, 0.19])
    for (const oz of [-0.19, 0.19])
      if (open.surface(x + ox, z + oz, 0, height) !== height) return false;
  return true;
}

export function traversal(m, wish, forward) {
  if (!m.open.surface || wish.dot(forward) < -0.01) return null;
  const moving = wish.lengthSq() > 0.01;
  const base = m.grounded ? m.ground : m.takeoff;
  const reach = !moving ? 0.18 : m.grounded ? 0.96 : 0.48;
  const dir = (moving ? wish : forward).clone().normalize();
  const path = new Vector3();
  // Prefer a straight crossing. Only steer around a corner when the
  // requested path actually touches cover. Don't pull a clear jump sideways.
  for (const angle of approaches) {
    if (angle && !moving) break;
    path.copy(dir).applyAxisAngle(up, angle);
    const hit = route(m.open, m.body, path.x, path.z, base, reach, !moving);
    if (!angle && hit === false) return null;
    if (!hit || hit.top <= m.height + 0.05) continue;
    const { distance, top, exit, lip } = hit;
    // Cover the gaps between probes. A diagonal path can otherwise slip
    // through the tip of a tall neighbouring crate or an overhead guard.
    const r = radius + stride * 0.5;
    let clear = true;
    for (let d = stride * 0.5; d < distance; d += stride) {
      const x = m.body.x + d * path.x,
        z = m.body.z + d * path.z;
      if (!m.open(x, z, r, top) || !m.open(x, z, r, top + 0.08)) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    const approach = Math.max(0, m.velocity.dot(path));
    const rise = top - m.height;
    // A diagonal vault can cover twice the distance of a head-on one.
    // Allocate time to the actual clearance, including the runout.
    const liftTime = exit
      ? Math.max(0.14 + 0.012 * rise, lip / 5.1)
      : Math.max(0.16 + 0.09 * rise, lip / 3.8);
    const crossTime = exit
      ? Math.max(0.215, (exit - lip) / 5.25)
      : Math.max(0.23, (distance - lip) / 3.1);
    const duration = liftTime + crossTime + (exit ? 0.15 : 0);
    return {
      time: 0,
      duration,
      liftTime,
      crossTime,
      from: m.body.clone(),
      to: m.body.clone().addScaledVector(path, distance),
      base: m.height,
      top: exit ? 0 : top,
      end: exit ? base : top,
      lip,
      exit: exit ?? distance,
      distance,
      rise,
      speed: approach,
      lift: Math.max(0, m.vy),
    };
  }
  return null;
}

// Hermite segments meet at the lip and trailing edge with the same speed.
// Tangents are bounded by the adjacent spans so feet cannot overshoot the
// collision plane, even starting flush against the face at a sprint.
function progress(t, span, seconds, v0, v1) {
  return (
    span * t * t * (3 - 2 * t) + seconds * t * (1 - t) * (v0 * (1 - t) - v1 * t)
  );
}

export function traverse(m, dt, wish) {
  const a = m.vault;
  a.time = Math.min(a.duration, a.time + dt);
  const t = a.time / a.duration;
  m.vaultWeight = Math.sin(t * Math.PI);
  // A room already running during a rolling update can still send the
  // old endpoint-only vault. Finish it on its original path so prediction
  // does not divide by missing segment times or move through a wall.
  if (a.distance == null) {
    m.body.lerpVectors(a.from, a.to, smoothstep(t, a.top ? 0.4 : 0.07, 0.93));
    m.height = a.top
      ? a.base +
        (a.top - a.base) * smoothstep(t, 0, 0.48) +
        m.vaultWeight * 0.12
      : m.vaultWeight * 1.02;
    if (t === 1) {
      m.ground = m.height = a.top ?? 0;
      m.velocity
        .subVectors(a.to, a.from)
        .normalize()
        .multiplyScalar(a.top ? 0 : 3.6);
      m.vaultWeight = 0;
      m.vault = null;
    }
    return;
  }
  const over = !a.top;
  const { liftTime, crossTime, lip, exit, distance } = a;
  const landTime = a.duration - liftTime - crossTime;
  const climb = Math.min(1, a.time / liftTime);
  const across = MathUtils.clamp((a.time - liftTime) / crossTime, 0, 1);
  const coast = over
    ? MathUtils.clamp(1 - (a.duration - a.time) / landTime, 0, 1)
    : 0;
  const entryLimit = (1.5 * lip) / liftTime;
  const crestLimit = (1.5 * (exit - lip)) / crossTime;
  const endLimit = over ? (1.5 * (distance - exit)) / landTime : crestLimit;
  const v0 = Math.min(entryLimit, a.speed);
  const v1 = Math.min(entryLimit, crestLimit, over ? 4.9 : 2.45);
  const v2 = Math.min(crestLimit, endLimit, over ? 4.9 : 2.45);
  const v3 = Math.min(endLimit, MathUtils.clamp(a.speed * 0.84, 3.6, 6.1));
  const move =
    progress(climb, lip, liftTime, v0, v1) +
    progress(across, exit - lip, crossTime, v1, v2) +
    progress(coast, distance - exit, landTime, v2, v3);
  m.velocity.copy(m.body);
  m.body.lerpVectors(a.from, a.to, move / distance);
  m.velocity.subVectors(m.body, m.velocity).divideScalar(dt);
  const liftSpeed = Math.min(1.6 * a.rise, a.lift * liftTime);
  const drop = smoothstep(coast, 0, 1);
  m.height =
    a.base +
    a.rise * smoothstep(climb, 0, 1) +
    liftSpeed * climb * (1 - climb) ** 2 +
    0.06 * Math.sin(Math.PI * t) -
    (a.base + a.rise - a.end) * drop;
  if (t < 1) return;
  m.vault = null;
  m.vaultWeight = 0;
  m.ground = m.height = a.end;
  m.velocity.subVectors(a.to, a.from).normalize();
  m.velocity.multiplyScalar(
    (over ? v3 : v2) * Math.max(0, wish.dot(m.velocity)),
  );
}

export function traversalEye(a) {
  const t = a.time / a.duration;
  const crest = a.top ? 0.78 : 0.45;
  const peak = a.top ? a.rise + 0.045 : a.rise * 0.75;
  const lift = Math.min(1, t / crest);
  const launch = Math.min(a.lift * crest * a.duration, peak * 2);
  return (
    a.base +
    peak * smoothstep(lift, 0, 1) +
    launch * lift * (1 - lift) ** 2 -
    (a.base + peak - a.end) * smoothstep(t, crest, 1)
  );
}
