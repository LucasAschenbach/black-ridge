// Local diagnostic. No GPU readbacks or WebGPU dependency in the game.
// Run with Vite serving this checkout. See docs/frame-profile.md for modes.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const output = resolve(process.env.OUTPUT ?? "previews/engine-profile");
const dense = process.argv.includes("--dense");
const clusters = dense || process.argv.includes("--clusters");
const memory = process.argv.includes("--memory");
const presets = process.argv.includes("--presets");
// Cold-start this pack. Selecting the option after deployment would leave
// the original textures, terrain and shadow atlas resident.
const mobile = process.argv.includes("--mobile");
const light = process.argv.includes("--light");
assert(!light || mobile, "Use --mobile with --light");
const performancePreset = process.argv.includes("--performance");
assert(!mobile || !performancePreset, "Choose one startup preset");
const startup = mobile ? "mobile" : performancePreset ? "0.75" : "1.45";
const rays = process.argv.includes("--rays");
assert(
  [rays, memory, clusters, presets, light].filter(Boolean).length <= 1,
  "Run one diagnostic at a time",
);
const modes = (
  process.env.MODES ||
  (rays
    ? "group"
    : clusters
      ? "yard,door,freight"
      : "yard,freight,door,turbine,group,scope")
).split(",");
const width = Number(process.env.WIDTH || 1920),
  height = Number(process.env.HEIGHT || (presets ? 1080 : 960));
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
try {
  mkdirSync(output, { recursive: true });
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: Number(process.env.DPR || (presets ? 1 : 2)),
  });
  if (memory) await p.addInitScript(trackMaps);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 600));
  });
  await p.addInitScript((quality) => {
    localStorage.setItem("blackridge.quality", quality);
    let seed = 30211;
    Math.random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    localStorage.setItem(
      "ridge.recording.v1",
      JSON.stringify({ enabled: false, online: false }),
    );
  }, startup);
  await p.routeWebSocket(/.*/, () => {});
  if (rays) {
    // Keep an independent reference to exactly those raycasts replaced
    // by the game. Cosmetic parts that deliberately ignore shots stay off.
    await p.route(
      (u) => u.pathname === "/src/render/shot-trace.js",
      async (route) => {
        const response = await route.fetch();
        const source = await response.text();
        const hook = "if (instances) traceInstances(mesh, table);";
        assert(source.includes(hook), "Expected the local shot index");
        await route.fulfill({
          response,
          body: source.replace(
            hook,
            `(window.originalTrace ??= new WeakMap()).set(mesh, mesh.raycast);\n${hook}`,
          ),
        });
      },
    );
  }
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      const source = (await response.text()).replaceAll(
        "requestAnimationFrame(frame);",
        "",
      );
      await route.fulfill({
        response,
        body: source + "\n(" + install.toString() + ")();",
      });
    },
  );
  await p.goto(process.env.GAME_URL || "http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled", { timeout: 90000 });
  const device = await p.evaluate(
    ([enabled, adaptive, quality]) => window.startStudy(enabled, adaptive, quality),
    [clusters, process.argv.includes("--adaptive"), startup],
  );
  console.log(device);
  const results = { device, scenes: {} };
  // Compare identical cameras at the preset defaults and at a common
  // fixed size. Warm up each path again after resizing the render targets.
  const cases = !presets ? [[""]] : mobile
    ? [
        ["mobile", "mobile", "auto"],
        ["mobile-540", "mobile", "540"],
        ["mobile-720", "mobile", "720"],
      ]
    : [
        ["high", "1.45", "auto"],
        ["balanced", "1", "auto"],
        ["performance", "0.75", "auto"],
        ["performance-540", "0.75", "540"],
        ["performance-720", "0.75", "720"],
        ["balanced-720", "1", "720"],
        ["high-720", "1.45", "720"],
      ];
  for (const [label, quality, resolution] of cases) {
    if (presets)
      await p.evaluate(
        ([q, r]) => {
          document.querySelector("#quality").value = q;
          const size = document.querySelector("#resolution");
          size.value = r;
          size.dispatchEvent(new Event("input"));
        },
        [quality, resolution],
      );
    for (const mode of modes) {
      const name = label ? label + "-" + mode : mode;
      const value = await p.evaluate(
        (args) => window.renderStudy(...args),
        [
          mode,
          dense,
          memory || rays ? 0 : Number(process.env.N ?? 5),
          Number(process.env.FRAMES ?? 18),
          rays,
          light,
        ],
      );
      for (const key of ["frame", "geometry", "unlit"]) {
        if (!value[key]) continue;
        writeFileSync(
          resolve(output, name + "-" + key + ".png"),
          Buffer.from(value[key], "base64"),
        );
        delete value[key];
      }
      results.scenes[name] = value;
      if (memory) {
        const session = await p.context().newCDPSession(p);
        try {
          await session.send("HeapProfiler.collectGarbage");
          await session.send("HeapProfiler.collectGarbage");
          value.heap = await session.send("Runtime.getHeapUsage");
          value.mapRequests = await p.evaluate(() => window.mapRequests);
        } finally {
          await session.detach();
        }
      }
      console.log(name, value);
      writeFileSync(
        resolve(output, "study.json"),
        JSON.stringify(results, null, 2),
      );
      assert.deepEqual(errors, []);
    }
  }
} finally {
  await browser.close();
}

