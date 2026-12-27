// With Vite running, bake the roster thumbnails from the real portrait
// camera. A phone can now show them before it has loaded a single mesh.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
  await page.addInitScript(() => localStorage.setItem("blackridge.quality", "mobile"));
  await page.goto(process.env.GAME_URL || "http://127.0.0.1:5173");
  await page.waitForSelector("#play:enabled", { timeout: 90000 });
  const photos = await page.locator("#operator canvas").evaluateAll((cards) =>
    cards.map((c) => c.toDataURL("image/webp", 0.94)),
  );
  assert.equal(new Set(photos).size, 4);
  mkdirSync("public/mobile/portraits", { recursive: true });
  for (const [i, photo] of photos.entries()) {
    assert.ok(photo.startsWith("data:image/webp;base64,") && photo.length > 2000);
    writeFileSync("public/mobile/portraits/" + i + ".webp", Buffer.from(photo.split(",")[1], "base64"));
  }
} finally {
  await browser.close();
}
