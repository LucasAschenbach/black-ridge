import * as T from "three";
import { floodlights, scenery } from "./district.js";
import { paintLine } from "./materials/floor-paint.js";
import { intakeUtilities } from "./props/intake-utilities.js";
import { apronServiceCover } from "./service-cover.js";

// Reuse the yard's material batches. Nothing here changes the navigable
// footprint. The pole bases occupy the old lamp collision boxes.
export function siteWorks({
  gateZ,
  yard,
  box,
  rod,
  metal,
  dark,
  gold,
  paint,
  sheet,
  wall,
  label,
  steel,
}) {
  const zinc = new T.MeshStandardMaterial({
    color: 0xb1b5b0,
    roughness: 0.37,
    metalness: 0.61,
  });
  const lens = new T.MeshBasicMaterial({
    color: new T.Color(0xffe6bc).multiplyScalar(2.6),
  });
  const cyan = new T.MeshBasicMaterial({
    color: new T.Color(0xbde9ff).multiplyScalar(2.1),
  });
  const b = (...a) => box(yard, ...a);
  const pipe = (...a) => rod(yard, ...a);
  const tube = (m, r, ...pts) => {
    const path = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)));
    yard.add(
      new T.Mesh(
        new T.TubeGeometry(path, pts.length * 4, r, r > 0.14 ? 14 : 6),
        m,
      ),
    );
  };
  const half = Math.PI / 2;
  for (const [x, , z, , , , angle] of floodlights) {
    const mast = new T.Group();
    mast.position.set(x, 0, z);
    mast.rotation.y = angle;
    yard.add(mast);
    const part = (...a) => box(mast, ...a);
    const post = (...a) => rod(mast, ...a);
    part(wall, 0, 0.24, 0, 0.94, 0.48, 0.56);
    part(steel, 0, 0.52, 0, 0.47, 0.08, 0.44);
    post(metal, [0, 0.54, 0], [0, 6.12, 0], 0.094, 10);
    part(dark, 0, 1.12, 0, 0.29, 1.14, 0.28);
    for (const y of [1.18, 1.39]) part(gold, 0, y, 0, 0.304, 0.095, 0.295);
    for (const k of [-1, 1]) {
      for (const j of [-1, 1])
        post(
          zinc,
          [k * 0.18, 0.55, j * 0.16],
          [k * 0.18, 0.61, j * 0.16],
          0.029,
          6,
        );
      post(metal, [0, 5.25, 0], [0, 5.92, k * 0.66], 0.04);
      part(metal, 0, 5.95, k * 0.39, 0.115, 0.105, 0.81);
      const head = new T.Group();
      head.position.set(0.085, 6.18, k * 0.392);
      head.rotation.set(0, -k * 0.21, -0.57, "YXZ");
      mast.add(head);
      box(head, dark, 0, 0, 0, 0.181, 0.482, 0.68, 0.026);
      box(head, zinc, 0.093, 0, 0, 0.022, 0.413, 0.63);
      for (const dy of [-1, 1])
        for (const dz of [-1, 1])
          box(head, lens, 0.106, dy * 0.092, dz * 0.143, 0.009, 0.157, 0.259);
      for (let j = 0; j < 7; j++)
        box(head, metal, -0.1, 0, j * 0.084 - 0.252, 0.07, 0.45, 0.029);
      post(steel, [0, 5.87, k * 0.39], [0.09, 6.2, k * 0.39], 0.046);
    }
    for (const y of [0.595, 1.67]) part(steel, 0, y, 0, 0.34, 0.071, 0.33);
    for (const y of [1.73, 2.25, 4.2, 5.17])
      post(steel, [0, y, 0], [0, y + 0.056, 0], 0.123, 12);
    part(steel, -0.143, 1.94, 0, 0.192, 0.48, 0.331);
    part(dark, -0.243, 1.94, 0, 0.021, 0.452, 0.306);
    part(metal, -0.26, 1.94, 0, 0.02, 0.427, 0.279);
    for (const dy of [-0.17, 0.17])
      for (const dz of [-0.1, 0.1])
        post(zinc, [-0.27, 1.94 + dy, dz], [-0.284, 1.94 + dy, dz], 0.013, 6);
    post(dark, [-0.16, 0.5, 0], [-0.16, 1.8, 0], 0.026, 8);
    post(dark, [-0.11, 2, 0], [-0.11, 5.96, 0], 0.019, 6);
  }
  // Closed loops for the west transfer mains. Each elbow turns into
  // the perimeter rack above head height, leaving the end routes open.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = -28 + i * 2,
        z = side * (10.42 + i * 1.14);
      tube(
        steel,
        0.28,
        [x, 6.92, side * 9.54],
        [x, 6.92, z - side * 0.66],
        [x - 0.16, 6.92, z - side * 0.19],
        [x - 0.72, 6.92, z],
        [-32.78, 6.92, z],
      );
      pipe(steel, [-32.77, 6.92, z], [-39.25, 6.92, z], 0.28, 16);
      for (const k of [-1, 1])
        pipe(
          metal,
          [x, 6.92, side * 9.27 + k * 0.09],
          [x, 6.92, side * 9.27 + k * 0.09 + 0.06],
          0.38,
          20,
        );
      for (let j = 0; j < 8; j++) {
        const a = (j * Math.PI) / 4,
          u = x + Math.sin(a) * 0.335,
          y = 6.92 + Math.cos(a) * 0.335;
        pipe(
          zinc,
          [u, y, side * 9.27 - 0.13],
          [u, y, side * 9.27 + 0.18],
          0.021,
          6,
        );
      }
    }
    for (const x of [-32.44, -30.19]) {
      if (x < -32) b(metal, x, 5.27, side * 11.6, 0.24, 3.54, 0.21);
      pipe(metal, [-32.43, 4.36, side * 11.6], [x, 6.51, side * 11.6], 0.085);
      b(metal, x, 6.52, side * 11.6, 0.19, 0.22, 4.3);
    }
    b(metal, -31.36, 6.52, side * 11.6, 2.52, 0.23, 0.22);
  }
  for (let j = -2; j <= 2; j++) {
    const z = j * 3.48;
    b(metal, -26, 6.52, z, 9.98, 0.2, 0.17);
    for (const x of [-28, -26, -24]) {
      b(steel, x, 6.64, z, 0.72, 0.125, 0.32);
      for (const d of [-0.135, 0.135])
        pipe(gold, [x, 6.92, z + d], [x, 6.92, z + d + 0.05], 0.302, 16);
    }
    if (j % 2) {
      b(metal, -26, 6.28, z, 2.25, 0.25, 0.23);
      b(lens, -26, 6.14, z, 2.05, 0.034, 0.17);
    }
  }
  for (const s of [-1, 1]) {
    const x = -26 + s * 4.64;
    for (const k of [-1, 1])
      b(steel, x + k * 0.31, 6.15, 0, 0.067, 0.25, 18.55);
    for (let j = 0; j < 47; j++)
      b(metal, x, 6.05, -9 + j * 0.39, 0.67, 0.05, 0.077);
    for (let i = 0; i < 3; i++)
      pipe(
        i === 1 ? steel : dark,
        [x - 0.19 + i * 0.18, 6.16, -9],
        [x - 0.19 + i * 0.18, 6.16, 9],
        0.068,
        8,
      );
    for (const z of [-8.85, -3.48, 3.48, 8.85])
      for (const k of [-1, 1])
        pipe(metal, [x + k * 0.31, 6.05, z], [x + k * 0.31, 6.55, z], 0.028, 6);
  }
  // Four-face guards are packed against the gantry posts. Alternating
  // sections share the same face so the paint wraps cleanly around corners.
  const guardEdges = [0.475, 1.115, 1.29, 1.398, 1.449, 1.95];
  for (const z of [-9, 9])
    for (const x of [-31, -21]) {
      for (let i = 1; i < guardEdges.length; i++) {
        const bottom = guardEdges[i - 1],
          top = guardEdges[i];
        b(
          i % 2 ? dark : paint,
          x,
          (bottom + top) / 2,
          z,
          0.446,
          top - bottom,
          0.446,
        );
      }
      b(metal, x, 0.491, z, 0.479, 0.033, 0.479);
      b(metal, x, 1.935, z, 0.457, 0.032, 0.457);
      for (const a of [-0.268, 0.268])
        for (const k of [-0.268, 0.268]) {
          pipe(metal, [x + a, 0.472, z + k], [x + a, 0.485, z + k], 0.035);
          pipe(steel, [x + a, 0.483, z + k], [x + a, 0.515, z + k], 0.026, 6);
        }
    }
  // Flood-control manifold. Twin flanges, handwheels and inspection
  // lights share the same pitch as the original concrete brackets.
  for (let j = 0; j < 8; j++) {
    const z = -16.5 + 3 * j;
    for (const x of [23.85, 25.06]) {
      for (const dz of [-0.095, 0.045])
        pipe(steel, [x, 5.86, z + dz], [x, 5.86, z + dz + 0.05], 0.61, 18);
      b(steel, x, 5.35, z, 1.02, 0.16, 0.48);
    }
    if (j % 2 === 0) {
      b(metal, 24.78, 5.165, z, 1.63, 0.18, 0.25);
      b(cyan, 24.78, 5.06, z, 1.47, 0.046, 0.16);
      const u = z + 1;
      pipe(steel, [26, 1.44, u], [25.68, 1.44, u], 0.165, 14);
      pipe(zinc, [25.68, 1.44, u], [25.56, 1.44, u], 0.056);
      const ring = new T.Mesh(new T.TorusGeometry(0.221, 0.022, 6, 24), paint);
      ring.rotation.y = half;
      ring.position.set(25.57, 1.44, u);
      yard.add(ring);
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        pipe(
          gold,
          [25.57, 1.44, u],
          [25.57, 1.44 + 0.22 * Math.sin(a), u + 0.22 * Math.cos(a)],
          0.015,
          6,
        );
      }
    }
  }
  for (const y of [2.67, 2.76, 2.89])
    pipe(
      y > 2.8 ? steel : dark,
      [26.02, y, -17.65],
      [26.02, y, 5.56],
      0.044,
      8,
    );
  // Connect the overhead pipes to the plant beyond the retaining walls.
  for (const s of [-1, 1])
    for (const x of [23.85, 25.06]) {
      const z = s === 1 ? 6 : -18;
      tube(
        paint,
        0.51,
        [x, 5.86, z - s * 0.04],
        [x, 5.86, z + s * 0.34],
        [x, 5.64, z + s * 1.04],
        [x, 4.96, z + s * 1.28],
        [x, 0, z + s * 1.28],
      );
    }
  // North dispatch canopy. Leave the graffiti and existing door lights visible.
  b(metal, -6, 5.02, -14.45, 15.92, 0.17, 1.58);
  b(gold, -6, 5.01, -13.636, 16, 0.146, 0.069);
  for (const x of [-13.7, -10.65, -7.59, -4.54, -1.47, 1.64]) {
    b(steel, x, 4.87, -14.38, 0.13, 0.16, 1.47);
    pipe(metal, [x, 4.06, -14.98], [x, 4.86, -13.84], 0.064, 6);
  }
  for (const x of [-12.5, -8.84, -5.7, -2.14, 0.33]) {
    b(metal, x, 4.88, -13.99, 1.63, 0.18, 0.27);
    b(cyan, x, 4.78, -13.99, 1.4, 0.045, 0.138);
  }
  for (const x of [-11.9, -8.74, -0.85]) {
    b(sheet, x, 6.03, -14.98, 0.2, 1.94, 0.22);
    b(metal, x, 5.37, -14.88, 0.34, 0.47, 0.12);
    for (const k of [-1, 1]) {
      const u = x + k * 0.21;
      b(wall, u, 0.018, -14.78, 0.24, 0.057, 0.22);
      b(metal, u, 0.051, -14.78, 0.204, 0.022, 0.194);
      pipe(steel, [u, 0.056, -14.78], [u, 0.19, -14.78], 0.089);
      pipe(steel, [u, 0.1, -14.78], [u, 4.89, -14.78], 0.062);
      for (const a of [-0.074, 0.074])
        pipe(zinc, [u + a, 0.058, -14.706], [u + a, 0.082, -14.706], 0.017, 6);
    }
    for (let j = 0; j < 4; j++) {
      const y = 1 + j * 0.91;
      b(metal, x, y, -14.88, 0.64, 0.06, 0.354);
      for (const k of [-1, 1]) {
        const u = x + k * 0.306;
        b(metal, u, y, -14.984, 0.056, 0.145, 0.05);
        for (const a of [-0.047, 0.047])
          pipe(zinc, [u, y + a, -14.966], [u, y + a, -14.947], 0.016, 6);
      }
    }
  }
  // Flexible seal along the wall-to-apron joint, stopping at the shutter.
  for (const [x, w] of [
    [-10.81, 6.37],
    [-0.192, 4.38],
  ])
    b(0x25231d, x, 0.008, -14.966, w, 0.067, 0.144, 0.026);
  b(dark, -5.26, 5.91, -14.91, 6.42, 1.07, 0.21);
  label("DISPATCH    /    01", -5.26, 5.91, -14.794, 5.58, 0.71);
  intakeUtilities({ yard, box, rod, metal, dark, sheet, steel });
  // South pump-house power feeds, fence posts and hot-water return.
  for (const x of [-32.16, 20.22]) {
    const sign = Math.sign(x);
    for (const y of [2.91, 3.17, 3.49])
      pipe(y > 3.32 ? steel : dark, [x, y, 6.42], [x, y, 23.61], 0.104);
    for (let j = 0; j < 6; j++) {
      const z = 7.21 + j * 3;
      b(metal, x + sign * 0.17, 3.01, z, 0.129, 1.77, 0.16);
      for (const y of [2.75, 3.62]) b(steel, x, y, z, 0.56, 0.056, 0.195);
      if (j % 2) {
        b(metal, x - sign * 0.12, 3.84, z, 0.47, 0.26, 0.88);
        b(lens, x - sign * 0.23, 3.69, z, 0.215, 0.035, 0.68);
      }
    }
  }
  // Slip joints on the steam return and the raised inspection walkway.
  // Keep the passage at the corner completely clear.
  for (const z of [8.12, 12.67, 18.43, 21.63]) {
    for (const y of [2.91, 3.17, 3.49]) {
      for (const k of [-1, 1])
        pipe(
          metal,
          [20.22, y, z + k * 0.022],
          [20.22, y, z + k * 0.057],
          0.129,
          12,
        );
      pipe(steel, [20.22, y, z - 0.022], [20.22, y, z + 0.022], 0.121, 12);
    }
  }
  b(metal, 20.78, 4.027, 14.58, 1.22, 0.065, 17.7);
  b(steel, 20.19, 4.087, 14.58, 0.098, 0.172, 17.75);
  for (let i = 0; i < 11; i++) {
    const z = 5.86 + 1.74 * i;
    b(metal, 20.28, 4.57, z, 0.054, 1.092, 0.056);
    b(metal, 20.32, 4.081, z, 0.082, 0.24, 0.135);
  }
  for (const y of [4.57, 5.09]) b(steel, 20.28, y, 14.55, 0.043, 0.046, 17.48);
  label("COOLING   /   07", 20.483, 2.12, 14.18, 4.1, 0.64, "#e0c486", -half);
  for (const z of [6.9, 11.4, 16.9, 22.58]) {
    b(steel, 20.424, 1.91, z, 0.195, 3.82, 0.22);
    b(z === 6.9 ? gold : metal, 20.32, 1.32, z, 0.032, 0.164, 0.23);
  }
  // Cold-storage roof units and extraction towers beyond playable bounds.
  for (const [x, z, height, width] of [
    [-38, 8, 7.1, 6],
    [-38, -10, 8.7, 6],
    [31.7, 14, 7.1, 7],
    [32, -11, 6.2, 7],
    [-13, 31, 7.2, 9],
    [7, 32, 8.4, 12],
  ]) {
    b(sheet, x, height * 0.5, z, width, height, 11);
    b(metal, x, height, z, width + 0.44, 0.23, 11.56);
    if (x > 30) {
      for (let j = -5; j <= 5; j += 2) {
        const u = x - width / 2 - 0.022;
        b(metal, u, height - 0.635, z + j, 0.11, 1.27, 0.094);
        b(steel, u - 0.056, height - 0.22, z + j, 0.087, 0.174, 0.183);
      }
      for (const k of [-1, 1]) {
        const u = x + 0.46,
          d = z + k * 4.3;
        pipe(steel, [u, height, d], [u, height + 2.42, d], 0.24, 16);
        for (const y of [0.7, 1.86, 2.4])
          pipe(
            metal,
            [u, height + y, d],
            [u, height + y + 0.087, d],
            0.276,
            12,
          );
      }
    }
    for (let i = -1; i <= 1; i++) {
      const u = x + i * 1.35;
      b(steel, u, height + 0.63, z, 1.26, 1.17, 2.82);
      for (const k of [-1, 1])
        for (let j = 0; j < 6; j++)
          b(
            dark,
            u,
            height + 0.25 + j * 0.146,
            z + k * 1.42,
            1.18,
            0.076,
            0.086,
          );
    }
    for (const k of [-1, 1]) {
      const u = x + k * (width * 0.5 - 0.27);
      for (const y of [0.51, 1.04])
        b(metal, u, height + y, z, 0.045, 0.052, 10.5);
      for (let j = -5; j <= 5; j += 2)
        pipe(metal, [u, height, z + j], [u, height + 1.06, z + j], 0.031, 5);
    }
  }
  // A ladder and hoist power leads on each side of the travelling crane.
  // Rigging stays alongside the existing posts and above the cross lane.
  for (const s of [-1, 1]) {
    const x = 6 * s;
    for (const k of [-1, 1])
      pipe(
        steel,
        [x + k * 0.21, 2.52, gateZ - 0.47],
        [x + k * 0.21, 9.33, gateZ - 0.47],
        0.031,
        6,
      );
    for (let i = 0; i < 22; i++)
      pipe(
        zinc,
        [x - 0.217, 2.68 + i * 0.303, gateZ - 0.47],
        [x + 0.217, 2.68 + i * 0.303, gateZ - 0.47],
        0.019,
        6,
      );
    for (const y of [2.67, 4.52, 6.38, 8.2])
      b(metal, x, y, gateZ - 0.36, 0.52, 0.082, 0.28);
    b(sheet, x, 4.24, gateZ + 0.44, 0.52, 0.82, 0.22);
    b(metal, x - 0.85 * s, 9.16, gateZ + 1.27, 0.41, 0.26, 0.23);
    b(steel, x - 0.85 * s, 9.35, gateZ + 1.27, 0.14, 0.4, 0.14);
    b(steel, x - 0.425 * s, 9.49, gateZ + 1.27, 0.96, 0.095, 0.15);
    for (const dx of [-0.09, 0.09])
      tube(
        dark,
        0.029,
        [x + dx, 4.4, gateZ + 0.54],
        [x + dx, 6.57, gateZ + 0.44],
        [x + dx, 8.78, gateZ + 0.44],
        [x + dx, 9.15, gateZ + 0.9],
        [x - 0.85 * s, 9.16, gateZ + 1.27],
      );
  }
  // Fire main along the underside of Freight's gallery and low clearance portal.
  for (const z of [-3.23, 9.23]) {
    b(metal, -12, 4.18, z, 4.62, 0.26, 0.38);
    for (let i = 0; i < 13; i++)
      b(paint, -14.05 + i * 0.34, 4.18, z, 0.154, 0.263, 0.401).rotation.z =
        0.34;
  }
  for (const x of [-18.16, -17.87]) {
    pipe(steel, [x, 4.04, -3.15], [x, 4.04, 9.07], 0.122, 12);
    for (let i = 0; i < 6; i++)
      pipe(
        paint,
        [x, 4.04, -2.61 + i * 2.15],
        [x, 4.04, -2.52 + i * 2.15],
        0.156,
        12,
      );
  }
  for (const x of [-14.14, -9.86]) {
    const z = 8.99;
    pipe(metal, [x, 4.28, z], [x, 3.33, z], 0.024);
    b(steel, x, 3.53, z, 0.28, 0.36, 0.33);
    b(lens, x, 3.53, z - 0.175, 0.18, 0.23, 0.041);
  }
  // Cargo lanes and pit inspection markings sealed into the paving.
  for (let i = 0; i < 11; i++) {
    paintLine(-25.73 + i * 0.339, 10.04, 0.138, 0.72, 0.56);
    paintLine(-25.73 + i * 0.339, -10.04, 0.138, 0.72, -0.56);
    paintLine(-7.3 + i * 0.42, -14.28, 0.17, 0.74, 0.62);
  }
  for (let z = -17; z < 6; z += 2) paintLine(25.21, z, 0.091, 1.64);
  for (const z of [12.85, 17.74, 22.32])
    paintLine(16.46, z, 7.8, 0.064, 0, true);
  for (const s of [-1, 1])
    for (let j = 0; j < 4; j++) {
      const x = s * 6.01,
        y = 2.57 + j * 0.13;
      b(dark, x, y, gateZ + 0.315, 0.55, 0.067, 0.028);
    }
}

