import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 950 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    "http://127.0.0.1:5190/bot-lab/#training/20261220-002029-8f695e",
  );
  const chart = page.locator(".strength");
  await chart.waitFor({ timeout: 10000 });
  console.log(await chart.innerText());
  assert.equal(await chart.locator("circle").count(), 9);
  await page.selectOption('[aria-label="Reference checkpoint"]', "5300");
  assert.match(await chart.innerText(), /27.1 pp/);
  await chart.screenshot({ path: "/tmp/strength.png" });
  await page.selectOption('[aria-label="Inspected checkpoint"]', "6360");
  console.log(await chart.locator(".difference").innerText());
  await page.selectOption('[aria-label="Benchmark mode"]', "tdm");
  await page.selectOption('[aria-label="Fixed opponent"]', "initial");
  await page.setViewportSize({ width: 390, height: 850 });
  await chart.screenshot({ path: "/tmp/strength-mobile.png" });
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
