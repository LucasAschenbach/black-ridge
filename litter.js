import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { wetness } from "./wetness.js";

// The loading office's flood-damaged records. Keep the printed side visible
// even on the tiny torn fragments. Four forms share one mipmapped texture.
function waybills(random) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 768;
  const c = canvas.getContext("2d");
  for (let i = 0; i < 4; i++) {
    c.save();
    c.translate(256 * i, 0);
    c.scale(0.5, 1);
    c.beginPath();
    c.rect(0, 0, 512, 768);
    c.clip();
    const ink = ["#2a3944", "#3f3d30", "#962e1f", "#234455"][i];
    c.fillStyle = ["#eae5d3", "#d6b577", "#dfd7bf", "#abbdbe"][i];
    c.fillRect(0, 0, 512, 768);
    c.fillStyle = ink;
    c.fillRect(27, 31, 458, 66);
    c.fillStyle = "#ede5d6";
    c.font = "bold 36px sans-serif";
    c.fillText(
      ["BILL OF LADING", "TRANSFER  /  07", "DANGEROUS GOODS", "PORT OF ENTRY"][
        i
      ],
      44,
      77,
      415,
    );
    c.fillStyle = ink;
    c.font = "bold 18px monospace";
    c.fillText("B.R.  //  TERMINAL 07     REF  24-07" + i, 27, 131);
    for (let row = 0; row < 19; row++) {
      const y = 154 + row * 25;
      c.fillRect(27, y, 458, 1);
      for (const x of [27, 118, 354, 415, 484]) {
        c.fillRect(x, y, 1, 25);
        if (x === 484 || random() < 0.16) continue;
        const count = (x === 118 ? 6 : 1) + Math.floor(random() * 2);
        for (let b = 0; b < count; b++)
          c.fillRect(x + 7 + b * 26, y + 10, 10 + random() * 15, 5);
      }
    }
    for (let x = 32; x < 238; x += 6) c.fillRect(x, 674, 1 + random() * 4, 43);
    c.translate(371, 610);
    c.rotate(-0.35);
    c.strokeStyle = c.fillStyle = "#8b271eb0";
    c.lineWidth = 6;
    c.strokeRect(-96, -38, 192, 76);
    c.font = "bold 40px sans-serif";
    c.fillText(i === 2 ? "HOLD" : "RECEIVED", -85, 13, 170);
    c.restore();
  }
  for (let i = 0; i < 150; i++) {
    const x = random() * 1024,
      y = random() * 768,
      r = 10 + random() * 112;
    const stain = c.createRadialGradient(x, y, 0, x, y, r);
    stain.addColorStop(0, "#4e291542");
    stain.addColorStop(0.9, "#68442013");
    stain.addColorStop(1, "#55332000");
    c.fillStyle = stain;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 26000; i++) {
    c.fillStyle = i % 3 ? "#30211538" : "#fffbec40";
    c.fillRect(random() * 1024, random() * 768, random() * 2, random() * 5);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function litter(world) {
  let seed = 803177;
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const turn = () => random() * Math.PI * 2;
  const pick = (values) => values[Math.floor(random() * values.length)];
  const sheets = [],
    tins = [],
    stones = [],
    contacts = [];
  const color = new T.Color();
  const floor = (x, z) =>
    Math.abs(x + 13) < 6 && Math.abs(z - 3) < 6.5 ? 0.0355 : 0;
  const shadow = (x, y, z, w, d, a) =>
    contacts.push([x, y + 0.001, z, w, 0.01, d, a, 0xffffff]);

  function paper(x, y, z, a, small, page) {
    const g = new T.PlaneGeometry(1, 1, 8, 8);
    const { position: p, uv } = g.attributes;
    const form = page ?? Math.floor(4 * random());
    const w = small ? 0.068 + random() * 0.145 : 0.215 + random() * 0.11;
    const h = small ? w * (0.3 + random()) : w * 1.38;
    const curl = w * ((page === undefined ? 0.04 : 0.19) + random() * 0.17);
    const corner = random() > 0.5 ? 1 : 0;
    const full = !small && random() > 0.3;
    const tint =
      page === undefined ? 0.63 + random() * 0.46 - 0.17 * wetness(x, z) : 1.06;
    const colors = [];
    for (let i = 0; i < p.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i);
      const torn = (u === 1 || v === 1) && !full;
      const dx = torn ? random() * 0.106 : random() * 0.012;
      const dy = torn ? random() * 0.098 : random() * 0.012;
      const lift =
        curl * Math.pow(Math.abs(corner - u) * v, 4) +
        0.008 * Math.abs(Math.sin(5 * u + v * 3)) * v;
      p.setXYZ(
        i,
        w * (u - 0.5 - dx),
        h * (v - 0.5 - dy),
        lift + random() * 0.002,
      );
      uv.setXY(
        i,
        (form + 0.015 + u * (small ? 0.49 : 0.97)) / 4,
        0.01 + v * (small ? 0.37 : 0.98),
      );
      const b = tint * (0.73 + 0.27 * random()) * (u * v === 0 ? 0.75 : 1);
      colors.push(b, b, b);
    }
    g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    g.rotateX(-Math.PI / 2)
      .rotateY(a)
      .translate(x, y + 0.003 + random() * 0.002, z);
    sheets.push(g);
    shadow(x, y, z, w * 1.75, h * 1.68, a);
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
  for (const [cx, cz, rx, rz, forms] of [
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
    for (let i = 0; i < 95 + forms * 4; i++) {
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
      if (i < forms * 3) {
        paper(x, y, z, a + random() * 3, i >= forms);
        continue;
      }
      const w = 0.008 + 0.157 * random() ** 4 * (1.05 - 0.53 * r);
      const h = w * (0.12 + random() * 0.39),
        d = w * (0.35 + random() * 0.65);
      const tint = pick([
        0x504b44, 0x8d8372, 0x353331, 0x5b5144, 0x9d9079, 0x70442b, 0xbdb9a6,
        0x2d2b28,
      ]);
      stones.push([x, y + h * 0.22, z, w, h, d, t, tint]);
      if (w > 0.028) shadow(x, y, z, w * 1.83, d * 1.88, t);
    }
  }

  // A handful of larger waybills caught on the rim of the drain, and a
  // loose stack blown along the floor away from the cartons in Freight.
  for (const [x, z, a, page] of [
    [-1.2, 16.27, -0.42, 0],
    [-1.48, 16.14, 0.33, 1],
    [-0.86, 16.42, 1.19, 2],
    [-1.07, 15.88, 0.65, 1],
    [-0.52, 15.53, 2.78, 0],
    [-1.33, 15.64, 2.47, 2],
    [1.58, 14.21, 1.77, 1],
    [1.17, 14.34, 1.04, 0],
    [1.86, 14.08, -0.22, 2],
    [0.66, 13.8, 0.57, 1],
    [1.11, 13.99, 2.14, 3],
    [-14.42, 1.95, -0.22, 0],
    [-14.79, 1.88, 1.68, 1],
    [-14.44, 2.27, -0.45, 2],
    [-14.13, 2.54, 1.12, 0],
    [-13.72, 2.69, 2.56, 1],
    [-13.33, 2.74, 1.43, 2],
  ]) {
    paper(x, floor(x, z), z, a, false, page);
    for (let k = 0; k < 3; k++) {
      const angle = turn(),
        reach = 0.21 + random() * 0.37;
      paper(
        x + Math.cos(angle) * reach,
        floor(x, z),
        z + Math.sin(angle) * reach,
        turn(),
        true,
      );
    }
  }

  function add(mesh, name) {
    mesh.name = name;
    mesh.receiveShadow = true;
    world.add(mesh);
  }
  function batch(parts, material, name) {
    const mesh = new T.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = true;
    add(mesh, name);
  }
  batch(
    sheets,
    new T.MeshStandardMaterial({
      map: waybills(random),
      side: T.DoubleSide,
      vertexColors: true,
      roughness: 0.71,
    }),
    "Soaked waybills",
  );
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
  instances(
    chip,
    new T.MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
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
}