// Cast trench covers sit within the iron frames, with an inset channel
// visible through the gaps between the bars.
// Crossfalls on the low side of the road. Loose leaves accumulate here too.
export const catchBasins = [
  [0.79, 5.94],
  [-17.85, 13.2],
  [15.65, -19.3],
];
export function serviceDrains({ yard, box, rod, metal, dark, sheet }) {
  apronServiceCover(yard);
  const sump = new T.MeshStandardMaterial({
    color: 0x121719,
    roughness: 0.73,
    metalness: 0.34,
  });
  for (const [x, z] of catchBasins) {
    box(yard, sump, x, 0.002, z, 1.14, 0.005, 0.5);
    box(yard, dark, x, 0.007, z, 1.071, 0.009, 0.038);
    for (const k of [-1, 1]) {
      box(yard, metal, x, 0.011, z + k * 0.239, 1.141, 0.021, 0.029);
      box(yard, sheet, x + k * 0.55, 0.01, z, 0.039, 0.022, 0.49);
      box(yard, dark, x, 0.008, z + k * 0.214, 1.08, 0.015, 0.021);
      for (const j of [-1, 1])
        rod(
          yard,
          dark,
          [x + 0.55 * k, 0.018, z + j * 0.181],
          [x + 0.55 * k, 0.024, z + j * 0.181],
          0.013,
          6,
        );
    }
    for (let i = -8; i <= 8; i++) {
      const u = x + i * 0.0628;
      box(yard, metal, u, 0.013, z, 0.023, 0.018, 0.446);
      box(yard, dark, u + 0.013, 0.011, z, 0.005, 0.014, 0.446);
    }
  }
  for (const x of [-2.95, 2.95])
    for (const z of [-14, 0, 14]) {
      if (x < 0 && z === 14) continue;
      box(yard, sump, x, 0.002, z, 0.432, 0.005, 0.965);
      for (const sign of [-1, 1]) {
        box(yard, dark, x + sign * 0.206, 0.012, z, 0.043, 0.033, 0.993, 0.006);
        box(yard, metal, x, 0.012, z + sign * 0.474, 0.45, 0.033, 0.05, 0.006);
        box(yard, dark, x + sign * 0.112, 0.009, z, 0.025, 0.013, 0.928);
        for (const dz of [-0.473, 0.473])
          rod(
            yard,
            sheet,
            [x + sign * 0.169, 0.024, z + dz],
            [x + sign * 0.169, 0.033, z + dz],
            0.012,
            6,
          );
      }
      for (let i = -7; i <= 7; i++)
        box(yard, metal, x, 0.017, z + i * 0.063, 0.391, 0.018, 0.029, 0.005);
    }
}

