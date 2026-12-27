import {
  supportGrips,
  diopterGrip,
  reloadGrips,
  chargingGrips,
} from "../weapons/support-grips.js";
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

// Shoulders, elbows, hips and knees have a helper bone that turns through half
// of the bend. Cloth keeps its volume there instead of pinching between two bones.
export function jointHelpers(actor) {
  let skeleton;
  actor.traverse(
    (o) => (skeleton ??= o.isSkinnedMesh ? o.skeleton : undefined),
  );
  const find = (name) =>
    skeleton.bones.findIndex((b) => b.name.replace(/_0[0-9]+$/, "") === name);
  const relative = (parent, child) =>
    new T.Matrix4().multiplyMatrices(
      skeleton.boneInverses[parent],
      new T.Matrix4().copy(skeleton.boneInverses[child]).invert(),
    );
  const joints = [];
  for (const side of ["Left", "Right"])
    for (const [upper, lower, helper] of [
      [side + "Arm", side + "ForeArm", "_Elbow_Pads"],
      [side + "UpLeg", side + "Leg", "_Knee_Pads"],
      [side + "Shoulder", side + "Arm", "_Shoulder_Half"],
      ["Hips", side + "UpLeg", "_Hip_Half"],
    ]) {
      const a = find("mixamorig" + upper),
        b = find("mixamorig" + lower),
        c = find(side + helper);
      if (c < 0) continue;
      const rest = new Q(),
        spin = new Q(),
        at = new V(),
        scale = new V();
      relative(a, b).decompose(at, rest, scale);
      relative(b, c).decompose(at, spin, scale);
      joints.push({
        lower: skeleton.bones[b],
        helper: skeleton.bones[c],
        rest: rest.invert(),
        spin,
        // Bone translations are stored in the lower bone's own units.
        at: skeleton.bones[c].position.clone(),
      });
    }
  const half = new Q(),
    none = new Q();
  // Only the two hip-mounted rigs have a swivel. A leg-mounted shell
  // already rides on the femur and its drop strap flexes independently.
  const swivel = skeleton.bones[find("Right_Holster")];
  const thigh = find("mixamorigRightUpLeg");
  const home =
    swivel &&
    new Q()
      .setFromRotationMatrix(
        matrix.extractRotation(relative(find("mixamorigHips"), thigh)),
      )
      .invert();
  return () => {
    if (swivel) {
      swivel.quaternion
        .copy(skeleton.bones[thigh].quaternion)
        .multiply(home)
        .slerp(none, 0.06);
      swivel.updateWorldMatrix(false, false);
    }
    for (const { lower, helper, rest, spin, at } of joints) {
      half.copy(rest).multiply(lower.quaternion).invert();
      half.slerp(none, 0.5);
      helper.quaternion.copy(half).multiply(spin);
      helper.position.copy(at).applyQuaternion(half);
      helper.updateWorldMatrix(false, false);
    }
  };
}

// The captured idles and walks slouch from the pelvis. Straighten the spine
// towards the upright bind pose and keep the shoulders open.
export function bearing(actor) {
  let skeleton;
  actor.traverse(
    (o) => (skeleton ??= o.isSkinnedMesh ? o.skeleton : undefined),
  );
  const bones = [
    ["Hips", 1],
    ["Spine", 1],
    ["Spine1", 1],
    ["Spine2", 1],
    ["Neck", 0.9],
    ["Head", 0.8],
    ["LeftShoulder", 0.75],
    ["RightShoulder", 0.75],
  ].map(([name, share]) => {
    const i = skeleton.bones.findIndex(
      (b) => b.name.replace(/_0[0-9]+$/, "") === "mixamorig" + name,
    );
    const { parent } = skeleton.bones[i];
    const local = new T.Matrix4().copy(skeleton.boneInverses[i]).invert();
    const rest = new Q();
    if (name === "Hips") {
      // The mesh binds upright. The armature above the pelvis does not.
      actor.updateWorldMatrix(true, true);
      local.decompose(new V(), rest, new V());
      const frame = worldRotation(actor, new Q())
        .invert()
        .multiply(worldRotation(parent, new Q()));
      rest.premultiply(frame.invert());
    } else {
      local.premultiply(skeleton.boneInverses[skeleton.bones.indexOf(parent)]);
      local.decompose(new V(), rest, new V());
    }
    return [skeleton.bones[i], rest, share];
  });
  return (amount, chest = amount) => {
    if (amount <= 0) return;
    for (const [bone, rest, share] of bones)
      bone.quaternion.slerp(
        rest,
        share * (share === 1 || share > 0.8 ? amount : chest),
      );
  };
}

