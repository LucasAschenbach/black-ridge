import { scuffedPaint } from "./patina.js";
import { sunlight } from "./daylight.js";
import * as T from "three";
const V = T.Vector3,
  Q = T.Quaternion,
  { damp, clamp, smoothstep, lerp } = T.MathUtils;
const up = new V(0, 1, 0);

// Model-space two-link arm solver. Preserve the baked twist of each bone and
// the distance from shoulder to elbow and elbow to wrist as the hand moves.
function leftArm(rig) {
  const find = (name) => rig.getObjectByName(name);
  const upper = find("UpArm_L"),
    lower = find("Forearm_L"),
    hand = find("IK_Hand_Cntrl_L");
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
  const upperDir = elbow.clone().sub(shoulder),
    lowerDir = wrist.clone().sub(elbow);
  const lenA = upperDir.length(),
    lenB = lowerDir.length();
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
  const shoulderSpace = modelTransform(upper.parent).invert(),
    invPivot = new Q();
  const aimArm = new V(),
    aimForearm = new V();
  return function pose(offset, angle, weight) {
    // The player's shoulder stays below the frame as the prop tilts. Drive both
    // links from the animated wrist, blending the original grip into the reach.
    invPivot.copy(rig.parent.quaternion).invert();
    goal.copy(wrist).add(offset);
    aimForearm.set(0.43, 0.77, -0.46).normalize().applyQuaternion(invPivot);
    aimArm.set(0.63, 0.49, -0.59).normalize().applyQuaternion(invPivot);
    joint
      .copy(goal)
      .addScaledVector(
        v.copy(lowerDir).lerp(aimForearm, weight).normalize(),
        -lenB,
      );
    armStart
      .copy(joint)
      .addScaledVector(
        v.copy(upperDir).lerp(aimArm, weight).normalize(),
        -lenA,
      );
    upper.position.copy(armStart).applyMatrix4(shoulderSpace);
    rot
      .setFromUnitVectors(upperDir, v.subVectors(joint, armStart).normalize())
      .multiply(bindA);
    rotB
      .setFromUnitVectors(lowerDir, v.subVectors(goal, joint).normalize())
      .multiply(bindB);
    upper.quaternion.copy(localA).multiply(rot);
    lower.quaternion.copy(rot).invert().multiply(rotB);
    hand.position.copy(goal).applyMatrix4(parentInverse);
    hand.quaternion.copy(localHand).multiply(angle).multiply(bindHand);
  };
}

