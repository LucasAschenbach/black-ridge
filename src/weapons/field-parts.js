import * as T from "three";
import {
  coatedLens,
  details,
  foldingSights,
  gunmetal,
} from "./weapon-detail.js";
import { magnifiedScope, prismRadius } from "./eyepiece.js";
import { opticY, worldScale } from "./weapon-motion.js";
import { choices, stationChoice } from "../game/attachments.js";
import { factoryHolo, windowPath } from "./open-sights.js";
import { combiner } from "../world/materials/condensation.js";
import { weaponSurface } from "../render/weapon-sun.js";

// Contact points measured in the equipped gun mesh, relative to its muzzle
// socket's parent. Muzzle proportions are radial scale, length scale, and
// crown radius. The lower contact is the rail bottom or tube tangent.
// Irons are blade height, notch Z, blade Z and optional notch height.
const mounts = {
  scarl: {
    bore: [0, 0.0905, -0.889],
    muzzle: [0.74, 0.86, 0.013],
    rail: [0.0361, -0.352, 0.89],
    sight: [0.284, 0.068],
    irons: [0.26507, 0.227, -0.49916],
    holo: [0.284, 0.045],
    foot: [0.1879, 0.053, 0.129],
    length: 1.778,
  },
  mp5a5: {
    bore: [0, 0.1445, -0.68],
    muzzle: [0.72, 0.72, 0.018],
    rail: [0.0418, -0.531, 0.72],
    sight: [0.316, -0.09],
    irons: [0.24907, 0.101, -0.582],
    holo: [0.3246, -0.096],
    foot: [0.2286, 0.048, 0.109],
    length: 1.36,
  },
  vss: {
    bore: [0, 0.0362, -0.894],
    muzzle: [1.01, 0.82, 0.035],
    rail: [0.0012, -0.333, 0.77],
    railTube: 0.0355,
    sight: [opticY, -0.1675, 0.0006],
    length: 1.788,
  },
  shotgun: {
    bore: [0, 0.128, -1.011],
    muzzle: [0.93, 0.87, 0.034],
    rail: [0.0216, -0.744, 0.86],
    railTube: 0.0262,
    sight: [0.277, 0.153],
    foot: [0.1889, 0.054, 0.135],
    irons: [0.21338, 0.355, -0.82504],
    length: 2.375,
  },
  kestrel: {
    bore: [0, 0.10946, -0.196],
    muzzle: [0.47, 0.43, 0.0111],
    rail: [0.0462, -0.111, 1],
    sight: [0.177, 0.087],
    foot: [0.1305, 0.039, 0.065],
    irons: [0.13794, 0.141, -0.16915, 0.14123],
    length: 0.392,
  },
  onyx: {
    bore: [0, 0.10149, -0.216],
    muzzle: [0.52, 0.46, 0.0139],
    rail: [0.0508, -0.092, 0.93],
    sight: [0.174, 0.083],
    foot: [0.128, 0.035, 0.064],
    irons: [0.13072, 0.13, -0.19538, 0.13569],
    length: 0.432,
  },
};
const crownSeat = 0.022;
const muzzleTip = { brake: -0.124, bore: -0.243 };
const parts = new Map();
// The machined mounting plate, collar or shoe depends on the receiver.
// Keep one template per combination, including factory sights on other
// players. A weapon swap can then reuse the existing GPU buffers.
const mountedParts = new Map();
const pi = Math.PI;
function sleeve(layer, path, start = 0, sweep = 2 * pi) {
  const outline = path.map(([r, z]) => new T.Vector2(r, z));
  layer.add(
    new T.LatheGeometry(
      outline,
      Math.ceil((40 * sweep) / (pi * 2)),
      start,
      sweep,
    ),
    0,
    0,
    0,
    pi / 2,
  );
}
function band(layer, radius, z, width, inside = radius - 0.003) {
  sleeve(layer, [
    [inside, z],
    [radius - 0.001, z],
    [radius, z + 0.001],
    [radius, z + width - 0.001],
    [radius - 0.001, z + width],
    [inside, z + width],
    [inside, z],
  ]);
}
function ribbing(layer, r, z, n, length, thickness = 0.002) {
  for (let i = 0; i < n; i++) {
    const a = (2 * pi * i) / n;
    layer.add(
      new T.BoxGeometry(thickness, thickness, length),
      r * Math.cos(a),
      r * Math.sin(a),
      z,
      0,
      0,
      a,
    );
  }
}
function barrel(type, shell, steel, recess, paint) {
  // Recessed crown, open chamber ports and a continuous inner bore.
  band(steel, 0.033, -0.027, 0.049, 0.015);
  band(recess, 0.0335, -0.016, 0.005);
  ribbing(shell, 0.033, 0.004, 24, 0.019, 0.003);
  if (type === "brake") {
    band(shell, 0.034, -0.122, 0.023, 0.014);
    band(steel, 0.032, -0.124, 0.004, 0.015);
    band(steel, 0.036, -0.104, 0.006, 0.02);
    band(paint, 0.034, -0.024, 0.003);
    for (let i = 0; i < 3; i++) {
      const z = -0.1 + 0.025 * i;
      for (const a of [-0.78, pi - 0.78])
        sleeve(
          shell,
          [
            [0.018, z],
            [0.034, z],
            [0.034, z + 0.017],
            [0.018, z + 0.017],
            [0.018, z],
          ],
          a,
          1.56,
        );
      band(steel, 0.034, z + 0.016, 0.009, 0.014);
    }
    band(recess, 0.014, -0.121, 0.101, 0.012);
  } else {
    sleeve(shell, [
      [0.016, -0.242],
      [0.028, -0.242],
      [0.029, -0.24],
      [0.029, -0.226],
      [0.033, -0.22],
      [0.033, -0.213],
      [0.03, -0.21],
      [0.03, -0.068],
      [0.036, -0.061],
      [0.036, -0.025],
      [0.015, -0.025],
      [0.015, -0.242],
    ]);
    band(steel, 0.032, -0.236, 0.008, 0.021);
    band(recess, 0.024, -0.243, 0.003, 0.014);
    band(paint, 0.031, -0.084, 0.004);
    band(steel, 0.0365, -0.032, 0.006);
    ribbing(shell, 0.036, -0.048, 32, 0.02);
    for (let i = 0; i < 5; i++) band(steel, 0.031, -0.204 + i * 0.011, 0.004);
  }
}
function rail(type, shell, steel, recess, paint) {
  // Origin at the contact between the mounting shoe and the fore-end.
  shell.box(0, -0.007, 0, 0.074, 0.022, 0.16, 0.004);
  for (const s of [-1, 1]) {
    steel.box(0.035 * s, 0.001, 0, 0.009, 0.026, 0.153, 0.002);
    for (const z of [-0.05, 0.05]) {
      recess.pin(s * 0.04, 0, z, 0.009, 0.003, "x", 16);
      steel.pin(s * 0.042, 0, z, 0.006, 0.004, "x", 6);
    }
  }
  if (type === "weight") {
    shell.box(0, -0.034, 0, 0.068, 0.041, 0.148, 0.008);
    steel.box(0, -0.056, 0, 0.054, 0.009, 0.123, 0.004);
    for (let i = 0; i < 7; i++) {
      const z = -0.039 + 0.013 * i;
      recess.box(0, -0.032, z, 0.0685, 0.022, 0.006, 0.002, 0.22);
    }
    for (const z of [-0.065, 0.065])
      steel.box(0, -0.034, z, 0.07, 0.044, 0.009, 0.003);
    paint.box(0, -0.031, 0.057, 0.069, 0.009, 0.004, 0.001);
  } else {
    shell.box(0, -0.034, 0.009, 0.054, 0.034, 0.139, 0.005, 0.24);
    shell.box(0, -0.061, 0.052, 0.054, 0.066, 0.042, 0.008, 0.24);
    steel.pin(0, -0.059, 0.047, 0.012, 0.056, "x", 18);
    recess.pin(0, -0.059, 0.047, 0.008, 0.057, "x", 6);
    for (let i = 0; i < 6; i++)
      recess.box(
        0,
        -0.034 - 0.004 * i,
        -0.045 + i * 0.014,
        0.055,
        0.008,
        0.006,
        0.002,
        0.25,
      );
    paint.box(0, -0.071, 0.066, 0.053, 0.005, 0.016, 0.001, -0.15);
  }
}
function pistolRail(type, shell, steel, recess, paint, glass) {
  // Both bodies share a short shoe whose jaws stop below the moving slide.
  steel.box(0, -0.003, 0, 0.04, 0.008, 0.061, 0.0025);
  for (const sign of [-1, 1]) {
    steel.box(0.0193 * sign, 0, 0, 0.0044, 0.009, 0.057, 0.0014);
    recess.pin(0.0216 * sign, -0.0024, -0.01, 0.0038, 0.0016, "x", 20);
    steel.pin(0.0224 * sign, -0.0024, -0.01, 0.0024, 0.0014, "x", 6);
  }
  if (type === "ballast") {
    shell.box(0, -0.0113, 0.001, 0.037, 0.015, 0.059, 0.004);
    steel.box(0, -0.0168, 0.001, 0.033, 0.0085, 0.05, 0.0032);
    for (const z of [-0.023, 0.023])
      recess.box(0, -0.011, z, 0.0377, 0.006, 0.0028, 0.001);
    for (const sign of [-1, 1]) {
      recess.box(0.0183 * sign, -0.01, 0, 0.002, 0.006, 0.035, 0.0007);
      for (let i = 0; i < 4; i++)
        steel.box(
          0.0193 * sign,
          -0.01,
          -0.011 + i * 0.0075,
          0.001,
          0.0042,
          0.0025,
          0.0005,
          -0.34,
        );
    }
    paint.box(0, -0.016, 0.025, 0.022, 0.0022, 0.002, 0.0005);
    return;
  }
  shell.box(0, -0.0155, -0.0005, 0.04, 0.023, 0.06, 0.0065);
  recess.box(0, -0.0238, 0.01, 0.034, 0.008, 0.031, 0.0025);
  for (const sign of [-1, 1]) {
    recess.box(0.0196 * sign, -0.016, 0.012, 0.003, 0.011, 0.023, 0.002);
    for (let i = 0; i < 3; i++)
      steel.box(
        0.0211 * sign,
        -0.016,
        0.005 + i * 0.006,
        0.0019,
        0.007,
        0.0025,
        0.0008,
        -0.25,
      );
    paint.box(0.0201 * sign, -0.0155, -0.016, 0.001, 0.003, 0.009, 0.0004);
  }
  // The lens is a cosmetic inset in the front housing.
  steel.pin(0, -0.0158, -0.031, 0.0105, 0.006, "z", 24);
  recess.pin(0, -0.0158, -0.0341, 0.0082, 0.0022, "z", 24);
  glass.pin(0, -0.0158, -0.0353, 0.0055, 0.0008, "z", 24);
}
function optic(type, shell, steel, recess, paint, glass) {
  if (type === "wide" || type === "extender") {
    const tip = type === "wide" ? -0.08 : -0.191;
    const r = type === "wide" ? 0.058 : 0.049;
    sleeve(shell, [
      [r - 0.005, tip],
      [r - 0.001, tip],
      [r, tip + 0.002],
      [r, tip + 0.043],
      [0.041, tip + 0.071],
      [0.041, 0.014],
      [0.036, 0.016],
      [0.036, tip + 0.074],
      [r - 0.005, tip + 0.04],
      [r - 0.005, tip],
    ]);
    band(steel, r + 0.001, tip + 0.009, 0.018);
    ribbing(shell, r + 0.001, tip + 0.018, 40, 0.016);
    band(paint, r + 0.001, tip + 0.035, 0.003);
    band(steel, 0.044, -0.012, 0.013);
    glass.pin(0, 0, tip + 0.01, r - 0.006, 0.002, "z", 40);
    return;
  }
  shell.box(0, -0.065, 0, 0.096, 0.018, 0.161, 0.004);
  steel.box(0, -0.056, 0, 0.078, 0.01, 0.155, 0.003);
  for (const z of [-0.055, 0.055]) {
    steel.pin(0, -0.066, z, 0.01, 0.101, "x", 12);
    recess.pin(0, -0.066, z, 0.006, 0.103, "x", 6);
  }
  if (type === "reflex") {
    shell.box(0, -0.046, 0, 0.091, 0.022, 0.135, 0.004);
    // Single bevelled window. No opaque plane across the aiming axis.
    const shape = windowPath(0.05, -0.044, 0.044, 0.023);
    shape.holes.push(windowPath(0.043, -0.037, 0.037, 0.019));
    shell.add(
      new T.ExtrudeGeometry(shape, {
        depth: 0.023,
        curveSegments: 7,
        bevelSegments: 2,
        bevelSize: 0.001,
        bevelThickness: 0.001,
      }),
      0,
      0,
      -0.06,
      0.08,
    );
    glass.add(
      new T.ShapeGeometry(windowPath(0.044, -0.038, 0.038, 0.019)),
      0,
      0,
      -0.046,
      0.08,
    );
    steel.box(0, -0.035, 0.04, 0.046, 0.01, 0.042, 0.004);
    recess.pin(0, -0.025, -0.047, 0.008, 0.106, "x", 20);
    paint.box(0, -0.043, 0.056, 0.091, 0.006, 0.01, 0.001);
    for (let i = 0; i < 5; i++)
      recess.box(
        0,
        -0.046,
        -0.024 + i * 0.014,
        0.092,
        0.012,
        0.006,
        0.002,
        0.2,
      );
  } else {
    sleeve(shell, [
      [0.034, -0.147],
      [0.045, -0.147],
      [0.048, -0.144],
      [0.048, -0.093],
      [0.043, -0.073],
      [0.043, 0.049],
      [0.052, 0.064],
      [0.052, 0.12],
      [0.049, 0.123],
      [0.042, 0.123],
      [0.04, 0.119],
    ]);
    // A blackened, baffled draw tube sits behind the metal eye cup.
    // Join the same aperture at each end, keeping the aiming cone clear.
    const bore = [
      [0.04, 0.119],
      [0.039, 0.115],
      [0.039, 0.106],
    ];
    for (let i = 0; i < 10; i++) {
      const z = 0.098 - 0.024 * i,
        r = 0.0386 - i * 0.00039;
      bore.push(
        [r, z],
        [r - 0.0016, z - 0.001],
        [r - 0.0016, z - 0.004],
        [r, z - 0.006],
      );
    }
    bore.push([0.034, -0.147]);
    sleeve(recess, bore);
    shell.box(0, -0.047, 0, 0.067, 0.02, 0.136, 0.004);
    band(steel, 0.053, 0.068, 0.039);
    ribbing(shell, 0.053, 0.087, 38, 0.037, 0.003);
    band(recess, 0.05, 0.106, 0.016, 0.039);
    band(steel, 0.05, -0.143, 0.009);
    band(paint, 0.049, -0.129, 0.003);
    for (let i = 0; i < 3; i++) band(recess, 0.049, -0.126 + i * 0.011, 0.004);
    for (const axis of ["x", "y"]) {
      const xy = (r) => (axis === "x" ? [-r, 0] : [0, r]);
      shell.pin(...xy(0.048), 0, 0.027, 0.023, axis);
      steel.pin(...xy(0.062), 0, 0.024, 0.009, axis);
      recess.pin(...xy(0.067), 0, 0.019, 0.002, axis);
      steel.pin(...xy(0.069), 0, 0.007, 0.002, axis, 6);
    }
    glass.pin(0, 0, 0.1, 0.041, 0.002, "z", 40);
  }
}
// Shared batches for near and remote guns. Only equipped parts enter the
// scene. A dormant configuration adds neither world traversal nor draws.
export function partModel(type) {
  if (!parts.has(type)) {
    const group = new T.Group();
    group.name = type;
    const insert =
      type === "prism"
        ? gunmetal(0x171b1c, 0.1, 0.8, 0.14)
        : gunmetal(0x282b2c, 0.42, 0.55);
    if (type === "prism") insert.envMapIntensity = 0.054;
    const layers = [
      details(group, "Housing", gunmetal(0x656765, 0.67, 0.41)),
      details(group, "Steel", gunmetal(0x989893, 0.76, 0.35)),
      details(group, "Insert", insert),
      details(group, "Proof", gunmetal(0xfaa154, 0.43, 0.38)),
      details(
        group,
        "Coating",
        type === "laser"
          ? new T.MeshStandardMaterial({
              color: 0x49252b,
              roughness: 0.2,
              metalness: 0.35,
            })
          : new T.MeshStandardMaterial({
              color: 0x5ca0b1,
              roughness: 0.12,
              metalness: 0.59,
              transparent: true,
              opacity: 0.22,
              side: T.DoubleSide,
              depthWrite: false,
            }),
      ),
    ];
    if (type === "brake" || type === "bore") barrel(type, ...layers);
    else if (type === "weight" || type === "stop") rail(type, ...layers);
    else if (type === "ballast" || type === "laser")
      pistolRail(type, ...layers);
    else optic(type, ...layers);
    for (const layer of layers) layer.finish();
    for (const o of group.children) {
      o.castShadow = !o.material.transparent;
      o.receiveShadow = true;
    }
    parts.set(type, group);
  }
  return parts.get(type).clone();
}

