// Run with Vite serving the game. Instrument this browser tab only.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const pump = process.argv.includes("--shotgun");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 960 },
    deviceScaleFactor: 2,
  });
  page.on("pageerror", console.error);
  await page.route(
    (url) => url.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      let source = await response.text();
      function instrument(expression, code) {
        assert.ok(
          source.includes(expression),
          "Missing probe target " + expression,
        );
        source = source.replaceAll(expression, code);
      }
      instrument(
        "function frame(now) {",
        `
      const timings = window.shotProfile = [];
      let row;
      function measure(key, run) {
        if (!row) return run();
        const t = performance.now();
        const value = run();
        row[key] = (row[key] || 0) + performance.now() - t;
        return value;
      }
      function frame(now) {
        if (!active) return runFrame(now);
        const initial = shots;
        row = {now};
        measure("cpu", () => runFrame(now));
        row.fired = shots !== initial;
        timings.push(row);
        row = null;
      }
      function runFrame(now) {
    `,
      );
      for (const [label, expr] of Object.entries({
        shot: "shoot()",
        flash: "model.fire()",
        sound: "sounds.shot(weapon)",
        actors: "ray.intersectObjects(bodies, true)[0]",
        scenery: "ray.intersectObjects(impactSurfaces, true)[0]",
      })) {
        instrument(expr + ";", `measure("${label}", () => ${expr});`);
      }
      await route.fulfill({ response, body: source });
    },
  );
  await page.addInitScript(() =>
    localStorage.setItem(
      "ridge.recording.v1",
      JSON.stringify({ enabled: false, online: false }),
    ),
  );
  await page.goto(process.env.GAME_URL || "http://127.0.0.1:5173/");
  await page.waitForSelector("#play:enabled", { timeout: 65000 });
  await page.click(`#operator button:nth-child(${pump ? 4 : 1})`);
  await page.click('#mode [data-mode="hardpoint"]');
  await page.click("#difficulty button:first-child");
  await page.click("#play");
  await page.waitForSelector("#life:visible");
  await page.waitForTimeout(3300);
  if (pump) {
    for (let i = 0; i < 6; i++) {
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(875);
    }
  } else {
    await page.mouse.down();
    await page.waitForTimeout(3500);
    await page.mouse.up();
  }
  await page.waitForTimeout(1100);
  const rows = await page.evaluate(() => window.shotProfile);
  for (let i = 0; i < rows.length - 1; i++)
    rows[i].interval = rows[i + 1].now - rows[i].now;
  rows.pop();
  const fired = rows.filter((r) => r.fired);
  assert.ok(fired.length, "No shots measured");
  console.log(
    "Frames",
    rows.length,
    "shots",
    fired.length,
    "first interval",
    fired[0].interval,
  );
  function stats(list, key) {
    const values = list.map((r) => r[key] ?? 0).sort((a, b) => a - b);
    const at = (p) => +values[Math.ceil(p * values.length) - 1].toFixed(2);
    return { median: at(0.5), p95: at(0.95), worst: at(1) };
  }
  console.log(
    "Non-firing intervals (ms)",
    stats(
      rows.slice(21).filter((r) => !r.fired),
      "interval",
    ),
  );
  console.table(
    Object.fromEntries(
      ["interval", "cpu", "shot", "actors", "scenery", "sound", "flash"].map(
        (k) => [k, stats(fired, k)],
      ),
    ),
  );
} finally {
  await browser.close();
}
