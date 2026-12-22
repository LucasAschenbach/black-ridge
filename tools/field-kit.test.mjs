// Exercise the live overlay in the shipping rendering path. Set STUDY to a
// directory for matched card / ADS captures of all six weapon families.
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { filmTools } from "./animation-film.mjs";
const out = process.env.STUDY;
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", port: 5266, hmr: false, watch: null },
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 810 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.stack.slice(0, 498));
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text().slice(-300));
    }
  });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true }),
  );
  await page.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body:
          (await response.text()).replaceAll(
            "requestAnimationFrame(frame);",
            "",
          ) +
          `
    (${filmTools.toString()})();
    window.advanceTest=(n=1)=>{
      for(let j=0;j<n;j++)frame(last+1000/30);
      return {elapsed,yaw,pitch,z:pos.z,ammo,aim,fire,slot,fittings:weapon.fittings??0,active,kit:fittings.active,overrun:fittings.overrun,gl:renderer.getContext().getError(),cant:model.cant,lag:[model.lag.yaw,model.lag.pitch],inspect:model.inspectionPhase};
    };
    window.useKit=(k)=>{
      $("replayNotice").hidden=true;
      for(const f of foes)f.hp=0;
      window.holdKit(k);
      motion.reset(-1.85,20.8);pos.set(-1.85,1.65,20.8);yaw=lastYaw=-.47;pitch=.025;
      zoom=loading=cool=kick=recovery=0;
      ammo=weapon.mag;aim=fire=false;
      return window.advanceTest(12);
    };
  `,
      });
    },
  );
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#play:enabled", { timeout: 45000 });
  await page.evaluate(
    () => (document.getElementById("replayNotice").hidden = true),
  );
  await page.click("#play");
  const step = async (n) => page.evaluate((n) => window.advanceTest(n), n);
  const use = async (k) => page.evaluate((k) => window.useKit(k), k);
  const key = async (code) => page.keyboard.press(code);
  const checkCards = async (name) => {
    const overflow = await page.locator(".kitCard").evaluateAll((cards) => {
      const failures = [];
      for (const card of cards) {
        const bounds = card.getBoundingClientRect();
        for (const item of card.querySelectorAll(".kitLabel span,button,.kitTrade > *")) {
          const r = item.getBoundingClientRect();
          if (r.right > Math.min(innerWidth, bounds.right) + 1 ||
              r.left < Math.max(0, bounds.left) - 1 ||
              r.bottom > Math.min(innerHeight, bounds.bottom) + 1 ||
              r.top < Math.max(0, bounds.top) - 1)
            failures.push([innerWidth, card.dataset.slot, item.textContent, r.width]);
        }
      }
      return failures;
    });
    assert.deepEqual(overflow, [], name + " attachment overflow " + JSON.stringify(overflow));
  };
  const shot = async (n) => {
    assert.deepEqual(errors, []);
    if (out)
      await page.screenshot({ path: out + "/" + n + ".jpg", quality: 94 });
  };
  for (const [k, name] of [
    "rook",
    "flux",
    "vale",
    "flint",
    "kestrel",
    "onyx",
  ].entries()) {
    if (process.env.ONLY && !process.env.ONLY.includes(name)) continue;
    const before = await use(k);
    assert(before.active);
    await key("b");
    await page.waitForSelector("#fieldKit", { state: "attached" });
    await page.keyboard.down("w");
    const live = await step(6);
    await page.keyboard.up("w");
    const settled = await step(10);
    assert(live.overrun>.05 && settled.overrun<.005,"the receiver overshoots then settles");
    assert(live.kit);
    assert(live.elapsed > before.elapsed);
    assert(live.z < before.z, "movement remains live while fitting parts");
    assert.equal(live.gl, 0);
    assert.equal(
      await page.locator(".kitParts button[aria-pressed=true]").count(),
      3,
    );
    await page.evaluate(() =>
      Promise.all(
        Array.from(document.querySelectorAll(".kitParts img"), (i) =>
          i.decode(),
        ),
      ),
    );
    if (out) await shot(name + "-stock");
    for (let mode = 1; mode <= 2; mode++) {
      if (mode === 1) {
        for (const i of [1, 2, 3]) await key(String(i));
      } else {
        for (const i of [0, 1, 2])
          await page.click(
            '.kitCard[data-slot="' + i + '"] button:nth-child(3)',
          );
        await page.mouse.move(7, 7);
      }
      const selected = await step(2);
      assert.equal(selected.fittings, mode * 13);
      assert.equal(selected.ammo, before.ammo);
      assert(!selected.fire && !selected.aim);
      await checkCards(name);
      await shot(name + "-kit" + mode);
      if ((k === 4 && mode === 2) || (k === 0 && mode === 1 && out) || process.env.ALL_SIZES) {
        for (const [width, height] of [
          [1920, 962],
          [1024, 768],
          [844, 390],
          [390, 844],
        ]) {
          await page.setViewportSize({ width, height });
          await page.evaluate(
            () =>
              new Promise((request) =>
                requestAnimationFrame(() => requestAnimationFrame(request)),
              ),
          );
          await step(2);
          await checkCards(name);
          await shot(name + "-" + mode + "-" + width);
        }
        await page.setViewportSize({ width: 1440, height: 810 });
        await page.evaluate(
          () =>
            new Promise((request) =>
              requestAnimationFrame(() => requestAnimationFrame(request)),
            ),
        );
        await step(2);
      }
      if (mode === 1) await key("b");
      else await page.click(".kitDone");
      if (mode === 1) await key("i");
      const back = await step(11);
      assert(back.active && !back.kit && !back.fire);
      if (mode === 1) assert(back.inspect>0,"inspect immediately after closing the panel");
      assert.equal(back.ammo, before.ammo);
      if (out) await shot(name + "-hip" + mode);
      await page.mouse.down({ button: "right" });
      await step(20);
      const held = await step(3);
      assert(held.aim);
      if (out) await shot(name + "-aim" + mode);
      await page.evaluate(() => {
        for (let n = 0; n < 10; n++) {
          window.onmousemove({ movementX: 32, movementY: 17 });
          window.advanceTest();
        }
      });
      const turn = await step(1);
      assert(turn.cant > 0.004);
      assert(turn.lag[0]>.0006 && turn.lag[1]>.0003,"front sight trails yaw and pitch");
      if (out) await shot(name + "-bank" + mode);
      const level=await step(15);
      assert(Math.hypot(...level.lag)<.00001,"sight settles on target");
      await page.mouse.up({ button: "right" });
      await step(12);
      await key("b");
      await step(12);
    }
    await key("r");
    assert.equal((await step(1)).fittings, 0);
    await key("Escape");
    await page.evaluate(() => {
      window.onmousedown({ button: 0 });
      window.onmouseup({ button: 0 });
    });
    assert.equal((await step(3)).ammo, before.ammo, "no shot while side-on");
    const reset = await step(9);
    assert(reset.active && !reset.kit);
    assert.equal(
      reset.ammo,
      before.ammo - 1,
      "quick tap fires once as the weapon returns",
    );
    assert.equal(reset.gl, 0);
    console.log(name, "ok");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
