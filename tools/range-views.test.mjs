// Render the live range, driving the same shortcuts and workshop as a player.
import { createServer } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const server = await createServer({
  server: { host: "127.0.0.1", port: 5269, hmr: false, watch: null },
  logLevel: "error",
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  const p = await browser.newPage({ viewport: { width: 1100, height: 620 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" || /GL_INVALID|feedback loop/i.test(m.text()))
      errors.push(m.text().slice(-600));
  });
  await p.addInitScript(() => {
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true });
    localStorage.setItem("blackridge.resolution", "native");
  });
  await p.route(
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
        window.rangeFrame=(n)=>{
          for(let i=0;i<n;i++) frame(last+1000/30);
          const gl=renderer.getContext();
          const pixels=new Uint8Array(64*64*4);
          gl.readPixels((gl.drawingBufferWidth-64)>>1,(gl.drawingBufferHeight-64)>>1,
            64,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
          const colors=new Set(new Uint32Array(pixels.buffer));
          const banner=$("viewReadout");
          return {
            id:$("renderView").value, banner:banner.hidden?"":banner.textContent,
            inspecting:$("inGame").classList.contains("inspecting"),
            range:!!trial?.range, active, rendered:renderTime===last, gl:gl.getError(),
            clean:!world.overrideMaterial && !hands.overrideMaterial &&
              !renderer.getRenderTarget() && !camera.userData.detailHeight,
            colors:colors.size, centre:pixels.slice(0,4).join(),
            through:hands.getObjectByName("Ocular lens")?.material.allowOverride===false,
            metric:!$("frameStats").hidden,
          };
        };
      `,
      });
    },
  );
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  const press = (code) => p.keyboard.press(code);
  const bracket = (key, code, ctrlKey = false) =>
    p.dispatchEvent("#inGame", "keydown", { key, code, altKey: true, ctrlKey });
  const quality = (value) => p.selectOption("#quality", value, { force: true });
  const check = async (id, steps = 2, inspecting = id !== "lit") => {
    const row = await p.evaluate((n) => window.rangeFrame(n), steps);
    assert.deepEqual(errors, []);
    assert.equal(row.id, id);
    assert.equal(row.gl, 0);
    assert(row.clean && row.active && row.rendered, JSON.stringify(row));
    assert.equal(row.inspecting, inspecting);
    assert.equal(!!row.banner, inspecting);
    return row;
  };
  await press("F2");
  const selection = () => p.inputValue("#renderView");
  await press("ArrowRight");
  assert.equal(await selection(), "triangles");
  await p.click("#nextView");
  assert.equal(await selection(), "lod");
  await p.click("#prevView");
  assert.equal(await selection(), "triangles");
  await p.focus("#renderView");
  await press("ArrowLeft");
  assert.equal(await selection(), "lit");
  await press("BracketLeft");
  assert.equal(await selection(), "air");
  await p.locator('#workFields input[type="range"]').first().focus();
  await press("ArrowRight");
  assert.equal(await selection(), "air", "leave tuning controls alone");
  await p.click('[data-kit="2"]');
  await p.selectOption("#renderView", "triangles");
  await p.click("#testEdit");
  await p.mouse.down({ button: "right" });
  const first = await check("triangles", 32);
  assert(first.range && first.metric && first.through);
  // Brackets typed with Option or AltGr need not be on the US keys.
  await bracket("]", "Digit6");
  await check("lod");
  await bracket("[", "Digit8", true);
  await check("triangles");
  await press("ArrowLeft");
  await check("lit");
  await press("ArrowRight");
  await check("triangles");
  // Counts are throttled in real time. Toggle once to force a fresh sample.
  await press("F4");
  await check("lit");
  await press("F4");
  const scoped = await check("triangles");
  assert.match(scoped.banner, /World ½ .*Lens .*Weapon/);
  assert(scoped.colors > 20);
  await press("F3");
  await press("h");
  const hidden = await check("triangles");
  assert(!hidden.metric);
  assert.doesNotMatch(hidden.banner, /Lens|Weapon/);
  await press("h");
  assert.match((await check("triangles")).banner, /Lens .*Weapon/);
  const frames = new Set([scoped.centre]);
  for (const id of [
    "lod",
    "normals",
    "overdraw",
    "depth",
    "focus",
    "ao",
    "air",
    "lit",
  ]) {
    await press("BracketRight");
    const row = await check(id);
    frames.add(row.centre);
    console.log(id, row.centre, row.colors);
  }
  assert(frames.size >= 7, "the inspector must change the rendered pixels");
  await p.mouse.up({ button: "right" });
  await press("BracketLeft");
  await check("air", 18);
  await press("b");
  await check("air", 16, false);
  await press("b");
  await check("air", 18);
  for (const value of ["1", "0.75", "mobile"]) {
    await quality(value);
    await check("lit");
    assert.equal(await p.locator("#renderView option:disabled").count(), 3);
    await press("ArrowLeft");
    await check("depth");
    await press("BracketRight");
    await check("lit");
  }
  await quality("1.45");
  await press("F4");
  await check("depth");
  await press("F2");
  await p.selectOption("#workMode", "1");
  await p.click("#restartEdit");
  await press("F4");
  assert(!(await check("lit", 10)).range);
  await press("F2");
  assert(await p.isHidden("#rangeInspector"));
  await p.click("#exitTools");
  await p.click("#play");
  await press("F4");
  assert(!(await check("lit", 8)).range);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
