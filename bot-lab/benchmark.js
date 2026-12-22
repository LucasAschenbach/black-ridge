import { evaluate, suite } from "../training/evaluate.js";
self.onmessage = ({ data }) => {
  const rows = [];
  for (const config of suite()) {
    for (const model of [data, null]) rows.push(evaluate(config, model));
    self.postMessage({ done: rows.length, total: suite().length * 2 });
  }
  self.postMessage({ rows });
};
