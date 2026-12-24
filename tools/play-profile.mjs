// Live frame pacing, including simulation and browser scheduling. No GPU readback.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const width = Number(process.env.WIDTH ?? 1280);
  const height = Number(process.env.HEIGHT ?? Math.round((width * 9) / 16));
  const deviceScaleFactor = Number(process.env.DPR ?? 1);
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor,
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  await p.click('#mode [data-mode="hardpoint"]');
  await p.click("#play");
  await p.waitForSelector("#objective:visible");
  await p.waitForTimeout(1500);
  const buffer = await p.evaluate(() => {
    const canvas = document.querySelector("body > canvas");
    return [canvas.width, canvas.height];
  });
  const report = await p.evaluate(
    () =>
      new Promise((resolve) => {
        const times = [];
        let start, prev;
        function tick(now) {
          if (start === undefined) {
            start = now;
            document.dispatchEvent(
              new KeyboardEvent("keydown", { code: "KeyW", bubbles: true }),
            );
          } else times.push(now - prev);
          prev = now;
          const t = now - start;
          if (t > 3100 && t - times.at(-1) <= 3100)
            document.dispatchEvent(
              new KeyboardEvent("keyup", { code: "KeyW", bubbles: true }),
            );
          document.dispatchEvent(
            new MouseEvent("mousemove", {
              movementX: Math.round(6 * Math.cos(t / 700)),
              bubbles: true,
            }),
          );
          if (t < 12000) {
            requestAnimationFrame(tick);
            return;
          }
          times.sort((a, b) => a - b);
          const percentile = (q) =>
            Number(times[Math.floor(times.length * q)].toFixed(2));
          resolve({
            frames: times.length,
            fps: Number(((times.length * 1000) / t).toFixed(1)),
            median: percentile(0.5),
            p95: percentile(0.95),
            p99: percentile(0.99),
            over33ms: times.filter((x) => x > 33.5).length,
            quality:
              document.getElementById("quality").selectedOptions[0].textContent,
            clock: document.getElementById("timer").textContent,
          });
        }
        requestAnimationFrame(tick);
      }),
  );
  assert(await p.isHidden("#start"));
  assert.deepEqual(errors, []);
  console.log({ width, height, deviceScaleFactor, buffer, ...report });
} finally {
  await browser.close();
}
