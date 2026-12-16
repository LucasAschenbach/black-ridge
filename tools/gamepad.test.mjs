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
    (url) => url.pathname === "/main.js",
    async (route) => {
      const res = await route.fetch();
      await route.fulfill({
        response: res,
        body:
          (await res.text()) +
          "\nwindow.state=()=>({active,yaw,z:pos.z,slot,fire,aim,prone:motion.prone,tab:keys.Tab,stick:keys.stickZ});",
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
  await input([12]);
  assert(await p.evaluate(() => document.activeElement !== document.body));
  await input();
  const deployed = await input([9]);
  assert(deployed.active);
  const moving = await input([], [0, -0.7, 0.6, 0]);
  assert(moving.stick > 0 && moving.stick < 1 && moving.yaw !== deployed.yaw);
  await p.waitForTimeout(300);
  assert.notEqual((await input()).z, deployed.z);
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
  assert((await input([9])).active);
  await input([6]);
  await p.evaluate(() => (window.pad = null));
  await p.waitForFunction(() => !window.state().active, null, {
    timeout: 5000,
  });
  console.log(
    "Gamepad menu, deploy, movement, look, triggers, map, prone, swap, pause, resume and disconnect passed.",
  );
} finally {
  await browser.close();
  await server.close();
}
