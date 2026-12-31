import * as T from "three";
import { ocularRadius } from "./eyepiece.js";
import { equipmentLight, opticReflection } from "../render/hall-light.js";
import { opticY } from "./weapon-motion.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const surface = (color, metalness, roughness) =>
  new T.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    envMapIntensity: 0.85,
  });

// Fold the AR's small aperture forward onto its hinge, leaving the two
// protective ears as an open notch. Work in receiver space because the
// source positions are quantized. Do this once before sharing the mesh.
export function openRearSight(rig) {
  const body = rig.getObjectByName("Gun_scarl").getObjectByName("Body");
  const point = new T.Vector3();
  for (const mesh of body.children) {
    const { position, normal } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      point
        .fromBufferAttribute(position, i)
        .multiply(body.scale)
        .add(body.position);
      const { x, y, z } = point;
      if (Math.abs(x) > 0.006 || y < 0.256 || z < 0.223 || z > 0.231) continue;
      point
        .set(x, 0.257 + (z - 0.227), 0.227 - (y - 0.257))
        .sub(body.position)
        .divide(body.scale);
      position.setXYZ(i, point.x, point.y, point.z);
      normal.setXYZ(i, normal.getX(i), normal.getZ(i), -normal.getY(i));
    }
  }
}

// Quarter-turn the moving parts around a transverse pin in receiver space.
// The source uses quantized attributes with the same scale on every axis.
function foldSight(body, source, pinY, pinZ, turn, moves) {
  const folded = source.clone();
  const { position, normal } = folded.attributes;
  const point = new T.Vector3();
  for (let i = 0; i < position.count; i++) {
    point
      .fromBufferAttribute(position, i)
      .multiply(body.scale)
      .add(body.position);
    const { x, y, z } = point;
    if (!moves(Math.abs(x), y, z)) continue;
    point
      .set(x, pinY - turn * (z - pinZ), pinZ + turn * (y - pinY))
      .sub(body.position)
      .divide(body.scale);
    position.setXYZ(i, point.x, point.y, point.z);
    normal.setXYZ(
      i,
      normal.getX(i),
      -turn * normal.getZ(i),
      turn * normal.getY(i),
    );
  }
  folded.computeBoundingBox();
  folded.computeBoundingSphere();
  return folded;
}

// Both folding sights are welded into larger atlas meshes. Keep one
// alternate pair for all mounted optics. Each actor switches only its own
// geometry references, including in the shadow and reflection passes.
const lowered = new WeakMap();
export function foldingSights(gun) {
  const body = gun.getObjectByName("Body");
  const front = body.getObjectByName("Body_2");
  const rear = body.getObjectByName("Body_3");
  const up = [front.geometry, rear.geometry];
  return (stow) => {
    if (stow && !lowered.has(up[0])) {
      // The front hood straddles the fixed gas block. The rear leaf
      // includes the two ends of the pin inside the adjustment bracket.
      const hoodAndPost = (width, y, z) =>
        z < -0.48 && (width > 0.0116 || y > 0.1966);
      const rearLeaf = (width, y, z) =>
        z >= 0.211 &&
        z <= 0.241 &&
        y >= 0.187 &&
        (width <= 0.0133 || (width >= 0.022 && width <= 0.0226));
      // Fold away from the optic, toward the muzzle (-Z) and stock (+Z).
      lowered.set(up[0], [
        foldSight(body, up[0], 0.1802, -0.50214, -1, hoodAndPost),
        foldSight(body, up[1], 0.20475, 0.22684, 1, rearLeaf),
      ]);
    }
    [front.geometry, rear.geometry] = stow ? lowered.get(up[0]) : up;
  };
}

// One seamless finish for the eye bell, drums and field accessories.
// The colour and tangent-space textures share a physical grain direction.
let metalMaps;
export function gunmetal(color, metalness, roughness, strength = 0.76) {
  if (!metalMaps) {
    const loader = new T.TextureLoader();
    const load = (name) => {
      const t = loader.load("/view/" + name + ".webp");
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.anisotropy = 4;
      return t;
    };
    metalMaps = { map: load("alloy"), normalMap: load("alloy-relief") };
    metalMaps.map.colorSpace = T.SRGBColorSpace;
  }
  const m = surface(color, metalness, roughness);
  Object.assign(m, metalMaps);
  m.normalScale.setScalar(strength);
  return m;
}