// Foot placement for every stance. `advance` moves the step cycle first, so
// the pelvis, spine and weapon can follow the feet that are about to be drawn.
// `solve` then places both boots and bends the knees.
export function legsFor(root, actor) {
  const pole = new V(),
    foot = new Q(),
    rootQ = new Q(),
    roll = new Q(),
    angles = new T.Euler(0, 0, 0, "YZX");
  const inverse = new T.Matrix4(),
    hip = new V(),
    delta = new V(),
    across = new V(1, 0, 0),
    up = new V(0, 1, 0),
    heading = new V();
  let uniform;
  actor.traverse((o) => {
    if (o.isSkinnedMesh && o.material.name === "operator") uniform = o;
  });
  const { skeleton, geometry } = uniform;
  const profiles = geometry.userData.contacts;
  // Profiles are in the same metres as the authored garment, before
  // createActor scales the imported character for the game.
  function support(points, pitch, bank, flex) {
    const x = Math.sin(bank),
      k = Math.cos(bank),
      y = k * Math.cos(pitch),
      z = -k * Math.sin(pitch),
      toeY = k * Math.cos(pitch - flex),
      toeZ = -k * Math.sin(pitch - flex);
    let low = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      low = Math.min(
        low,
        x * p[0] + y * p[1] + z * p[2] + toeY * p[3] + toeZ * p[4],
      );
    }
    return -low * actor.scale.y;
  }
  const bind = (joint) => {
    const j = skeleton.bones.indexOf(joint);
    const rest = skeleton.boneInverses[j].clone().invert();
    return new Q().setFromRotationMatrix(rest.extractRotation(rest));
  };
  // The crouch clip starts with the left foot leading. When stepping
  // through onto the other knee, align the kneepad with the plane of
  // the bend. Counter-rotate the child to keep both IK endpoints fixed.
  function kneePlane(joint, child) {
    const axis = child.position.clone().normalize();
    const front = new V(0, 0, 1).applyQuaternion(bind(joint).invert());
    front.addScaledVector(axis, -front.dot(axis)).normalize();
    const local = new V(),
      cross = new V(),
      spin = new Q();
    return (chord, sign) => {
      local
        .copy(chord)
        .multiplyScalar(sign)
        .applyQuaternion(worldRotation(joint, spin).invert());
      local.addScaledVector(axis, -local.dot(axis));
      const angle = Math.atan2(
        cross.crossVectors(front, local).dot(axis),
        front.dot(local),
      );
      joint.quaternion.multiply(spin.setFromAxisAngle(axis, angle));
      child.quaternion.premultiply(spin.invert());
      joint.updateWorldMatrix(false, false);
      child.updateWorldMatrix(false, false);
    };
  }
  const legs = [1, -1].map((s) => {
    const bone = (part) => lookup(root, s > 0 ? "Left" : "Right", part);
    const upper = bone("UpLeg"),
      lower = bone("Leg"),
      ankle = bone("Foot"),
      toe = bone("ToeBase"),
      ankleBind = bind(ankle),
      inverseBind = ankleBind.clone().invert();
    return {
      s,
      upper,
      lower,
      ankle,
      toe,
      contacts: profiles?.[s > 0 ? "Left" : "Right"],
      ankleBind,
      inverseBind,
      toeBind: bind(toe),
      target: new V(),
      kneelingPole: new V(),
      thighPlane: kneePlane(upper, lower),
      shinPlane: kneePlane(lower, ankle),
      home: new V(),
      // Where a resting boot stands in the world, and the step that moves it.
      plant: new V(),
      from: new V(),
      yaw: 0,
      fromYaw: 0,
      step: 1,
      lift: 0,
      pitch: 0,
      turn: 0,
      solve: twoLink(upper, lower, ankle),
    };
  });
  // Ankle height, and its offset from the ball of the foot.
  const baseHeight = 0.117,
    ballBack = 0.109,
    ballUp = 0.091,
    heelAhead = 0.065;
  let phase = 0,
    planted = false,
    lastY = 0,
    fallSpeed = 0;
  const gait = {
    phase: 0,
    run: 0,
    bob: 0,
    sway: 0,
    twist: 0,
    air: 0,
    land: 0,
    duration: 0.52,
    speed: 0,
  };
  const wrap = (x) => x - Math.PI * 2 * Math.round(x / (Math.PI * 2));

  function advance(dt, stride, crouch, crawl, lateral, forward) {
    root.updateWorldMatrix(true, false);
    const y = root.matrixWorld.elements[13];
    if (!dt) {
      phase = gait.air = gait.land = fallSpeed = 0;
      planted = false;
      lastY = y;
    }
    const speed = Math.hypot(lateral, forward);
    const run = ease(speed, 2.7, 6.2) * (1 - crouch) * (1 - crawl);
    const duration = 0.6 - 0.26 * run;
    const reach = lerp(0.66 - 0.23 * crouch + 0.13 * run, 0.207, crawl);
    const side = lateral / Math.max(speed, 0.05);
    const span = reach * (1 - 0.47 * Math.abs(side) * (1 - crawl));
    // The support boot moves backwards at ground speed while the other
    // recovers. Quicker runs include a short flight phase between steps.
    phase = (phase + Math.min(3.4, (speed * duration) / span) * dt) % 1;
    if (dt > 0) {
      // Vertical speed separates jumps, vaults and drops from level ground.
      const vy = clamp((y - lastY) / dt, -9, 9);
      if (fallSpeed < -2 && vy > -0.6)
        gait.land = Math.max(gait.land, Math.min(1, -fallSpeed / 6));
      fallSpeed = vy;
      gait.air = T.MathUtils.damp(
        gait.air,
        ease(Math.abs(vy), 0.9, 2.3) * (1 - crawl),
        Math.abs(vy) > 0.9 ? 18 : 12,
        dt,
      );
      gait.land *= Math.exp(-6.5 * dt);
      lastY = y;
    }
    // Two weight transfers per cycle. A walk vaults over a straight leg and
    // sinks between steps. A run compresses on contact and floats after it.
    const beat = Math.PI * 2 * phase,
      middle = Math.PI * duration;
    const vault = Math.cos(2 * (beat - middle));
    gait.phase = phase;
    gait.run = run;
    gait.duration = duration;
    gait.speed = speed;
    gait.bob = stride * vault * lerp(0.017, -0.032, run) * (1 - 0.6 * crouch);
    // Positive when the left boot carries the weight.
    gait.sway = stride * Math.cos(beat - middle);
    gait.twist = stride * Math.cos(beat) * (forward / Math.max(speed, 0.05));
    return gait;
  }

  function place(
    crouch,
    crawl,
    stride,
    dt,
    lateral,
    forward,
    stanceName,
    footing,
  ) {
    const lead =
      stanceName === "kneel" ? 1 : stanceName === "kneelLeft" ? -1 : 0;
    worldRotation(root, rootQ);
    inverse.copy(root.matrixWorld).invert();
    heading.set(0, 0, 1).applyQuaternion(rootQ);
    const facing = Math.atan2(heading.x, heading.z);
    const { run, duration, air, speed } = gait;
    const travel = Math.max(speed, 0.05);
    const side = lateral / travel,
      along = forward / travel;
    const span =
      lerp(0.66 - 0.23 * crouch + 0.13 * run, 0.207, crawl) *
      (1 - 0.47 * Math.abs(side) * (1 - crawl));
    const upright = (1 - crawl) * (1 - air);
    const rest = 1 - ease(stride, 0.04, 0.3);
    let sink = 0;
    for (const leg of legs) {
      const { s, target, upper, lower, ankle } = leg;
      const t = (phase + (s > 0 ? 0 : 0.5)) % 1;
      const stance = Math.min(1, t / duration);
      const swing = Math.max(0, (t - duration) / (1 - duration));
      const ahead = Math.max(0, along),
        behind = Math.max(0, -along);
      // Leave and meet the ground at ground speed. The curve overshoots a
      // little at both ends, like a boot that trails off and then claws back.
      const drag = -(1 - duration) / duration;
      const step =
        t < duration
          ? 0.5 - stance
          : swing * swing * (3 - 2 * swing) -
            0.5 +
            drag * swing * (1 - swing) * (1 - 2 * swing);
      const lift = (leg.lift = Math.sin(Math.PI * swing) ** 1.3 * stride);
      // Heel strike, a flat sole, then a roll over the ball of the foot. The
      // knee folds the boot up behind a runner before it reaches forward.
      const push = ahead * lerp(0.62, 0.95, run) + 0.07 * Math.abs(side);
      const strike = ahead * lerp(0.36, 0.1, run) - behind * 0.42;
      let pitch =
        t < duration
          ? push * ease(stance, 0.52, 1) ** 1.35 -
            strike * (1 - ease(stance, 0, 0.2))
          : push * (1 - ease(swing, 0.06, 0.62)) -
            strike * ease(swing, 0.55, 1) +
            0.75 *
              run *
              ahead *
              Math.sin(Math.PI * Math.min(1, swing * 1.35)) ** 2;
      pitch *= stride * upright * (1 - 0.45 * crouch);
      // In a deep crouch keep the trailing heel under the hip. A flat
      // rear foot far behind the pelvis folds the shin into the boot.
      const squat = crouch * upright;
      if (s < 0 && !lead) pitch += 0.41 * squat * (1 - 0.56 * stride);
      const heelUp = Math.max(0, pitch);
      const contact = t < duration ? 1 : 0;
      const spread =
        0.163 +
        0.068 * crouch +
        0.045 * squat +
        0.12 * crawl +
        0.045 * Math.abs(side) * stride -
        0.052 * run * ahead * stride;
      const x = s * spread + step * span * stride * side;
      const trail = crawl * (1 - crawl);
      let z =
        lerp(
          s * (0.179 + 0.037 * crouch) * (1 - stride * 0.94) -
            0.045 -
            0.05 * crouch,
          -1.08 + 0.042 * s,
          crawl - 0.219 * s * trail,
        ) +
        step * span * stride * along;
      if (s < 0) z += 0.121 * squat * (1 - stride);
      // The soles roll onto their toes when the player drops to the floor.
      let y =
        lerp(baseHeight, 0.188, crawl) -
        0.021 * trail * (1.38 - crawl) +
        (0.052 + 0.2 * run * ahead + 0.03 * run - 0.02 * crouch) *
          lift *
          (1 - 0.4 * crawl);
      // Raising the heel pivots the ankle about the planted ball.
      const c = Math.cos(heelUp),
        n = Math.sin(heelUp);
      y += (ballUp * (c - 1) + ballBack * n) * (contact ? 1 : 0.55);
      z += (ballBack * (1 - c) + ballUp * n) * (contact ? 1 : 0.5);
      // Raised toes pivot the boot about the back of the heel instead.
      const toeUp = Math.max(0, -pitch),
        d = Math.cos(toeUp),
        e = Math.sin(toeUp);
      y += baseHeight * (d - 1) + heelAhead * e;
      z += heelAhead * (d - 1) - baseHeight * e;
      leg.pitch = pitch;
      if (air) {
        // Draw the knees up off the ground. The leading boot reaches down.
        y += air * (s > 0 ? 0.2 : 0.11);
        z += air * (s > 0 ? 0.1 : -0.17);
        leg.pitch += air * (s > 0 ? 0.28 : 0.6);
      }
      target.set(x, y, z);
      const neutral = stanceName === "neutral";
      if (neutral) target.set(s * 0.175, y, -0.07);
      if (footing) target.set(s * footing.width, y, s * footing.step - 0.05);
      leg.turn = 0;

      // A resting boot keeps its place in the world while the hips turn over
      // it. One boot at a time steps back under the body when it gets left
      // behind, which also brings the feet together after a stop.
      const home = leg.home.copy(target).applyMatrix4(root.matrixWorld);
      if (dt === 0 || !planted || rest === 0 || crawl > 0.05 || air > 0.1) {
        leg.plant.copy(home);
        leg.yaw = facing;
        leg.step = 1;
      } else {
        const other = legs[s > 0 ? 1 : 0];
        const gap = Math.hypot(home.x - leg.plant.x, home.z - leg.plant.z);
        if (gap > 0.9) {
          leg.plant.copy(home);
          leg.yaw = facing;
          leg.step = 1;
        } else if (
          leg.step >= 1 &&
          other.step >= 1 &&
          (gap > 0.13 || Math.abs(wrap(facing - leg.yaw)) > 0.46)
        ) {
          leg.step = 0;
          leg.from.copy(leg.plant);
          leg.fromYaw = leg.yaw;
        }
        let hop = 0;
        if (leg.step < 1) {
          leg.step = Math.min(1, leg.step + dt / 0.27);
          const k = ease(leg.step, 0, 1);
          leg.plant.lerpVectors(leg.from, home, k);
          leg.yaw = leg.fromYaw + wrap(facing - leg.fromYaw) * k;
          hop = Math.sin(Math.PI * leg.step) ** 2;
        }
        delta.copy(leg.plant).applyMatrix4(inverse);
        target.x = lerp(target.x, delta.x, rest);
        target.z = lerp(target.z, delta.z, rest);
        target.y += 0.058 * hop * rest;
        leg.pitch += 0.3 * hop * rest * (1 - leg.step);
        leg.turn = wrap(leg.yaw - facing) * rest;
      }
      if (neutral) leg.turn += s * 0.073;

      // Bank in prone, flex at the ball on push-off. Measure the lowest
      // tread after both turns, before testing the reach of either leg.
      leg.pitch += 0.66 * crawl;
      leg.bank = 0.27 * s * crawl;
      // Let the toe box straighten as the weighted foot leaves the
      // floor. Holding it at maximum flex through swing made a right
      // angle in the middle of the trailing boot on every running step.
      leg.flex =
        clamp(leg.pitch - 0.66 * crawl, 0, 0.68) *
        (1 - ease(swing, 0.015, 0.225)) *
        (1 - air);
      if (leg.contacts) {
        const floor = support(leg.contacts, leg.pitch, leg.bank, leg.flex);
        const swingLift = target.y - y + lift * (0.05 + 0.15 * run);
        target.y = lerp(floor + swingLift, Math.max(floor, target.y), air);
      }
      if (lead) {
        // Front sole flat, back knee down and toe tucked. Respect the
        // actual thigh/shin lengths so that the rear knee carries weight.
        read(upper, hip).applyMatrix4(inverse);
        read(lower, pole);
        const thigh = pole.distanceTo(read(upper, delta));
        const shin = pole.distanceTo(read(ankle, delta));
        leg.turn = s * 0.06;
        if (s === lead) {
          target.x = lead * 0.27;
          target.z = 0.307;
          leg.kneelingPole.set(lead * 0.28, 0.24, 1);
        } else {
          leg.pitch = 1.49;
          leg.flex = 0.24;
          leg.turn = lead * 0.18;
          const height = leg.contacts
            ? support(leg.contacts, leg.pitch, 0, leg.flex)
            : 0.22;
          const kit = uniform.geometry.userData;
          const contactHeight = lead < 0 ? kit.leftKneeHeight : kit.kneeHeight;
          const dy = (contactHeight ?? 0.107) - hip.y;
          const reach = Math.sqrt(Math.max(0.001, thigh * thigh - dy * dy));
          const bend = leg.kneelingPole.set(
            -lead * 0.56 * reach,
            dy,
            0.82849 * reach,
          );
          const rise = height - hip.y - dy;
          const span = Math.sqrt(Math.max(0.001, shin * shin - rise * rise));
          const toeIn = lead > 0 ? 0.426 : 0.21;
          target.set(
            hip.x + bend.x + lead * toeIn * span,
            height,
            hip.z + bend.z - Math.sqrt(1 - toeIn * toeIn) * span,
          );
        }
        // The pole and foot target above are in the plane of the hips.
        if (actor.rotation.y) {
          leg.turn += actor.rotation.y;
          leg.kneelingPole.applyAxisAngle(up, actor.rotation.y);
          target.sub(hip).applyAxisAngle(up, actor.rotation.y).add(hip);
        }
      }
      // A straight supporting knee is a hard limit on pelvis height. Compute
      // both limits before solving either leg.
      read(upper, hip).applyMatrix4(inverse);
      const horizontal = (target.x - hip.x) ** 2 + (target.z - hip.z) ** 2;
      read(lower, pole);
      const limit =
        read(upper, delta).distanceTo(pole) +
        pole.distanceTo(read(ankle, delta)) -
        0.004;
      sink = Math.max(
        sink,
        hip.y -
          target.y -
          Math.sqrt(Math.max(0.01, limit * limit - horizontal)),
      );
    }
    planted = true;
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
    for (const {
      s,
      upper,
      solve,
      target,
      pitch,
      bank,
      flex,
      turn,
      toe,
      ankleBind,
      inverseBind,
      toeBind,
      kneelingPole,
      thighPlane,
      shinPlane,
    } of legs) {
      // Outward and forward are independent bend controls. Construct the
      // outward axis perpendicular to the ankle ray. A raised boot can then
      // never push a crouched knee behind the shin as it crosses the hip.
      delta.subVectors(target, read(upper, hip).applyMatrix4(inverse));
      const outward = s * (0.25 + 0.28 * crouch - 0.1 * run) + turn * 0.6;
      pole
        .set(Math.max(0.04, -delta.y), delta.x, 0)
        .setLength(Math.max(0.001, Math.abs(outward)));
      if (outward < 0) pole.negate();
      pole.z = 1;
      if (lead) pole.copy(kneelingPole);
      pole.lerp(hip.set(s * 1.06, -0.38, 0), crawl).applyQuaternion(rootQ);
      target.applyMatrix4(root.matrixWorld);
      // Orient a level boot in actor space, then put the FBX joint axes
      // back. A fixed Euler correction rocks the forefoot up in every pose.
      angles.set(
        pitch,
        s * (0.16 + 0.24 * crouch + 0.87 * crawl - 0.08 * run) + turn,
        bank,
      );
      foot.setFromEuler(angles).multiply(ankleBind).premultiply(rootQ);
      solve(target, pole, foot);
      if (lead < 0) {
        delta.subVectors(target, read(upper, hip));
        thighPlane(delta, -1);
        shinPlane(delta, 1);
      }
      toe.quaternion
        .copy(inverseBind)
        .multiply(roll.setFromAxisAngle(across, -flex))
        .multiply(toeBind);
    }
    return sink > 0;
  }
  return { advance, place, gait };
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
// Rotate about the grip contact, carrying the wrist offset and palm together.
const portraitWrist = {
  scarl: new Q().setFromEuler(new T.Euler(0.12, -0.052, 0)),
  mp5a5: new Q().setFromEuler(new T.Euler(0.11, -0.05, 0)),
  vss: new Q().setFromEuler(new T.Euler(0.1, 0.01, 0)),
  shotgun: new Q().setFromEuler(new T.Euler(0.16, -0.065, 0)),
};
// Straight index alongside the receiver. These keys follow the portrait
// wrist rotations and leave the in-match trigger animation untouched.
const portraitIndex = {
  scarl: [-0.22, 0.14, 0.185, 0.051],
  mp5a5: [-0.207, 0.16, 0.11, 0.064],
  shotgun: [-0.292, 0.16, 0.15, 0.115],
  vss: [-0.35, 0.087, 0.068, 0.057],
  onyx: [-0.245, 0.19, 0.13, 0.094],
  kestrel: [-0.25, 0.19, 0.13, 0.092],
};
const scoutSupport = new Q().setFromEuler(new T.Euler(0, -0.18, 0.395));
const wrap = new Q().setFromEuler(new T.Euler(-0.155, -0.78, 0.84));
const braceOffset = new V(-0.077, -0.028, 0.032)
  .applyQuaternion(wrap)
  .add(new V(0, -0.045, -0.019));
