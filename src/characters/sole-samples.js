// A directional shadow describes the outline but misses the occlusion
// immediately under the tread, particularly when lit from both sides.
// Sample the real skinned soles so a rolling foot leaves the floor toe last.
const cache = new WeakMap();
export function soleSamples(geometry) {
  // The shortened holster and all render LODs share this attribute.
  const a = geometry.getAttribute("position");
  if (cache.has(a)) return cache.get(a);
  const points = [];
  const unit = 0.9144043768259592e-6; // bind units to metres (body.py)
  for (const sign of [-1, 1]) {
    for (const [x, z] of [
      [0.157, -0.113],
      [0.168, -0.052],
      [0.18, 0.018],
      [0.186, 0.079],
      [0.186, 0.135],
    ]) {
      const pair = [];
      for (const side of [-0.032, 0.032]) {
        let best = Infinity,
          at = 0;
        for (let i = 0; i < a.count; ++i) {
          const y = a.getY(i) * unit;
          if (y > 0.05) continue;
          const d =
            (a.getX(i) * unit - sign * (x + side)) ** 2 +
            (a.getZ(i) * unit - z) ** 2 +
            5 * (y - 0.014) ** 2;
          if (d < best) {
            best = d;
            at = i;
          }
        }
        pair.push(at);
      }
      points.push(pair);
    }
  }
  cache.set(a, points);
  return points;
}