// Several exports split one static atlas by the original modelling parts.
// Only combine siblings with the same material; the charging handle and
// magazine remain independent animation roots. Share batches across players.
export function batchWeapon(rig) {
  const identity = new T.Matrix4();
  for (const root of ["Body", "ChargingHandleGeometry"]) {
    const body = rig.getObjectByName(root);
    if (!body?.isGroup) continue;
    // The VSS stock has its own tint but keeps the atlas name. Batch the
    // matching steel parts and leave the preview's stock insert addressable.
    const insert = rig.getObjectByName("Gun_vss")?.getObjectByName("Body_4");
    const candidates = body.children.filter(
      (p) =>
        p.visible &&
        p.isMesh &&
        !p.isSkinnedMesh &&
        !p.geometry.morphAttributes.position &&
        p !== insert &&
        !p.children.length &&
        p.matrix.equals(identity) &&
        p.material.name === "gun_atlas",
    );
    const parts = candidates.filter((p) => p.material === candidates[0].material);
    if (parts.length < 2) continue;
    const geometry = mergeGeometries(parts.map((p) => p.geometry));
    if (!geometry) continue;
    const mesh = new T.Mesh(geometry, parts[0].material);
    mesh.name = root + "Atlas";
    body.remove(...parts);
    body.add(mesh);
  }
}

export function details(parent, name, material) {
  const parts = [];
  function add(geometry, x, y, z, rx = 0, ry = 0, rz = 0) {
    geometry.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    if (geometry.index) {
      parts.push(geometry.toNonIndexed());
      geometry.dispose();
    } else parts.push(geometry);
  }
  return {
    add,
    box(x, y, z, w, h, d, radius, twist = 0) {
      add(new RoundedBoxGeometry(w, h, d, 1, radius), x, y, z, twist);
    },
    pin(x, y, z, radius, depth, axis, sides = 24) {
      add(
        new T.CylinderGeometry(radius, radius, depth, sides),
        x,
        y,
        z,
        axis === "z" ? Math.PI / 2 : 0,
        0,
        axis === "x" ? Math.PI / 2 : 0,
      );
    },
    ring(x, y, z, radius, thickness) {
      add(new T.TorusGeometry(radius, thickness, 8, 48), x, y, z);
    },
    finish() {
      if (!parts.length) return;
      const geometry = mergeGeometries(parts);
      parts.forEach((g) => g.dispose());
      const mesh = new T.Mesh(geometry, material);
      mesh.name = name;
      parent.add(mesh);
    },
  };
}

// The original trigger is welded to the underside of the receiver. A small
// relative shape key keeps the top seam anchored while moving the shoe.
function vssTrigger(receiver) {
  const mesh = receiver.getObjectByName("Body_5");
  const geometry = mesh.geometry,
    p = geometry.attributes.position;
  const delta = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
  const v = new T.Vector3(),
    axis = new T.Vector3(1, 0, 0);
  const pivot = new T.Vector3(0, -0.017, 0.204);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (
      v.x < 0.004 ||
      v.x > 0.018 ||
      v.z < 0.177 ||
      v.z > 0.216 ||
      v.y >= -0.018
    )
      continue;
    v.sub(pivot).applyAxisAngle(axis, -0.148).add(pivot);
    delta.setXYZ(i, 0, v.y - p.getY(i), v.z - p.getZ(i));
  }
  delta.name = "Squeeze";
  geometry.morphAttributes.position = [delta];
  geometry.morphTargetsRelative = true;
  mesh.updateMorphTargets();
}

// Hinged two-tine carrier, seated inside the loading cutout. One mesh for
// the whole assembly, shared between the view rig and all the field props.
export function detailPump(rig) {
  const lever = new T.Group();
  lever.name = "Carrier";
  lever.position.set(0, 0.034, 0.268);
  const steel = details(lever, "Shell lifter", surface(0x83827c, 0.82, 0.39));
  steel.pin(0, 0, 0, 0.0054, 0.065, "x", 16);
  steel.box(0, 0, -0.04, 0.051, 0.005, 0.081, 0.002);
  for (const s of [-1, 1]) {
    steel.box(0.018 * s, 0.0006, -0.115, 0.015, 0.006, 0.083, 0.0026);
    steel.box(0.023 * s, 0.0033, -0.085, 0.004, 0.005, 0.139, 0.0015);
  }
  steel.finish();
  rig.add(lever);
}

