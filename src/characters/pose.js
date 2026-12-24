import { supportGrips, diopterGrip } from "../weapons/support-grips.js";
import { triggerGrips } from "../weapons/trigger-grips.js";
import {
  worldScale,
  timing,
  pumpStroke,
  actionStroke,
  chargingReach,
  shellFeed,
  shellPoseTime,
  smallParts,
  triggerPressure,
  feedTravel,
  seatShell,
  inspectionPose,
  focusRotation,
} from "../weapons/weapon-motion.js";
import { shell } from "../weapons/weapon-detail.js";
import * as T from "three";
const V = T.Vector3,
  Q = T.Quaternion;
const { clamp, lerp, smoothstep: ease } = T.MathUtils;
const matrix = new T.Matrix4();
const worldRotation = (node, out) =>
  out.setFromRotationMatrix(matrix.extractRotation(node.matrixWorld));
const read = (node, out) => out.setFromMatrixPosition(node.matrixWorld);
const lookup = (root, side, part) =>
  root.getObjectByName("mixamorig" + side + part);

// Solve in metres, independent of the importer's FBX axis and unit conversion.
// The pole puts the knee in front of the hip and the elbow behind the wrist.
// Only touch the chain itself here, the renderer updates the skin once later.
function twoLink(upper, lower, end) {
  const a = new V(),
    b = new V(),
    c = new V(),
    axis = new V(),
    bend = new V(),
    goal = new V();
  const parent = new Q(),
    delta = new Q(),
    q = new Q();
  function turn(joint, from, to) {
    worldRotation(joint.parent, parent);
    delta.setFromUnitVectors(from.normalize(), to.normalize());
    joint.quaternion.premultiply(
      q.copy(parent).invert().multiply(delta).multiply(parent),
    );
    joint.updateWorldMatrix(false, false);
  }
  const across = new V(),
    up = new V();
  return (target, pole, rotation, supportY) => {
    read(upper, a);
    read(lower, b);
    read(end, c);
    const l = a.distanceTo(b),
      r = b.distanceTo(c);
    axis.subVectors(target, a);
    const d = clamp(axis.length(), Math.abs(l - r) + 0.0001, l + r - 0.0002);
    axis.normalize();
    goal.copy(a).addScaledVector(axis, d);
    const along = (l * l - r * r + d * d) / (2 * d);
    const radius = Math.sqrt(Math.max(0, l * l - along * along));
    bend
      .copy(pole)
      .addScaledVector(axis, -pole.dot(axis))
      .normalize()
      .multiplyScalar(radius)
      .addScaledVector(axis, along);
    // At ground level the pad can run out of space before the wrist
    // does. Move the elbow around the shoulder-to-hand axis. This keeps
    // both arm lengths and the wrist contact intact, even during a crawl.
    if (supportY !== undefined && a.y + bend.y < supportY) {
      across.set(axis.z, 0, -axis.x);
      const vertical = across.length();
      if (vertical > 0.0001) {
        across.divideScalar(vertical);
        up.crossVectors(axis, across);
        const height = clamp(
          (supportY - a.y - along * axis.y) / vertical,
          -radius,
          radius,
        );
        const side = Math.sqrt(Math.max(0, radius * radius - height * height));
        bend
          .copy(axis)
          .multiplyScalar(along)
          .addScaledVector(up, height)
          .addScaledVector(across, across.dot(pole) < 0 ? -side : side);
      }
    }
    turn(upper, b.sub(a), bend);
    lower.updateWorldMatrix(false, false);
    end.updateWorldMatrix(false, false);
    read(lower, b);
    read(end, c);
    turn(lower, c.sub(b), goal.sub(b));
    end.quaternion
      .copy(worldRotation(lower, parent))
      .invert()
      .multiply(rotation);
    end.updateWorldMatrix(false, false);
  };
}

