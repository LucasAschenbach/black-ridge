import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 910 } });
  p.setDefaultTimeout(9000);
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  const base = "http://127.0.0.1:5190";
  const { runs } = await (await p.request.get(base + "/api/lab/index")).json();
  const byVariant = (k) => runs.find((r) => r.config.variant === k);
  const url = base + "/bot-lab/#leaderboard/changelog";
  const open = async (r) => {
    await p.goto(url + "/" + r.id);
    await p.waitForSelector('#changeList [aria-current][href$="' + r.id + '"]');
    assert.deepEqual(
      JSON.parse(await p.locator("#rawConfig pre").textContent()),
      r.config,
    );
  };
  await open(byVariant("v32_visible"));
  assert.equal(await p.locator("#changeList a").count(), runs.length);
  assert.equal(await p.inputValue("#changeBase"), byVariant("v32").id);
  assert.match(await p.innerText("#changeDiff"), /visible_enemies/);
  await p.click("#rawConfig summary");
  await p.screenshot({ path: "/tmp/checkpoint-changes.png" });
  await p.selectOption("#changeBase", byVariant("critic").id);
  assert.equal(await p.innerText("#baseReason"), "Manual comparison");
  await p.click("#changeDetail .boardHead a");
  await p.waitForSelector(".changeNote");
  assert.match(await p.innerText(".changeNote"), /Hide enemy tracks/);
  await p.click(".changeNote a");
  await p.waitForSelector("#changeBase");
  await open(byVariant("A"));
  assert.equal(await p.inputValue("#changeBase"), byVariant("control").id);
  assert.match(await p.innerText("#changeDiff"), /learning_rate/);
  await p.click("#exports summary");
  await p.waitForSelector("#exports span");
  await p.setViewportSize({ width: 390, height: 840 });
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await open(runs.at(-1));
  assert.equal(await p.inputValue("#changeBase"), "");
  await p.fill("#changeSearch", "v33_visible");
  await p.click("#changeList a");
  await p.waitForSelector(
    '#changeList [aria-current][href$="' + byVariant("v33_visible").id + '"]',
  );
  assert.equal(await p.inputValue("#changeBase"), byVariant("v32_visible").id);
  assert.deepEqual(errors, []);
  console.log(runs.length, "runs, archived and current controls verified");
} finally {
  await browser.close();
}
