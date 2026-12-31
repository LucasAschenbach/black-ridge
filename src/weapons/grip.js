import * as T from "three";
import { palmFrame } from "../characters/pose.js";
import { triggerPressure } from "./weapon-motion.js";
const V = T.Vector3,
  Q = T.Quaternion;

// The open seam at each shoulder was partly skinned to the weapon-space
// control bone. Under large rotations this left a strip of sleeve floating
// beside the elbow. Let the entire seam travel with the solved upper arm.
export function bindSleeves(rig) {
  rig.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const bones = mesh.skeleton.bones;
    const remap = bones.map((bone, i) => {
      if (bone.name !== "Arm_L" && bone.name !== "Arm_R") return i;
      const joint = bones.indexOf(rig.getObjectByName("Up" + bone.name));
      return joint < 0 ? i : joint;
    });
    const ids = mesh.geometry.attributes.skinIndex;
    for (let i = 0; i < ids.count; i++)
      for (let j = 0; j < ids.itemSize; j++) {
        const index = ids.getComponent(i, j);
        if (remap[index] !== index) ids.setComponent(i, j, remap[index]);
      }
    ids.needsUpdate = true;
  });
}

// Author a grip in the weapon's coordinate space. The six hand rigs share
// bone names, but have different finger rest poses and forearm roll. Solve
// each phalanx once at load time, then blend the local rotations at runtime.
export function glove(rig, right = false, art) {
  const side = right ? -1 : 1;
  const foregrip = art === "shotgun";
  const bone = (i) =>
    rig.getObjectByName(
      (right ? "Bone_R" : "Bone_L") + String(i).padStart(3, "0"),
    );
  const jointIDs = [
    4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
  ];
  const joints = jointIDs.map(bone);
  rig.updateWorldMatrix(true, true);
  const inverse = rig.matrixWorld.clone().invert();
  const relative = (o) => inverse.clone().multiply(o.matrixWorld);
  const position = (o) => new V().setFromMatrixPosition(relative(o));
  const rotation = (o) =>
    new Q().setFromRotationMatrix(new T.Matrix4().extractRotation(relative(o)));
  const wrist = position(bone(4));
  const reference = palmFrame(
    position(bone(9)).sub(wrist),
    position(bone(5)).sub(position(bone(17))),
  ).invert();
  const vertical = palmFrame(
    new V(side * 0.09, right ? -0.16 : 0.04, -1),
    new V(0, 1, right ? -0.26 : 0.04),
  ).multiply(reference);
  const stored = joints.map((j) => j.quaternion.clone());
  const attitude = new Q();
  function point(i, dx, dy, dz, basis = vertical) {
    const j = bone(i);
    const aim = new V(dx, dy, dz)
      .normalize()
      .applyQuaternion(basis.clone().invert());
    const from = position(j.children[0]).sub(position(j)).normalize();
    const delta = new Q().setFromUnitVectors(from, aim);
    const parent = rotation(j.parent);
    j.quaternion.premultiply(
      parent.clone().invert().multiply(delta).multiply(parent),
    );
    j.updateWorldMatrix(false, true);
  }
  function grip(open) {
    joints.forEach((j, i) => j.quaternion.copy(stored[i]));
    rig.updateWorldMatrix(true, true);
    for (let i = 0; i < 4; i++) {
      const n = 4 + i * 4,
        lane = 1.5 - i;
      point(
        n,
        side * 0.071,
        (right ? -0.11 : 0.04) + lane * 0.205,
        -1 + 0.045 * Math.abs(lane),
      );
      if (right && i === 0) {
        point(5, 0.01, 0.198, -1);
        point(6, -0.72, 0.12, -0.75);
        point(7, -0.89, -0.06, 0.36);
        continue;
      }
      if (foregrip) {
        // Wrap around the far side of the narrow pump handle. The index
        // and little fingers turn earlier than the two longer fingers.
        const outer = i === 0 || i === 3;
        if (i === 3) point(16, 0.139, -0.223, -0.97);
        point(
          n + 1,
          1 - open * 0.6,
          0.056 * lane,
          -(outer ? 0.74 : 0.54) - open,
        );
        point(
          n + 2,
          (outer ? 0.63 : 0.22) + open * 0.62,
          0.027 * lane,
          1 - 1.4 * open,
        );
        point(n + 3, -0.64 + open * 1.17, 0.023 * lane, 0.86 - 0.95 * open);
        continue;
      }
      // The short finger has to wrap the front corner first. Mirroring
      // the longer fingers curls its tip straight through the grip.
      if (i === 3 && right) {
        point(16, -0.158, -0.352, -0.948);
        point(17, -0.69, -0.106, -0.72);
        point(18, -1, -0.086, 0.046);
        point(19, -0.412, -0.06, 0.91);
        continue;
      }
      point(
        n + 1,
        side * (1 - open * 0.64),
        0.059 * lane,
        -(right ? 0.73 + 0.126 * (i === 2) : 0.48) - 0.94 * open,
      );
      point(n + 2, side * 0.84, 0.034 * lane, 0.56 - 0.97 * open);
      point(n + 3, side * (-0.08 + 0.68 * open), 0.016 * lane, 1 - 0.94 * open);
    }
    if (right) {
      point(20, -0.83, 0.63, 0.24);
      point(21, -0.14, 0.02, -0.95);
      point(22, 0.24, -0.27, -0.8);
    } else if (foregrip) {
      point(20, 0.23, 0.631 + open * 0.272, -0.76);
      point(21, 0.92, -0.132 + open * 0.81, -0.413);
      point(22, 0.143 + open * 0.45, -0.194 + open * 0.643, -0.974);
    } else if (art === "vss") {
      // Keep the thumb on the near face of the short magazine. Wrapping
      // it around the back puts the tip through the index during handoff.
      point(20, -0.273, 0.95, -0.35);
      point(21, 0.092, 0.76, -0.613);
      point(22, 0.112, 0.39, -0.895);
    } else {
      point(20, side * 0.22, 0.93, -0.62);
      point(21, side * 0.95, 0.18 + 0.6 * open, -0.33);
      point(22, side * 0.6, 0.05 + 0.39 * open, -0.93);
    }
    return joints.map((j) => j.quaternion.clone());
  }
  // Lay out a contact in object space and bake local rotations. The whole
  // hand can then ride a moving part without doing per-finger IK each frame.
  function shape(forward, across, chains) {
    const basis = palmFrame(forward, across).multiply(reference);
    joints.forEach((j, i) => j.quaternion.copy(stored[i]));
    rig.updateWorldMatrix(true, true);
    for (let k = 0; k < chains.length; k++) {
      const first = 4 + 4 * k;
      for (let j = 0; j < chains[k].length; j++)
        point(first + j, ...chains[k][j], basis);
    }
    const keys = joints.map((j) => j.quaternion.clone());
    joints.forEach((j, i) => j.quaternion.copy(stored[i]));
    rig.updateWorldMatrix(true, true);
    return { basis, keys };
  }
  const closed = grip(0),
    spread = grip(1);
  joints.forEach((j, i) => j.quaternion.copy(stored[i]));
  rig.updateWorldMatrix(true, true);
  const curl = new Q();
  return {
    wrist,
    vertical,
    shape,
    blend(angle, from, mix, rot, to = from, flex = 0) {
      attitude.slerpQuaternions(from.basis, to.basis, flex);
      if (rot) attitude.premultiply(rot);
      angle.slerp(attitude, mix);
      for (let i = 0; i < joints.length; i++) {
        curl.slerpQuaternions(from.keys[i], to.keys[i], flex);
        joints[i].quaternion.slerp(curl, mix);
      }
    },
    apply(angle, amount, open, roll, pitch = 0) {
      attitude
        .setFromEuler(euler.set(pitch, 0, roll, "ZXY"))
        .multiply(vertical);
      angle.identity().slerp(attitude, amount);
      for (let i = 0; i < joints.length; i++) {
        curl.slerpQuaternions(closed[i], spread[i], open);
        joints[i].quaternion.slerpQuaternions(stored[i], curl, amount);
      }
    },
  };
}
const euler = new T.Euler();

