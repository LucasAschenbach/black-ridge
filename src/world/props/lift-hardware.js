import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import * as T from "three";

// The service-door handles, hinge pins and counterweight bolts share the
// existing wheel-fastener draw. Dimensions here are in fitted vehicle metres.
export function serviceHardware(bounds) {
  const size = bounds.getSize(new T.Vector3());
  const center = bounds.getCenter(new T.Vector3());
  const fromMetres = new T.Matrix4()
    .makeTranslation(center.x, bounds.min.y, center.z)
    .multiply(
      new T.Matrix4().makeScale(size.x / 1.48, size.y / 2.52, size.z / 4.15),
    );
  const parts = [];
  function seat(g, x, y, z, exposure, finish = 192) {
    g.translate(x, y, z);
    g.applyMatrix4(fromMetres);
    const n = g.getAttribute("position").count;
    const lighting = new Uint8Array(n * 2);
    for (let i = 0; i < n; i++) {
      lighting[i * 2] = exposure;
      lighting[i * 2 + 1] = finish;
    }
    g.setAttribute("exposurePair", new T.BufferAttribute(lighting, 2, true));
    parts.push(g);
  }
  bottleFittings(seat);
  // The second channel on these fittings selects trim in the shared shader.
  const steel = 16,
    rubber = 48,
    vinyl = 80,
    welt = 112,
    red = 144;
  function pad(w, h, d, r, x, y, z, pitch = 0, finish = vinyl, light = 207) {
    const g = mergeVertices(new RoundedBoxGeometry(w, h, d, 2, r));
    seat(g.rotateX(pitch), x, y, z, light, finish);
  }
  function line(points, r, finish, light = 206) {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
    seat(
      new T.TubeGeometry(path, points.length * 3, r, 6),
      0,
      0,
      0,
      light,
      finish,
    );
  }
  // Spring base, pressed shell and dished upholstery. Taper the shoulders
  // and bring the outer edges forward into the lumbar bolsters.
  pad(0.49, 0.075, 0.43, 0.018, 0, 1.252, -0.559, 0, rubber, 128);
  pad(0.528, 0.119, 0.45, 0.054, 0, 1.322, -0.552, 0.048);
  for (const [w, h, d, z, finish] of [
    [0.512, 0.566, 0.085, -0.825, rubber],
    [0.48, 0.53, 0.106, -0.775, vinyl],
  ]) {
    const g = new RoundedBoxGeometry(w, h, d, 3, 0.042);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        edge = ((2 * x) / w) ** 2;
      p.setXYZ(
        i,
        x * (1 - 0.18 * T.MathUtils.smoothstep(y, 0.044, 0.28)),
        y,
        p.getZ(i) + 0.016 * edge + 0.01 * Math.cos(9 * y + 1.5),
      );
    }
    g.deleteAttribute("normal");
    const shell = mergeVertices(g);
    shell.computeVertexNormals();
    seat(shell.rotateX(-0.18), 0, 1.587, z, 208, finish);
  }
  for (const side of [-1, 1]) {
    const x = side * 0.216;
    pad(0.097, 0.449, 0.145, 0.047, x, 1.575, -0.718, -0.21);
    pad(0.092, 0.099, 0.367, 0.044, x, 1.354, -0.55, 0.13);
    line(
      [
        [x, 1.399, -0.68],
        [x, 1.409, -0.612],
        [x, 1.381, -0.403],
        [x, 1.345, -0.366],
      ],
      0.004,
      welt,
    );
    line(
      [
        [x, 1.409, -0.615],
        [x, 1.52, -0.635],
        [x, 1.731, -0.679],
        [x, 1.776, -0.696],
      ],
      0.004,
      welt,
    );
    pad(
      0.022,
      0.174,
      0.075,
      0.01,
      side * 0.26,
      1.363,
      -0.733,
      -0.22,
      steel,
      160,
    );
    for (const [offset, r, finish] of [
      [0.276, 0.043, rubber],
      [0.289, 0.026, steel],
      [0.301, 0.014, rubber],
    ])
      seat(
        new T.CylinderGeometry(r, r, 0.017, 16).rotateZ(Math.PI / 2),
        side * offset,
        1.331,
        -0.727,
        210,
        finish,
      );
  }
  for (let j = 0; j < 4; j++) {
    pad(
      0.35,
      0.028,
      0.075,
      0.013,
      0,
      1.374 - j * 0.002,
      -0.64 + j * 0.075,
      0.048,
      vinyl,
      187,
    );
    const h = j * 0.081;
    pad(
      0.37,
      0.087,
      0.065,
      0.029,
      0,
      1.452 + h,
      -0.684 - h * 0.195,
      -0.18,
      vinyl,
      198,
    );
  }
  // Exposed slide rails with rubber bellows below the cushion.
  for (const x of [-0.168, 0.168]) {
    pad(0.058, 0.034, 0.447, 0.006, x, 1.22, -0.558, 0, steel, 160);
    for (let i = 0; i < 3; i++)
      pad(0.085, 0.012, 0.391, 0.005, x, 1.242 + i * 0.014, -0.558, 0, rubber);
  }
  pad(0.032, 0.128, 0.054, 0.009, 0.28, 1.38, -0.625, 0.3, rubber);
  pad(0.038, 0.019, 0.045, 0.006, 0.28, 1.445, -0.605, 0.3, red);
  // Wheel plane rises towards the mast. Mount the spinner on the rim.
  const tilt = -0.643;
  function wheel(g, x, height, finish) {
    seat(
      g.rotateX(tilt),
      x,
      1.47 + 0.8 * height,
      0.2305 - 0.6 * height,
      221,
      finish,
    );
  }
  wheel(
    new T.TorusGeometry(0.169, 0.019, 10, 40).rotateX(Math.PI / 2),
    0,
    0,
    rubber,
  );
  wheel(new T.CylinderGeometry(0.056, 0.067, 0.053, 24), 0, 0.009, rubber);
  wheel(new T.CylinderGeometry(0.042, 0.046, 0.009, 24), 0, 0.039, steel);
  wheel(new T.CylinderGeometry(0.036, 0.036, 0.011, 24), 0, 0.044, rubber);
  wheel(new T.CylinderGeometry(0.028, 0.031, 0.048, 16), 0.166, 0, steel);
  wheel(new T.CylinderGeometry(0.013, 0.018, 0.046, 12), 0.166, 0.041, steel);
  wheel(
    new T.SphereGeometry(0.034, 16, 10).scale(1, 0.87, 1),
    0.166,
    0.076,
    rubber,
  );
  wheel(new T.CylinderGeometry(0.017, 0.02, 0.006, 16), 0.166, 0.104, steel);
  // Sloped cooling grille following the counterweight casting.
  pad(0.572, 0.205, 0.048, 0.019, 0, 1.015, -2.023, 0.238, rubber, 116);
  for (let i = -3; i <= 3; i++)
    pad(
      0.501,
      0.011,
      0.036,
      0.005,
      0,
      1.015 + i * 0.023,
      -2.053 + i * 0.0056,
      0.43,
      steel,
      162,
    );
  for (const x of [-0.267, 0.267])
    for (const s of [-1, 1])
      seat(
        new T.CylinderGeometry(0.009, 0.009, 0.01, 6).rotateX(
          Math.PI / 2 + 0.238,
        ),
        x,
        1.015 + s * 0.075,
        -2.048 + s * 0.018,
        242,
        steel,
      );
  for (const x of [-0.231, 0.231]) {
    const band = new T.CylinderGeometry(0.171, 0.171, 0.044, 36, 1, true)
      .rotateZ(Math.PI / 2)
      .scale(1, 1, 0.96);
    seat(band, x, 1.5265, -1.73255, 165, rubber);
  }
  line(
    [
      [0.463, 1.526, -1.733],
      [0.521, 1.526, -1.733],
      [0.541, 1.498, -1.689],
      [0.538, 1.41, -1.572],
      [0.482, 1.336, -1.527],
      [0.432, 1.235, -1.51],
    ],
    0.013,
    rubber,
  );
  for (const side of [-1, 1]) {
    const panel = 0.6087;
    function fit(g, offset, y, z, exposure) {
      seat(g, side * (panel + offset), y, z, exposure);
    }
    function head(y, z, radius, height, offset = 0) {
      const g = new T.CylinderGeometry(radius * 0.92, radius, height, 6);
      g.rotateZ((-side * Math.PI) / 2);
      fit(g, offset + height * 0.47, y, z, 224);
    }
    // A recessed pull with a raised lip across the top of its casting.
    const casting = new T.CylinderGeometry(1, 1.08, 0.008, 8);
    casting.rotateY(Math.PI / 8).scale(0.064, 1, 0.032);
    casting.rotateZ((-side * Math.PI) / 2).rotateX(Math.PI / 2);
    fit(casting, 0.004, 0.557, -0.756, 123);
    const pocket = new T.BoxGeometry(0.012, 0.032, 0.077);
    fit(pocket, 0.011, 0.556, -0.756, 60);
    const grip = new T.BoxGeometry(0.022, 0.012, 0.077);
    fit(grip, 0.017, 0.569, -0.756, 217);
    for (const z of [-0.804, -0.708]) head(0.557, z, 0.006, 0.004, 0.009);

    for (const z of [-0.827, -0.5]) {
      fit(new T.BoxGeometry(0.01, 0.045, 0.081), 0.004, 0.398, z, 146);
      const pin = new T.CylinderGeometry(0.01, 0.01, 0.084, 8);
      pin.rotateX(Math.PI / 2);
      fit(pin, 0.012, 0.399, z, 206);
    }
    for (const z of [-1.815, -1.032])
      for (const y of [0.765, 1.129]) {
        const washer = new T.CylinderGeometry(0.017, 0.018, 0.0035, 12);
        washer.rotateZ((-side * Math.PI) / 2);
        fit(washer, 0.002, y, z, 101);
        head(y, z, 0.012, 0.009, 0.004);
      }
  }
  return parts;
}

