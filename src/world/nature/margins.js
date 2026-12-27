import * as T from "three";
import { plantLighting } from "../../render/plant-light.js";
import { catchBasins } from "../site-works.js";

// The atlas contains four grasses, four lanceolate weeds, four broad
// leaves, and four forms of autumn litter. A curved ribbon follows the
// long axis. Rosettes and fallen leaves get a second panel at the midrib.
export function margins(world, containers, loader, drifts) {
  const mobile = !!world.userData.mobile;
  let seed = 2175;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pos = [],
    rgb = [],
    uv = [],
    idx = [];
  const colors = [
    0xcee2c8, 0xacc7c2, 0xbfdbd1, 0xe9f3c9, 0xe3ccaa, 0xecbe8c, 0xcdad8f,
    0x917d69,
  ].map((c) => new T.Color(c));
  // Separate streams so tuning a silhouette never moves a whole clump.
  let noise = 7852;
  const variation = () =>
    (noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0) / 4294967296;
  const spans = [
    0.103, 0.104, 0.104, 0.098, 0.177, 0.199, 0.204, 0.223, 0.367, 0.489, 0.484,
    0.413, 0.493, 0.493, 0.445, 0.366,
  ];
  function ribbon(x, y, z, angle, l, rise, w, bow, slot, c, light) {
    const row = slot >> 2,
      col = slot & 3,
      dead = row === 3;
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const across = !mobile && (dead || row === 2) ? 3 : 2;
    const turns = (dead || l + Math.abs(rise) < 0.18 ? 2 : 3) - Number(mobile);
    const twist = variation() * 2 - 1;
    const scythe = (variation() - 0.5) * w * 1.72;
    const curl = dead ? 0.055 + variation() * 0.141 : 0.17 + variation() * 0.32;
    const lean = dead ? 0 : 0.46;
    const tint = 0.72 + variation() * 0.42;
    for (let j = 0; j <= turns; j++) {
      const t = j / turns;
      const reach = l * t * (1 - lean + lean * t);
      const loft = rise * t + bow * 4 * t * (1 - t);
      const roll = dead ? twist * 0.138 : twist * (0.23 + 0.82 * t);
      const k =
        (dead
          ? 0.77 + 0.19 * Math.sin(Math.PI * t)
          : 0.21 + 1.07 * Math.sqrt(t)) *
        light *
        tint;
      const f = dead ? 1 : 1 - 0.27 * t * t;
      for (let b = 0; b < across; b++) {
        const a = (2 * b) / (across - 1) - 1;
        const side = a * w * f;
        const shift = side * Math.cos(roll) + scythe * t * t;
        const ridge = Math.abs(side) * curl * (dead ? 1 : -1);
        const h = loft + side * Math.sin(roll) + ridge;
        const i = pos.length / 3;
        pos.push(
          x + dx * reach - dz * shift,
          y + Math.max(dead ? 0 : -0.014, h),
          z + dz * reach + dx * shift,
        );
        const value =
          k * (1 + a * twist * 0.115) * (across === 3 && a === 0 ? 1.12 : 1);
        rgb.push(c.r * value, c.g * value, c.b * value);
        // Keep a small border between species in the mip chain.
        uv.push(
          (col + 0.5 + a * spans[slot]) * 0.25,
          1 - (row + 0.984 - 0.966 * t) * 0.25,
        );
        if (j < turns && b < across - 1)
          idx.push(i, i + 1, i + across, i + across, i + 1, i + across + 1);
      }
    }
  }
  function dryLeaf(
    x,
    y,
    z,
    a,
    length,
    c = colors[4 + ((variation() * 4) | 0)],
  ) {
    const slot = 12 + ((variation() * 4) | 0);
    const span = [0.51, 0.49, 0.42, 0.334][slot - 12];
    ribbon(
      x,
      y,
      z,
      a,
      length,
      variation() ** 3 * length * 0.17,
      length * span * (0.78 + variation() * 0.33),
      length * (variation() * 0.079 + 0.009),
      slot,
      c,
      0.68,
    );
  }
  function blade(x, z, angle, h, l, w, c, fallen) {
    if (fallen) {
      dryLeaf(x, 0.0024, z, angle, l, c);
      return;
    }
    const wide = w > 0.018 && variation() < 0.49;
    const slot = wide
      ? 4 + ((variation() * 4) | 0)
      : c === colors[4]
        ? 3
        : (variation() * 3) | 0;
    const span = wide
      ? Math.min(w * 1.21, 0.183 * (l + h))
      : Math.min(w * 0.61, 0.046 * (l + h));
    ribbon(
      x,
      -0.004,
      z,
      angle,
      l,
      h * (0.78 + variation() * 0.18),
      span,
      h * 0.34,
      slot,
      c,
      1.08,
    );
  }
  for (const [x, y, z, angle, length] of drifts)
    dryLeaf(x, y, z, angle, length);
  for (const [x, z] of containers) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 16; i++) {
        const end = i >= 11;
        const a = (rand() - 0.5) * (end ? 2.84 : 6.26),
          d = (end ? 3.26 : 1.48) + rand() ** 3 * 0.49,
          scale = 0.46 + 0.97 * rand();
        const patch = (rand() * 3) | 0;
        for (let j = 0; j < 29; j++) {
          const angle = rand() * 6.283,
            lean = rand();
          const height = scale * (0.11 + 0.28 * rand());
          const along = a + (rand() - 0.5) * 0.56,
            across = side * (d + rand() * 0.21);
          blade(
            x + (end ? across : along),
            z + (end ? along : across),
            angle,
            height * (1 - 0.59 * lean),
            (0.15 + 0.73 * lean) * height,
            0.007 + 0.016 * rand(),
            colors[rand() < 0.21 ? 4 : patch],
            false,
          );
        }
      }
      for (let j = 0; j < 122; j++) {
        const length = 0.028 + rand() ** 2 * 0.114;
        const end = j % 3 === 0;
        const along = (rand() - 0.5) * (end ? 3.7 : 6.7),
          across = side * ((end ? 3.26 : 1.46) + rand() ** 3 * 1.86);
        blade(
          x + (end ? across : along),
          z + (end ? along : across),
          rand() * 6.283,
          0.009 + rand() * 0.015,
          length,
          0.29 * length,
          colors[4 + ((rand() * 4) | 0)],
          true,
        );
      }
    }
  }
  // Broken drifts of dock leaves and straw against footings, not in lanes.
  for (const [x, z, width, depth] of [
    [6.25, -3.47, 0.15, 1.8],
    [6.26, -10.65, 0.12, 3],
    [-6.3, -3.74, 0.4, 0.46],
    [-6.78, 1.16, 0.19, 2.4],
    [-3.4, 23.32, 6, 0.22],
    [4.4, 23.32, 3, 0.18],
    [-21, 9, 0.92, 0.6],
    [-26, 23.2, 6, 0.22],
    [0.6, -13.72, 2, 0.19],
    [5.28, 16.98, 1.4, 0.15],
  ]) {
    for (let i = 0; i < 14; i++) {
      const a = x + (rand() - 0.5) * width,
        b = z + (rand() - 0.5) * depth;
      const scale = 0.08 + rand() ** 2 * 0.31;
      for (let j = 0; j < 11; j++) {
        const angle = j * 2.4 + rand() * 0.65;
        const h = scale * (0.33 + 0.67 * rand());
        blade(
          a + rand() * 0.06,
          b + rand() * 0.06,
          angle,
          h,
          h * (0.45 + rand()),
          0.012 + rand() * 0.038,
          colors[(rand() * 4) | 0],
          false,
        );
        if (j % 3 === 0)
          blade(a, b, angle + 0.7, h * 1.28, h * 0.4, 0.005, colors[3], false);
      }
    }
  }
  // Sparse volunteer growth where rainwater and windblown grit collect at
  // the exposed industrial perimeter and around the freestanding columns.
  // Share the existing leaf batch, including sheltered pockets at the feet.
  for (const [x, z] of [
    [5.92, 16.95],
    [4.72, 16.5],
    [-3.23, 23.12],
    [-4.15, 23.26],
    [-21.45, -8.6],
    [-20.56, 9.31],
    [-30.58, 8.65],
    [5.69, -4.06],
    [-6.3, -3.2],
    [-20.15, 16.47],
  ]) {
    for (let i = 0; i < 42; i++) {
      const h = 0.045 + rand() ** 2 * 0.24;
      blade(
        x + (rand() - 0.5) * 0.49,
        z + (rand() - 0.5) * 0.36,
        rand() * 6.283,
        h,
        0.035 + h * rand(),
        0.009 + rand() * 0.019,
        colors[(rand() * 4) | 0],
        false,
      );
    }
  }
  for (let i = 0; i < 54; i++) {
    const along = -21 + rand() * 42;
    const side = i % 2 ? -1 : 1;
    const x =
      i < 18 ? (side < 0 ? -32.1 : 20.05) + rand() * 0.32 : -6 + rand() * 12;
    const z = i < 18 ? along : side * (23.35 + rand() * 0.38);
    const clump = 5 + ((rand() * 5) | 0);
    for (let j = 0; j < clump; j++) {
      const a = rand() * 6.283,
        h = 0.07 + rand() * 0.15;
      blade(
        x + (rand() - 0.5) * 0.38,
        z + (rand() - 0.5) * 0.38,
        a,
        h,
        h * (0.65 + rand() * 0.55),
        0.012 + rand() * 0.012,
        colors[(rand() * 3) | 0],
        false,
      );
    }
  }
  // Thin, windblown patches spread out from the sheltered corners.
  for (const [x, z] of containers) {
    for (const k of [-1, 1])
      for (const side of [-1, 1]) {
        const rootX = x + 3.22 * k,
          rootZ = z + 1.52 * side;
        for (let bunch = 0; bunch < 5; bunch++) {
          const a = rootX + (rand() - 0.5) * 1.3,
            b = rootZ + side * rand() * 0.61;
          for (let j = 0; j < 16; j++) {
            const length = 0.08 + rand() ** 2 * 0.26;
            blade(
              a + (rand() - 0.5) * 0.24,
              b + (rand() - 0.5) * 0.21,
              rand() * 6.28,
              length * 0.83,
              length * 0.79,
              0.01 + rand() * 0.015,
              colors[(rand() * 5) | 0],
              false,
            );
          }
        }
        for (let j = 0; j < 69; j++) {
          const length = 0.054 + rand() * 0.092;
          blade(
            rootX + (rand() - 0.5) * 2.5,
            rootZ + side * rand() ** 2 * 1.6,
            rand() * 6.28,
            0.018 + rand() * 0.018,
            length,
            0.27 * length,
            colors[4 + ((rand() * 4) | 0)],
            true,
          );
        }
      }
  }
  // Disturbed ground supports broadleaf rosettes and taller flowering shoots.
  // Keep the new scatter independent of the grass and fallen leaf layout.
  seed = 89117;
  const foliage = [0xcfe8e0, 0xb6d2d3, 0xf2f9ce, 0xc0dfb8, 0xdcdcbd].map(
    (c) => new T.Color(c),
  );
  function shoot(x, z, h, angle, spread, flower) {
    const dx = Math.cos(angle) * spread,
      dz = Math.sin(angle) * spread;
    const c = foliage[Math.floor(rand() * foliage.length)];
    const species =
      variation() < 0.47
        ? 4 + ((variation() * 4) | 0)
        : 8 + ((variation() * 4) | 0);
    const width = spans[species] * (0.8 + 0.31 * rand());
    const stem = pos.length / 3;
    for (const offset of [0, 0.5, 1]) {
      const rad = 0.0021 * (1.64 - offset);
      for (const side of [-1, 1]) {
        pos.push(
          x + dx * offset + side * rad,
          h * offset,
          z + dz * offset - side * rad * 0.28,
        );
        rgb.push(0.71, 0.7, 0.42);
        uv.push(0.124 + 0.008 * side, 0.763 + 0.104 * offset);
      }
    }
    idx.push(
      stem,
      stem + 1,
      stem + 2,
      stem + 2,
      stem + 1,
      stem + 3,
      stem + 2,
      stem + 3,
      stem + 4,
      stem + 4,
      stem + 3,
      stem + 5,
    );
    const count = flower ? 7 : 9;
    for (let j = 0; j < count; j++) {
      const t = 0.1 + (0.88 * j) / count;
      const len = (0.093 + h * 0.245) * (1 - 0.59 * t) * (0.68 + rand() * 0.5);
      const a = angle + j * 2.4 + rand() * 0.4;
      const rise = Math.max(
        -h * t * 0.62,
        len * (t * 0.97 + rand() * 0.38 - 0.23),
      );
      ribbon(
        x + dx * t,
        h * t,
        z + dz * t,
        a,
        len,
        rise,
        len * width,
        len * (0.16 + 0.15 * variation()),
        species,
        c,
        0.81 + 0.54 * t,
      );
    }
    if (flower)
      for (let j = 0; j < 6; j++) {
        const i = pos.length / 3,
          a = angle + (j * Math.PI) / 3,
          u = Math.cos(a),
          v = Math.sin(a);
        const r = 0.009 + variation() * 0.009;
        for (const side of [-1, 1]) {
          pos.push(
            x + dx,
            h,
            z + dz,
            x + dx + r * u + side * 0.006 * v,
            h + 0.004 + variation() * 0.006,
            z + dz + r * v - side * 0.006 * u,
          );
          rgb.push(1.7, 0.58, 0.051, 1.5, 1.14, 0.91);
          uv.push(0.37 + 0.006 * side, 0.047, 0.37 + 0.008 * side, 0.123);
        }
        idx.push(i, i + 1, i + 3);
      }
  }
  function colony(x, z, scale) {
    const angle = rand() * 6.28,
      blooming = rand() < 0.21;
    for (let j = 0; j < 4; j++) {
      const a = angle + j * 2.4,
        r = j * 0.058 * scale;
      const h = Math.min(0.37, scale * (0.23 + rand() * 0.19)) * (1 - j * 0.17);
      shoot(
        x + Math.cos(a) * r,
        z + Math.sin(a) * r,
        h,
        a,
        0.075 + j * 0.022,
        blooming && j < 2,
      );
    }
  }
  for (const [x, z] of containers) {
    for (const side of [-1, 1]) {
      const corner = rand() < 0.5 ? -1 : 1;
      colony(x + corner * 3.23, z + side * 1.61, 1.18);
      for (let j = 0; j < 5; j++) {
        const along = corner * (2.98 - rand() ** 1.5 * 5.7);
        colony(
          x + along,
          z + side * (1.53 + rand() ** 2 * 0.63),
          0.43 + rand() * 0.69,
        );
      }
      colony(x + side * 3.46, z + rand() * 2 - 1, 0.8 + rand() * 0.39);
    }
  }
  // Satellites in broken pavement, against column shoes and at drain edges.
  for (const [x, z] of [
    [-16.2, 19.5],
    [-10.6, 19.1],
    [-12.7, -6.8],
    [5.6, 10.96],
    [5.92, 16.95],
    [-20.56, 9.31],
    [-6.3, -3.2],
    [5.69, -4.06],
    [-21.45, -8.6],
    [-3.23, 23.12],
    [6.26, -10.65],
    [-20.15, 16.47],
    [-6.78, 1.16],
    [0.6, -13.72],
    [6.9, 0.33],
    [5.1, 9.95],
    [5.8, 7.85],
    [-31.6, -23.22],
    [-29.88, -23.27],
  ]) {
    for (let j = 0; j < 4; j++)
      colony(
        x + (rand() - 0.5) * 0.8,
        z + (rand() - 0.5) * 0.58,
        0.35 + rand() * 0.68,
      );
  }
  // Gaps in the seal along the west return collect runoff and seeds.
  seed = 23715;
  for (let i = 0; i < 54; i++) {
    const x = -32.31 + 0.094 * rand(),
      z = -8.76 - i * 0.252 + 0.14 * rand();
    const wet = 0.56 + 0.34 * Math.cos(3.1 * z) + 0.27 * rand();
    if (wet > 0.81) colony(x, z, wet * 0.83);
    for (let k = 0; k < 16; k++) {
      const h = (0.052 + 0.22 * rand()) * wet;
      blade(
        x + rand() * 0.12,
        z + rand() * 0.27,
        6.28 * rand(),
        h,
        h * (0.3 + rand()),
        0.004 + 0.011 * rand(),
        colors[(rand() * 4) | 0],
        false,
      );
    }
    for (let k = 0; k < 8; k++) {
      const len = 0.033 + rand() * 0.111;
      blade(
        x + rand() ** 2 * 1.89,
        z + 0.3 * rand(),
        6.28 * rand(),
        0.013 + rand() * 0.015,
        len,
        len * 0.34,
        colors[4 + ((rand() * 4) | 0)],
        true,
      );
    }
  }
  // Crumpled leaves lodge between the drain slots and on the wet sill.
  seed = 526991;
  for (const [x, z] of catchBasins) {
    for (let i = 0; i < 32; i++) {
      const a = rand() * 6.283;
      const radius = 0.24 + rand() ** 3 * 1.41;
      const dx = 1.81 * Math.cos(a) * radius,
        dz = Math.sin(a) * radius;
      const onGrate = Math.abs(dx) < 0.545 && Math.abs(dz) < 0.255;
      dryLeaf(
        x + dx,
        onGrate ? 0.022 : 0.0026,
        z + dz,
        rand() * 6.28,
        0.071 + 0.081 * rand(),
      );
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const map = loader.load("/ridge/verge.webp");
  const relief = loader.load("/ridge/verge-normal.webp");
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  relief.anisotropy = 2;
  const material = new T.MeshStandardMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    map,
    normalMap: relief,
    normalScale: new T.Vector2(0.88, 0.88),
    alphaTest: 0.36,
    alphaToCoverage: true,
    roughness: 0.451,
  });
  plantLighting(material, 0.47, 0.56);
  const lighting = material.onBeforeCompile,
    time = { value: 0 };
  material.onBeforeCompile = (shader) => {
    lighting(shader);
    shader.uniforms.vergeTime = time;
    shader.vertexShader =
      "uniform float vergeTime;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        float bend=smoothstep(.03,.41,position.y)*step(.25,uv.y);
        float wind=sin(vergeTime*2.3+dot(position.xz,vec2(1.7,1.1)));
        float fleck=sin(vergeTime*3.9+dot(position.xz,vec2(-7.3,1.4)));
        transformed.xz+=bend*vec2(.008*wind+.003*fleck,.004*wind-.004*fleck);
      `,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `
      #include <roughnessmap_fragment>
      roughnessFactor+=.09*step(vMapUv.y,.25)-.122*smoothstep(.086,.29,diffuseColor.g);
    `,
    );
  };
  const mesh = new T.Mesh(g, material);
  mesh.name = "Freight margins";
  mesh.receiveShadow = mesh.castShadow = true;
  mesh.userData.stationDetail = true;
  world.add(mesh);
  return (t) => {
    time.value = t;
  };
}