// Sweep a press-brake profile along each wall. The two short facets on
// either side of the bend catch the grazing glint of the sky.
// Paint on a panel must follow the corrugation, including its bevels.
// The same profile builds both walls and shorter patches of stencil ink.
export function cargoSkin(stencil) {
  const g = new T.BufferGeometry(),
    positions = [],
    normals = [],
    uv = [],
    indices = [];
  const folds = [
    [0, 0],
    [0.062, 0],
    [0.069, 0.004],
    [0.1, 0.048],
    [0.107, 0.052],
    [0.174, 0.052],
    [0.181, 0.048],
    [0.212, 0.004],
    [0.219, 0],
    [0.24, 0],
  ];
  const count = stencil?.ribs ?? 25,
    width = count * 0.24;
  for (const sign of stencil ? [1] : [-1, 1]) {
    for (let i = 0; i < count; i++) {
      for (let j = 1; j < folds.length; j++) {
        const [a, u] = folds[j - 1],
          [b, v] = folds[j];
        const length = Math.hypot(b - a, v - u),
          base = positions.length / 3;
        for (const [x, h] of [
          [a, u],
          [b, v],
        ]) {
          for (const t of [0, 1]) {
            const offset = i * 0.24 - width / 2 + x;
            const y = stencil ? (t - 0.5) * stencil.height : t ? 2.81 : 0.15;
            positions.push(
              sign * offset,
              y,
              sign * ((stencil ? 0.001 : 1.326) + h),
            );
            normals.push(
              (sign * (u - v)) / length,
              0,
              (sign * (b - a)) / length,
            );
            if (stencil) uv.push(0.5 + offset / width, t);
            else uv.push(offset * 0.48, y * 0.48);
          }
        }
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
  }
  g.setIndex(indices);
  for (const [name, data, size] of [
    ["position", positions, 3],
    ["normal", normals, 3],
    ["uv", uv, 2],
  ])
    g.setAttribute(name, new T.Float32BufferAttribute(data, size));
  return g;
}

export function cargoDetail(
  { yard, box, rod, metal, dark, paint, sheet },
  x,
  z,
  color,
) {
  for (const s of [-1, 1]) {
    const face = z + s * 1.405;
    for (const y of [0.113, 2.876]) {
      for (let i = -1; i <= 1; i++)
        box(yard, paint, x + i * 2.35, y, face + s * 0.037, 0.31, 0.079, 0.018);
      for (const k of [-1, 1])
        box(yard, metal, x + k * 3.072, y, face, 0.193, 0.18, 0.131);
    }
    for (const k of [-1, 1]) {
      const u = x + 3.116 * k;
      box(yard, color, u, 1.5, face, 0.109, 2.71, 0.075);
      for (let i = 0; i < 5; i++)
        box(
          yard,
          dark,
          u - k * 0.24,
          2.645 + i * 0.032,
          face,
          0.204,
          0.014,
          0.024,
        );
    }
    // End doors with perimeter seals and locking cams.
    const end = x + 3.118 * s;
    box(yard, dark, end, 1.47, z, 0.052, 2.71, 0.039);
    for (const k of [-1, 1]) {
      box(
        yard,
        sheet,
        end + s * 0.026,
        2.227,
        z + k * 0.664,
        0.025,
        0.34,
        0.45,
      );
      for (let i = 0; i < 4; i++)
        box(
          yard,
          dark,
          end + s * 0.043,
          2.15 + i * 0.053,
          z + k * 0.664,
          0.015,
          0.022,
          0.289,
        );
      for (let i = 0; i < 3; i++)
        box(
          yard,
          metal,
          end + s * 0.049,
          0.39 + i * 0.998,
          z + k * 1.217,
          0.073,
          0.152,
          0.162,
        );
      for (const d of [0.3, 1]) {
        for (const y of [0.35, 1.45, 2.54]) {
          for (const j of [-1, 1])
            box(
              yard,
              dark,
              end + s * 0.112,
              y,
              z + k * d + j * 0.052,
              0.019,
              0.027,
              0.027,
            );
          for (const j of [-1, 1])
            box(
              yard,
              metal,
              end + s * 0.076,
              y + 0.052 * j,
              z + k * d,
              0.076,
              0.02,
              0.079,
            );
        }
        box(yard, dark, end + s * 0.067, 0.83, z + k * d, 0.057, 0.168, 0.132);
        box(
          yard,
          sheet,
          end + s * 0.105,
          0.85,
          z + k * d + 0.13 * k,
          0.025,
          0.065,
          0.045,
        );
        rod(
          yard,
          metal,
          [end + s * 0.074, 0.16, z + k * d],
          [end + s * 0.074, 2.82, z + k * d],
          0.031,
          8,
        );
      }
    }
  }
}

// Corrugated ribs are separate pieces. Project paint across them in metres
// so runoff and safety stencils continue over their edges.
export function cargoFinish(material, oxide, wear, relief, panelHeight = 2.97) {
  material.map = wear;
  material.normalMap = relief;
  material.roughnessMap = null;
  material.normalScale.setScalar(0.91);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.panelHeight = { value: panelHeight };
    shader.uniforms.cargoOxide = { value: oxide };
    // The yard is batched in world space. Project consistently across the
    // folded faces so the tangent frame follows each change in slope.
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `
      #include <uv_vertex>
      vec2 sheetUV=abs(normal.y)>.9?position.xz:
        vec2(abs(normal.x)>.98?position.z:position.x,position.y);
      vMapUv=sheetUV*.37;
      vNormalMapUv=vMapUv;
    `,
    );
    shader.fragmentShader =
      "uniform float panelHeight; uniform sampler2D cargoOxide;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
      vec3 scan=texture2D(map,vMapUv).rgb;
      vec2 panel=vec2(lightPosition.x+lightPosition.z,lightPosition.y);
      vec3 flake=texture2D(cargoOxide,panel*.47).rgb;
      float streak=texture2D(cargoOxide,panel*vec2(1.38,.095)).g;
      float exposed=abs(inverseTransformDirection(normalize(vNormal),viewMatrix).x);
      float bend=smoothstep(.22,.48,exposed)*(1.-smoothstep(.88,.99,exposed));
      float height=mod(lightPosition.y,panelHeight);
      float rail=min(abs(height-.18),abs(height-panelHeight+.18));
      float seam=min(height,panelHeight-height);
      float edge=exp(-rail*9.)+.52*exp(-height*2.)+.54*exp(-seam*20.);
      float abrasion=texture2D(cargoOxide,panel*2.35).r;
      float pitting=scan.r*.47+abrasion*.51+flake.r*.33+streak*.26+edge*.112+bend*.045;
      float rust=smoothstep(.602,.68,pitting);
      float scrape=smoothstep(.569,.621,pitting)*(1.-rust);
      vec3 coat=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.21,.72,.07))),.21);
      vec3 enamel=coat*clamp(.038+.68*scan.g+.18*scan.b-.47*streak,.092,.86);
      enamel+=vec3(.014,.013,.011)*smoothstep(.03,.24,flake.r);
      vec3 iron=mix(vec3(.047,.014,.006),vec3(.38,.132,.029),clamp(streak+.72*flake.r,0.,1.));
      diffuseColor.rgb=mix(enamel,iron,rust);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.41,.36,.28),scrape*.45);
      diffuseColor.rgb*=1.-.54*exp(-rail*25.)-.15*exp(-abs(height-panelHeight*.5)*.35);
      diffuseColor.rgb*=.32+.68*smoothstep(.0,.54,lightPosition.y);
      diffuseColor.rgb*=1.-.91*exp(-seam*38.);
      // Rolled edges show polished metal where the paint has thinned.
      diffuseColor.rgb+=vec3(.147,.126,.094)*bend*(1.-rust)*smoothstep(.32,.68,scan.g);
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
      float roughnessFactor=clamp(.105+.55*scan.b+.31*rust-.13*scrape+.12*streak-.085*bend,.23,.91);
    `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
      float metalnessFactor=mix(.15+.54*scrape,.06,rust);
    `,
        );
  };
}

