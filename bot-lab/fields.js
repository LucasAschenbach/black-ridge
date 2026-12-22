// Named round robins are immutable snapshots. Only complete pairs with
// identical exported weights and evaluation protocol can be shared.
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { schedule } from "../training/schedule.mjs";
import { tournament } from "./results.js";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const runId = /^\d{8}-\d{6}-[a-f0-9]{6}$/;
const custom = /^field-[a-f0-9]{16}$/;
const legacy = "round-robin-601";
const root = ".bot-lab";
// Publish extensions with a single pointer swap. Keep the prior snapshot intact.
export function activeDir(base, key) {
  if (key !== legacy && !custom.test(key)) throw Error("Invalid tournament");
  const dir = base + "/experiments/" + key;
  if (!existsSync(dir + "/active.json")) return dir;
  const revision = read(dir + "/active.json");
  if (!/^[a-f0-9]{16}$/.test(revision)) throw Error("Invalid revision");
  return dir + "/versions/" + revision;
}
export function fields(base = root) {
  const dir = base + "/experiments/";
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(
      (k) =>
        (k === legacy || custom.test(k)) &&
        existsSync(dir + k + "/status.json"),
    )
    .map((key) => {
      const folder = activeDir(base, key) + "/";
      const { files, title, version, duration, modern } = read(
        folder + "manifest.json",
      );
      const status = read(folder + "status.json");
      const models = Object.entries(files).map(([name, f], i) => ({
        name,
        id: f.id,
        epoch: f.epoch,
        sha: f.sha,
        ref: key + ":" + i,
      }));
      return {
        key,
        title: title || "V3 ablations · seed 601",
        models,
        status,
        compatible: version === 1 && modern === true && duration === 300,
      };
    })
    .sort((a, b) => b.status.started - a.status.started);
}
function resolve(ref, list, base) {
  const [id, file, ...rest] = ref.split(":");
  if (rest.length) throw Error("Invalid selection");
  const field = list.find((f) => f.key === id);
  let path, run, name, expected;
  if (field && /^\d+$/.test(file) && field.models[file]) {
    const m = field.models[file];
    run = m.id;
    name = m.name;
    expected = m.sha;
    if (!runId.test(run) || !/^\w+$/.test(name))
      throw Error("Invalid saved entry");
    const folder = activeDir(base, id);
    path =
      id === legacy
        ? read(folder + "/manifest.json").files[name].path
        : folder + "/policies/" + m.sha + ".json";
  } else {
    if (
      !runId.test(id) ||
      !/^(model|best|last|actor-\d+|epoch-\d+)\.json$/.test(file)
    )
      throw Error("Invalid checkpoint");
    const dir = base + "/runs/" + id + "/";
    const c = read(dir + "config.json");
    name = String(c.variant || c.architecture || "model")
      .replace(/\W/g, "_")
      .slice(0, 40);
    run = id;
    path = dir + file;
  }
  const bytes = readFileSync(path),
    sha = hash(bytes);
  if (expected && expected !== sha) throw Error("Saved checkpoint changed");
  const { epoch, weights, schema } = JSON.parse(bytes);
  if (!weights || !schema || !Number.isInteger(epoch))
    throw Error("Invalid export");
  if (!/^[a-zA-Z]/.test(name) || name in Object.prototype) name = "run_" + name;
  return { id: run, name, epoch, sha, bytes };
}
const pair = (a, b) => [a, b].sort().join("/");
function reusable(rows) {
  return (
    rows.length === 40 &&
    new Set(rows.map((f) => f.pass + "/" + f.mode)).size === 40 &&
    new Set(rows.map((f) => f.operator + "/" + f.zone + "/" + f.mode)).size ===
      40 &&
    rows.every(
      (f) =>
        Number.isInteger(f.pass) &&
        f.pass >= 0 &&
        f.pass < 20 &&
        ["tdm", "hardpoint"].includes(f.mode) &&
        Number.isInteger(f.operator) &&
        f.operator >= 0 &&
        f.operator < 4 &&
        Number.isInteger(f.zone) &&
        f.zone >= 0 &&
        f.zone < 5 &&
        f.games?.length === 2 &&
        f.games.every(
          (g, i) =>
            g.side === i &&
            Number.isFinite(g.margin) &&
            g.scores[i] - g.scores[1 - i] === g.margin,
        ),
    )
  );
}
export function plan(refs, base = root, target = "") {
  if (refs.length < 2 || refs.length > 32)
    throw Error("Choose 2–32 checkpoints");
  const list = fields(base);
  const existing = list.find((f) => f.key === target);
  if (
    target &&
    (!existing?.compatible ||
      existing.status.done !== existing.status.total ||
      refs.length <= existing.models.length ||
      existing.models.some((m, i) => refs[i] !== m.ref))
  )
    throw Error("Tournament changed or incomplete. Reopen Add checkpoints.");
  const preferred = target || refs[0].split(":")[0];
  list.sort(
    (a, b) => Number(b.key === preferred) - Number(a.key === preferred),
  );
  const models = refs.map((ref) => resolve(ref, list, base));
  if (new Set(models.map((m) => m.sha)).size !== models.length)
    throw Error(
      "Two entries have identical weights. Choose different exports.",
    );
  const labels = new Map(existing?.models.map((m) => [m.sha, m.name]));
  for (const m of models) {
    if (labels.has(m.sha)) continue;
    let name = m.name;
    if (models.some((n) => n !== m && n.name === m.name)) name += "_" + m.epoch;
    if ([...labels.values()].includes(name)) name += "_" + m.sha.slice(0, 8);
    labels.set(m.sha, name);
  }
  const jobs = schedule([...labels.values()]);
  const groups = new Map(),
    sources = [];
  for (const field of list) {
    if (
      !field.compatible ||
      field.models.filter((m) => labels.has(m.sha)).length < 2
    )
      continue;
    const before = groups.size;
    const keys = new Map(field.models.map((m) => [m.name, m.sha]));
    const candidates = new Map();
    for (const f of tournament(activeDir(base, field.key) + "/").fixtures) {
      const a = labels.get(keys.get(f.a)),
        b = labels.get(keys.get(f.b));
      if (!a || !b || groups.has(pair(a, b))) continue;
      const k = pair(a, b);
      if (!candidates.has(k)) candidates.set(k, []);
      candidates.get(k).push({ ...f, a, b });
    }
    for (const [k, rows] of candidates)
      if (reusable(rows))
        groups.set(k, new Map(rows.map((r) => [r.pass + "/" + r.mode, r])));
    const games = (groups.size - before) * 80;
    if (field.key === target && games !== field.status.total)
      throw Error("Existing results incomplete. Check saved matchups.");
    if (games) sources.push({ key: field.key, title: field.title, games });
  }
  const reused = [];
  for (const j of jobs) {
    const found = groups.get(pair(j.a, j.b))?.get(j.pass + "/" + j.mode);
    if (found) reused.push({ ...found, id: j.id });
  }
  const total = jobs.length * 2,
    missing = total - reused.length * 2;
  const token = hash(
    JSON.stringify([target, refs, [...labels.keys()], missing, sources]),
  );
  const busy = list.some((f) => f.status.done < f.status.total);
  const recent = list.find((f) => f.status.done > f.status.previous)?.status;
  const seconds = recent
    ? recent.elapsed / (recent.done - recent.previous)
    : null;
  const preview = {
    sources,
    total,
    missing,
    token,
    busy,
    minutes: seconds ? Math.ceil((seconds * missing) / 60) : null,
    entries: models.map((m) => ({ name: labels.get(m.sha), epoch: m.epoch })),
  };
  return { models, labels, reused, preview };
}
export function createField(refs, title, token, base = root, target = "") {
  const { models, labels, reused, preview } = plan(refs, base, target);
  if (token !== preview.token)
    throw Error(
      "The selected exports or available results changed. Preview again.",
    );
  if (preview.busy && preview.missing)
    throw Error("Another tournament is in progress.");
  if (!title?.trim() || title.length > 64)
    throw Error("Enter a tournament name");
  const rev = randomBytes(8).toString("hex");
  const key = target || "field-" + rev;
  const dir = base + "/experiments/" + key;
  if (target) title = fields(base).find((f) => f.key === key).title;
  const out = target ? dir + "/versions/" + rev : dir,
    tmp = out + ".tmp";
  mkdirSync(tmp + "/policies", { recursive: true });
  mkdirSync(tmp + "/fixtures");
  const files = {};
  for (const { id, sha, bytes, epoch } of models) {
    const suffix = "/policies/" + sha + ".json";
    writeFileSync(tmp + suffix, bytes);
    files[labels.get(sha)] = { id, sha, path: out + suffix, epoch };
  }
  for (const f of reused)
    writeFileSync(tmp + "/fixtures/" + f.id + ".json", JSON.stringify(f));
  const done = reused.length * 2,
    total = preview.total,
    now = Date.now();
  writeFileSync(
    tmp + "/manifest.json",
    JSON.stringify({
      title: title.trim(),
      files,
      version: 1,
      duration: 300,
      modern: true,
      custom: true,
      sources: preview.sources,
      total,
    }),
  );
  writeFileSync(
    tmp + "/status.json",
    JSON.stringify({
      done,
      total,
      previous: done,
      started: now,
      updated: now,
      elapsed: 0,
    }),
  );
  renameSync(tmp, out);
  if (target) {
    writeFileSync(out + ".pointer", JSON.stringify(rev));
    renameSync(out + ".pointer", dir + "/active.json");
  }
  return { key, out, missing: preview.missing };
}