// Keys describe the screen-space performance, in normalized clip time.
const reloadKeys = [
  // time, horizontal, vertical, depth, pitch, yaw, roll
  [0, 0, 0, 0, 0, 0, 0],
  [0.075, 0.028, -0.045, 0.025, -0.058, -0.08, 0.05],
  [0.19, 0.085, 0.103, -0.047, 0.18, 0.19, -0.78],
  [0.32, 0.107, 0.133, -0.08, 0.18, 0.36, -1.09],
  [0.43, 0.082, 0.106, -0.054, 0.14, 0.31, -0.91],
  [0.57, 0.102, 0.13, -0.061, 0.19, 0.31, -1.04],
  [0.67, 0.091, 0.109, -0.074, 0.165, 0.285, -0.99],
  [0.71, 0.103, 0.147, -0.08, 0.211, 0.31, -1.12],
  [0.8, 0.066, 0.081, -0.046, 0.13, 0.23, -0.68],
  [0.93, -0.007, -0.02, 0.022, -0.062, -0.02, 0.054],
  [1, 0, 0, 0, 0, 0, 0],
];
function sample(keys, t, out) {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] < t) i++;
  const a = keys[Math.max(0, i - 1)],
    b = keys[i],
    c = keys[i + 1],
    d = keys[Math.min(keys.length - 1, i + 2)];
  const u = clamp((t - b[0]) / (c[0] - b[0]), 0, 1);
  for (let j = 1; j < b.length; j++) {
    const m0 = ((c[j] - a[j]) * (c[0] - b[0])) / (c[0] - a[0]);
    const m1 = ((d[j] - b[j]) * (c[0] - b[0])) / (d[0] - b[0]);
    out[j - 1] =
      b[j] +
      u *
        (m0 +
          u *
            (3 * (c[j] - b[j]) -
              2 * m0 -
              m1 +
              u * (2 * (b[j] - c[j]) + m0 + m1)));
  }
}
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
export function buildView(hands, { rig, optics }, sidearm = false) {
  const pump = rig.getObjectByName("pump");
  const pumpHome = pump?.position.z;
  const pivot = new T.Group();
  hands.add(pivot);
  pivot.add(rig);
  const sight = optics.getObjectByName("HoloOptic");
  rig.add(sight);
  sight.visible = !pump && !sidearm && !rig.getObjectByName("Gun_vss");
  sight.position.set(0, 0.312, 0.174);
  sight.scale.setScalar(1.47);
  rig.position.copy(sight.position).negate();
  if (pump) rig.position.set(0, -0.151, -0.12);
  if (sidearm) rig.position.set(0, -0.16, 0);
  const ammoBox = pump
      ? rig.getObjectByName("shell")
      : rig.getObjectByName("Magazine"),
    ammoHome = ammoBox.position.clone();
  const pose = leftArm(rig);
  rig.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    o.castShadow = o.receiveShadow = true;
    const m = o.material;
    scuffedPaint(m);
    if (m.map) m.map.anisotropy = 8;
    if (m.normalMap) m.normalMap.anisotropy = 4;
    if (m.name === "arms") {
      m.color.set(0xd9ddde);
      m.roughness = 0.94;
    } else if (m.name.startsWith("Set_")) {
      m.color.setRGB(0.65, 0.73, 0.84);
      m.envMapIntensity = 0.68;
    } else m.envMapIntensity = 0.85;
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
  const lens = new T.Mesh(
    new T.PlaneGeometry(0.052, 0.04),
    new T.MeshPhysicalMaterial({
      color: 0x3d96aa,
      metalness: 0.55,
      roughness: 0.15,
      opacity: 0.14,
      transparent: true,
      depthWrite: false,
    }),
  );
  lens.position.z = 0.002;
  sight.add(lens);
  const dot = new T.Group();
  sight.add(dot);
  dot.position.z = 0.073;
  const led = new T.MeshBasicMaterial({
    color: 0xff3522,
    depthWrite: false,
    transparent: true,
  });
  dot.add(new T.Mesh(new T.CircleGeometry(0.00075, 24), led));
  const circle = new T.Mesh(new T.RingGeometry(0.0053, 0.00576, 48), led);
  dot.add(circle);
  for (let i = 0; i < 4; i++) {
    const tick = new T.Mesh(new T.PlaneGeometry(0.0028, 0.00052), led);
    tick.rotation.z = i * Math.PI * 0.5;
    tick.position.set(
      0.0062 * Math.cos(tick.rotation.z),
      0.0062 * Math.sin(tick.rotation.z),
      0.0001,
    );
    dot.add(tick);
  }
  const glow = new T.Sprite(
    new T.SpriteMaterial({
      map: bloomMap(),
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  const origin = rig.getObjectByName("MuzzleSocket");
  const halo = glow.clone();
  halo.material = glow.material.clone();
  halo.material.color.set(0xff872e);
  origin.add(glow, halo);
  const flash = new T.PointLight(0xff9442, 0, 2.3);
  origin.add(flash);
  flash.position.set(-0.06, 0.04, 0.07);
  const debris = new T.Group();
  hands.add(debris);
  const brass = new T.MeshStandardMaterial({
    color: 0xad834c,
    metalness: 0.74,
    roughness: 0.32,
  });
  const particles = Array.from({ length: 6 }, () => {
    const o = new T.Mesh(new T.CylinderGeometry(0.009, 0.009, 0.058, 8), brass);
    debris.add(o);
    o.visible = false;
    return { o, v: new V(), age: 1 };
  });
  let count = 0,
    shot = 1,
    side = 0,
    sway = 0,
    lift = 0,
    impulse = 0,
    draw = 0,
    exposure = 1;
  const offset = new V(),
    angle = new Q(),
    euler = new T.Euler(),
    curve = new Float32Array(6);
  const port = rig.getObjectByName("EjectionPort");
  const v = new V();
  function reset() {
    shot = 1;
    count = side = sway = lift = impulse = draw = 0;
    particles.forEach((a) => (a.o.visible = false));
  }
  return {
    show(visible) {
      // Three still traverses hidden armatures during matrix updates.
      if (visible) {
        if (!pivot.parent) hands.add(pivot, debris);
      } else if (pivot.parent) hands.remove(pivot, debris);
    },
    reset,
    deploy() {
      draw = 0.4;
    },
    look(dx, dy) {
      sway = clamp(sway + dx * 0.00035, -0.078, 0.078);
      lift = clamp(lift + dy * 0.00034, -0.055, 0.055);
    },
    fire() {
      shot = 0;
      side = Math.random() * 2 - 1;
      impulse = Math.min(1.7, impulse + 0.97);
      glow.material.rotation = Math.random() * 6.28;
      const p = particles[count++ % particles.length];
      p.age = 0;
      port.getWorldPosition(p.o.position);
      p.o.visible = true;
      p.v.set(
        2 + Math.random(),
        1 + Math.random() * 0.9,
        0.8 + Math.random() * 0.4,
      );
    },
    update({
      dt,
      zoom,
      loading,
      lower = 0,
      stowing = false,
      motion: m,
      time,
      room,
      yaw,
      pitch,
    }) {
      const t = loading ? 1 - loading / 1.85 : 0,
        hip = 1 - zoom;
      sample(reloadKeys, t, curve);
      sway *= Math.exp(-dt * 12);
      lift *= Math.exp(-dt * 12);
      const stride = m.stride,
        bob = Math.sin(m.step) * stride,
        beat = Math.cos(m.step * 2) * stride;
      const sprint = m.run * hip,
        skid =
          (m.proneWeight * 0.24 +
            m.skid * 0.76 +
            m.slideImpact * 0.42 +
            m.slideGlide * 0.17) *
          hip,
        vault = m.vaultWeight;
      const raised = draw / 0.4,
        enter = stowing ? (1 - lower) ** 2 : raised * raised;
      draw = Math.max(0, draw - dt);
      const recoil =
        impulse *
        (0.89 * Math.exp(-shot * 18) +
          0.11 * Math.cos(shot * 37) * Math.exp(-shot * 9));
      const breath = Math.sin(time * 1.85) * 0.0031;
      const roll =
        -0.072 * hip +
        0.028 * bob * hip -
        0.075 * m.strafe * hip +
        0.24 * skid +
        curve[5] +
        0.13 * m.lean * hip +
        0.021 * recoil * side;
      pivot.position.set(
        (sidearm ? 0.159 : 0.222) * hip +
          hip * (0.014 * bob + sway * 0.44 + 0.015 * m.strafe) +
          curve[0] -
          0.05 * sprint +
          0.025 * skid +
          0.005 * side * recoil * hip,
        (sidearm ? -0.122 : -0.087) * hip +
          (0.009 * beat + breath + lift * 0.52) * hip +
          curve[1] -
          0.041 * sprint -
          (0.043 * skid + 0.032 * m.slideImpact * hip) -
          0.034 * m.air * hip -
          0.053 * m.land * hip -
          0.18 * enter -
          0.22 * vault +
          0.005 * recoil * hip,
        (sidearm ? -0.72 : -0.625) +
          (sidearm ? 0.073 : 0.173) * zoom +
          curve[2] +
          0.033 * recoil -
          0.045 * sprint -
          0.017 * skid -
          0.024 * enter,
      );
      pivot.rotation.set(
        0.047 * hip +
          lift * hip +
          curve[3] +
          recoil * (sidearm ? 0.14 - 0.075 * zoom : 0.056 - 0.044 * zoom) -
          0.27 * sprint -
          (0.045 * skid - 0.042 * m.slideGlide * hip) -
          0.105 * m.air * hip -
          0.075 * m.land * hip -
          0.49 * enter -
          0.61 * vault +
          0.027 * beat * sprint,
        (sidearm ? 0.119 : 0.165) * hip +
          sway * hip +
          curve[4] +
          0.5 * sprint +
          0.195 * skid +
          0.044 * bob * sprint +
          side * recoil * 0.009 * hip,
        roll + 0.54 * vault + 0.34 * sprint + 0.37 * enter,
        "YXZ",
      );
      const grasp =
        smoothstep(t, 0.08, 0.265) * (1 - smoothstep(t, 0.735, 0.9));
      const drop =
        smoothstep(t, 0.265, 0.445) * (1 - smoothstep(t, 0.535, 0.69));
      const twist = Math.sin(smoothstep(t, 0.255, 0.7) * Math.PI);
      let cycle = 0;
      if (pump) {
        cycle =
          smoothstep(shot, 0.115, 0.265) * (1 - smoothstep(shot, 0.29, 0.48));
        pump.position.z = pumpHome - 0.088 * cycle;
        ammoBox.visible = t > 0.36 && t < 0.7;
        ammoBox.position
          .copy(ammoHome)
          .add(v.set(0.027 * twist, -0.052 - 0.23 * drop, -0.025));
      } else {
        ammoBox.position
          .copy(ammoHome)
          .add(v.set(-0.064 * twist, -0.52 * drop, 0.11 * drop));
        ammoBox.rotation.set(0.22 * drop, -0.14 * twist, 0.12 * drop);
        ammoBox.visible = drop < 0.985;
      }
      offset.set(
        -0.048 * Math.sin(Math.PI * grasp) - 0.029 * drop,
        -0.177 * grasp - 0.49 * drop,
        (sidearm ? 0.035 : 0.355) * grasp + 0.069 * drop,
      );
      if (pump) offset.z += (0.162 * cycle - 0.105) * (1 - grasp);
      angle.setFromEuler(
        euler.set(0.19 * grasp + 0.11 * drop, 0.07 * grasp, -0.04 * grasp),
      );
      pose(
        offset,
        angle,
        pump ? 1 : smoothstep(t, 0.035, 0.24) * (1 - smoothstep(t, 0.73, 0.96)),
      );
      dot.visible = zoom > 0.54;
      led.opacity = smoothstep(zoom, 0.54, 0.93);
      lens.material.opacity = 0.17 - 0.115 * zoom;
      halo.visible = shot < 0.105;
      halo.material.opacity = 0.39 * Math.exp(-shot * 32);
      halo.scale.set(0.96 + shot * 2, 0.45 + shot * 3, 1);
      glow.visible = shot < 0.06;
      glow.scale.setScalar((0.39 + 0.09 * side) * (1 - 0.43 * zoom));
      glow.material.opacity = clamp(1 - shot * 17, 0, 1);
      flash.intensity = 3.25 * Math.exp(-shot * 65);
      for (const p of particles)
        if (p.o.visible) {
          p.age += dt;
          p.v.y -= 7.8 * dt;
          p.o.position.addScaledVector(p.v, dt);
          p.o.rotation.set(p.age * 16, p.age * 7, p.age * 28);
          if (p.age > 0.52) p.o.visible = false;
        }
      const key = hands.children[0];
      exposure = damp(exposure, room ? 0.28 : 1, 7, dt);
      key.position
        .copy(sunlight)
        .normalize()
        .multiplyScalar(3)
        .applyAxisAngle(up, -yaw)
        .applyAxisAngle(v.set(1, 0, 0), -pitch)
        .add(key.target.position);
      key.intensity = 4 * exposure;
      shot += dt;
      impulse *= Math.exp(-dt * 15);
    },
  };
}
