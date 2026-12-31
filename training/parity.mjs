import { readFileSync } from "node:fs";
import { policy } from "./policy.js";
const read = (name) =>
  JSON.parse(readFileSync(process.argv[2] + "/" + name + ".json"));
const p = policy(read("model"));
const [x, y] = read("probe");
const error = Math.max(
  ...x.flatMap((v, i) => p.logits(v).map((f, j) => Math.abs(f - y[i][j]))),
);
console.log("Max recurrent logit error", error);
if (!(error < 0.0001)) throw Error("Export mismatch");
