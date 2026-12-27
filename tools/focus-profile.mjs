// Profile just the High finishing pass on a frozen frame. Read a pixel after
// every draw so the driver can't discard a fully overwritten previous draw.
// Compare paired durations (including readback) in alternating order.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

function installProbe(renderer, scene, camera, uniforms) {
  const gl = renderer.getContext(),
    active = uniforms.aimFocus.value;
  window.renderFocus = (on) => {
    uniforms.aimFocus.value = on ? active : 0;
    renderer.clear();
    renderer.render(scene, camera);
  };
  window.measureFocus = () => {
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    const pixel = new Uint8Array(4);
    function draw(on) {
      window.renderFocus(on);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
    function batch(on) {
      const t = performance.now();
      for (let j = 0; j < 16; j++) draw(on);
      return (performance.now() - t) / 16;
    }
    draw(true);
    const pairs = [];
    for (let i = 0; i < 52; i++) {
      const flip = !!(i % 2);
      const a = batch(flip),
        b = batch(!flip);
      if (i >= 2) pairs.push(flip ? a - b : b - a);
    }
    pairs.sort((a, b) => a - b);
    // Compare the same pixels on both paths. Keep the point of aim
    // unaffected even when strong detail falls under the front sight.
    function sample(on) {
      window.renderFocus(on);
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return new Uint32Array(data.buffer);
    }
    const a = sample(false),
      b = sample(true);
    // Impose a fast horizontal pan on this same frame. The combiner is
    // transparent, so the depth buffer there belongs to the moving world.
    // Check that the aiming mark stays sharp even at maximum shutter.
    const previous = uniforms.reprojection.value.clone();
    const shutter = uniforms.shutter.value;
    uniforms.reprojection.value.makeTranslation(0.17, 0, 0);
    uniforms.shutter.value = 0.85 * (1 - 0.82);
    const pan = sample(true);
    uniforms.reprojection.value.copy(previous);
    uniforms.shutter.value = shutter;
    let panCenter = 0,
      panOutside = 0;
    let center = 0,
      changed = 0;
    for (let i = 0; i < w * h; i++) {
      if (pan[i] !== b[i]) {
        const x = (i % w) + 0.5 - w / 2;
        const y = Math.floor(i / w) + 0.5 - h / 2;
        if (x * x + y * y < (0.017 * h) ** 2) panCenter++;
        else panOutside++;
      }
      if (a[i] === b[i]) continue;
      changed++;
      if (
        Math.abs((i % w) - w / 2) < h * 0.025 &&
        Math.abs(Math.floor(i / w) - h / 2) < h * 0.025
      )
        center++;
    }
    return {
      width: w,
      height: h,
      aim: active,
      center,
      changed,
      panCenter,
      panOutside,
      addedMs: +((pairs[24] + pairs[25]) / 2).toFixed(4),
      interquartile: [pairs[12], pairs[37]]
        .map((n) => n.toFixed(4))
        .join(" – "),
      error: gl.getError(),
    };
  };
}

const browser = await chromium.launch({ channel: "chrome" });
const output = process.env.STUDY;
if (output) mkdirSync(output, { recursive: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(-300));
  });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true }),
  );
  await page.route(
    (u) => u.pathname === "/src/render/cinema.js",
    async (route) => {
      const response = await route.fetch();
      const src = await response.text();
      const finish = "renderer.render(scene, camera);";
      assert(src.includes(finish));
      const hook =
        "(" + installProbe.toString() + ")(renderer,scene,camera,uniforms);";
      await route.fulfill({
        response,
        body: src.replace(finish, finish + hook),
      });
    },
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
      window.prepareAim=()=>{
        $("replayNotice").hidden=true;
        if(!active)$("play").click();
        $("hud").style.display="none";
        foes=[];
        for(const f of pool)f.root.visible=f.shadow.visible=false;
        $("quality").value="1.45";resize();
        aim=true;fire=false;
        motion.reset(-1.85,20.8);pos.set(-1.85,1.65,20.8);yaw=lastYaw=-.47;pitch=.025;
        for(let j=0;j<50;j++)frame(last+1000/60);
      };
    `,
      });
    },
  );
  await page.goto("http://127.0.0.1:5173");
  await page.waitForSelector("#play:enabled", { timeout: 60000 });
  const rows = [];
  for (const width of [1920, 1280]) {
    const height = (width * 9) / 16;
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.prepareAim());
    const row = await page.evaluate(() => window.measureFocus());
    rows.push(row);
    assert.equal(row.width, width);
    assert.equal(row.height, height);
    assert(row.aim > 0.98);
    assert.equal(row.error, 0);
    assert.equal(row.center, 0);
    assert.equal(row.panCenter, 0, "blur in reticle during fast pan");
    assert(row.panOutside > width * height * 0.01);
    assert(row.changed > width * height * 0.01);
    if (output)
      for (const on of [false, true]) {
        await page.evaluate((on) => window.renderFocus(on), on);
        await page.screenshot({
          path: output + "/focus-" + width + (on ? "-on" : "-off") + ".png",
        });
      }
  }
  console.table(rows);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
