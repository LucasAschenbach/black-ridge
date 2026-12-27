import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { freightVents } from "../render/vapour.js";
import { tubeGlass } from "../render/worklights.js";

// Reuse the yard's scans. Set the repeats before merging the little parts so
// the tread on a metre of pipe stays the same size around a curved elbow.
// The finish attribute distinguishes painted, bare metal and rubber parts.
function fitterUV(g, code, seed) {
  const { uv, normal } = g.attributes;
  const p = g.parameters;
  const data = new Uint8Array(uv.count);
  data.fill(code);
  g.setAttribute("finish", new T.Uint8BufferAttribute(data, 1, true));
  const tau = Math.PI * 2;
  let w = 1,
    h = 1;
  if (g.type === "CylinderGeometry") {
    w = tau * p.radiusTop;
    h = p.height;
  }
  if (g.type === "TorusGeometry") {
    w = tau * p.radius;
    h = tau * p.tube;
  }
  if (g.type === "TubeGeometry") {
    w = p.path.getLength();
    h = tau * p.radius;
  }
  const dx = (seed * 0.618) % 1,
    dy = (seed * 0.423) % 1;
  for (let i = 0; i < uv.count; i++) {
    let sx = w,
      sy = h;
    if (g.type === "BoxGeometry") {
      sx = normal.getX(i) ? p.depth : p.width;
      sy = normal.getY(i) ? p.depth : p.height;
    }
    if (g.type === "CylinderGeometry" && Math.abs(normal.getY(i)) > 0.9)
      sx = sy = 2 * p.radiusTop;
    uv.setXY(i, dx + 0.62 * sx * uv.getX(i), dy + 0.62 * sy * uv.getY(i));
  }
}

function equipment(wear, relief, oxide) {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    map: wear,
    normalMap: relief,
    normalScale: new T.Vector2(0.72, 0.72),
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.scaleOxide = { value: oxide };
    shader.vertexShader =
      "attribute float finish; varying float coating;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n coating=finish;",
      );
    shader.fragmentShader =
      "uniform sampler2D scaleOxide; varying float coating;\n" +
      shader.fragmentShader
        .replace("#include <map_fragment>", "")
        .replace(
          "#include <color_fragment>",
          `
        #include <color_fragment>
        vec3 grain=texture2D(map,vMapUv).rgb;
        vec3 oxide=texture2D(scaleOxide,vMapUv*2.2).rgb;
        float seal=1.-step(.25,coating);
        float steel=smoothstep(.55,1.,coating);
        float pit=grain.r*.77+oxide.r*.39;
        float wear=(1.-seal)*smoothstep(.728,.804,pit);
        float exposed=(1.-seal)*smoothstep(.627,.706,pit);
        float base=1.-smoothstep(.0,.54,lightPosition.y);
        diffuseColor.rgb*=clamp(.47+.72*grain.g+.23*grain.b-oxide.r*.27,.33,1.16);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.247,.203),exposed*.58);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.088,.024)*(.32+oxide.r),wear);
        diffuseColor.rgb*=1.-base*.46;
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        float roughnessFactor=clamp(.21+.48*grain.b-.185*steel+.23*seal-.092*exposed+.27*wear,.197,.91);
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
        float metalnessFactor=clamp(.23+.53*steel+.45*exposed-.23*seal-.62*wear,0.,.9);
      `,
        );
  };
  return material;
}

// The sheet curls over the inlet. Vary pitch as the chord widens, leaving
// a narrow, uneven band of reflected window light behind the wire guard.
function impellerBlade() {
  const g = new T.PlaneGeometry(1, 1, 3, 7);
  const { position, uv } = g.attributes;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i),
      r = 0.13 + 0.556 * u;
    const chord = 0.51 - 0.17 * u + 0.08 * Math.sin(u * 3.14);
    const a = chord * (v - 0.5) + u * u * 0.235;
    const x = (v - 0.5) * (0.101 - 0.045 * u) + 0.033 * Math.sin(v * 3.14);
    position.setXYZ(i, x, r * Math.cos(a), r * Math.sin(a));
    uv.setXY(i, u * 0.556, v * 0.238);
  }
  g.computeVertexNormals();
  return g;
}

