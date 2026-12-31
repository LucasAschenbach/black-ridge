import {
  bindSleeves,
  glove,
  receiverGrip,
  trigger,
  stockGrip,
  cradleGrip,
  focusGrip,
  loadingGrip,
} from "./grip.js";
import {
  magazineRound,
  shell,
  ejectedCase,
  scopeHardware,
} from "./weapon-detail.js";
import { mountParts } from "./field-parts.js";
import {
  performanceFor,
  hipAim,
  worldScale,
  opticY,
  focusRotation,
  sightInertia,
  sightTravel,
  caseFlight,
  timing,
  actionStroke,
  pumpStroke,
  chargingReach,
  smallParts,
  seatShell,
  shellPoseTime,
  feedRim,
} from "./weapon-motion.js";
import { magnifiedScope } from "./eyepiece.js";
import { fluxArms } from "./flux-arms.js";
import { scuffedPaint } from "../world/materials/patina.js";
import { rainFinish } from "../world/materials/condensation.js";
import { weaponSurface } from "../render/weapon-sun.js";
import { muzzleVapour } from "../render/flash.js";
import { sunlight } from "../render/daylight.js";
import * as T from "three";
import { reloadDuration } from "../game/combat.js";
const V = T.Vector3,
  Q = T.Quaternion,
  { clamp, smoothstep } = T.MathUtils;
const up = new V(0, 1, 0);

