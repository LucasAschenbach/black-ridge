// Yard transformer on a 1.31 m square timber skid. y is the skid's top.
export function transformer({
  yard,
  box,
  rod,
  metal,
  dark,
  sheet,
  paint,
  transitCover,
}) {
  const B = (m, x, y, z, w, h, d, r) =>
    box(yard, m, x, y, z, w, h, d, r >= 0.03 ? r : 0);
  const R = (m, x, y, z, X, Y, Z, r, n) =>
    rod(yard, m, [x, y, z], [X, Y, Z], r, n);
  for (const a of [-0.34, 0.34]) B(dark, a, 0.034, 0, 0.09, 0.068, 0.92);
  // Cast tank: broad rounded shell with a distinct lower sump and lid.
  B(dark, 0, 0.57, 0, 0.88, 0.91, 0.88, 0.075);
  B(metal, 0, 0.135, 0, 0.96, 0.14, 0.96, 0.035);
  B(sheet, 0, 1.045, 0, 0.93, 0.12, 0.93, 0.035);
  B(dark, 0, 1.125, 0, 0.79, 0.06, 0.79, 0.018);
  // Cooling fins around all four faces, with top and bottom manifolds.
  for (const side of [-1, 1])
    for (let i = 0; i < 13; i++) {
      const t = -0.38 + i * 0.0633;
      B(metal, t, 0.59, side * 0.48, 0.021, 0.72, 0.11, 0.004);
      B(metal, side * 0.48, 0.59, t, 0.11, 0.72, 0.021, 0.004);
    }
  for (const h of [0.22, 0.94]) {
    B(metal, 0, h, 0.477, 0.84, 0.035, 0.035, 0.006);
    B(metal, 0.477, h, 0, 0.035, 0.035, 0.84, 0.006);
  }
  // Lid bolts and four lifting eyes.
  for (const a of [-0.37, 0.37])
    for (const b of [-0.37, 0.37]) R(sheet, a, 1.12, b, a, 1.155, b, 0.014, 8);
  for (const a of [-0.34, 0.34])
    for (const b of [-0.34, 0.34]) {
      B(paint, a, 1.19, b, 0.11, 0.13, 0.1, 0.016);
      R(sheet, a, 1.19, b, a, 1.29, b, 0.019, 10);
    }
  // The removable terminal extensions stay off the covered units in transit.
  for (const a of [-0.22, 0, 0.22]) {
    B(dark, a, 1.18, -0.17, 0.11, 0.07, 0.11, 0.015);
    for (let j = 0; j < (transitCover ? 3 : 4); j++)
      R(
        sheet,
        a,
        1.22 + j * 0.035,
        -0.17,
        a,
        1.24 + j * 0.035,
        -0.17,
        0.06 - j * 0.006,
        10,
      );
    R(metal, a, 1.19, -0.17, a, transitCover ? 1.31 : 1.35, -0.17, 0.012, 8);
  }
  // Sump drain, inspection cover and cable conduit on the near face.
  B(sheet, -0.28, 0.4, -0.534, 0.2, 0.17, 0.025, 0.018);
  for (const a of [-0.35, -0.21])
    for (const h of [0.34, 0.46]) R(metal, a, h, -0.54, a, h, -0.55, 0.009, 8);
  R(metal, 0.32, 0.2, -0.44, 0.32, 0.36, -0.44, 0.023, 10);
  R(metal, 0.32, 0.36, -0.44, 0.42, 0.42, -0.44, 0.023, 10);
}