// Freight Hall's decommissioned compressor bank. All fittings hug solid
// equipment and walls or hang above the playable volume.
export function interior(world, wear, relief, oxide) {
  const mobile = world.userData.mobile;
  const hall = new T.Group();
  hall.name = "Freight / compressor gallery";
  world.add(hall);
  const iron = 0x4c5353,
    rubber = 0x191b1c,
    zinc = 0xaaa594,
    red = 0x96381c,
    teal = 0x377465,
    amber = 0xe79a32;
  const pieces = [],
    lamps = [];
  function part(g, color, x, y, z, rx = 0, ry = 0, rz = 0, lit = false) {
    if (!lit)
      fitterUV(
        g,
        color === rubber
          ? 0
          : color === zinc
            ? 255
            : color === iron
              ? 191
              : 110,
        pieces.length,
      );
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const n = g.attributes.position.count,
      c = new T.Color(color);
    if (lit) c.multiplyScalar(4.7);
    const rgb = new T.BufferAttribute(new Float32Array(n * 3), 3);
    for (let i = 0; i < n; i++) rgb.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute("color", rgb);
    (lit ? lamps : pieces).push(g);
  }
  const box = (m, x, y, z, w, h, d, ...r) =>
    part(new T.BoxGeometry(w, h, d), m, x, y, z, ...r);
  const pipe = (m, x, y, z, r, h, rx = 0, rz = 0) =>
    part(new T.CylinderGeometry(r, r, h, mobile && r < 0.16 ? 8 : 16), m, x, y, z, rx, 0, rz);
  const ring = (m, x, y, z, r, s) =>
    part(
      new T.TorusGeometry(r, s, mobile ? 4 : 6, (r > 0.53 ? 48 : 32) * (mobile ? .625 : 1)),
      m,
      x,
      y,
      z,
      0,
      Math.PI / 2,
    );
  const cable = (m, r, ...nodes) => {
    const curve = new T.CatmullRomCurve3(nodes.map((p) => new T.Vector3(...p)));
    part(new T.TubeGeometry(curve, nodes.length * (mobile ? 4 : 6), r, mobile ? 4 : 7), m, 0, 0, 0);
  };
  const half = Math.PI / 2;
  // A ladder tray along the loading track carries loose wiring and strip
  // fixtures. Suspensions register with the roof trusses at 3.25 m centres.
  for (const z of [-0.25, 3, 6.25]) {
    for (const x of [-14.62, -9.52]) {
      pipe(iron, x, 5.86, z, 0.018, 3.66);
      box(iron, x, 4.05, z, 0.12, 0.18, 0.19);
    }
    box(iron, -12.06, 4.01, z, 5.21, 0.105, 0.09);
    box(iron, -12.06, 4.07, z, 5.21, 0.025, 0.16);
    for (const x of [-14.45, -14.15, -13.85]) {
      pipe(iron, x, 4.19, z, 0.117, 0.07, half);
      for (const k of [-1, 1])
        pipe(zinc, x + k * 0.105, 4.112, z, 0.018, 0.065);
    }
    const y = z === 3 ? 3.42 : 3.68;
    for (const dx of [-0.83, 0.83])
      pipe(zinc, -11.7 + dx, (4 + y) / 2, z, 0.012, 4 - y);
    box(iron, -11.7, y, z, 2.12, 0.11, 0.28);
    for (const dz of [-0.074, 0.074]) {
      const lit = z !== 3 || dz < 0;
      box(
        lit ? 0xc4faff : 0x8b8776,
        -11.7,
        y - 0.066,
        z + dz,
        2,
        0.038,
        0.052,
        0,
        0,
        0,
        lit,
      );
    }
    for (const side of [-1, 1]) {
      box(iron, -11.7 + side * 1.04, y - 0.045, z, 0.064, 0.13, 0.288);
      box(0x6a6b63, -11.7, y - 0.046, z + side * 0.131, 2.1, 0.053, 0.035);
    }
    for (let i = -4; i <= 4; i++)
      box(iron, -11.7 + i * 0.24, y - 0.088, z, 0.012, 0.015, 0.28);
    cable(
      rubber,
      0.018,
      [-12.44, y, z],
      [-12.8, y - 0.16, z + 0.1],
      [-13.37, 3.77, z + 0.11],
      [-14.62, 4.08, z],
    );
  }
  for (const x of [-9.72, -9.36]) box(iron, x, 4.12, 3, 0.042, 0.15, 12.45);
  for (let i = 0; i < 50; i++)
    box(iron, -9.54, 4.086, -3.13 + i * 0.25, 0.34, 0.025, 0.035);
  for (let i = 0; i < 4; i++) {
    const x = -9.66 + i * 0.078;
    cable(
      i === 1 ? red : rubber,
      0.034,
      [x, 4.13, 9.18],
      [x, 4.13, 6.25],
      [x, 4.14, 4.2],
      [x, 4.13, 3],
      [x, 4.13, -0.25],
      [x, 4.13, -3.18],
    );
  }
  for (const z of [-3.16, 9.16]) box(iron, -9.54, 4.124, z, 0.43, 0.238, 0.255);

  // Carry the lateral feed below the longitudinal mains on its own tray.
  // One intermediate hanger picks up both of the north roof trusses.
  const crossZ = -0.66,
    trayY = 3.64;
  for (const k of [-1, 1])
    box(iron, -13, trayY + 0.032, crossZ + k * 0.153, 10.77, 0.09, 0.032);
  for (let i = 0; i < 44; i++)
    box(iron, -18.35 + i * 0.247, trayY - 0.005, crossZ, 0.036, 0.023, 0.33);
  for (const x of [-18.49, -7.49]) {
    box(iron, x, trayY + 0.064, crossZ, 0.36, 0.36, 0.42);
    const face = x + (x < -13 ? 0.18 : -0.18);
    for (const dy of [-0.064, 0.176])
      for (const dz of [-0.16, 0.16])
        pipe(zinc, face, trayY + dy, crossZ + dz, 0.017, 0.025, 0, half);
  }
  box(iron, -14.82, 7.59, -1.875, 0.13, 0.17, 3.45);
  for (const [x, top] of [
    [-17.63, 4.44],
    [-14.82, 7.58],
    [-9.54, 4.1],
  ]) {
    box(iron, x, trayY - 0.059, crossZ, 0.11, 0.056, 0.454);
    box(iron, x, top - 0.024, crossZ, 0.144, 0.095, 0.436);
    for (const k of [-1, 1]) {
      const z = crossZ + k * 0.197,
        bottom = trayY - 0.084;
      pipe(iron, x, (top + bottom) / 2, z, 0.015, top - bottom);
      pipe(zinc, x, bottom + 0.006, z, 0.028, 0.043);
    }
  }
  for (let i = 0; i < 4; i++) {
    const z = crossZ - 0.105 + i * 0.07;
    cable(
      i === 3 ? red : rubber,
      0.023,
      [-18.4, trayY + 0.035, z],
      [-16.1, trayY + 0.025, z],
      [-13, trayY + 0.025, z],
      [-10, trayY + 0.025, z],
      [-7.58, trayY + 0.04, z],
    );
  }

  // Flanged service risers, drain valves and pump isolation boxes.
  for (const z of [-1.46, 7.31, 3.17]) {
    const west = z === 3.17,
      side = west ? 1 : -1,
      x = west ? -18.34 : -7.51;
    for (const [dz, r, m] of [
      [-0.6, 0.055, zinc],
      [-0.3, 0.115, teal],
      [0.06, 0.142, teal],
      [0.43, 0.083, red],
    ]) {
      pipe(m, x, 2.06, z + dz, r, 4.06);
      cable(
        m,
        r,
        [x, 3.985, z + dz],
        [x, 4.102, z + dz],
        [x - side * 0.096, 4.21, z + dz],
        [x - side * 0.246, 4.245, z + dz],
        [x - side * 0.4, 4.245, z + dz],
      );
      pipe(zinc, x - side * 0.177, 4.236, z + dz, r + 0.029, 0.049, 0, half);
      for (const y of [0.26, 1.3, 3.22]) {
        pipe(iron, x, y, z + dz, r + 0.043, 0.087);
        pipe(zinc, x, y + 0.033, z + dz, r + 0.047, 0.014);
      }
    }
    for (const y of [0.26, 3.22])
      box(iron, x - side * 0.133, y, z, 0.175, 0.115, 1.56);
    const vz = z + 0.06,
      vy = 1.31,
      vx = x + side * 0.248;
    pipe(iron, x + side * 0.133, vy, vz, 0.04, 0.27, 0, half);
    ring(red, vx, vy, vz, 0.188, 0.019);
    for (let i = 0; i < 3; i++)
      box(red, vx, vy, vz, 0.023, 0.377, 0.022, (i * Math.PI) / 3);
    pipe(zinc, vx, vy, vz, 0.047, 0.062, 0, half);
    box(iron, x, 2.28, z + 0.46, 0.31, 0.87, 0.57);
    box(0xa29273, x + side * 0.16, 2.28, z + 0.46, 0.024, 0.815, 0.518);
    for (let i = 0; i < 6; i++)
      box(
        iron,
        x + side * 0.176,
        2.56 - i * 0.035,
        z + 0.46,
        0.025,
        0.016,
        0.36,
      );
    for (let j = 0; j < 3; j++) {
      const zz = z + 0.32 + j * 0.14;
      pipe(rubber, x + side * 0.184, 2.18, zz, 0.046, 0.04, 0, half);
      box(
        [0xfb5229, 0xb99e52, 0x323737][j],
        x + side * 0.203,
        2.18,
        zz,
        0.025,
        0.053,
        0.053,
        0,
        0,
        0,
        !j,
      );
      cable(
        rubber,
        0.019,
        [x, 1.85, zz],
        [x + side * 0.09, 1.39 - j * 0.11, zz + 0.24],
        [x, 1.15, zz],
        [x, 0.72, zz],
        [x - side * 0.32, 0.68, zz],
      );
    }
  }

  // Bleed pipes join the valve mouths used by the volumetric pass.
  for (const [x, y, z] of freightVents) {
    const sign = x < -13 ? -1 : 1;
    pipe(iron, x + 0.235 * sign, y - 0.23, z, 0.047, 0.47, 0, half);
    pipe(zinc, x + 0.245 * sign, y - 0.23, z, 0.084, 0.046, 0, half);
    pipe(iron, x, y - 0.119, z, 0.043, 0.228);
    pipe(red, x, y - 0.167, z, 0.071, 0.104);
    pipe(zinc, x, y - 0.035, z, 0.058, 0.061);
    pipe(rubber, x, y - 0.005, z, 0.042, 0.013);
    pipe(iron, x, y - 0.23, z, 0.054, 0.108);
  }

  // Inlet flanges stand proud of the compressor cases. Dish the wire
  // guards out toward the hubs so the radial supports catch separate rims.
  const swept = impellerBlade();
  for (const bay of [0, 6]) {
    for (const z of [bay - 0.88, bay + 0.88]) {
      const x = -16.328,
        y = 2.48;
      const drum = (m, offset, radius, length, segments = 40) =>
        part(
          new T.CylinderGeometry(radius, radius, length, segments),
          m,
          x + offset,
          y,
          z,
          0,
          0,
          half,
        );
      drum(rubber, -0.109, 0.793, 0.048, 48);
      ring(iron, x - 0.038, y, z, 0.746, 0.052);
      ring(0x62584a, x + 0.004, y, z, 0.72, 0.034);
      ring(zinc, x + 0.02, y, z, 0.7, 0.008);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const cy = Math.cos(a),
          sz = Math.sin(a);
        part(swept.clone(), 0x575955, x - 0.036, y, z, a + 0.14 * z - 0.39);
        box(
          iron,
          x + 0.068,
          y + cy * 0.422,
          z + sz * 0.422,
          0.018,
          0.621,
          0.014,
          a,
        );
        pipe(
          iron,
          x + 0.014,
          y + cy * 0.756,
          z + sz * 0.756,
          0.035,
          0.067,
          0,
          half,
        );
        part(
          new T.CylinderGeometry(0.021, 0.021, 0.022, 6),
          zinc,
          x + 0.055,
          y + cy * 0.756,
          z + sz * 0.756,
          0,
          0,
          half,
        );
      }
      drum(iron, 0.006, 0.162, 0.204);
      ring(zinc, x + 0.106, y, z, 0.149, 0.007);
      drum(0x4e3b2b, 0.109, 0.127, 0.014, 32);
      drum(amber, 0.12, 0.099, 0.017, 32);
      drum(0xa1602b, 0.13, 0.059, 0.009, 24);
      drum(zinc, 0.142, 0.03, 0.021, 6);
      for (let i = 1; i <= 8; i++)
        ring(
          i % 3 ? 0x9b9481 : zinc,
          x + 0.086,
          y,
          z,
          0.159 + i * 0.068,
          0.007,
        );
      for (const dy of [-0.729, 0.729])
        for (const dz of [-0.73, 0.73]) {
          pipe(iron, x - 0.067, y + dy, z + dz, 0.052, 0.121, 0, half);
          part(
            new T.CylinderGeometry(0.025, 0.025, 0.02, 6),
            zinc,
            x + 0.003,
            y + dy,
            z + dz,
            0,
            0,
            half,
          );
        }
    }
    for (const z of [bay - 1.78, bay, bay + 1.78]) {
      box(iron, -16.36, 1.74, z, 0.098, 3.4, 0.101);
      for (let i = 0; i < 6; i++)
        pipe(zinc, -16.296, 0.35 + i * 0.565, z, 0.019, 0.033, 0, half);
    }
    for (const dz of [-1.56, 1.56]) {
      cable(
        rubber,
        0.027,
        [-16.28, 1.52, bay + dz],
        [-16.2, 0.78, bay + dz + 0.07],
        [-16.34, 0.11, bay + dz],
        [-17, 0.05, bay + dz],
      );
    }
  }

  // Flush drainage channels along the traffic lanes. Individual cast
  // sections are interrupted where the side door crosses the aisle.
  for (const x of [-13.99, -10.01]) {
    for (let i = 0; i < 12; i++) {
      if (i > 3 && i < 8) continue;
      const z = i - 2.5;
      box(0x191714, x, 0.036, z, 0.211, 0.005, 0.998);
      for (const dx of [-0.107, 0.107])
        box(iron, x + dx, 0.04, z, 0.019, 0.008, 0.998);
      for (let j = 0; j < 16; j++)
        box(
          j % 4 ? iron : 0x656055,
          x,
          0.04,
          z - 0.47 + j * 0.0625,
          0.203,
          0.008,
          0.023,
        );
      for (const dx of [-0.063, 0.063])
        pipe(zinc, x + dx, 0.045, z - 0.47, 0.01, 0.004);
    }
  }

  // Backlit escape boxes are visible through the haze from either door.
  const exit = document.createElement("canvas");
  exit.width = 512;
  exit.height = 144;
  const ctx = exit.getContext("2d");
  ctx.fillStyle = "#00604e";
  ctx.fillRect(0, 0, 512, 144);
  ctx.strokeStyle = "#bfffe7";
  ctx.lineWidth = 5;
  ctx.strokeRect(7, 7, 498, 130);
  ctx.fillStyle = "#f1fff9";
  ctx.font = "bold 116px Arial";
  ctx.fillText("EXIT", 40, 115);
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(413, 117);
  ctx.lineTo(413, 35);
  ctx.moveTo(373, 76);
  ctx.lineTo(413, 35);
  ctx.lineTo(453, 76);
  ctx.stroke();
  const map = new T.CanvasTexture(exit);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const panel = new T.MeshBasicMaterial({
    map,
    color: new T.Color(2.45, 2.45, 2.45),
  });
  for (const side of [-1, 1]) {
    const face = 3 + side * 6.02;
    box(iron, -12, 3.859, face, 1.09, 0.351, 0.156);
    const light = new T.Mesh(new T.PlaneGeometry(1, 0.281), panel);
    light.position.set(-12, 3.859, face - side * 0.082);
    light.rotation.y = side > 0 ? Math.PI : 0;
    hall.add(light);
  }

  // Service hatches on the end caps. The diagram is baked once, with fine
  // edge chipping and rust tracks running from the latch screws.
  const label = document.createElement("canvas");
  label.width = 512;
  label.height = 792;
  const g = label.getContext("2d");
  g.fillStyle = "#495152";
  g.fillRect(0, 0, 512, 792);
  g.fillStyle = "#ece2be";
  g.font = "bold 132px Arial";
  g.fillText("CA", 32, 149);
  g.font = "bold 41px Arial";
  g.fillText("COMPRESSOR", 38, 202);
  g.fillStyle = "#d59137";
  g.fillRect(37, 234, 438, 7);
  g.fillStyle = "#292726";
  g.fillRect(38, 280, 433, 202);
  g.fillStyle = "#b3803d";
  g.fillRect(49, 291, 411, 50);
  g.fillStyle = "#252422";
  g.font = "bold 36px Arial";
  g.fillText("WARNING", 68, 329);
  g.font = "bold 31px Arial";
  g.fillStyle = "#d4d0c1";
  g.fillText("HIGH PRESSURE", 68, 392);
  g.fillText("ISOLATE BEFORE USE", 68, 438);
  let seed = 7538;
  const rand = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 14600; i++) {
    const edge = i % 3 === 0;
    g.fillStyle = i % 2 ? "#28150550" : "#d2be9322";
    g.fillRect(
      edge ? (rand() < 0.5 ? 0 : 512) + (rand() - 0.5) * 52 : rand() * 512,
      rand() * 792,
      rand() * 6,
      rand() * 5,
    );
  }
  for (const x of [13, 499])
    for (const y of [15, 768]) {
      for (let i = 0; i < 64; i++) {
        g.fillStyle = "#60311213";
        g.fillRect(
          x + (rand() - 0.5) * 23,
          y + rand() * 12,
          rand() * 4,
          rand() * 144,
        );
      }
      g.fillStyle = "#ad9d87";
      g.fillRect(x - 5, y - 4, 10, 9);
    }
  const enamel = new T.CanvasTexture(label);
  enamel.colorSpace = T.SRGBColorSpace;
  enamel.anisotropy = 4;
  const hatches = new T.MeshStandardMaterial({
    map: enamel,
    metalness: 0.18,
    roughness: 0.68,
  });
  const panels = [];
  for (const bay of [0, 6])
    for (const side of [-1, 1]) {
      const face = bay + side * 1.85;
      const x = -17.25;
      for (const dx of [-0.67, 0.67]) {
        box(iron, x + dx, 1.75, face + side * 0.081, 0.067, 3.34, 0.075);
        for (let j = 0; j < 5; j++)
          pipe(
            zinc,
            x + dx,
            0.45 + j * 0.64,
            face + side * 0.131,
            0.021,
            0.032,
            half,
          );
      }
      for (let j = 0; j < 3; j++) {
        const y = 0.69 + j * 0.9;
        box(rubber, x, y, face + side * 0.029, 1.21, 0.731, 0.052);
        const hx = x - side * 0.324;
        if (j !== 1) {
          for (let k = 0; k < 10; k++)
            box(
              iron,
              hx,
              y + 0.293 - k * 0.065,
              face + side * 0.081,
              0.46,
              0.042,
              0.07,
              0.36 * side,
            );
        } else
          panels.push(
            new T.PlaneGeometry(0.452, 0.687)
              .rotateY(side === 1 ? 0 : Math.PI)
              .translate(hx, y, face + side * 0.062),
          );
        if (j === 1)
          for (let k = 0; k < 4; k++)
            box(
              iron,
              hx,
              y - 0.14 - k * 0.051,
              face + side * 0.079,
              0.362,
              0.029,
              0.037,
              0.27 * side,
            );
        for (let k = 0; k < 10; k++)
          box(
            iron,
            x + side * 0.241,
            y + 0.293 - k * 0.065,
            face + side * 0.081,
            0.576,
            0.042,
            0.07,
            0.36 * side,
          );
      }
    }
  const service = new T.Mesh(mergeGeometries(panels), hatches);
  service.receiveShadow = true;
  hall.add(service);

  // An enamel hose cabinet with glazing, recessed latch and brass couplings.
  const cabinet = -15.817;
  box(red, cabinet, 1.42, 9.085, 1.09, 1.33, 0.195);
  box(0x531d16, cabinet, 1.42, 8.973, 0.997, 1.215, 0.045);
  box(0x381e19, cabinet, 1.42, 8.944, 0.89, 0.99, 0.016);
  const winding = [];
  for (let i = 0; i <= 160; i++) {
    const t = i / 160,
      a = -Math.PI * 10 * t,
      r = 0.126 + 0.241 * t;
    winding.push(
      new T.Vector3(cabinet + r * Math.cos(a), 1.453 + r * Math.sin(a), 8.911),
    );
  }
  for (const [x, y, z] of [
    [0.368, 1.422, 8.909],
    [0.363, 1.339, 8.889],
    [0.342, 1.247, 8.867],
    [0.342, 1.178, 8.867],
  ])
    winding.push(new T.Vector3(cabinet + x, y, z));
  part(
    new T.TubeGeometry(new T.CatmullRomCurve3(winding), mobile ? 160 : 240, 0.023, mobile ? 5 : 10),
    0xb49b78,
    0,
    0,
    0,
  );
  pipe(zinc, cabinet, 1.453, 8.903, 0.117, 0.084, half);
  pipe(iron, cabinet, 1.453, 8.855, 0.044, 0.017, half);
  pipe(zinc, cabinet, 1.453, 8.844, 0.025, 0.017, half);
  const nozzleX = cabinet + 0.342;
  pipe(zinc, nozzleX, 1.176, 8.867, 0.039, 0.059);
  pipe(amber, nozzleX, 1.093, 8.867, 0.034, 0.136);
  pipe(iron, nozzleX, 0.999, 8.867, 0.045, 0.052);
  box(iron, nozzleX, 1.082, 8.906, 0.13, 0.045, 0.071);
  pipe(zinc, nozzleX, 1.082, 8.865, 0.036, 0.047);
  for (const dx of [-0.479, 0.479])
    box(red, cabinet + dx, 1.42, 8.829, 0.088, 1.24, 0.067);
  for (const y of [0.881, 1.959])
    box(red, cabinet, y, 8.829, 1.043, 0.148, 0.067);
  box(zinc, cabinet + 0.478, 1.424, 8.786, 0.044, 0.164, 0.053);
  for (const y of [0.966, 1.874])
    pipe(iron, cabinet - 0.52, y, 8.82, 0.032, 0.144);
  pipe(red, cabinet, 0.428, 9.092, 0.055, 0.79);
  pipe(iron, cabinet, 0.283, 9.092, 0.082, 0.089);
  for (const i of [-1, 1])
    box(zinc, cabinet + i * 0.32, 1.96, 8.791, 0.227, 0.048, 0.012);
  box(zinc, cabinet, 1.96, 8.791, 0.082, 0.082, 0.012);

  // A severed charging lead loops across the concrete from the east station.
  cable(
    rubber,
    0.021,
    [-7.52, 1.93, -1.12],
    [-7.83, 0.12, -1.05],
    [-8.1, 0.063, -0.78],
    [-8.53, 0.062, -0.6],
    [-9.6, 0.062, -0.88],
    [-10.66, 0.062, -0.53],
    [-11.09, 0.063, 0.18],
    [-10.9, 0.062, 0.8],
    [-10.17, 0.062, 0.6],
    [-10.01, 0.062, -0.12],
    [-10.41, 0.108, -0.54],
    [-10.99, 0.063, -0.83],
    [-11.78, 0.062, -0.49],
    [-12.73, 0.062, -0.29],
    [-13.23, 0.062, -0.41],
  );
  pipe(amber, -13.3, 0.084, -0.41, 0.045, 0.174, 0, half);
  pipe(rubber, -13.395, 0.084, -0.41, 0.049, 0.058, 0, half);

  const steel = equipment(wear, relief, oxide);
  const diffuser = new T.MeshBasicMaterial({ vertexColors: true });
  diffuser.color = tubeGlass;
  for (const [geos, mat] of [
    [pieces, steel],
    [lamps, diffuser],
  ]) {
    const mesh = new T.Mesh(mergeGeometries(geos), mat);
    mesh.userData.stationDetail = mat === steel;
    mesh.castShadow = mesh.receiveShadow = mat === steel;
    hall.add(mesh);
  }
}