export function detailVss(rig, markings = calibration) {
  const receiver = rig.getObjectByName("Gun_vss");
  vssTrigger(receiver);
  const optic = details(
    receiver,
    "Optic bezels and turret",
    gunmetal(0x656663, 0.64, 0.49),
  );
  const wear = details(
    receiver,
    "Machined edges",
    surface(0x838071, 0.82, 0.34),
  );
  const screws = details(
    receiver,
    "Mount hardware",
    surface(0x545450, 0.8, 0.41),
  );

  // Centre the new optics on the original tube shoulder.
  optic.ring(0.0006, opticY, -0.164, 0.0328, 0.0031);
  wear.ring(0.0006, opticY, -0.166, 0.0328, 0.00072);
  // Concentric with the measured top flange of the PSO body. The bracket
  // underneath is deliberately offset to one side of the optical axis.
  const drumX = 0.0015,
    drumZ = 0.0875;
  for (const [y, r, d] of [
    [0.23, 0.029, 0.012],
    [0.245, 0.027, 0.02],
    [0.256, 0.024, 0.004],
  ])
    optic.pin(drumX, y, drumZ, r, d, "y", 48);
  for (let i = 0; i < 36; i++) {
    const a = (2 * Math.PI * i) / 36;
    const x = drumX + Math.cos(a) * 0.0267,
      z = drumZ + Math.sin(a) * 0.0267;
    optic.pin(x, 0.246, z, 0.0014, 0.016, "y", 6);
    if (i % 6 === 0) wear.pin(x, 0.255, z, 0.00093, 0.0012, "y", 6);
  }
  screws.pin(drumX, 0.258, drumZ, 0.0055, 0.001, "y", 12);
  wear.box(drumX, 0.25865, drumZ, 0.0086, 0.0004, 0.001, 0.0001);
  for (const z of [-0.461, -0.295]) {
    optic.ring(0, 0.0364, z, 0.0374, 0.002);
    wear.ring(0, 0.0364, z + 0.002, 0.0374, 0.0008);
  }
  for (const z of [0.106, 0.142, 0.181])
    screws.pin(-0.0345, 0.057, z, 0.0041, 0.0045, "x", 12);

  // The thumbwheel on the original mount ends in an unmarked flat cap.
  // Recess the contact screw inside the actual 43 mm end face, with a
  // bright circular witness edge to catch the sun at grazing angles.
  const cx = -0.0446,
    cy = 0.113;
  wear.ring(cx, cy, 0.274, 0.021, 0.00055);
  screws.ring(cx, cy, 0.2742, 0.0172, 0.00062);
  screws.pin(cx, cy, 0.2744, 0.006, 0.0017, "z", 24);
  wear.box(cx, cy, 0.27525, 0.0088, 0.0012, 0.00045, 0.0001);
  for (let i = 0; i < 24; i++) {
    const a = (2 * Math.PI * i) / 24;
    wear.pin(
      cx + 0.0192 * Math.cos(a),
      cy + 0.0192 * Math.sin(a),
      0.2743,
      i % 4 ? 0.00046 : 0.00088,
      0.00061,
      "z",
      6,
    );
  }

  optic.finish();
  wear.finish();
  screws.finish();

  receiver.getObjectByName("GlassGeometry").visible = false;
  // Retain the PSO mounting bracket and the original suppressor, stock and
  // receiver. Replace the single low-resolution rubber eyecup.
  receiver.getObjectByName("Body_11").visible = false;
  const stock = receiver.getObjectByName("Body_3");
  stock.material = stock.material.clone();
  stock.material.color.setRGB(0.245, 0.148, 0.098);
  stock.material.roughness = 0.86;
  stock.material.metalness = 0.02;
  const scope = receiver.getObjectByName("Body_6");
  scope.material = scope.material.clone();
  scope.material.color.setRGB(0.29, 0.265, 0.255);
  scope.material.roughness = 0.52;
  scope.material.metalness = 0.58;
  fittedEyepiece(receiver, markings);
  const action = new T.Group();
  action.name = "ChargingHandle";
  const bolt = details(action, "Action sleeve", surface(0x5b5954, 0.84, 0.4));
  bolt.box(0.036, 0.054, 0.14, 0.012, 0.043, 0.153, 0.004);
  bolt.pin(0.052, 0.053, 0.131, 0.0105, 0.042, "x", 16);
  bolt.pin(0.073, 0.053, 0.131, 0.014, 0.017, "x", 24);
  bolt.finish();
  receiver.add(action);
}