// Spun ends and welded seams around the two existing shoulders. The valve
// and hose are on +X. Keep the whole assembly inside the original guard.
function bottleFittings(seat) {
  const y = 1.5265,
    z = -1.73255;
  const onAxis = (x, len, r, light, n = 18) => {
    const g = new T.CylinderGeometry(r, r, len, n).rotateZ(Math.PI / 2);
    seat(g, x, y, z, light);
  };
  for (const s of [-1, 1]) {
    const shell = new T.LatheGeometry(
      [
        [0.155, 0.344],
        [0.165, 0.35],
        [0.165, 0.36],
        [0.161, 0.377],
        [0.151, 0.397],
        [0.134, 0.415],
        [0.109, 0.425],
        [0.089, 0.429],
        [0.061, 0.429],
        [0.059, 0.42],
      ].map((p) => new T.Vector2(...p)),
      24,
    );
    shell.scale(1, 1, 0.96).rotateZ((-s * Math.PI) / 2);
    seat(shell, 0, y, z, 212);
    const seam = new T.TorusGeometry(0.164, 0.0046, 4, 24);
    seat(seam.rotateY(Math.PI / 2).scale(1, 1, 0.96), s * 0.355, y, z, 183);
    // Ratchet plate and folded latch on the rear of each clamp.
    const x = s * 0.231;
    seat(new T.BoxGeometry(0.061, 0.084, 0.013), x, y - 0.025, z - 0.164, 98);
    seat(
      new T.BoxGeometry(0.043, 0.085, 0.011).rotateX(-0.15),
      x,
      y - 0.004,
      z - 0.174,
      201,
    );
    for (const dy of [-0.05, 0.023]) {
      seat(
        new T.CylinderGeometry(0.008, 0.008, 0.072, 8).rotateZ(Math.PI / 2),
        x,
        y + dy,
        z - 0.175,
        236,
      );
    }
  }
  onAxis(-0.431, 0.012, 0.073, 126);
  onAxis(-0.44, 0.008, 0.061, 181);
  onAxis(-0.447, 0.018, 0.036, 172, 8);
  onAxis(0.435, 0.012, 0.071, 90);
  onAxis(0.448, 0.015, 0.065, 177, 10);
  // Brass service fitting, narrow stem and red scalloped shutoff wheel.
  onAxis(0.466, 0.016, 0.036, 202, 6);
  seat(
    new T.CylinderGeometry(0.021, 0.022, 0.053, 6),
    0.478,
    y + 0.044,
    z,
    192,
  );
  seat(
    new T.CylinderGeometry(0.009, 0.009, 0.038, 8),
    0.478,
    y + 0.079,
    z,
    151,
  );
  seat(
    new T.TorusGeometry(0.039, 0.008, 6, 16).rotateX(Math.PI / 2),
    0.478,
    y + 0.097,
    z,
    228,
  );
  for (const a of [0, Math.PI / 2])
    seat(
      new T.BoxGeometry(0.078, 0.008, 0.011).rotateY(a),
      0.478,
      y + 0.097,
      z,
      188,
    );
  seat(new T.CylinderGeometry(0.012, 0.012, 0.019, 6), 0.478, y + 0.1, z, 218);
}
