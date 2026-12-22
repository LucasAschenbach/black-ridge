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
    const bytes = route.request().postDataBuffer();
    const { meta } = JSON.parse(
      bytes.toString("utf8", 4, 4 + bytes.readUInt32LE(0)),
    );
    assert.equal(meta.id, id);
    assert.equal(meta.share, true);
    assert(!meta.personal && meta.end);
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
  assert(await p.isChecked("#recEnable"));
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
  assert(await p.isChecked("#recEnable"));
  assert.equal(await p.inputValue("#recLimit"), "64");
  assert.equal(
    await p.locator("#recordings input[type=checkbox]:visible").count(),
    2,
  );
  assert.match(await p.innerText("#recDescription"), /upload/);
  await p.evaluate(() =>
    localStorage.setItem(
      "ridge.recording.v1",
      JSON.stringify({ enabled: true, online: true, uploadURL: "" }),
    ),
  );
  await open();
  await replaySettings();
  await p.selectOption("#recLimit", "256");
  assert(await p.isDisabled("#recLocal"));
  await p.click(".settingsActions button");
  async function match() {
    await p.click("#play");
    await p.waitForSelector("#start", { state: "hidden" });
    await p.keyboard.down("w");
    await p.waitForTimeout(1200);
    await p.keyboard.up("w");
    await p.keyboard.press("Escape");
    await p.click("#return");
    await p.click("#confirmExit");
    await replaySettings();
  }
  await match();
  await p.waitForSelector("#recList > div");
  assert.equal(uploads, 0);
  await p.uncheck("#recEnable");
  assert(await p.isDisabled("#recLimit"));
  assert.match(await p.innerText("#recDescription"), /upload/);
  await p.check("#recEnable");
  assert.equal(await p.locator("#recCopy").count(), 0);
  await p
    .locator("#settings")
    .screenshot({ path: "/tmp/rotation-replays.png" });
  await p.waitForSelector("#recList :text('Uploaded')");
  assert.equal(uploads, 1);
  assert.equal(await p.locator('#recLimit option[value="0"]').count(), 0);
  await p.uncheck("#recLocal");
  assert(await p.isHidden("#recLimit"));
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
  assert(await tab.isChecked("#recEnable"));
  assert(!(await tab.isChecked("#recLocal")));
  assert(await tab.isHidden("#recLimit"));
  await tab.check("#recLocal");
  await p.waitForSelector("#recLimit:visible");
  assert.equal(await p.inputValue("#recLimit"), "256");
  await tab.uncheck("#recEnable");
  await p.waitForFunction(() => !document.querySelector("#recEnable").checked);
  await tab.close();
  await open();
  assert(!(await p.isVisible("#replayNotice")));
  await replaySettings();
  assert(!(await p.isChecked("#recEnable")));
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
  assert(await legacy.isDisabled("#recLocal"));
  assert(await legacy.isHidden("#replayNotice"));
  await legacy.close();
  await p.evaluate(
    (url) =>
      localStorage.setItem(
        "ridge.recording.v1",
        JSON.stringify({
          enabled: true,
          online: true,
          uploadURL: url,
          limit: 0,
        }),
      ),
    endpoint,
  );
  await open();
  await replaySettings();
  assert(!(await p.isChecked("#recLocal")));
  await p.check("#recLocal");
  assert.equal(await p.inputValue("#recLimit"), "64");
  const gpc = await browser.newPage();
  await gpc.addInitScript(() =>
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true }),
  );
  await gpc.goto(base);
  await gpc.waitForSelector("#play:enabled", { timeout: 90000 });
  assert(await gpc.isDisabled("#recLocal"));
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
  assert.match(await minor.innerText("#recDescription"), /this browser/);
  assert(await minor.isDisabled("#recLocal"));
  console.log(
    "Compact prompt, previous restrictions, cross-tab opt-out and both confirmed upload paths passed.",
  );
} finally {
  await browser.close();
}
