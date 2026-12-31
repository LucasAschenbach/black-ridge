// Isolate current policy latency from rendering and world simulation.
import { readFileSync } from "node:fs";
import { Environment } from "./environment.js";
import { policy } from "./policy.js";
const model = JSON.parse(readFileSync(process.argv[2]));
const seats = [1, 2, 3, 4, 5, 6, 7];
const env = new Environment({ seats, human: 0 }, model);
const inputs = [];
for (let i = 0; i < 80; i++) {
  // Benchmark seven live actors. A dead seat has no sensor or mode inputs.
  const frame = seats.map((id) => env.controllers.get(id).obs);
  if (frame.every(Boolean)) inputs.push(frame);
  env.step();
}
const nets = seats.map(() => policy(model, () => 0.42));
const timings = [];
for (let i = 0; i < 480; i++) {
  const frames = inputs[i % inputs.length];
  const start = performance.now();
  for (let j = 0; j < nets.length; j++)
    nets[j].act(frames[j].x, frames[j].extra);
  if (i >= 80) timings.push(performance.now() - start);
}
timings.sort((a, b) => a - b);
console.log(
  JSON.stringify({
    "cost/actor_parameters": Object.values(model.weights).reduce(
      (n, a) => n + a.flat().length,
      0,
    ),
    "cost/seven_p50_ms": timings[200],
    "cost/seven_p95_ms": timings[380],
  }),
);
