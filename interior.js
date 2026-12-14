import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Freight Hall's decommissioned compressor bank. All fittings hug solid
// equipment and walls or hang above the playable volume.
export function interior(world) {
  const hall = new T.Group();
  hall.name = "Freight / compressor gallery";
  world.add(hall);
  const iron = 0x4c5353,
    rubber = 0x191b1c,
    zinc = 0xaaa594,
    red = 0xa34629,
    teal = 0x468483,
    amber = 0xe79a32;
  const pieces = [],
    lamps = [];
  function part(g, color, x, y, z, rx = 0, ry = 0, rz = 0, lit = false) {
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
    part(new T.CylinderGeometry(r, r, h, 16), m, x, y, z, rx, 0, rz);
  const ring = (m, x, y, z, r, s) =>
    part(new T.TorusGeometry(r, s, 6, 32), m, x, y, z, 0, Math.PI / 2);
  const cable = (m, r, ...nodes) => {
    const curve = new T.CatmullRomCurve3(nodes.map((p) => new T.Vector3(...p)));
    part(new T.TubeGeometry(curve, nodes.length * 6, r, 7), m, 0, 0, 0);
  };
  const half = Math.PI / 2;
  // A ladder tray along the loading track carries loose wiring and strip
  // fixtures. Suspensions register with the roof trusses at 3.25 m centres.
  for (const z of [-0.25, 3, 6.25]) {
    for (const x of [-13.95, -9.52]) {
      pipe(iron, x, 5.86, z, 0.018, 3.66);
      box(iron, x, 4.05, z, 0.12, 0.18, 0.19);
    }
    box(iron, -11.735, 4.01, z, 4.56, 0.105, 0.09);
    box(iron, -11.735, 4.07, z, 4.56, 0.025, 0.16);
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
    for (let i = -4; i <= 4; i++)
      box(iron, -11.7 + i * 0.24, y - 0.088, z, 0.012, 0.015, 0.28);
    cable(
      rubber,
      0.018,
      [-12.44, y, z],
      [-12.8, y - 0.16, z + 0.1],
      [-13.37, 3.77, z + 0.11],
      [-13.93, 4.08, z],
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
      [x + 0.25, 3.48 + i * 0.12, 4.2],
      [x, 4.13, 3],
      [x, 4.13, -0.25],
      [x, 4.13, -3.18],
    );
    cable(
      i === 3 ? red : rubber,
      0.014 + i * 0.004,
      [-18.51, 4, -1.7],
      [-16.34, 3.62 + i * 0.11, -1.5],
      [-14.25, 4.16, -1.1],
      [-12.32 + i * 0.24, 3.11 + i * 0.17, -1.45],
      [-9.55, 4.12, -1.6],
      [-7.35, 3.84, -1.9],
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

  // Two independent fans per bank with skewed blades and welded radial guards.
  for (const bay of [0, 6]) {
    for (const z of [bay - 0.88, bay + 0.88]) {
      const x = -16.315,
        y = 2.48;
      pipe(rubber, x - 0.06, y, z, 0.76, 0.045, 0, half);
      ring(iron, x, y, z, 0.75, 0.068);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + 0.24;
        box(
          0x747977,
          x - 0.018,
          y + Math.cos(a) * 0.397,
          z + Math.sin(a) * 0.397,
          0.036,
          0.59,
          0.249,
          a,
          0,
          0,
        );
        box(
          iron,
          x + 0.06,
          y + Math.cos(a) * 0.365,
          z + Math.sin(a) * 0.365,
          0.018,
          0.73,
          0.019,
          a,
        );
      }
      pipe(iron, x, y, z, 0.17, 0.168, 0, half);
      pipe(amber, x + 0.086, y, z, 0.085, 0.012, 0, half);
      for (let i = 1; i <= 8; i++)
        ring(0x777970, x + 0.062, y, z, 0.11 + i * 0.075, 0.0095);
      for (const dy of [-0.65, 0.65])
        for (const dz of [-0.65, 0.65])
          pipe(zinc, x - 0.048, y + dy, z + dz, 0.034, 0.117, 0, half);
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
  for (let i = 0; i < 6; i++)
    part(
      new T.TorusGeometry(0.124 + i * 0.048, 0.024, 6, 36),
      0xb49b78,
      cabinet,
      1.453,
      8.911,
    );
  pipe(zinc, cabinet, 1.453, 8.903, 0.117, 0.084, half);
  pipe(amber, cabinet + 0.34, 1.16, 8.865, 0.037, 0.402);
  pipe(zinc, cabinet + 0.34, 1.03, 8.865, 0.055, 0.051);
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

  // Project chipped paint and oxide in world space so neighbouring fittings
  // use the same weathering scale regardless of their primitive UVs.
  const wear = new T.TextureLoader().load("/assets/rusty_metal_03_diff.jpg");
  wear.wrapS = wear.wrapT = T.RepeatWrapping;
  const steel = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.54,
    metalness: 0.31,
  });
  steel.onBeforeCompile = (shader) => {
    shader.uniforms.freightWear = { value: wear };
    shader.vertexShader =
      "varying vec3 steelP;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nsteelP=position;",
      );
    shader.fragmentShader =
      "varying vec3 steelP; uniform sampler2D freightWear;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      vec3 patina=texture2D(freightWear,vec2(steelP.x+steelP.z,steelP.y+steelP.x*.41)*.65).rgb;
      diffuseColor.rgb*=clamp(.31+patina*1.57,.25,1.43);
      diffuseColor.rgb*=.52+.48*smoothstep(.02,.47,steelP.y);
    `,
      );
  };
  for (const [geos, mat] of [
    [pieces, steel],
    [lamps, new T.MeshBasicMaterial({ vertexColors: true })],
  ]) {
    const mesh = new T.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = mesh.receiveShadow = mat === steel;
    hall.add(mesh);
  }
}
