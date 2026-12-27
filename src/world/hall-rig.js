import * as T from "three";

// The lifting trolley parks above the inspection apron. Keep the lanes
// below it open, including the sight line from the gallery to the gate.
export function maintenanceRig({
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
}) {
  const x = 11.94,
    z = -7.55;
  for (const side of [-1, 1]) {
    const rail = 13 + side * 5.96;
    b(metal, rail, 7.15, -7, 0.14, 0.49, 12);
    for (const height of [6.9, 7.4])
      b(sheet, rail, height, -7, 0.49, 0.068, 12);
    for (const dz of [-11.2, -7.55, -4.3]) {
      b(metal, rail, 6.83, dz, 1.07, 0.15, 0.25);
      pipe(
        metal,
        [rail + side * 0.49, 5.75, dz],
        [rail - side * 0.45, 6.82, dz],
        0.077,
      );
    }
    const track = z + side * 0.42;
    b(gold, 13, 7.79, track, 12.41, 0.57, 0.17);
    for (const y of [7.49, 8.09]) b(metal, 13, y, track, 12.56, 0.075, 0.36);
    for (let i = 0; i < 16; i++)
      b(gold, 7.1 + i * 0.78, 7.79, track, 0.07, 0.55, 0.31);
    b(metal, x, 7.39, track, 1.53, 0.14, 0.54);
    for (const dx of [-0.56, 0.56]) {
      pipe(
        gasket,
        [x + dx, 7.69, track + 0.085],
        [x + dx, 7.69, track + 0.26],
        0.15,
        16,
      );
      pipe(
        steel,
        [x + dx, 7.69, track + 0.26],
        [x + dx, 7.69, track + 0.28],
        0.059,
        8,
      );
    }
    // Twin suspension cables feed through the lower sheave.
    for (const offset of [-0.047, 0.047])
      pipe(
        gasket,
        [x + side * 0.29, 7.17, z + offset],
        [x + side * 0.17, 4.35, z + offset],
        0.014,
        6,
      );
    b(gold, x, 4.39, z + 0.106 * side, 0.44, 0.49, 0.059, 0.046);
    pipe(
      gasket,
      [x, 4.45, z + 0.13 * side],
      [x, 4.45, z + 0.155 * side],
      0.106,
      16,
    );
    pipe(
      steel,
      [x, 4.45, z + 0.15 * side],
      [x, 4.45, z + 0.17 * side],
      0.058,
      6,
    );
  }
  pipe(metal, [x - 0.64, 7.21, z], [x + 0.64, 7.21, z], 0.234, 24);
  for (let i = 0; i < 9; i++) {
    const u = x - 0.4 + 0.095 * i;
    pipe(gasket, [u, 7.21, z], [u + 0.04, 7.21, z], 0.25, 24);
  }
  pipe(steel, [x, 4.17, z], [x, 4, z], 0.078, 12);
  conduit(
    red,
    [
      [x, 4.05, z],
      [x, 3.98, z],
      [x - 0.134, 3.83, z],
      [x - 0.042, 3.71, z],
      [x + 0.1, 3.74, z],
      [x + 0.15, 3.865, z],
    ],
    0.049,
  );
  pipe(steel, [x, 3.97, z], [x + 0.148, 3.84, z], 0.013, 6);
  // Travelling power loops hanging from a messenger wire.
  pipe(metal, [7, 7.42, z + 0.71], [x, 7.42, z + 0.71], 0.028);
  for (let i = 0; i < 6; i++) {
    const u = 7.15 + i * 0.77;
    b(gasket, u, 7.42, z + 0.71, 0.11, 0.13, 0.106);
    conduit(
      gasket,
      [
        [u, 7.42, z + 0.71],
        [u + 0.09, 6.87, z + 0.74],
        [u + 0.37, 6.64 - 0.13 * Math.sin(i), z + 0.76],
        [u + 0.72, 6.98, z + 0.74],
        [u + 0.77, 7.42, z + 0.71],
      ],
      0.021,
    );
  }
  // Dark powder coat over the same weathered steel as the access door.
  const housing = sheet.clone();
  housing.color.setHex(0x465854);
  housing.metalness = 0.19;
  housing.roughness = 0.93;
  housing.normalScale.setScalar(0.55);
  // Local disconnect cabinets on the solid walls either side of the door.
  for (const side of [-1, 1]) {
    const dz = -7 + side * 2.99;
    for (let i = 0; i < 3; i++) {
      const u = dz - 0.17 + i * 0.15;
      conduit(
        i ? gasket : steel,
        [
          [19.01, 2.1, u],
          [19, 3.19, u],
          [18.79, 3.64, u],
          [18.17, 3.86, u],
          [18.17, 4.45, u],
        ],
        0.03,
      );
    }
    b(housing, 18.994, 1.65, dz, 0.37, 1.4, 0.91, 0.012);
    for (const edge of [-1, 1]) {
      const flank = dz + edge * 0.456;
      for (let j = 0; j < 6; j++) {
        const h = 1.12 + j * 0.055;
        b(gasket, 18.99, h, flank, 0.239, 0.023, 0.006);
        b(
          housing,
          18.99,
          h + 0.015,
          flank + edge * 0.006,
          0.25,
          0.012,
          0.02,
        ).rotation.x = edge * 0.35;
      }
      for (const h of [1.035, 2.273])
        for (const x of [18.865, 19.12])
          pipe(steel, [x, h, flank], [x, h, flank + edge * 0.008], 0.013, 6);
    }
    b(gasket, 18.797, 1.65, dz, 0.032, 1.33, 0.84);
    b(housing, 18.766, 1.65, dz, 0.049, 1.3, 0.816, 0.009);
    for (const k of [-1, 1]) {
      for (const h of [1.052, 2.246])
        pipe(
          steel,
          [18.746, h, dz + k * 0.355],
          [18.732, h, dz + k * 0.355],
          0.014,
          6,
        );
      b(steel, 18.733, 1.66 + k * 0.16, dz - 0.341, 0.043, 0.039, 0.037);
    }
    pipe(
      steel,
      [18.712, 1.49, dz - 0.341],
      [18.712, 1.83, dz - 0.341],
      0.017,
      10,
    );
    for (let i = 0; i < 7; i++)
      b(gasket, 18.728, 1.13 + i * 0.04, dz, 0.04, 0.019, 0.53);
    b(steel, 18.734, 1.91, dz, 0.022, 0.32, 0.568, 0.008);
    b(metal, 18.711, 1.91, dz, 0.059, 0.29, 0.53);
    for (const u of [-0.156, 0, 0.156]) {
      pipe(steel, [18.69, 1.91, dz + u], [18.666, 1.91, dz + u], 0.062, 16);
      b(enamel, 18.679, 1.81, dz + u, 0.008, 0.024, 0.094);
    }
    for (let j = 0; j < 3; j++)
      pipe(
        j === 0 ? red : steel,
        [18.69, 1.91, dz - 0.156 + j * 0.156],
        [18.63, 1.91, dz - 0.156 + j * 0.156],
        0.046,
      );
    for (const k of [-1, 1])
      pipe(
        steel,
        [18.748, 1.65 + 0.36 * k, dz + 0.384],
        [18.748, 1.81 + 0.36 * k, dz + 0.384],
        0.035,
      );
  }
  // Exposed feeder trunk and terminal boxes along the plinth.
  for (let i = 0; i < 3; i++) {
    const u = 12.01 + i * 0.054;
    conduit(
      i === 1 ? enamel : gasket,
      [
        [u, 1.41, -11.97],
        [u, 0.53, -11.8],
        [u, 0.14, -11.69],
        [u, 0.041, -11.19],
        [u, 0.041, -9.41],
        [u, 0.11, -9.14],
        [11.96, 0.29, -9.02],
      ],
      0.025,
    );
  }
  for (let i = 0; i < 4; i++)
    b(steel, 12.054, 0.069, -11.08 + i * 0.492, 0.235, 0.015, 0.048);
  b(sheet, 11.967, 0.318, -9.02, 0.089, 0.37, 0.45, 0.025);
  for (const side of [-1, 1])
    for (const k of [-1, 1])
      pipe(
        steel,
        [12, 0.318 + k * 0.134, -9.02 + side * 0.18],
        [12.042, 0.318 + k * 0.134, -9.02 + side * 0.18],
        0.021,
        6,
      );
  for (let i = 0; i < 8; i++) {
    const u = -12.25 + i * 1.5;
    pipe(metal, [19.17, 3.32, u], [17.55, 4.4, u], 0.054, 6);
  }

  // Torn roller shutter. Its lowest bent corner stays above 2.6 metres.
  for (const side of [-1, 1]) {
    const u = 14 + side * 1.94;
    b(metal, u, 3.21, -13.02, 0.087, 1.34, 0.11);
    pipe(steel, [u, 3.16, -13.14], [u, 3.86, -13.14], 0.032);
    pipe(metal, [u - 0.11, 3.9, -13.22], [u + 0.11, 3.9, -13.22], 0.245, 20);
  }
  pipe(sheet, [12, 3.9, -13.22], [16, 3.9, -13.22], 0.201, 24);
  for (let i = 0; i < 7; i++) {
    const h = 3.63 - i * 0.135;
    const width = [3.88, 3.88, 3.88, 2.38, 1.18, 3.88, 0.8][i];
    const u =
      i < 3 || i === 5
        ? 14
        : i === 4
          ? 15.94 - width * 0.5
          : 12.06 + width * 0.5;
    const roll = i < 3 ? 0 : i === 5 ? -0.046 : 0.065;
    b(sheet, u, h, -13.045, width, 0.119, 0.052).rotation.z = roll;
    b(
      i === 5 ? gold : metal,
      u,
      h - 0.054,
      -13.008,
      width,
      0.038,
      0.045,
    ).rotation.z = roll;
  }
  for (const x of [6.86, 9.75, 16.25, 19.12]) {
    for (const z of [-12.78, -1.22]) {
      b(sheet, x, 7.53, z, 0.24, 5.94, 0.18);
      for (const k of [-1, 1]) {
        b(metal, x + k * 0.14, 7.53, z, 0.055, 5.94, 0.32);
        for (const h of [4.67, 7.46, 10.22])
          b(metal, x, h, z, 0.406, 0.167, 0.355);
      }
    }
  }
}
