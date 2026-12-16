import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
const base = process.argv[2] || "http://127.0.0.1:4187";
assert.equal(new URL(base).hostname, "127.0.0.1");
const context = await browser.newContext({
  viewport: { width: 1280, height: 840 },
});
const p = await context.newPage();
try {
  let uploads = 0;
  await context.route("**/recordings/*.brg", async (route) => {
    const id = route.request().url().split("/").pop().split(".")[0];
    uploads++;
    await route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { id },
    });
  });
  async function open() {
    await p.goto(base);
    await p.waitForSelector("#play:enabled", { timeout: 90000 });
  }
  async function replaySettings() {
    await p.click("#options");
    await p.click("#recOpen");
  }
  await open();
  assert.equal(
    await p.locator("#replayNotice :is(a,select,input,button)").count(),
    1,
  );
  assert.match(
    await p.innerText("#replayMessage"),
    /server.*Settings\s→\sReplays/,
  );
  assert(await p.isChecked("#recShare"));
  await p
    .locator("#replayNotice")
    .screenshot({ path: "/tmp/rotation-notice.png" });
  await p.click("#noticeDone");
  await open();
  assert(await p.isHidden("#replayNotice"));
  await p.click("#options");
  await p
    .locator("#settings")
    .screenshot({ path: "/tmp/rotation-general.png" });
  await p.click("#recOpen");
  assert(await p.isChecked("#recShare"));
  assert.equal(await p.inputValue("#recLimit"), "64");
  await p.click("#recDestination");
  await p.uncheck("#recShare");
  assert(await p.isDisabled("#recZero"));
  await p.click(".settingsActions button");
  async function match() {
    await p.click("#play");
    await p.waitForSelector("#start", { state: "hidden" });
    await p.keyboard.down("w");
    await p.waitForTimeout(1200);
    await p.keyboard.up("w");
    await p.keyboard.press("Escape");
    await p.click("#return");
    await replaySettings();
  }
  await match();
  await p.waitForSelector("#recList > div");
  assert.equal(uploads, 0);
  if (!(await p.isVisible("#recShare"))) await p.click("#recDestination");
  await p.check("#recShare");
  await p.waitForSelector("#recCopy");
  await p
    .locator("#settings")
    .screenshot({ path: "/tmp/rotation-replays.png" });
  p.once("dialog", (d) => d.accept());
  await p.click("#recCopy");
  await p.waitForSelector("#recList :text('Uploaded')");
  assert(await p.isHidden("#recCopy"));
  assert.equal(uploads, 1);
  await p.selectOption("#recLimit", "0");
  await p.click(".settingsActions button");
  const response = p.waitForResponse((r) => r.request().method() === "PUT");
  await match();
  assert.equal((await response).status(), 200);
  await p.waitForFunction(
    () =>
      document.querySelectorAll("#recList > div").length === 1 &&
      document.querySelector("#recList").textContent.includes("Uploaded"),
  );
  assert.equal(uploads, 2);
  const tab = await p.context().newPage();
  await tab.goto(base);
  await tab.waitForSelector("#play:enabled", { timeout: 90000 });
  await tab.click("#options");
  await tab.click("#recOpen");
  assert(await tab.isChecked("#recShare"));
  assert.equal(await tab.inputValue("#recLimit"), "0");
  await tab.click("#recDestination");
  await tab.uncheck("#recShare");
  await p.waitForFunction(() => !document.querySelector("#recShare").checked);
  await tab.close();
  await open();
  assert(!(await p.isVisible("#replayNotice")));
  await replaySettings();
  assert(!(await p.isChecked("#recShare")));
  const legacy = await browser.newPage();
  const endpoint = await p.evaluate(() =>
    Object.keys(localStorage)
      .find((k) => k.startsWith("ridge.replayNotice.v3."))
      ?.slice("ridge.replayNotice.v3.".length),
  );
  assert(endpoint);
  await legacy.addInitScript(
    (target) => localStorage.setItem("ridge.replayNotice.v2." + target, "1"),
    endpoint,
  );
  await legacy.goto(base);
  await legacy.waitForSelector("#play:enabled", { timeout: 90000 });
  assert(!(await legacy.isChecked("#recShare")));
  assert(await legacy.isHidden("#replayNotice"));
  await legacy.close();
  const gpc = await browser.newPage();
  await gpc.addInitScript(() =>
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true }),
  );
  await gpc.goto(base);
  await gpc.waitForSelector("#play:enabled", { timeout: 90000 });
  assert(!(await gpc.isChecked("#recShare")));
  assert.match(await gpc.innerText("#replayMessage"), /this browser/);
  await gpc.close();
  const minor = await browser.newPage();
  await minor.addInitScript(() =>
    localStorage.setItem(
      "ridge.recording.v1",
      JSON.stringify({
        enabled: true,
        underage: true,
        online: false,
        uploadURL: "",
      }),
    ),
  );
  await minor.goto(base);
  await minor.waitForSelector("#play:enabled", { timeout: 90000 });
  await minor.click("#options");
  await minor.click("#recOpen");
  assert(await minor.isHidden("#recShare"));
  assert(await minor.isHidden("#recMerge"));
  assert(await minor.isDisabled("#recZero"));
  console.log(
    "Compact prompt, previous restrictions, cross-tab opt-out and both confirmed upload paths passed.",
  );
} finally {
  await browser.close();
}