const pistolBrace = new Q()
  .setFromEuler(new T.Euler(0.44, -0.52, -0.15))
  .premultiply(wrap);
const pumpSupport = new Q().setFromEuler(new T.Euler(0.1, -0.96, 0, "YXZ"));
// The elbow pole fixes the bend plane but leaves humeral twist free.
// Carry the outside seam around the upper arm in the actor's frame. If
// we keep the source clip's roll after reaching for a different weapon,
// the sleeve flips from the shoulder blade to the top of the deltoid.
function sleeveRoll(root, upper, lower, side) {
  let bind;
  root.traverse((mesh) => {
    if (bind || !mesh.isSkinnedMesh) return;
    const i = mesh.skeleton.bones.indexOf(upper);
    if (i >= 0) bind = mesh.skeleton.boneInverses[i];
  });
  if (!bind) return () => {};
  const axis = lower.position.clone().normalize();
  const outside = new V(side, 0.35, 0.16).transformDirection(bind);
  outside.addScaledVector(axis, -outside.dot(axis)).normalize();
  const target = new V(),
    cross = new V(),
    twist = new Q();
  return (frame, amount) => {
    target
      .set(side, 0.16, 0.025)
      .applyQuaternion(frame)
      .applyQuaternion(worldRotation(upper, twist).invert());
    target.addScaledVector(axis, -target.dot(axis));
    const angle = Math.atan2(
      cross.crossVectors(outside, target).dot(axis),
      outside.dot(target),
    );
    const roll =
      clamp(angle, -0.94, 0.94) * amount * ease(target.lengthSq(), 0.08, 0.51);
    // Counterturn at the elbow keeps both wrist constraints and the
    // calibrated contact points of the fingers exactly where IK put them.
    upper.quaternion.multiply(twist.setFromAxisAngle(axis, roll));
    lower.quaternion.premultiply(twist.invert());
    upper.updateWorldMatrix(false, false);
  };
}
function arm(
  root,
  grip,
  support,
  pump = false,
  collar = null,
  portraitPole = null,
  reloadGrip = null,
  chargingGrip = null,
  wristTurn = null,
) {
  const right = !!grip;
  const s = right ? -1 : 1;
  const bone = (part) => lookup(root, right ? "Right" : "Left", part);
  const upper = bone("Arm"),
    lower = bone("ForeArm"),
    hand = bone("Hand");
  const solve = twoLink(upper, lower, hand);
  const sleeve = sleeveRoll(root, upper, lower, s);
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
  if (wristTurn && !support) vertical.premultiply(wristTurn);
  const handAxis = bone("HandMiddle1").position.clone().normalize();
  const dialGrip =
    collar &&
    new Q().setFromEuler(new T.Euler(...diopterGrip.cant)).multiply(cradle);
  const loading =
    reloadGrip &&
    new Q().setFromEuler(new T.Euler(...reloadGrip.cant)).multiply(vertical);
  const charging =
    chargingGrip &&
    new Q().setFromEuler(new T.Euler(...chargingGrip.cant)).multiply(vertical);
  const transfer =
    chargingGrip?.transfer &&
    new Q()
      .setFromEuler(new T.Euler(...chargingGrip.transfer))
      .multiply(vertical);
  const carried =
    support &&
    (pump ? vertical : cradle)
      .clone()
      .premultiply(new Q().setFromEuler(new T.Euler(...support.cant)));
  if (carried && wristTurn) carried.premultiply(wristTurn);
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
                wristTurn === pistolBrace
                  ? [1.32, 0.63, 0.85][i] * angle
                  : angle,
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
        fit(reloadGrip),
        fit(chargingGrip),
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
    payload = null,
    exchange = 0,
    charge = 0,
  ) => {
    // Open the trigger elbow as the shotgun stock goes under the arm.
    // The support elbow instead follows the hand across the receiver.
    const width = right ? 1.04 + acrossChest : 0.52;
    pole
      .set(
        s * lerp(width, 0.435, crawl),
        lerp(-1.28, -1.62, crawl),
        lerp(right ? -0.73 : -0.53, -0.12, crawl) +
          (right ? 0 : 2.44 * acrossChest),
      )
      .applyQuaternion(rootQ);
    orientation.copy(vertical).slerp(cradle, hold);
    if (carried && seated) orientation.slerp(carried, seated);
    if (dialGrip && dial)
      orientation.slerp(
        ground.copy(collar.quaternion).multiply(dialGrip),
        dial,
      );
    if (loading && exchange)
      orientation.slerp(
        ground.copy(payload.quaternion).multiply(loading),
        exchange,
      );
    if (charging && charge) {
      // The scout brings his hand over the optic. Follow the back of the
      // glove through the turn to avoid flipping the sleeve at half travel.
      if (transfer) {
        orientation.slerp(transfer, charge);
        orientation.slerp(
          ground.copy(transfer).slerp(charging, charge),
          charge,
        );
      } else orientation.slerp(charging, charge);
    }
    orientation.premultiply(weaponQ);
    // Let the elbow follow the grip. Vertical pump grips need more room
    // behind the palm than a hand cupped under a horizontal fore-end.
    const guide = right
      ? 0.24
      : carried && seated
        ? (pump ? 0.76 : 0.24) * seated
        : 0;
    if (guide)
      pole.lerp(
        plant.copy(handAxis).applyQuaternion(orientation).negate(),
        guide * (1 - crawl),
      );
    if (portraitPole) {
      // Anchor elbows to the torso so rotating the stock does not
      // lever a wrist away from its natural forearm direction.
      pole.copy(portraitPole).applyQuaternion(rootQ);
      if (wristTurn) {
        const back = plant.copy(handAxis).applyQuaternion(orientation).negate();
        pole.normalize().lerp(back, right ? 0.56 : carried ? 0.62 : 0.32);
      }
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
    sleeve(rootQ, 0.78 - 0.28 * crawl);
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
    const release = charging
      ? 0.68 *
        Math.max(
          (ease(exchange, 0, 0.115) - ease(exchange, 0.76, 1)) * (1 - charge),
          ease(charge, 0, 0.18) - ease(charge, 0.72, 1),
        )
      : 0;
    for (const [
      finger,
      q,
      open,
      rest,
      squeeze,
      fitted,
      ring,
      mag,
      handle,
    ] of joints) {
      finger.quaternion.copy(q);
      if (fitted && seated) finger.quaternion.slerp(fitted, seated);
      if (ring && dial) finger.quaternion.slerp(ring, dial);
      if (mag && exchange) finger.quaternion.slerp(mag, exchange);
      if (brace) finger.quaternion.slerp(open, brace);
      if (handle && charge) finger.quaternion.slerp(handle, charge);
      if (release) finger.quaternion.slerp(open, release);
      if (rest && safety) finger.quaternion.slerp(rest, safety);
      if (squeeze && pressure) finger.quaternion.slerp(squeeze, pressure);
    }
  };
}

