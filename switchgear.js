// Cabinet footprint from the 1.48 m scan. The cover and gland rail sit on
// the actual top and rear planes, with the access door facing the lane.
export function switchgear(
  { yard, box, rod, metal, dark, sheet, paint },
  x,
  z,
) {
  const b = (m, a, h, d, w, H, D) => box(yard, m, x + a, h, z + d, w, H, D);
  b(metal, 0, 0.07, 0, 1.21, 0.14, 0.56);
  b(metal, 0, 1.624, 0, 1.28, 0.025, 0.62);
  for (const side of [-1, 1]) {
    b(dark, side * 0.576, 0.81, 0.278, 0.047, 1.34, 0.039);
    for (const y of [0.22, 0.86, 1.43])
      b(sheet, side * 0.576, y, 0.303, 0.025, 0.025, 0.018);
    for (let j = 0; j < 7; j++) {
      b(dark, side * 0.601, 1.03 + j * 0.051, 0, 0.024, 0.029, 0.28);
      b(
        metal,
        side * 0.615,
        1.05 + j * 0.051,
        0,
        0.038,
        0.016,
        0.3,
      ).rotation.z = side * -0.27;
    }
  }
  b(metal, 0.27, 1.11, 0.321, 0.375, 0.46, 0.115);
  b(dark, 0.27, 1.11, 0.38, 0.344, 0.419, 0.015);
  b(sheet, 0.27, 1.11, 0.393, 0.32, 0.396, 0.013);
  b(paint, 0.27, 1.21, 0.404, 0.22, 0.059, 0.012);
  for (const a of [0.19, 0.33]) {
    rod(
      yard,
      metal,
      [x + a, 0, z + 0.335],
      [x + a, 0.94, z + 0.335],
      0.031,
      12,
    );
    for (const y of [0.14, 0.58, 0.86])
      rod(
        yard,
        sheet,
        [x + a, y, z + 0.335],
        [x + a, y + 0.042, z + 0.335],
        0.044,
        10,
      );
  }
  for (const y of [0.16, 0.6]) b(dark, 0.26, y, 0.303, 0.272, 0.038, 0.063);
}