// Enamel faces on standoff-mounted plates at both spillway mouths.
function spillwayWarnings(yard) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 384;
  const ctx = canvas.getContext("2d");
  const enamel = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  enamel.addColorStop(0, "#dad2b9");
  enamel.addColorStop(0.52, "#c9c4aa");
  enamel.addColorStop(1, "#aea995");
  ctx.fillStyle = enamel;
  ctx.fillRect(0, 0, 768, 384);
  ctx.strokeStyle = "#49453b";
  ctx.lineWidth = 6;
  ctx.strokeRect(17, 17, 734, 350);
  ctx.fillStyle = "#923e30";
  ctx.fillRect(25, 25, 718, 116);
  ctx.fillStyle = "#e3dcca";
  ctx.textAlign = "center";
  ctx.font = "900 91px sans-serif";
  ctx.fillText("DANGER", 384, 115);
  ctx.fillStyle = "#272a26";
  ctx.font = "900 58px sans-serif";
  ctx.fillText("SUDDEN RELEASE", 384, 228);
  ctx.fillText("OF WATER", 384, 305);

  const mounts = [
    [0.054, 0.111],
    [0.946, 0.111],
    [0.054, 0.889],
    [0.946, 0.889],
  ];
  let seed = 267;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const [u, v] of mounts) {
    const x = u * 768,
      y = v * 384;
    for (let i = 0; i < 38; i++) {
      const stroke = ctx.createLinearGradient(0, y, 0, y + 72);
      stroke.addColorStop(0, "#64402665");
      stroke.addColorStop(1, "#64402600");
      ctx.fillStyle = stroke;
      ctx.fillRect(
        x + (random() - 0.5) * 32,
        y,
        0.5 + random() * 2,
        15 + random() * 57,
      );
    }
  }
  for (let i = 0; i < 5600; i++) {
    const x = random() * 768,
      y = random() * 384;
    const edge = Math.min(x, 768 - x, y, 384 - y) < 14 + random() * 7;
    ctx.fillStyle =
      edge && i % 3 ? "#673c27b2" : i % 2 ? "#242d241d" : "#f2dbab37";
    ctx.fillRect(
      x,
      y,
      0.5 + random() ** 2 * (edge ? 11 : 4),
      0.6 + random() * 2,
    );
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const face = new T.MeshStandardMaterial({
    map,
    roughness: 0.67,
    metalness: 0.07,
  });
  const backing = new T.MeshStandardMaterial({
    color: 0x585445,
    roughness: 0.82,
    metalness: 0.3,
  });
  const iron = new T.MeshStandardMaterial({
    color: 0x4f5350,
    roughness: 0.53,
    metalness: 0.63,
  });
  function sign(x, y, z, width, height, angle) {
    const panel = new T.Group();
    panel.position.set(x, y, z);
    panel.rotation.y = angle;
    yard.add(panel);
    const add = (geometry, material, x, y, z) => {
      const mesh = new T.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      panel.add(mesh);
    };
    add(new T.BoxGeometry(width, height, 0.018), backing, 0, 0, 0.023);
    add(new T.PlaneGeometry(width - 0.006, height - 0.006), face, 0, 0, 0.0328);
    const stud = new T.CylinderGeometry(0.014, 0.017, 0.013, 6).rotateX(
      Math.PI / 2,
    );
    const washer = new T.CylinderGeometry(0.021, 0.021, 0.005, 12).rotateX(
      Math.PI / 2,
    );
    for (const [u, v] of mounts) {
      const bx = (u - 0.5) * width,
        by = (0.5 - v) * height;
      add(washer, backing, bx, by, 0.035);
      add(stud, iron, bx, by, 0.041);
      add(new T.BoxGeometry(0.065, 0.078, 0.022), iron, bx, by, 0.01);
    }
  }
  sign(23.96, 2.36, -17.575, 1.91, 0.952, 0);
  sign(24.99, 2.27, 5.575, 1.43, 0.715, Math.PI);
}

