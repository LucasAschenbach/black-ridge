import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5199 },
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage();
  p.on("pageerror", (err) => console.error(err.message));
  await p.addInitScript(() => {
    const pad = {
      mapping: "standard",
      index: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    window.pad = pad;
    navigator.getGamepads = () => [window.pad];
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true });
  });
  await p.route(
    (url) => url.pathname === "/src/main.js",
    async (route) => {
      const res = await route.fetch();
      await route.fulfill({
        response: res,
        body:
          (await res.text()) +
          "\nwindow.quiet=()=>{for(const f of foes)f.hp=0};" +
          "\nwindow.state=()=>({active,elapsed,yaw,z:pos.z,slot,fire,aim,prone:motion.prone,tab:keys.Tab,stick:keys.stickZ,inspect:model?.inspecting,field:fittings.active,build:weapon?.fittings??0});",
      });
    },
  );
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  const input = (buttons = [], axes = [0, 0, 0, 0]) =>
    p.evaluate(
      async ([buttons, axes]) => {
        window.pad.axes = axes;
        window.pad.buttons.forEach((b, i) => (b.pressed = buttons.includes(i)));
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        return window.state();
      },
      [buttons, axes],
    );
  const ring = async (target) => {
    await p.waitForSelector("html.padNav " + target);
    assert(
      await p.locator(target).evaluate((el) => {
        const style = getComputedStyle(el);
        return (
          style.outlineStyle === "solid" && parseFloat(style.outlineWidth) >= 2
        );
      }),
      target,
    );
  };
  await input();
  if (await p.isVisible("#noticeDone")) {
    await ring("#noticeDone:focus");
    await input([0]);
    await input();
  }
  await ring("#play:focus");
  await input([12]);
  await input();
  await ring("#start button:focus");
  assert(!(await p.locator("#play:focus").count()));
  // Test diagram selection against the very same pad gameplay will read.
  await p.click("#options");
  assert.equal(await p.locator("html.padNav").count(), 0);
  await p.click("#controlsTab");
  const device = () => p.locator("#deviceDiagram").getAttribute("data-device");
  const binding = (text) =>
    p.locator("#assignments button").filter({ hasText: text });
  await input();
  assert.equal(await device(), "generic");
  await p.click('[aria-controls="mouseSettings"]');
  await binding("Swap weapon").hover();
  assert.equal(await p.locator("#deviceDiagram .lit").count(), 3);
  await p.click('#deviceDiagram [data-key="R"]');
  assert.equal(await binding("Reload").getAttribute("aria-pressed"), "true");
  await p.keyboard.press("z");
  assert.equal(await p.textContent("#inputReadout strong"), "Toggle prone");
  await p.click('[aria-controls="padSettings"]');
  await p.evaluate(
    () =>
      (window.pad.id =
        "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)"),
  );
  await input([7]);
  assert.equal(await device(), "ps");
  assert.equal(await p.textContent("#inputReadout strong"), "Fire");
  assert.equal(await binding("Fire").locator("kbd").textContent(), "R2");
  assert.equal(await binding("Reload").locator("kbd").textContent(), "□");
  await ring("#settings button:focus");
  async function checkShoulders(names) {
    for (const [i, key] of ["LB", "RB", "LT", "RT"].entries()) {
      await input([4 + i]);
      const part = p.locator(`#deviceDiagram [data-key="${key}"].lit`);
      assert.equal(await part.locator("text").textContent(), names[i]);
      // Check the hit area under the label, including mirrored right buttons.
      assert(
        await part.evaluate((g) => {
          const r = g.querySelector("text").getBoundingClientRect();
          return (
            document
              .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
              ?.closest("[data-key]") === g
          );
        }),
        key,
      );
    }
  }
  await checkShoulders(["L1", "R1", "L2", "R2"]);
  await input([], [0, 0, 0.75, 0]);
  assert.equal(await p.textContent("#inputReadout strong"), "Look");
  await p.selectOption("#padLayout", "xbox");
  assert.equal(await device(), "xbox");
  assert.equal(await binding("Reload").locator("kbd").textContent(), "X");
  await checkShoulders(["LB", "RB", "LT", "RT"]);
  await p.selectOption("#padLayout", "auto");
  assert.equal(await device(), "ps");
  await p.evaluate(() => {
    window.savedPad = window.pad;
    window.pad = null;
  });
  await p.waitForSelector('[data-device="generic"]');
  await p.evaluate(() => {
    window.pad = window.savedPad;
    window.pad.id = "Xbox Wireless Controller";
  });
  await input();
  assert.equal(await device(), "xbox");
  await p.click("#settings .settingsActions button");
  await input([12]);
  assert(await p.evaluate(() => document.activeElement !== document.body));
  await input();
  const deployed = await input([9]);
  assert(deployed.active);
  // Incoming fire intentionally interrupts an inspection. Isolate input.
  await p.evaluate(() => window.quiet());
  await input();
  // The draw is driven by simulation time, which clamps long GPU frames.
  await p.waitForFunction(() => window.state().elapsed > 0.56, null, {
    timeout: 15000,
  });
  const bench = await input([12]);
  assert(bench.field);
  const activePart =
    '#fieldKit.usingPad .kitCard.selected button[aria-pressed="true"]';
  await input();
  await ring(activePart);
  assert.equal((await input([15])).build, 1);
  await input();
  await input([13]);
  await input();
  await ring(activePart);
  assert.equal(
    await p
      .locator(activePart)
      .evaluate((el) => el.closest(".kitCard").dataset.slot),
    "1",
  );
  const changing = await input([15, 7], [0, -0.5, 0.6, 0]);
  assert.equal(changing.build, 4);
  assert(changing.elapsed > bench.elapsed);
  assert.equal(changing.yaw, bench.yaw);
  assert(!changing.fire);
  await input();
  assert.equal((await input([3])).build, 0);
  await input();
  assert(!(await input([0])).field);
  await input();
  await p.waitForFunction(() => window.state().elapsed > 1, null, {
    timeout: 3000,
  });
  await input([13]);
  await input();
  await p.waitForFunction(() => window.state().inspect > 0.1, null, {
    timeout: 3500,
  });
  const moving = await input([], [0, -0.7, 0.6, 0]);
  assert(moving.stick > 0 && moving.stick < 1 && moving.yaw !== deployed.yaw);
  await p.waitForTimeout(300);
  const settled = await input();
  assert.notEqual(settled.z, deployed.z);
  assert.equal(settled.inspect, 0);
  const triggers = await input([6, 7]);
  assert(triggers.fire && triggers.aim);
  assert(!(await input()).fire);
  assert((await input([8])).tab);
  await input();
  assert((await input([11])).prone);
  await input();
  await input([3]);
  await input();
  await p.waitForFunction(() => window.state().slot === 1, null, {
    timeout: 5000,
  });
  assert(!(await input([9])).active);
  await input();
  await ring("#play:focus");
  // The compact pause layout stacks Back to lobby below Resume.
  await input([13]);
  await input();
  await ring("#return:focus");
  await input([0]);
  await ring("#cancelExit:focus");
  await input();
  await input([1]);
  await ring("#return:focus");
  await input();
  assert((await input([9])).active);
  await input([6]);
  await p.evaluate(() => (window.pad = null));
  await p.waitForFunction(() => !window.state().active, null, {
    timeout: 5000,
  });
  console.log(
    "Gamepad menu, deploy, inspect, movement, look, triggers, map, prone, swap, pause, resume and disconnect passed.",
  );
} finally {
  await browser.close();
  await server.close();
}
