// One walkability grid per level. Bots sharing a destination reuse its distances.
const grids = new WeakMap();
const width = 123,
  height = 97,
  count = width * height;
const index = (x, z) => Math.round(x * 2 + 66) + width * Math.round(z * 2 + 48);
const X = (i) => ((i % width) - 66) / 2,
  Z = (i) => (Math.floor(i / width) - 48) / 2;
const directions = [1, -1, width, -width];
const steps = [...directions, width + 1, width - 1, 1 - width, -width - 1];

// A bounded local A* for a single *observed* firing position. A short gun
// can afford a few extra metres behind a wall if that keeps it out of the
// lane. Score actual lines of fire, including the height of low props.
// Only the resulting waypoints belong to the bot. Reuse scratch per map.
function approach(grid, dist, p, mark, reach, hand, clear, allowed) {
  const start = index(p.x, p.z);
  if (!grid.free[start] || dist[start] < 0) return;
  const { cost, prev, exposed, done } = (grid.search ??= {
    cost: new Int32Array(count),
    prev: new Int16Array(count),
    exposed: new Int8Array(count),
    done: new Uint8Array(count),
  });
  cost.fill(0x7fffffff);
  exposed.fill(-1);
  done.fill(0);
  // Integer priorities. Keep search local and bounded even if the point
  // lies outside a disconnected part of a workshop map.
  const buckets = [[start]];
  cost[start] = 0;
  let priority = 0,
    budget = 950;
  const dx = mark.x - p.x,
    dz = mark.z - p.z;
  const distance = Math.hypot(dx, dz);
  const alongX = mark.bearing == null ? 0 : Math.sin(mark.bearing);
  const alongZ = mark.bearing == null ? 0 : Math.cos(mark.bearing);
  const point = { x: 0, z: 0, eye: p.eye };
  const visible = clear.toward?.(mark) ?? clear;
  while (priority < buckets.length && budget > 0) {
    const k = buckets[priority]?.pop();
    if (k == null) {
      priority++;
      continue;
    }
    if (done[k]) continue;
    done[k] = 1;
    budget--;
    if (exposed[k] === 1 && Math.hypot(X(k) - mark.x, Z(k) - mark.z) <= reach) {
      const path = [];
      let sheltered = 0;
      for (let j = k; j !== start; j = prev[j]) {
        if (!exposed[j]) sheltered++;
        path.push({ x: X(j), z: Z(j) });
      }
      if (path.length > distance * 3.6 + 10) return;
      return { path: path.reverse(), sheltered };
    }
    for (const delta of steps) {
      const j = k + delta,
        diagonal = Math.abs(delta) !== 1 && Math.abs(delta) !== width;
      if (done[j] || !grid.free[j] || Math.abs(X(j) - X(k)) > 0.5) continue;
      if (diagonal) {
        const row = Math.sign(delta) * width;
        if (!grid.free[k + row] || !grid.free[j - row]) continue;
      }
      const base = cost[k] + (diagonal ? 14 : 10);
      if (base >= cost[j]) continue;
      const x = (point.x = X(j)),
        z = (point.z = Z(j));
      if (!allowed(point)) continue;
      if (exposed[j] < 0) exposed[j] = +visible(point, mark);
      const d = Math.hypot(x - mark.x, z - mark.z);
      const wrongSide = hand * ((x - p.x) * dz - (z - p.z) * dx) < -distance;
      const sameLane = (mark.x - x) * alongX + (mark.z - z) * alongZ > d * 0.9;
      const candidate =
        base +
        (wrongSide ? 2 : 0) +
        (exposed[j] && d > reach
          ? (diagonal ? 43 : 30) + (sameLane ? 24 : 0)
          : 0);
      if (candidate >= cost[j]) continue;
      cost[j] = candidate;
      prev[j] = k;
      // Weighted A*. Use the cached distance around buildings so a long
      // detour doesn't exhaust the budget exploring the wrong side.
      const remaining = Math.max(
        0,
        33 * (d - reach),
        16 * (dist[j] - 2.4 * reach),
      );
      const rank = candidate + Math.round(remaining);
      (buckets[rank] ??= []).push(j);
      priority = Math.min(priority, rank);
    }
  }
}