// One decal atlas for all the inspection tags, dispatch notices and
// warning diamonds. Door decals sit behind the locking bars.
export function siteLabels(yard, freightEdges) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1536;
  const ctx = canvas.getContext("2d");
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const mat = new T.MeshStandardMaterial({
    map,
    transparent: true,
    alphaTest: 0.1,
    depthWrite: false,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  function plate(id, draw) {
    const u = id % 2,
      v = Math.floor(id / 2);
    ctx.save();
    ctx.translate(u * 512, v * 256);
    draw(ctx);
    ctx.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 3300; i++) {
      const n = (i * 65537 + id) * 0.317;
      ctx.globalAlpha = 0.13 + 0.63 * Math.abs(Math.sin(n));
      ctx.fillRect(
        6 + Math.abs(Math.sin(n * 13.53)) * 496,
        6 + Math.abs(Math.cos(n * 27.4)) * 241,
        2 + (i % 5),
        1 + (i % 3),
      );
    }
    ctx.restore();
    return (x, y, z, w, h, angle = 0, folded = false, lastRow = 1) => {
      const g = folded
          ? cargoSkin({ ribs: Math.round(w / 0.24), height: h })
          : new T.PlaneGeometry(w, h),
        uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++)
        uv.setXY(
          i,
          (u + uv.getX(i)) / 2,
          (6 - v - lastRow * (1 - uv.getY(i))) / 6,
        );
      const o = new T.Mesh(g, mat);
      o.position.set(x, y, z);
      o.rotation.y = angle;
      yard.add(o);
    };
  }
  const serial = (id, number) =>
    plate(id + 3, (c) => {
      c.fillStyle = "#ece7d9";
      c.font = "bold 66px monospace";
      c.fillText("BRU  07" + number, 12, 65, 389);
      c.font = "bold 51px monospace";
      c.fillText(String(id + 1), 437, 60);
      c.lineWidth = 4;
      c.strokeStyle = c.fillStyle;
      c.strokeRect(425, 13, 56, 60);
      c.font = "bold 44px monospace";
      c.fillText("22G1", 14, 119);
      c.font = "bold 26px monospace";
      c.fillText("MAX GR.   30 480 KG", 12, 173);
      c.fillText("TARE       2 230 KG", 12, 207);
      c.fillText("NET       28 250 KG", 12, 241);
      c.fillRect(12, 137, 465, 3);
    });
  const tag = plate(1, (c) => {
    c.fillStyle = "#ebdfc6";
    c.fillRect(12, 20, 244, 221);
    c.fillStyle = "#202829";
    c.font = "900 32px sans-serif";
    c.fillText("RIDGE", 28, 59);
    c.fillRect(25, 70, 208, 3);
    for (let i = 0; i < 25; i++)
      c.fillRect(27 + i * 8, 90, 1 + ((i * i) % 6), 73);
    c.font = "bold 20px monospace";
    c.fillText("07 93 01 14 67", 33, 195);
    c.translate(377, 128);
    c.rotate(Math.PI / 4);
    c.fillStyle = "#efe1bd";
    c.fillRect(-83, -83, 166, 166);
    c.fillStyle = "#ba4220";
    c.fillRect(-75, -75, 150, 150);
    c.rotate(-Math.PI / 4);
    c.fillStyle = "#faf2db";
    c.font = "900 89px sans-serif";
    c.fillText("!", -16, 24);
  });
  const bay = plate(0, (c) => {
    c.fillStyle = "#263c40";
    c.fillRect(5, 5, 502, 246);
    c.fillStyle = "#e0ddc4";
    c.font = "900 78px sans-serif";
    c.fillText("RECEIVING", 32, 109, 435);
    c.fillStyle = "#ecac4e";
    c.fillRect(32, 131, 441, 8);
    c.font = "bold 39px monospace";
    c.fillText("BAY 02  /  WEST", 33, 206);
  });
  let unit = 0;
  for (const [x, z] of freightEdges) {
    const manifest = serial(unit++, 400 + Math.abs(x * z));
    for (const k of [-1, 1]) {
      const turn = k < 0 ? Math.PI : 0;
      // The number and inspection seal span seven and three whole ribs.
      manifest(
        x + k * 1.92,
        2.411,
        z + k * 1.326,
        1.68,
        0.48,
        turn,
        true,
        0.51,
      );
      tag(x - 2.16, 1.426, z + k * 1.326, 0.72, 0.36, turn, true);
      manifest(x + 3.103 * k, 1.48, z - 0.64, 0.59, 0.39, (k * Math.PI) / 2);
      tag(x + 3.103 * k, 1.73, z + 0.63, 0.442, 0.238, (k * Math.PI) / 2);
    }
  }
  spillwayWarnings(yard);
  bay(-17, 2.49, 9.512, 2.81, 1.41);
  bay(-9, 2.51, -3.512, 2.38, 1.19, Math.PI);
}
