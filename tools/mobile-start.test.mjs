// Test a real build served by the game server. Stall one GLB so these
// paths are deterministic even on a fast connection. For HTTP caching
// use mobile-load.test.mjs instead, without request interception.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { assertFixedZoom } from "./mobile-gestures.mjs";

const url = process.env.LOBBY_URL || "http://127.0.0.1:2567/";
const output = process.env.OUTPUT || "previews/mobile/start";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
async function open(mode) {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.addInitScript((mode) => {
    window.lockRequests = [];
    Object.defineProperty(screen.orientation, "lock", {
      value: async (direction) => {
        window.lockRequests.push(direction);
        throw new DOMException("Device locked", "NotSupportedError");
      },
    });
    if (mode === "apple" || mode === "standalone") {
      Object.defineProperty(navigator, "standalone", { value: mode === "standalone" });
      Object.defineProperty(document, "fullscreenEnabled", { value: false });
      Object.defineProperty(document, "webkitFullscreenEnabled", { value: false });
    } else if (mode === "denied") {
      Element.prototype.requestFullscreen = () => Promise.reject(new TypeError("Denied"));
    }
  }, mode);
  const gate = Promise.withResolvers();
  await page.route((u) => u.pathname === "/mobile/ridge/rook.glb", async (route) => {
    await gate.promise;
    await route.continue();
  });
  if (mode === "solo") {
    // The global zoom policy must work even before the JS bundle runs.
    const scripts = Promise.withResolvers();
    await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
      await scripts.promise;
      await route.continue();
    });
    await page.goto(url, { waitUntil: "commit" });
    await page.waitForSelector("#boot:visible");
    await assertFixedZoom(page, 425, 177, "loading screen");
    scripts.resolve();
  } else await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#queueDeploy:visible");
  assert.ok(await page.isHidden("#play"));
  const snap = (name) =>
    page.screenshot({ path: output + "/" + name + ".png", scale: "css" });
  return { page, snap, release: gate.resolve };
}
try {
  {
    const { page, snap, release } = await open("solo");
    await page.waitForFunction(() => [...document.querySelectorAll("#operator img")]
      .filter((img) => img.naturalWidth > 0).length === 4);
    await page.evaluate(() => {
      window.blankClicks = 0;
      document.getElementById("start").addEventListener("click", () => window.blankClicks++);
    });
    for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await assertFixedZoom(page, Math.round(Math.max(width,height) * .64), 132, "early lobby");
      await page.waitForFunction(() => {
        const el = document.getElementById("queueDeploy");
        const r = el.getBoundingClientRect();
        return r.bottom <= innerHeight && r.right <= innerWidth &&
          el.contains(document.elementFromPoint(r.x + 12, r.y + r.height / 2));
      });
      await snap("start-" + width);
    }
    // A compatibility double click on the backdrop can consume the next
    // selection in iOS Safari. Check both the backdrop and the first tap.
    assert.equal(await page.evaluate(() => window.blankClicks), 0);
    await page.tap("[data-mode=hardpoint]");
    assert.equal(await page.getAttribute("[data-mode=hardpoint]", "aria-pressed"), "true");
    await page.tap("#operator button:nth-child(2)");
    await page.tap("#editRules");
    await assertFixedZoom(page, 486, 160, "match rules");
    await page.tap("#editRules");
    await page.tap("#queueDeploy");
    await page.waitForFunction(() => document.fullscreenElement);
    await page.waitForFunction(() => window.lockRequests.includes("landscape"));
    await page.waitForSelector('#queueDeploy[aria-pressed="true"]');
    await snap("queued");
    await page.tap("#queueDeploy");
    await page.waitForSelector('#queueDeploy[aria-pressed="false"]');
    await page.tap("#queueDeploy");
    await page.tap("#options");
    await assertFixedZoom(page, 420, 72, "settings");
    await page.tap(".settingsClose");
    await page.waitForSelector('#queueDeploy[aria-pressed="false"]');
    await page.tap("#queueDeploy");
    release();
    await page.waitForSelector("#touchPad:visible", { timeout: 90000 });
    await page.waitForFunction(() => document.getElementById("mag").textContent === "36");
    assert.ok(await page.evaluate(() => !!document.fullscreenElement));
    await snap("deployed");
    await page.tap("[data-action=pause]");
    await page.waitForSelector("#play:visible");
    await page.tap("#fullScreen");
    await page.waitForFunction(() => !document.fullscreenElement);
    await page.tap("#play");
    await page.waitForSelector("#touchPad:visible");
    assert.ok(!(await page.evaluate(() => !!document.fullscreenElement)));
    await page.close();
  }
  {
    const { page, release } = await open("denied");
    await page.tap("#queueDeploy");
    release();
    await page.waitForSelector("#touchPad:visible", { timeout: 90000 });
    assert.ok(!(await page.evaluate(() => !!document.fullscreenElement)));
    await page.close();
  }
  {
    const { page, snap, release } = await open("apple");
    await page.tap("#fullScreen");
    await page.waitForSelector("#installGuide[open] #appleSteps");
    assert.ok(await page.isHidden("#otherSteps"));
    await assertFixedZoom(page, 395, 106, "installation guide");
    await snap("guide");
    await page.tap("#installGuide button");
    await page.tap("#privateLobby");
    await assertFixedZoom(page, 465, 151, "private room");
    await page.tap("#partyName");
    await page.fill("#partyName", "Setter");
    assert.equal(await page.evaluate(() => visualViewport.scale), 1);
    assert.equal(await page.inputValue("#partyName"), "Setter");
    await page.tap("#joinRoom");
    await page.waitForSelector("#joinRoom:disabled");
    assert.match(await page.textContent("#notice"), /Loading/);
    release();
    await page.waitForSelector("#launch:visible", { timeout: 90000 });
    await page.tap("#leaveRoom");
    await page.tap("#confirmExit");
    await page.waitForSelector("#joinRoom:enabled");
    await page.tap("#soloTab");
    await page.waitForSelector("#play:visible");
    await page.close();
  }
  {
    const { page, release } = await open("standalone");
    assert.deepEqual(await page.evaluate(() => window.lockRequests), ["landscape"]);
    assert.ok(await page.isHidden("#fullScreen"));
    await page.tap("#options");
    await page.tap("#controlsTab");
    assert.ok(await page.isHidden("#installGame"));
    release();
    await page.close();
  }
  {
    const { page, release } = await open("install");
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      event.prompt = async () => { window.prompted = true; };
      window.dispatchEvent(event);
    });
    await page.tap("#options");
    await page.tap("#controlsTab");
    await page.tap("#installGame");
    assert.ok(await page.evaluate(() => window.prompted));
    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    assert.ok(await page.isHidden("#installGame"));
    release();
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log("Mobile startup, deployment, full screen and install checks passed");
} finally {
  await browser.close();
}
