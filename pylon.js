import * as T from "three";

// Open lattice line outside the yard. All sections join the same nodes,
// including the wire seats. The yard combines these with its steel batches.
export function transmissionTower({
  yard,
  box,
  rod,
  mesh,
  steel,
  metal,
  dark,
}) {
  const up = new T.Vector3(0, 1, 0);
  function brace(a, b, size, finish = metal) {
    const mid = a.clone().lerp(b, 0.5);
    const part = box(
      yard,
      finish,
      mid.x,
      mid.y,
      mid.z,
      size,
      a.distanceTo(b) + size * 0.22,
      size,
    );
    part.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
  }
  function line(a, b, drop, radius) {
    const mid = a.clone().lerp(b, 0.5);
    mid.y -= drop * 2;
    mesh(
      yard,
      new T.TubeGeometry(
        new T.QuadraticBezierCurve3(a, mid, b),
        28,
        radius,
        5,
        false,
      ),
      dark,
      0,
      0,
      0,
    );
  }
  function support(x, z, near) {
    const point = (u, y, v) => new T.Vector3(x + u, y, z + v);
    const width = (y) => 0.52 + 1.35 * Math.pow(Math.max(0, 1 - y / 15), 1.32);
    const corners = (y) =>
      [
        [1, -1],
        [1, 1],
        [-1, 1],
        [-1, -1],
      ].map(([u, v]) => point(width(y) * u, y, width(y) * v));
    const stations = near
      ? [0, 3.8, 7.2, 9.95, 12.4, 14.4, 16.02, 17.4, 18.86, 20.25, 21.64]
      : [0, 7.2, 12.4, 16.02, 18.86, 21.64];
    let last;
    for (const y of stations) {
      const row = corners(y);
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        brace(row[j], row[k], 0.088);
        if (!last) continue;
        brace(last[j], row[j], y > 14 ? 0.111 : 0.152, steel);
        brace(last[k], row[j], 0.074);
        if (near) {
          brace(last[j], row[k], 0.069);
          box(yard, metal, ...row[j], 0.156, 0.267, 0.156);
        }
      }
      last = row;
    }
    const clamps = [];
    // The top earth wire runs from crown to crown.
    const tip = point(0, 23.12, 0);
    for (const foot of last) brace(foot, tip, 0.093, steel);
    clamps.push(tip);
    for (const side of [-1, 1]) {
      for (const [height, span] of [
        [16.02, 3.63],
        [18.86, 4.27],
        [21.64, 3.24],
      ]) {
        const end = point(0, height, side * span);
        // Tie each chord back to both faces of the mast. A Warren web
        // braces the bottom chord between the mast and insulator plate.
        for (const edge of [-1, 1]) {
          const high = point(edge * 0.52, height, side * 0.52);
          const base = height - 1.42;
          const low = point(edge * width(base), base, side * width(base));
          brace(high, end, 0.095, steel);
          brace(low, end, 0.087, metal);
          if (near) {
            const knee = low.clone().lerp(end, 0.41);
            brace(high, knee, 0.061);
            brace(knee, high.clone().lerp(end, 0.7), 0.058);
          }
        }
        const clip = end.clone();
        clip.y -= 1.01;
        box(yard, metal, ...end, 0.24, 0.14, 0.26);
        rod(yard, dark, end.toArray(), clip.toArray(), near ? 0.041 : 0.107, 6);
        if (near) {
          for (let i = 0; i < 7; i++) {
            const t = height - 0.17 - i * 0.105;
            rod(yard, 0x435855, [x, t, end.z], [x, t - 0.057, end.z], 0.149, 9);
          }
          box(yard, metal, ...clip, 0.24, 0.083, 0.101);
        }
        clamps.push(clip);
      }
    }
    return clamps;
  }
  const main = support(-18, -31, true);
  for (const [x, z] of [
    [54, -34],
    [-95, -28],
  ]) {
    const far = support(x, z, false);
    main.forEach((start, i) =>
      line(start, far[i], i ? 3.38 : 2.48, i ? 0.024 : 0.019),
    );
  }
}
