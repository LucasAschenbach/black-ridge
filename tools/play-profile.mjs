// Live frame pacing, including simulation and browser scheduling. No GPU readback.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const mobile = process.argv.includes("--mobile");
  const width = Number(process.env.WIDTH ?? (mobile ? 844 : 1280));
  const height = Number(process.env.HEIGHT ?? (mobile ? 390 : Math.round((width * 9) / 16)));
  const deviceScaleFactor = Number(process.env.DPR ?? (mobile ? 3 : 1));
  const recordLocal = process.env.RECORD === "1";
  const scoped = process.argv.includes("--scope");
  const cap30 = process.argv.includes("--quiet") || process.argv.includes("--fps30");
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript((enabled) => {
    let seed = 30211;
    Math.random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true });
    localStorage.setItem(
      "ridge.recording.v1",
      JSON.stringify({ enabled, online: false }),
    );
  }, recordLocal);
  // The animation callback can run faster than the GPU submission cap.
  // Observe the actual draw clock in development, without a GPU readback.
  await p.route(
    (url) => url.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      const entry = "function frame(now) {";
      assert.ok(source.includes(entry), "Expected an unbundled Vite game");
      const body = source.replace(
        entry,
        `window.readPose = () => ({ zoom, shots, respawn, loading, active });
         window.profileInput = input;
         window.lastDraw = () => typeof renderTime === "number" ? renderTime : null;
         ${entry}`,
      );
      await route.fulfill({ response, body });
    },
  );
  if (cap30)
    await p.addInitScript(() => localStorage.setItem("blackridge.frameLimit", "30"));
  await p.goto(process.env.GAME_URL || "http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  const readyMs = await p.evaluate(() => Math.round(performance.now()));
  const press = async (target) => mobile ? target.tap() : target.click();
  if (mobile) {
    assert.equal(await p.inputValue("#quality"), "mobile");
    assert.equal(await p.inputValue("#frameLimit"), "30");
  }
  if (scoped) {
    await press(p.locator("#operator button").filter({ hasText: /vale/i }));
    if (mobile) await p.tap("#editRules");
    await press(p.locator("#difficulty button:first-child"));
    if (mobile) await p.tap("#editRules");
  }
  await press(p.locator('#mode [data-mode="hardpoint"]'));
  await press(p.locator("#play"));
  await p.waitForSelector("#objective:visible");
  if (mobile) await p.waitForSelector("#touchPad:visible");
  await p.waitForTimeout(1500);
  const buffer = await p.evaluate(() => {
    const canvas = document.querySelector("body > canvas");
    return [canvas.width, canvas.height];
  });
  const report = await p.evaluate(
    ({scoped,mobile}) =>
      new Promise((resolve) => {
        const times = [],
          focused = [];
        let start,
          prev,
          lastDraw,
          callbacks = 0,
          pose,
          firstShot,
          aiming = false,
          shooting = false;
        const key = (code, down) =>
          document.dispatchEvent(
            new KeyboardEvent(down ? "keydown" : "keyup", {
              code,
              bubbles: true,
            }),
          );
        // Drive the same camera path without waiting on the automation
        // transport each frame. Physical touch events run in test:mobile.
        const mouse = (button, down) => mobile
          ? window.profileInput.trigger(button ? "aim" : "fire",down)
          :
          window.dispatchEvent(
            new MouseEvent(down ? "mousedown" : "mouseup", { button }),
          );
        const look = (movementX,movementY=0) => {
          if (mobile) window.profileInput.look(movementX*.0022,movementY*.0022,"touch");
          else document.dispatchEvent(
            new MouseEvent("mousemove", {movementX,movementY,bubbles:true}),
          );
        };
        function scopeInput(t, last) {
          const phase = t % 4080;
          const aim = phase > 330 && phase < 3440;
          const fire =
            (phase > 1510 && phase < 1640) || (phase > 2630 && phase < 2760);
          if (aim !== aiming) mouse(2, aim);
          if (fire !== shooting) mouse(0, fire);
          aiming = aim;
          shooting = fire;
          if (t > 8720 && last <= 8720) key("KeyR", true);
          if (t > 8815 && last <= 8815) key("KeyR", false);
          // Sample one path at elapsed time so a slower renderer covers
          // the same mouse travel, even when it misses a display refresh.
          const x = (ms) => Math.round(166 * Math.sin(ms / 615));
          const y = (ms) => Math.round(21 * Math.cos(ms / 391));
          look(x(t)-x(last),y(t)-y(last));
        }
        function summarize(list) {
          if (!list.length) return null;
          list.sort((a, b) => a - b);
          const percentile = (q) =>
            Number(list[Math.floor(list.length * q)].toFixed(2));
          return {
            frames: list.length,
            fps: Number(
              ((list.length * 1000) / list.reduce((a, b) => a + b, 0)).toFixed(
                1,
              ),
            ),
            median: percentile(0.5),
            p95: percentile(0.95),
            p99: percentile(0.99),
            worst: Number(list.at(-1).toFixed(2)),
            over20ms: list.filter((x) => x > 20).length,
            over33ms: list.filter((x) => x > 33.5).length,
          };
        }
        function tick(now) {
          const draw = window.lastDraw?.() ?? now;
          callbacks++;
          if (start === undefined) {
            start = prev = now;
            lastDraw = draw;
            if (scoped) firstShot = window.readPose().shots;
            else key("KeyW", true);
          } else if (draw > lastDraw) {
            times.push(draw - lastDraw);
            if (
              pose?.active &&
              !pose.respawn &&
              !pose.loading &&
              pose.zoom > 0.98
            )
              focused.push(draw - lastDraw);
            lastDraw = draw;
          }
          const t = now - start,
            last = prev - start;
          prev = now;
          if (scoped) {
            pose = window.readPose();
            scopeInput(t, last);
          } else {
            if (t > 3100 && last <= 3100) key("KeyW", false);
            look(Math.round(6 * Math.cos(t / 700)));
          }
          if (t < (scoped ? 16320 : 12000)) {
            requestAnimationFrame(tick);
            return;
          }
          resolve({
            ...summarize(times),
            clockSource: window.lastDraw?.() != null ? "render" : "display",
            callbackHz: +(((callbacks - 1) * 1000) / t).toFixed(1),
            ...(scoped && {
              shots: pose.shots - firstShot,
              focused: summarize(focused),
            }),
            quality:
              document.getElementById("quality").selectedOptions[0].textContent,
            clock: document.getElementById("timer").textContent,
          });
        }
        requestAnimationFrame(tick);
      }),
    {scoped,mobile},
  );
  assert(await p.isHidden("#start"));
  if (cap30 || mobile) {
    assert.equal(report.clockSource, "render", "30 FPS profiling needs Vite");
    assert(report.frames > 0 && report.fps <= 30.5, "30 FPS cap was missed");
  }
  if (scoped) {
    assert(report.focused?.frames, "Scope did not reach full zoom");
    assert(report.shots > 0, "No shots fired");
  }
  assert.deepEqual(errors, []);
  console.log({
    width,
    height,
    deviceScaleFactor,
    buffer,
    recordLocal,
    readyMs,
    ...report,
  });
} finally {
  await browser.close();
}