function mountMuzzle(part, [radial, axial, crown]) {
  part.scale.set(radial, radial, axial);
  part.position.z -= crownSeat * axial;
  const collar = details(part, "Crown seat", gunmetal(0x50514e, 0.66, 0.43));
  const radius = crown / radial;
  const neck = crownSeat - 0.004 / axial;
  sleeve(collar, [
    [0.015, neck],
    [0.033, neck],
    [0.033, crownSeat],
    [radius, crownSeat + 0.00065 / axial],
    [0.015, crownSeat + 0.00065 / axial],
    [0.015, neck],
  ]);
  collar.finish();
}

function mountRail(part, art, size, tube) {
  part.scale.setScalar(size);
  if (art === "onyx") part.scale.x = 0.94;
  if (art === "mp5a5") part.rotation.x = -0.077;
  if (!tube) return;
  // The two round fore-ends take a split collar and a short flat shoe.
  const saddle = new T.Group();
  saddle.position.y = tube / size;
  part.add(saddle);
  const stem = details(saddle, "Split collar", gunmetal(0x464846, 0.65, 0.52));
  const outer = (tube + 0.0032) / size;
  const inner = (tube - 0.0015) / size;
  band(stem, outer, -0.052, 0.027, inner);
  band(stem, outer, 0.024, 0.027, inner);
  stem.box(0, -outer + 0.001, 0, 0.052, 0.009, 0.107, 0.003);
  for (const z of [-0.038, 0.038]) {
    stem.box(outer - 0.001, 0, z, 0.01, 0.014, 0.026, 0.003);
    stem.pin(outer, 0.009, z, 0.0042, 0.005, "y", 6);
  }
  stem.finish();
}

