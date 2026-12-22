import * as T from "three";

// Last bits of grit-stained snow behind foundations and the lee of the
// north wall. Cut under the paving at the edges instead of floating decals.
export function thaw(world, { silt, screedNormal }) {
  const pos = [],
    rgb = [],
    uv = [],
    indices = [];
  let seed = 3617;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function drift(x, z, span, depth, h, a) {
    const n = Math.max(6, Math.ceil(span * 25)),
      rows = Math.max(5, Math.ceil(depth * 29));
    const dx = Math.cos(a),
      dz = Math.sin(a);
    const start = pos.length / 3,
      phase = rand() * 6.28;
    for (let i = 0; i <= n; i++) {
      const t = (2 * i) / n - 1;
      const seam =
        0.18 * Math.sin(t * 7 + phase) + 0.133 * Math.sin(t * 14.3 - phase);
      for (let j = 0; j <= rows; j++) {
        const s = (2 * j) / rows - 1;
        const u = (t + (0.83 * (rand() - 0.5)) / n) * span * 0.5;
        const v = (s + seam + (0.72 * (rand() - 0.5)) / rows) * depth * 0.5;
        const melt =
          t * t +
          s * s +
          0.289 * Math.cos(u * 11 + phase + s) +
          0.21 * Math.sin(v * 18 - 2 * t);
        const grit = rand(),
          amount = 1 - melt + 0.342 * (grit - 0.5);
        const level =
          i === 0 || j === 0 || i === n || j === rows
            ? -0.011
            : Math.max(-0.011, h * amount);
        const xp = x + u * dx - v * dz,
          zp = z + u * dz + v * dx;
        pos.push(xp, level, zp);
        uv.push(xp * 1.52, -zp * 1.52);
        const clean = T.MathUtils.smoothstep(amount, 0.057, 0.83);
        const r = (0.55 + 0.45 * grit) * (0.12 + 0.46 * clean);
        rgb.push(
          r * (1.17 - 0.21 * clean),
          r * (0.94 + 0.08 * clean),
          r * (0.77 + 0.34 * clean),
        );
        if (i === n || j === rows) continue;
        const k = start + i * (rows + 1) + j;
        indices.push(k, k + 1, k + rows + 1, k + 1, k + rows + 2, k + rows + 1);
      }
    }
  }
  for (const [x, z, len, angle] of [
    [-30.03, -23.28, 5.75, 0],
    [-22.05, -23.37, 4.8, 0],
    [-17.42, -23.29, 1.76, 0],
    [5.06, -23.29, 2.77, 0],
    [16.65, -23.35, 6.31, 0],
    [-32.32, -5.95, 6.4, 1.57],
    [-32.34, 14.4, 4.2, 1.57],
    [-32.26, 21.82, 2.1, 1.57],
    [-19.24, -0.58, 2.28, 1.57],
    [-12.64, -3.69, 2.51, 0],
    [8.65, -13.21, 2.19, 0],
    [17.04, -13.14, 2.06, 0],
    [11.53, -19.5, 2.16, 0],
    [-9.21, -10.51, 1.87, 0],
    [-27.55, -15.58, 2.68, 0],
  ]) {
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    for (let i = 0; i < len * 3; i++) {
      const u = (rand() - 0.5) * len,
        v = rand() ** 2 * 0.8 - 0.36;
      const size = i % 3 ? 0.13 + rand() ** 2 * 0.72 : 0.82 + rand() * 0.78;
      drift(
        x + u * dx - v * dz,
        z + u * dz + v * dx,
        size,
        size * (0.21 + rand() * 0.59),
        0.008 + 0.024 * size * rand(),
        angle + rand() - 0.5,
      );
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const surface = new T.MeshStandardMaterial({
    map: silt.value,
    normalMap: screedNormal.value,
    vertexColors: true,
    normalScale: new T.Vector2(0.62, 0.62),
    roughness: 0.46,
  });
  surface.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
         vec3 grit=texture2D(map,vMapUv).rgb;
         vec3 grain=texture2D(map,vMapUv.yx*2.7).rgb;
         float frozen=smoothstep(.07,.52,vColor.b);
         float gritLevel=(grit.b*1.6+grain.b*.6-1.)*.61;
         float dust=smoothstep(-.17,.23,gritLevel+.22*grain.g);
         float boundary=grit.b+grain.b-.7;
         if (vColor.b*1.94+boundary*.6<.254+grain.r*.127)discard;
         diffuseColor.rgb*=mix(vec3(.24,.18,.126),vec3(1.),1.-dust*(1.-frozen*.43));
         diffuseColor.rgb*=(.43+.58*grit.b+.28*frozen)*(.064+1.65*grain.r);
       `,
      )
      .replace(
        "#include <opaque_fragment>",
        `
         vec2 ground=vMapUv/1.52;
         float toe=min(ground.x+32.5,23.5-abs(ground.y));
         outgoingLight*=mix(.044,1.,smoothstep(.007,.16,abs(toe)));
         #include <opaque_fragment>`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor=.175+.47*frozen+.13*grit.g;`,
      );
  };
  const mesh = new T.Mesh(geo, surface);
  mesh.name = "Sheltered snow";
  mesh.receiveShadow = true;
  mesh.userData.stationDetail = true;
  world.add(mesh);
}
