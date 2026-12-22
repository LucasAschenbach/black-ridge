import { readFileSync, writeFileSync } from "node:fs";
import { evaluate } from "./evaluate.js";

const path = process.argv[2];
const model = JSON.parse(readFileSync(path));
const seeds = process.argv.includes("--paired")
  ? Array.from({ length: 20 }, (_, i) => 100 + i)
  : [7, 17, 47];
const summary = {},
  results = [];
for (const mode of ["hardpoint", "tdm"]) {
  const rows = seeds.map((seed) =>
    evaluate({ seed, mode, scenario: "match", duration: 60 }, model),
  );
  results.push(...rows);
  for (const metric of [
    "kills",
    "deaths",
    "damage",
    "held",
    "accuracy",
    "maxStall",
    "yawDegrees",
    "win",
    "distance",
  ]) {
    summary["rollout/" + mode + "/" + metric] =
      rows.reduce((sum, row) => sum + row[metric], 0) / rows.length;
  }
}
writeFileSync(path + ".matches.json", JSON.stringify(results));
console.log(JSON.stringify(summary));
