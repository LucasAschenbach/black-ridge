// One walkability grid per level. Bots sharing a destination reuse its distances.
const grids = new WeakMap();
const width = 123,
  height = 97,
  count = width * height;
const index = (x, z) => Math.round(x * 2 + 66) + width * Math.round(z * 2 + 48);
const X = (i) => ((i % width) - 66) / 2,
  Z = (i) => (Math.floor(i / width) - 48) / 2;
const directions = [1, -1, width, -width];
// Broad, smooth lane preferences stay fixed for a whole push. Losses add
// a local cost, never an obstacle, so even a camped choke remains usable.
function laneCosts({ phase, variance, danger }) {
  const costs = new Uint16Array(count);
  const columns = Array.from({ length: width }, (_, i) =>
    Math.sin(X(i) * 0.45 + phase),
  );
  for (let row = 0; row < height; row++) {
    const wave = Math.cos(Z(row * width) * 0.45 - phase);
    for (let col = 0; col < width; col++)
      costs[row * width + col] =
        10 + Math.round(variance * (2 + wave + columns[col]));
  }
  for (const { x, z, weight } of danger) {
    for (let i = -11; i <= 11; i++)
      for (let j = -11; j <= 11; j++) {
        const k = index(x + i / 2, z + j / 2);
        const falloff = 1 - ((X(k) - x) ** 2 + (Z(k) - z) ** 2) / 30;
        if (falloff > 0) costs[k] += Math.round(weight * falloff);
      }
  }
  return costs;
}

export function makeField(open, rebuild = false) {
  if (rebuild) grids.delete(open);
  let grid = grids.get(open);
  if (!grid) {
    const free = new Uint8Array(count);
    for (let i = 0; i < count; i++) free[i] = +open(X(i), Z(i), 0.42);
    grid = {
      free,
      cache: new Map(),
      queue: new Int16Array(count),
      queued: new Uint8Array(count),
    };
    grids.set(open, grid);
  }
  const { free, cache, queue, queued } = grid;
  let last = -1,
    lastRoute,
    dist;
  function refresh(x, z, route) {
    let start = index(x, z);
    if (!free[start]) {
      let best = Infinity;
      for (let a = -3; a <= 3; a++)
        for (let b = -3; b <= 3; b++) {
          const k = index(x, z) + a + b * width;
          if (free[k] && a * a + b * b < best) {
            start = k;
            best = a * a + b * b;
          }
        }
    }
    if (start === last && route === lastRoute && dist) return;
    last = start;
    lastRoute = route;
    dist = route ? null : cache.get(start);
    if (dist) return;
    dist = new Int32Array(count).fill(-1);
    if (!free[start]) return;
    const costs = route && laneCosts(route);
    // Weighted routes may improve a cell more than once. Keep at most one
    // pending copy per cell in the shared circular work queue.
    let size = 1;
    queue[0] = start;
    dist[start] = 0;
    for (let i = 0; i < size; i++) {
      const k = queue[i % count];
      queued[k] = 0;
      for (const delta of directions) {
        const j = k + delta;
        if (
          free[j] &&
          (dist[j] < 0 || (costs && dist[j] > dist[k] + costs[j])) &&
          !(
            Math.abs(delta) === 1 &&
            Math.floor(j / width) !== Math.floor(k / width)
          )
        ) {
          dist[j] = dist[k] + (costs ? costs[j] : 1);
          if (!queued[j]) {
            queued[j] = 1;
            queue[size++ % count] = j;
          }
        }
      }
    }
    if (route) return;
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(start, dist);
  }
  function path(x, z, steps = 2) {
    let k = index(x, z);
    // Movement looks two cells ahead. Gaze can preview farther along the path.
    for (let n = 0; n < steps; n++) {
      let best = k,
        cost = Infinity;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const t = k + i + j * width;
          if (!free[t] || !(dist[t] >= 0)) continue;
          if (i && j && (!free[k + i] || !free[k + j * width])) continue;
          const value = dist[t] + 0.15 * ((X(t) - x) ** 2 + (Z(t) - z) ** 2);
          if (value < cost) {
            cost = value;
            best = t;
          }
        }
      if (best === k) break;
      if (n && !open((x + X(best)) / 2, (z + Z(best)) / 2, 0.42)) break;
      k = best;
    }
    return { x: X(k), z: Z(k) };
  }
  return {
    refresh,
    path,
    preview: (x, z) => path(x, z, 6),
    reachable: (x, z) => dist[index(x, z)] >= 0,
  };
}