export function legsFor(root, actor, remastered) {
  const pole = new V(),
    foot = new Q(),
    rootQ = new Q(),
    angles = new T.Euler(0, 0, 0, "YZX");
  const inverse = new T.Matrix4(),
    hip = new V(),
    delta = new V();
  const legs = [1, -1].map((s) => {
    const bone = (part) => lookup(root, s > 0 ? "Left" : "Right", part);
    const upper = bone("UpLeg"),
      lower = bone("Leg"),
      ankle = bone("Foot"),
      toe = bone("ToeBase");
    return {
      s,
      upper,
      lower,
      ankle,
      toe,
      sole: toe.quaternion.clone(),
      target: new V(),
      lift: 0,
      solve: twoLink(upper, lower, ankle),
    };
  });
  const baseHeight = remastered ? 0.136 : 0.11;
  let phase = 0;
  return (crouch, crawl, stride, dt, lateral, forward) => {
    worldRotation(root, rootQ);
    inverse.copy(root.matrixWorld).invert();
    if (!dt) phase = 0;
    const speed = Math.hypot(lateral, forward);
    const travel = Math.max(speed, 0.05);
    const side = lateral / travel,
      advance = forward / travel;
    const sprint = ease(speed, 2.7, 7) * (1 - crouch) * (1 - crawl);
    const duration = 0.52 - 0.235 * sprint;
    const reach = lerp(0.625 - 0.224 * crouch + 0.166 * sprint, 0.207, crawl);
    const span = reach * (1 - 0.512 * Math.abs(side) * (1 - crawl));
    // The support boot moves backwards at ground speed while the other
    // recovers. Quicker runs include a short flight phase between steps.
    phase = (phase + Math.min(3.57, (speed * duration) / span) * dt) % 1;
    let sink = 0;
    for (const leg of legs) {
      const { s, target, upper, lower, ankle } = leg;
      const t = (phase + (s > 0 ? 0 : 0.5)) % 1;
      const swing = Math.max(0, (t - duration) / (1 - duration));
      const step = t < duration ? 0.5 - t / duration : ease(swing, 0, 1) - 0.5;
      const lift = (leg.lift = Math.sin(Math.PI * swing) ** 2 * stride);
      const spread =
        0.163 + 0.068 * crouch + 0.12 * crawl + 0.051 * Math.abs(side) * stride;
      const x = s * spread + step * span * stride * side;
      const trail = crawl * (1 - crawl);
      const z =
        lerp(
          s * (0.179 + 0.037 * crouch) * (1 - stride * 0.84) -
            0.071 -
            0.044 * crouch,
          -1.08 + 0.042 * s,
          crawl - 0.219 * s * trail,
        ) +
        step * span * stride * advance;
      // The soles roll onto their toes when the player drops to the floor.
      // Account for the arc of the two different boot meshes.
      const y =
        lerp(baseHeight, remastered ? 0.182 : 0.165, crawl) -
        (remastered ? 0.083 : 0.021) * trail * (1.38 - crawl) +
        (0.133 + 0.112 * sprint - 0.077 * crawl - 0.027 * crouch) * lift;
      target.set(x, y, z);
      // A straight supporting knee is a hard limit on pelvis height. Compute
      // both limits before solving either leg, including the mocap hip bob.
      read(upper, hip).applyMatrix4(inverse);
      const horizontal = (x - hip.x) ** 2 + (z - hip.z) ** 2;
      read(lower, pole);
      const limit =
        read(upper, delta).distanceTo(pole) +
        pole.distanceTo(read(ankle, delta)) -
        0.003;
      sink = Math.max(
        sink,
        hip.y - y - Math.sqrt(Math.max(0.01, limit * limit - horizontal)),
      );
    }
    if (sink > 0) {
      actor.position.y -= Math.min(sink, 0.23);
      actor.updateWorldMatrix(false, false);
      // Only the two leg chains need current matrices for the IK solve.
      for (const { upper, lower, ankle } of legs) {
        upper.updateWorldMatrix(true, false);
        lower.updateWorldMatrix(false, false);
        ankle.updateWorldMatrix(false, false);
      }
    }
    for (const { s, upper, solve, target, lift, toe, sole } of legs) {
      // Outward and forward are independent bend controls. Construct the
      // outward axis perpendicular to the ankle ray. A raised boot can then
      // never push a crouched knee behind the shin as it crosses the hip.
      delta.subVectors(target, read(upper, hip).applyMatrix4(inverse));
      const lateral = s * (0.29 + 0.24 * crouch);
      pole.set(Math.max(0.04, -delta.y), delta.x, 0).setLength(lateral);
      pole.z = 1;
      pole.lerp(hip.set(s * 1.06, -0.38, 0), crawl).applyQuaternion(rootQ);
      target.applyMatrix4(root.matrixWorld);
      angles.set(
        0.925 - (0.185 + 0.27 * sprint) * lift * (1 - crawl) - 0.66 * crawl,
        s * (0.16 + 0.24 * crouch + 0.87 * crawl),
        Math.PI + 0.27 * s * crawl,
      );
      foot.setFromEuler(angles).premultiply(rootQ);
      solve(target, pole, foot);
      // The mocap toe roll is relative to an ankle that we just replaced.
      toe.quaternion.copy(sole);
    }
    return sink > 0;
  };
}

