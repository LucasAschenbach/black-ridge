// Read only the last complete line, even while the trainer appends another.
import {
  openSync,
  closeSync,
  readSync,
  fstatSync,
  readFileSync,
  readdirSync,
  existsSync,
} from "node:fs";
export function lastMetric(path) {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, 65536));
    readSync(fd, buf, 0, buf.length, size - buf.length);
    return JSON.parse(buf.toString().split("\n").at(-2) || "{}");
  } finally {
    closeSync(fd);
  }
}
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
function matches(file) {
  return read(file).map(({ mode, seed, side, margin, operator }) => ({
    mode,
    seed,
    side,
    margin,
    operator,
  }));
}
export function results(root = ".bot-lab/") {
  const runs = [];
  if (!existsSync(root + "runs")) return runs;
  for (const id of readdirSync(root + "runs")
    .sort()
    .reverse()) {
    if (!/^\d{8}-\d{6}-[a-f0-9]{6}$/.test(id)) continue;
    const dir = root + "runs/" + id + "/";
    try {
      const c = read(dir + "config.json");
      if (
        !c.group ||
        !/^[\w-]+$/.test(c.group) ||
        c.source_sha !==
          "d4891523498d3c2988b9de590e9371ba1c6ba2dd810bf52c1d4e81d8c60e9650" ||
        !Number.isInteger(c.budget) ||
        !Number.isInteger(c.eval_pairs) ||
        !c.variant ||
        !/^[-\w]+$/.test(c.variant) ||
        !Number.isInteger(c.seed)
      )
        continue;
      const m = lastMetric(dir + "metrics.jsonl");
      const {
        group,
        variant,
        seed,
        budget,
        role,
        eval_pairs: pairs,
        source_sha: source,
      } = c;
      const used = m["train/budget_used"] ?? 0;
      const link = existsSync(dir + "link.json")
        ? read(dir + "link.json")
        : null;
      const row = {
        id,
        group,
        cohort: JSON.stringify([group, budget, c.eval_duration, pairs]),
        variant,
        seed,
        budget,
        used,
        role,
        pairs,
        source,
        link:
          typeof link === "string" && link.startsWith("https://") ? link : null,
      };
      if (
        !role &&
        used === budget &&
        Number.isFinite(m["initial/tdm_points"])
      ) {
        const folder = root + "experiments/" + group + "/" + seed + "/";
        row.games = matches(dir + "initial-" + m.update + ".json");
        row.ms = m["cost/seven_p50_ms"];
        row.params = m["cost/actor_parameters"];
        const duel = folder + variant + "-duel.json";
        if (existsSync(duel)) row.duel = matches(duel);
      }
      runs.push(row);
    } catch (error) {
      if (error.code !== "ENOENT" && !(error instanceof SyntaxError))
        throw error;
    }
  }
  return runs;
}

const pairsCache = new Map();
export function tournament(dir = ".bot-lab/experiments/round-robin-601/") {
  if (!existsSync(dir + "status.json")) return null;
  const { files, custom } = read(dir + "manifest.json");
  const status = read(dir + "status.json");
  const fixtures = [];
  for (const file of readdirSync(dir + "fixtures")) {
    if (!/^\d+\.json$/.test(file)) continue;
    const key = dir + "fixtures/" + file;
    if (!pairsCache.has(key)) pairsCache.set(key, read(key));
    fixtures.push(pairsCache.get(key));
  }
  return {
    status,
    custom,
    names: Object.keys(files),
    ids: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.id])),
    fixtures,
  };
}
