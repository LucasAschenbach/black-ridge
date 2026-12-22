// Close-ups of the real lobby skins. Measure in mm relative to the exported
// fore-end and trigger handles, independent of the portrait lens and crop.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";

function capture() {
  const lens = new T.PerspectiveCamera(18, innerWidth / innerHeight, 0.01, 8);
  const v = new T.Vector3(),
    eye = new T.Vector3();
  window.readContact = (id, angle, n = 0) => {
    const { root, animate } = actors[id];
    actors.forEach((op, i) => (op.root.visible = i === id));
    const art = roster[id].art;
    const prop = root.getObjectByName("Gun_" + art);
    const rig = viewAssets(art).rig;
    root.rotation.y = [0.12, 0.23, 0.08, 0.16][id];
    rim.color.set(roster[id].accent);
    for (let j = 0; j < n; j++) animate(1 / 30);
    root.updateMatrixWorld(true);
    const centre = eye.set(0, 0, 0);
    const inverse = prop.matrixWorld.clone().invert();
    const pos = (n) =>
      new T.Vector3()
        .setFromMatrixPosition(n.matrixWorld)
        .applyMatrix4(inverse);
    const result = { art };
    for (const side of ["Left", "Right"]) {
      const key = "mixamorig" + side;
      const hand = root.getObjectByName(key + "Hand");
      const grip = rig.getObjectByName("Grip" + side[0]).position;
      const offset = (p) =>
        p
          .sub(grip)
          .multiplyScalar(prop.scale.x * 1000)
          .toArray()
          .map(Math.round);
      centre.add(v.copy(grip).applyMatrix4(prop.matrixWorld));
      const palm = {};
      for (const label of ["Arm", "ForeArm", "Hand"])
        palm[label] = offset(pos(root.getObjectByName(key + label)));
      for (const name of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
        const joints = [];
        let bone = root.getObjectByName(key + "Hand" + name + "1");
        while (bone) {
          joints.push(offset(pos(bone)));
          bone = bone.children[0];
        }
        palm[name] = joints;
      }
      result[side] = palm;
    }
    centre.multiplyScalar(0.5);
    const [az, pitch, d] = [
      [0, 0.084, 1.12],
      [-0.65, 0.16, 0.99],
      [0.95, 0.11, 1.13],
      [0.28, 0.97, 1],
    ][angle];
    lens.position
      .set(
        Math.sin(az) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(az) * Math.cos(pitch),
      )
      .multiplyScalar(d)
      .add(centre);
    lens.lookAt(centre);
    lens.updateProjectionMatrix();
    renderer.clear();
    renderer.render(stage, lens);
    return result;
  };
}
const out = process.argv[2] || "previews/carry";
mkdirSync(out, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", port: 5267, hmr: false, watch: null },
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1250, height: 574 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.stack.slice(0, 392));
  });
  await page.route(
    (u) => u.pathname === "/src/ui/lobby.js",
    async (route) => {
      const response = await route.fetch();
      const patch = (await response.text()).replace(
        "let lookX =",
        `(${capture.toString()})();let lookX =`,
      );
      await route.fulfill({ response, body: patch });
    },
  );
  await page.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()).replaceAll(
          "requestAnimationFrame(frame);",
          "",
        ),
      });
    },
  );
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#play:enabled", { timeout: 55000 });
  await page.evaluate(() => {
    document.getElementById("hud").hidden = true;
    document.getElementById("replayNotice").hidden = true;
  });
  const data = [];
  for (let i = 0; i < 4; i++) {
    for (let view = 0; view < +(process.env.VIEWS || 3); view++) {
      const result = await page.evaluate(
        ([i, v]) => window.readContact(i, v, v ? 0 : 30),
        [i, view],
      );
      if (!view) data.push(result);
      await page.screenshot({
        path: out + "/" + result.art + "-" + view + ".jpg",
        quality: 96,
      });
    }
  }
  writeFileSync(out + "/grips.json", JSON.stringify(data, null, 2));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