// Fitted to the B-6 stock and trigger guard. Each chain starts at the
// metacarpal and follows the segment directions in receiver space.
export function stockGrip(hand) {
  const grip = hand.shape(new V(-0.1302, 0.1471, -0.9805), new V(-0.1512, 0.9744, 0.1663), [
    [
      [-0.0383, 0.2598, -0.9649],
      [-0.5552, 0.0473, -0.8304],
      [-0.6951, 0.1143, -0.7098],
      [-0.9962, -0.0491, 0.0723],
    ],
    [
      [-0.1577, -0.0801, -0.9842],
      [-0.844, -0.0809, -0.5301],
      [-0.8067, 0.0432, 0.5894],
      [0.1148, 0.1581, 0.9807],
    ],
    [
      [-0.1354, -0.2806, -0.9502],
      [-0.8945, -0.1149, -0.4321],
      [-0.89, 0.0469, 0.4535],
      [0.1085, 0.2007, 0.9736],
    ],
    [
      [-0.2029, -0.4645, -0.862],
      [-0.6412, -0.2047, -0.7396],
      [-0.9737, 0.0838, 0.2121],
      [-0.8353, 0.1591, 0.5263],
    ],
    [
      [-0.9171, -0.35, -0.1908],
      [-0.375, 0.402, -0.8353],
      [-0.3507, -0.0698, -0.9339],
    ],
  ]);
  grip.offset = new V(0.11196, -0.07393, 0.80185).sub(hand.wrist);
  return grip;
}

