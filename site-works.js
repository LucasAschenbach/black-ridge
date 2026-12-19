import * as T from "three";
import { floodlights } from "./district.js";
import { paintLine } from "./floor-paint.js";

// Reuse the yard's material batches. Nothing here changes the navigable
// footprint. The pole bases occupy the old lamp collision boxes.
export function siteWorks({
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
  surface,
}) {
  const steel = surface("rusty_metal_03", 0x91a1ac, 0.55);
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
    part(steel, 0, 1.12, 0, 0.29, 1.14, 0.28);
    for (const y of [0.68, 0.94, 1.2, 1.46])
      part(gold, 0, y, 0, 0.304, 0.129, 0.295);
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
    part(metal, -0.143, 1.94, 0, 0.192, 0.48, 0.331);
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
        i === 1 ? paint : dark,
        [x - 0.19 + i * 0.18, 6.16, -9],
        [x - 0.19 + i * 0.18, 6.16, 9],
        0.068,
        8,
      );
    for (const z of [-8.85, -3.48, 3.48, 8.85])
      for (const k of [-1, 1])
        pipe(metal, [x + k * 0.31, 6.05, z], [x + k * 0.31, 6.55, z], 0.028, 6);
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
    b(sheet, x, 7.21, -14.98, 0.2, 4.28, 0.22);
    b(metal, x, 5.37, -14.88, 0.34, 0.47, 0.12);
    for (const k of [-1, 1])
      pipe(
        steel,
        [x + k * 0.21, 0, -14.78],
        [x + k * 0.21, 4.89, -14.78],
        0.062,
      );
    for (let j = 0; j < 4; j++)
      b(metal, x, 1 + j * 0.91, -14.76, 0.64, 0.06, 0.12);
  }
  b(dark, -5.26, 5.91, -14.91, 6.42, 1.07, 0.21);
  label("DISPATCH    /    01", -5.26, 5.91, -14.794, 5.58, 0.71);
  for (const x of [-13.97, 1.98]) {
    b(metal, x, 4.24, -16.65, 0.27, 8.48, 0.24);
    for (const z of [-17, -20, -22]) {
      b(steel, x, 5.62, z, 0.33, 1.35, 1.87);
      for (let i = 0; i < 9; i++)
        b(dark, x + (x < 0 ? -0.2 : 0.2), 5.12 + i * 0.13, z, 0.096, 0.07, 1.7);
    }
  }
  for (const k of [-1, 1]) {
    const x = k < 0 ? -14.13 : 2.13;
    for (const h of [0.46, 0.73, 3.8])
      pipe(h < 0.5 ? paint : steel, [x, h, -22.7], [x, h, -15.27], 0.056);
    for (const z of [-22.2, -19.8, -17.4, -15.41]) {
      b(metal, x, 2.1, z, 0.146, 4.2, 0.124);
      b(gold, x, 1.65, z, 0.16, 0.68, 0.14);
    }
  }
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
  label("COOLING   /   07", 20.483, 2.12, 14.18, 4.1, 0.64, "#e0c486", -half);
  for (const z of [6.9, 11.4, 16.9, 22.58]) {
    b(steel, 20.424, 1.91, z, 0.195, 3.82, 0.22);
    for (let i = 0; i < 4; i++)
      b(gold, 20.32, 0.46 + 0.371 * i, z, 0.032, 0.17, 0.23);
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
        [x + k * 0.21, 2.52, -6.47],
        [x + k * 0.21, 9.33, -6.47],
        0.031,
        6,
      );
    for (let i = 0; i < 22; i++)
      pipe(
        zinc,
        [x - 0.217, 2.68 + i * 0.303, -6.47],
        [x + 0.217, 2.68 + i * 0.303, -6.47],
        0.019,
        6,
      );
    for (const y of [2.67, 4.52, 6.38, 8.2])
      b(metal, x, y, -6.36, 0.52, 0.082, 0.28);
    b(sheet, x, 4.24, -5.56, 0.52, 0.82, 0.22);
    for (const dx of [-0.09, 0.09])
      tube(
        dark,
        0.029,
        [x + dx, 4.4, -5.46],
        [x + dx, 6.57, -5.56],
        [x + dx, 8.78, -5.56],
        [x + dx, 9.15, -5.1],
        [x - 0.85 * s, 9.16, -4.73],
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
      b(dark, x, y, -5.685, 0.55, 0.067, 0.028);
    }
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
      for (const d of [0.3, 1])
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

