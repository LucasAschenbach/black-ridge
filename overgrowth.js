import * as T from "three";

// Sparse ivy caught on the sheltered concrete and steel edges of the plant.
// Called before the yard is combined, so all of the small pieces are batched.
export function overgrowth(yard) {
  let seed = 47291;
  const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const greens = [0x344b32, 0x465b38, 0x536541, 0x68704a].map(
    (color) =>
      new T.MeshStandardMaterial({
        color,
        roughness: 0.92,
        side: T.DoubleSide,
      }),
  );
  const stemMat = new T.MeshStandardMaterial({ color: 0x514a32, roughness: 1 });
  const leafGeo = new T.SphereGeometry(1, 6, 5);
  const addLeaf = (x, y, z, scale, angle) => {
    const leaf = new T.Mesh(
      leafGeo,
      greens[Math.floor(rand() * greens.length)],
    );
    leaf.position.set(x, y, z);
    leaf.scale.set(scale * 0.62, scale * 0.22, scale * 0.43);
    leaf.rotation.set(rand() * 0.8 - 0.4, angle, rand() * 0.8 - 0.4);
    yard.add(leaf);
  };
  const vine = (points, leafRate = 1) => {
    const curve = new T.CatmullRomCurve3(
      points.map((p) => new T.Vector3(...p)),
    );
    yard.add(
      new T.Mesh(
        new T.TubeGeometry(
          curve,
          Math.max(12, points.length * 5),
          0.034,
          5,
          false,
        ),
        stemMat,
      ),
    );
    const steps = Math.floor(curve.getLength() * 4.6);
    for (let i = 1; i < steps; i++) {
      if (rand() > leafRate || rand() < 0.16) continue;
      const p = curve.getPoint(i / steps),
        q = curve.getPoint(Math.min(1, i / steps + 0.015));
      const a =
        Math.atan2(q.z - p.z, q.x - p.x) +
        (rand() < 0.5 ? -1 : 1) * (0.65 + rand() * 1.1);
      addLeaf(
        p.x + Math.cos(a) * 0.12,
        p.y + (rand() - 0.5) * 0.12,
        p.z + Math.sin(a) * 0.12,
        0.12 + rand() * 0.13,
        a,
      );
    }
  };
  // Patchy strands cling to sheltered corners and broken roof lines; faces,
  // doors, bridge rails, and the central play approach stay clear.
  const drapes = [
    [
      [-18.82, 8.82, 8.12],
      [-18.72, 7.4, 8.14],
      [-18.82, 6.4, 8.1],
      [-18.55, 4.9, 8.05],
      [-18.7, 3.3, 8.0],
      [-18.35, 1.2, 7.96],
    ],
    [
      [-7.08, 8.8, 8.12],
      [-7.3, 7.8, 8.15],
      [-7.1, 6.7, 8.12],
      [-7.42, 5.8, 8.07],
      [-7.2, 4.4, 8.05],
    ],
    [
      [-19.05, 8.7, -3.45],
      [-18.9, 7.5, -3.5],
      [-19.15, 6.2, -3.46],
      [-18.9, 5.1, -3.4],
      [-19.2, 3.5, -3.4],
    ],
    [
      [6.55, 10.48, -13.05],
      [6.35, 9.3, -13.0],
      [6.5, 8.2, -13.02],
      [6.28, 7.1, -13.0],
      [6.5, 5.7, -12.98],
      [6.36, 4.7, -12.9],
    ],
    [
      [19.46, 10.5, -12.92],
      [19.25, 9.2, -12.94],
      [19.45, 8.2, -12.9],
      [19.2, 7.1, -12.85],
      [19.4, 5.8, -12.84],
    ],
    [
      [19.48, 10.4, -1.1],
      [19.3, 9.1, -1.13],
      [19.5, 8.0, -1.08],
      [19.25, 6.7, -1.04],
      [19.45, 5.6, -1.0],
    ],
    [
      [26.55, 4.38, -16.9],
      [26.35, 3.8, -16.9],
      [26.4, 2.8, -16.85],
      [26.25, 1.9, -16.8],
    ],
    [
      [26.5, 4.36, 5.1],
      [26.3, 3.5, 5.05],
      [26.42, 2.4, 5.0],
    ],
  ];
  drapes.forEach((p, i) => vine(p, i === 3 || i === 6 ? 0.62 : 0.78));
  // A few fine side shoots and leaves gathered under the two roof edges.
  for (const [x, z, top] of [
    [-18.8, 8.1, 8.7],
    [-7.1, 8.1, 8.7],
    [6.5, -13, 10.35],
    [19.4, -12.9, 10.35],
    [19.4, -1, 10.25],
  ]) {
    for (let j = 0; j < 3; j++) {
      const yy = top - j * 1.15 - rand() * 0.25,
        side = rand() < 0.5 ? -1 : 1;
      vine(
        [
          [x, yy, z],
          [x + side * 0.22, yy - 0.32, z + 0.025],
          [x + side * 0.48, yy - 0.56, z + 0.08],
        ],
        0.56,
      );
    }
  }
  // Windblown ivy has taken root along two broken transoms. Fold the
  // pointed blades down their midribs so they catch the low western sky.
  const blade = new T.BufferGeometry();
  const outline = [
    [0, 0.15],
    [0.3, 0.46],
    [0.36, 0.2],
    [0.62, 0.12],
    [0.32, -0.13],
    [0.28, -0.35],
    [0, -0.8],
    [-0.28, -0.35],
    [-0.32, -0.13],
    [-0.62, 0.12],
    [-0.36, 0.2],
    [-0.3, 0.46],
  ];
  blade.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      [0, 0, 0.108, ...outline.flatMap(([x, y]) => [x, y, -y * y * 0.19])],
      3,
    ),
  );
  blade.setAttribute(
    "uv",
    new T.Float32BufferAttribute(
      [
        0.5,
        0.5,
        ...outline.flatMap(([x, y]) => [0.5 + x * 0.8, 0.62 + y * 0.74]),
      ],
      2,
    ),
  );
  blade.setIndex(
    outline.flatMap((_, i) => [0, 1 + ((i + 1) % outline.length), i + 1]),
  );
  blade.computeVertexNormals();
  for (const [x, y, z, span, count] of [
    [8.9, 7.53, -12.78, 1.35, 12],
    [15.9, 7.53, -12.73, 0.91, 9],
    [7.2, 4.59, -12.68, 0.74, 7],
    [17.31, 5.02, -2.62, 0.8, 8],
    [10.78, 6.78, -1.23, 0.9, 9],
  ]) {
    for (let i = 0; i < count; i++) {
      const len = 0.21 + rand() ** 1.5 * 1.86;
      const start = x + (rand() - 0.5) * span,
        drift = rand() - 0.5;
      const points = [];
      for (let j = 0; j <= 8; j++) {
        const t = j / 8;
        points.push(
          new T.Vector3(
            start + drift * t + Math.sin(7 * t + i) * 0.047,
            y + 0.12 - len * t,
            z + Math.sin(4 * t + i * 0.56) * 0.057,
          ),
        );
      }
      const path = new T.CatmullRomCurve3(points);
      yard.add(new T.Mesh(new T.TubeGeometry(path, 9, 0.0085, 4), stemMat));
      for (let j = 0; j < len * 17; j++) {
        const t = j / (len * 17),
          p = path.getPoint(t),
          a = (j % 2 ? 1 : -1) * (0.46 + rand() * 0.91);
        const size = (0.083 + rand() * 0.084) * (1.12 - 0.46 * t);
        const o = new T.Mesh(blade, greens[Math.floor(rand() * greens.length)]);
        o.position.copy(p);
        o.rotation.set(
          rand() - 0.8,
          rand() * 1.9 - 0.94 + (z > -2 ? Math.PI : 0),
          a,
        );
        o.scale.setScalar(size);
        o.translateY(-size * 0.21);
        yard.add(o);
      }
    }
  }
}