function mountSight(part, kit, sight, [contact, width, length]) {
  const size = kit.sidearm
    ? new T.Vector3(0.52, 0.59, part.name === "reflex" ? 0.44 : 0.42)
    : new T.Vector3(0.91, 1, kit.art === "mp5a5" ? 0.8 : 0.91);
  // A compact receiver can shorten a tube but its bore stays circular.
  if (part.name === "prism") size.x = size.y;
  part.scale.copy(size);
  const foot = (contact - sight) / size.y;
  const rise = -0.066 - foot;
  const w = width / size.x;
  const d = length / size.z;
  const shoe = details(part, "Mounting plate", gunmetal(0x515352, 0.58, 0.49));
  // Fill the narrow gap between the hardware and the top of the receiver.
  shoe.box(0, foot + rise / 2, 0, w * 0.78, rise + 0.002, d * 0.89, 0.002);
  shoe.box(0, foot + 0.002, 0, w, 0.008, d, 0.0018);
  if (!kit.sidearm) {
    for (const sign of [-1, 1]) {
      shoe.box(
        sign * (w / 2 - 0.0025),
        foot + 0.003,
        0,
        0.007,
        0.014,
        d * 0.98,
        0.002,
      );
      for (const z of [-d * 0.32, d * 0.32])
        shoe.pin(
          sign * (w / 2 + 0.002),
          foot + 0.004,
          z,
          0.0049,
          0.004,
          "x",
          6,
        );
    }
  }
  shoe.finish();
}

