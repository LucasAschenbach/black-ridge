// Requires the game's normal Vite server. Uses real Chromium touch events,
// including simultaneous contacts, with a read-only view into the simulation.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { assertFixedZoom, phonePoint } from "./mobile-gestures.mjs";

const url = process.env.GAME_URL || "http://127.0.0.1:5173";
const output = process.env.OUTPUT || "previews/mobile/test";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({
  viewport: { width: 844, height: 390 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
const errors = [];
const paths = new Set();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("response", (r) => {
  const path = new URL(r.url()).pathname;
  if (r.status() >= 400) errors.push(r.status() + " " + path);
  paths.add(path);
});
page.on("console", (m) => {
  if (m.type() === "error" || /Unavailable (weapon audio|sound)/.test(m.text()))
    errors.push(m.text().slice(0, 320));
});
page.setDefaultTimeout(7500);
const snap = (name) =>
  page.screenshot({ path: output + "/" + name + ".png", scale: "css" });
const session = await page.context().newCDPSession(page);
const touch = (type, ...touchPoints) =>
  session.send("Input.dispatchTouchEvent", { type, touchPoints });
const tap = (selector) => page.locator(selector).tap();
const act = (name) => tap('[data-action="' + name + '"]');
const center = async (id, selector) => {
  const { x, y, width, height } = await page.locator(selector).boundingBox();
  return { x: x + width / 2, y: y + height / 2, id };
};
const state = () => page.evaluate(() => window.mobileTest());
const check = (fn) => page.waitForFunction(fn);
// Start on the control itself, then drag away. The next frame must turn
// without opening a menu, leaning, swapping guns or changing stance.
async function panOver(action, first) {
  const from = await center(2, '[data-action="' + action + '"]');
  const held = first ? [first] : [];
  const before = await state();
  const to = { ...from };
  const sign = action === "map" ? 1 : -1;
  const { width, height } = page.viewportSize();
  if (width > height) to.x += 64 * sign;
  else to.y += 64 * sign;
  await touch("touchStart", ...held, from);
  await touch("touchMove", ...held, to);
  await touch("touchEnd", to);
  const s = await state();
  assert.ok((before.yaw - s.yaw) * sign > 0.065, "pan from " + action);
  assert.ok(s.active && !s.keys.Tab && !s.keys.KeyQ && !s.keys.KeyE &&
    !s.keys.KeyC && !s.prone && !s.loading && !s.swapTime && s.grounded &&
    s.slot === before.slot && s.aim === before.aim, "drag activated " + action);
  if (held.length) assert.ok(s.keys.KeyW, "movement lost while panning from " + action);
  assert.ok(await page.isVisible("#touchPad"));
}
const resize = async (width, height) => {
  await page.setViewportSize({ width, height });
  await check(
    () =>
      visualViewport.scale === 1 &&
      document.documentElement.scrollWidth === innerWidth,
  );
  await page.waitForTimeout(140);
};
const verifyHitTargets = async (selectors) => {
  const errors = await page.evaluate((selectors) => {
    const missed = [];
    for (const s of selectors)
      for (const node of document.querySelectorAll(s)) {
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const x = rect.x + rect.width / 2,
          y = rect.y + rect.height / 2;
        if (
          rect.left < -0.5 ||
          rect.top < -0.5 ||
          rect.right > innerWidth + 0.5 ||
          rect.bottom > innerHeight + 0.5 ||
          !node.contains(document.elementFromPoint(x, y))
        ) {
          missed.push([
            innerWidth,
            innerHeight,
            node.dataset.action || node.id || node.textContent.slice(0, 18),
            Math.round(x),
            Math.round(y),
            document.elementFromPoint(x, y)?.id,
          ]);
        }
      }
    return missed;
  }, selectors);
  assert.deepEqual(errors, []);
};
try {
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(3000);
    localStorage.setItem(
      "ridge.recording.v1",
      JSON.stringify({ enabled: false, online: false }),
    );
  });
  await page.routeWebSocket(/.*/, () => {});
  await page.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      await route.fulfill({
        response,
        body:
          source +
          `
      window.mobileTest=()=>({
        active,aim,fire,zoom,yaw,pitch,ammo,loading,swapTime,slot,respawn,initial:weapon.mag,
        build:loadoutCode(),sound:audio?.state,sliding:motion.slide,sprinting:motion.run,
        stance:motion.crouch,prone:motion.prone,grounded:motion.grounded,
        x:motion.body.x,z:motion.body.z,keys:{...keys},compactAssets,
        light:world.userData.mobileLight,
        ratio:renderer.getPixelRatio(),locked:!!document.pointerLockElement
      });`,
      });
    },
  );
  await page.goto(url);
  await page.waitForSelector("#play:enabled", { timeout: 90000 });
  if (await page.isVisible("#noticeDone")) await tap("#noticeDone");
  assert.equal(await page.inputValue("#quality"), "mobile");
  assert.equal(await page.inputValue("#mobileLight"), "on");
  assert.ok((await state()).light);
  assert.equal(await page.inputValue("#frameLimit"), "30");
  assert.ok((await state()).compactAssets);
  assert.ok(paths.has("/mobile/ridge/rook.glb"));
  assert.ok(paths.has("/mobile/assets/forklift.glb"));
  assert.ok(
    !paths.has("/ridge/rook.glb") && !paths.has("/assets/forklift.glb"),
  );
  const sizes = [
    [844, 390],
    [640, 300],
    [667, 375],
    [390, 844],
    [375, 667],
    [320, 568],
    [1024, 768],
  ];
  for (const [w, h] of sizes) {
    await resize(w, h);
    await snap("lobby-" + w);
    await verifyHitTargets([
      "#play",
      "#options",
      "#fullScreen",
      "#soloTab",
      "#privateLobby",
      "#operator button",
      "#mode button",
      "#editRules",
    ]);
    assert.ok(
      await page.evaluate(() => {
        const canvas = document.querySelector("body > canvas");
        const box = canvas.getBoundingClientRect();
        const ratio = Math.max(innerWidth, innerHeight) / Math.min(innerWidth, innerHeight);
        return Math.abs(canvas.width / canvas.height - ratio) < 0.01 &&
          Math.abs(box.width - innerWidth) < 1 && Math.abs(box.height - innerHeight) < 1;
      }),
      "The full landscape frame must fill the phone at " + w + " × " + h,
    );
  }
  await resize(844, 390);
  await tap("[data-mode=hardpoint]");
  await tap("#editRules");
  await snap("rules");
  await tap("#editRules");
  await tap("#options");
  await snap("settings");
  assert.ok(await page.isVisible("#mobileLight"));
  assert.ok(!await page.isVisible("#blur"));
  await page.selectOption("#mobileLight", "off");
  assert.equal((await state()).light, false);
  assert.equal(await page.evaluate(() => localStorage.getItem("blackridge.mobileLight")), "off");
  await page.selectOption("#mobileLight", "on");
  await page.selectOption("#quality", "1");
  assert.equal((await state()).light, false);
  assert.ok(!await page.isVisible("#mobileLight"));
  assert.ok(await page.isVisible("#blur"));
  await page.selectOption("#quality", "mobile");
  assert.ok((await state()).light);
  await assertFixedZoom(page, 421, 76, "general settings");
  await touch("touchStart", { id: 1, x: 400, y: 272 });
  for (let y = 247; y > 75; y -= 25) await touch("touchMove", { id: 1, x: 400, y });
  await touch("touchEnd");
  await check(() => document.getElementById("generalPanel").scrollTop > 0);
  await tap("#controlsTab");
  assert.ok(await page.isVisible("#touchSettings"));
  await assertFixedZoom(page, 549, 145, "touch settings");
  const slider = await page.locator("#touchSens").boundingBox();
  const at = (u) => ({ id: 1, x: slider.x + slider.width * u, y: slider.y + slider.height / 2 });
  await touch("touchStart", at(.44));
  await touch("touchMove", at(.74));
  await touch("touchEnd");
  assert.ok(Number(await page.inputValue("#touchSens")) > 130);
  await page.locator("#touchSens").evaluate((el) => {
    el.value = "100";
    el.dispatchEvent(new Event("input"));
  });
  await page.evaluate(() => {
    DeviceMotionEvent.requestPermission = async () => "denied";
  });
  await tap("#gyroAim");
  await check(() =>
    document.getElementById("gyroInfo").textContent.includes("denied"),
  );
  assert.ok(!(await page.isChecked("#gyroAim")));
  await page.evaluate(() => {
    DeviceMotionEvent.requestPermission = async () => "granted";
  });
  await tap("#gyroAim");
  assert.ok(await page.isChecked("#gyroAim"));
  await page.locator("#touchOpacity").evaluate((e) => {
    e.value = "65";
    e.dispatchEvent(new Event("input"));
  });
  assert.equal(
    await page.evaluate(() => localStorage.getItem("blackridge.touchOpacity")),
    "65",
  );
  await snap("controls");
  await tap(".settingsClose");
  await tap("#operator button:nth-child(2)");
  await tap("#play");
  await check(
    () =>
      window.mobileTest().active &&
      document.querySelector("#touchPad").offsetWidth > 0,
  );
  assert.ok(!(await state()).locked);
  await page.waitForTimeout(850);
  await snap("match");
  const start = await state();
  assert.equal(start.sound, "running");
  assert.ok(await page.evaluate(() => document.fullscreenElement === document.documentElement));
  assert.equal(await page.getAttribute("#fullScreen", "aria-pressed"), "true");
  const stick = await center(1, "#moveRing");
  const run = { ...stick, y: stick.y - 65 };
  const aim = await center(2, "[data-action=aim]");
  const fire = await center(3, "[data-action=fire]");
  const stance = await center(2, "[data-action=stance]");
  await touch("touchStart", stick);
  await touch("touchMove", run);
  await check(
    () => window.mobileTest().keys.ShiftLeft && window.mobileTest().keys.KeyW,
  );
  await check(() => window.mobileTest().sprinting > 0.92);
  await touch("touchStart", run, stance);
  await touch("touchEnd", stance);
  await check(() => window.mobileTest().sliding > 0);
  await touch("touchStart", run, stance);
  await touch("touchEnd", stance);
  assert.ok(!(await state()).keys.KeyC);
  await touch("touchStart", run, aim);
  const aimed = { ...aim, x: aim.x + 45, y: aim.y - 20 };
  await touch("touchMove", run, aimed);
  await check(() => window.mobileTest().aim && window.mobileTest().zoom > 0.6);
  await touch("touchEnd", aimed);
  const beforeGyro = await state();
  await page.evaluate(async () => {
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(
        new DeviceMotionEvent("devicemotion", {
          rotationRate: { beta: 0, gamma: 90, alpha: 0 },
        }),
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
  const afterGyro = await state();
  assert.ok(
    Math.hypot(
      afterGyro.yaw - beforeGyro.yaw,
      afterGyro.pitch - beforeGyro.pitch,
    ) > 0.005,
  );
  await touch("touchStart", run, fire);
  await check(
    () =>
      window.mobileTest().fire &&
      window.mobileTest().ammo < window.mobileTest().initial,
  );
  const moved = await state();
  assert.ok(Math.hypot(moved.x - start.x, moved.z - start.z) > 0.15);
  assert.ok(Math.abs(moved.yaw - start.yaw) > 0.07);
  assert.ok(
    moved.aim && moved.fire && moved.keys.KeyW && moved.keys.stickZ > 0,
  );
  await snap("multi-touch");
  await touch("touchCancel");
  await check(() => {
    const s = window.mobileTest();
    return !s.fire && !s.keys.stickZ && !s.keys.KeyW && !s.keys.ShiftLeft;
  });
  await act("left");
  assert.ok((await state()).keys.KeyQ);
  await act("right");
  assert.ok((await state()).keys.KeyE && !(await state()).keys.KeyQ);
  await act("aim");
  assert.ok(!(await state()).aim && !(await state()).keys.KeyE);
  await act("reload");
  await check(() => window.mobileTest().loading > 0);
  await check(() => !window.mobileTest().loading);
  assert.equal((await state()).ammo, start.ammo);
  await act("swap");
  await check(
    () => window.mobileTest().slot === 1 && !window.mobileTest().swapTime,
  );
  await act("swap");
  await check(
    () => window.mobileTest().slot === 0 && !window.mobileTest().swapTime,
  );
  await act("stance");
  await check(() => window.mobileTest().keys.KeyC);
  await act("stance");
  assert.ok(!(await state()).keys.KeyC);
  await touch("touchStart", stance);
  await check(() => window.mobileTest().prone);
  await touch("touchEnd");
  await act("jump");
  await check(() => !window.mobileTest().prone);
  await page.waitForTimeout(380);
  await act("jump");
  await check(() => !window.mobileTest().grounded);
  await check(() => window.mobileTest().grounded);
  await act("map");
  await check(() => window.mobileTest().keys.Tab);
  await page.waitForSelector("#liveStats .teamTables:visible");
  assert.match(await page.textContent("#liveStats .matchDetails"), /Hardpoint\s+Sector 07/i);
  assert.equal(await page.locator("#liveStats .statrow.self").count(), 1);
  const roster = await page.locator("#liveStats").boundingBox();
  const map = await page.locator("#overview").boundingBox();
  assert.ok(roster.x + roster.width < map.x, "Standings must leave the map clear");
  for (const box of [roster, map]) {
    assert.ok(box.y >= 0 && box.y + box.height <= page.viewportSize().height);
  }
  await snap("map");
  await page.touchscreen.tap(420, 181);
  assert.ok(!(await state()).keys.Tab);
  await page.waitForSelector("#liveBoard", { state: "hidden" });
  await act("kit");
  await page.waitForSelector("#fieldKit:visible");
  assert.equal(await page.isVisible("#touchPad"), false);
  assert.ok(await page.evaluate(() => !document.documentElement.classList.contains("touchMatch")));
  await page.waitForTimeout(440);
  await snap("kit");
  await assertFixedZoom(page, 418, 185, "field kit");
  await tap('.kitCard[data-slot="1"] button:nth-child(2)');
  assert.notEqual((await state()).build, start.build);
  assert.equal(
    await page.getAttribute(
      '.kitCard[data-slot="1"] button:nth-child(2)',
      "aria-pressed",
    ),
    "true",
  );
  await tap(".kitReset");
  assert.equal((await state()).build, start.build);
  await tap(".kitDone");
  await page.waitForSelector("#touchPad:visible");
  await act("pause");
  await page.waitForSelector("#play:visible");
  assert.ok(!(await state()).active && !(await page.isVisible("#settings")));
  await tap("#respawnOperators button:nth-child(3)");
  await snap("pause");
  await assertFixedZoom(page, 695, 174, "pause menu");
  assert.match(await page.getAttribute('meta[name=viewport]', "content"), /maximum-scale=1/);
  await tap("#fullScreen");
  await check(() => !document.fullscreenElement);
  await tap("#play");
  await check(() => window.mobileTest().active);
  assert.ok(await page.evaluate(() => !document.fullscreenElement), "Respect a manual exit");
  for (const [w, h] of sizes) {
    await resize(w, h);
    await verifyHitTargets(["#touchPad button"]);
    await snap("match-" + w);
  }
  await resize(844, 390);
  await check(() => !window.mobileTest().respawn);
  await touch("touchStart", stick, fire);
  await touch("touchMove", run, fire);
  await check(() => window.mobileTest().fire);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await touch("touchCancel");
  const paused = await state();
  assert.ok(
    !paused.active &&
      !paused.aim &&
      !paused.fire &&
      !paused.keys.KeyW &&
      !paused.keys.stickZ,
  );
  await tap("#return");
  await tap("#confirmExit");
  await page.waitForSelector("#start.lobby");
  await tap("#operator button:nth-child(3)");
  await tap("#play");
  await page.waitForTimeout(800);
  await touch("touchStart", stick);
  await touch("touchMove", run);
  for (const action of ["map", "swap", "stance", "jump", "reload", "kit", "pause"])
    await panOver(action, run);
  const overStick = { id: 2, x: 156, y: 270 };
  const oldHeading = (await state()).yaw;
  await touch("touchStart", run, overStick);
  await touch("touchMove", run, { ...overStick, x: 213 });
  await touch("touchEnd");
  assert.ok(oldHeading - (await state()).yaw > 0.09);
  await act("aim");
  await panOver("left");
  await panOver("right");
  await act("aim");
  // Two thumbs spreading apart in a browser tab should steer the game,
  // never magnify the page or cancel the individual pointers.
  const pair = (spread) => [
    { x: 330 - spread, y: 170, id: 1 },
    { x: 430 + spread, y: 170, id: 2 },
  ];
  await touch("touchStart", ...pair(0));
  for (let d = 10; d <= 190; d += 20) await touch("touchMove", ...pair(d));
  assert.ok((await state()).keys.KeyA);
  await touch("touchEnd");
  await page.touchscreen.tap(461, 200);
  await page.touchscreen.tap(461, 200);
  await page.waitForTimeout(360);
  assert.deepEqual(await page.evaluate(() => [
    visualViewport.scale, visualViewport.offsetLeft, visualViewport.offsetTop,
    getComputedStyle(document.getElementById("touchPad")).touchAction,
    getComputedStyle(document.querySelector("[data-action=fire]")).touchAction,
  ]), [1, 0, 0, "none", "none"]);
  assert.ok(!(await state()).keys.KeyA);
  await act("aim");
  await check(() => window.mobileTest().zoom > 0.99);
  await page.waitForTimeout(330);
  await snap("scope");
  await resize(390, 844);
  assert.ok(!(await state()).aim);
  const left = phonePoint(page, 160, 263);
  const forward = phonePoint(page, 160, 196);
  await touch("touchStart", left);
  await touch("touchMove", forward);
  await panOver("swap", forward);
  await panOver("pause", forward);
  await touch("touchEnd");
  await act("kit");
  await page.waitForSelector("#fieldKit:visible");
  await page.waitForTimeout(440);
  await snap("kit-turned");
  await tap(".kitDone");
  await act("pause");
  await snap("pause-portrait");
  await tap("#options");
  await snap("settings-turned");
  await verifyHitTargets([".settingsClose", ".settingsTabs button", ".settingsActions button"]);
  await assertFixedZoom(page, 424, 72, "sideways settings");
  await tap("#controlsTab");
  await snap("controls-turned");
  await verifyHitTargets([".settingsClose", ".deviceSwitch button", "#touchSens"]);
  const sideways = await page.locator("#touchSens").boundingBox();
  const along = (u) => ({ id: 1, x: sideways.x + sideways.width / 2, y: sideways.y + sideways.height * u });
  await touch("touchStart", along(.45));
  await touch("touchMove", along(.78));
  await touch("touchEnd");
  assert.ok(Number(await page.inputValue("#touchSens")) > 130);
  await tap(".settingsClose");
  assert.deepEqual(errors, []);
  await tap("#play");
  await page.evaluate(() =>
    document
      .querySelector("body > canvas")
      .getContext("webgl2")
      .getExtension("WEBGL_lose_context")
      .loseContext(),
  );
  await page.waitForSelector("#graphicsIssue[open]");
  assert.ok(!(await state()).active);
  await snap("context-lost");
  await Promise.all([page.waitForNavigation(), tap("#graphicsLight")]);
  await page.waitForSelector("#play:enabled", { timeout: 90000 });
  assert.equal(await page.inputValue("#quality"), "mobile");
  assert.equal(await page.inputValue("#resolution"), "540");
  assert.equal(await page.inputValue("#mobileLight"), "off");
  assert.equal((await state()).light, false);
  assert.equal(await page.inputValue("#frameLimit"), "30");
  assert.deepEqual(errors, []);
  const unsupported = await page.context().newPage();
  await unsupported.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (name, ...args) {
      return name === "webgl2" ? null : get.call(this, name, ...args);
    };
  });
  await unsupported.goto(url);
  await unsupported.waitForSelector("#graphicsIssue[open]");
  assert.match(await unsupported.innerText("#graphicsTitle"), /WebGL 2/i);
  assert.ok(!(await unsupported.isVisible("#graphicsLight")));
  await unsupported.screenshot({
    path: output + "/no-webgl.png",
    scale: "css",
  });
  await unsupported.close();
  console.log(
    "Touch browser checks passed",
    await page.evaluate(() => ({
      resources: performance.getEntriesByType("resource").length,
      bytes: performance
        .getEntriesByType("resource")
        .reduce((n, r) => n + r.encodedBodySize, 0),
    })),
  );
} catch (e) {
  console.error(errors.slice(0, 4), await state().catch(() => {}));
  await snap("failure").catch(() => {});
  throw e;
} finally {
  await browser.close();
}
