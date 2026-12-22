import { steamHeaders } from "./props/steam-header.js";
import { maintenanceRig } from "./hall-rig.js";
import * as T from "three";
import { vents } from "../render/vapour.js";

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
    if (i % 3 === 0) {
      const a = [10 + 0.366 * x, 2.16 + 0.366 * y, -8.544];
      pipe(gasket, a, [a[0], a[1], -8.51], 0.022, 10);
      pipe(steel, [a[0], a[1], -8.51], [a[0], a[1], -8.49], 0.016, 6);
    }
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

  const red = new T.MeshStandardMaterial({
    color: 0x9b331e,
    metalness: 0.37,
    roughness: 0.48,
  });
  steamHeaders({ yard, b, pipe, sheet, steel, gasket, metal });
  // The toe board, splice fishplates and the air line run on the inside
  // face of the maintenance gallery. Use the existing batched materials.
  for (const y of [4.38, 4.59]) b(metal, 17.274, y, -7, 0.145, 0.05, 12);
  b(metal, 17.236, 4.484, -7, 0.044, 0.208, 12);
  b(gold, 17.221, 4.661, -7, 0.033, 0.093, 12);
  for (let i = 0; i < 8; i++) {
    const z = -12.25 + 1.5 * i;
    b(metal, 17.186, 4.496, z, 0.06, 0.237, 0.18);
    for (const k of [-1, 1]) {
      const y = 4.496 + 0.073 * k;
      pipe(steel, [17.15, y, z], [17.138, y, z], 0.026, 6);
      b(metal, 17.52, 4.256, z + k * 0.48, 0.18, 0.227, 0.062);
    }
    b(metal, 17.42, 4.148, z, 0.43, 0.042, 0.98);
    b(gold, 17.22, 4.724, z + 0.75, 0.107, 0.077, 0.104);
    // Paired strap supports tie the outer rail to its stanchion.
    b(metal, 17.33, 4.59, z + 0.75, 0.18, 0.262, 0.111);
  }
  for (const z of [-12.85, -9.25, -5.7, -1.27]) {
    b(metal, 18.16, 4.245, z, 1.92, 0.17, 0.071);
    b(metal, 18.16, 4.141, z, 1.92, 0.044, 0.171);
    b(metal, 19.077, 3.98, z, 0.205, 0.683, 0.19);
    pipe(metal, [19.041, 3.73, z], [17.76, 4.166, z], 0.057, 8);
  }
  // Each receiver drains toward this iron channel. The bars sit barely
  // proud of the slab. Remaining grooves catch gold when the sun is low.
  const drain = 13.24;
  b(gasket, drain, 0.002, -7.76, 0.238, 0.004, 8.52);
  for (const k of [-1, 1]) {
    b(metal, drain + 0.114 * k, 0.007, -7.76, 0.029, 0.012, 8.52);
    b(steel, drain + 0.102 * k, 0.012, -7.76, 0.005, 0.009, 8.52);
  }
  for (let i = 0; i < 142; i++) {
    const z = -11.99 + i * 0.06;
    b(
      i % 14 ? metal : steel,
      drain,
      0.008,
      z,
      0.208,
      0.011,
      i % 14 ? 0.026 : 0.048,
    );
    if (i % 14 === 0)
      for (const k of [-1, 1])
        pipe(
          gasket,
          [drain + k * 0.075, 0.013, z],
          [drain + k * 0.075, 0.016, z],
          0.012,
          6,
        );
  }
  for (const [x, y, z] of vents) {
    pipe(steel, [x, y - 0.35, z], [x, y - 0.046, z], 0.05, 12);
    if (x > 17) pipe(metal, [x, y - 0.31, z], [17.31, y - 0.31, z], 0.054, 12);
    for (const delta of [0.068, 0.153])
      pipe(gold, [x, y - delta, z], [x, y - delta + 0.044, z], 0.077, 8);
    pipe(gasket, [x, y - 0.078, z], [x, y, z], 0.045, 12);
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
