// Extents in fitted GLB metres, +Z points towards the fork tips. Keep the
// seat, ram uprights and roof separate so a ray can cross the open cab.
// Each row gives X/Z centre, half width/depth, top and optional underside.
export const vehicles = [
  [-29, 0, -19, 1.48, 2.52, 4.15, 0],
  [4.25, 0, 12.55, 1.48, 2.52, 4.15, Math.PI / 2],
  [-9.65, 0, 6.55, 1.42, 2.4, 4, 0],
  [22.4, 0, -15.9, 1.4, 2.4, 4, Math.PI / 2],
];
const parts = [
  [0, -1.185, 0.603, 0.87, 1.19], // engine and counterweight
  [0, 0.16, 0.633, 0.504, 0.78], // step and front wheels
  [0, -1.675, 0.436, 0.229, 1.68, 1.17], // propane cylinder
  [0, -0.8, 0.244, 0.114, 1.93, 1.14], // seat back
  [0, -0.561, 0.252, 0.263, 1.245, 0.97],
  [0, 0.198, 0.195, 0.133, 1.566, 0.73], // steering column
  [0, -0.418, 0.561, 1.024, 2.38, 2.226], // roof
  [0, 0.805, 0.57, 0.099, 1.422, 0.144], // fork carriage
];
for (const side of [-1, 1]) {
  parts.push(
    [0.475 * side, -1.36, 0.046, 0.057, 2.28, 1.08],
    [0.49 * side, 0.453, 0.053, 0.088, 2.28, 0.72],
    [0.398 * side, 0.679, 0.157, 0.148, 2.229, 0.136],
    [0.306 * side, 1.482, 0.058, 0.593, 0.087, 0.019],
  );
}

export function forkliftCollision(rows = vehicles) {
  return rows.flatMap(([x, y, z, w, h, d, angle = 0]) => {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const sx = w / 1.48,
      sy = h / 2.52,
      sz = d / 4.15;
    return parts.map(([u, v, r, t, high, low = 0]) => ({
      x: x + c * u * sx + s * v * sz,
      z: z - s * u * sx + c * v * sz,
      w: Math.abs(c) * r * sx + Math.abs(s) * t * sz,
      d: Math.abs(s) * r * sx + Math.abs(c) * t * sz,
      h: y + high * sy,
      ...(low ? { minY: y + low * sy } : {}),
      ...(high < 0.1 ? { walkable: true } : {}),
    }));
  });
}