// Count WebGL storage requests by format and mip layout without retaining
// the texture objects. This is cumulative, so compare matching camera orders.
// Only report the 2D unsigned-byte formats used for material maps. Neither
// these counts nor Chrome's JS heap describe physical device residency.
function trackMaps() {
  const gl = WebGL2RenderingContext.prototype;
  const allocate = gl.texStorage2D;
  const table = new Map([
    [gl.RGBA8, ["RGBA8", 4]],
    [gl.SRGB8_ALPHA8, ["SRGB8_ALPHA8", 4]],
    [gl.RG8, ["RG8", 2]],
    [gl.R8, ["R8", 1]],
  ]);
  const groups = (window.mapRequests = {});
  gl.texStorage2D = function (target, levels, format, w, h) {
    allocate.call(this, target, levels, format, w, h);
    if (target !== gl.TEXTURE_2D || !table.has(format)) return;
    const [label, channels] = table.get(format);
    // WebGL converts the level count to GLsizei. Three can pass a
    // fractional log2 for non-power-of-two source images.
    levels = Math.trunc(levels);
    const key = label + " " + w + "x" + h + " mips=" + levels;
    const slot = (groups[key] ??= { count: 0, bytes: 0 });
    slot.count++;
    for (let i = 0; i < levels; i++)
      slot.bytes += channels * Math.max(1, w >> i) * Math.max(1, h >> i);
  };
}