// The hand is an independent IK control. Work back from the knuckles on
// the prop to the wrist, elbow and shoulder in the eye's coordinate system.
function armRig(rig, right = false) {
  const side = right ? "R" : "L",
    sign = right ? -1 : 1;
  const find = (name) => rig.getObjectByName(name);
  const upper = find("UpArm_" + side),
    lower = find("Forearm_" + side),
    hand = find("IK_Hand_Cntrl_" + side);
  const modelTransform = (o) => {
    o.updateWorldMatrix(true, false);
    return rig.matrixWorld.clone().invert().multiply(o.matrixWorld);
  };
  const position = (o) => new V().setFromMatrixPosition(modelTransform(o));
  const rotation = (o) =>
    new Q().setFromRotationMatrix(
      new T.Matrix4().extractRotation(modelTransform(o)),
    );
  const shoulder = position(upper),
    elbow = position(lower),
    wrist = position(hand);
  const palm = position(find("Bone_" + side + "009")).sub(wrist);
  const palmLength = palm.length();
  palm.normalize();
  // The B-6 is scaled down for its longer barrel. Keep the operator's
  // sleeves and gloves at consistent apparent size across weapon swaps.
  const fit = 1 / rig.scale.x;
  const gloveSize = 1 + (fit - 1) * 0.59;
  const upperDir = elbow.clone().sub(shoulder),
    lowerDir = wrist.clone().sub(elbow);
  const lenA = upperDir.length() * fit,
    lenB = lowerDir.length() * fit;
  upperDir.normalize();
  lowerDir.normalize();
  const bindA = rotation(upper),
    bindB = rotation(lower),
    bindHand = rotation(hand);
  const localA = rotation(upper.parent).invert(),
    localHand = rotation(hand.parent).invert();
  const parentInverse = modelTransform(hand.parent).invert();
  const v = new V(),
    goal = new V(),
    joint = new V(),
    armStart = new V(),
    rot = new Q(),
    rotB = new Q();
  const forearmHome = lower.position.clone();
  const twist = [3, 2, 1].map((n) => {
    const bone = find("BoneTwist_0" + n + side);
    return {
      bone,
      rest: bone.quaternion.clone(),
      axis: lowerDir.clone().applyQuaternion(rotation(bone).invert()),
      share: n === 3 ? 0.095 : 0.4,
    };
  });
  const shoulderSpace = modelTransform(upper.parent).invert(),
    invPivot = new Q();
  const cameraGoal = new V();
  const target = new V(),
    fingers = new V(),
    fore = new V();
  const bend = new Q(),
    gripAngle = new Q(),
    delta = new Q();
  const aimArm = new V(),
    aimForearm = new V();
  return function pose(
    offset,
    angle,
    weight,
    highReach = 0,
    contact = 0,
    pumpHold = 0,
  ) {
    // The player's shoulder stays below the frame as the prop tilts. Drive both
    // links from the animated wrist, blending the original grip into the reach.
    invPivot.copy(rig.parent.quaternion).invert();
    goal.copy(wrist).add(offset);
    fingers.copy(palm).applyQuaternion(angle);
    target.copy(goal).addScaledVector(fingers, palmLength);
    const pivot = rig.parent;
    cameraGoal
      .copy(goal)
      .multiply(rig.scale)
      .add(rig.position)
      .applyQuaternion(pivot.quaternion)
      .add(pivot.position);
    // Elbows stay below the near plane and outboard of the wrist as the
    // receiver rolls. Derive their axes in eye space, then solve in rig space.
    aimForearm
      .copy(cameraGoal)
      .add(
        v.set(
          sign * (right ? 0.43 : 0.385 + 0.11 * pumpHold) + 0.49 * highReach,
          0.834 - 0.585 * highReach,
          0.253,
        ),
      );
    // A discarded magazine passes below and behind the elbow target.
    // Continue the reach there instead of flipping the arm through 180°.
    aimForearm.y = Math.max(0.115, aimForearm.y);
    aimForearm.z = Math.min(-0.19, aimForearm.z);
    aimForearm.normalize().applyQuaternion(invPivot);
    aimArm
      .set(0.27 * sign, 0.75, -0.61)
      .normalize()
      .applyQuaternion(invPivot);
    const reach = right ? weight : Math.max(0.8, weight);
    fore.copy(lowerDir).lerp(aimForearm, reach).normalize();
    // Let the elbow travel outboard along the palm as the slide comes
    // back, leaving a little freedom for the wrist to absorb the stroke.
    if (pumpHold) fore.lerp(fingers, 0.72 * pumpHold).normalize();
    const limit = right ? 0.43 : 0.674;
    if (contact && fingers.dot(fore) < Math.cos(limit)) {
      // When the palm has a fixed contact, swing the elbow instead.
      const bendLimit = contact * (1 - limit / fingers.angleTo(fore));
      bend.setFromUnitVectors(fore, fingers).slerp(identity, 1 - bendLimit);
      fore.applyQuaternion(bend);
    }
    // Keep the contacting knuckles planted as the support wrist turns
    // under the loading port and reaches up to the elevation drum.
    gripAngle.copy(angle);
    if (!right && fingers.dot(fore) < 0.73) {
      const arc = fingers.angleTo(fore);
      bend.setFromUnitVectors(fingers, fore);
      bend.slerp(identity, T.MathUtils.lerp(0.753 / arc, 1, contact));
      gripAngle.premultiply(bend);
      fingers.applyQuaternion(bend);
    }
    goal
      .copy(target)
      .addScaledVector(
        fingers,
        -T.MathUtils.lerp(gloveSize, 1, contact) * palmLength,
      );
    const reachDepth = cameraGoal.y - 0.577 * cameraGoal.z;
    const cuff = right ? 1 : 1 + 0.19 * smoothstep(reachDepth, 0.31, 0.55);
    lower.scale.y = cuff;
    joint.copy(goal).addScaledVector(fore, -lenB * cuff);
    const direction = v
      .copy(upperDir)
      .lerp(aimArm, Math.max(reach, 0.75))
      .normalize();
    armStart.copy(joint).addScaledVector(direction, -lenA);
    // Allow the shoulder seam to continue just past the view frustum.
    cameraGoal
      .copy(armStart)
      .multiply(rig.scale)
      .add(rig.position)
      .applyQuaternion(pivot.quaternion)
      .add(pivot.position);
    const excess = Math.max(0, cameraGoal.y - 0.578 * cameraGoal.z + 0.129);
    const extension = excess / (rig.scale.x * 1.04);
    upper.scale.setScalar(fit);
    hand.scale.setScalar(gloveSize);
    lower.position.copy(forearmHome).multiplyScalar(1 + extension / lenA);
    armStart.addScaledVector(
      v.subVectors(armStart, joint).normalize(),
      extension,
    );
    upper.position.copy(armStart).applyMatrix4(shoulderSpace);
    rot
      .setFromUnitVectors(upperDir, v.subVectors(joint, armStart).normalize())
      .multiply(bindA);
    rotB.setFromUnitVectors(lowerDir, fore);
    // Extract the twist about the forearm separately from the wrist swing.
    // The three sleeve bones already have skin weights along this axis.
    delta.copy(rotB).invert().multiply(gripAngle);
    const along =
      delta.x * lowerDir.x + delta.y * lowerDir.y + delta.z * lowerDir.z;
    const roll = 2 * Math.atan2(along * Math.sign(delta.w), Math.abs(delta.w));
    for (const { bone, rest, axis, share } of twist)
      bone.quaternion
        .copy(rest)
        .multiply(delta.setFromAxisAngle(axis, share * roll));
    rotB.multiply(bindB);
    upper.quaternion.copy(localA).multiply(rot);
    lower.quaternion.copy(rot).invert().multiply(rotB);
    hand.position.copy(goal).applyMatrix4(parentInverse);
    hand.quaternion.copy(localHand).multiply(gripAngle).multiply(bindHand);
  };
}
const identity = new Q();

