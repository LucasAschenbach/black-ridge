import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { besideApronCover } from "../service-cover.js";
import { gravelMaterial } from "../materials/ground-relief.js";
import { settleGrit } from "../materials/floor-paint.js";
import { wetness } from "../materials/wetness.js";

export function litter(world, surface) {
  let seed = 803177;
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const turn = () => random() * Math.PI * 2;
  const pick = (values) => values[Math.floor(random() * values.length)];
  const drifts = [],
    tins = [],
    stones = [],
    contacts = [];
  const color = new T.Color();
  const floor = (x, z) =>
    Math.abs(x + 13) < 6 && Math.abs(z - 3) < 6.5 ? 0.0355 : 0;
  const shadow = (x, y, z, w, d, a) =>
    contacts.push([x, y + 0.001, z, w, 0.01, d, a, 0xffffff]);
  function scatter(x, z, w, h, d, angle) {
    const tint = pick([
      0x504b44, 0x756e62, 0x454240, 0x5b5144, 0x756d61, 0x724d37, 0x7b7569,
      0x46443e,
    ]);
    const [px, pz] = besideApronCover(x, z, Math.hypot(w, d) * 0.54);
    const y = floor(px, pz);
    const damp = 1 - 0.38 * wetness(px, pz);
    stones.push([px, y + h * 0.22, pz, w, h, d, angle, color.set(tint).multiplyScalar(damp).getHex()]);
    if (w > 0.028) shadow(px, y, pz, w * 1.72, d * 1.78, angle);
  }

  // Dented drink tins rolled onto their sides. The profile includes a
  // recessed lid, rolled seams, printed band and bare aluminium shoulders.
  function tin(x, y, z, a) {
    const ink = pick([0x9e311b, 0xc48623, 0x1c5351]);
    const profile = [
      [0, 0],
      [0.028, 0],
      [0.031, 0.004],
      [0.03, 0.008],
      [0.034, 0.012],
      [0.034, 0.03],
      [0.034, 0.036],
      [0.034, 0.082],
      [0.034, 0.098],
      [0.034, 0.113],
      [0.028, 0.121],
      [0.03, 0.124],
      [0.03, 0.126],
      [0.027, 0.126],
      [0.026, 0.122],
      [0, 0.122],
    ];
    const g = new T.LatheGeometry(
      profile.map(([r, t]) => new T.Vector2(r, t - 0.063)),
      18,
    );
    const p = g.attributes.position,
      cols = [];
    for (let i = 0; i < p.count; i++) {
      const j = i % profile.length;
      const dent =
        Math.max(0, Math.cos(p.getZ(i) * 45)) *
        Math.max(0, 1 - Math.abs(p.getY(i)) * 24);
      p.setX(i, p.getX(i) * (1 - 0.61 * dent));
      color.set(
        [4, 5, 8, 9].includes(j) ? ink : j === 14 ? 0x393b38 : 0xb9b8ae,
      );
      cols.push(color.r, color.g, color.b);
    }
    g.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    g.rotateZ(Math.PI / 2)
      .rotateY(a)
      .translate(x, y + 0.033, z);
    tins.push(g);
    shadow(x, y, z, 0.205, 0.116, a);
  }

  // Sheltered lee sides of barriers, drains, open loading bays and pallets.
  // Each drift falls off sharply at its core with a tail of isolated shards.
  for (const [cx, cz, rx, rz, leaves] of [
    [-2.17, 14.69, 1.74, 0.69, 7],
    [-3.8, 12.74, 2, 0.45, 5],
    [1.6, 13.4, 1.02, 1.38, 3],
    [3.7, 15.74, 1.8, 0.51, 1],
    [-0.23, 11.02, 1, 0.55, 0],
    [-5.9, 15.93, 1.23, 0.6, 4],
    [-7.96, 10.19, 2.3, 0.54, 3],
    [-13.96, 8.69, 1.82, 0.48, 10],
    [-10.86, 5.85, 0.76, 1.72, 3],
    [-13.73, 2.1, 2.2, 0.95, 8],
    [-16.03, 4.8, 0.54, 2.5, 4],
    [-8.11, 0.11, 0.65, 1.52, 5],
    [-10.39, -2.51, 2, 0.44, 6],
    [-5.55, 3.92, 1.29, 0.71, 2],
    [4.85, 3.78, 2.33, 0.53, 3],
    [-2.6, -3.3, 1.83, 0.46, 2],
    [2.42, -10.47, 0.57, 1.65, 4],
    [6.09, 10.86, 0.49, 1.91, 1],
    [13.7, -1.97, 2.41, 0.49, 5],
    [8.57, -4.13, 1.18, 0.72, 1],
    [10.24, -6.23, 2.45, 0.55, 3],
    [15.88, -10.55, 0.63, 1.75, 1],
    [-18.4, 14.93, 1.01, 2.1, 6],
    [-24, 6.87, 1.74, 0.55, 1],
    [-28.63, 5.61, 1.79, 0.64, 2],
    [14.5, 14.3, 1.56, 0.77, 2],
    [5.7, -11.3, 1.98, 0.47, 1],
    [-2.54, 15.98, 1.56, 0.54, 6],
    [-1.47, 13.36, 1.38, 0.44, 4],
    [-14.87, 3.56, 1.92, 1.38, 6],
    [-11.81, 4.33, 1.34, 1.2, 3],
    [-12.99, -2.74, 1.05, 0.34, 6],
    [11.67, -8.04, 0.96, 0.39, 6],
    [8.52, -8.12, 0.78, 0.26, 5],
    [16.69, -9.96, 0.56, 1.07, 6],
    [16.61, -3.83, 0.41, 0.83, 4],
    [14.86, -11.73, 0.68, 0.44, 3],
    [-26.6, -12.1, 2.4, 0.31, 4],
    [-22.9, 11.31, 1.61, 0.39, 3],
    [-30.3, 1.03, 1.28, 2.22, 5],
    [-8.35, -14.06, 1.36, 0.35, 6],
    [-2.67, -14.14, 0.91, 0.48, 5],
    [20.1, 12.76, 0.39, 2.74, 2],
    [25.44, -7.42, 0.39, 2.71, 2],
    [21.37, -17.12, 1.37, 0.39, 4],
  ]) {
    const a = turn();
    for (let i = 0; i < 95 + leaves * 4; i++) {
      const r = 0.08 + random() ** 1.8,
        t = turn();
      const x = cx + rx * r * Math.cos(t),
        z = cz + rz * r * Math.sin(t);
      const y = floor(x, z);
      if (Math.abs(x + 7) < 0.16 || (Math.abs(z - 9.5) < 0.17 && x < -7))
        continue;
      if (i === 0 && random() < 0.58) {
        tin(x, y, z, t);
        continue;
      }
      if (i < leaves * 4) {
        const length = (0.041 + 0.118 * random() ** 1.5) * (y > 0 ? 0.64 : 1);
        const wind = a + random() * 3.2;
        drifts.push([x, y + 0.002, z, wind, length]);
        if (length > 0.075)
          shadow(
            x + Math.cos(wind) * length * 0.41,
            y,
            z + Math.sin(wind) * length * 0.41,
            length * 1.07,
            length * 1.31,
            wind,
          );
        continue;
      }
      const w = 0.008 + 0.157 * random() ** 4 * (1.05 - 0.53 * r);
      const h = w * (0.12 + random() * 0.39),
        d = w * (0.35 + random() * 0.65);
      scatter(x, z, w, h, d, t);
    }
  }

  // Isolated chips in the traffic lanes use the same material, contact
  // and distance culling as the clusters at the edges of the yard.
  for (let i = 0; i < 600; i++) {
    const x = random() * 40 - 20, z = random() * 45 - 22;
    if (Math.abs(x) < 3 && random() < 0.8) continue;
    const w = 0.014 + random() ** 2 * 0.078;
    scatter(x, z, w, w * (0.13 + random() * 0.22), w * (0.4 + random() * 0.53), turn());
  }

  settleGrit(stones);
  function add(mesh, name) {
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.userData.stationDetail = true;
    world.add(mesh);
  }
  function batch(parts, material, name) {
    const mesh = new T.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = true;
    add(mesh, name);
  }
  batch(
    tins,
    new T.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.64,
      roughness: 0.37,
    }),
    "Discarded tins",
  );
  function instances(geo, mat, rows, name) {
    const mesh = new T.InstancedMesh(geo, mat, rows.length);
    if (geo === chip) mesh.userData.chipDetail = true;
    const obj = new T.Object3D();
    rows.forEach(([x, y, z, w, h, d, a, tint], i) => {
      obj.position.set(x, y, z);
      obj.scale.set(w, h, d);
      obj.rotation.y = a;
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
      if (tint !== 0xffffff) mesh.setColorAt(i, color.set(tint));
    });
    add(mesh, name);
  }
  const chip = new T.DodecahedronGeometry(0.5);
  const p = chip.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const s =
      0.94 + 0.23 * Math.sin(p.getX(i) * 15 + p.getY(i) * 12 + p.getZ(i) * 5);
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  chip.computeVertexNormals();
  // Keep the fractured planes but soften the worn edges. Blend only the
  // close mesh. The distant instances already occupy just a few pixels.
  const n = chip.attributes.normal;
  const radial = new T.Vector3(), face = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    radial.fromBufferAttribute(p, i).normalize();
    face.fromBufferAttribute(n, i).lerp(radial, 0.39).normalize();
    n.setXYZ(i, face.x, face.y, face.z);
  }
  instances(
    chip,
    gravelMaterial(surface),
    stones,
    "Broken screed",
  );
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const c = canvas.getContext("2d"),
    grad = c.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, "#040608cc");
  grad.addColorStop(0.43, "#04060881");
  grad.addColorStop(1, "#04060800");
  c.fillStyle = grad;
  c.fillRect(0, 0, 64, 64);
  instances(
    new T.PlaneGeometry().rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    contacts,
    "Litter contact shade",
  );
  return drifts;
}
