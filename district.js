// Static scenery fitted to level coordinates. Instances with walkable access
// share footprints with the player, navigation field and overhead map.
const layout = {
  covered_car: [
    [-17.8, 0, -20.9, 1.86, 1.48, 4.45, Math.PI / 2],
    [17.85, 0, 10.65, 1.92, 1.53, 4.5, 0],
    [-9, 0, 21.6, 1.87, 1.5, 4.4, Math.PI / 2],
  ],
  metal_trash_can: [
    [18.9, 0, -17, 2, 1.23, 0.59, Math.PI / 2],
    [-18.88, 0, 12.66, 2, 1.23, 0.59, -Math.PI / 2],
  ],
  trashbag: [
    [-18.8, 0, 14.1, 0.62, 0.62, 0.58, 1],
    [19.02, 0, -15.52, 0.61, 0.67, 0.55, 0.3],
    [-18.1, 0, 13.55, 0.52, 0.55, 0.44, 0.2],
  ],
  floodlights: [
    [-19.92, 0, 17, 1.12, 6.2, 0.61, 0],
    [19.87, 0, 2, 1.12, 6.2, 0.61, Math.PI],
    [19.91, 0, 18, 1.1, 6.2, 0.61, Math.PI],
    [-19.91, 0, -11, 1.1, 6.2, 0.61, 0],
    [-3.7, 0, 22.99, 1.1, 6.2, 0.61, Math.PI / 2],
    [4.7, 0, -23, 1.1, 6.2, 0.61, -Math.PI / 2],
  ],
  security_light: [
    [-6.8, 4.3, 6.3, 0.44, 0.67, 0.48, Math.PI / 2],
    [6.28, 4.28, -3.96, 0.44, 0.67, 0.48, -Math.PI / 2],
    [-2.9, 4.22, -14.72, 0.46, 0.72, 0.49, 0],
    [-8, 4.22, -14.72, 0.46, 0.72, 0.49, 0],
  ],
  cardboard_box_01: [
    [1.04, 2.74, -11, 0.58, 0.51, 0.74, 0.1],
    [-7.12, 2.74, 15, 0.5, 0.46, 0.65, -0.19],
    [9.4, 1.35, 14, 0.6, 0.46, 0.7, 0.14],
    [-14.62, 1.35, 1, 0.59, 0.53, 0.75, 0.16],
  ],
  old_tyre: [
    [-13.51, 0, 19.05, 0.68, 0.69, 0.22, 0.1],
    [-12.78, 0, 19, 0.64, 0.65, 0.23, -0.08],
    [14.22, 0, -16.38, 0.71, 0.72, 0.21, 0],
  ],
  cement_bag: [
    [-5.62, 1.35, 14.85, 0.63, 0.23, 0.87, 0.32],
    [-5.62, 1.56, 14.8, 0.6, 0.22, 0.86, -0.05],
    [8.42, 1.35, -19, 0.62, 0.25, 0.84, -0.12],
  ],
  water_manhole_cover: [
    [-1.75, -0.064, 15.3, 0.86, 0.08, 0.86, 0],
    [2.25, -0.064, -3.4, 0.86, 0.08, 0.86, 0],
    [-9.65, -0.064, -6, 0.86, 0.08, 0.86, 0],
  ],
  rollershutter_door: [[-5, 0, -14.83, 5.25, 4.34, 0.34, 0]],
};
// Keep the procedural masts in the original collision order, while
// only sending the imported meshes to the GLTF loader.
export const { floodlights, ...scenery } = layout;
export function footprints(blocks) {
  for (const [name, instances] of Object.entries(layout)) {
    if (name === "water_manhole_cover") continue;
    for (const [x, y, z, w, h, d, a] of instances) {
      if (y > 3) continue;
      const swap = Math.abs(Math.sin(a)) > 0.8;
      blocks.push({
        x,
        z,
        w: (swap ? d : w) / 2,
        d: (swap ? w : d) / 2,
        h: h + y,
      });
    }
  }
  blocks.push({ x: 5.35, z: 16.65, w: 0.62, d: 0.46, h: 1.95 });
}

// Surround the stacks with access platforms, cage rails and service runs.
export function refinery({ yard, box, rod, metal, gold, dark }) {
  for (let i = 0; i < 4; i++) {
    const x = 5 + i * 3,
      top = 17 + (i % 2) * 4;
    for (const h of [9, top - 4, top - 0.4]) {
      rod(yard, metal, [x, h, -30], [x, h + 0.13, -30], 1.34, 24);
      for (let j = 0; j < 14; j++) {
        const a = (j * Math.PI) / 7,
          b = ((j + 1) * Math.PI) / 7;
        const p = [x + 1.26 * Math.cos(a), h, -30 + 1.26 * Math.sin(a)];
        const q = [x + 1.26 * Math.cos(b), h + 0.94, -30 + 1.26 * Math.sin(b)];
        rod(yard, metal, p, [p[0], h + 0.94, p[2]], 0.024, 5);
        rod(yard, gold, [p[0], h + 0.94, p[2]], q, 0.026, 5);
      }
    }
    for (const s of [-1, 1])
      rod(
        yard,
        metal,
        [x + s * 0.23, 4, -28.87],
        [x + s * 0.23, top, -28.87],
        0.034,
        6,
      );
    for (let y = 4; y < top; y += 0.37)
      box(yard, metal, x, y, -28.87, 0.52, 0.036, 0.05);
    rod(yard, dark, [x, top, -30], [x, top + 0.16, -30], 1.047, 24);
  }
  for (const x of [-40, 37]) {
    for (let n = 0; n < 6; n++) {
      const z = -25 + 10 * n,
        h = 6 + ((n * 17 + Math.abs(x)) % 7);
      box(yard, metal, x, h / 2, z, 7, h, 9.8);
      for (let k = -3; k <= 3; k++)
        box(
          yard,
          dark,
          x - Math.sign(x) * 3.5,
          h - 1.3,
          z + k * 1.3,
          0.12,
          1.28,
          1.17,
        );
      for (const sign of [-1, 1])
        rod(
          yard,
          metal,
          [x, h, z + sign],
          [x, h + 1.5 + 0.37 * n, z + sign],
          0.26,
        );
    }
  }
}
