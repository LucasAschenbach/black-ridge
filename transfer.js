import * as T from "three";

// Beyond the retaining wall, offset rows of storage tanks break the horizon.
export function tankFarm({
  yard,
  box,
  rod,
  metal,
  dark,
  gold,
  surface,
  label,
}) {
  const zinc = surface("rusty_metal_sheet", 0xc6c5b5, 0.32, 3);
  const red = surface("rusty_metal_03", 0xaf4d31, 0.23, 2);
  const b = (...a) => box(yard, ...a);
  const tube = (...a) => rod(yard, ...a);
  for (const [x, z, h, r] of [
    [-26, 33, 13, 5],
    [-14, 32, 9, 5],
    [-4, 48, 16, 4.6],
    [5.5, 33, 13, 5],
    [18.2, 36, 9, 4.5],
    [26, 42, 17, 6],
  ]) {
    const ring = (y, rad, m, t) => {
      const o = new T.Mesh(new T.TorusGeometry(rad, t, 6, 64), m);
      o.rotation.x = Math.PI / 2;
      o.position.set(x, y, z);
      yard.add(o);
    };
    tube(zinc, [x, 0, z], [x, h, z], r, 64);
    tube(red, [x, h - 2.6, z], [x, h - 1.52, z], r + 0.012, 64);
    for (let y = h; y > 3; y -= 1.48) ring(y, r, zinc, 0.047);
    for (const y of [h + 0.51, h + 1.04]) ring(y, r - 0.075, red, 0.034);
    for (let i = 0; i < 32; i++) {
      const a = (i * Math.PI) / 16;
      b(
        metal,
        x + (r - 0.075) * Math.cos(a),
        h + 0.55,
        z + (r - 0.075) * Math.sin(a),
        0.052,
        1.1,
        0.052,
      );
    }
    for (let k = 0; k < 3; k++) {
      const px = x - 1.4 + k * 0.46;
      tube(
        k === 1 ? red : metal,
        [px, 2, z - r - 0.28],
        [px, h + 0.57, z - r - 0.28],
        0.129,
        12,
      );
      tube(
        metal,
        [px, h + 0.57, z - r - 0.41],
        [px, h + 0.57, z - r + 1.7],
        0.132,
      );
    }
    for (let y = 3; y < h; y += 2)
      b(dark, x - 0.94, y, z - r - 0.17, 1.56, 0.105, 0.65);
    for (const dx of [0.86, 1.52])
      b(metal, x + dx, (h + 1.2) / 2, z - r - 0.15, 0.058, h + 1.2, 0.072);
    for (let y = 3; y < h + 0.95; y += 0.34)
      b(metal, x + 1.19, y, z - r - 0.15, 0.68, 0.038, 0.042);
    b(metal, x, h + 0.24, z, 1.7, 0.48, 1.2);
    tube(metal, [x, h, z], [x, h + 1.7, z], 0.155);
  }
  // Low galleries carry service pipes between the tanks.
  for (const z of [25.1, 26.5]) {
    b(metal, -5, 6.75, z, 55, 0.32, 0.28);
    tube(gold, [-32, 7.18, z], [22, 7.18, z], 0.26, 20);
    for (let x = -31; x <= 21; x += 4) {
      b(metal, x, 3.5, z, 0.26, 7, 0.26);
      tube(metal, [x - 1.8, 6.67, z], [x, 4.5, z], 0.082);
      tube(metal, [x + 1.8, 6.67, z], [x, 4.5, z], 0.082);
      b(metal, x, 6.68, 25.8, 0.38, 0.24, 1.88);
    }
  }
  for (let x = -32; x <= 20; x += 4) {
    b(zinc, x, 2, 23.5, 0.21, 4.24, 0.23);
    tube(metal, [x, 4, 23.5], [x, 5.16, 23.84], 0.043);
  }
  for (let i = 0; i < 5; i++)
    tube(
      dark,
      [-32, 4.15 + i * 0.23, 23.55 + i * 0.068],
      [20, 4.15 + i * 0.23, 23.55 + i * 0.068],
      0.013,
      5,
    );
  for (const x of [-22, -6, 10]) {
    b(metal, x, 2.05, 23.35, 3.6, 1.55, 0.11);
    b(red, x + 1.18, 2.05, 23.27, 1.12, 1.55, 0.07);
    label("07", x + 1.18, 2.05, 23.22, 0.95, 0.93, "#eee5cd", Math.PI);
    label("SOUTH", x - 0.55, 2.24, 23.27, 1.68, 0.45, "#eee5cd", Math.PI);
    label("TANK FARM", x - 0.55, 1.81, 23.27, 1.68, 0.28, "#d5c5a3", Math.PI);
  }
}
