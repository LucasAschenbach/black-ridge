// One paired fixture is the unit of scheduling, recovery and inference.
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { Environment } from "./environment.js";
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
function save(file, obj) {
  writeFileSync(file + ".tmp", JSON.stringify(obj));
  renameSync(file + ".tmp", file);
}
import { schedule } from "./schedule.mjs";
export { schedule };
export function play(job, models, duration = 300) {
  const { a, b, seed, mode, operator, zone } = job;
  const games = [0, 1].map((side) => {
    const e = new Environment(
      {
        modern: true,
        seed,
        mode,
        operator,
        duration,
        seats: [0, 1, 2, 3, 4, 5, 6, 7],
        rotation: Array.from({ length: 5 }, (_, i) => (i + zone) % 5),
      },
      side ? [models[b], models[a]] : [models[a], models[b]],
    );
    while (!e.sim.game.finished) e.tick();
    const scores = e.sim.game.scores;
    const margin = scores[side] - scores[1 - side];
    if (!Number.isFinite(margin)) throw Error("Invalid score");
    return { side, scores, margin, ticks: e.sim.tick };
  });
  return { ...job, games };
}
function field(folder) {
  const files = {};
  for (const [name, path] of Object.entries(read(folder + "/runs.json"))) {
    const c = read(path + "/config.json");
    if (c.role) continue;
    const last = JSON.parse(
      readFileSync(path + "/metrics.jsonl", "utf8")
        .trim()
        .split("\n")
        .at(-1),
    );
    if (
      last["train/budget_used"] !== 20000000 ||
      c.variant !== name ||
      c.seed !== 601
    )
      throw Error("Unexpected run " + name);
    const source =
      ".bot-lab/runs/" + c.warm_start + "/actor-" + c.source_update + ".json";
    if (sha(source) !== c.source_sha || (files.v2 && files.v2.path !== source))
      throw Error("Source mismatch");
    files.v2 = { path: source, id: c.warm_start, sha: c.source_sha };
    const file = path + "/model.json";
    if (read(file).epoch !== last.update) throw Error("Export mismatch");
    files[name] = { path: file, id: basename(path), sha: sha(file) };
  }
  if (Object.keys(files).length < 14) throw Error("Incomplete field");
  return files;
}
function verify(spec) {
  const jobs = schedule(Object.keys(spec.files));
  if (
    spec.version !== 1 ||
    spec.duration !== 300 ||
    spec.modern !== true ||
    spec.total !== jobs.length * 2
  )
    throw Error("Tournament protocol mismatch");
  for (const entry of Object.values(spec.files))
    if (sha(entry.path) !== entry.sha) throw Error("Checkpoint changed");
  return jobs;
}
export function extend(out, id, size, digest, root = ".bot-lab/runs") {
  if (!/^\d{8}-\d{6}-[a-f0-9]{6}$/.test(id)) throw Error("Invalid run");
  const lock = out + "/adding.lock";
  writeFileSync(lock, String(process.pid), { flag: "wx" });
  try {
    const old = read(out + "/manifest.json"),
      status = read(out + "/status.json");
    if (
      Object.keys(old.files).length !== size ||
      status.done !== old.total ||
      status.total !== old.total
    )
      throw Error("Tournament busy or field changed");
    if (Object.values(old.files).some((x) => x.id === id || x.sha === digest))
      throw Error("Already ranked");
    const dir = root + "/" + id;
    const bytes = readFileSync(dir + "/model.json");
    if (createHash("sha256").update(bytes).digest("hex") !== digest)
      throw Error("Export changed");
    const model = JSON.parse(bytes),
      config = read(dir + "/config.json");
    let name = String(config.variant || config.architecture || "model")
      .replace(/[^a-zA-Z0-9_]/g, "_")
      .slice(0, 40);
    if (!/^[a-zA-Z]/.test(name) || name in Object.prototype)
      name = "run_" + name;
    if (name in old.files) name += "_" + id.replaceAll("-", "_");
    if (name in old.files) throw Error("Duplicate policy name");
    const path = out + "/policies/" + id + ".json";
    const files = {
      ...old.files,
      [name]: { id, path, sha: digest, epoch: model.epoch },
    };
    verify(old);
    const jobs = schedule(Object.keys(files));
    const spec = { ...old, files, total: jobs.length * 2 };
    for (const job of jobs) {
      const path = out + "/fixtures/" + job.id + ".json";
      if (job.id >= old.total / 2) {
        if (job.a !== name || existsSync(path))
          throw Error("Unexpected new fixture");
        continue;
      }
      const row = read(path);
      if (
        !Object.entries(job).every(([k, v]) => row[k] === v) ||
        row.games.length !== 2 ||
        row.games.some(
          (g, i) =>
            g.side !== i ||
            !Number.isFinite(g.margin) ||
            g.scores[i] - g.scores[1 - i] !== g.margin,
        )
      )
        throw Error("Corrupt fixture " + job.id);
    }
    // Exercise both controllers before committing a new roster.
    play(
      jobs.at(-1),
      { [name]: model, [jobs.at(-1).b]: read(files[jobs.at(-1).b].path) },
      1,
    );
    mkdirSync(out + "/policies", { recursive: true });
    writeFileSync(path, bytes);
    save(out + "/field-" + size + ".json", { manifest: old, status });
    save(out + "/manifest.json", spec);
    return spec;
  } finally {
    unlinkSync(lock);
  }
}
function main() {
  const [folder, out, count = "8", flag, id, size, digest] =
    process.argv.slice(2);
  if (!folder || !out || !Number.isInteger(+count) || +count < 1 || +count > 16)
    throw Error("Expected seed folder, destination and worker count");
  let spec;
  if (flag === "--add") spec = extend(out, id, +size, digest);
  else if (flag === "--resume") spec = read(out + "/manifest.json");
  else {
    if (flag) throw Error("Unknown tournament option");
    const files = field(folder);
    spec = {
      files,
      modern: true,
      duration: 300,
      total: schedule(Object.keys(files)).length * 2,
      version: 1,
    };
    mkdirSync(out);
    mkdirSync(out + "/fixtures");
    save(out + "/manifest.json", spec);
  }
  const { files } = spec;
  const jobs = verify(spec);
  const path = (id) => out + "/fixtures/" + id + ".json";
  const queue = jobs.filter((j) => !existsSync(path(j.id)));
  if (spec.custom) queue.sort((a, b) => a.pass - b.pass);
  let done = jobs.length - queue.length;
  const start = Date.now(),
    prior = done;
  function status() {
    const elapsed = (Date.now() - start) / 1000;
    save(out + "/status.json", {
      done: done * 2,
      total: spec.total,
      elapsed,
      started: start,
      previous: prior * 2,
      updated: Date.now(),
    });
  }
  status();
  console.log(out, queue.length, "remaining pairs");
  if (process.send) {
    process.send({ started: true });
    process.disconnect();
  }
  for (let i = 0; i < +count; i++) {
    if (!queue.length) break;
    const w = new Worker(new URL(import.meta.url), { workerData: files });
    let job;
    const next = () => {
      job = queue.shift();
      if (job) w.postMessage(job);
      else w.postMessage(null);
    };
    w.on("message", (row) => {
      if (job.id !== row.id) throw Error("Fixture mismatch");
      save(path(row.id), row);
      done++;
      status();
      if (done % 50 === 0 || done === jobs.length)
        console.log(new Date().toISOString(), done * 2, spec.total);
      next();
    });
    w.on("exit", (code) => {
      if (code || job) throw Error("Worker stopped early");
    });
    next();
  }
}
if (!isMainThread && workerData) {
  const models = Object.fromEntries(
    Object.entries(workerData).map(([k, v]) => [k, read(v.path)]),
  );
  parentPort.on("message", (job) => {
    if (!job) return parentPort.close();
    parentPort.postMessage(play(job, models));
  });
} else if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
)
  main();