// Cradle the tapered S-12 fore-end behind the suppressor. Oppose the
// fingers with the thumb on the near flat, clear of the scope mount.
export function cradleGrip(hand) {
  const grip = hand.shape(new V(0.70429, 0.42472, -0.56885), new V(-0.58048, -0.11676, -0.80586), [
    [
      [0.59054, 0.42775, -0.68432],
      [0.93746, 0.31294, -0.15241],
      [0.7206, 0.69252, -0.03403],
      [-0.1649, 0.98572, -0.03409],
    ],
    [
      [0.72012, 0.43533, -0.54029],
      [0.93982, 0.33243, -0.07895],
      [0.21118, 0.97743, -0.00613],
      [-0.26323, 0.96469, -0.00883],
    ],
    [
      [0.82792, 0.39199, -0.4011],
      [0.70465, 0.70514, 0.07907],
      [0.16408, 0.98589, 0.03308],
      [-0.36984, 0.92906, 0.00814],
    ],
    [
      [0.87795, 0.4189, -0.23181],
      [0.71458, 0.68043, 0.16248],
      [0.06393, 0.99671, 0.04981],
      [-0.37928, 0.92523, 0.00989],
    ],
    [
      [0.25042, 0.77701, -0.57753],
      [0.23774, 0.6914, -0.68224],
      [0.22809, 0.67069, -0.70579],
    ],
  ]);
  grip.offset = new V(-0.155195, -0.162721, -0.06685).sub(hand.wrist);
  return grip;
}

// Reach up the near wall of the tube, forefinger at the eyecup. The thumb
// opposes the curled fingertips from below the knurled band.
export function focusGrip(hand) {
  return hand.shape(new V(0.15, 0.94, -0.33), new V(0, 0, 1), [
    [
      [0.13, 0.97, -0.12],
      [0.74, 0.65, 0.05],
      [1, 0.018, 0.025],
      [0.77, -0.67, -0.04],
    ],
    [
      [0.15, 0.94, -0.33],
      [0.67, 0.75, 0],
      [1, 0.12, 0],
      [0.79, -0.56, 0],
    ],
    [
      [0.15, 0.86, -0.51],
      [0.64, 0.77, 0],
      [0.96, 0.29, 0],
      [0.89, -0.48, 0.04],
    ],
    [
      [0.125, 0.75, -0.67],
      [0.52, 0.86, 0],
      [0.91, 0.42, 0],
      [0.92, -0.45, 0.14],
    ],
    [
      [0.56, -0.27, 0.65],
      [1, 0.224, -0.15],
      [0.519, 0.843, -0.254],
    ],
  ]);
}

