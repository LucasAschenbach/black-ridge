import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1260, height: 940 } });
  p.setDefaultTimeout(9000);
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  const base = "http://127.0.0.1:5190";
  await p.goto(base + "/bot-lab/#leaderboard/tournament");
  await p.waitForSelector("#roundRobin progress");
  await p.click("#newCup");
  await p.fill("#cupTitle", "Adaptation · finals");
  const pick = async (id, file) => {
    await p.selectOption("#pickRun", id);
    await p.waitForSelector("#pickAdd:enabled");
    if (file) await p.selectOption("#pickExport", file);
    await p.click("#pickAdd");
  };
  await pick("20261220-084726-ed4445");
  await pick("20261220-131742-45f90b");
  await p.waitForSelector("#startCup:enabled");
  assert.match(await p.innerText("#price"), /80 (new|games reused)/);
  await p.locator("#cupBuilder").screenshot({ path: "/tmp/field-review.png" });
  await p.setViewportSize({ width: 390, height: 840 });
  assert(
    await p
      .locator("#cupBuilder")
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
  );
  await p.setViewportSize({ width: 1260, height: 940 });
  await p.click("#clearCup");
  await pick("20261220-084726-ed4445", "actor-528.json");
  await pick("20261220-084726-ed4445", "actor-1056.json");
  await p.waitForSelector("#startCup:enabled");
  assert.match(await p.innerText("#price"), /80 (new|games reused)/);
  await p.click("#closeCup");
  await p.click("#copyCup");
  await p.fill("#cupTitle", "Original finals");
  await p.waitForSelector("#startCup:enabled");
  assert.match(await p.innerText("#price"), /games reused · 0 new/);
  await p.click("#closeCup");
  const source = (
    await (await p.request.get(base + "/api/lab/tournament/fields")).json()
  )[0];
  const data = await (await p.request.get(base + "/api/lab/tournament")).json();
  const key = "field-1234567890abcdef",
    models = source.models.slice(0, 2);
  const names = models.map((m) => m.name);
  const custom = {
    ...source,
    key,
    title: "Sample",
    models,
    status: { ...source.status, done: 80, total: 80 },
  };
  await p.route("**/api/lab/tournament/create?*", async (route) => {
    assert.equal(route.request().method(), "POST");
    assert.equal(
      route.request().headers()["x-lab-confirm"],
      "add-to-tournament",
    );
    return route.fulfill({ json: { key } });
  });
  await p.route("**/api/lab/tournament/fields", (route) =>
    route.fulfill({ json: [source, custom] }),
  );
  await p.route("**/api/lab/tournament/" + key, (route) =>
    route.fulfill({
      json: {
        ...data,
        custom: true,
        names,
        status: custom.status,
        fixtures: data.fixtures.filter(
          (f) => names.includes(f.a) && names.includes(f.b),
        ),
      },
    }),
  );
  await p.click("#extendCup");
  assert(await p.locator("#cupTitle").evaluate((x) => x.readOnly));
  assert.equal(await p.locator("#lineup button").count(), 0);
  await pick("20261220-224529-33d2b7");
  await pick("20261220-231206-4ae4c1");
  await p.waitForSelector("#startCup:enabled");
  assert.match(await p.innerText("#price"), /480 games reused · 720 new/);
  await p
    .locator("#cupBuilder")
    .screenshot({ path: "/tmp/expand-tournament.png" });
  await p.click("#closeCup");
  await p.click("#newCup");
  await p.fill("#cupTitle", "Sample");
  await pick("20261220-084726-ed4445");
  await pick("20261220-131742-45f90b");
  await p.click("#startCup");
  await p.waitForURL("**/tournament/" + key);
  await p.waitForFunction(
    () =>
      document.querySelectorAll("#roundRobin .matchups tbody tr").length === 2,
  );
  await p.selectOption("#chooseCup", source.key);
  await p.waitForFunction(
    (n) =>
      document.querySelectorAll("#roundRobin .matchups tbody tr").length === n,
    source.models.length,
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