// Measure how many long lanes cross each walkable cell, once per level.
// Walking clearance and visual cover differ (low crates, open doorways).
function exposure(grid, open) {
  // Pad each row with opaque sentinels so a ray can never wrap across
  // the edge. Only cells that obstruct movement need a second height test.
  const stride = width + 2;
  const opaque = new Uint8Array(stride * height).fill(1);
  const at = new Int16Array(count);
  for (let k = 0; k < count; k++) {
    at[k] = k + 1 + 2 * Math.floor(k / width);
    opaque[at[k]] = !grid.free[k] && !open(X(k), Z(k), 0.18, 1.43);
  }
  const views = new Uint8Array(count);
  const ray = new Int16Array(32);
  for (let n = 0; n < 24; n++) {
    const dx = Math.cos((n * Math.PI) / 12),
      dz = Math.sin((n * Math.PI) / 12);
    for (let i = 0; i < ray.length; i++)
      ray[i] = Math.round((i + 1) * dx) + stride * Math.round((i + 1) * dz);
    for (let k = 0; k < count; k++) {
      if (!grid.free[k]) continue;
      let step = 0;
      while (step < 32 && opaque[at[k] + ray[step]] === 0) step++;
      // Each open sightline at 9 m and again at 16 m raises travel cost.
      views[k] += +(step >= 18) + +(step === 32);
    }
  }
  return views;
}
// Broad, smooth lane preferences stay fixed for a whole push. Losses add
// a local cost, never an obstacle, so even a camped choke remains usable.
function laneCosts({ phase, variance, danger, traffic, cover, shelter }, grid) {
  const costs = new Uint16Array(count);
  const { free } = grid;
  const columns = Array.from({ length: width }, (_, i) =>
    Math.sin(X(i) * 0.45 + phase),
  );
  for (let row = 0; row < height; row++) {
    const wave = Math.cos(Z(row * width) * 0.45 - phase);
    for (let col = 0; col < width; col++) {
      const k = row * width + col;
      // A short gun favours paths near an obstacle that it can duck behind.
      // This is a static clearance estimate. Check real sightlines in combat.
      const exposed =
        cover &&
        free[k - 3] &&
        free[k + 3] &&
        free[k - 3 * width] &&
        free[k + 3 * width];
      costs[k] =
        10 +
        Math.round(variance * (2 + wave + columns[col])) +
        (exposed ? cover : 0) +
        (shelter ? grid.views[k] * shelter : 0);
    }
  }
  for (const { x, z, weight } of traffic?.length
    ? danger.concat(traffic)
    : danger) {
    for (let i = -11; i <= 11; i++)
      for (let j = -11; j <= 11; j++) {
        const k = index(x + i / 2, z + j / 2);
        const falloff = 1 - ((X(k) - x) ** 2 + (Z(k) - z) ** 2) / 30;
        if (falloff > 0) costs[k] += Math.round(weight * falloff);
      }
  }
  return costs;
}
export function makeField(open, rebuild = false, prepareCover = false) {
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
  if (prepareCover) grid.views ??= exposure(grid, open);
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
    if (route?.shelter) grid.views ??= exposure(grid, open);
    const costs = route && laneCosts(route, grid);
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
  // A strafe can fit the bot's 0.38 m body into a gap that the padded
  // half-metre grid omits. If all immediate moves are blocked, walk back
  // onto the field via the nearest reachable cell with real clearance.
  function rejoin(x, z, k) {
    let best = k,
      distance = Infinity;
    for (let i = -3; i <= 3; i++) {
      candidate: for (let j = -3; j <= 3; j++) {
        const t = k + i + j * width;
        if (!(dist[t] >= 0)) continue;
        const dx = X(t) - x,
          dz = Z(t) - z;
        const length = Math.hypot(dx, dz);
        if (length > 2 || length >= distance) continue;
        const steps = Math.ceil(length / 0.15);
        for (let n = 1; n < steps; n++)
          if (!open(x + (dx * n) / steps, z + (dz * n) / steps, 0.38))
            continue candidate;
        best = t;
        distance = length;
      }
    }
    return best;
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
      if (best === k) {
        if (!n && !free[k]) k = rejoin(x, z, k);
        break;
      }
      if (n && !open((x + X(best)) / 2, (z + Z(best)) / 2, 0.42)) break;
      k = best;
    }
    return { x: X(k), z: Z(k) };
  }
  return {
    refresh,
    path,
    approach(p, mark, reach, hand, clear, allowed) {
      refresh(mark.x, mark.z);
      return approach(grid, dist, p, mark, reach, hand, clear, allowed);
    },
    preview: (x, z) => path(x, z, 6),
    reachable: (x, z) => dist[index(x, z)] >= 0,
  };
}