export function mountParts(kit, gun, optic, focus) {
  const { bore, muzzle, rail, railTube, sight, foot, irons, holo, length } =
    mounts[kit.art];
  // Recessed luminous inserts on the two rear ears. They move with
  // the receiver and pass through the same depth of field as the notch.
  const flash = gun.getObjectByName("MuzzleSocket");
  const slide = kit.sidearm && gun.getObjectByName("ChargingHandle");
  const slideHome = slide && slide.position.clone();
  const stow = kit.art === "scarl" && foldingSights(gun);
  const slope = irons?.[3] ? (irons[3] - irons[0]) / (irons[1] - irons[2]) : 0;
  const inserts = focus && irons ? new T.Group() : null;
  if (inserts && holo) {
    const dots = details(
      inserts,
      "Rear inserts",
      new T.MeshBasicMaterial({ color: 0x90cf68 }),
    );
    for (const sign of [-1, 1]) {
      if (kit.art === "scarl")
        dots.pin(sign * 0.0085, irons[0], 0.231, 0.0014, 0.006, "z");
      else dots.pin(sign * 0.008, irons[0], 0.098, 0.0013, 0.005, "z");
    }
    dots.finish();
    gun.add(inserts);
  } else if (inserts) {
    // A small painted face just below the blade tip. Mount the pistol
    // inlay on its slide so it cycles, recoils and occludes with the steel.
    const pip = details(
      inserts,
      "Front insert",
      new T.MeshBasicMaterial({ color: 0xffdf93 }),
    );
    const [tip, , z] = irons;
    if (kit.art === "shotgun")
      pip.box(
        0,
        tip - 0.0027,
        z + 0.0015,
        0.004,
        0.0045,
        0.00065,
        0.0002,
        -0.39,
      );
    else if (kit.art === "onyx")
      pip.box(
        0,
        tip - 0.0015,
        z + 0.0054,
        0.0037,
        0.009,
        0.0006,
        0.0002,
        -1.25,
      );
    else
      pip.box(
        0,
        tip - 0.0018,
        z + 0.0015,
        0.0029,
        0.0035,
        0.0007,
        0.0002,
        -0.55,
      );
    pip.finish();
    if (slide) inserts.position.sub(slideHome);
    (slide || gun).add(inserts);
  }
  const anchors = [
    new T.Vector3(...bore),
    new T.Vector3(0, rail[0], rail[1]),
    new T.Vector3(sight[2] ?? 0, sight[0], sight[1]),
  ];
  const equipment = new Map(),
    current = [];
  let active = -1,
    prismScope;
  const slideOffset = () => (slide ? slide.position.z - slideHome.z : 0);
  function fit(slot, choice) {
    const type = choices(kit, slot)[choice].icon;
    if (equipment.has(type)) return equipment.get(type);
    const factory = type === "holo";
    const key = kit.art + "/" + type;
    if (!mountedParts.has(key)) {
      const model = factory ? factoryHolo(optic) : partModel(type);
      if (factory) model.position.set(0, holo[0], holo[1]);
      else model.position.copy(anchors[slot]);
      if (slot === 0) mountMuzzle(model, muzzle);
      if (slot === 1) mountRail(model, kit.art, rail[2], railTube);
      if (slot === 2 && !factory && !kit.scoped)
        mountSight(model, kit, sight[0], foot);
      mountedParts.set(key, model);
    }
    // Slide position, visibility, layers and the live glass belong to
    // this gun. Only the underlying hardware is shared.
    const part = mountedParts.get(key).clone();
    if (slot === 2 && slide) part.position.sub(slideHome);
    part.traverse((o) => {
      if (!o.isMesh) return;
      o.raycast = () => {};
      o.castShadow = !o.material.transparent;
      o.receiveShadow = o.castShadow;
      if (focus) o.material = weaponSurface(o.material);
      if (focus && (factory || type === "reflex") && o.name === "Coating")
        o.material = factory
          ? combiner(focus, 0.026, 0.02, type)
          : combiner(focus, 0.044, 0.038, type);
    });
    if (focus && type === "prism") {
      part.getObjectByName("Coating").removeFromParent();
      const glass = coatedLens(part, 0, 0, 0.11, prismRadius, false);
      prismScope = magnifiedScope(glass, true);
      coatedLens(part, 0, 0, -0.142, 0.034, true);
    }
    equipment.set(type, part);
    return part;
  }
  return {
    length,
    get scope() {
      return current[2]?.name === "prism" ? prismScope : null;
    },
    get ironPitch() {
      return current[2] ? 0 : Math.atan(slope);
    },
    get closeIrons() {
      return !!holo && !stationChoice(active, 2);
    },
    get frontZ() {
      return irons?.[2] ?? 0;
    },
    // The factory frames were authored at a different eye relief from
    // the optional optics. Keep the same spring and recoil on the way in.
    get drawIn() {
      if (kit.scoped) return 0.319;
      const fitted = stationChoice(active, 2);
      if (kit.sidearm) return fitted === 2 ? 0.35 : fitted ? 0.284 : 0.15;
      if (kit.art === "shotgun") return fitted === 2 ? 0.53 : fitted ? 0.365 : 0.29;
      if (this.closeIrons) return kit.art === "scarl" ? 0.312 : 0.33;
      if (fitted === 2)
        return holo ? (kit.art === "scarl" ? 0.33 : 0.435) : 0.53;
      if (holo) return 0.347 - holo[1];
      return fitted ? 0.338 : 0.128;
    },
    get extension() {
      return (anchors[0].z - flash.position.z) * worldScale[kit.art];
    },
    get axis() {
      if (kit.scoped) return 0;
      const fitted = stationChoice(active, 2);
      if (!fitted) return irons[0] - slope * irons[2];
      return holo && fitted === 1 ? holo[0] : sight[0];
    },
    set(code = 0) {
      if (code === active) return;
      active = code;
      if (stow) stow(!!stationChoice(code, 2));
      if (inserts) inserts.visible = !stationChoice(code, 2);
      for (let i = 0; i < 3; i++) {
        const variant = stationChoice(code, i);
        const part = variant ? fit(i, variant) : null;
        if (current[i] !== part) {
          current[i]?.removeFromParent();
          if (part) (i === 2 && slide ? slide : gun).add(part);
          current[i] = part;
        }
      }
      const installed = current[0];
      flash.position.copy(anchors[0]);
      if (installed)
        flash.position.z =
          installed.position.z + muzzleTip[installed.name] * installed.scale.z;
    },
    project(view, points) {
      // The weapon pass updates these matrices just before drawing the pins.
      for (let i = 0; i < 3; i++) {
        const point = points[i].copy(anchors[i]),
          attachment = current[i];
        if (!i) point.z = (flash.position.z + point.z) * 0.5;
        if (i === 1 && attachment)
          point.y -= (kit.sidearm ? 0.013 : 0.036) * attachment.scale.y;
        if (i === 2 && kit.scoped) point.z += attachment ? -0.043 : 0.24;
        if (i === 2 && !attachment && irons) point.set(0, irons[0], irons[1]);
        if (i === 2 && attachment?.name === "holo")
          point.copy(attachment.position);
        if (i === 2) point.z += slideOffset();
        point.applyMatrix4(gun.matrixWorld).project(view);
      }
    },
  };
}