// A glove is defined by two measured axes. This also handles the asymmetric
// thumb attachment and knuckle offsets of the two supplied operator meshes.
export function palmFrame(forward, across) {
  const x = forward.clone().normalize(),
    z = new V().crossVectors(x, across).normalize();
  return new Q().setFromRotationMatrix(
    new T.Matrix4().makeBasis(x, new V().crossVectors(z, x), z),
  );
}
const pumpWrist = new Q().setFromEuler(new T.Euler(0.065, 0.136, 0));
const pumpSupport = new Q().setFromEuler(new T.Euler(0.1, -0.96, 0, "YXZ"));
function arm(
  root,
  grip,
  support,
  pump = false,
  collar = null,
  portraitPole = null,
) {
  const right = !!grip;
  const s = right ? -1 : 1;
  const bone = (part) => lookup(root, right ? "Right" : "Left", part);
  const upper = bone("Arm"),
    lower = bone("ForeArm"),
    hand = bone("Hand");
  const solve = twoLink(upper, lower, hand);
  const rollAxis = hand.position.clone().normalize(),
    rollQ = new Q();
  const bind = palmFrame(
    bone("HandMiddle1").position,
    new V().subVectors(
      bone("HandIndex1").position,
      bone("HandPinky1").position,
    ),
  ).invert();
  const vertical = palmFrame(
    new V(right ? -0.075 : 0.07, right ? -0.1 : -0.065, -1),
    new V(0, 1, -0.12),
  ).multiply(bind);
  if (grip)
    vertical.premultiply(new Q().setFromEuler(new T.Euler(...grip.cant)));
  const cradle = palmFrame(
    new V(0.9, -0.22, -0.44),
    new V(-0.44, 0.04, -0.9),
  ).multiply(bind);
  if (right && pump && portraitPole) vertical.premultiply(pumpWrist);
  const handAxis = bone("HandMiddle1").position.clone().normalize();
  const dialGrip =
    collar &&
    new Q().setFromEuler(new T.Euler(...diopterGrip.cant)).multiply(cradle);
  const carried =
    support &&
    (pump ? vertical : cradle)
      .clone()
      .premultiply(new Q().setFromEuler(new T.Euler(...support.cant)));
  if (carried && pump && portraitPole) carried.premultiply(pumpSupport);
  const palm = palmFrame(new V(0.229, -0.026, 1), new V(-1, 0, 0.24)).multiply(
    bind,
  );
  const orientation = new Q(),
    ground = new Q(),
    pole = new V(),
    plant = new V();
  const joints = [];
  for (const [name, bends] of Object.entries({
    Thumb: [0.7, 0.29, 0.26],
    Index: [0.42, 1.08, 0.72],
    Middle: [0.56, 1.26, 0.7],
    Ring: [0.61, 1.26, 0.75],
    Pinky: [0.71, 1.19, 0.81],
  }))
    bends.forEach((angle, i) => {
      const joint = bone("Hand" + name + (i + 1));
      const q = grip
        ? new Q().setFromEuler(
            new T.Euler(grip[name][i], 0, i ? 0 : grip[name][3]),
          )
        : name === "Thumb"
          ? new Q().setFromEuler(
              new T.Euler(
                [0.98, -0.4, -0.79][i],
                0,
                -s * [0.034, 0.23, 0.22][i],
              ),
            )
          : new Q().setFromEuler(
              new T.Euler(
                angle,
                0,
                (i ? 0 : name === "Pinky" ? -0.045 : 0.016) * -s,
              ),
            );
      const spread =
        name === "Thumb"
          ? [0.52, 0.11, 0.08][i]
          : i
            ? 0
            : { Index: 0.126, Middle: 0.021, Ring: -0.07, Pinky: -0.178 }[name];
      const open = new Q().setFromEuler(
        new T.Euler(name === "Thumb" ? 0.16 : 0.035, 0, spread),
      );
      const rest =
        right && name === "Index"
          ? new Q().setFromEuler(
              new T.Euler(
                grip.rest?.[i] ?? [-0.172, 0.19, 0.13][i],
                0,
                i ? 0 : (grip.rest?.[3] ?? grip.cant[0] - 0.289),
              ),
            )
          : null;
      const squeeze = rest
        ? q
            .clone()
            .multiply(
              new Q().setFromAxisAngle(new V(1, 0, 0), [0.067, 0.09, 0.028][i]),
            )
        : null;
      const fit = (shape) =>
        shape &&
        new Q().setFromEuler(
          name === "Thumb"
            ? new T.Euler(...shape.Thumb[i])
            : new T.Euler(shape[name][i], 0, i ? 0 : shape[name][3]),
        );
      joints.push([
        joint,
        q,
        open,
        rest,
        squeeze,
        fit(support),
        collar && fit(diopterGrip),
      ]);
    });
  return (
    target,
    weaponQ,
    rootQ,
    hold,
    crawl,
    brace = 0,
    safety = 0,
    pressure = 0,
    acrossChest = 0,
    seated = 0,
    dial = 0,
  ) => {
    pole
      .set(
        s * lerp(right ? 0.86 : 0.55, 0.435, crawl),
        lerp(-1, -1.62, crawl),
        lerp(right ? -1.35 : -0.58, -0.12, crawl) + 2.44 * acrossChest,
      )
      .applyQuaternion(rootQ);
    orientation.copy(vertical).slerp(cradle, hold);
    if (carried && seated) orientation.slerp(carried, seated);
    if (dialGrip && dial)
      orientation.slerp(
        ground.copy(collar.quaternion).multiply(dialGrip),
        dial,
      );
    orientation.premultiply(weaponQ);
    // Let the elbow follow the grip. Vertical pump grips need more room
    // behind the palm than a hand cupped under a horizontal fore-end.
    const guide = right
      ? 0.4
      : carried && seated
        ? (pump ? 0.76 : 0.24) * seated
        : 0;
    if (guide)
      pole.lerp(
        plant.copy(handAxis).applyQuaternion(orientation).negate(),
        guide * (1 - crawl),
      );
    if (portraitPole) {
      // The thumbhole stock has to pass inside the trigger elbow. For
      // the pump, bend out from the chest instead of back along the bore.
      pole.copy(portraitPole).applyQuaternion(right ? weaponQ : rootQ);
    }
    if (brace) {
      pole.lerp(plant.set(0.72, 0.51, -1.23).applyQuaternion(rootQ), brace);
      orientation.slerp(ground.copy(rootQ).multiply(palm), brace);
    }
    solve(
      target,
      pole,
      orientation,
      crawl > 0.45 ? root.matrixWorld.elements[13] + 0.065 : undefined,
    );
    // Roll the sleeve around the line from elbow to wrist, counter-rotating
    // the glove so the fitted fingertips stay exactly on their attachments.
    const w = hand.quaternion;
    const twist =
      2 *
      Math.atan2(
        (rollAxis.x * w.x + rollAxis.y * w.y + rollAxis.z * w.z) *
          Math.sign(w.w),
        Math.abs(w.w),
      );
    rollQ.setFromAxisAngle(
      rollAxis,
      0.56 * twist * (1 - ease(Math.abs(twist), 2.3, Math.PI)),
    );
    lower.quaternion.multiply(rollQ);
    hand.quaternion.premultiply(rollQ.invert());
    lower.updateWorldMatrix(false, false);
    hand.updateWorldMatrix(false, false);
    for (const [finger, q, open, rest, squeeze, fitted, ring] of joints) {
      finger.quaternion.copy(q);
      if (fitted && seated) finger.quaternion.slerp(fitted, seated);
      if (ring && dial) finger.quaternion.slerp(ring, dial);
      if (brace) finger.quaternion.slerp(open, brace);
      if (rest && safety) finger.quaternion.slerp(rest, safety);
      if (squeeze && pressure) finger.quaternion.slerp(squeeze, pressure);
    }
  };
}

