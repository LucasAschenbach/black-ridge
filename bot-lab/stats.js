export const arms = {
  legacy: ["Continued v2", null],
  v30: ["Perception", "legacy"],
  critic: ["Critic", "v30"],
  horizon: ["Horizon", "v30"],
  v31: ["v3.1 · Combined", "critic"],
  v32: ["v3.2 · Entities", "v31"],
  v32_mean: ["Mean pooling", "v32"],
  v32_visible: ["Visible enemies", "v32"],
  v33: ["v3.3 · Prediction", "v32"],
  v33_visible: ["Visible + prediction", "v32_visible"],
  adaptive_linear: ["Adaptive · linear", "v33_visible_long"],
  adaptive_film: ["Adaptive · cached FiLM", "adaptive_linear"],
  v33_visible_long: ["Visible + prediction · extended", "v33_visible"],
  mix: ["Opponent mix", "v33"],
  anneal: ["Annealing", "mix"],
  exploit: ["Specialists", "mix"],
  v34: ["v3.4 · Combined", "exploit"],
};
export const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
export const points = (g) =>
  g.mode === "ffa" ? g.placement : (1 + Math.sign(g.margin)) / 2;
export function pairs(games, n, mode) {
  const groups = new Map();
  for (const g of games) {
    if (mode !== "both" && mode !== g.mode) continue;
    if (
      !Number.isFinite(g.margin) ||
      !Number.isFinite(points(g)) ||
      ![0, 1].includes(g.side)
    )
      return null;
    const key = g.mode + "/" + g.seed;
    if (!groups.has(key)) groups.set(key, new Map());
    const pair = groups.get(key);
    if (pair.has(g.side)) return null;
    pair.set(g.side, points(g));
  }
  if (
    groups.size !== n * (mode === "both" ? 2 : 1) ||
    [...groups.values()].some((p) => p.size !== 2)
  )
    return null;
  return new Map(
    [...groups]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, p]) => [key, avg([...p.values()])]),
  );
}
// Resample training seeds and paired maps independently. Keep mode weights fixed.
export function estimate(runs, mode, field = "games", reference = null) {
  const matrix = [];
  for (const run of runs) {
    const other = reference?.find(
      (r) =>
        r.seed === run.seed &&
        r.source === run.source &&
        r.budget === run.budget,
    );
    if (reference && !other) continue;
    const row = pairs(run[field] ?? [], run.pairs, mode);
    if (!row) continue;
    if (other) {
      const ref = pairs(other.games, run.pairs, mode);
      if (!ref || [...row.keys()].some((k) => !ref.has(k))) continue;
      for (const [k, v] of row) row.set(k, v - ref.get(k));
    }
    matrix.push([...row.values()]);
  }
  if (!matrix.length) return null;
  const n = matrix[0].length,
    group = mode === "both" ? n / 2 : n;
  let state = 312;
  const pick = (k) =>
    Math.floor(
      ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296) *
        k,
    );
  const samples = [];
  for (let i = 0; i < 2000; i++) {
    let total = 0;
    const rows = matrix.map(() => matrix[pick(matrix.length)]);
    // TDM and Hardpoint use the same evaluation seeds and operator schedule.
    for (let j = 0; j < group; j++) {
      const col = pick(group);
      for (const row of rows) {
        total += row[col];
        if (mode === "both") total += row[col + group];
      }
    }
    samples.push(total / (n * rows.length));
  }
  samples.sort((a, b) => a - b);
  return {
    value: avg(matrix.map(avg)),
    low: samples[50],
    high: samples[1949],
    seeds: matrix.length,
    count: n * 2 * matrix.length,
  };
}
export function rank(runs, mode) {
  const grouped = new Map();
  for (const r of runs) {
    if (
      !r.games ||
      r.role ||
      !pairs(r.games, r.pairs, "tdm") ||
      !pairs(r.games, r.pairs, "hardpoint")
    )
      continue;
    if (!grouped.has(r.variant)) grouped.set(r.variant, []);
    const group = grouped.get(r.variant);
    if (!group.some((x) => x.seed === r.seed)) group.push(r);
  }
  return [...grouped]
    .map(([key, list]) => {
      const games = list.flatMap((r) => r.games);
      const byMode = (m) => games.filter((g) => g.mode === m);
      return {
        key,
        list,
        name: arms[key]?.[0] ?? key,
        score: estimate(list, mode),
        tdm: avg(byMode("tdm").map(points)),
        hp: avg(byMode("hardpoint").map(points)),
        kills: avg(byMode("tdm").map((g) => g.margin)),
        held: avg(byMode("hardpoint").map((g) => g.margin)),
        ms: avg(list.map((r) => r.ms)),
      };
    })
    .sort(
      (a, b) => b.score.value - a.score.value || a.key.localeCompare(b.key),
    );
}