// Appended inside the local main module so this uses the actual render loop,
// geometry selection and weapon rigs with a deterministic clock.
function install() {
  const gl = renderer.getContext();
  const scratch = new Uint8Array(4);
  const sync = () =>
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, scratch);
  const png = () => gl.canvas.toDataURL("image/png").split(",")[1];
  let measure;
  window.startStudy = async (enabled, adaptive, quality) => {
    $("replayNotice").hidden = true;
    $("play").click();
    $("hud").style.display = "none";
    $("quality").value = quality;
    $("resolution").value = adaptive ? "adaptive" : "auto";
    resize();
    cast.visible = true;
    inLobby = active = pausedFrame = false;
    localCaster.root.visible = localCaster.shadow.visible = false;
    renderer.info.autoReset = false;
    const gpu = gl.getExtension("WEBGL_debug_renderer_info");
    if (enabled)
      measure = await (await import("/tools/cluster-study.mjs")).clusterStudy();
    return {
      quality: $("quality").selectedOptions[0].textContent,
      resolution: $("resolution").value,
      width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight,
      gpu: gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : "unknown",
      adapter: measure?.adapter,
    };
  };
  const views = {
    yard: [0, 19, 0, -0.045],
    freight: [-13.37, 8.45, -0.099, 0.129],
    door: [-12.1, -0.38, 3.189, 0.071],
    turbine: [17.32, -5.75, -3.02, -0.18],
    scope: [0, 19, 0, -0.047],
    scopeHall: [-13.37, 8.45, -0.099, 0.129],
    group: [0, 19, 0, -0.075],
    scan: [-4.9, 12.72, 0.26, -0.723],
  };
  window.renderStudy = async (mode, dense, batches, n, rays, light) => {
    // Compare all three AR–7 sights against the same lineup and motion.
    const sight = ["irons", "holo", "prism"].indexOf(mode);
    const marksman = mode === "scope" || mode === "scopeHall";
    const scoped = marksman || mode === "prism";
    const aimed = marksman || sight >= 0;
    setOperator(marksman ? 2 : sight >= 0 ? 0 : 1);
    resetLoadout(0);
    if (sight > 0) {
      weapon = fitKit(weapon, sight * 9);
      model.fit(weapon.fittings);
    }
    lastShot = -1;
    last = 1175;
    elapsed = 0;
    const [x, z, a, b] = sight >= 0 ? views.scope : views[mode];
    motion.reset(x, z);
    pos.set(x, 1.65, z);
    yaw = lastYaw = a;
    pitch = b;
    room = hallAt(x, z);
    updateZone(room);
    zoom = +aimed;
    loading = kick = cool = recovery = 0;
    aim = aimed;
    fire = false;
    hp = operator.hp;
    ammo = weapon.mag;
    const lineup =
      mode === "freight" || mode === "door"
        ? [
            [-13, 3],
            [-14, 1],
            [-13, 6.1],
            [-10, 7],
          ]
        : mode === "turbine"
          ? [
              [14.8, -3.4],
              [15.1, -1.6],
              [13, -7],
              [17, -10],
            ]
          : mode === "group" || aimed
            ? [
                [-2.8, 14.4],
                [2.5, 12.3],
                [0.08, 9.25],
                [-1.2, 6.45],
                [3.3, 1.8],
                [-4.7, 2],
                [-8.75, 4.5],
                [10.5, 4],
              ]
            : [];
    for (const f of pool) {
      const i = f.idx,
        op = i % 4;
      const [px, pz] = lineup[i] ?? [f.x, f.z];
      f.root.visible = f.shadow.visible = f.body.visible = true;
      f.hp = 100;
      f.spark.clear();
      remoteKit(f, kits[op].art, 0, op);
      f.root.position.set(px, 0, pz);
      f.root.rotation.set(0, Math.atan2(x - px, z - pz), 0);
      f.rig.position.y = slabHeight(px, pz);
      f.shadow.position.set(px, f.rig.position.y, pz);
      f.animate(0);
      for (let j = 0; j < 32; j++)
        f.animate(1 / 60, 0, 0, 0, false, 0, 0, true, 0, 0, +(i === 3), 0);
    }
    for (let i = 0; i < 36; i++) frame(last + 1000 / 60);
    if (mode === "scan") {
      // The first synchronous frames only initiate the on-demand request.
      // A resident fallback would make this comparison misleading.
      const deadline = performance.now() + 15000;
      let ready = false;
      while (!ready) {
        if (performance.now() > deadline)
          throw Error("Close surface unavailable");
        await new Promise(requestAnimationFrame);
        try {
          cull.begin(camera, 0, gl.drawingBufferHeight);
          props.traverseVisible((o) => {
            if (
              o.isInstancedMesh &&
              o.material.userData.stone &&
              o.geometry.index.count === 3 * 23822
            )
              ready = true;
          });
        } finally {
          cull.end();
        }
      }
    }
    const draws = {},
      original = renderer.renderBufferDirect;
    const study = measure?.capture();
    renderer.renderBufferDirect = function (eye, s, g, m, o, group) {
      const pass =
        eye === sun.shadow.camera
          ? "sun"
          : eye === view
            ? "weapon"
            : eye.layers.isEnabled(3)
              ? "mirror"
              : eye.isPerspectiveCamera
                ? scoped && eye.fov < camera.fov
                  ? "lens"
                  : "main"
                : m.isMeshDepthMaterial
                  ? "weaponShadow"
                  : "quad";
      const instances = o.isInstancedMesh
        ? o.count
        : g.isInstancedBufferGeometry
          ? Math.min(g.instanceCount, g._maxInstanceCount ?? Infinity)
          : 1;
      const n =
        (Math.min(
          group?.count ?? Infinity,
          g.drawRange.count,
          (g.index ?? g.attributes.position).count,
        ) /
          3) *
        instances;
      const line = (draws[pass] ??= { calls: 0, triangles: 0 });
      line.calls++;
      line.triangles += Math.round(n);
      if (m.userData.stone && g.index?.count === 3 * 23822)
        line.closeBarriers = (line.closeBarriers ?? 0) + instances;
      if (study && pass === (scoped ? "lens" : "main") && s === world) {
        let parent = o;
        while (parent.parent && parent.parent !== world) parent = parent.parent;
        if (parent !== cast) study.push(eye, g, m, o, group);
      }
      return original.call(this, eye, s, g, m, o, group);
    };
    frame(last + 1000 / 30);
    renderer.renderBufferDirect = original;
    if (mode === "scan" && !draws.main?.closeBarriers)
      throw Error("Close surface absent in the measured view");
    // Keep view-model dampers on the same zero-delta step for all three
    // images. The timed camera sweep below continues at normal speed.
    if (light) frame(last);
    const result = {
      draws,
      size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      frame: png(),
    };
    const lighting = (on) => {
      const el = $("mobileLight");
      el.value = on ? "on" : "off";
      el.dispatchEvent(new Event("input"));
    };
    if (light) {
      if (!world.userData.mobileLight) throw Error("Mobile light not enabled");
      // Same camera, poses and cloud clock, including through the glass.
      lighting(false);
      frame(last);
      result.unlit = png();
      lighting(true);
      frame(last);
      if (result.frame === result.unlit) throw Error("Light had no effect in " + mode);
      if (result.frame !== png()) throw Error("Light toggle changed the restored view in " + mode);
    }
    if (rays) {
      sync();
      const { checkShots } = await import("/tools/shot-study.mjs");
      result.shots = checkShots(
        camera,
        pool,
        impactSurfaces,
        window.originalTrace,
        traceVolley,
      );
    } else if (study) Object.assign(result, await study.compare(dense, n));
    else if (batches > 0) {
      const step = (i) => {
        yaw = a + Math.sin(i * 0.155) * 0.106;
        for (const f of pool)
          if (f.root.visible)
            f.animate(
              1 / 60,
              0,
              0,
              0,
              false,
              0,
              0,
              false,
              0,
              0,
              +(f.idx === 3),
            );
        elapsed += 1 / 60;
        frame(last + 1000 / 60);
      };
      const batch = () => {
        for (let i = -4; i < 0; i++) step(i);
        sync();
        renderer.info.reset();
        const start = performance.now();
        for (let i = 0; i < n; i++) step(i);
        sync();
        return +((performance.now() - start) / n).toFixed(3);
      };
      // Alternate order to distribute GPU clock drift. Leave reallocation
      // and the first four frames after a switch outside the timed interval.
      const ms = [], off = [];
      for (let j = 0; j <= batches; j++) {
        const time = last, start = elapsed;
        for (const on of light ? (j % 2 ? [true, false] : [false, true]) : [true]) {
          if (light) {
            lighting(on);
            last = time;
            elapsed = start;
          }
          const cost = batch();
          if (j) (on ? ms : off).push(cost);
        }
      }
      const median = (a) => {
        const sorted = a.slice().sort((x, y) => x - y);
        return 0.5 * (sorted[batches >> 1] + sorted[(batches - 1) >> 1]);
      };
      result.ms = ms;
      result.median = median(ms);
      if (light) {
        lighting(true);
        result.offMs = off;
        result.offMedian = median(off);
      }
    }
    if (gl.getError() !== 0) throw Error("WebGL error during measurement");
    return result;
  };
}
