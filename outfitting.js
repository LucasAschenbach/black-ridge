import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const fabric = new T.TextureLoader().load("/assets/rough_linen_diff.jpg");
fabric.wrapS = fabric.wrapT = T.RepeatWrapping;
fabric.repeat.set(13, 13);
fabric.anisotropy = 4;
const weave = new T.TextureLoader().load("/assets/rough_linen_nor_gl.jpg");
weave.wrapS = weave.wrapT = T.RepeatWrapping;
weave.repeat.set(6, 6);
weave.anisotropy = 4;
const palettes = [
  [0xb3aba0, 0xad9f84, 0x726d57],
  [0x799798, 0x647577, 0x596361],
  [0x899175, 0x706d58, 0x5d624f],
  [0x444c4f, 0x373d40, 0x4a5353],
];
// Build the headgear in the suit's head space once, then share geometry.
const variants = new Map();
function headgear(id) {
  if (variants.has(id)) return variants.get(id);
  const kit = new T.Group(),
    batches = new Map();
  const shell = new T.MeshStandardMaterial({
    color: id === 2 ? 0x61664c : 0x333d40,
    roughness: 0.78,
    normalMap: weave,
    normalScale: new T.Vector2(0.29, 0.29),
  });
  const trim = new T.MeshStandardMaterial({
    color: 0x171d20,
    roughness: 0.61,
    metalness: 0.21,
  });
  const lens = new T.MeshPhysicalMaterial({
    color: id === 1 ? 0x10282c : 0x452312,
    metalness: 0.45,
    roughness: 0.19,
    clearcoat: 1,
    clearcoatRoughness: 0.09,
    envMapIntensity: 1.48,
  });
  const hardware = new T.MeshStandardMaterial({
    color: 0x777a70,
    metalness: 0.65,
    roughness: 0.42,
  });
  function part(mat, geom, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    g.applyMatrix4(
      new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz)),
    ).translate(x, y, z);
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(g);
  }
  function box(mat, w, h, d, r, ...at) {
    part(mat, new RoundedBoxGeometry(w, h, d, 2, r), ...at);
  }
  if (id === 1 || id === 3) {
    // Padded shell, rim, top reinforcement and small recessed fasteners.
    for (const [m, radius, h, angle] of [
      [shell, 0.133, 0.139, 1.51],
      [trim, 0.134, 0.133, 1.58],
    ]) {
      const dome = new T.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, angle);
      dome.scale(radius, 0.132, radius * 1.19);
      part(m, dome, 0, h, -0.003, 0.08);
    }
    box(trim, 0.062, 0.065, 0.019, 0.008, 0, 0.18, 0.15, -0.36);
    box(shell, 0.045, 0.052, 0.02, 0.005, 0, 0.182, 0.16, -0.36);
    box(trim, 0.028, 0.019, 0.013, 0.002, 0, 0.185, 0.171, -0.36);
    for (const s of [-1, 1]) {
      box(
        trim,
        0.016,
        0.033,
        0.121,
        0.007,
        s * 0.119,
        0.158,
        0.009,
        0.09,
        s * 0.04,
      );
      for (let j = 0; j < 6; j++)
        box(
          shell,
          0.015,
          0.024,
          0.009,
          0.002,
          s * 0.128,
          0.161,
          0.062 - j * 0.021,
          0.09,
        );
      for (const z of [-0.067, 0.085])
        part(hardware, new T.SphereGeometry(0.005, 8, 6), s * 0.122, 0.163, z);
      box(
        shell,
        0.038,
        0.011,
        0.098,
        0.005,
        s * 0.042,
        0.257,
        -0.007,
        0,
        0,
        -s * 0.38,
      );
    }
  }
  if (id !== 0) {
    for (const s of [-1, 1]) {
      // Curved wraparound lenses taper at the temples and sit inside a soft seal.
      for (const [m, w, h, depth] of [
        [trim, 0.051, 0.031, 0.128],
        [lens, 0.046, 0.026, 0.137],
      ]) {
        const g = new T.SphereGeometry(1, 28, 16),
          p = g.attributes.position;
        for (let j = 0; j < p.count; j++) {
          const u = p.getX(j),
            v = p.getY(j);
          const px = Math.sign(u) * Math.abs(u) ** 0.69,
            py = Math.sign(v) * Math.abs(v) ** 0.77;
          p.setXYZ(
            j,
            px * w,
            py * h * (1 - 0.15 * s * px) + 0.003 * s * px,
            p.getZ(j) * 0.014 - px * px * 0.009,
          );
        }
        g.computeVertexNormals();
        part(m, g, s * 0.048, 0.107, depth, 0.025, s * 0.32);
      }
      box(
        trim,
        0.022,
        0.032,
        0.115,
        0.006,
        s * 0.102,
        0.111,
        0.063,
        0,
        -s * 0.16,
      );
      box(
        hardware,
        0.012,
        0.021,
        0.026,
        0.003,
        s * 0.11,
        0.112,
        0.096,
        0,
        -s * 0.16,
      );
    }
    box(trim, 0.022, 0.017, 0.017, 0.007, 0, 0.117, 0.145);
  }
  if (id === 2 || id === 3) {
    // Curved cheek-to-cheek guard with a tapered chin and a recessed grille.
    // These parts follow the same head bone in portrait and game poses.
    function guard(m, y0, y1, depth, width) {
      const g = new T.PlaneGeometry(1, 1, 22, 5),
        v = g.attributes.position;
      for (let j = 0; j < v.count; j++) {
        const w = v.getY(j) + 0.5,
          u = v.getX(j) * 2;
        const a = u * width * (0.82 + 0.18 * w);
        v.setXYZ(
          j,
          0.112 * Math.sin(a),
          y0 + w * (y1 - y0) + 0.032 * u * u,
          0.013 +
            (0.127 + 0.02 * w) * Math.cos(a) +
            depth +
            0.012 * (1 - Math.abs(u)) * w,
        );
      }
      g.computeVertexNormals();
      part(m, g, 0, 0, 0);
    }
    guard(trim, -0.025, 0.078, 0.002, 1.43);
    guard(shell, -0.019, 0.067, 0.007, 1.31);
    if (id === 3) {
      box(trim, 0.075, 0.05, 0.024, 0.009, 0, 0.026, 0.162, -0.18);
      for (let i = 0; i < 5; i++)
        box(
          hardware,
          0.054 - i * 0.003,
          0.002,
          0.006,
          0.0007,
          0,
          0.011 + i * 0.007,
          0.174 + i * 0.0012,
          -0.18,
        );
      for (const s of [-1, 1]) {
        box(
          trim,
          0.036,
          0.047,
          0.021,
          0.007,
          s * 0.068,
          0.036,
          0.14,
          -0.12,
          s * 0.57,
        );
        part(
          hardware,
          new T.CylinderGeometry(0.013, 0.013, 0.012, 12),
          s * 0.072,
          0.036,
          0.151,
          Math.PI / 2,
          s * 0.6,
        );
      }
    }
  }
  for (const [mat, pieces] of batches) {
    const o = new T.Mesh(mergeGeometries(pieces), mat);
    o.castShadow = o.receiveShadow = true;
    kit.add(o);
  }
  variants.set(id, kit);
  return kit;
}
export function outfit(actor, index, portrait) {
  const id = portrait ? index : index % 4,
    colors = palettes[id];
  actor.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.name === "GreenCap" && (id === 1 || id === 3)) {
      o.visible = false;
      return;
    }
    if (/Mil_Suit_R5$|GreenCap|Puches|Pads|Plate|Headphones/.test(m.name)) {
      const channel = /Puches|Pads|Plate/.test(m.name)
        ? 1
        : /Cap|Headphones/.test(m.name)
          ? 2
          : 0;
      m.color.set(colors[channel]).multiplyScalar(portrait ? 1.31 : 1.05);
      if (!m.normalMap) {
        m.bumpMap = fabric;
        m.bumpScale = 0.0012;
      }
      m.roughness = Math.max(0.58, m.roughness);
    }
  });
  const kit = headgear(id).clone();
  kit.traverse((o) => {
    if (o.isMesh) o.material = o.material.clone();
  });
  actor.getObjectByName("mixamorigHead").add(kit);
}
