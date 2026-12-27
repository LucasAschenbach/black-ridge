// Test a production server, without Playwright request interception (which
// disables the browser's HTTP cache). Reopen a real, disposable disk profile.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const url = process.env.LOBBY_URL || "http://127.0.0.1:2567/";
const dir = await mkdtemp(join(tmpdir(), "ridge-phone-cache-"));
const measure = process.argv.includes("--measure");
async function checkCaching(page) {
  const [model, script] = await page.evaluate(() => [
    performance.getEntriesByType("resource")
      .find((r) => new URL(r.name).pathname === "/mobile/ridge/rook.glb")?.name,
    document.querySelector("script[type=module]").src,
  ]);
  assert.match(model, /[?]rev=[0-9a-f]{16}$/);
  const head = async (path, headers = {}) => {
    const response = await fetch(new URL(path, url), {
      method: "HEAD", headers: { "accept-encoding": "gzip", ...headers },
    });
    assert.equal(response.status, 200);
    return response.headers;
  };
  for (const resource of [model, script]) {
    const compressed = await head(resource);
    assert.equal(compressed.get("content-encoding"), "gzip");
    assert.match(compressed.get("vary"), /accept-encoding/i);
    assert.match(compressed.get("cache-control"), /max-age=31536000, immutable/);
    const raw = await head(resource, { "accept-encoding": "identity" });
    assert.ok(!raw.has("content-encoding"));
    assert.ok(Number(raw.get("content-length")) > Number(compressed.get("content-length")));
  }
  const path = new URL(model).pathname;
  for (const resource of ["/", "/?room=ABCDEF123456", path, path + "?rev=outdated"]) {
    const h = await head(resource);
    assert.equal(h.get("cache-control"), "no-cache");
    assert.ok(h.get("etag"));
  }
}
async function visit(label) {
  const context = await chromium.launchPersistentContext(dir, {
    channel: "chrome",
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  });
  try {
    const page = context.pages()[0];
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.status() + " " + r.url());
    });
    if (process.env.MBPS) {
      const session = await context.newCDPSession(page);
      await session.send("Network.enable");
      await session.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 15,
        downloadThroughput: Number(process.env.MBPS) * 125000,
        uploadThroughput: Number(process.env.MBPS) * 125000,
      });
    }
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(1000);
      // Check the actual hit target. A visible roster can still be covered
      // by the loading screen, and Play can still be waiting on the GPU.
      function measureStart() {
        const play = document.querySelector("#play:enabled");
        const button = play ?? document.querySelector("#queueDeploy:not([hidden])");
        if (button) {
          const r = button.getBoundingClientRect();
          if (button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) {
            window.menuMs ??= Math.round(performance.now());
            if (play) {
              window.readyMs = Math.round(performance.now());
              return;
            }
          }
        }
        requestAnimationFrame(measureStart);
      }
      requestAnimationFrame(measureStart);
    });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForFunction(() => window.readyMs, null, { timeout: 120000 });
    const report = await page.evaluate(() => {
      const entries = performance.getEntriesByType("resource")
        .filter((r) => r.name.startsWith(location.origin + "/"));
      return {
        menuMs: window.menuMs,
        readyMs: window.readyMs,
        requests: entries.length,
        cached: entries.filter((r) => r.transferSize === 0 && r.decodedBodySize).length,
        transfer: entries.reduce((sum, r) => sum + r.transferSize, 0),
        decoded: entries.reduce((sum, r) => sum + r.decodedBodySize, 0),
        largest: entries.filter((r) => r.transferSize).sort((a, b) => b.transferSize - a.transferSize)
          .slice(0, 5).map((r) => [new URL(r.name).pathname, r.transferSize]),
      };
    });
    console.log(label, report);
    assert.deepEqual(errors, []);
    assert.equal(await page.inputValue("#quality"), "mobile");
    if (!measure && label === "Cold") await checkCaching(page);
    return report;
  } finally {
    await context.close();
  }
}
try {
  const first = await visit("Cold");
  const second = await visit("Reopened");
  assert.ok(first.transfer > 10000000 && second.decoded >= first.decoded * 0.95);
  if (!measure) {
    assert.ok(first.menuMs < first.readyMs && second.menuMs < second.readyMs);
    assert.ok(second.cached >= first.requests * 0.90);
    assert.ok(second.transfer < 0.02 * first.transfer);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
