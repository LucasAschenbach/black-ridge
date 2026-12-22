import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { evaluate, suite } from "./evaluate.js";
const root = ".bot-lab/runs/";
const run =
  process.argv[2] ??
  readdirSync(root)
    .sort()
    .reverse()
    .find((r) => readdirSync(root + r).includes("model.json"));
const dir = root + run;
const model = JSON.parse(readFileSync(dir + "/model.json"));
const rows = [];
for (const config of suite()) {
  for (const m of [model, null]) rows.push(evaluate(config, m));
}
writeFileSync(dir + "/evaluation.json", JSON.stringify(rows));
console.table(
  rows
    .filter((r) => r.scenario === "match")
    .map(({ kind, seed, mode, kills, deaths, held, distance, shots }) => ({
      kind,
      seed,
      mode,
      kills,
      deaths,
      held: held.toFixed(1),
      distance: distance.toFixed(1),
      shots,
    })),
);
