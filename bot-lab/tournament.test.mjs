import test from "node:test";
import assert from "node:assert/strict";
import { schedule } from "../training/tournament.mjs";
import { standings } from "./tournament.js";
const names = Array.from({ length: 14 }, (_, i) => "model" + i);
const jobs = schedule(names);
test("each unordered pairing covers every operator and opening zone for both modes", () => {
  assert.equal(jobs.length, 3640);
  assert.equal(new Set(jobs.map((j) => j.seed)).size, jobs.length);
  assert.equal(
    new Set(
      jobs.map((j) =>
        [[j.a, j.b].sort().join("/"), j.mode, j.operator, j.zone].join("/"),
      ),
    ).size,
    jobs.length,
  );
  for (const j of jobs) assert.notEqual(j.a, j.b);
});
test("complete rounds, swapped sides, draws and head-to-head symmetry", () => {
  const data = jobs.map((j) => ({
    ...j,
    games: [
      { side: 0, margin: 1 },
      { side: 1, margin: j.mode === "tdm" ? 0 : -1 },
    ],
  }));
  assert.equal(standings(names, data.slice(0, 181)).passes, 0);
  assert.equal(standings(names, data.slice(0, 183)).passes, 1);
  const { rows, passes } = standings(names, data);
  assert.equal(passes, 20);
  for (const r of rows) {
    assert.equal(r.wins + r.draws + r.losses, 1040);
    assert.equal(r.hardpoint, 0.5);
    assert.equal(r.error, 0);
    assert.equal(r.operators.length, 4);
    for (const o of rows)
      if (o !== r) assert.equal(r.vs[o.name].score + o.vs[r.name].score, 1);
  }
  assert.equal(standings(names, data, "hardpoint").rows[0].score, 0.5);
});
test("adding v33_visible keeps all existing fixtures and adds only its matches", () => {
  const field = [...names, "v33_visible"];
  const expanded = schedule(field);
  assert.deepEqual(expanded.slice(0, jobs.length), jobs);
  assert.equal(new Set(expanded.map((j) => j.seed)).size, 4200);
  const extra = expanded.slice(jobs.length);
  assert.equal(extra.length, 560);
  for (const name of names) {
    const pairs = extra.filter((j) => j.a === "v33_visible" && j.b === name);
    assert.equal(
      new Set(pairs.map((j) => [j.operator, j.zone, j.mode].join())).size,
      40,
    );
  }
  const rows = expanded.map((j) => ({
    ...j,
    games: [
      { side: 0, margin: 1 },
      { side: 1, margin: -1 },
    ],
  }));
  assert.equal(standings(field, rows.slice(0, 3668)).passes, 1);
  const result = standings(field, rows);
  assert.equal(result.passes, 20);
  for (const r of result.rows) assert.equal(r.wins + r.losses, 1120);
});
test("successive additions preserve every pair, including across even sizes", () => {
  let field = names,
    before = jobs;
  for (const name of ["visible", "new_model", "another_model"]) {
    field = [...field, name];
    const after = schedule(field);
    assert.deepEqual(after.slice(0, before.length), before);
    assert.equal(new Set(after.map((j) => j.seed)).size, after.length);
    assert.equal(after.length - before.length, 40 * (field.length - 1));
    assert(after.slice(before.length).every((j) => j.a === name));
    before = after;
  }
});