// The rim sits against the thumb pad. The little finger and ring finger
// guide the leading hull, opening as the carrier lifts it past the fork.
export function loadingGrip(hand) {
  function hold(p) {
    return hand.shape(new V(-0.63, 0.095, -0.76), new V(-0.75, 0, 0.63), [
      [
        [-0.805, 0.08, -0.584],
        [-0.13, 0.37 - p * 0.31, -0.91],
        [0.23, 0.37 - p * 0.42, -0.9],
        [0.22, 0.13 - p * 0.17, -0.95],
      ],
      [
        [-0.66, 0.08, -0.75],
        [-0.27, 0.125 - p * 0.21, -0.975],
        [0.09, 0.12 - p * 0.12, -0.95],
        [0.14, 0.095 - p * 0.08, -0.95],
      ],
      [
        [-0.542, 0.036, -0.847],
        [-0.08, 0.14 - p * 0.19, -0.98],
        [0.24, 0.32 - p * 0.28, -0.95],
        [0.29, 0.35 - p * 0.21, -0.92],
      ],
      [
        [-0.38, 0.012, -0.925],
        [0.01, 0.14 - p * 0.04, -0.97],
        [0.23, 0.41 - p * 0.26, -0.92],
        [0.04, 0.56 - p * 0.18, -0.88],
      ],
      [
        [-0.05 - 0.54 * p, -0.27 + 0.7 * p, 0.962 - 0.478 * p],
        [-0.7 + 0.44 * p, 0.45 - 0.1 * p, -0.58 - 0.32 * p],
        [-0.31 + 0.756 * p, 0.54 - 0.345 * p, -0.84],
      ],
    ]);
  }
  return [hold(0), hold(1)];
}

// On both pistol rigs the factory thumb sits across the slide and the
// trigger finger bends back through it. Pose the phalanges against the
// frame at rest, leaving their local rotations available to the trigger.
export function receiverGrip(rig, art, offset) {
  const joint = (i) =>
    rig.getObjectByName("Bone_R" + String(i).padStart(3, "0"));
  rig.updateWorldMatrix(true, true);
  const inv = rig.matrixWorld.clone().invert();
  const position = (o) =>
    new V().setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv);
  function point(index, x, y, z) {
    const bone = joint(index);
    const origin = position(bone);
    const from = position(bone.children[0]).sub(origin).normalize();
    const direction = new V(x, y, z).sub(offset).sub(origin).normalize();
    const delta = new Q().setFromUnitVectors(from, direction);
    const basis = new Q().setFromRotationMatrix(
      new T.Matrix4().extractRotation(
        inv.clone().multiply(bone.parent.matrixWorld),
      ),
    );
    bone.quaternion.premultiply(
      basis.clone().invert().multiply(delta).multiply(basis),
    );
    bone.updateWorldMatrix(false, true);
  }
  if (art === "scarl" || art === "mp5a5") {
    const smg = art === "mp5a5";
    const rise = smg ? 0.052 : 0,
      run = smg ? -0.148 : 0;
    offset.set(0.053, -0.048 + rise, 0.451 + run).sub(position(joint(4)));
    point(4, 0.061, -0.016 + rise, 0.236 + run);
    point(5, 0.046, -0.034 + rise, 0.166 + run);
    point(6, 0.015, -0.036 + rise, 0.133 + run);
    point(7, -0.034, -0.04 + rise, 0.148 + run);
    point(20, -0.041, -0.027 + rise, 0.31 + run);
    point(21, -0.055, -0.02 + rise, 0.245 + run);
    point(22, -0.049, -0.03 + rise, 0.193 + run);
    for (let i = 0; i < 3; i++) {
      const n = 8 + i * 4;
      const y = -0.099 + rise - 0.041 * i;
      const front = (smg ? [0.039, 0.066, 0.086] : [0.205, 0.23, 0.253])[i];
      point(n, 0.056, y, front + 0.048);
      point(n + 1, 0.034, y - 0.006, front - 0.016);
      point(n + 2, -0.017, y - 0.006, front - 0.021);
      point(n + 3, -0.05, y - 0.003, front + 0.017);
    }
    return;
  }
  offset
    .set(0.018, -0.044, art === "kestrel" ? 0.311 : 0.322)
    .sub(position(joint(4)));
  point(20, -0.052, 0.008, 0.182);
  point(21, -0.055, 0.035, 0.126);
  point(22, -0.045, 0.032, 0.064);
  point(4, 0.054, 0.032, 0.115);
  point(5, 0.038, 0.019, 0.045);
  point(6, 0.003, 0.018, 0.024);
  point(7, -0.034, 0.009, 0.057);
  for (let i = 0; i < 3; i++) {
    const n = 8 + i * 4,
      y = -0.022 - 0.041 * i,
      z = 0.092 + i * 0.013;
    point(n, 0.056, y, z + 0.016);
    point(n + 1, 0.033, y, z - 0.037);
    point(n + 2, -0.019, y, z - 0.043);
    point(n + 3, -0.041, y, z + 0.003);
  }
}

