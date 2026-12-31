// Dimensions in metres, shared by the rendered headers and collision map.
export const returnStands = [-10.88, -3.04];
export const risers = [
  [17.5, 0.406],
  [18.44, 0.362],
];
export const bend = 0.665,
  tangent = 2.49;
export function headerLayout(z) {
  const side = z < -7 ? -1 : 1;
  const fx = side < 0 ? -0.79 : -0.91;
  return { side, wallZ: -7 + side * 6, fx, fz: Math.sqrt(1 - fx * fx) };
}

export function headerCollision(z) {
  const { side, wallZ, fx, fz } = headerLayout(z);
  const blocks = [];
  for (const [x, r] of risers) {
    const flange = r + 0.086;
    const h = tangent + bend + r;
    blocks.push({ x, z, w: flange, d: flange, minY: 0.47, h });
    // Preserve the passage under the horizontal run, including on the slab.
    blocks.push({
      x,
      z: (z + wallZ) / 2,
      w: flange,
      d: Math.abs(wallZ - z) / 2,
      minY: tangent,
      h,
    });
  }
  // The wheel projects diagonally into the aisle. Bound the rim and hub
  // separately from the higher gauge and the wall-mounted disconnect.
  const x = risers[0][0];
  blocks.push(
    {
      x: x + fx * 0.67,
      z: z + fz * 0.67,
      w: 0.27,
      d: 0.33,
      minY: 0.82,
      h: 1.41,
    },
    {
      x: x + fx * 0.58,
      z: z + fz * 0.58,
      w: 0.16,
      d: 0.18,
      minY: 2.28,
      h: 2.85,
    },
    { x: 18.9, z: -7 + side * 2.99, w: 0.28, d: 0.48, minY: 0.95, h: 2.35 },
  );
  return blocks;
}