// Corrugated ribs are separate pieces. Project paint across them in metres
// so runoff and safety stencils continue over their edges.
export function cargoFinish(material, oxide) {
  material.normalScale.set(0.38, 0.38);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.cargoOxide = { value: oxide };
    shader.fragmentShader =
      "uniform sampler2D cargoOxide;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
      vec2 panel=vec2(lightPosition.x+lightPosition.z,lightPosition.y);
      vec3 flake=texture2D(cargoOxide,panel*.47).rgb;
      float streak=texture2D(cargoOxide,panel*vec2(1.38,.095)).g;
      float roughPaint=texture2D(map,panel*vec2(.31,.44)).r;
      float salt=texture2D(map,panel*1.67).b;
      float edge=exp(-abs(lightPosition.y-2.77)*2.1)+exp(-lightPosition.y*3.);
      float rust=smoothstep(.22,.56,flake.r*.44+streak*.56+salt*.41+edge*.18);
      diffuseColor.rgb*=clamp(.17+.71*roughPaint+.22*salt-.15*streak,.08,.56);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.135,.039,.012)*(.51+flake.r),rust*.85);
      diffuseColor.rgb*=.38+.62*smoothstep(.0,.54,lightPosition.y);
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
      float roughnessFactor=clamp(.39+roughPaint*.45+.32*rust,.36,.91);
    `,
        );
  };
}

// One decal atlas for all the inspection tags, dispatch notices and
// warning diamonds. Keep the decals on the outside of the locking bars.
export function siteLabels(yard) {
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
    return (x, y, z, w, h, angle = 0) => {
      const g = new T.PlaneGeometry(w, h),
        uv = g.attributes.uv;
      for (let i = 0; i < 4; i++)
        uv.setXY(i, (u + uv.getX(i)) / 2, (5 - v + uv.getY(i)) / 6);
      const o = new T.Mesh(g, mat);
      o.position.set(x, y, z);
      o.rotation.y = angle;
      yard.add(o);
    };
  }
  const serial = (id, number) =>
    plate(id + 3, (c) => {
      c.fillStyle = "#ece7d9";
      c.font = "900 50px monospace";
      c.fillText("BRU  " + number + "  /  07", 12, 65);
      c.font = "bold 29px monospace";
      c.fillText("MAX GR.   30 480 KG", 12, 121);
      c.fillText("TARE       2 230 KG", 12, 161);
      c.fillText("NET       28 250 KG", 12, 201);
      c.fillRect(12, 82, 450, 4);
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
  const danger = plate(2, (c) => {
    c.fillStyle = "#e0d9b5";
    c.fillRect(5, 5, 502, 246);
    c.fillStyle = "#a63214";
    c.fillRect(12, 12, 488, 85);
    c.fillStyle = "#f1eedb";
    c.font = "900 71px sans-serif";
    c.fillText("DANGER", 97, 82);
    c.fillStyle = "#20272a";
    c.font = "900 45px sans-serif";
    c.fillText("SUDDEN RELEASE", 33, 163);
    c.fillText("OF WATER", 132, 220);
  });
  const bay = plate(3, (c) => {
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
  for (const [x, z] of [
    [9, 9],
    [-8, -9],
    [13, -18],
    [-14, 17],
    [-27, -14],
    [-24, 13],
    [-29, 20],
    [-20, -6],
  ]) {
    serial(unit++, 400 + Math.abs(x * z))(
      x + 1.91,
      2.24,
      z - 1.388,
      1.56,
      0.84,
      Math.PI,
    );
    for (const k of [-1, 1]) {
      tag(x - 2.12, 1.46, z + k * 1.387, 0.68, 0.34, k < 0 ? Math.PI : 0);
      tag(x + 3.173 * k, 1.73, z + 0.63, 0.442, 0.238, (k * Math.PI) / 2);
    }
  }
  danger(23.96, 2.36, -17.565, 2.31, 1.16);
  danger(24.03, 2.3, 5.566, 2.19, 1.1, Math.PI);
  bay(-17, 2.49, 9.512, 2.81, 1.41);
  bay(-9, 2.51, -3.512, 2.38, 1.19, Math.PI);
}