// The imported finger axes vary between rigs. Work in the weapon frame so
// the fingertip moves back with the trigger instead of dipping vertically.
export function trigger(rig, handAngle, art) {
  // The B-6 hand holds a raked grip. Lift the metacarpal with the
  // index instead of bending the first knuckle back to reach the receiver.
  const shotgun = art === "shotgun";
  const chain = (shotgun ? [4, 5, 6, 7] : [5, 6, 7]).map((i) =>
    rig.getObjectByName("Bone_R00" + i),
  );
  const resting =
    shotgun &&
    [
      new V(-0.091, 0.318, -1),
      new V(-0.182, 0.16, -1),
      new V(-0.2, 0.152, -1),
      new V(-0.239, 0.068, -1),
    ].map((v) => v.normalize());
  const rest = chain.map((j) => j.quaternion.clone());
  const width =
    art === "scarl"
      ? -0.032
      : art === "mp5a5"
        ? -0.043
        : art === "onyx"
          ? -0.024
          : 0.004;
  const rise = art === "vss" ? 0.055 : art === "shotgun" ? 0.046 : 0.033;
  rig.updateWorldMatrix(true, true);
  const local = rig.matrixWorld.clone().invert();
  const rotation = (j) =>
    new Q()
      .setFromRotationMatrix(
        new T.Matrix4().extractRotation(local.clone().multiply(j.matrixWorld)),
      )
      .premultiply(handAngle);
  function solve(safe) {
    const result = [];
    for (let i = 0; i < chain.length; i++) {
      const joint = chain[i];
      const frame = rotation(joint.parent);
      const from = joint.children[0].position
        .clone()
        .normalize()
        .applyQuaternion(rotation(joint));
      const direction = safe
        ? shotgun
          ? resting[i]
          : new V(
              width / 0.165 + [0.09, -0.01, -0.106][i],
              rise / 0.162 + [0.112, -0.012, -0.149][i],
              -1,
            ).normalize()
        : from
            .clone()
            .applyAxisAngle(
              up,
              [-0.021, 0.096, 0.088][i - Number(shotgun)] ?? 0,
            );
      const hinge = new Q().setFromUnitVectors(from, direction);
      joint.quaternion.premultiply(
        frame.clone().invert().multiply(hinge).multiply(frame),
      );
      joint.updateWorldMatrix(false, true);
      result.push(joint.quaternion.clone());
    }
    chain.forEach((j, i) => j.quaternion.copy(rest[i]));
    chain[0].updateWorldMatrix(false, true);
    return result;
  }
  const up = new V(0, 1, 0);
  const pull = solve(false),
    indexed = solve(true);
  return (t, safety) => {
    const f = triggerPressure(t);
    for (let i = 0; i < chain.length; i++) {
      chain[i].quaternion.slerpQuaternions(rest[i], pull[i], f);
      if (safety) chain[i].quaternion.slerp(indexed[i], safety);
    }
  };
}
