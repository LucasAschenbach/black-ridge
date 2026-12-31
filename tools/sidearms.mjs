import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 768 } });
  const errors = [];
  p.on("pageerror", (e) => {
    console.error(e);
    errors.push(e.message);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 200));
  });
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        body:
          (await response.text()) +
          `
window.qaSide={freeze(){for(const f of foes)f.delay=200},get ready(){return slot===1&&!swapTime},
  aligned(){
    const pin=hands.getObjectByName("Front insert");
    if (!pin) return false;
    pin.geometry.computeBoundingBox();
    // The top edge of the painted blade, not the centre of the paint, is zero.
    const p=pin.geometry.boundingBox.getCenter(new T.Vector3());
    p.y=pin.geometry.boundingBox.max.y;
    p.applyMatrix4(pin.matrixWorld).project(view);
    return Math.hypot(p.x*view.aspect,p.y) < .004;
  },get zoom(){return zoom},get ammo(){return ammo},get reserve(){return reserve},get loading(){return loading}};`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled");
  for (const [i, name, mag] of [
    [1, "onyx", 8],
    [2, "kite", 15],
    [3, "scout", 15],
    [4, "flint", 15],
  ]) {
    await p.click("#operator button:nth-child(" + i + ")");
    await p.click("#play");
    await p.evaluate(() => window.qaSide.freeze());
    await p.keyboard.press("2");
    await p.waitForFunction(() => window.qaSide.ready);
    const shot = async (type) =>
      p.screenshot({ path: "/tmp/" + name + type + ".jpg", quality: 91 });
    await shot("Hip");
    await p.mouse.down({ button: "right" });
    await p.waitForFunction(() => window.qaSide.zoom > 0.97);
    await shot("Zoom");
    assert(await p.isHidden("#scope"));
    await p.waitForFunction(() => window.qaSide.aligned());
    assert(await p.isHidden("#focusDot"));
    await p.mouse.up({ button: "right" });
    await p.mouse.down();
    await p.waitForTimeout(500);
    await p.mouse.up();
    assert.equal(await p.evaluate(() => window.qaSide.ammo), mag - 1);
    await p.keyboard.press("r");
    await p.waitForFunction(
      () => window.qaSide.loading > 0 && window.qaSide.loading < 1.2,
    );
    await shot("Reload");
    await p.waitForFunction(() => !window.qaSide.loading);
    assert.equal(await p.evaluate(() => window.qaSide.ammo), mag);
    assert.equal(await p.evaluate(() => window.qaSide.reserve), mag * 2 - 1);
    await p.keyboard.press("Escape");
    await p.click("#return");
    await p.click("#confirmExit");
    console.log(name, "passed");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