function bloomMap() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 126);
  for (const [i, color] of [
    [0, "#fffbe9"],
    [0.115, "#ffefa8ed"],
    [0.29, "#ff963c6c"],
    [1, "#f5790c00"],
  ])
    g.addColorStop(i, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = "lighter";
  for (let j = 0; j < 9; j++) {
    const r = 22 + Math.random() * 76,
      t = j * 2.4;
    const x = 128 + r * Math.sin(t),
      y = 128 + r * Math.cos(t);
    const flare = ctx.createRadialGradient(x, y, 0, x, y, 29);
    flare.addColorStop(0, "#ffb33d99");
    flare.addColorStop(1, "#ff4e0600");
    ctx.fillStyle = flare;
    ctx.fillRect(x - 29, y - 29, 58, 58);
    ctx.strokeStyle = "#ffdd8899";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 14 * Math.sin(t), y + 14 * Math.cos(t));
    ctx.stroke();
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

export function buildView(hands, { rig, optic }, kit, cue = () => {}, onFlash) {
  const sidearm = !!kit.sidearm;
  const pump = rig.getObjectByName("Pump");
  const rifle = !!kit.scoped,
    smg = kit.art === "mp5a5";
  const grayJacket = { value: 0 };
  const bolt = rig.getObjectByName("ChargingHandle");
  const collar = rig.getObjectByName("FocusCollar");
  const boltHome = bolt?.position.z;
  const pumpHome = pump?.position.z;
  const performance = performanceFor(kit, cue);
  let inspecting = 0,
    inspectionPhase = 0;
  const { out: magOut, seat: magSeat } = timing(kit);
  const pivot = new T.Group();
  const inertia = sightInertia();
  let cant = 0,
    shoulder;
  hands.add(pivot);
  pivot.add(rig);
  rig.position.set(0, -0.312, -0.174);
  if (pump) {
    rig.scale.setScalar(0.78);
    rig.position.set(0, -0.183, -0.345);
  }
  if (rifle) rig.position.set(-0.001, -opticY, -0.256);
  if (sidearm) rig.position.set(0, -0.16, 0);
  const ammoBox = rig.getObjectByName("Magazine");
  const ammoHome = ammoBox?.position.clone();
  const topRound = ammoBox && magazineRound(ammoBox, kit);
  const round = pump ? shell() : null;
  if (round) rig.add(round);
  bindSleeves(rig);
  const pose = armRig(rig);
  const dominant = armRig(rig, true);
  const rightOffset = new V(),
    rightAngle = new Q();
  if (!pump && !rifle) receiverGrip(rig, kit.art, rightOffset);
  if (pump || rifle) {
    const hand = glove(rig, true);
    if (pump) {
      const stock = stockGrip(hand);
      rightOffset.copy(stock.offset);
      hand.blend(rightAngle, stock, 1);
    } else {
      rightOffset.set(0.064, -0.074, 0.467).sub(hand.wrist);
      hand.apply(rightAngle, 1, 0, 0, -0.128);
    }
  }
  const support = glove(rig, false, kit.art);
  const cradle = rifle && cradleGrip(support);
  const focusHand = rifle && focusGrip(support);
  const magazineHand =
    rifle &&
    new Q()
      .setFromEuler(new T.Euler(-0.155, -0.2685, -0.105))
      .multiply(support.vertical);
  const magazineWrist = ammoBox && new V(
    rifle ? -0.144 : -0.074,
    (sidearm ? -0.169 : smg ? -0.196 : rifle ? -0.17 : -0.197) - ammoHome.y,
    rifle ? 0.118 : 0.174,
  );
  const loader = pump && loadingGrip(support);
  const pumpGrip = pump && rig.getObjectByName("GripL").position;
  const wristTurn = new Q();
  const handTrail = new V(),
    feedRotation = new Q(),
    feedEuler = new T.Euler();
  const squeeze = trigger(rig, rightAngle, kit.art);
  const parts = smallParts(rig);
  if (rifle) scopeHardware(collar.parent, collar);
  const scope = rifle
    ? magnifiedScope(rig.getObjectByName("Ocular lens"))
    : null;
  rig.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    o.castShadow = o.receiveShadow = true;
    const m = o.material;
    scuffedPaint(m);
    if (m.map) m.map.anisotropy = 8;
    if (m.normalMap) m.normalMap.anisotropy = 4;
    if (m.name === "arms") {
      m.color.set(0xb6b8b6);
      m.roughness = 0.94;
    } else if (m.name.startsWith("Set_")) {
      m.color.setRGB(0.234, 0.267, 0.32);
      m.normalScale.setScalar(1.31);
      m.envMapIntensity = 0.68;
    } else m.envMapIntensity = 0.85;
    o.material = weaponSurface(rainFinish(m));
    if (o.isSkinnedMesh && m.name === "arms" && (smg || kit.art === "kestrel"))
      fluxArms(o, grayJacket);
  });
  const keyLight = hands.children[0];
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  Object.assign(keyLight.shadow.camera, {
    near: 0.05,
    far: 7,
    left: -1.15,
    right: 1.15,
    top: 1.15,
    bottom: -1.15,
  });
  keyLight.shadow.bias = -0.00008;
  keyLight.shadow.normalBias = 0.0016;
  keyLight.shadow.radius = 1.6;
  keyLight.target.position.set(0, -0.16, -0.66);
  hands.add(keyLight.target);
  const lensFocus = { value: 0 };
  const glow = new T.Sprite(
    new T.SpriteMaterial({
      map: bloomMap(),
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  const origin = rig.getObjectByName("MuzzleSocket");
  const fittings = mountParts(kit, origin.parent, optic, lensFocus);
  fittings.set();
  const neutralY = rig.position.y;
  const zero = 9 / worldScale[kit.art];
  const boreAim = new T.Euler(0, 0, 0, "YXZ");
  const stageRotation = new T.Euler(0, 0, 0, "ZXY");
  const staged = new Q();
  const centre = new V();
  const halo = glow.clone();
  halo.material = glow.material.clone();
  halo.material.color.set(0xff872e);
  origin.add(glow, halo);
  const flash = new T.PointLight(0xff9442, 0, 2.3);
  origin.add(flash);
  flash.position.set(-0.06, 0.04, 0.07);
  const debris = new T.Group();
  hands.add(debris);
  const discharge = muzzleVapour(debris, origin, kit);
  const casings = caseFlight(
    debris,
    ejectedCase(kit),
    kit,
    rig.getObjectByName("EjectionPort"),
    pivot,
  );
  let shot = 1,
    firingPitch,
    side = 0,
    sway = 0,
    lift = 0,
    impulse = 0,
    draw = 0,
    inspectOnDraw = false,
    pending = false;
  const offset = new V(),
    angle = new Q();
  const v = new V(),
    aimAt = new V();
  function releaseForKit(offset, amount) {
    const goal = v
      .set(-0.43, -0.81, -0.376)
      .sub(pivot.position)
      .applyQuaternion(angleHelper.copy(pivot.quaternion).invert())
      .sub(rig.position)
      .divide(rig.scale)
      .sub(support.wrist);
    offset.lerp(goal, amount);
  }
  const angleHelper = new Q();
  function reset() {
    cant = 0;
    shoulder = undefined;
    inertia.reset();
    shot = 1;
    firingPitch = undefined;
    pending = false;
    inspectOnDraw = false;
    side = sway = lift = impulse = draw = 0;
    discharge.reset();
    performance.reset();
    inspecting = inspectionPhase = 0;
    casings.reset();
  }
  return {
    get scope() {
      return scope ?? fittings.scope;
    },
    wear(suit) {
      grayJacket.value = Number(suit === "gray");
    },
    fit: fittings.set,
    pins: fittings.project,
    get cant() {
      return cant;
    },
    get shouldered() {
      return shoulder ?? 0;
    },
    get firingPitch() {
      return firingPitch;
    },
    get lag() {
      return inertia;
    },
    get inspectionPhase() {
      return inspectionPhase;
    },
    get inspecting() {
      return inspecting;
    },
    show(visible, light = visible) {
      flash.visible = light;
      // Three still traverses hidden armatures during matrix updates.
      if (visible) {
        if (!pivot.parent) hands.add(pivot, debris);
      } else if (pivot.parent) hands.remove(pivot, debris);
    },
    reset,
    deploy() {
      inertia.reset();
      cant = 0;
      draw = 0.4;
    },
    inspect() {
      inspectOnDraw = true;
    },
    look(dx, dy) {
      sway = clamp(sway + dx * 0.00035, -0.078, 0.078);
      lift = clamp(lift + dy * 0.00034, -0.055, 0.055);
    },
    fire(pitchOffset = 0) {
      firingPitch = pitchOffset;
      side = Math.random() * 2 - 1;
      impulse = 1 + Math.min(0.43, impulse * 0.63 * Math.exp(-shot * 8));
      shot = 0;
      pending = true;
      glow.material.rotation = Math.random() * 6.28;
    },
    update({
      dt,
      presented = true,
      zoom: focusTarget,
      loading,
      ammo = kit.mag,
      reserve = kit.mag,
      loadingCount = Math.min(reserve, kit.mag - ammo),
      lower = 0,
      stowing = false,
      motion: m,
      time,
      yaw,
      pitch,
      eyeRotation,
      raise = 0,
      danger = false,
      inSight = false,
      display = 0,
      overrun = 0,
      aspect = 16 / 9,
    }) {
      shoulder = sightTravel(shoulder, focusTarget, dt, kit);
      // Seat a magnified optic early. The eye finishes aligning during
      // the remaining aim time. Both motions follow the same reversible
      // input, including when the player releases aim mid-raise.
      const zoom =
        scope || fittings.scope
          ? shoulder + 0.92 * shoulder * shoulder * (1 - shoulder)
          : shoulder;
      const progress = loading
          ? clamp(1 - loading / reloadDuration(kit, loadingCount), 0, 1)
          : 0,
        t = pump ? shellPoseTime(progress, loadingCount) : progress,
        hip = 1 - smoothstep(zoom, 0.025, rifle ? 0.844 : 0.971);
      const stride = m.stride,
        bob = Math.sin(m.step) * stride,
        beat = Math.cos(m.step * 2) * stride;
      const brace = firingPitch == null ? smoothstep(m.recover ?? 0, 0, 0.14) : 1;
      const sprint = smoothstep(m.run, 0, 1) * hip,
        skid =
          (m.proneWeight * 0.24 +
            m.skid * 0.76 +
            m.slideImpact * 0.42 +
            m.slideGlide * 0.17) *
          hip;
      const vault = m.vaultWeight;
      const raised = draw / 0.4,
        enter = stowing ? (1 - lower) ** 2 : raised * raised;
      const busy =
        raise > 0.1 ||
        danger ||
        stride > 0.16 ||
        sprint > 0.08 ||
        m.air > 0.08 ||
        vault > 0.01 ||
        stowing ||
        Math.abs(sway) + Math.abs(lift) > 0.035;
      // Remember a tap during the initial draw or the transition out of
      // Field kit. Movement, damage and weapon actions still take priority.
      if (inspectOnDraw) {
        if (busy || loading || zoom > 0.025 || shot < 0.68)
          inspectOnDraw = false;
        else if (draw === 0 && !display) {
          inspectOnDraw = false;
          performance.inspect();
        }
      }
      const {
        curve,
        check,
        weight,
        tap,
        windup,
        feed,
        handOff,
        collar: turn,
        focus,
        press,
        reach: checkGrip,
        inspect,
        dial,
        test,
      } = performance.update(
        dt,
        progress,
        loading,
        ammo,
        reserve,
        zoom,
        shot,
        busy || draw > 0 || display > 0,
        inSight,
        loadingCount,
      );
      inspecting = focus;
      inspectionPhase = inspect;
      sway *= Math.exp(-dt * 12);
      lift *= Math.exp(-dt * 12);
      if (draw > 0.082 && draw - dt <= 0.082) cue("ready", 0.73);
      draw = Math.max(0, draw - dt);
      const mass = pump
        ? 1.33
        : rifle
          ? 1.17
          : smg
            ? 0.79
            : sidearm
              ? kit.art === "onyx"
                ? 1.22
                : 0.97
              : 1;
      const travel = pump ? 1.04 : rifle ? 0.88 : sidearm ? 0.67 : 0.72;
      // Simulation can take several steps per submitted frame (e.g. 120 Hz
      // input with a 30 FPS limit). Show ignition once before recoil, even
      // if the step that spent the round wasn't drawn. Keep cycling on time.
      const flashTime = firingPitch == null ? shot : 0;
      const age = flashTime / travel;
      // Kick, shoulder catch and damped recovery have separate timing.
      // The first flash frame still shows where the barrel was pointing.
      const kick = impulse * smoothstep(flashTime, 0, 0.012);
      const recoil =
        mass *
        kick *
        (Math.exp(-age * 15) * 0.71 +
          0.29 * Math.cos(age * 34) * Math.exp(-age * 9));
      const muzzle =
        mass *
        kick *
        ((0.48 + 0.92 * Math.sin(Math.min(age * 32, Math.PI))) *
          Math.exp(-age * 10) -
          0.14 * Math.sin(Math.min(age * 17, Math.PI)) * Math.exp(-age * 4));
      const cycle = pump ? pumpStroke(shot) : 0;
      const pace =
        time * (rifle ? 1.423 : pump ? 1.605 : sidearm ? 1.783 : 1.55);
      const breath = Math.sin(pace + 0.21 * Math.sin(pace * 0.37));
      const rest =
        (1 - stride) * (1 - vault) * (1 - enter) * (loading ? 0.2 : 1) * hip;
      const weightShift =
        (0.0037 * Math.cos(pace * 0.47) + 0.0017 * Math.sin(pace * 1.07)) *
        rest;
      const roll =
        -0.072 * hip +
        0.028 * bob * hip -
        0.075 * m.strafe * hip +
        0.24 * skid +
        curve[5] +
        0.13 * m.lean * hip +
        0.031 * recoil * side -
        0.095 * cycle +
        weightShift * 2.7;
      pivot.position.set(
        (sidearm ? 0.146 : rifle ? 0.14 : pump ? 0.156 : 0.18) * hip +
          hip * (0.014 * bob + sway * 0.44 + 0.015 * m.strafe) +
          curve[0] -
          0.05 * sprint +
          0.025 * skid +
          0.006 * side * recoil * hip +
          weightShift +
          0.009 * cycle,
        (sidearm ? -0.122 : rifle ? -0.087 : pump ? -0.101 : -0.063) * hip +
          (0.009 * beat + lift * 0.52) * hip +
          0.0047 * breath * rest +
          curve[1] -
          0.041 * sprint -
          (0.043 * skid + 0.032 * m.slideImpact * hip) -
          0.034 * m.air * hip -
          0.053 * m.land * hip -
          0.18 * enter -
          0.22 * vault +
          0.012 * recoil * hip -
          0.038 * cycle,
        (sidearm ? -0.72 : rifle ? -0.689 : pump ? -0.686 : -0.625) +
          fittings.drawIn * zoom +
          curve[2] +
          (0.052 - (rifle ? 0.04 : sidearm ? 0.023 : 0.014) * zoom) * recoil -
          0.045 * sprint -
          0.017 * skid -
          0.024 * enter +
          0.022 * cycle -
          0.004 * rest * Math.sin(pace - 0.7),
      );
      if (dt > 0) cant = inertia.update(dt, yaw, pitch, zoom);
      // The forward hand steadies the barrel while the stock moves
      // laterally. Anchor just behind the blade so it only trails slightly.
      const lag = sidearm
        ? 0.53
        : rifle
          ? 0.73
          : pump
            ? 0.41
            : fittings.closeIrons
              ? 0.45
              : 0.68;
      const anchor = rifle
        ? -0.065
        : (rig.position.z + fittings.frontZ * rig.scale.z) * 0.89;
      const aimWeight = smoothstep(zoom, 0.1, 0.96);
      const transfer = 4 * (1 - hip) * hip;
      // Slide the stock inward, then level the sight against the cheek.
      // Keep a little heel strike, lateral sway and shoulder compression
      // at full aim. Neither the camera ray nor projectile spread changes.
      const gait = aimWeight * (1 - 0.51 * m.crouch) * (1 - 0.8 * m.proneWeight);
      const yawLag =
        inertia.yaw * lag + gait * (0.0042 * bob + 0.0036 * m.strafe);
      const tilt =
        inertia.pitch * lag + gait * (0.0028 * beat + 0.0007 * breath);
      if (rifle) {
        pivot.position.z -=
          (1 / clamp(aspect / 0.96, 0.36, 1) - 1) * 0.13 * aimWeight;
        pivot.position.y +=
          aimWeight * (0.012 * muzzle + 0.0013 * bob + 0.00032 * breath);
        pivot.position.x += aimWeight * (0.003 * recoil * side + 0.00135 * beat);
      } else {
        const rise = sidearm ? 0.026 : pump ? 0.016 : 0.0087;
        pivot.position.y +=
          aimWeight * (rise * muzzle + 0.0021 * beat + 0.00035 * breath);
        pivot.position.x += aimWeight * (0.0037 * recoil * side + 0.00125 * bob);
      }
      pivot.position.x +=
        (sidearm ? -0.015 : 0.012) * transfer - anchor * yawLag;
      pivot.position.y -= 0.012 * transfer - anchor * tilt;
      rig.position.y = fittings.axis
        ? T.MathUtils.lerp(neutralY, -fittings.axis * rig.scale.y, zoom)
        : neutralY;
      const tuck =
        raise * (1 - enter) * (1 - 0.8 * Math.sin(progress * Math.PI));
      pivot.position.x += 0.047 * tuck;
      pivot.position.y -= 0.054 * tuck;
      pivot.position.z += 0.063 * tuck;
      boreAim.z = roll +
        cant -
        (sidearm ? 0.153 : 0.104) * transfer +
        gait * (0.017 * bob - 0.036 * m.strafe) +
        0.54 * vault +
        0.34 * sprint +
        0.37 * enter -
        0.18 * tuck;
      if (hip) {
        hipAim(boreAim, pivot.position,
          origin.position.x * rig.scale.x + rig.position.x,
          origin.position.y * rig.scale.y + rig.position.y, zero);
      }
      // The arms can still bob, lean and slide during fire. Absorb that
      // motion at the stock so it doesn't drag the muzzle away from aim.
      const loose = 1 - brace * (1 - sprint);
      pivot.rotation.set(
        tilt + fittings.ironPitch * aimWeight +
          boreAim.x * hip +
          lift * hip * loose +
          curve[3] +
          muzzle *
            (sidearm
              ? 0.221 - 0.084 * zoom
              : pump
                ? 0.115 - 0.067 * zoom
                : 0.078 - 0.056 * zoom) -
          0.24 * sprint -
          (0.045 * skid - 0.042 * m.slideGlide * hip +
            0.105 * m.air * hip + 0.075 * m.land * hip) * loose -
          0.49 * enter -
          0.61 * vault +
          0.027 * beat * sprint -
          0.078 * cycle +
          0.006 * rest * Math.sin(pace - 0.54) * loose +
          (0.46 + 0.23 * sprint) * tuck * loose,
        yawLag +
          boreAim.y * hip +
          sway * hip * loose +
          curve[4] +
          0.6 * sprint +
          0.195 * skid * loose +
          0.044 * bob * sprint +
          side * recoil * 0.012 * hip +
          0.024 * cycle +
          weightShift * 0.65 * loose,
        boreAim.z,
        "YXZ",
      );
      const stroke = actionStroke(kit.art, shot, t, ammo === 0);
      if (bolt)
        bolt.position.z =
          boltHome +
          (sidearm ? 0.091 : smg ? 0.137 : rifle ? 0.119 : 0.142) * stroke +
          (sidearm ? 0.032 : 0.042) * press;
      if (collar) collar.rotation.z = turn * focusRotation;
      parts(shot, cycle, feed);
      squeeze(
        shot,
        Math.max(
          display,
          focus,
          enter,
          vault,
          sprint,
          smoothstep(t, 0.015, 0.133) - smoothstep(t, 0.83, 0.974),
        ),
      );
      const exhibit =
        weight *
        (smoothstep(check, 0.04, 0.235) - smoothstep(check, 0.799, 0.971));
      if (exhibit && (smg || pump)) {
        const upstage = smg ? 1 - smoothstep(check, 0.42, 0.62) : 0;
        pivot.position.y -= (0.074 + 0.056 * upstage) * exhibit;
        pivot.position.z += (0.104 + 0.098 * upstage) * exhibit;
      }
      if (display) {
        // Compose around the receiver, regardless of optic height. Use
        // the same hands, shadows, magazine and action as in live play.
        const span = rig.scale.x * fittings.length;
        const narrow = 1 - smoothstep(aspect, 0.42, 1.36);
        const depth = Math.max(
          sidearm ? 0.49 : smg ? 0.96 : 0.91,
          span / (clamp(aspect, 1.02, 1.92) * (sidearm ? 0.63 : smg ? 0.78 : 0.82)),
        );
        stageRotation.set(
          0.182 + 0.056 * narrow + 0.25 * overrun,
          1.098 -
            0.52 * narrow +
            0.012 * Math.sin(time * 1.14) +
            overrun * (0.98 - 0.36 * narrow),
          -0.047 -
            0.63 * narrow +
            0.008 * Math.cos(time * 1.64) -
            0.38 * overrun,
        );
        staged.setFromEuler(stageRotation);
        centre
          .set(0, sidearm ? 0.05 : rifle ? 0.014 : 0.075, pump ? 0.169 : 0)
          .multiply(rig.scale)
          .add(rig.position)
          .applyQuaternion(staged)
          .negate();
        // The VX-9 carries its sight ahead of centre on the short rail.
        centre.x -= span * (smg ? 0.023 : sidearm ? 0.058 : 0.106);
        centre.y -=
          depth * (0.021 + 0.04 * narrow + 0.004 * Math.sin(time * 1.58));
        centre.y += depth * (0.072 * overrun + 0.006 * beat);
        centre.z -= depth * (1.0 + 0.09 * overrun);
        pivot.position.lerp(centre, display);
        pivot.quaternion.slerp(staged, display);
      }
      dominant(
        rightOffset,
        rightAngle,
        Math.max(
          exhibit,
          display,
          0.98 * (smoothstep(t, 0, 0.18) - smoothstep(t, 0.8, 1)),
          tap,
          pump ? 0.87 : 0.18,
        ),
        0,
        pump ? 1 : 0,
      );
      const reach = smoothstep(t, 0.055, 0.217) - smoothstep(t, 0.766, 0.933);
      const release = Math.sin(Math.PI * reach);
      offset.set(0, 0, 0);
      angle.identity();
      // The free hand withdraws first, crossing the lower frame as the
      // receiver turns. Work in eye space so it clears the entire gun.
      const releaseKit = smoothstep(display, 0, 0.68);
      if (pump) {
        const slide = 0.155 * cycle + 0.015 * test + 0.009 * windup;
        pump.position.z = pumpHome + slide;
        // Rotate about the vertical grip's axis, carrying the thumb and
        // curled fingers around it together. The wrist follows an arc.
        wristTurn.setFromEuler(
          feedEuler.set(0.152, -0.46 - 0.044 * cycle, 0, "YXZ"),
        );
        offset
          .set(-0.067, -0.162 - 0.012 * tap, -0.177)
          .sub(pumpGrip)
          .applyQuaternion(wristTurn)
          .add(pumpGrip);
        offset.z += slide;
        const arrive = smoothstep(feed, 0.022, 0.326),
          leave = smoothstep(feed, 0.574, 1);
        const present = arrive - leave;
        const around = handOff;
        // Shell and hand travel together. The hand returns to the same
        // hidden position before retrieving the next round.
        handTrail
          .set(-0.287, -0.574, 0.114)
          .multiplyScalar((1 - present) ** 2)
          .applyQuaternion(angle.copy(pivot.quaternion).invert());
        handTrail.y -= 0.183 * (1 - present);
        handTrail.z += 0.105 * (1 - present);
        seatShell(round, feed);
        if (round.visible) round.position.add(handTrail);
        const tilt = feedRim(aimAt, feed);
        const drive = smoothstep(feed, 0.286, 0.489) * (1 - leave);
        const collect = smoothstep(feed, 0, 0.045);
        aimAt.lerp(v.set(0, -0.093, 0.426), 1 - collect + leave);
        feedRotation.setFromEuler(
          feedEuler.set(tilt * collect * (1 - leave), 0, 0.87 - 0.071 * drive),
        );
        aimAt
          .add(
            v
              .set(
                0.128 - 0.012 * drive,
                -0.084 - 0.047 * drive,
                0.049 + 0.059 * drive - 0.007 * Math.sin(drive * Math.PI),
              )
              .applyQuaternion(feedRotation),
          )
          .add(handTrail);
        offset.lerp(aimAt, around).sub(support.wrist);
        if (releaseKit) releaseForKit(offset, releaseKit);
        support.apply(
          angle,
          1,
          0.12 + 0.26 * release + 0.15 * tap + 0.51 * releaseKit,
          -0.047 * tap,
        );
        angle.premultiply(wristTurn);
        support.blend(angle, loader[0], around, feedRotation, loader[1], drive);
        pose(offset, angle, 1, 0, around, (1 - around) * (1 - releaseKit));
      } else {
        // Angle the old magazine out, return with the nose of a fresh one
        // leading the well, and give the catch a short settling bounce.
        const first = smoothstep(t, magOut - 0.022, magOut + 0.177);
        const second = smoothstep(t, magSeat - (rifle ? 0.227 : 0.194), magSeat);
        const drop = first - second,
          grip = Math.max(reach, tap);
        const pull =
          drop * (sidearm ? 0.489 : smg ? 0.535 : rifle ? 0.415 : 0.534);
        const rollOut =
          (rifle ? 0.304 : sidearm ? -0.085 : 0.102) * Math.sin(Math.PI * drop);
        const offAxis = Math.sin(Math.PI * drop);
        ammoBox.position
          .copy(ammoHome)
          .add(
            v.set(
              -0.025 * drop * drop - 0.005 * offAxis,
              -pull,
              0.116 * drop - 0.018 * offAxis,
            ),
          );
        ammoBox.rotation.set(rollOut + 0.12 * drop, -0.22 * drop, 0.096 * drop);
        // The hand and magazine pass below the frame together. Never
        // remove either while they are still visible during the exchange.
        ammoBox.position.add(
          v
            .set(-0.33, -0.77, 0.062)
            .multiplyScalar(drop ** 4)
            .applyQuaternion(angle.copy(pivot.quaternion).invert()),
        );
        ammoBox.visible = true;
        topRound.visible =
          drop > 0.02 && (ammo > 0 || t > (magSeat + magOut) * 0.5);
        aimAt
          .copy(ammoBox.position)
          .add(v.copy(magazineWrist).applyQuaternion(ammoBox.quaternion));
        if (tap)
          aimAt.y -= 0.036 * (1 - tap) + (sidearm ? 0.079 : 0.06) * windup;
        offset.subVectors(aimAt, support.wrist).multiplyScalar(grip);
        if (sidearm)
          offset.addScaledVector(v.set(-0.017, 0.014, -0.062), 1 - grip);
        offset.x -= 0.081 * Math.sin(grip * Math.PI);
        offset.y -= 0.083 * release;
        // The support hand charges the empty action, then returns to the
        // fore-end. Tactical reloads leave a chambered round undisturbed.
        const charge = ammo === 0 && !sidearm ? chargingReach(kit.art, t) : 0;
        if (charge && bolt) {
          aimAt
            .copy(bolt.position)
            .add(
              v.set(
                rifle ? 0.136 : -0.086,
                rifle ? 0.226 : 0.006,
                rifle ? 0.291 : 0.146,
              ),
            )
            .sub(support.wrist);
          offset.lerp(aimAt, charge);
          if (rifle) {
            // Go around the outside of the mount on the way to the handle.
            const arc = Math.sin(charge * Math.PI);
            offset.x -= 0.207 * arc;
            offset.y += 0.246 * arc;
          }
        }
        if (dial) {
          aimAt
            .set(-0.151, -0.169, 0.443)
            .applyQuaternion(collar.quaternion)
            .add(collar.position)
            .sub(support.wrist);
          const lift = Math.sin(Math.PI * dial);
          aimAt.x -= 0.24 * lift;
          aimAt.y += 0.021 * lift;
          offset.lerp(aimAt, dial);
        }
        const arc = Math.sin(checkGrip * Math.PI);
        if (checkGrip) {
          if (sidearm) aimAt.set(-0.039, 0.167, 0.318 + 0.032 * press);
          else aimAt.copy(bolt.position).add(v.set(-0.071, -0.004, 0.152));
          aimAt.sub(support.wrist);
          offset.lerp(aimAt, checkGrip);
          offset.x -= 0.106 * arc;
          offset.y += 0.038 * arc;
        }
        // The wide S-12 magazine needs space between the fingertips and palm.
        const open = clamp(
          0.19 +
            0.45 * release +
            (rifle ? -0.39 : 0.32) * charge +
            0.23 * dial +
            0.29 * arc -
            0.12 * checkGrip,
          rifle ? 0.445 : 0,
          1,
        );
        const action = Math.max(grip, charge, checkGrip);
        const onMagazine = rifle ? grip * (1 - charge) : 0;
        // Blend the S-12 directly between contact poses. Interpolating
        // through the imported rest hand as well adds a twist in transit.
        if (!rifle || action) {
          support.apply(
            angle,
            rifle ? 1 : action,
            open,
            (0.047 + ammoBox.rotation.z) * (1 - charge) -
              (rifle ? 0.87 : 0.75) * charge -
              (sidearm ? 1.35 : 0.52) * checkGrip,
            ammoBox.rotation.x * 0.8 - (rifle ? 0.8 : 0) * charge,
          );
          // Carry the S-12 glove with the magazine through all three
          // axes, then release it as the hand reaches for the bolt.
          if (onMagazine)
            angle.slerp(
              wristTurn.copy(ammoBox.quaternion).multiply(magazineHand),
              onMagazine,
            );
        }
        const hold = rifle ? 1 - action : 0;
        if (hold) {
          support.blend(angle, cradle, hold);
          offset.addScaledVector(cradle.offset, hold * (1 - dial));
        }
        if (dial) support.blend(angle, focusHand, dial, collar.quaternion);
        if (releaseKit) releaseForKit(offset, releaseKit);
        pose(
          offset,
          angle,
          Math.max(action, dial, exhibit),
          rifle ? charge : 0,
          Math.max(dial, hold, onMagazine) * (1 - releaseKit),
        );
      }
      const sinceEject = pending ? shot + dt - (pump ? 0.222 : 0.021) : -1;
      // The previous frame can still be in the sprint pose. Resolve the
      // flash and vapour at the firing frame's socket, after posing the gun.
      if (pending && shot === 0 && dt > 0) {
        onFlash?.(origin, fittings.extension);
        discharge.fire();
      }
      if (sinceEject >= 0) pending = false;
      casings.update(dt, yaw, pitch, m, sinceEject);
      discharge.update(dt, yaw, pitch, m.body);
      lensFocus.value = zoom;
      halo.visible = flashTime < 0.105;
      const plume = rifle ? 0.27 : pump ? 1.45 : sidearm ? 0.75 : 1;
      halo.material.opacity = plume * 0.24 * Math.exp(-flashTime * 32);
      halo.scale.set(plume * (0.84 + flashTime * 2), plume * (0.44 + flashTime * 2), 1);
      glow.visible = flashTime < 0.06;
      glow.scale.setScalar(plume * (0.39 + 0.09 * side) * (1 - 0.43 * zoom));
      glow.material.opacity = clamp(1 - flashTime * 17, 0, 1);
      flash.intensity = plume * 3.25 * Math.exp(-flashTime * 65);
      if (presented) firingPitch = undefined;
      const key = hands.children[0];

      key.position.copy(sunlight).multiplyScalar(3);
      if (eyeRotation) key.position.applyQuaternion(angleHelper.copy(eyeRotation).invert());
      else key.position.applyAxisAngle(up, -yaw).applyAxisAngle(v.set(1, 0, 0), -pitch);
      key.position.add(key.target.position);
      if (display) key.position.lerp(v.set(-1.22, 2.38, 1.24), 0.28 * display);

      shot += dt;
    },
  };
}
