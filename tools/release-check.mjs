// Serve the production bundle, including when the editor draft exists locally.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4189 },
  build: { outDir: process.argv[2] ?? "dist" },
});
let browser;
try {
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.addInitScript(() =>
    localStorage.setItem("blackridge.workshop.v1", '{"version":1}'),
  );
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#play:enabled", { timeout: 60000 });
  const compressed = await page
    .locator("strong, h1, #identity")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => {
          const style = getComputedStyle(node);
          return (
            style.transform !== "none" ||
            (node.matches("#replayNotice strong") &&
              parseFloat(style.letterSpacing) < 0)
          );
        })
        .map((node) => node.id || node.parentElement.id || node.tagName),
    );
  assert.deepEqual(compressed, [], "Unexpected horizontal text compression");
  const tools = page.locator(
    "#localRange,#workshop,#editTab,#editAgain,#testFlag",
  );
  await page.keyboard.press("F2");
  assert.equal(await tools.count(), 0);
  await page.screenshot({ path: "/tmp/range-release.jpg" });
  await page.click("#play");
  await page.waitForSelector("#start", { state: "hidden" });
  await page.keyboard.press("F2");
  await page.waitForTimeout(550);
  assert.equal(await tools.count(), 0);
  assert.equal(await page.locator("#start").isVisible(), false);
  assert.deepEqual(errors, []);
  console.log("Production lobby and gameplay exclude local tools");
} finally {
  await browser?.close();
  await server.close();
}
