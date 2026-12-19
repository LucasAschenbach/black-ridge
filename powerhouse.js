import { paintLine } from "./floor-paint.js";
import * as T from "three";

// Upper structure is open between the trusses. Mullions cast real shadows.
export function roof(
  { yard, world, box, rod, metal, sheet, wall, gold, label },
  x,
  z,
  w,
  h,
  d,
) {
  const east = x > 0,
    lo = x - w / 2,
    hi = x + w / 2,
    n = z - d / 2,
    s = z + d / 2;
  const beam = (...a) => box(yard, ...a),
    bar = (a, b, r = 0.042, m = metal) => rod(yard, m, a, b, r, 7);
  const rust = new T.MeshStandardMaterial({
    color: 0x75452d,
    roughness: 0.68,
    metalness: 0.4,
  });
  const lintel = h - 4.4,
    top = h - 0.32;
  const glass = new T.MeshStandardMaterial({
    color: 0xa4bcc0,
    roughness: 0.28,
    metalness: 0.25,
    transparent: true,
    opacity: 0.23,
    depthWrite: false,
  });
  // Low-frequency water marks continue across the mullions. Dust gathers
  // at the edges of each individual pane and varies with viewing angle.
  glass.onBeforeCompile = (shader) => {
    shader.uniforms.depositMap = { value: sheet.map };
    shader.uniforms.dirtMap = { value: wall.map };
    shader.vertexShader =
      "varying vec2 paneUV; varying vec3 panePoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      paneUV=uv; panePoint=position;`,
      );
    shader.fragmentShader =
      "uniform sampler2D dirtMap, depositMap; varying vec2 paneUV; varying vec3 panePoint;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      vec2 panel=vec2(panePoint.x+panePoint.z,panePoint.y);
      vec2 border=min(paneUV,1.-paneUV);
      float rim=exp(-19.*min(border.x,border.y));
      float stain=texture2D(dirtMap,panel*vec2(.42,.13)).r;
      float runs=texture2D(dirtMap,panel*vec2(2.1,.15)).g;
      float dirt=clamp(rim*.62+smoothstep(.19,.66,stain*.6+runs*.4),0.,1.);
      diffuseColor.a=.105+.42*dirt;
      outgoingLight=mix(outgoingLight,vec3(.33,.3,.24),dirt*.39);
      {
        // Caked salts on the lower edges, with narrow paths scoured by rain.
        vec2 st=panel*vec2(.31,.28);
        float dust=texture2D(depositMap,st).g;
        float trail=texture2D(depositMap,st*vec2(4.,.55)).r;
        float crust=texture2D(dirtMap,panel*.77).r;
        float lip=exp(-9.*fract((panel.y-4.55)/(panePoint.x>0.?.738:1.0325)));
        float pane=fract(sin(dot(floor(panel*vec2(1.23,1.35)),vec2(15.17,71.8)))*215.4);
        float scale=smoothstep(.15,.41,dust*.57+trail*.22+.26*rim+.21*lip+crust*.58+pane*.104);
        float film=smoothstep(.07,.46,stain*.36+crust*.33+runs*.31);
        vec3 soot=vec3(.026,.034,.036)+dust*.11;
        vec3 haze=vec3(.52,.56,.58)+vec3(1.,.79,.44)*film;
        outgoingLight=mix(haze,soot,scale);
        diffuseColor.a=clamp(.17+film*.24+.84*scale,0.,.97);
      }
      #include <opaque_fragment>`,
      );
  };
  const pane = (...a) => {
    const o = beam(glass, ...a);
    o.castShadow = false;
  };
  for (const side of [-1, 1]) {
    const xx = x + (w / 2) * side,
      zz = z + (d / 2) * side;
    for (const y of [4.48, top]) {
      beam(metal, x, y, zz, w + 0.3, 0.29, 0.31);
      beam(metal, xx, y, z, 0.31, 0.29, d);
    }
    for (let i = 0; i <= 8; i++) {
      const px = lo + (i * w) / 8,
        pz = n + (i * d) / 8;
      const thick = i % 2 ? 0.071 : 0.19;
      beam(metal, px, (top + 4.5) / 2, zz, thick, lintel, 0.22);
      beam(metal, xx, (top + 4.5) / 2, pz, 0.22, lintel, thick);
      if (i % 2 === 0) {
        beam(metal, px, top - 0.55, zz, 0.32, 0.66, 0.32);
        beam(rust, xx, top - 0.55, pz, 0.35, 0.7, 0.32);
      }
      if (i === 8) continue;
      for (let k = 0; k < 2; k++) {
        const y = 4.55 + ((top - 4.55) * (k + 0.5)) / 2;
        if ((i + 3 * k + side) % 5 !== 0)
          pane(px + w / 16, y, zz, w / 8, (top - 4.55) / 2, 0.025);
        if ((i * 3 + k + side) % 4 !== 0)
          pane(xx, y, pz + d / 16, 0.025, (top - 4.55) / 2, d / 8);
      }
    }
    for (let k = 1; k < 4; k++) {
      const y = 4.55 + ((top - 4.55) * k) / 4;
      beam(metal, x, y, zz, w, 0.055, 0.1);
      beam(metal, xx, y, z, 0.11, 0.055, d);
    }
    beam(sheet, x, 4.26, zz, w, 0.53, 0.28);
    beam(sheet, xx, 4.26, z, 0.26, 0.53, d);
    beam(sheet, x + side * (w / 2 - 1.1), h, z, 2.35, 0.2, d + 0.42);
    for (let j = 0; j < 3; j++)
      bar(
        [xx - side * (0.42 + 0.25 * j), h - 1.7, n],
        [xx - side * (0.42 + 0.25 * j), h - 1.7, s],
        0.093,
        j === 0 ? gold : rust,
      );
  }
  for (let j = 0; j <= 4; j++) {
    const zz = n + (d * j) / 4;
    for (const y of [h, h - 1.3]) beam(metal, x, y, zz, w + 0.5, 0.18, 0.23);
    for (let i = 0; i < 10; i++) {
      const a = lo + (w * i) / 10;
      bar(
        [a, h - (i % 2) * 1.3, zz],
        [a + w / 10, h - ((i + 1) % 2) * 1.3, zz],
        0.068,
      );
      if (i % 2 === 0) beam(rust, a, h - 0.65, zz, 0.105, 1.28, 0.1);
    }
    for (const side of [-1, 1])
      bar(
        [x + (side * w) / 2, h - 3, zz],
        [x + side * (w / 2 - 1.65), h - 1.25, zz],
        0.1,
      );
    if (j === 4) continue;
    for (let i = -3; i <= 3; i++) {
      const xx = x + i * 1.2;
      beam(metal, xx - 0.6, h, zz + d / 8, 0.09, 0.14, d / 4);
      if ((i + 2 * j + 3) % 5 === 0)
        beam(sheet, xx, h, zz + d / 8, 1.2, 0.1, d / 4);
      else if ((i + j) % 3 !== 0) pane(xx, h, zz + d / 8, 1.15, 0.032, d / 4);
    }
  }
  // Service bridge with open rail, suspension chains and insulated cable runs.
  const bx = x + (east ? 1 : -1) * (w / 2 - 1.3);
  beam(metal, bx, 4.51, z, 1.85, 0.19, d);
  for (let j = 0; j < 9; j++) {
    const zz = n + (j * d) / 8;
    beam(rust, bx, 4.28, zz, 2, 0.25, 0.12);
    for (const k of [-1, 1])
      bar([bx + k * 0.87, 4.5, zz], [bx + k * 0.87, 5.59, zz], 0.035, gold);
  }
  for (const k of [-1, 1])
    for (const y of [5, 5.56])
      bar([bx + k * 0.87, y, n], [bx + k * 0.87, y, s], 0.036, gold);
  const orange = new T.MeshBasicMaterial({
    color: new T.Color(0xff9342).multiplyScalar(4),
  });
  for (const sign of [-1, 1]) {
    const zz = z + sign * d * 0.26;
    for (const dx of [-1.36, 1.36])
      bar([x + dx, h - 1.3, zz], [x + dx, 5.67, zz], 0.017);
    beam(metal, x, 5.64, zz, 3, 0.16, 0.32);
    beam(orange, x, 5.54, zz, 2.84, 0.055, 0.19);
    const light = new T.PointLight(east ? 0xffb45e : 0xffd39b, 11, 7, 1.8);
    light.position.set(x, 5.22, zz);
    world.add(light);
    for (let j = 0; j < 3; j++) {
      const curve = new T.QuadraticBezierCurve3(
        new T.Vector3(lo, 6 + j * 0.13, zz),
        new T.Vector3(x, 3.84 + j * 0.29, zz - 0.9),
        new T.Vector3(hi, 6.83, zz + 0.5),
      );
      const cable = new T.Mesh(new T.TubeGeometry(curve, 24, 0.022, 5), rust);
      yard.add(cable);
    }
  }
  label(east ? "04" : "02", lo + 1.95, 2.43, s + 0.05, 2.75, 2.42, "#233335");
  beam(gold, x, 4.28, s + 0.18, w, 0.15, 0.055);
}
export function spillway({
  yard,
  box,
  solid,
  rod,
  metal,
  wall,
  gold,
  label,
  blocks,
  surface,
}) {
  const b = (...a) => box(yard, ...a);
  const enamel = surface("rusty_metal_03", 0xaebcc3, 0.23, 3);
  enamel.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
      vec2 q=lightPosition.zy;
      float patina=texture2D(map,q*vec2(.36,.8)).r;
      float chipped=texture2D(map,q*vec2(2.24,.52)).g;
      diffuseColor.rgb*=.47+.62*patina;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.052,.021),smoothstep(.18,.44,chipped));
      diffuseColor.rgb*=.72+.28*smoothstep(.5,1.5,q.y);
      float joint=abs(fract((q.x+1.)/3.+.5)-.5)*3.;
      float stripe=1.-smoothstep(.043,.051,abs(joint-.31));
      float crust=texture2D(map,q*vec2(.73,.58)).r;
      float collar=exp(-joint*4.2);
      float rim=clamp((lightPosition.x-25.75)*4.,0.,1.);
      diffuseColor.rgb*=mix(vec3(.48,.65,.59),vec3(.16,.18,.16),rim);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.121,.042,.016),smoothstep(.16,.45,crust*.84+collar*.25));
      diffuseColor.rgb*=1.-collar*.74;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.63,.39,.081),stripe*.73*(1.-chipped));
    `,
    );
  };
  blocks.push({ x: 26.12, z: -6, w: 0.4, d: 11.55, h: 2.49 });
  solid(wall, 27, 2.3, -6, 1, 4.6, 24);
  for (const z of [-18, 6]) solid(wall, 24, 2, z, 7, 4, 0.85);
  for (const z of [-21, 15]) solid(wall, 21, 2, z, 1, 4, z < 0 ? 6 : 18);
  for (let j = 0; j < 8; j++) {
    const z = -16.5 + j * 3;
    b(metal, 26.34, 2.75, z, 0.42, 5.5, 0.33);
    b(metal, 24.85, 5.33, z, 3.45, 0.22, 0.22);
    for (const y of [0.34, 1.1, 1.86]) b(metal, 26.08, y, z, 0.8, 0.08, 0.17);
    for (const y of [2.86, 4.09]) b(metal, 26.38, y, z, 0.32, 0.43, 0.5);
    b(metal, 25.98, 4.14, z, 0.49, 0.22, 0.28);
    b(gold, 25.71, 4.14, z, 0.08, 0.18, 0.19);
    rod(yard, metal, [26.32, 3.84, z], [24.4, 5.32, z], 0.084);
  }
  for (const x of [23.85, 25.06]) {
    rod(yard, gold, [x, 5.86, -18], [x, 5.86, 6], 0.51, 24);
    for (let i = -17; i < 6; i += 2)
      rod(yard, metal, [x, 5.86, i], [x, 5.86, i + 0.11], 0.553, 24);
  }
  // Enamel depth gauges on the inside edges of the gates.
  for (const k of [-1, 1]) {
    const z = -7 + k * 2.31;
    b(metal, 19.57, 2, z, 0.21, 4, 0.49);
    b(0xe6dec0, 19.69, 1.91, z, 0.05, 3.14, 0.33);
    for (let j = 0; j <= 30; j++) {
      const long = j % 5 === 0;
      b(
        j < 20 ? 0x232b30 : 0x9f3e1f,
        19.722,
        0.43 + j * 0.098,
        z - 0.06 + (long ? 0.05 : 0),
        0.025,
        0.044,
        long ? 0.29 : 0.16,
      );
    }
    for (const y of [0.29, 3.6]) b(gold, 19.58, y, z, 0.27, 0.12, 0.54);
  }
  for (const z of [-14, -3, 3]) {
    paintLine(23, z, 6.8, 0.11);
    label("07", 26.45, 2.17, z - 1, 2.22, 2.4, "#323635", -Math.PI / 2);
  }
  label("SPILLWAY", 26.43, 3.54, -7, 4.5, 0.69, "#262d32", -Math.PI / 2);
  for (let j = 0; j < 3; j++) {
    const y = 0.68 + j * 0.76;
    rod(yard, enamel, [26, y, -17.6], [26, y, 5.55], 0.25, 16);
    for (let z = -16; z < 6; z += 3)
      rod(yard, gold, [26, y, z], [26, y, z + 0.13], 0.29);
  }
}

export function turbine({
  yard,
  box,
  solid,
  rod,
  surface,
  wall,
  metal,
  gold,
  label,
  blocks,
}) {
  const teal = surface("rusty_metal_sheet", 0x54a8aa, 0.42),
    iron = surface("rusty_metal_03", 0xb18d70, 0.51),
    black = 0x101719;
  const vanes = surface("rusty_metal_03", 0x91abb6, 0.67);
  for (const coating of [teal, iron, vanes]) {
    coating.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        // Project the worn coating at a consistent scale across the curved castings.
        vec3 axis=abs(normalize(cross(dFdx(lightPosition),dFdy(lightPosition))));
        vec3 weight=pow(axis,vec3(6.));
        weight/=max(.001,dot(weight,vec3(1.)));
        vec3 q=lightPosition*.68;
        vec3 oxide=texture2D(map,q.zy).rgb*weight.x+
          texture2D(map,q.xz).rgb*weight.y+texture2D(map,q.xy).rgb*weight.z;
        float patina=texture2D(roughnessMap,q.xy*vec2(2.4,.31)+q.z).g;
        float chip=texture2D(map,q.xy*3.1+q.z).g;
        vec2 face=vec2(q.x+q.z,q.y);
        float run=texture2D(map,face*vec2(4.3,.43)).g;
        float wear=smoothstep(.37,.84,patina*.85+oxide.r*.32+run*.27);
        diffuseColor.rgb*=mix(mix(oxide,oxide.ggg,.56)*1.44,vec3(.63,.61,.56),.27*wear);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.061,.022),wear*wear*.46);
        diffuseColor.rgb*=.72+.77*smoothstep(.06,.31,chip);
        float pitting=smoothstep(.16,.42,chip*.63+run*.47);
        diffuseColor.rgb+=vec3(.18,.16,.13)*smoothstep(.46,.59,chip);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.51,.28,.13),pitting*wear);
        diffuseColor.rgb*=1.-.49*exp(-abs(lightPosition.y-.64)*6.);
        // Interrupted safety bands on the cast barrel.
        if(lightPosition.x<12. && lightPosition.z < -8.97){
          float band=1.-smoothstep(.019,.028,abs(abs(lightPosition.y-2.65)-.055));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.58,.42,.19),band*(1.-pitting)*.74);
        }
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        float roughnessFactor=clamp(.17+patina*.36+wear*.1+chip*.34,.26,.86);
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
        float metalnessFactor=mix(metalness,.09,wear);
      `,
        );
    };
    coating.normalScale.setScalar(0.42);
  }
  const x = 10,
    y = 2.16,
    z = -8.65;
  const drum = (m, r, a, b) =>
    rod(yard, m, [x, y, z + a], [x, y, z + b], r, 64);
  const ring = (m, r, t, d) => {
    const o = new T.Mesh(
      new T.TorusGeometry(r, t, 10, 64),
      typeof m === "number"
        ? new T.MeshStandardMaterial({ color: m, metalness: 0.62 })
        : m,
    );
    o.position.set(x, y, z + d);
    yard.add(o);
  };
  solid(wall, x, 0.31, -10.56, 3.85, 0.62, 4);
  blocks.push({ x, z: -10.56, w: 1.71, d: 1.91, h: 3.78 });
  drum(teal, 1.58, -3.92, -0.41);
  for (let i = 0; i < 6; i++) {
    const a = -3.78 + i * 0.634;
    drum(i % 2 ? iron : metal, 1.66, a, a + 0.117);
    ring(teal, 1.59, 0.04, a + 0.19);
  }
  drum(iron, 1.7, -0.46, -0.28);
  drum(black, 1.47, -0.28, -0.26);
  ring(teal, 1.57, 0.137, -0.2);
  ring(iron, 1.38, 0.042, -0.14);
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI) / 18,
      c = Math.cos(a),
      s = Math.sin(a);
    const blade = box(
      yard,
      i % 3 ? vanes : iron,
      x + 0.897 * c,
      y + 0.897 * s,
      z - 0.167,
      0.97,
      0.13,
      0.095,
    );
    blade.rotation.set(0.48, 0, a + 0.24, "ZXY");
    const px = x + 1.57 * c,
      py = y + 1.57 * s;
    rod(yard, metal, [px, py, z - 0.1], [px, py, z + 0.014], 0.051, 6);
  }
  drum(iron, 0.58, -0.26, 0.01);
  drum(metal, 0.46, 0.01, 0.105);
  drum(teal, 0.345, 0.105, 0.14);
  ring(gold, 0.38, 0.022, 0.116);
  label("04", x, y, z + 0.15, 0.47, 0.34);
  for (const side of [-1, 1]) {
    const sx = x + side * 1.49;
    box(yard, metal, sx, 0.665, -10.6, 0.61, 0.09, 3.81);
    for (let bay = 0; bay < 5; bay++) {
      const pz = -12.03 + bay * 0.72;
      box(yard, teal, sx, 0.97, pz, 0.35, 0.55, 0.67, 0.025);
      box(yard, iron, sx + side * 0.195, 0.97, pz, 0.06, 0.46, 0.54, 0.019);
      for (const k of [-1, 1])
        for (const l of [-1, 1]) {
          const yy = 0.97 + k * 0.17,
            zz = pz + l * 0.21;
          rod(
            yard,
            metal,
            [sx + side * 0.22, yy, zz],
            [sx + side * 0.26, yy, zz],
            0.024,
            6,
          );
        }
      for (let j = 0; j < 5; j++)
        box(
          yard,
          black,
          sx + side * 0.227,
          0.87 + j * 0.053,
          pz,
          0.016,
          0.023,
          0.32,
        );
    }
    for (const yy of [1.39, 1.55]) {
      rod(
        yard,
        iron,
        [sx + side * 0.21, yy, -12.51],
        [sx + side * 0.21, yy, -8.9],
        0.053,
      );
      for (let j = 0; j < 4; j++) {
        const pz = -12.28 + j * 1.03;
        rod(
          yard,
          metal,
          [sx + side * 0.21, yy, pz],
          [sx + side * 0.21, yy, pz + 0.084],
          0.072,
        );
        box(yard, metal, sx, yy, pz, 0.43, 0.09, 0.065);
      }
    }
    box(yard, teal, x + side * 1.57, y, -10.6, 0.35, 0.15, 3.56);
    for (let j = 0; j < 15; j++) {
      const px = x + side * 1.68,
        pz = -12.18 + j * 0.23;
      rod(yard, metal, [px, y + 0.075, pz], [px, y + 0.16, pz], 0.054, 6);
    }
  }
  for (const pz of [-10.88, -3.04]) {
    solid(wall, 18, 0.24, pz, 2.2, 0.48, 2.54);
    for (let i = 0; i < 2; i++) {
      const px = 17.5 + i * 0.94,
        k = pz < -7 ? -1 : 1;
      const tube = new T.CatmullRomCurve3(
        [
          [px, 0.42, pz],
          [px, 2.27, pz],
          [px, 2.93, pz + k * 0.23],
          [px, 3.14, pz + k * 0.81],
          [px, 3.14, pz + k * 2.0],
        ].map((v) => new T.Vector3(...v)),
      );
      yard.add(
        new T.Mesh(new T.TubeGeometry(tube, 26, 0.398, 24), i ? teal : iron),
      );
      for (const h of [0.55, 1.91, 2.1])
        rod(yard, metal, [px, h, pz], [px, h + 0.13, pz], 0.46, 32);
    }
  }
}
