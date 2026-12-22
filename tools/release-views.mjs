// Render the same player-height views from two Black Ridge source checkouts.
// node tools/release-views.mjs <older-checkout> [output-directory]
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const [, , baseline, output = "previews/release"] = process.argv;
assert(baseline, "Supply the baseline checkout");
const shots = {
  apron: [-5.62, 13.16, -0.475, 0.014],
  gate: [0, 19, -0.471, 0.212],
  south: [0, 19, 0, -0.04],
  freight: [-13.37, 8.45, -0.099, 0.129],
  reverse: [-12.1, -0.38, 3.189, 0.071],
  turbine: [17.32, -5.75, -3.02, -0.18],
  rotor: [13.8, -2.1, 0.31, 0.01],
  dispatch: [5.37, -2.36, 0.74, 0.121],
  crane: [4.53, 5.63, -2.47, -0.383],
  port: [-28.78, 18.48, -0.52, 0.11],
};
const browser = await chromium.launch({ channel: "chrome" });
const reference = new Map();
try {
  for (const [label, root] of [
    ["before", baseline],
    ["after", "."],
  ]) {
    const dir = resolve(output, label);
    mkdirSync(dir, { recursive: true });
    const server = await createServer({
      root: resolve(root),
      define: { "import.meta.env.VITE_EDITOR": JSON.stringify("false") },
      server: { host: "127.0.0.1", port: 5262, hmr: false, watch: null },
    });
    await server.listen();
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
    });
    try {
      const failures = [];
      page.on("pageerror", (e) => {
        console.error(e.message);
        failures.push(e.message);
      });
      page.on("console", (m) => {
        if (m.type() === "error") {
          console.error(m.text().slice(0, 240));
          failures.push(m.text().slice(0, 240));
        }
      });
      await page.route(
        (url) => ["/main.js", "/src/main.js"].includes(url.pathname),
        async (route) => {
          const response = await route.fetch();
          const src = (await response.text())
            .replaceAll("requestAnimationFrame(frame);", "")
            .replace("  drawVisor({", "  if (!window.cleanFrame) drawVisor({");
          await route.fulfill({
            response,
            body:
              src +
              `
          window.captureView=([x,z,a,b])=>{
            if(!window.cleanFrame){
              const notice=$("replayNotice");
              if(notice) notice.hidden=true;
              $("play").click();
              active=inLobby=false;
              $("start").style.display=$("hud").style.display="none";
              window.cleanFrame=true;
              cast.visible=false;
              for (const f of foes) f.hp=0;
              $("quality").value="1.45";
              resize();
              last=1000;
            }
            motion.reset(x,z);pos.set(x,1.65,z);yaw=lastYaw=a;pitch=b;
            room=hallAt(x,z);updateZone(room);
            for(let i=0;i<32;i++)frame(last+1000/60);
            return [renderer.getContext().getError(),camera.fov,...camera.position.toArray(),...camera.quaternion.toArray()];
          };`,
          });
        },
      );
      await page.goto(server.resolvedUrls.local[0]);
      await page.waitForSelector("#play:enabled", {
        timeout: 65000,
        state: "attached",
      });
      await page.evaluate(() =>
        document.getElementById("replayNotice")?.setAttribute("hidden", ""),
      );
      await page.click("#operator button:first-child");
      for (const [name, pose] of Object.entries(shots)) {
        const [error, ...camera] = await page.evaluate(
          (p) => window.captureView(p),
          pose,
        );
        assert.equal(error, 0);
        if (label === "before") reference.set(name, camera);
        else assert.deepEqual(camera, reference.get(name), name);
        await page.screenshot({ path: dir + "/" + name + ".jpg", quality: 96 });
        console.log(label, name, camera.slice(0, 4));
      }
      assert.deepEqual(failures, []);
    } finally {
      await page.close();
      await server.close();
    }
  }
} finally {
  await browser.close();
}
