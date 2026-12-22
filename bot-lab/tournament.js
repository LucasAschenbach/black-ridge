// Fixed field. An observation is a pair of matches with swapped sides.
// Estimate uncertainty within each opponent and mode before pooling strata.
export function summarize(values) {
  const n = values.length;
  if (!n) return null;
  const score = values.reduce((s, x) => s + x, 0) / n;
  const variance =
    n < 2
      ? null
      : values.reduce((s, x) => s + (x - score) ** 2, 0) / (n * (n - 1));
  return { score, variance, n };
}
function combine(cells) {
  const n = cells.length;
  const score = cells.reduce((s, x) => s + x.score, 0) / n;
  const error = cells.some((c) => c.n < 4)
    ? null
    : (1.96 * Math.sqrt(cells.reduce((s, x) => s + x.variance, 0))) / n;
  return { score, error };
}
export function standings(names, fixtures, mode = "both") {
  const size = names.length * (names.length - 1);
  const complete = [];
  for (let pass = 0; ; pass++) {
    const block = fixtures.filter((f) => f.pass === pass);
    if (block.length !== size) break;
    const unique = new Set();
    for (const f of block) {
      const { a, b, mode, games } = f;
      if (
        !names.includes(a) ||
        !names.includes(b) ||
        a === b ||
        !["tdm", "hardpoint"].includes(mode) ||
        games.length !== 2 ||
        games.some((g, i) => g.side !== i || !Number.isFinite(g.margin))
      )
        throw Error("Invalid fixture");
      unique.add([...[a, b].sort(), mode].join("/"));
    }
    if (unique.size !== size) throw Error("Duplicate pairing");
    complete.push(...block);
  }
  const passes = complete.length / size;
  if (!passes) return { passes, rows: [] };
  const rows = names.map((name) => {
    const vs = {};
    const totals = { tdm: [], hardpoint: [] };
    const ops = [[], [], [], []];
    let wins = 0,
      draws = 0,
      losses = 0;
    for (const foe of names) {
      if (foe === name) continue;
      const cells = [];
      for (const m of Object.keys(totals)) {
        const pairs = complete.filter(
          (f) =>
            f.mode === m &&
            ((f.a === name && f.b === foe) || (f.b === name && f.a === foe)),
        );
        const vals = pairs.map((f) => {
          const values = f.games.map((g) => {
            const v = (f.a === name ? 1 : -1) * g.margin;
            if (mode === "both" || mode === m) {
              if (v > 0) wins++;
              else if (v < 0) losses++;
              else draws++;
            }
            return (1 + Math.sign(v)) / 2;
          });
          const avg = (values[0] + values[1]) / 2;
          if (mode === "both" || mode === m) ops[f.operator].push(avg);
          return avg;
        });
        const cell = summarize(vals);
        totals[m].push(cell);
        if (mode === "both" || mode === m) cells.push(cell);
      }
      vs[foe] = combine(cells);
    }
    const cells =
      mode === "both" ? [...totals.tdm, ...totals.hardpoint] : totals[mode];
    return {
      name,
      ...combine(cells),
      tdm: combine(totals.tdm).score,
      hardpoint: combine(totals.hardpoint).score,
      wins,
      draws,
      losses,
      vs,
      operators: ops.map((o) => summarize(o)?.score),
    };
  });
  return {
    passes,
    rows: rows.sort(
      (a, b) => b.score - a.score || a.name.localeCompare(b.name),
    ),
  };
}
