// Serve the production bundle, including when the editor draft exists locally.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
const out = process.argv[2] ?? "dist";
const revisions = JSON.parse(readFileSync(join(out, ".revisions.json"), "utf8"));
const server = await preview({
  preview: { host: "127.0.0.1", port: 4189 },
  build: { outDir: out },
});
let browser;
async function launch(mobile) {
  const page = await browser.newPage(
    mobile
      ? {
          viewport: { width: 844, height: 390 },
          isMobile: true,
          hasTouch: true,
          deviceScaleFactor: 2,
        }
      : {
          viewport: { width: 1280, height: 720 },
        },
  );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e));
  const model = (mobile ? "/mobile" : "") + "/ridge/rook.glb";
  let loaded;
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (response.status() >= 400) errors.push([url.pathname, response.status()]);
    if (url.pathname === model) loaded = url.searchParams.get("rev");
  });
  page.on("console", (m) => {
    if (/Shader Error|INVALID_OPERATION|program not valid/.test(m.text()))
      errors.push(m.text().slice(0, 240));
  });
  await page.addInitScript(() => {
    localStorage.setItem("blackridge.workshop.v1", '{"version":1}');
    localStorage.setItem("ridge.recording.v1", '{"enabled":false,"online":false}');
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true });
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#play:enabled", { timeout: 60000 });
  const compressed = await page.locator("strong, h1, #identity").evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const style = getComputedStyle(node);
        return (
          style.transform !== "none" ||
          (node.matches("#replayNotice strong") && parseFloat(style.letterSpacing) < 0)
        );
      })
      .map((node) => node.id || node.parentElement.id || node.tagName),
  );
  assert.deepEqual(compressed, [], "Unexpected horizontal text compression");
  const tools = page.locator("#localRange,#workshop,#editTab,#editAgain,#testFlag");
  await page.keyboard.press("F2");
  assert.equal(await tools.count(), 0);
  assert(await page.isVisible("#options svg"), "Settings gear is missing");
  if (mobile) {
    await page.tap("#play");
    await page.waitForSelector("#touchPad:visible");
  } else {
    await page.screenshot({ path: "/tmp/range-release.jpg" });
    await page.click("#play");
  }
  await page.waitForSelector("#start", { state: "hidden" });
  await page.keyboard.press("F2");
  await page.waitForFunction(() => parseInt(document.querySelector("#mag")?.textContent) > 0);
  assert(revisions[model] && loaded === revisions[model], "Wrong asset pack or revision: " + model);
  assert.equal(await tools.count(), 0);
  assert.equal(await page.locator("#start").isVisible(), false);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(
    `${mobile ? "Touch" : "Desktop"} game ready with versioned assets, local tools excluded`,
  );
}
try {
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  await launch(false);
  await launch(true);
} finally {
  await browser?.close();
  await server.close();
}