let buckshot;

// YXZ long gun receiver angles and trigger points measured from the clavicles.
// Each portrait keeps its own rest pose during a change of weight.
const portraitPistol = [0.035, 0.64, -0.015, 0.024, 0.087, 0.441];
const portraitCarry = [
  [0.46, 0.913, -0.035, -0.126, -0.13, 0.286],
  [0.505, 0.982, -0.055, -0.083, -0.132, 0.304],
  [0.611, 0.995, 0.678, -0.126, -0.062, 0.283],
  [0.621, 1.04, -0.052, -0.096, -0.091, 0.326],
];
// Trigger points in metres from the base of the head, and head angles
// at the shoulder. The scope, cheek pad and headset need different room
// on each stock. The upright and prone poses share the same arm solver.
function shoulderSeat(across, drop, depth, yaw, roll, pitch, options) {
  const cheek = new Q().setFromEuler(new T.Euler(pitch, yaw, roll, "YZX"));
  // The head tips down and to one side to clear the comb. Keep the
  // pupils looking ahead under the lids. A full shape key moves the
  // visible cornea about 2 mm. Limit travel within the lash line.
  const forward = new V(0, 0, 1).applyQuaternion(cheek.clone().invert());
  return {
    across,
    drop,
    depth,
    cheek,
    ...options,
    gazeX: clamp(forward.x * 3.8, -1.32, 1.32),
    gazeY: clamp(0.45 + forward.y * 3.6, 0, 1.55),
  };
}
const shoulderFit = {
  scarl: shoulderSeat(0.102, 0.124, 0.375, -0.33, 0.353, 0.474),
  mp5a5: shoulderSeat(0.131, 0.096, 0.339, -0.535, 0.477, 0.545, {
    cant: 0.145,
    pronePull: 0.052,
  }),
  vss: shoulderSeat(0.089, 0.053, 0.34, -0.166, 0.342, 0.316, {
    proneTurn: 0.169,
    pronePull: 0.049,
  }),
  shotgun: shoulderSeat(0.099, 0.074, 0.358, -0.313, 0.314, 0.478, {
    reach: 0.542,
  }),
};
// Use the installed height, including the factory irons on field guns.
// The low micro sight on the AR sits close to the receiver's iron sights.
const raisedGlass = {
  scarl: shoulderSeat(0.102, 0.13, 0.375, -0.289, 0.378, 0.363, {
    height: 0.166,
  }),
  mp5a5: shoulderSeat(0.109, 0.101, 0.347, -0.4, 0.316, 0.46, {
    height: 0.16,
  }),
  shotgun: shoulderSeat(0.099, 0.074, 0.358, -0.302, 0.323, 0.433, {
    height: 0.107,
    reach: 0.542,
  }),
};