// The graphics are on the metal itself, so the printed scale, its white
// index mark and the serrated grip all rotate with one another.
function calibration() {
  const c = document.createElement("canvas");
  c.width = 1536;
  c.height = 192;
  const g = c.getContext("2d");
  let seed = 684;
  const noise = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  g.fillStyle = "#363633";
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = "center";
  g.font = "bold 36px Arial, sans-serif";
  const labels = [
    "2",
    "3",
    "4",
    "5",
    "6",
    "8",
    "10",
    "12",
    "15",
    "20",
    "25",
    "30",
    "50",
    "80",
    "∞",
    "1",
  ];
  // Repeat the first engraving at the wrap seam. Each end of the
  // canvas contributes half the glyph and half the major graduation.
  for (let j = 0; j <= 128; j++) {
    const x = j * 12;
    g.fillStyle = j % 8 === 0 ? "#efeada" : "#c2beac";
    g.fillRect(
      x - 1,
      151,
      j % 8 === 0 ? 4 : 2,
      j % 8 === 0 ? 36 : j % 4 === 0 ? 25 : 13,
    );
    if (j % 8 === 0) {
      g.save();
      g.translate(x, 124);
      g.rotate(-Math.PI * 0.5);
      g.fillText(labels[(j / 8) % labels.length], 0, 11);
      g.restore();
    }
  }
  // Milling cuts and worn ridges. Reuse the height texture as a bump map.
  const h = document.createElement("canvas");
  h.width = c.width;
  h.height = c.height;
  const p = h.getContext("2d");
  p.fillStyle = "#888";
  p.fillRect(0, 0, h.width, h.height);
  for (let i = 0; i < 96; i++) {
    const x = i * 16;
    g.fillStyle = "#222322";
    g.fillRect(x, 5, 6, 87);
    g.fillStyle = "#535149";
    g.fillRect(x + 6, 5, 1.8, 87);
    p.fillStyle = "#181818";
    p.fillRect(x, 7, 5, 81);
    p.fillStyle = "#414141";
    p.fillRect(x + 5, 7, 2, 81);
  }
  for (let i = 0; i < 17000; i++) {
    g.fillStyle = noise() < 0.65 ? "#100a0650" : "#d0cdc059";
    const x = noise() * c.width,
      y = noise() * c.height;
    g.fillRect(x, y, noise() ** 8 * 12 + 0.7, noise() * 1.9);
  }
  const map = new T.CanvasTexture(c),
    bumpMap = new T.CanvasTexture(h);
  for (const m of [map, bumpMap]) {
    m.wrapS = T.RepeatWrapping;
    m.anisotropy = 8;
  }
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({
    name: "Etched range scale",
    map,
    bumpMap,
    bumpScale: 0.00125,
    roughness: 0.43,
    metalness: 0.38,
  });
}

