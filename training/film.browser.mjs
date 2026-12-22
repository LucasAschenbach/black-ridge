// Pass directories containing model.json and probe.json, linear then FiLM.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const inputs = process.argv.slice(2).map((dir) => {
  const load = (name) => JSON.parse(readFileSync(dir + "/" + name + ".json"));
  const model = load("model");
  console.log(
    dir,
    Object.values(model.weights).reduce((n, a) => n + a.flat().length, 0),
    "parameters",
  );
  return { model, probe: load("probe") };
});
assert.equal(inputs.length, 2);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5190/bot-lab/");
  console.log(
    await page.evaluate(async (inputs) => {
      const { policy } = await import("/training/policy.js");
      const { Environment } = await import("/training/environment.js");
      const seats = [1, 2, 3, 4, 5, 6, 7];
      const env = new Environment({
        seats,
        human: 0,
        adaptive: true,
        operators: [0, 1, 2, 3, 0, 1, 2, 3],
      });
      const frames = [];
      for (let i = 0; i < 60; i++) {
        const obs = seats.map((id) => env.controllers.get(id).obs);
        if (obs.every(Boolean)) frames.push(obs);
        env.step();
      }
      const tests = inputs.map(({ model, probe: [x, y] }) => {
        const p = policy(model);
        const maxError = Math.max(
          ...x.flatMap((v, i) =>
            p.logits(v).map((out, j) => Math.abs(out - y[i][j])),
          ),
        );
        if (!(maxError < 0.0001)) throw Error("Parity error " + maxError);
        const nets = seats.map(() => policy(model, () => 0.42));
        const times = [];
        function tick(i) {
          const frame = frames[i % frames.length];
          for (let j = 0; j < nets.length; j++)
            nets[j].act(frame[j].x, frame[j].extra);
        }
        return { times, tick, maxError };
      });
      for (let i = 0; i < 120; i++) for (const test of tests) test.tick(i);
      for (let i = 0; i < 100; i++) {
        for (const t of i % 2 ? [...tests].reverse() : tests) {
          const begin = performance.now();
          for (let j = 0; j < 10; j++) t.tick(i * 10 + j);
          t.times.push((performance.now() - begin) / 10);
        }
      }
      return tests.map(({ times, maxError }) => {
        times.sort((a, b) => a - b);
        return {
          maxError,
          sevenBotMedianMs: times[50],
          sevenBotP95Ms: times[95],
        };
      });
    }, inputs),
  );
} finally {
  await browser.close();
}
