import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { fields, plan, createField } from "./fields.js";
import { schedule } from "../training/schedule.mjs";
import { tournament } from "./results.js";
import { standings } from "./tournament.js";
const id = "20261220-084726-ed4445";
const refs = [1, 2, 3].map((i) => id + ":actor-" + i + ".json");
const save = (p, v) => writeFileSync(p, JSON.stringify(v));
function setup(t) {
  const base = mkdtempSync(tmpdir() + "/botlab-field-");
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = base + "/runs/" + id;
  mkdirSync(dir, { recursive: true });
  save(dir + "/config.json", { variant: "model" });
  for (const epoch of [1, 2, 3])
    save(dir + "/actor-" + epoch + ".json", {
      epoch,
      schema: {},
      weights: { v: [epoch] },
    });
  return base;
}
test("custom lineups reject duplicates, changed checkpoints, traversal and overlapping starts", (t) => {
  const base = setup(t);
  assert.throws(() => plan([refs[0]], base));
  assert.throws(() => plan([refs[0], refs[0]], base), /identical/);
  assert.throws(() => plan([refs[0], id + ":../config.json"], base), /Invalid/);
  const { preview } = plan(refs, base);
  assert.equal(preview.missing, 240);
  save(base + "/runs/" + id + "/actor-1.json", {
    epoch: 1,
    schema: {},
    weights: { v: [42] },
  });
  assert.throws(
    () => createField(refs, "three", preview.token, base),
    /changed/,
  );
  const next = plan(refs, base).preview;
  createField(refs, "three", next.token, base);
  assert.throws(
    () => createField(refs, "duplicate", next.token, base),
    /progress/,
  );
  assert.equal(fields(base).length, 1);
});
test("reuse preserves results and side orientation across reordered, renamed subsets", (t) => {
  const base = setup(t),
    duel = refs.slice(0, 2);
  const { out } = createField(
    duel,
    "head to head",
    plan(duel, base).preview.token,
    base,
  );
  const spec = JSON.parse(readFileSync(out + "/manifest.json"));
  const names = Object.keys(spec.files);
  const jobs = schedule(names);
  for (const j of jobs)
    save(out + "/fixtures/" + j.id + ".json", {
      ...j,
      games: [
        { side: 0, scores: [2, 1], margin: 1 },
        { side: 1, scores: [1, 2], margin: 1 },
      ],
    });
  save(out + "/status.json", { done: 80, total: 80 });
  const expanded = plan(refs, base);
  assert.equal(expanded.preview.missing, 160);
  assert.equal(expanded.reused.length, 40);
  const reversed = fields(base)[0]
    .models.map((m) => m.ref)
    .reverse();
  const copy = createField(
    reversed,
    "reversed",
    plan(reversed, base).preview.token,
    base,
  );
  assert.equal(copy.missing, 0);
  const data = tournament(copy.out + "/");
  const result = standings(data.names, data.fixtures);
  assert.equal(result.passes, 20);
  assert.equal(result.rows[0].name, names[0]);
  assert.equal(result.rows[0].wins, 80);
  assert.equal(tournament(out + "/").status.done, 80);
});
test("extend a selected tournament in place, keep its snapshot and reject stale edits", (t) => {
  const base = setup(t),
    duel = refs.slice(0, 2);
  const first = createField(
    duel,
    "Adaptive",
    plan(duel, base).preview.token,
    base,
  );
  const spec = JSON.parse(readFileSync(first.out + "/manifest.json"));
  for (const job of schedule(Object.keys(spec.files)))
    save(first.out + "/fixtures/" + job.id + ".json", {
      ...job,
      games: [
        { side: 0, scores: [1, 0], margin: 1 },
        { side: 1, scores: [0, 1], margin: 1 },
      ],
    });
  save(first.out + "/status.json", { done: 80, total: 80 });
  const pinned = fields(base)[0].models.map((m) => m.ref);
  const cloned = createField(
    pinned,
    "Copy",
    plan(pinned, base).preview.token,
    base,
  );
  const more = [...pinned, refs[2]];
  const { preview } = plan(more, base, first.key);
  assert.equal(preview.missing, 160);
  assert.deepEqual(preview.sources, [
    { key: first.key, title: "Adaptive", games: 80 },
  ]);
  assert.throws(() => plan([...pinned].reverse(), base, first.key));
  assert.throws(() =>
    createField(more, "Copy", preview.token, base, cloned.key),
  );
  const added = createField(more, "Ignored", preview.token, base, first.key);
  assert.equal(added.key, first.key);
  assert.equal(tournament(first.out + "/").names.length, 2);
  assert.equal(tournament(added.out + "/").fixtures.length, 40);
  assert.equal(tournament(added.out + "/").names.length, 3);
  assert.equal(tournament(cloned.out + "/").names.length, 2);
  const f = fields(base).find((x) => x.key === first.key);
  assert.equal(f.title, "Adaptive");
  assert.equal(f.models.length, 3);
  assert.throws(() =>
    createField(more, "Adaptive", preview.token, base, first.key),
  );
  assert.equal(
    plan(
      f.models.map((m) => m.ref),
      base,
    ).preview.missing,
    160,
  );
});