export function coatedLens(parent, x, y, z, r, front) {
  // The curved surface sweeps the reflected map across the glass as the
  // gun turns. The magnified field and reticle are applied in eyepiece.js.
  const cap = new T.RingGeometry(0, r, 64, 10);
  const { position, normal } = cap.attributes;
  const radius = r * 2.37,
    rim = Math.sqrt(radius * radius - r * r);
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i),
      v = position.getY(i);
    const depth = Math.sqrt(radius * radius - u * u - v * v);
    position.setZ(i, depth - rim);
    normal.setXYZ(i, u / radius, v / radius, depth / radius);
  }
  const mat = new T.MeshStandardMaterial({
    name: front ? "Coated objective" : "Coated ocular",
    color: 0x0a1012,
    metalness: 0.1,
    roughness: 0.085,
  });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, equipmentLight);
    const varyings = "varying vec2 pupil; varying vec2 eyeRay;\n";
    s.vertexShader =
      varyings +
      s.vertexShader.replace(
        "#include <project_vertex>",
        `
      #include <project_vertex>
      pupil=uv*2.-1.;
      vec3 eye=normalize(-modelViewMatrix[3].xyz);
      eyeRay=vec2(dot(eye,normalize(modelViewMatrix[0].xyz)),dot(eye,normalize(modelViewMatrix[1].xyz)));
      `,
      );
    s.fragmentShader =
      opticReflection + varyings +
      s.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      float r2=dot(pupil,pupil);
      vec3 sight=normalize(vViewPosition);
      float incidence=clamp(dot(normal,sight),0.,1.);
      // A deeper, nearly black optical path closes down off-axis. The
      // rear baffle and secondary surface shift in opposite directions.
      vec2 baffle=pupil-1.77*eyeRay;
      float aperture=1.-smoothstep(.6,.99,dot(baffle,baffle));
      vec2 ghost=pupil+1.71*eyeRay;
      float inner=dot(ghost,ghost);
      vec3 scene=reflectedMap(-sight,normal,.55);
      scene=scene/(.42+.37*scene);
      // Angle-dependent residual of the anti-reflection coating, with
      // a warm, narrower return from the second piece of glass.
      vec3 film=mix(vec3(.24,.56,.63),vec3(.55,.28,.59),
        smoothstep(.032,.39,1.-incidence));
      float fresnel=.103+.34*pow(1.-incidence,3.);
      vec3 specular=film*scene*fresnel;
      float streak=exp(-abs(inner-.94)*28.)*smoothstep(.1,.43,ghost.y);
      vec3 rear=vec3(1.,.51,.19)*(.026*streak+.015*exp(-6.3*inner));
      vec3 transmission=mix(vec3(.003,.004,.006), vec3(.009,.028,.034),aperture);
      transmission+=.0008*vec3(.32,.5,.55)*cos(77.*length(baffle))*(1.-aperture);
      outgoingLight=(specular+rear+transmission+reflectedLight.directSpecular*.3)
        *(1.-.86*smoothstep(.71,.99,r2));
      #include <opaque_fragment>
      `,
      );
  };
  const glass = new T.Mesh(cap, mat);
  glass.name = front ? "Objective lens" : "Ocular lens";
  glass.position.set(x, y, z);
  if (front) glass.rotation.y = Math.PI;
  parent.add(glass);
  return glass;
}

// The close camera can resolve the machining on the ocular. The field
// models retain the lighter silhouette. All parts move with their mounts.
export function scopeHardware(receiver, collar) {
  const edge = surface(0x929087, 0.79, 0.37),
    enamel = surface(0xd2c7a2, 0.18, 0.52),
    alloy = gunmetal(0x949087, 0.53, 0.42, 0.37),
    dark = gunmetal(0x605e58, 0.36, 0.51, 0.42);
  const control = new T.Group();
  control.name = "Illumination control";
  control.position.set(0.001, opticY, 0.37);
  // Keep the windage side clear of the support glove's sweep as the
  // left hand wraps over the focus collar and comes back off it.
  control.rotation.z = Math.PI - 0.16;
  receiver.add(control);
  const body = details(control, "Spindle and cap", dark),
    rim = details(control, "Burnished steps", edge),
    wheel = details(control, "Dial fluting", alloy),
    paint = details(control, "Setting witness", enamel);
  const turn = (part, x, r, d, n = 56) => part.pin(-x, 0, 0, r, d, "x", n);
  // Nested lands step out from the fixed tube. The thin witness line
  // ends on the number band, directly opposite the luminous index.
  turn(body, 0.051, 0.023, 0.04);
  turn(body, 0.072, 0.028, 0.012);
  turn(rim, 0.077, 0.0284, 0.002);
  turn(body, 0.083, 0.027, 0.014);
  turn(rim, 0.086, 0.0276, 0.0015);
  turn(wheel, 0.092, 0.03, 0.008);
  turn(body, 0.108, 0.031, 0.029);
  turn(wheel, 0.119, 0.032, 0.011);
  turn(rim, 0.124, 0.031, 0.001);
  turn(body, 0.126, 0.0285, 0.004);
  turn(rim, 0.1273, 0.026, 0.002);
  turn(body, 0.128, 0.024, 0.002);
  for (let i = 0; i < 42; i++) {
    const a = (2 * Math.PI * i) / 42;
    const c = Math.cos(a),
      s = Math.sin(a);
    wheel.pin(-0.118, 0.0316 * s, 0.0316 * c, 0.00175, 0.0115, "x", 8);
    if (!(i % 3))
      rim.pin(-0.092, 0.0298 * s, 0.0298 * c, 0.00069, 0.004, "x", 6);
  }
  paint.box(-0.082, 0, 0.0275, 0.009, 0.0018, 0.001, 0.0002);
  const scale = new T.CylinderGeometry(0.0311, 0.0311, 0.016, 64, 1, true);
  scale.rotateZ(Math.PI / 2);
  const numbers = new T.Mesh(scale, calibration());
  numbers.name = "Graduations";
  numbers.position.x = -0.103;
  control.add(numbers);
  for (const a of [body, wheel, paint, rim]) a.finish();

  const tab = new T.Group();
  tab.name = "Focus lever";
  tab.rotation.z = -1.05;
  collar.add(tab);
  const latch = details(tab, "Thumb ledge", dark),
    inset = details(tab, "Lever hardware", edge);
  latch.box(0, 0.053, 0.428, 0.035, 0.021, 0.036, 0.006);
  latch.box(0, 0.065, 0.428, 0.022, 0.026, 0.028, 0.004);
  latch.box(0, 0.081, 0.428, 0.028, 0.013, 0.032, 0.004);
  for (let i = 0; i < 6; i++)
    inset.pin(0, 0.087, 0.418 + 0.004 * i, 0.001, 0.021, "x", 8);
  inset.pin(0, 0.057, 0.446, 0.0043, 0.0015, "z", 16);
  latch.pin(0, 0.057, 0.447, 0.0021, 0.001, "z", 6);
  latch.finish();
  inset.finish();
}

function fittedEyepiece(gun, markings) {
  const shell = gunmetal(0x686966, 0.55, 0.5),
    rubber = gunmetal(0x6a6b69, 0.18, 0.6, 0.48),
    rim = gunmetal(0xb7b2aa, 0.84, 0.32, 0.54);
  const pivot = new T.Group();
  pivot.name = "FocusCollar";
  pivot.position.set(0.001, opticY, 0);
  gun.add(pivot);
  // Turn profiles about the optical axis. Keep the rear glass recessed
  // inside the blackened lip so it picks up contact shadows at grazing angles.
  function turn(name, profile, m, parent = gun) {
    const geometry = new T.LatheGeometry(
      profile.map(([r, z]) => new T.Vector2(r, z)),
      64,
    );
    if (m.normalMap) {
      // LatheGeometry allocates equal UV space to every pair of rings.
      // Use distance down the profile to stop grain stretching on flats.
      const uv = geometry.attributes.uv;
      const path = [0];
      for (let j = 1; j < profile.length; j++)
        path[j] =
          path[j - 1] +
          Math.hypot(
            profile[j][0] - profile[j - 1][0],
            profile[j][1] - profile[j - 1][1],
          );
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, uv.getX(i) * 2, path[i % profile.length] * 6.5);
    }
    geometry.rotateX(Math.PI / 2);
    const mesh = new T.Mesh(geometry, m);
    if (parent === gun) mesh.position.set(0.001, opticY, 0);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  }
  turn(
    "Diopter tube",
    [
      [0.027, 0.276],
      [0.029, 0.277],
      [0.029, 0.316],
      [0.04, 0.321],
      [0.041, 0.325],
      [0.041, 0.337],
      [0.049, 0.351],
      [0.049, 0.398],
      [0.047, 0.401],
      [0.047, 0.45],
      [0.05, 0.452],
      [0.05, 0.485],
      [0.048, 0.491],
      [0.042, 0.491],
      [0.042, 0.462],
    ],
    shell,
  );
  const band = turn(
    "Scale",
    [
      [0.049, 0.397],
      [0.0505, 0.399],
      [0.0505, 0.446],
      [0.049, 0.449],
    ],
    markings(),
    pivot,
  );
  // All the graduations belong on the straight barrel. The lathe
  // otherwise squeezes a third of the engraving onto each narrow bevel.
  const uv = band.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, i % 4 < 2 ? 0 : 1);
  turn(
    "Rubber bell",
    [
      [0.049, 0.459],
      [0.051, 0.462],
      [0.051, 0.473],
      [0.0503, 0.474],
      [0.0503, 0.476],
      [0.051, 0.477],
      [0.051, 0.495],
      [0.0507, 0.496],
      [0.0498, 0.4968],
      [0.0494, 0.497],
      [0.0482, 0.497],
      [0.0478, 0.4967],
      [0.0478, 0.4958],
      [0.047, 0.4958],
      [0.0468, 0.4966],
      [0.0462, 0.4972],
      [0.0457, 0.4974],
      [0.0454, 0.497],
      [0.0454, 0.493],
      [0.0448, 0.489],
    ],
    rubber,
  );
  turn(
    "Turned lip",
    [
      [0.0457, 0.492],
      [0.0455, 0.4966],
      [0.0451, 0.4974],
      [0.0449, 0.4974],
      [0.0446, 0.497],
      [0.0446, 0.496],
      [0.0438, 0.4949],
      [0.0438, 0.492],
    ],
    rim,
  );
  turn(
    "Diopter stop",
    [
      [0.048, 0.391],
      [0.0498, 0.393],
      [0.0498, 0.3945],
      [0.048, 0.396],
    ],
    rim,
  );
  const mark = new T.Mesh(
    new T.BoxGeometry(0.0025, 0.001, 0.009),
    new T.MeshStandardMaterial({ color: 0xefe9ca, roughness: 0.66 }),
  );
  mark.position.set(0.001, opticY + 0.049, 0.387);
  gun.add(mark);
  coatedLens(gun, 0.001, opticY, 0.494, ocularRadius, false);
  coatedLens(gun, 0.0006, opticY, -0.1655, 0.03, true);
}

// The compact sidearm originally supplied only the visible floor plate.
// Model the tube, feed lips, and follower exposed during a magazine change.
export function detailSidearm(rig) {
  const mag = rig.getObjectByName("Magazine");
  const shell = details(mag, "Magazine body", surface(0x4c4a49, 0.84, 0.4));
  shell.box(0, 0.097, -0.006, 0.032, 0.189, 0.065, 0.005, -0.065);
  for (const s of [-1, 1])
    shell.box(s * 0.014, 0.194, -0.011, 0.003, 0.022, 0.048, 0.001, -0.07);
  shell.finish();
  const top = details(mag, "Follower", surface(0x272927, 0.22, 0.61));
  top.box(0, 0.193, -0.014, 0.028, 0.012, 0.056, 0.003, -0.1);
  top.finish();
}

// Local magazine origins differ. The two pistols also have a rake built
// into the original mesh, unlike the long gun magazines.
export function magazineRound(mag, kit) {
  const [radius, length, y, z, rake] = {
    vss: [0.0118, 0.104, -0.007, 0.014, 0.206],
    scarl: [0.0097, 0.117, -0.002, 0.013, -0.086],
    mp5a5: [0.011, 0.076, -0.008, 0.044, -0.277],
    kestrel: [0.0107, 0.053, 0.202, -0.013, -0.07],
    onyx: [0.0108, 0.053, 0.001, -0.029, 0.058],
  }[kit.art];
  const shape = [
    [0, 0],
    [0.97, 0],
    [1, 0.018],
    [1, 0.057],
    [0.85, 0.057],
    [0.85, 0.092],
    [1, 0.092],
    [0.967, 0.663],
    [0.802, 0.72],
    [0.802, 0.788],
    [0.773, 0.79],
    [0.728, 0.852],
    [0.586, 0.908],
    [0.371, 0.962],
    [0.164, 0.994],
    [0, 1],
  ];
  const g = new T.LatheGeometry(
    shape.map(([r, a]) => new T.Vector2(radius * r, length * (a - 0.5))),
    18,
  );
  const color = new T.Color(),
    colors = [];
  for (let i = 0; i < g.attributes.position.count; i++) {
    const h = g.attributes.position.getY(i) / length;
    color.set(h > 0.291 ? 0xba6c46 : h < -0.49 ? 0xaa8e56 : 0xe9bc6a);
    colors.push(color.r, color.g, color.b);
  }
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const top = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.78,
      roughness: 0.27,
    }),
  );
  top.name = "Top cartridge";
  top.rotation.x = -Math.PI * 0.5 + rake;
  top.position.set(0, y, z);
  top.visible = false;
  mag.add(top);
  if (kit.art !== "kestrel") {
    const lips = details(mag, "Magazine lips", surface(0x484742, 0.78, 0.39));
    for (const s of [-1, 1]) {
      lips.box(
        s * (radius + 0.001),
        y - 0.004,
        z + length * 0.18,
        0.0038,
        0.017,
        length * 0.52,
        0.0016,
        rake,
      );
    }
    lips.box(0, y - 0.012, z, radius * 2, 0.011, length, 0.002, rake);
    lips.finish();
  }
  return top;
}

// Turned cases use the same local origin whether held, fed or ejected.
// The grooves, primer and dark open mouth share one metallic draw.
function brass(profile, segments = 20) {
  const geo = new T.LatheGeometry(
    profile.map(([r, y]) => new T.Vector2(r, y)),
    segments,
  );
  const tints = new Float32Array(geo.attributes.position.count * 3),
    tint = new T.Color();
  for (let i = 0; i < geo.attributes.position.count; i++)
    tint.set(profile[i % profile.length][2] ?? 0xe8b461).toArray(tints, i * 3);
  geo.setAttribute("color", new T.BufferAttribute(tints, 3));
  return new T.Mesh(
    geo,
    new T.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.8,
      roughness: 0.31,
    }),
  );
}

export function ejectedCase(kit) {
  if (kit.art === "shotgun") return shell(true);
  const short = kit.sidearm || kit.art === "mp5a5";
  const height = short ? 0.04 : kit.scoped ? 0.078 : 0.091,
    r = kit.scoped ? 0.0117 : 0.0094;
  const tip = short ? 0.957 : 0.749;
  const profile = [
    [0, 0, 0x563623],
    [0.29, -0.001, 0xb99865],
    [0.38, 0, 0x795028],
    [0.89, 0],
    [1, 0.009],
    [1, 0.062],
    [0.843, 0.067, 0x8c672a],
    [0.843, 0.099, 0xba8745],
    [1, 0.115, 0xc8924d],
    [0.957, 0.743, 0xc18d48],
    [tip, 0.803, short ? 0xbb8b47 : 0x997044],
    [tip, 0.974, 0xb77d3f],
    [tip, 0.992, 0x7d5935],
    [tip - 0.036, 1],
    [tip - 0.13, 0.995, 0xaf7a39],
    [tip - 0.134, 0.931, 0x211409],
    [0, 0.8, 0x110b08],
  ];
  return brass(
    profile.map(([x, y, c]) => [x * r, (y - 0.5) * height, c]),
    14,
  );
}

let hullMap;
function cartridgePrint() {
  if (hullMap) return hullMap;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const pen = c.getContext("2d");
  pen.fillStyle = "#a71b0d";
  pen.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 4) {
    pen.fillStyle = "#44070761";
    pen.fillRect(x, 0, 1, 256);
    pen.fillStyle = "#ffd2b226";
    pen.fillRect(x + 1, 0, 1, 256);
  }
  pen.fillStyle = "#270f0bef";
  pen.textAlign = "center";
  for (const x of [64, 192]) {
    pen.fillRect(x - 48, 48, 96, 4);
    pen.fillRect(x - 48, 187, 96, 5);
    pen.font = "900 64px sans-serif";
    pen.fillText("12", x, 114);
    pen.font = "bold 24px sans-serif";
    pen.fillText("00   BK", x, 146);
    pen.font = "bold 15px monospace";
    pen.fillText("RIDGE • 07", x, 174);
  }
  hullMap = new T.CanvasTexture(c);
  hullMap.colorSpace = T.SRGBColorSpace;
  hullMap.anisotropy = 4;
  return hullMap;
}

export function shell(spent = false) {
  const unit = new T.Group();
  unit.name = spent ? "Empty hull" : "Buckshot";
  const base = brass(
    [
      [0, -0.078, spent ? 0x503515 : 0xc9a277],
      [0.0047, -0.0782, 0xd4b68f],
      [0.006, -0.0783, 0xba9457],
      [0.0069, -0.0776, 0x51341d],
      [0.0074, -0.0777, 0x69441c],
      [0.0081, -0.0784],
      [0.022, -0.0784],
      [0.0236, -0.077],
      [0.0236, -0.074],
      [0.0214, -0.0725, 0xab8449],
      [0.0216, -0.071],
      [0.0216, -0.046],
      [0.0214, -0.0435],
      [0.0206, -0.043],
      [0.019, -0.044],
    ],
    24,
  );
  const profile = spent
    ? [
        [0.0208, -0.045],
        [0.0208, 0.063],
        [0.0217, 0.079],
        [0.0198, 0.0791],
        [0.0188, 0.06],
        [0.0184, -0.035],
        [0, -0.035],
      ]
    : [
        [0.0208, -0.045],
        [0.0208, 0.066],
        [0.0202, 0.07],
        [0.0188, 0.0713],
        [0.0178, 0.0706],
        [0.0166, 0.069],
        [0.011, 0.068],
        [0.003, 0.067],
        [0, 0.066],
      ];
  const hull = new T.LatheGeometry(
    profile.map(([r, y]) => new T.Vector2(r, y)),
    32,
  );
  const { position, uv } = hull.attributes;
  const colors = [];
  for (let i = 0; i < position.count; i++) {
    const layer = i % profile.length,
      fold = Math.floor(i / profile.length) % 4 === 2;
    // Eight folded crimps. The open case retains a flared, scorched lip.
    const tip = layer >= 5 && !spent;
    const shade = spent
      ? layer >= 3
        ? 0.022
        : layer > 1
          ? 0.37
          : 0.72
      : tip
        ? fold
          ? 0.35
          : 0.89
        : 1;
    colors.push(shade, shade, shade);
    if (tip && fold) position.setY(i, position.getY(i) - 0.0018);
    uv.setY(i, Math.min(1, (position.getY(i) + 0.045) / 0.113));
  }
  hull.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  hull.computeVertexNormals();
  const plastic = new T.MeshStandardMaterial({
    map: cartridgePrint(),
    vertexColors: true,
    roughness: 0.43,
  });
  unit.add(base, new T.Mesh(hull, plastic));
  unit.rotation.x = -Math.PI * 0.5;
  return unit;
}
