import * as T from "three";

// Beyond the retaining wall, offset rows of storage tanks break the horizon.
export function tankFarm({
  yard,
  box,
  rod,
  metal,
  dark,
  gold,
  galvanized,
  surface,
  label,
}) {
  const zinc = surface("rusty_metal_sheet", 0xa2abb1, 0.36, 3);
  const red = surface("rusty_metal_03", 0x913331, 0.26, 2);
  // Rain tracks below the tank lip. Keep the streaks continuous across
  // each painted band using the circumferential coordinate of the shell.
  for (const material of [zinc, red]) {
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
        #include <map_fragment>
        float theta=vMapUv.x*(12./MAP_TILING);
        float wash=texture2D(map,vec2(theta,lightPosition.y*.059)).r;
        float seam=abs(fract(theta+.5)-.5);
        float seamAO=1.-smoothstep(.003,.019,seam);
        float scale=texture2D(map,vec2(theta*3.4,lightPosition.y*.19)).g;
        float rain=1.-smoothstep(.19,.57,wash+.24*scale);
        diffuseColor.rgb*=1.-.46*rain-.41*seamAO;
        diffuseColor.rgb*=vec3(.79,.84,.88)+scale*.33;
      `,
      );
    };
    material.defines = {
      ...material.defines,
      MAP_TILING: material === zinc ? "3." : "2.",
    };
  }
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
    for (let y = h; y > 3; y -= 1.48)
      ring(y, r, metal, y === h ? 0.073 : 0.026);
    for (const y of [h + 0.51, h + 1.04])
      ring(y, r - 0.075, y > h + 0.85 ? gold : zinc, 0.036);
    ring(h - 0.13, r, dark, 0.046);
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
      for (let y = h - 0.44; y > 5.6; y -= 3.32)
        tube(
          metal,
          [px, y - 0.067, z - r - 0.28],
          [px, y + 0.067, z - r - 0.28],
          0.172,
          10,
        );
    }
    for (let y = 3; y < h; y += 2)
      b(dark, x - 0.94, y, z - r - 0.17, 1.56, 0.105, 0.65);
    for (const dx of [0.86, 1.52])
      b(metal, x + dx, (h + 1.2) / 2, z - r - 0.15, 0.058, h + 1.2, 0.072);
    for (let y = 3; y < h + 0.95; y += 0.34)
      b(metal, x + 1.19, y, z - r - 0.15, 0.68, 0.038, 0.042);
    // Ladder stand-offs and safety cage above the pipe deck.
    for (let y = h + 0.72; y >= 6.8; y -= 1.12) {
      for (const dx of [0.86, 1.52])
        b(metal, x + dx, y - 0.92, z - r + 0.09, 0.07, 0.07, 0.57);
      const hoop = new T.Mesh(
        new T.TorusGeometry(0.45, 0.024, 4, 12, Math.PI),
        galvanized,
      );
      hoop.rotation.x = -Math.PI * 0.5;
      hoop.position.set(x + 1.19, y, z - r - 0.15);
      yard.add(hoop);
      b(metal, x + 1.19, y, z - r - 0.15, 0.93, 0.039, 0.05);
    }
    for (const a of [0.48, Math.PI * 0.5, Math.PI - 0.48]) {
      const length = 1.12 * Math.floor((h + 0.72 - 6.8) / 1.12);
      b(
        metal,
        x + 1.19 + 0.45 * Math.cos(a),
        h + 0.72 - length / 2,
        z - r - 0.15 - 0.45 * Math.sin(a),
        0.037,
        length,
        0.033,
      );
    }
    b(metal, x, h + 0.24, z, 1.7, 0.48, 1.2);
    tube(metal, [x, h, z], [x, h + 1.7, z], 0.155);
  }
  // Low galleries carry service pipes between the tanks.
  for (const z of [25.1, 26.5]) {
    b(metal, -5, 6.75, z, 55, 0.32, 0.28);
    tube(gold, [-32, 7.18, z], [22, 7.18, z], 0.26, 20);
    for (const y of [6.57, 6.918]) b(dark, -5, y, z, 55, 0.053, 0.41);
    for (let x = -31; x <= 21; x += 4) {
      b(metal, x, 3.5, z, 0.26, 7, 0.26);
      // Cast split support shoes, independent from the pipe flanges.
      tube(dark, [x - 0.066, 7.18, z], [x + 0.066, 7.18, z], 0.307, 14);
      b(galvanized, x, 6.984, z, 0.19, 0.12, 0.58);
      b(galvanized, x, 6.47, z - 0.153, 0.48, 0.53, 0.066);
      b(dark, x, 4.52, z, 0.348, 0.183, 0.36);
      tube(metal, [x - 1.8, 6.67, z], [x, 4.5, z], 0.082);
      tube(metal, [x + 1.8, 6.67, z], [x, 4.5, z], 0.082);
      if (z > 26) continue;
      b(metal, x, 6.68, 25.8, 0.38, 0.24, 1.88);
      b(metal, x, 7.41, 26.24, 0.138, 1.34, 0.138);
      b(dark, x, 8, 25.83, 0.24, 0.093, 1.48);
      for (const dx of [x + 1, x + 3]) {
        if (dx > 22) continue;
        tube(metal, [dx - 0.041, 7.18, z], [dx + 0.041, 7.18, z], 0.281, 14);
      }
      if ((x + 31) % 8 !== 0) continue;
      const j = x + 0.61;
      for (const dx of [-0.058, 0.058])
        tube(
          galvanized,
          [j + dx - 0.035, 7.18, z],
          [j + dx + 0.035, 7.18, z],
          0.345,
          16,
        );
      tube(dark, [j - 0.03, 7.18, z], [j + 0.03, 7.18, z], 0.315, 14);
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI) / 4,
          y = 7.18 + Math.cos(a) * 0.302,
          d = z - Math.sin(a) * 0.302;
        tube(metal, [j - 0.124, y, d], [j + 0.124, y, d], 0.037, 6);
      }
    }
  }
  // Boxed-in maintenance walk above the mains, with a continuous
  // toe plate. Tall posts are paired with the truss below.
  b(dark, -5, 8.084, 25.79, 54.46, 0.092, 1.54);
  b(metal, -5, 8.161, 25.04, 54.46, 0.255, 0.089);
  for (let x = -32; x <= 22; x += 2)
    b(metal, x, 8.61, 25.08, 0.063, 1.13, 0.061);
  for (const y of [8.64, 9.17]) b(metal, -5, y, 25.08, 54.09, 0.046, 0.054);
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
    // Both halves of the enamel sign sit on two wall-mounted channels.
    b(metal, x, 2.05, 23.396, 3.6, 1.55, 0.052);
    b(red, x + 1.18, 2.05, 23.356, 1.12, 1.55, 0.032);
    for (const side of [-1, 1]) {
      b(dark, x, 2.05 + side * 0.621, 23.467, 3.83, 0.106, 0.094);
      b(galvanized, x, 2.05 + side * 0.779, 23.391, 3.63, 0.023, 0.121);
      for (const dx of [-1.72, 0.69, 1.66]) {
        const face = dx < 0 ? 23.37 : 23.34,
          y = 2.05 + side * 0.621;
        tube(
          dark,
          [x + dx, y, face + 0.003],
          [x + dx, y, face - 0.005],
          0.036,
          10,
        );
        tube(
          galvanized,
          [x + dx, y, face - 0.004],
          [x + dx, y, face - 0.026],
          0.022,
          6,
        );
      }
    }
    label("07", x + 1.18, 2.05, 23.336, 0.86, 0.91, "#dfd6bf", Math.PI);
    label("SOUTH", x - 0.55, 2.24, 23.366, 1.63, 0.425, "#d4cbb7", Math.PI);
    label("TANK FARM", x - 0.55, 1.81, 23.366, 1.63, 0.247, "#bdb398", Math.PI);
  }
}