let buckshot;

// XYZ receiver angles and trigger points measured from the clavicles.
// Each portrait keeps its own rest pose during a change of weight.
const portraitPistol = [0.29, 0.78, -0.07, -0.025, 0.022, 0.415];
const portraitCarry = [
  [0.23, 1.05, -0.08, -0.128, -0.064, 0.268],
  [0.33, 0.94, -0.08, -0.128, -0.064, 0.268],
  [0.448, 0.785, 0.04, -0.117, 0.051, 0.325],
  [0.389, 0.677, 0.114, -0.104, 0.077, 0.336],
];
export function carry(root, body, rig, prop, index, portrait) {
  const art = prop.name.slice(4),
    grip = triggerGrips[art];
  const rest = supportGrips[art],
    shelf = rest && new V(...rest.offset);
  const collar = prop.getObjectByName("FocusCollar");
  const scoutPortrait = portrait && art === "vss";
  const pumpPortrait = portrait && art === "shotgun";
  if (pumpPortrait) shelf.applyQuaternion(pumpSupport);
  const outside = scoutPortrait
    ? new V(1, -1.73, 0.726)
    : pumpPortrait
      ? new V(1, -1.735, 1.326)
      : null;
  const right = arm(root, grip, null, pumpPortrait, null, outside),
    left = arm(
      root,
      null,
      rest,
      art === "shotgun",
      collar,
      scoutPortrait
        ? new V(1.48, -0.92, -0.46)
        : pumpPortrait || (portrait && !rest)
          ? new V(1.34, -1.05, -0.46)
          : null,
    );
  const seatOffset = new V(...grip.offset);
  // The portrait stock sits over the sleeve. Angle the wrist about
  // the pistol grip so the fingers stay with the receiver.
  if (pumpPortrait) seatOffset.applyQuaternion(pumpWrist);
  const chest = lookup(root, "", "Spine2"),
    head = lookup(root, "", "Head"),
    shoulder = lookup(root, "Left", "Arm");
  const elbow = lookup(root, "Left", "ForeArm"),
    wrist = lookup(root, "Left", "Hand");
  const back = rig.getObjectByName("GripR").position.clone();
  const front = rig.getObjectByName("GripL")?.position.clone();
  const pistol = !front,
    scale = worldScale[art];
  if (pistol) back.y = -0.018;
  // The scout uses a short hold just ahead of the magazine well.
  if (art === "vss") front.z += 0.008;
  const pump = prop.getObjectByName("Pump"),
    slide = prop.getObjectByName("ChargingHandle");
  const { out, seat } = timing({ art, scoped: art === "vss", sidearm: pistol });
  const action = pump || slide;
  const parts = smallParts(prop);
  const dialHome = collar && new V(...diopterGrip.offset).divideScalar(scale);
  const check = {};
  const home = action?.position.z;
  const mag = prop.getObjectByName("Magazine"),
    magHome = mag?.position.clone();
  const contact = magHome?.clone() || new V(0, 0.01, 0.256);
  contact.y = pistol ? -0.136 : pump ? 0.004 : art === "vss" ? -0.113 : -0.093;
  const feedState = {},
    weaponInverse = new T.Matrix4(),
    pouch = new V();
  let round;
  if (pump && !portrait) {
    buckshot ??= shell();
    round = buckshot.clone();
    round.visible = false;
    prop.add(round);
  }
  const load = new V(),
    rear = new V(),
    support = new V(),
    tmp = new V(),
    reach = new V();
  const worldQ = new Q(),
    rotation = new Q(),
    inverse = new T.Matrix4();
  const clavicle = shoulder.parent,
    turn = new Q(),
    localUp = new V(),
    base = new Q();
  prop.rotation.set(0, Math.PI, 0);
  prop.scale.setScalar(scale);
  prop.position
    .copy(back)
    .multiplyScalar(-scale)
    .applyQuaternion(prop.quaternion);
  body.rotation.order = "YXZ";
  return (
    phase,
    relaxed,
    fast,
    pitch,
    crawl,
    reloadAt,
    shot,
    adjust,
    motion,
    inspection = 0,
    attention = 0,
    slideOpen = false,
  ) => {
    worldRotation(root, worldQ);
    inverse.copy(root.matrixWorld).invert();
    const cycle = pump ? pumpStroke(shot) : 0;
    const count = motion?.shells ?? 6;
    const t = pump ? shellPoseTime(reloadAt, count) : reloadAt;
    const brace =
      (ease(crawl, 0.19, 0.542) - ease(crawl, 0.783, 0.956)) *
      (1 - ease(t, 0, 0.096) + ease(t, 0.881, 1)) *
      ease(shot, 0.043, 0.19);
    const kick = (pump ? 1.45 : pistol ? 1.32 : 1) * Math.exp(-shot * 15);
    const lower = ease(t, 0, 0.2) - ease(t, 0.78, 1);
    const detach = ease(t, 0.06, 0.24) - ease(t, 0.78, 0.94);
    const pulled = ease(t, out, 0.425) - ease(t, 0.51, seat);
    const chamber =
      (pistol && slideOpen) || (t > 0 && (motion?.chamber ?? true));
    const rack = chamber && slide && !pistol ? chargingReach(art, t) : 0;
    const feed = pump ? shellFeed(feedState, reloadAt, count) : 0;
    parts(shot, cycle, feed);
    const handoff = pump
      ? 1 - (ease(feed, 0.012, 0.39) - ease(feed, 0.762, 0.996))
      : pulled ** 3;
    const pulse = pump ? Math.sin(feed * Math.PI * 2) ** 6 : 0;
    const breath = Math.sin(phase * 1.86 + Math.cos(phase * 0.55) * 0.34);
    const shift = ease(Math.sin(phase * 0.54), 0.67, 0.998);
    const settle = ease(Math.cos(phase * 0.402 + index * 0.47), 0.41, 0.98);
    const progress = Math.abs(inspection);
    if (attention || check.focus)
      inspectionPose(
        check,
        art,
        progress,
        inspection < 0,
        !slideOpen,
        attention,
      );
    const examine = attention ? check.focus : 0;
    if (collar) collar.rotation.z = examine ? focusRotation * check.collar : 0;
    if (portrait) {
      const [dip, yaw, roll, x, y, z] = pistol ? portraitPistol : portraitCarry[index];
      body.rotation.set(
        dip + 0.024 * breath - 0.095 * shift + 0.046 * settle - 0.091 * adjust,
        yaw + 0.048 * Math.sin(phase * 0.64) + 0.097 * shift,
        roll + 0.11 * shift - 0.044 * settle + 0.138 * adjust,
      );
      body.position
        .copy(read(chest, tmp).applyMatrix4(inverse))
        .add(
          rear.set(
            x,
            y +
              0.009 * breath +
              0.018 * shift -
              0.012 * settle +
              0.035 * adjust,
            z + 0.018 * shift + 0.021 * adjust,
          ),
        );
    } else {
      const ready =
        (1 - crawl) *
        Math.max(relaxed * 0.76, fast * 0.69) *
        (1 - lower) *
        ease(shot, 0.176, 0.52);
      body.rotation.set(
        -pitch * (1 - lower) * 0.95 -
          0.083 * kick +
          0.48 * ready -
          (pump ? -0.16 : 0.25) * lower +
          0.008 * breath +
          0.12 * cycle -
          0.02 * pulse +
          0.064 * adjust +
          0.143 * brace,
        0.4 * ready +
          0.35 * lower -
          0.012 * breath -
          0.18 * rack -
          0.191 * brace,
        -0.04 -
          0.16 * ready +
          (pump ? 1.34 : 0.72) * lower +
          0.146 * adjust -
          0.93 * rack +
          0.372 * brace,
      );
      body.position.copy(read(head, tmp).applyMatrix4(inverse));
      const distance =
        (pistol ? 0.407 : pump ? 0.192 : 0.245) -
        0.04 * kick -
        0.056 * lower -
        0.106 * crawl;
      body.position.add(
        rear
          .set(
            pistol ? -0.014 : -0.032,
            -(pistol ? 0.028 : pump ? 0.057 : art === "vss" ? 0.075 : 0.068) -
              0.109 * ready -
              0.07 * lower,
            distance,
          )
          .applyQuaternion(body.quaternion),
      );
      body.position.y = Math.max(
        0.194,
        body.position.y - 0.035 * crawl - 0.019 * adjust,
      );
      if (examine) {
        const short = inspection < 0;
        const roll = ease(progress, 0.18, 0.39) - ease(progress, 0.64, 0.79);
        const port = pump || art === "mp5a5" || art === "onyx";
        const f = examine * (inspection < 0 ? 0.66 : 1);
        body.rotation.set(
          lerp(body.rotation.x, -0.14 + 0.078 * roll, f),
          lerp(
            body.rotation.y,
            short && art === "onyx" ? -0.48 : pistol ? 0.65 : 0.92,
            f,
          ),
          lerp(
            body.rotation.z,
            short ? (port ? -0.65 : 0.65) * roll : -0.42 + 0.79 * roll,
            f,
          ),
        );
        body.position.lerp(
          read(chest, tmp)
            .applyMatrix4(inverse)
            .add(
              rear.set(
                pistol ? -0.026 : -0.107 + 0.043 * check.dial,
                -0.034 + 0.054 * roll,
                pistol ? 0.384 : 0.314 + 0.046 * check.dial,
              ),
            ),
          f,
        );
      }
    }
    const slideTravel = pump
      ? 0.155 * cycle +
        (examine ? 0.015 * check.test + 0.009 * check.windup : 0)
      : pistol
        ? 0.091
        : art === "mp5a5"
          ? 0.137
          : art === "vss"
            ? 0.119
            : 0.142;
    if (action)
      action.position.z =
        home +
        (pump
          ? slideTravel
          : slideTravel * actionStroke(art, shot, t, chamber) +
            (examine ? (pistol ? 0.032 : 0.042) * check.press : 0));
    if (mag) {
      mag.position.copy(magHome);
      mag.rotation.x = 0;
    }
    if (round) round.visible = false;
    // Both targets follow the same rigid receiver, including during recoil.
    body.updateWorldMatrix(false, false);
    prop.updateWorldMatrix(false, false);
    worldRotation(prop, rotation);
    rear
      .copy(back)
      .applyMatrix4(prop.matrixWorld)
      .add(tmp.copy(seatOffset).applyQuaternion(rotation));
    support.copy(front || back);
    if (pump) support.z += slideTravel;
    else if (!pistol) support.z += 0.017 * adjust;
    support.applyMatrix4(prop.matrixWorld);
    if (pistol)
      support.add(tmp.set(-0.053, -0.014, 0.094).applyQuaternion(rotation));
    else support.add(tmp.copy(shelf).applyQuaternion(rotation));
    let handling = 0;
    if (examine && !pump) {
      handling = Math.max(check.dial, check.reach, check.tap);
      if (handling) {
        if (check.dial && collar) {
          load
            .copy(dialHome)
            .applyQuaternion(collar.quaternion)
            .add(collar.position);
          load.z += 0.405;
        } else if (check.reach && pistol)
          load.set(-0.089, 0.135, 0.321 + 0.032 * check.press);
        else if (check.reach && slide)
          load.copy(slide.position).add(tmp.set(-0.09, -0.019, 0.155));
        else
          load
            .copy(contact)
            .add(tmp.set(-0.108, -0.038 - 0.067 * check.windup, 0.175));
        load.x -= 0.16 * Math.sin(handling * Math.PI);
        support.lerp(load.applyMatrix4(prop.matrixWorld), handling);
      }
    }
    if (detach) {
      // Move the magazine to the hand, all the way to the chest pouch.
      // Keep it there during the exchange rather than popping it out of view.
      weaponInverse.copy(prop.matrixWorld).invert();
      pouch
        .copy(read(chest, tmp))
        .add(
          reach
            .set(0.144, -0.205 + 0.14 * crawl, 0.151)
            .applyQuaternion(worldQ),
        )
        .applyMatrix4(weaponInverse);
      pouch.sub(reach.set(-0.05, -0.015, 0.064).divideScalar(scale));
      load.copy(contact);
      load.y -= pump ? 0.058 : pulled * 0.31;
      load.lerp(pouch, handoff);
      if (mag) {
        mag.position.add(tmp.subVectors(load, contact));
        mag.rotation.x =
          (art === "vss" ? 0.29 : 0.12) * Math.sin(Math.PI * pulled);
      }
      if (round) {
        seatShell(round, feed);
        if (round.visible) {
          round.position.add(tmp.subVectors(load, contact));
          round.position.y += 0.058;
        }
        load.z += (-0.019 - feedTravel(feed)) * (1 - handoff);
      }
      load.add(reach).applyMatrix4(prop.matrixWorld);
      support.lerp(load, detach);
      if (rack) {
        load
          .copy(slide.position)
          .add(
            tmp.set(
              art === "vss" ? 0.097 : -0.072,
              art === "vss" ? 0.155 : 0.13,
              art === "vss" ? 0.336 : 0.202,
            ),
          );
        load.y += 0.25 * Math.sin(Math.PI * rack);
        support.lerp(load.applyMatrix4(prop.matrixWorld), rack);
      }
    }
    // Drop the support hand off the weapon and flatten the palm on the
    // ground as the knees take the weight. Run in reverse on recovery.
    if (brace) {
      load.set(0.282, 0.081, 0.365).applyMatrix4(root.matrixWorld);
      support.lerp(load, brace);
      support.add(
        tmp
          .set(0.123, 0.075, 0)
          .multiplyScalar(Math.sin(brace * Math.PI))
          .applyQuaternion(worldQ),
      );
    }
    // A long fore-end draws the support shoulder out of the padded vest.
    // Protract it before reaching the elbow limit instead of straightening
    // the arm and forcing the stock through the operator's cheek.
    const draw = reach.subVectors(support, read(shoulder, tmp)).length();
    if (draw > 0.425) {
      localUp
        .set(0, 1, 0)
        .applyQuaternion(worldQ)
        .applyQuaternion(worldRotation(clavicle.parent, base).invert());
      clavicle.quaternion.premultiply(
        turn.setFromAxisAngle(localUp, -0.471 * ease(draw, 0.425, 0.55)),
      );
      clavicle.updateWorldMatrix(false, false);
      shoulder.updateWorldMatrix(false, false);
      // Recompute the forearm and wrist positions without updating every finger.
      elbow.updateWorldMatrix(false, false);
      wrist.updateWorldMatrix(false, false);
    }
    // Never let the support hand trail behind the pump at full extension.
    const extra =
      reach.subVectors(support, read(shoulder, tmp)).length() - 0.506;
    if (extra > 0) {
      reach.setLength(-extra * (1 - brace));
      support.add(reach);
      rear.add(reach);
      body.position.add(tmp.copy(reach).applyQuaternion(worldQ.invert()));
      worldQ.invert();
    }
    const safe = portrait
      ? 1
      : Math.max(relaxed, lower, fast * 0.65, examine) * ease(shot, 0.22, 0.46);
    right(rear, rotation, worldQ, 0, crawl, 0, safe, triggerPressure(shot));
    left(
      support,
      rotation,
      worldQ,
      pump || pistol ? 0 : 1 - Math.max(detach, handling),
      crawl,
      brace,
      0,
      0,
      examine && !pump && !pistol ? Math.max(check.dial, 0.52 * check.tap) : 0,
      1 - Math.max(detach, handling),
      examine && !pump && !pistol ? check.dial : 0,
    );
  };
}
