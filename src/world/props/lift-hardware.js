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
  function seat(g, x, y, z, exposure) {
    g.translate(x, y, z);
    g.applyMatrix4(fromMetres);
    const n = g.getAttribute("position").count;
    const lighting = new Uint8Array(n * 2);
    for (let i = 0; i < n; i++) {
      lighting[i * 2] = exposure;
      lighting[i * 2 + 1] = 192;
    }
    g.setAttribute("exposurePair", new T.BufferAttribute(lighting, 2, true));
    parts.push(g);
  }
  bottleFittings(seat);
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
