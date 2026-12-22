import * as T from "three";

function pipeFinish(sheet) {
  const finish = new T.MeshStandardMaterial({
    map: sheet.map,
    roughnessMap: sheet.roughnessMap,
    normalMap: sheet.normalMap,
    normalScale: new T.Vector2(0.49, 0.49),
    roughness: 0.78,
    metalness: 0.26,
    vertexColors: true,
  });
  finish.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
        vec3 scale = texture2D(map, vMapUv).rgb;
        vec3 pores = texture2D(map, vMapUv * 4.7 + vec2(.37, .13)).rgb;
        float stain = scale.r - scale.b + .35 * (pores.r - pores.b);
        float rust = smoothstep(.115, .209, stain);
        float worn = smoothstep(.08, .137, stain) - rust;
        float rain = texture2D(map, vMapUv * vec2(3.1, .41) + vec2(.23, .62)).g;
        vec3 enamel = vColor.rgb * clamp(.39 + 2.63 * scale.g + .8 * pores.g + .61 * rain, .32, 1.52);
        vec3 oxide = vec3(.16, .064, .027) * (.66 + 1.8 * pores.r);
        diffuseColor.rgb = mix(mix(enamel, vec3(.22, .202, .164), worn * .36), oxide, rust * .78);
        `,
      )
      .replace("#include <color_fragment>", "")
      .replace(
        "#include <roughnessmap_fragment>",
        `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(.24 + roughnessFactor * .49 + rust * .29 - worn * .13, .27, .88);
        `,
      );
  };
  return finish;
}

function dialMaterial() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const c = canvas.getContext("2d");
  const enamel = c.createRadialGradient(99, 85, 10, 128, 128, 129);
  enamel.addColorStop(0, "#dbd8cb");
  enamel.addColorStop(0.73, "#c8c0ab");
  enamel.addColorStop(1, "#77756b");
  c.fillStyle = enamel;
  c.fillRect(0, 0, 256, 256);
  c.translate(128, 128);
  for (let i = 0; i <= 30; i++) {
    c.save();
    c.rotate((i / 30 - 0.5) * 1.5 * Math.PI);
    c.fillStyle = i > 24 ? "#885244" : "#302d2a";
    c.fillRect(-1, -104, i % 5 === 0 ? 3 : 2, i % 5 === 0 ? 15 : 7);
    if (i % 5 === 0) {
      c.translate(0, -72);
      c.rotate(-(i / 30 - 0.5) * 1.5 * Math.PI);
      c.font = "17px Arial";
      c.textAlign = "center";
      c.fillText(String(i / 5), 0, 6);
    }
    c.restore();
  }
  c.fillStyle = "#403c34";
  c.textAlign = "center";
  c.font = "bold 14px Arial";
  c.fillText("bar", 0, 52);
  c.rotate(-2);
  c.beginPath();
  c.moveTo(-3, 25);
  c.lineTo(1, -95);
  c.lineTo(5, 25);
  c.fill();
  c.fillStyle = "#75674d";
  c.beginPath();
  c.arc(0, 0, 7, 0, Math.PI * 2);
  c.fill();
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ map, roughness: 0.46, metalness: 0.12 });
}

function elbowPath(points, bend) {
  const path = new T.CurvePath();
  let start = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const corner = points[i];
    const entry = corner
      .clone()
      .lerp(points[i - 1], bend / corner.distanceTo(points[i - 1]));
    const exit = corner
      .clone()
      .lerp(points[i + 1], bend / corner.distanceTo(points[i + 1]));
    path.add(new T.LineCurve3(start, entry));
    path.add(
      new T.CubicBezierCurve3(
        entry,
        entry.clone().lerp(corner, 0.552285),
        exit.clone().lerp(corner, 0.552285),
        exit,
      ),
    );
    start = exit;
  }
  path.add(new T.LineCurve3(start, points.at(-1)));
  return path;
}

export function intakeUtilities({ yard, box, rod, metal, dark, sheet, steel }) {
  const finish = pipeFinish(sheet);
  const dial = dialMaterial();
  const primer = 0x8e4a36;
  const blue = 0x526e74;
  const iron = 0x666862;
  const ochre = 0xb69b65;
  const axis = new T.Vector3(0, 1, 0);

  function casting(geometry, tint) {
    const color = new T.Color(tint);
    const colors = new T.Float32BufferAttribute(
      geometry.attributes.position.count * 3,
      3,
    );
    for (let i = 0; i < colors.count; i++)
      colors.setXYZ(i, color.r, color.g, color.b);
    geometry.setAttribute("color", colors);
    const mesh = new T.Mesh(geometry, finish);
    yard.add(mesh);
    return mesh;
  }

  for (const sign of [-1, 1]) {
    const wallX = sign < 0 ? -14 : 2;
    const x = (standOff) => wallX + sign * standOff;
    const point = ([d, y, z]) => [x(d), y, z];
    const block = (material, d, y, z, w, h, l) =>
      box(yard, material, x(d), y, z, w, h, l);
    const pin = (material, a, b, r, sides) =>
      rod(yard, material, point(a), point(b), r, sides);

    function tube(tint, radius, bend, points) {
      const path = elbowPath(
        points.map((p) => new T.Vector3(...point(p))),
        bend,
      );
      // Spend the longitudinal segments on the elbows and preserve the
      // physical length of each section in the texture coordinates.
      const distances = [0];
      let end = 0;
      for (const curve of path.curves) {
        const segments = curve.isLineCurve3 ? 1 : 10;
        const length = curve.getLength();
        for (let i = 1; i <= segments; i++)
          distances.push(end + (i * length) / segments);
        end += length;
      }
      const steps = distances.length - 1;
      const distanceAt = (u) => distances[Math.round(u * steps)];
      path.getPointAt = (u, target) =>
        path.getPoint(distanceAt(u) / end, target);
      path.getTangentAt = (u, target) =>
        path.getTangent(distanceAt(u) / end, target);
      const geo = new T.TubeGeometry(
        path,
        steps,
        radius,
        radius > 0.1 ? 22 : 10,
      );
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++)
        uv.setXY(
          i,
          uv.getY(i) * Math.PI * 2 * radius,
          distanceAt(uv.getX(i)) * 0.86,
        );
      casting(geo, tint);
    }

    function sleeve(tint, from, to, radius, endRadius = radius, sides = 16) {
      const start = new T.Vector3(...point(from));
      const delta = new T.Vector3(...point(to)).sub(start);
      const length = delta.length();
      const geo = new T.CylinderGeometry(endRadius, radius, length, sides);
      const uv = geo.attributes.uv;
      for (let i = 0; i < 2 * (sides + 1); i++)
        uv.setXY(
          i,
          uv.getX(i) * Math.PI * (radius + endRadius),
          uv.getY(i) * length * 0.86,
        );
      const mesh = casting(geo, tint);
      mesh.position.copy(start).addScaledVector(delta, 0.5);
      mesh.quaternion.setFromUnitVectors(axis, delta.normalize());
    }

    function flange(d, y, z, r) {
      const lip = r + 0.061;
      pin(dark, [d, y, z - 0.01], [d, y, z + 0.01], lip - 0.007, 18);
      for (const side of [-1, 1]) {
        sleeve(iron, [d, y, z + side * 0.01], [d, y, z + side * 0.05], lip);
        sleeve(
          iron,
          [d, y, z + side * 0.05],
          [d, y, z + side * 0.088],
          r + 0.029,
          r,
        );
      }
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + 0.12;
        const dBolt = d + (lip - 0.029) * Math.cos(a);
        const yBolt = y + (lip - 0.029) * Math.sin(a);
        pin(
          steel,
          [dBolt, yBolt, z - 0.068],
          [dBolt, yBolt, z - 0.048],
          0.018,
          6,
        );
        pin(
          metal,
          [dBolt, yBolt, z + 0.048],
          [dBolt, yBolt, z + 0.069],
          0.021,
          6,
        );
      }
    }

    function cradle(d, y, z, r) {
      const seatY = y - r - 0.035;
      block(metal, 0.017, seatY - 0.049, z, 0.06, 0.36, 0.18);
      block(steel, d * 0.56, seatY, z, d * 1.12, 0.047, 0.135);
      pin(
        metal,
        [0.038, seatY - 0.176, z],
        [d - 0.038, seatY - 0.018, z],
        0.026,
        6,
      );
      sleeve(iron, [d, y, z - 0.038], [d, y, z + 0.038], r + 0.018);
      for (const a of [-1, 1])
        pin(
          steel,
          [0.045, seatY + a * 0.117, z],
          [0.071, seatY + a * 0.117, z],
          0.021,
          6,
        );
    }

    const main = 0.325;
    const height = 1.93;
    const saddle = 0.21;
    const returnY = 0.82;
    tube(primer, 0.143, 0.26, [
      [main, 0.04, -22.08],
      [main, height, -22.08],
      [main, height, -15.76],
      [-0.015, height, -15.76],
    ]);
    tube(blue, 0.081, 0.16, [
      [-0.015, returnY, -22.6],
      [saddle, returnY, -22.6],
      [saddle, returnY, -16.55],
      [saddle, 1.34, -16.55],
      [-0.015, 1.34, -16.55],
    ]);
    for (const [y, z, r, depth] of [
      [height, -15.76, 0.143, 0.11],
      [returnY, -22.6, 0.081, 0.063],
      [1.34, -16.55, 0.081, 0.063],
    ]) {
      sleeve(iron, [-0.008, y, z], [0.042, y, z], r + 0.069);
      sleeve(iron, [0.041, y, z], [depth, y, z], r + 0.029, r + 0.007);
    }
    sleeve(iron, [main, 0.001, -22.08], [main, 0.112, -22.08], 0.204);
    sleeve(
      primer,
      [main, 1.647, -22.08],
      [main, 1.664, -22.08],
      0.151,
      0.151,
      22,
    );
    sleeve(
      primer,
      [main, height, -21.793],
      [main, height, -21.776],
      0.151,
      0.151,
      22,
    );
    for (const z of [-21.55, -18.52, -16.57]) cradle(main, height, z, 0.143);
    for (const z of [-21.84, -19.58, -17.18]) cradle(saddle, returnY, z, 0.081);
    flange(main, height, -17.23, 0.143);
    flange(saddle, returnY, -20.04, 0.081);
    for (const z of [-19.49, -19.41])
      sleeve(
        ochre,
        [main, height, z],
        [main, height, z + 0.036],
        0.145,
        0.145,
        18,
      );

    // Butterfly valve body and manual worm drive. The two flanges locate the
    // casting on the pressure line and its pressure tap sits upstream.
    const valveZ = -20.61;
    sleeve(
      primer,
      [main, height, valveZ - 0.31],
      [main, height, valveZ + 0.31],
      0.195,
      0.195,
      22,
    );
    for (const z of [valveZ - 0.23, valveZ + 0.23])
      flange(main, height, z, 0.17);
    block(metal, 0.479, height + 0.02, valveZ, 0.17, 0.2, 0.25);
    pin(
      steel,
      [0.54, height + 0.028, valveZ],
      [0.645, height + 0.028, valveZ],
      0.051,
      14,
    );
    const valveWheel = casting(
      new T.TorusGeometry(0.171, 0.021, 8, 24),
      0xa1513b,
    );
    valveWheel.position.set(x(0.627), height + 0.028, valveZ);
    valveWheel.rotation.y = Math.PI / 2;
    for (let i = 0; i < 4; i++) {
      const a = 0.31 + (i * Math.PI) / 2;
      pin(
        primer,
        [0.636, height + 0.028, valveZ],
        [
          0.627,
          height + 0.028 + 0.166 * Math.sin(a),
          valveZ + 0.166 * Math.cos(a),
        ],
        0.019,
        8,
      );
    }
    pin(
      steel,
      [0.64, height + 0.028, valveZ],
      [0.662, height + 0.028, valveZ],
      0.032,
      6,
    );

    const gaugeZ = valveZ - 0.53;
    tube(iron, 0.022, 0.056, [
      [main, height + 0.13, gaugeZ],
      [main, height + 0.34, gaugeZ],
      [0.437, height + 0.34, gaugeZ],
      [0.437, height + 0.51, gaugeZ],
    ]);
    pin(
      steel,
      [main, height + 0.136, gaugeZ],
      [main, height + 0.191, gaugeZ],
      0.041,
      6,
    );
    const gaugeY = height + 0.57;
    pin(metal, [0.379, gaugeY, gaugeZ], [0.489, gaugeY, gaugeZ], 0.111, 20);
    pin(steel, [0.481, gaugeY, gaugeZ], [0.504, gaugeY, gaugeZ], 0.112, 20);
    const face = new T.Mesh(new T.CircleGeometry(0.099, 24), dial);
    face.position.set(x(0.505), gaugeY, gaugeZ);
    face.rotation.y = (sign * Math.PI) / 2;
    yard.add(face);

    // Conduit ends in an isolator box and the right-hand fan housing.
    tube(iron, 0.036, 0.149, [
      [0.115, 2.79, -21.93],
      [0.115, 3.99, -21.93],
      [0.115, 3.99, -16.93],
      [0.115, 5.2, -16.93],
    ]);
    block(metal, 0.074, 2.626, -21.93, 0.17, 0.38, 0.31);
    block(sheet, 0.167, 2.626, -21.93, 0.026, 0.337, 0.267);
    for (const z of [-21.18, -19.28, -17.47]) {
      block(metal, 0.035, 3.999, z, 0.095, 0.143, 0.086);
      sleeve(
        iron,
        [0.115, 3.99, z - 0.038],
        [0.115, 3.99, z + 0.038],
        0.044,
        0.044,
        10,
      );
    }

    for (const z of [-17, -20, -22]) {
      block(metal, 0.072, 5.62, z, 0.18, 1.35, 1.87);
      block(dark, 0.17, 5.62, z, 0.063, 1.17, 1.69);
      for (const side of [-1, 1]) {
        block(steel, 0.192, 5.62 + side * 0.63, z, 0.153, 0.071, 1.87);
        block(steel, 0.189, 5.62, z + side * 0.89, 0.147, 1.2, 0.072);
      }
      for (let i = 0; i < 8; i++) {
        const louver = block(
          steel,
          0.203,
          5.12 + i * 0.143,
          z,
          0.116,
          0.063,
          1.71,
        );
        louver.rotation.z = -sign * 0.44;
      }
      for (const end of [-1, 1])
        pin(
          steel,
          [0.267, 5.002, z + end * 0.831],
          [0.282, 5.002, z + end * 0.831],
          0.021,
          6,
        );
    }
  }
}
