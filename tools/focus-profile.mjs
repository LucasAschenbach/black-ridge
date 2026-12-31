// Profile just the High finishing pass on a frozen frame. Read a pixel after
// every draw so the driver can't discard a fully overwritten previous draw.
// Compare paired durations (including readback) in alternating order.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

function installProbe(
  renderer,
  scene,
  camera,
  uniforms,
  aperture,
  nearBlur,
  T,
) {
  const gl = renderer.getContext(),
    active = uniforms.aimFocus.value;
  window.renderFocus = (on) => {
    uniforms.aimFocus.value = on ? active : 0;
    if (on) {
      renderer.setRenderTarget(nearBlur);
      renderer.render(aperture, camera);
      renderer.setRenderTarget(null);
    }
    renderer.clear();
    renderer.render(scene, camera);
  };
  // One line of the same target at several viewmodel depths. Measure both
  // edge width and the contrast of alternating one-pixel lines. A crossfade
  // can widen an edge while still leaving sharp lines underneath it.
  window.focusChart = () => {
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    const powers = [.8, 1.67, 1.92, 2.45, 3.06, 4.52];
    const step = w / 4;
    const chart = new Uint8Array(4 * w);
    for (let x = 0; x < w; x++) {
      const bright = x >= w / 2 ? x % 2 : x >= step;
      chart.fill(bright ? 85 : 22, 4 * x, 4 * x + 4);
    }
    const image = new T.DataTexture(chart, w, 1);
    image.magFilter = T.LinearFilter;
    image.minFilter = T.LinearMipmapLinearFilter;
    image.generateMipmaps = image.needsUpdate = true;
    const { x, y } = uniforms.weaponPower.value;
    const depth = new T.DataTexture(
      Float32Array.from(powers, (p) => (p - x) / y),
      1, powers.length, T.RedFormat, T.FloatType,
    );
    depth.needsUpdate = true;
    const overrides = { frame: image, depthMap: depth, lens: 0, shutter: 0, grainScale: 0 };
    const saved = {};
    for (const [id, value] of Object.entries(overrides)) {
      saved[id] = uniforms[id].value;
      uniforms[id].value = value;
    }
    try {
      window.renderFocus(true);
      const line = new Uint8Array(w * 4);
      return powers.map((power, i) => {
        const row = Math.floor(h * (i + .5) / powers.length);
        gl.readPixels(0, row, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, line);
        const at = (col) => line[col * 4 + 1];
        const low = at(step - 30), high = at(step + 30);
        // Interpolate the 10% and 90% points across pixel centres.
        function crossing(t) {
          const v = low + (high - low) * t;
          let j = step - 20;
          while (j < step + 20 && at(j) < v) j++;
          return j - 1 + (v - at(j - 1)) / (at(j) - at(j - 1));
        }
        const stripes = Math.abs(at(3 * step) - at(3 * step + 1));
        return {
          power,
          width: +(crossing(.9) - crossing(.1)).toFixed(2),
          contrast: +(stripes / (high - low)).toFixed(3),
        };
      });
    } finally {
      for (const id in saved) uniforms[id].value = saved[id];
      image.dispose();
      depth.dispose();
    }
  };
  // Isolate contact shading from the colour buffer. The same thin bars
  // cross the lens and its periphery. A sharp bilateral resolve applied
  // after colour defocus would give both regions identical contrast.
  window.lightChart = () => {
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    const image = new T.DataTexture(new Uint8Array([75, 75, 75, 255]), 1, 1);
    const depth = new T.DataTexture(new Uint8Array([255]), 1, 1, T.RedFormat);
    const data = new Uint8Array(w * h);
    for (let i = 0; i < data.length; i += 4) {
      data[i + 1] = 255;
      data[i + 2] = i & 4 ? 255 : 70;
    }
    const grid = new T.DataTexture(data, w / 2, h / 2);
    grid.magFilter = T.LinearFilter;
    grid.minFilter = T.LinearMipmapLinearFilter;
    grid.generateMipmaps = true;
    image.needsUpdate = depth.needsUpdate = grid.needsUpdate = true;
    const saved = {};
    for (const [id, value] of Object.entries({
      frame: image, depthMap: depth, airMap: grid,
      scopeBell: new T.Vector4(.5, .5, .23, 1), scopeBlur: 1,
      lens: 0, shutter: 0, grainScale: 0,
    })) {
      saved[id] = uniforms[id].value;
      uniforms[id].value = value;
    }
    try {
      window.renderFocus(true);
      const line = new Uint8Array(4 * w);
      gl.readPixels(0, h / 2, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, line);
      function contrast(x) {
        const samples = Array.from({ length: 32 }, (_, i) => line[(x + i) * 4 + 1]);
        return Math.max(...samples) - Math.min(...samples);
      }
      return { through: contrast(w / 2), outside: contrast(w / 8) };
    } finally {
      for (const id in saved) uniforms[id].value = saved[id];
      image.dispose();
      depth.dispose();
      grid.dispose();
    }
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
    function read() {
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return new Uint32Array(data.buffer);
    }
    function sample(on) {
      window.renderFocus(on);
      return read();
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
    // Recover the exact viewmodel silhouette, including the same barrel
    // distortion as the finishing pass. Test pixels on the *world* side
    // of the edge, near enough to the axis that far blur is zero.
    const plane = aperture.children[0];
    const mask = new T.ShaderMaterial({
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: plane.material.vertexShader,
      fragmentShader: `
        varying vec2 coord;
        uniform float lens;
        uniform sampler2D depthMap;
        void main(){
          vec2 r=coord*2.-1.;
          vec2 p=.5+.5*r*(1.-lens*.155*(1.-dot(r,r*vec2(.67,.33))));
          gl_FragColor=vec4(vec3(1.-step(.126,texture2D(depthMap,p).r)),1.);
        }`,
    });
    renderer.render(new T.Mesh(plane.geometry, mask), camera);
    const gun = read();
    mask.dispose();
    const onWeapon = (i) => (gun[i] & 255) > 127;
    let panCenter = 0,
      panOutside = 0;
    let center = 0,
      edge = 0,
      feathered = 0,
      changed = 0;
    for (let i = 0; i < w * h; i++) {
      const x = (i % w) + 0.5 - w / 2;
      const y = Math.floor(i / w) + 0.5 - h / 2;
      const rr = x * x + y * y;
      if (
        rr < (0.04 * h) ** 2 &&
        rr > (0.024 * h) ** 2 &&
        !onWeapon(i) &&
        (onWeapon(i - 1) ||
          onWeapon(i + 1) ||
          onWeapon(i - w) ||
          onWeapon(i + w))
      ) {
        edge++;
        if (a[i] !== b[i]) feathered++;
      }
      if (pan[i] !== b[i]) {
        if (rr < (0.017 * h) ** 2) panCenter++;
        else panOutside++;
      }
      if (a[i] === b[i]) continue;
      changed++;
      if (rr < (0.005 * h) ** 2) center++;
    }
    return {
      width: w,
      height: h,
      aim: active,
      center,
      edge,
      feathered,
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
        "(" +
        installProbe.toString() +
        ")(renderer,scene,camera,uniforms,aperture,nearBlur,T);";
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
    assert(
      row.edge > 12 && row.feathered > 0.75 * row.edge,
      JSON.stringify(row),
    );
    assert.equal(row.panCenter, 0, "blur in reticle during fast pan");
    assert(row.panOutside > width * height * 0.01);
    assert(row.changed > width * height * 0.01);
    const chart = await page.evaluate(() => window.focusChart());
    console.table(chart);
    const light = await page.evaluate(() => window.lightChart());
    console.log("Lighting contrast", light);
    assert(light.through > 20, "lost contact detail in the scope");
    assert(light.outside < 3, "sharp lighting behind peripheral blur");
    assert(chart[0].contrast > .8, "blur in a focused pattern");
    for (let i = 1; i < chart.length; i++) {
      assert(chart[i].width > chart[i - 1].width, "focus falloff must be progressive");
      if (chart[i].power >= 2.45) {
        assert(chart[i].contrast < .08, "sharp image underneath rear sight blur");
      }
    }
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
