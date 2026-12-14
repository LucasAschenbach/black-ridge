import * as T from "three";

// The pipe rack ties the old freight works into the flood control station.
export function transfer({ yard, box, rod, metal, dark, gold, surface }) {
  const oxide = surface("rusty_metal_sheet", 0x9e745a, 0.47, 2);
  const enamel = surface("rusty_metal_03", 0x74908c, 0.29, 1);
  const pipe = (m, a, b, r, n) => rod(yard, m, a, b, r, n);
  const beam = (...args) => box(yard, ...args);
  const wire = (a, b, sag, r) => {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b);
    const middle = start.clone().lerp(end, 0.5);
    middle.y -= 2 * sag;
    middle.z += sag * 0.32;
    yard.add(
      new T.Mesh(
        new T.TubeGeometry(
          new T.QuadraticBezierCurve3(start, middle, end),
          32,
          r,
          7,
        ),
        darkMaterial,
      ),
    );
  };
  const darkMaterial = new T.MeshStandardMaterial({
    color: 0x171613,
    roughness: 0.53,
  });
  for (const z of [7.08, 8.52]) {
    // Deep flanged beams, stiffeners and bolted fishplates.
    beam(oxide, 6.8, 6.17, z, 27.8, 0.46, 0.09);
    for (const y of [5.92, 6.42]) beam(metal, 6.8, y, z, 27.8, 0.058, 0.32);
    for (let i = 0; i <= 27; i++) {
      const x = i - 6.8;
      beam(metal, x, 6.15, z, 0.052, 0.46, 0.29);
      if (i % 4 === 0) {
        beam(enamel, x, 6.16, z + 0.17, 0.31, 0.55, 0.045);
        for (const s of [-1, 1])
          for (const h of [6, 6.32])
            pipe(
              dark,
              [x + s * 0.093, h, z + 0.18],
              [x + s * 0.093, h, z + 0.23],
              0.033,
              6,
            );
      }
      if (i % 2 === 0) pipe(gold, [x, 6.41, z], [x, 7.53, z], 0.033);
    }
    for (const y of [6.98, 7.52]) pipe(gold, [-7, y, z], [20.65, y, z], 0.037);
    beam(gold, 6.8, 6.52, z, 27.8, 0.14, 0.036);
  }
  for (let i = 0; i < 28; i++) {
    const x = i - 6.9;
    beam(metal, x, 6.12, 7.8, 0.1, 0.21, 1.61);
    if (i % 2 === 0) pipe(metal, [x, 5.98, 7.1], [x + 1.97, 5.98, 8.5], 0.051);
  }
  for (const [z, r, m] of [
    [7.48, 0.32, gold],
    [8.02, 0.16, enamel],
    [8.34, 0.093, metal],
  ]) {
    const y = 6.49 + r;
    pipe(m, [-7, y, z], [20.65, y, z], r, 28);
    for (let x = -6.36; x < 20; x += 3.4) {
      pipe(metal, [x, y, z], [x + 0.105, y, z], r + 0.045, 24);
      beam(dark, x, 6.46, z, 0.18, 0.12, r * 2);
    }
  }
  for (const x of [-6.91, 20.51]) {
    const dx = x < 0 ? 1 : -1;
    for (const z of [7.08, 8.52]) {
      beam(oxide, x, 4.68, z, 0.21, 3, 0.32);
      pipe(metal, [x, 4.22, z], [x + dx * 2.68, 5.94, z], 0.13, 8);
    }
  }
  // Service cable drops have unequal tension.
  for (let i = 0; i < 4; i++) {
    wire(
      [-6.95, 5.99, 8.5 - i * 0.12],
      [3.2, 5.97, 8.5 - i * 0.11],
      0.83 + i * 0.19,
      0.021 + i * 0.003,
    );
    wire(
      [3.2, 5.97, 8.5 - i * 0.11],
      [14.1, 6, 8.42 - i * 0.09],
      1.36 - i * 0.22,
      0.024,
    );
  }
  wire([-6.92, 5.4, 9.4], [9.9, 10.8, 15], 2.7, 0.026);
  wire([-6.92, 5.55, 9.4], [10.15, 10.8, 15], 2.43, 0.018);
  const light = new T.MeshBasicMaterial({
    color: new T.Color(1, 0.62, 0.27).multiplyScalar(7),
  });
  for (const x of [-4.8, 3.2, 11.2, 19.2]) {
    beam(metal, x, 5.83, 8.44, 1.58, 0.17, 0.37);
    beam(light, x, 5.738, 8.46, 1.38, 0.055, 0.28);
    for (let i = -3; i <= 3; i++)
      beam(dark, x + i * 0.21, 5.733, 8.46, 0.014, 0.091, 0.305);
  }
  // Ripped canvas laced to the rail. Pin folds at the eyelets.
  const canvas = surface("rough_linen", 0xe3581c, 0, 3);
  canvas.side = T.DoubleSide;
  canvas.emissive.setHex(0x430d02);
  // Sun-bleached safety stripe and silt trapped along vertical creases.
  canvas.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
      #include <map_fragment>
      vec2 clothUV=vMapUv/3.;
      float seam=smoothstep(.006,.012,min(clothUV.x,1.-clothUV.x));
      float stain=texture2D(map,vMapUv*vec2(2.1,.36)).g;
      float stripe=1.-smoothstep(.055,.057,abs(clothUV.y-.72));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.49,.43,.29),stripe*smoothstep(.05,.23,stain));
      diffuseColor.rgb*=(.48+.52*seam)*clamp(.54+stain*2.6,.53,1.2);
    `,
    );
  };
  function drape(x, w, h, phase) {
    const geo = new T.PlaneGeometry(w, h, 100, 26),
      p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / w + 0.5,
        v = 0.5 - p.getY(i) / h;
      const folds =
        Math.sin(u * 30 + phase + v * 2) * 0.073 +
        Math.sin(u * 75 - 2 * v) * 0.029;
      const edge =
        0.21 * Math.sin(5 * u + phase) +
        0.08 * Math.cos(16 * u) +
        0.024 * Math.sin(u * 260);
      const tear = Math.exp(-Math.abs(u - 0.72) * 69) * 0.78;
      p.setXYZ(
        i,
        p.getX(i) + 0.19 * v * v * Math.sin(phase),
        7.51 -
          v * (h + edge) +
          tear * v ** 5 -
          0.095 * Math.abs(Math.sin(Math.PI * u * 6)),
        8.74 +
          v * 0.24 +
          (folds + 0.16 * Math.sin(u * 9 + v)) * v +
          0.03 * Math.sin(u * 100),
      );
    }
    geo.computeVertexNormals();
    const cloth = new T.Mesh(geo, canvas);
    cloth.position.x = x;
    yard.add(cloth);
    for (let i = 0; i <= 6; i++) {
      const a = x - w / 2 + (w * i) / 6;
      pipe(dark, [a, 7.45, 8.49], [a, 7.46, 8.78], 0.026);
    }
  }
  drape(-4.86, 3.54, 2.39, 0.2);
  drape(5.88, 2.21, 1.68, 2);
  drape(14.5, 4.6, 2.45, 4);
}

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
