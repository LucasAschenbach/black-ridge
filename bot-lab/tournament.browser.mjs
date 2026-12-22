import { chromium } from "playwright";
import assert from "node:assert/strict";
import { schedule } from "../training/tournament.mjs";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  const base = "http://127.0.0.1:5190";
  const data = await (
    await p.request.get(base + "/api/lab/tournament/round-robin-601")
  ).json();
  assert(data.names.length >= 15);
  assert(data.names.includes("v33_visible"));
  await p.goto(base + "/bot-lab/#leaderboard/tournament/round-robin-601");
  await p.waitForSelector("#roundRobin progress", { timeout: 8000 });
  console.log(await p.innerText("#roundRobin .progress"));
  await p.click("#toggleField");
  assert.equal(
    await p.locator("#roundRobin .matchups tbody tr").count(),
    data.names.length - 1,
  );
  await p.click("#toggleField");
  await p.click("#ranking");
  await p.waitForSelector("#effects svg");
  const fixtures = schedule(data.names).map((j) => ({
    ...j,
    games: [
      { side: 0, margin: 1 },
      { side: 1, margin: -1 },
    ],
  }));
  await p.route("**/api/lab/tournament/round-robin-601", (route) =>
    route.fulfill({
      json: {
        ...data,
        fixtures,
        status: { ...data.status, done: data.status.total },
      },
    }),
  );
  await p.click("#cup");
  await p.waitForSelector("#roundRobin .matchups table", { timeout: 8000 });
  assert.equal(
    await p.locator("#roundRobin .matchups tbody tr").count(),
    data.names.length,
  );
  await p.selectOption("#roundRobin select", "tdm");
  assert.match(await p.innerText("#roundRobin .matchups small"), /40 games/i);
  await p.click("#library");
  await p.waitForSelector("#directory td");
  assert.match(
    await p
      .locator("#directory tr")
      .filter({ hasText: data.ids.v33_visible })
      .innerText(),
    /50.0%/,
  );
  let posts = 0;
  await p.route("**/api/lab/tournament/create?*", (route) => {
    posts++;
    assert.equal(
      new URL(route.request().url()).searchParams.get("target"),
      "round-robin-601",
    );
    assert.equal(
      route.request().headers()["x-lab-confirm"],
      "add-to-tournament",
    );
    return route.fulfill({
      status: 202,
      json: { started: true, key: "round-robin-601" },
    });
  });
  const button = p.locator("[data-add]").first();
  await button.click();
  await p.waitForSelector("#startCup:enabled", { timeout: 5000 });
  assert.match(await p.innerText("#price"), /games reused/);
  await p.click("#closeCup");
  assert.equal(posts, 0);
  await button.click();
  await p.click("#startCup");
  await p.waitForURL(/leaderboard\/tournament/);
  assert.equal(posts, 1);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
