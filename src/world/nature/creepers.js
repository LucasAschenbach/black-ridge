import * as T from "three";

// Old, woody vines under the new shoots. All measurements are in metres
// along the wall, down from its cap, and out towards the player.
export function trainVines({ rand, point, blade, leader, width, reach, from, mobile }) {
  const { p, uv, colors, indices } = leader;
  function runner(path, radius, tip, count, age = 0) {
    const curve = new T.CatmullRomCurve3(path.map((a) => new T.Vector3(...a)));
    const length = curve.getLength(),
      rings = Math.max(6, Math.ceil(length / (mobile ? 0.13 : radius > 0.014 ? 0.058 : 0.088)));
    const n = mobile ? 4 : radius > 0.021 ? 10 : radius > 0.01 ? 7 : 4;
    const phase = rand() * Math.PI * 2;
    const tangent = new T.Vector3(),
      axis = new T.Vector3(),
      other = new T.Vector3(),
      q = new T.Vector3();
    let last = 0;
    for (let i = 0; i <= rings; i++) {
      const t = i / rings,
        l = t * length;
      curve.getPoint(t, q);
      curve.getTangent(t, tangent);
      // The guide never points away from the wall. Use the same axis all
      // along the branch to keep its ridges continuous around a fork.
      axis.set(-tangent.y, tangent.x, 0).normalize();
      other.crossVectors(tangent, axis);
      const r =
        T.MathUtils.lerp(radius, tip, t) *
        (1 +
          0.147 * Math.sin(l * 22 + phase) +
          0.084 * Math.cos(l * 49 - phase));
      const first = p.length / 3,
        twist = l * 1.84 + 0.27 * Math.sin(l * 5) + phase;
      for (let j = 0; j <= n; j++) {
        const angle = (j / n) * 2 * Math.PI + twist;
        const relief =
          0.93 +
          0.18 * Math.cos((j / n) * 4 * Math.PI + phase) +
          0.12 * ((j % n) % 2);
        const radial = r * relief;
        const u = Math.cos(angle) * radial,
          v = Math.sin(angle) * radial;
        point(
          p,
          q.x + axis.x * u + other.x * v,
          q.y + axis.y * u + other.y * v,
          q.z + other.z * v,
        );
        uv.push(j / n, phase + l * 1.168);
        const k =
          (0.38 + 0.66 * relief) *
          (0.84 + 0.21 * Math.cos(l * 6 + phase)) *
          (0.76 + 0.24 * Math.sin(angle));
        colors.push(k * 0.65, k * 0.426, k * 0.254);
        if (i && j) {
          const a = last + j - 1,
            b = first + j - 1;
          indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
      last = first;
    }
    // Scattered growth on old wood, paired leaves on the younger shoots.
    for (let j = 0; j < count; j++) {
      const t = (j + 0.26 + 0.55 * rand()) / count;
      const a = curve.getPoint(t),
        side = j % 2 ? 1 : -1;
      const angle = -Math.PI * 0.5 + side * (0.35 + rand() * 0.95);
      blade(
        a.x,
        a.y,
        a.z + radius * 0.6,
        (0.09 + 0.083 * rand()) * (1 - age * 0.21),
        angle,
      );
    }
    return curve;
  }

  for (const anchor of from) {
    const u = anchor * width;
    const dir = anchor > 0 ? -1 : 1;
    const root = [];
    const sway = rand() * 1.7;
    const older = width > 6 && anchor < 0;
    for (let j = 0; j <= 11; j++) {
      const f = j / 11;
      const bend = older
        ? 0.19 * f + 1.23 * T.MathUtils.smoothstep(f, 0.314, 0.894)
        : f * 0.58;
      root.push([
        u +
          dir *
            (bend +
              0.078 * Math.cos(sway + j * 1.32) +
              0.055 * Math.sin(j * 3.39)),
        -reach + f * (reach - 0.21),
        0.055 + 0.013 * Math.cos(j * 2.1),
      ]);
    }
    const trunk = runner(root, older ? 0.064 : 0.051, 0.022, 10, 1);
    // Rope-like secondary leader climbs the older limb.
    for (const side of [-1, 1]) {
      const contour = [];
      for (let j = 0; j < 39; j++) {
        const t = j / 38,
          f = t * 39 + sway + side * 1.24;
        const a = trunk.getPoint(t);
        const r = (older ? 0.069 : 0.054) - 0.036 * t;
        contour.push([
          a.x + r * Math.sin(f),
          a.y + 0.018 * Math.sin(f * 2),
          a.z + r * Math.cos(f),
        ]);
      }
      runner(contour, older ? 0.029 : 0.021, 0.006, 7, 0.8);
    }
    for (let i = 0; i < 6; i++) {
      const sign = i === 1 || i === 4 ? -dir : dir;
      const a = trunk.getPoint(0.29 + i * 0.112);
      let drift = sign * (0.53 + rand() * 0.95);
      if (older)
        drift =
          i === 0
            ? 1.38
            : i === 1
              ? -0.22
              : i === 2
                ? 1.87
                : i === 4
                  ? -0.754
                  : drift;
      const path = [a.toArray()];
      const length = 0.28 + rand() * 0.36 + (older && i < 2 ? 0.53 : 0);
      for (let j = 1; j <= 6; j++) {
        const t = j / 6;
        path.push([
          a.x + t * drift + 0.063 * Math.sin(j * 2 + sway),
          Math.min(0.035, a.y + t * length + 0.075 * Math.sin(j * 1.67)),
          0.042 + 0.014 * Math.sin(j * 1.71 + sway),
        ]);
      }
      const branch = runner(
        path,
        (older ? 0.035 : 0.022) - i * 0.0018,
        0.003,
        6 + i,
        0.4,
      );
      for (const t of [0.38, 0.78]) {
        const b = branch.getPoint(t);
        runner(
          [
            b.toArray(),
            [b.x + sign * 0.09, b.y + 0.09, 0.035],
            [b.x + sign * 0.31, b.y + 0.12 + rand() * 0.23, 0.053],
            [b.x + sign * 0.34, b.y + 0.36, 0.063],
          ],
          0.008,
          0.001,
          4,
        );
      }
    }
  }

  function drape(u, y, z, length, drift, bulk, small) {
    const phase = rand() * 6.28;
    const path = [[u, y, z]];
    const count = Math.ceil(length / 0.135);
    for (let j = 1; j <= count; ++j) {
      const f = j / count,
        l = f * length;
      path.push([
        u +
          drift * f +
          (0.034 + 0.042 * bulk) *
            (Math.sin(l * 4.8 + phase) - Math.sin(phase)) +
          0.018 * Math.sin(l * 14),
        y - l,
        z +
          Math.sin(f * Math.PI) * (0.014 + 0.052 * bulk) +
          Math.sin(phase + l * 7) * 0.021,
      ]);
    }
    const stem = runner(path, 0.0048 + 0.005 * bulk, 0.001, 0);
    const step = small ? 0.086 : 0.066;
    const n = Math.max(4, Math.floor(length / step));
    const offset = rand() < 0.5 ? 1 : 0;
    for (let j = 0; j < n; j++) {
      const t = (j + 0.3 + 0.64 * rand()) / n;
      const a = stem.getPoint(t);
      const angle =
        -1.57 + ((j + offset) % 2 ? 1 : -1) * (0.18 + 1.16 * rand());
      const size =
        (small ? 0.106 : 0.174) * (0.83 + 0.57 * rand()) * (1 - 0.59 * t ** 3);
      if (!small && t < 0.53 && rand() < 0.37)
        blade(a.x, a.y, a.z + 0.018, size * 0.91, -3.1 - angle);
      if (t < 0.28 || rand() > 0.091) blade(a.x, a.y, a.z, size, angle);
      if (!small && t > 0.13 && t < 0.51 && rand() < 0.084)
        drape(
          a.x,
          a.y,
          a.z,
          0.22 + 0.6 * rand(),
          0.5 * (rand() - 0.5),
          0.01,
          true,
        );
    }
  }

  // Break up the silhouette in three scales: a dense, vaulted crown,
  // isolated shelves and much longer sparse trailing shoots.
  const n = Math.ceil(width * 8.9);
  for (let i = 0; i < n; ++i) {
    const f = (i + rand()) / n,
      u = (f - 0.5) * width;
    const mass =
      0.54 +
      0.25 * Math.sin(u * 2.4) +
      0.1 * Math.sin(u * 8.7) +
      0.09 * Math.sin(u * 4.6 - 0.81);
    const canopy = mass * (0.61 + 0.52 * Math.sin(f * Math.PI));
    const d = 0.05 + 0.21 * rand() * canopy;
    const h = rand() * 0.15 - 0.06;
    const start = u + 0.08 * rand();
    runner(
      [
        [start, -0.042, -0.067],
        [u, 0.049, -0.003],
        [u, h, d],
      ],
      0.011,
      0.005,
      0,
    );
    drape(
      u,
      h,
      d,
      0.14 + (0.43 + rand()) * canopy,
      0.42 * (rand() - 0.5),
      canopy,
      false,
    );
    if (i % 4 === 0) {
      const trail = 0.65 + 1.87 * canopy + 0.68 * rand();
      drape(
        u,
        h,
        d,
        Math.min(reach - 0.19, trail),
        0.72 * (rand() - 0.5),
        0.36,
        true,
      );
    }
  }

  // The sheltered side has an older, thicker crown. Leaves face out
  // towards the gap and sit above the woody branches underneath them.
  if (width > 6) {
    // The old lateral leader found a crack in the concrete. Young shoots
    // push out from the lit side of the crown and curl back towards it.
    const root = -0.501 * width;
    const limb = runner(
      [
        [root + 0.18, -2.73, 0.085],
        [root + 0.19, -2.32, 0.1],
        [root + 0.34, -2.08, 0.16],
        [root + 0.52, -1.98, 0.145],
        [root + 0.89, -1.78, 0.154],
        [root + 1.24, -1.69, 0.13],
        [root + 1.55, -1.53, 0.12],
        [root + 1.78, -1.56, 0.078],
        [root + 2.01, -1.49, 0.082],
        [root + 2.51, -1.24, 0.104],
        [root + 2.76, -0.86, 0.066],
      ],
      0.046,
      0.009,
      14,
      0.9,
    );
    for (let i = 0; i < 5; i++) {
      const start = limb.getPoint(0.13 + i * 0.143);
      const { x, y, z } = start;
      const twig = runner(
        [
          start.toArray(),
          [x + 0.12, y + 0.109, z + 0.034],
          [x + 0.23, y + 0.124, z + 0.064],
          [x + 0.38, y + 0.41, z + 0.096],
          [x + 0.34, y + 0.49, z + 0.108],
        ],
        0.014,
        0.003,
        6,
        0.1,
      );
      if (i % 2 !== 0) {
        const bud = twig.getPoint(0.57);
        drape(
          bud.x,
          bud.y,
          bud.z,
          0.85 + rand() * 0.41,
          0.16 * rand(),
          0.05,
          true,
        );
      }
    }
    for (let i = 0; i < 86; i++) {
      const u = ((i + rand()) / 86) * width - width * 0.5;
      const h = 0.085 + 0.15 * Math.sin(u * 2.9) + 0.09 * rand();
      const z = 0.15 + rand() * 0.254;
      const canopy =
        0.51 + 0.22 * Math.cos(u * 2.4 - 0.7) + 0.13 * Math.sin(u * 6.4);
      const drift = (rand() - 0.5) * 0.49;
      const stem = runner(
        [
          [u, -0.08, -0.05],
          [u, h, 0.08],
          [u + drift * 0.54, h - 0.19, z],
          [u + drift, h - canopy, z * 0.94],
        ],
        0.011,
        0.003,
        0,
      );
      for (let j = 0; j <= 8; j++) {
        const a = stem.getPoint(0.24 + j * 0.091);
        const angle = (j % 2 ? 1 : -1) * (0.38 + rand() * 0.71) - 1.51;
        blade(a.x, a.y, a.z, 0.157 + rand() * 0.136, angle);
      }
    }
    // Young leaves grow beyond the old forks, with gaps between the
    // sprays. Thin low runners cast longer, distinct shadows on the sill.
    for (const [pos, canopy, count] of [
      [0.28, 1.08, 11],
      [1.14, 1.25, 12],
      [2.6, 0.75, 9],
      [3.79, 0.96, 8],
      [5.53, 1.09, 12],
      [7.32, 0.82, 8],
    ]) {
      for (let j = 0; j < count; j++) {
        const u = pos - width * 0.5 + (rand() - 0.5) * 0.81;
        const y = 0.035 + rand() * 0.085;
        const depth = 0.19 + rand() * 0.21;
        runner(
          [
            [u, -0.052, -0.026],
            [u, y, 0.047],
            [u, y - 0.16, depth],
          ],
          0.015,
          0.007,
          0,
        );
        drape(
          u,
          y - 0.16,
          depth,
          (0.64 + rand() * 0.52) * canopy,
          0.38 * (rand() - 0.5),
          0.67,
          false,
        );
        if (j === 0)
          drape(
            u,
            y - 0.16,
            depth,
            canopy + 0.86 + rand() * 0.87,
            0.41 * (rand() - 0.5),
            0.19,
            true,
          );
      }
    }
    // Single wiry tendril curling back across the last pile.
    const u = -width * 0.5 - 0.64;
    const twig = runner(
      [
        [u + 0.58, -0.16, -0.05],
        [u + 0.18, -0.21, 0.04],
        [u + 0.15, -0.91, 0.042],
        [u - 0.19, -1.34, 0.039],
        [u - 0.53, -1.48, 0.041],
      ],
      0.008,
      0.004,
      10,
    );
    const a = twig.getPoint(1);
    drape(a.x, a.y, a.z, 1.21, -0.097, 0.06, true);
  }
}
