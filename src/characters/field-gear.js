import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// One batch shared by clones of each suit. Distances here are millimetres
// in the tailor's bind pose, before the rig's FBX unit conversion.
const batches = new WeakMap();

function tailor(suit) {
  const parts = [];
  const { bones, boneInverses } = suit.skeleton;
  const joint = (name) => bones.findIndex((b) => b.name === "mixamorig" + name);
  const position = (i) =>
    new T.Vector3()
      .setFromMatrixPosition(boneInverses[i].clone().invert())
      .multiplyScalar(0.001);

  function sew(geometry, color, bone, second = bone, blend = 0) {
    geometry.deleteAttribute("uv");
    const count = geometry.attributes.position.count;
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    const colors = new Float32Array(count * 3);
    const tint = new T.Color(color);
    for (let i = 0; i < count; ++i) {
      joints.set([bone, second, 0, 0], i * 4);
      weights.set([1 - blend, blend, 0, 0], i * 4);
      tint.toArray(colors, i * 3);
    }
    geometry.setAttribute("skinIndex", new T.BufferAttribute(joints, 4));
    geometry.setAttribute("skinWeight", new T.BufferAttribute(weights, 4));
    geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
    parts.push(geometry);
  }

  for (const side of ["Right", "Left"]) {
    const forearm = joint(side + "ForeArm");
    const hand = joint(side + "Hand");
    const wrist = position(hand);
    const axis = wrist.clone().sub(position(forearm)).normalize();
    const rotation = new T.Quaternion().setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      axis,
    );
    // Overlap two turned, closed hems. A single stretched tube pinches
    // through the wrist when a palm turns over to cradle the handguard.
    const band = (profile, tint, bone) => {
      const strip = new T.LatheGeometry(
        profile.map(([r, y]) => new T.Vector2(r, y)),
        16,
      );
      strip.applyQuaternion(rotation);
      strip.translate(...wrist.toArray());
      sew(strip, tint, bone);
    };
    band(
      [
        [0, -29],
        [36, -29],
        [43, -21],
        [43, 8],
        [39, 24],
        [0, 26],
      ],
      0x111314,
      hand,
    );
    band(
      [
        [39, -18],
        [44, -16],
        [46, -12],
        [46, 5],
        [45, 10],
        [40, 14],
      ],
      0x1e2021,
      hand,
    );
    for (const y of [-10, -3, 4]) {
      band(
        [
          [45, y - 1.6],
          [47, y - 0.6],
          [47, y + 0.5],
          [45, y + 1.6],
        ],
        0x191a1b,
        hand,
      );
    }
    band(
      [
        [39, -40],
        [56, -39],
        [59, -36],
        [58, -32],
        [56, -6],
        [53, -2],
        [37, 0],
        [35, -3],
        [39, -40],
      ],
      0x272827,
      forearm,
    );
    // Stiff outer binding and the overlapped end of the hook-and-loop tab.
    for (const [r, y] of [
      [58, -34],
      [56, -7],
    ]) {
      band(
        [
          [r - 2, y - 2],
          [r + 1, y - 1],
          [r + 1, y + 1],
          [r - 2, y + 2],
        ],
        0x353734,
        forearm,
      );
    }
    const flap = new T.CylinderGeometry(58, 60, 22, 10, 1, true, -1.65, 2.1);
    flap
      .translate(0, -20, 0)
      .applyQuaternion(rotation)
      .translate(...wrist.toArray());
    sew(flap, 0x353632, forearm);
  }

  const batch = mergeGeometries(parts);
  batch.scale(1000, 1000, 1000);
  return batch;
}

export function fitFieldGear(suit) {
  if (!batches.has(suit.geometry))
    batches.set(suit.geometry, tailor(suit));
  const trim = new T.SkinnedMesh(
    batches.get(suit.geometry),
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.87,
      metalness: 0.06,
    }),
  );
  trim.name = "Glove cuffs";
  trim.bind(suit.skeleton, suit.bindMatrix);
  trim.frustumCulled = false;
  trim.castShadow = trim.receiveShadow = true;
  suit.parent.add(trim);
}
