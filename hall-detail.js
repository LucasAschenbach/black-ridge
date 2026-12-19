import { maintenanceRig } from "./hall-rig.js";
import * as T from "three";

function pressureDial() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const c = canvas.getContext("2d");
  c.translate(128, 128);
  c.fillStyle = "#e1d6b8";
  c.fillRect(-128, -128, 256, 256);
  c.font = "bold 18px Arial";
  c.textAlign = "center";
  for (let i = 0; i <= 50; i++) {
    const a = (i / 50 - 0.5) * Math.PI * 1.5;
    c.save();
    c.rotate(a);
    c.fillStyle = i >= 42 ? "#a82c16" : "#242222";
    c.fillRect(-1.5, -117, 3, i % 5 === 0 ? 19 : 9);
    if (i % 5 === 0) {
      c.translate(0, -81);
      c.rotate(-a);
      c.fillText(String(i / 5), 0, 6);
    }
    c.restore();
  }
  c.fillStyle = "#252525";
  c.fillText("bar", 0, 46);
  c.fillText("BR  04", 0, 84);
  c.beginPath();
  c.arc(0, 0, 12, 0, Math.PI * 2);
  c.fill();
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ map, roughness: 0.43 });
}

// Attached to the existing casing, behind its collision envelope. All pieces
// are merged with the static yard by material, including the fasteners.
export function serviceBay({ yard, box, rod, metal, gold, sheet, wall }) {
  const b = (m, ...a) => box(yard, m, ...a);
  const pipe = (m, a, c, r, n = 10) => rod(yard, m, a, c, r, n);
  const conduit = (m, points, r) => {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
    yard.add(new T.Mesh(new T.TubeGeometry(path, points.length * 4, r, 8), m));
  };
  const enamel = new T.MeshStandardMaterial({
    color: 0x426663,
    roughness: 0.43,
    metalness: 0.29,
  });
  const steel = new T.MeshStandardMaterial({
    color: 0x96928a,
    roughness: 0.32,
    metalness: 0.82,
  });
  const gasket = new T.MeshStandardMaterial({ color: 0x181b1a });
  const lip = (r, t, z, m) => {
    const o = new T.Mesh(new T.TorusGeometry(r, t, 8, 96), m);
    o.position.set(10, 2.16, z);
    yard.add(o);
  };
  for (const [r, t, z, m] of [
    [0.285, 0.016, -8.49, steel],
    [0.49, 0.026, -8.54, steel],
    [0.554, 0.027, -8.61, gasket],
    [0.625, 0.046, -8.71, enamel],
    [1.29, 0.026, -8.745, steel],
    [1.435, 0.025, -8.74, gasket],
    [1.61, 0.02, -8.574, steel],
    [1.7, 0.022, -8.81, steel],
  ])
    lip(r, t, z, m);
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI) / 18,
      x = Math.cos(a),
      y = Math.sin(a);
    for (const r of [1.57, 0.526]) {
      if (r < 1 && i % 3) continue;
      const z = r > 1 ? -8.635 : -8.623;
      const stud = (start, end, d, m, n) =>
        pipe(
          m,
          [10 + x * r, 2.16 + y * r, z + start],
          [10 + x * r, 2.16 + y * r, z + end],
          d,
          n,
        );
      stud(-0.012, 0.013, 0.064, gasket, 12);
      stud(0.013, 0.052, 0.045, steel, 6);
      stud(0.052, 0.064, 0.024, metal, 8);
    }
    const blade = b(
      metal,
      10 + 0.966 * x - 0.056 * y,
      2.16 + 0.966 * y + 0.056 * x,
      -8.755,
      0.695,
      0.018,
      0.02,
    );
    blade.rotation.z = a + 0.24;
  }
  // Inspection cut-outs, oil lines and the two lift points on the split flange.
  for (const side of [-1, 1]) {
    const x = 10 + side * 1.59;
    b(enamel, x, 2.16, -8.83, 0.33, 0.41, 0.42, 0.045);
    b(steel, x, 2.16, -8.81, 0.346, 0.019, 0.43);
    for (const dz of [0, 0.19])
      pipe(steel, [x, 2.37, -8.72 - dz], [x, 2.421, -8.72 - dz], 0.052, 6);
    const cx = 10 + side * 0.69;
    b(enamel, cx, 3.728, -9.075, 0.28, 0.28, 0.21, 0.03);
    const eye = new T.Mesh(new T.TorusGeometry(0.105, 0.042, 8, 24), steel);
    eye.position.set(cx, 3.89, -9.075);
    yard.add(eye);
    for (let i = 0; i < 2; i++) {
      const u = x + side * (0.22 + i * 0.069);
      conduit(
        i ? steel : gasket,
        [
          [u, 0.61, -9.44],
          [u, 1.56, -9.19],
          [u, 1.64, -8.67],
          [u, 1.53, -8.49],
          [u - side * 0.23, 1.26, -8.46],
          [u - side * 0.42, 0.85, -8.46],
          [u - side * 0.42, 0.64, -8.46],
        ],
        0.022,
      );
    }
  }
  // Pipe hangers and expansion couplings along the high-pressure return.
  for (const k of [-1, 1]) {
    const x = 13 + k * 5.79;
    for (let j = 0; j < 4; j++) {
      const z = -11.8 + j * 3;
      b(metal, x, 7.53, z, 1.4, 0.13, 0.115);
      b(metal, x + k * 0.61, 6.1, z, 0.16, 3.17, 0.145);
      pipe(metal, [x + k * 0.6, 6.31, z], [x - k * 0.61, 7.53, z], 0.05);
      for (const r of [-1, 1])
        pipe(
          steel,
          [x, 8.05, z + r * 0.052],
          [x, 8.05, z + r * 0.094],
          0.33,
          20,
        );
    }
    pipe(enamel, [x, 8.05, -13], [x, 8.05, -1], 0.271, 32);
    for (let i = 0; i < 8; i++) {
      const z = -12.6 + i * 1.53;
      for (const offset of [0, 0.09])
        pipe(
          gold,
          [x, 8.05, z + offset],
          [x, 8.05, z + offset + 0.046],
          0.277,
          18,
        );
    }
  }
  // A partly intact north-light roof, with smaller, uneven openings to the east.
  for (let i = 0; i < 8; i++) {
    const z = -12.25 + 1.5 * i;
    b(metal, 13, 10.48, z, 12.95, 0.11, 0.08);
    if (i !== 3 && i !== 6) b(sheet, 10.48, 10.64, z, 3.44, 0.09, 1.56);
    if (i === 2 || i === 7) b(sheet, 15.92, 10.65, z, 2.76, 0.11, 1.53);
  }
  for (const z of [-13, -1]) {
    for (let i = 0; i < 8; i++) {
      const x = 6.5 + (13 * (i + 0.5)) / 8;
      b(metal, x, 7.49, z, 0.043, 5.84, 0.086);
      if (i === 0 || i === 7 || (z === -1 && i === 5))
        b(sheet, x, 5.18, z, 1.61, 1.14, 0.086);
    }
    for (let i = 0; i < 5; i++)
      b(metal, 6.5 + (13 * i) / 4, 7.54, z, 0.23, 5.92, 0.31);
    // Original window sills and runoff ledges
    b(wall, 13, 4.52, z, 13, 0.105, 0.48);
  }

  // Valve trains on the two pairs of return risers under the gallery.
  const dial = pressureDial();
  const red = new T.MeshStandardMaterial({
    color: 0x9b331e,
    metalness: 0.37,
    roughness: 0.48,
  });
  for (const z of [-10.88, -3.04])
    for (const x of [17.5, 18.44]) {
      for (const y of [0.7, 2.06, 2.22])
        pipe(steel, [x, y, z], [x, y + 0.018, z], 0.463, 40);
      for (let j = 0; j < 12; j++) {
        const a = (j * Math.PI) / 6,
          px = x + Math.sin(a) * 0.431,
          pz = z + Math.cos(a) * 0.431;
        pipe(steel, [px, 1.875, pz], [px, 2.264, pz], 0.024, 6);
        pipe(gasket, [px, 2.236, pz], [px, 2.276, pz], 0.034, 6);
      }
      for (const y of [1.59, 1.71])
        pipe(gold, [x, y, z], [x, y + 0.056, z], 0.407, 40);
      if (x > 18) continue;
      pipe(enamel, [x - 0.35, 1.14, z], [x - 0.58, 1.14, z], 0.15, 20);
      pipe(steel, [x - 0.58, 1.14, z], [x - 0.77, 1.14, z], 0.039);
      const wheel = new T.Mesh(new T.TorusGeometry(0.242, 0.021, 8, 36), red);
      wheel.rotation.y = Math.PI / 2;
      wheel.position.set(x - 0.736, 1.14, z);
      yard.add(wheel);
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 0.4;
        pipe(
          red,
          [x - 0.736, 1.14, z],
          [x - 0.736, 1.14 + 0.24 * Math.cos(a), z + 0.24 * Math.sin(a)],
          0.015,
        );
      }
      // The pressure take-off turns vertically into the dial.
      conduit(
        steel,
        [
          [x, 2.56, z],
          [x - 0.54, 2.56, z],
          [x - 0.61, 2.64, z],
          [x - 0.61, 2.79, z],
        ],
        0.022,
      );
      pipe(gasket, [x - 0.55, 2.86, z], [x - 0.66, 2.86, z], 0.148, 26);
      const face = new T.Mesh(new T.CircleGeometry(0.123, 32), dial);
      face.rotation.y = -Math.PI / 2;
      face.position.set(x - 0.665, 2.86, z);
      yard.add(face);
      pipe(gasket, [x - 0.67, 2.86, z], [x - 0.67, 2.935, z + 0.047], 0.009);
    }
  // Recessed trench drain at the lip of the plinth.
  b(gasket, 10, 0.006, -8.32, 4.12, 0.011, 0.24);
  for (let i = 0; i < 66; i++)
    b(steel, 8 + i * 0.0615, 0.014, -8.32, 0.031, 0.009, 0.235);
  for (const z of [-8.44, -8.2]) b(metal, 10, 0.015, z, 4.12, 0.022, 0.025);
  // Old overhead cable drops and rolled steel window frames.
  for (const side of [-1, 1]) {
    const x = 13 + side * 6.5;
    for (let j = 0; j < 8; j++)
      b(metal, x, 7.49, -12.25 + j * 1.5, 0.075, 5.84, 0.045);
    if (side === 1)
      for (let j = 0; j < 3; j++) {
        const px = 17.33 + 0.18 * j;
        conduit(
          gasket,
          [
            [px, 4.35, -12.4],
            [px, 3.98, -10],
            [px, 4.36, -8],
            [px, 4.16, -5],
            [px, 4.35, -1.4],
          ],
          0.023,
        );
        b(metal, 17.4, 4.34, -10 + j * 3, 1, 0.08, 0.08);
      }
    const z = -7 + side * 6;
    for (let j = 0; j < 8; j++)
      b(metal, 13, 4.92 + j * 0.738, z, 13, 0.033, 0.074);
  }
  maintenanceRig({
    yard,
    b,
    pipe,
    conduit,
    steel,
    gasket,
    enamel,
    metal,
    gold,
    sheet,
    red,
  });
}