// Lower limit for the head-to-trigger drop as the stock slides back.
// Measured along each stock's comb against the earpiece and chin strap.
function combClearance(art, depth) {
  if (art === "mp5a5") return 0.097 + 0.007 * (1 - ease(depth, 0.242, 0.306));
  if (art === "scarl") return 0.146 - 0.022 * ease(depth, 0.188, 0.255);
  if (art === "shotgun") return 0.082 - 0.008 * ease(depth, 0.15, 0.235);
  return 0.053;
}
export function carry(root, body, rig, prop, index, portrait, gait) {
  const art = prop.name.slice(4),
    grip = triggerGrips[art];
  // A plain pump is held under the tube, like the short scout fore-end.
  // The field shotgun has its own vertical grip and wrist orientation.
  const cradle = prop.userData.cradle;
  const reloadGrip = reloadGrips[art];
  const chargingGrip = chargingGrips[art];
  const rest = cradle ?? supportGrips[art],
    shelf = rest && new V(...rest.offset);
  const collar = prop.getObjectByName("FocusCollar");
  const scoutPortrait = portrait && art === "vss";
  const pumpPortrait = portrait && art === "shotgun";
  if (pumpPortrait && !cradle) shelf.applyQuaternion(pumpSupport);
  // Roll the thumbhole stock clear of the scout's cuff in low ready.
  const outside = scoutPortrait
    ? new V(-1.052, -0.933, -0.286)
    : portrait && rest
      ? new V(-0.835, -1.18, -0.286)
      : null;
  const wristTurn = portrait && portraitWrist[art];
  const braceTurn = portrait && !rest ? pistolBrace : null;
  const right = arm(
      root,
      portrait ? { ...grip, rest: portraitIndex[art] } : grip,
      null,
      pumpPortrait,
      null,
      outside,
      null,
      null,
      wristTurn,
    ),
    left = arm(
      root,
      null,
      rest,
      art === "shotgun" && !cradle,
      collar,
      scoutPortrait
        ? new V(0.82, -1.4, -0.52)
        : portrait
          ? new V(0.85, -1.12, -0.52)
          : null,
      reloadGrip,
      chargingGrip,
      scoutPortrait ? scoutSupport : braceTurn,
    );
  const seatOffset = new V(...grip.offset);
  const gaze = { x: 0, y: 0, weight: 0 };
  // The portrait stock sits over the sleeve. Angle the wrist about
  // the pistol grip so the fingers stay with the receiver.
  if (wristTurn) seatOffset.applyQuaternion(wristTurn);
  const chest = lookup(root, "", "Spine2"),
    head = lookup(root, "", "Head"),
    shoulder = lookup(root, "Left", "Arm");
  const elbow = lookup(root, "Left", "ForeArm"),
    wrist = lookup(root, "Left", "Hand");
  const back = rig.getObjectByName("GripR").position.clone();
  const front = cradle
    ? new V(...cradle.contact)
    : rig.getObjectByName("GripL")?.position.clone();
  const pistol = !front,
    scale = worldScale[art];
  if (portrait && (pistol || pumpPortrait)) seatOffset.x += 0.004;
  if (pistol) back.y = -0.018;
  // The scout uses a short hold just ahead of the magazine well.
  if (art === "vss") front.z += 0.008;
  if (portrait && art === "mp5a5") front.z += 0.019;
  if (scoutPortrait) shelf.applyQuaternion(scoutSupport);
  const pump = prop.getObjectByName("Pump"),
    slide = prop.getObjectByName("ChargingHandle");
  const { out, seat } = timing({ art, scoped: art === "vss", sidearm: pistol });
  const action = pump || slide;
  const parts = smallParts(prop);
  const exchangeSeat =
    reloadGrip && new V(...reloadGrip.offset).divideScalar(scale);
  const handleSeat =
    chargingGrip && new V(...chargingGrip.offset).divideScalar(scale);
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
    pivot = new V(),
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
    const lower = ease(t, 0, 0.2) - ease(t, art === "vss" ? 0.85 : 0.78, 1);
    const detach = pistol
      ? ease(t, 0.06, 0.24) - ease(t, 0.78, 0.94)
      : ease(t, 0.02, 0.189) - ease(t, 0.82, 0.965);
    const pulled = ease(t, out, 0.425) - ease(t, 0.51, seat);
    const chamber =
      (pistol && slideOpen) || (t > 0 && (motion?.chamber ?? true));
    const rack = chamber && slide && !pistol ? chargingReach(art, t) : 0;
    // Cant the receiver away from the trigger forearm on extraction.
    // The scout's handle is on the other side, below the optic.
    const scout = art === "vss",
      compact = art === "mp5a5";
    const cant = pump ? -0.729 : scout ? -0.42 : compact ? -0.63 : 0.16;
    const spread = pump ? 0.31 : scout ? 0.57 : compact ? 0.65 : 0;
    const feed = pump ? shellFeed(feedState, reloadAt, count) : 0;
    parts(shot, cycle, feed);
    const handoff = pump
      ? 1 - (ease(feed, 0.012, 0.39) - ease(feed, 0.581, 0.985))
      : pulled ** 3;
    const pinch = round ? ease(feed, 0.002, 0.075) - ease(feed, 0.31, 0.45) : 0;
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
    const axis = (prop.userData.sightAxis ?? 0) * scale;
    const high = raisedGlass[art];
    const fit = high && axis > high.height ? high : shoulderFit[art];
    let mount = 0;
    if (portrait) {
      if (pistol) head.rotateY(0.27);
      const [dip, yaw, roll, x, y, z] = pistol
        ? portraitPistol
        : (body.userData.strideStudy?.carry ?? portraitCarry[index]);
      body.rotation.set(
        dip + 0.014 * breath - 0.043 * shift + 0.026 * settle - 0.048 * adjust,
        yaw + 0.032 * Math.sin(phase * 0.64) + 0.057 * shift,
        roll + 0.06 * shift - 0.034 * settle + 0.098 * adjust,
        pistol ? "XYZ" : "YXZ",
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
      mount = fit ? (1 - lower) * (1 - examine) * (1 - ready) : 0;
      if (mount) {
        // Lean the head over the comb and move the stock out to the
        // shoulder. Leave the support hand room under the fore-end.
        // Blading the torso brings the support elbow below the rifle.
        // On the ground both elbows take weight, so square up again.
        const turn = lerp(0.449, fit.proneTurn ?? 0.288, crawl) * mount;
        chest.rotateY(-turn);
        head.parent.rotateY(turn);
        head.parent.rotateZ(0.068 * mount);
        chest.updateWorldMatrix(false, true);
      }
      body.rotation.set(
        -pitch * (1 - lower) * 0.95 -
          0.083 * kick +
          0.48 * ready -
          (pump ? 0.973 : art === "scarl" ? -0.635 : 0.82) * lower +
          0.008 * breath +
          0.12 * cycle -
          0.02 * pulse +
          0.064 * adjust +
          0.143 * brace,
        0.044 * mount +
          0.4 * ready +
          (pump ? 0.08 : art === "scarl" ? 0.61 : 0.46) * lower -
          0.012 * breath -
          (compact ? -0.06 : 0.18) * rack -
          0.191 * brace,
        -0.04 -
          (fit?.cant ?? 0) * mount -
          0.16 * ready +
          cant * lower +
          0.146 * adjust -
          (scout ? 1.42 : compact ? -0.194 : 1.12) * rack +
          0.372 * brace,
      );
      // The rifle lags each footfall and swings across the chest in a run.
      const { sway, run, bob, air, land } = gait;
      const loose = (1 - crawl) * (1 - lower) * (0.35 + 0.65 * ready);
      body.rotation.x += loose * (1.6 * bob - 0.1 * air) + 0.12 * land;
      body.rotation.y += loose * sway * (0.022 + 0.1 * run);
      body.rotation.z += loose * sway * (0.018 + 0.07 * run);
      // Keep the eye on the sight as the spine bends into a crouch. The
      // cheek makes contact late in the raise. Leave the neck loose for
      // most of the transition and let the gun kick against the cheek.
      if (mount) {
        const pose = turn
          .copy(body.quaternion)
          .multiply(fit.cheek)
          .premultiply(worldQ)
          .premultiply(worldRotation(head.parent, base).invert());
        head.quaternion.slerp(pose, ease(mount, 0.29, 1));
        head.updateWorldMatrix(false, true);
      }
      body.position.copy(read(head, tmp).applyMatrix4(inverse));
      const distance =
        (pistol ? 0.407 : lerp(pump ? 0.192 : 0.245, fit.depth, mount)) -
        0.04 * kick -
        0.056 * lower -
        (pistol ? 0.106 : lerp(0.07, fit.pronePull ?? 0.07, mount)) * crawl;
      body.position.add(
        rear
          .set(
            pistol
              ? -0.014
              : -lerp(0.032, fit.across, mount) -
                  0.066 * ease(ready, 0.01, 0.62) -
                  0.026 * ease(lower, 0, 0.13) -
                  0.03 * brace,
            (pistol
              ? -0.028
              : -lerp(
                  pump ? 0.057 : art === "vss" ? 0.075 : 0.068,
                  fit.drop,
                  mount,
                )) -
              0.153 * ready -
              0.07 * lower,
            distance,
          )
          .applyQuaternion(body.quaternion),
      );
      body.position.y = Math.max(
        0.194,
        body.position.y -
          0.035 * crawl * (1 - mount) -
          0.019 * adjust -
          0.03 * land -
          0.3 * loose * bob,
      );
      if (lower > 0) {
        // Pivot the grip in front of the vest. The long stock on Rook's
        // rifle stays high in his shoulder as the muzzle drops.
        // Rotating the head offset with the rifle would send the stock
        // through the upper arm and the trigger hand into the jacket.
        body.position.lerp(
          read(chest, tmp)
            .applyMatrix4(inverse)
            .add(
              rear.set(
                pistol ? -0.048 : pump ? -0.103 : -0.075,
                (pump ? 0.008 : art === "scarl" ? -0.059 : -0.036) +
                  0.026 * breath +
                  0.075 * crawl,
                (pump ? 0.416 : art === "scarl" ? 0.391 : 0.34) - 0.043 * crawl,
              ),
            ),
          lower,
        );
        // Withdraw the butt from the webbing before turning the gun.
        if (!pistol) {
          const clearance = art === "scarl" ? 0.128 : pump ? 0.132 : 0.114;
          body.position.z += clearance * Math.sin(Math.PI * lower);
          body.position.z +=
            (art === "vss" ? 0.049 : art === "mp5a5" ? 0.033 : 0) * lower;
        }
      }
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
      if (compact) mag.rotation.z = 0;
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
    if (pump) support.z += slideTravel + (cradle?.pull ?? 0) * mount;
    else if (!pistol) support.z += 0.017 * adjust;
    support.applyMatrix4(prop.matrixWorld);
    if (pistol)
      support.add(
        (portrait
          ? tmp.copy(braceOffset)
          : tmp.set(-0.053, -0.014, 0.094)
        ).applyQuaternion(rotation),
      );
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
          reach.set(0.144, -0.15 + 0.115 * crawl, 0.25).applyQuaternion(worldQ),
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
        if (art === "mp5a5") {
          // The long curved magazine tips upright once its lips clear
          // the well, swinging out past the elbow on the way to the rig.
          const clearWell = ease(pulled, 0.17, 0.75);
          mag.rotation.x -= 0.947 * clearWell;
          mag.rotation.z = -0.59 * ease(pulled, 0.28, 0.81);
          const arc = 4 * handoff * (1 - handoff);
          mag.position.add(
            tmp
              .set(0.072, 0.056, 0.247)
              .applyQuaternion(turn.copy(body.quaternion).invert())
              .applyQuaternion(prop.quaternion)
              .multiplyScalar(arc / scale),
          );
        }
      }
      if (round) {
        seatShell(round, feed, pinch > 0);
        if (pinch) {
          round.position.add(tmp.subVectors(load, contact));
          round.position.y += 0.058;
          // Turn the shell between the gloved thumb and forefinger on
          // its way up from the vest. Ease onto the carrier at the port.
          const lift = 4 * handoff * (1 - handoff);
          round.rotation.x += 0.86 * lift;
          round.rotation.y = 0.27 * lift;
          round.rotation.z = -0.12 * lift;
          round.position.add(
            tmp
              .set(0.01, 0.151, 0.02)
              .applyQuaternion(turn.copy(body.quaternion).invert())
              .applyQuaternion(prop.quaternion)
              .multiplyScalar(lift / scale),
          );
        }
        // Take the shell around the side wall before turning it under
        // the port. Follow through with the thumb while the palm and
        // wrist stay on the support side of the receiver.
        round.position.x -=
          0.131 * (ease(feed, 0.12, 0.262) - ease(feed, 0.311, 0.393));
        load.x -= 0.147 * (1 - handoff);
        load.y -= 0.006 * (1 - handoff);
        load.z += (-0.019 - feedTravel(feed)) * (1 - handoff);
      }
      if (exchangeSeat && mag)
        load
          .copy(exchangeSeat)
          .applyQuaternion(mag.quaternion)
          .add(mag.position);
      else {
        load.add(reach);
        if (pinch) {
          tmp
            .copy(exchangeSeat)
            .applyQuaternion(round.quaternion)
            .add(round.position);
          load.lerp(tmp, pinch);
        }
      }
      load.applyMatrix4(prop.matrixWorld);
      support.lerp(load, detach);
      if (!pistol)
        support.add(
          tmp
            .set(0.14, -0.072, -0.09)
            .multiplyScalar(4 * detach * (1 - detach))
            .applyQuaternion(worldQ),
        );
      if (handleSeat) {
        // Uncurl the fingertips on the far side of the handguard before
        // dropping the palm and reaching across to the magazine.
        const open =
          ease(detach, 0, scout ? 0.046 : 0.038) - ease(detach, 0.054, 0.208);
        const clear = ease(detach, 0, 0.148) - ease(detach, 0.18, 0.52);
        tmp.set(
          (compact ? 0.033 : 0.023) * open + (compact ? 0.005 : -0.008) * clear,
          (scout ? 0.028 : compact ? 0.004 : 0.023) * open -
            (scout ? 0.064 : 0) * clear,
          -(scout ? 0.031 : 0.011) * open,
        );
        support.add(tmp.multiplyScalar(1 - rack).applyQuaternion(rotation));
      }
      if (rack && handleSeat) {
        const swing = Math.sin(Math.PI * rack);
        load.copy(slide.position).add(handleSeat);
        if (scout) {
          // Carry the gloved palm around the scope, clear of the turrets.
          support.lerp(load.applyMatrix4(prop.matrixWorld), rack);
          const side =
            0.067 * (ease(rack, 0, 0.095) - ease(rack, 0.14, 0.45)) * detach;
          support.add(
            tmp
              .set(
                -0.089 * Math.sin(2 * Math.PI * rack) - 0.055 * swing - side,
                0.272 * swing,
                0,
              )
              .applyQuaternion(rotation),
          );
        } else {
          load.x -= 0.16 * swing;
          load.y += 0.133 * swing;
          support.lerp(load.applyMatrix4(prop.matrixWorld), rack);
        }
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
        turn.setFromAxisAngle(
          localUp,
          -(0.471 + 0.267 * mount) * ease(draw, 0.425, 0.55 + 0.032 * mount),
        ),
      );
      clavicle.updateWorldMatrix(false, false);
      shoulder.updateWorldMatrix(false, false);
      // Recompute the forearm and wrist positions without updating every finger.
      elbow.updateWorldMatrix(false, false);
      wrist.updateWorldMatrix(false, false);
    }
    // Never let the support hand trail behind the pump at full extension.
    const reachLimit = lerp(
      0.506 + (pistol ? 0 : 0.041 * detach),
      Math.max(cradle?.reach ?? 0, fit?.reach ?? 0.537),
      mount,
    );
    const length = reach.subVectors(support, read(shoulder, tmp)).length();
    if (length > reachLimit) {
      // Pull along the bore when the support arm reaches its limit.
      // Moving straight toward the wrist would cut through the face.
      const forward = tmp.set(0, 0, -1).applyQuaternion(rotation);
      const depth = reach.dot(forward);
      const square =
        reachLimit * reachLimit - (length * length - depth * depth);
      reach.setLength(reachLimit - length);
      if (mount && depth > 0 && square > 0) {
        reach.lerp(forward.multiplyScalar(Math.sqrt(square) - depth), mount);
      }
      reach.multiplyScalar(1 - brace);
      support.add(reach);
      rear.add(reach);
      body.position.add(tmp.copy(reach).applyQuaternion(worldQ.invert()));
      worldQ.invert();
    }
    if (mount) {
      // A crawling or recoiling actor can run out of reach. Allow the
      // comb to slide below the headset as the stock moves back, keeping
      // both wrist targets attached and the rifle's direction unchanged.
      const offset = tmp
        .copy(body.position)
        .sub(read(head, pivot).applyMatrix4(inverse))
        .applyQuaternion(turn.copy(body.quaternion).invert());
      const under = (offset.y + combClearance(art, offset.z)) * mount;
      if (under > 0) {
        reach.set(0, -under, 0).applyQuaternion(body.quaternion);
        body.position.add(reach);
        reach.applyQuaternion(worldQ);
        rear.add(reach);
        support.addScaledVector(reach, 1 - brace);
      }
    }
    const safe = portrait
      ? 1
      : Math.max(relaxed, lower, fast * 0.65, examine) * ease(shot, 0.22, 0.46);
    // As the muzzle lifts in the breacher's stride, tuck the butt under
    // the arm by opening the trigger elbow around it.
    if (pumpPortrait && outside) {
      const lifted = ease(-body.rotation.x, 0, 0.28);
      outside.set(
        lerp(-0.835, -1.902, lifted),
        lerp(-1.18, -0.041, lifted),
        -0.286,
      );
    }
    right(
      rear,
      rotation,
      worldQ,
      0,
      crawl,
      0,
      safe,
      triggerPressure(shot),
      spread * lower,
    );
    left(
      support,
      rotation,
      worldQ,
      (pump && !cradle) || pistol ? 0 : 1 - Math.max(detach, handling),
      crawl,
      brace,
      0,
      0,
      examine && !pump && !pistol ? Math.max(check.dial, 0.52 * check.tap) : 0,
      1 - Math.max(detach, handling),
      examine && !pump && !pistol ? check.dial : 0,
      mag ?? round,
      detach * (mag ? 1 : pinch),
      rack,
    );
    if (mount) {
      gaze.x = fit.gazeX;
      gaze.y = fit.gazeY;
      gaze.weight = ease(mount, 0.29, 1) * (1 - brace);
      return gaze;
    }
  };
}
