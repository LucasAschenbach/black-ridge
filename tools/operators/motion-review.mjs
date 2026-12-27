// Capture the same camera paths with each revision of the costume or rig.
// Start npm run dev first. --film writes a silent 60 Hz H.264 review reel.
// The stills step through every intermediate animation tick as well.
import { join } from "node:path";
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import assert from "node:assert/strict";

const out = join(process.env.OPERATOR_WORK ?? "previews/operators", "motion");
const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
fs.mkdirSync(out, { recursive: true });
const proof = !process.argv.includes("--film");
const fps = 60,
  W = proof ? 960 : 1920,
  H = (W * 9) / 16;
if (!proof && spawnSync("ffmpeg", ["-version"]).status !== 0)
  throw Error("The --film option requires FFmpeg on the path.");
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({
  viewport: { width: W, height: H },
  reducedMotion: "reduce",
});
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message.slice(0, 600));
});
page.on("console", (m) => {
  if (m.type() === "error") {
    errors.push(m.text());
    console.error(m.text().slice(-800));
  }
});
const suits = ["rook", "flux", "vale", "flint", "gray"];
const lengths = [1.6, 3.6, 1.8];
const cuts = [];
let f = 0,
  encoder;
try {
  await page.goto(
    base + "/tools/operators/view.html?op=rook&pose=neutral&view=front",
    { waitUntil: "domcontentloaded" },
  );
  await page.waitForFunction(() => window.viewer, null, { timeout: 90000 });
  await page.evaluate(
    async ({ W, H, fps, lengths }) => {
      const { T, renderer, scene, camera, turntable, mark, pose, advance } =
        viewer;
      viewer.stop();
      viewer.settle(0);
      camera.clearViewOffset();
      camera.aspect = W / H;
      await Promise.all([
        document.fonts.load("36px Vector"),
        document.fonts.load("24px Ridge"),
      ]);
      renderer.setSize(W, H, false);
      const frame = document.createElement("canvas");
      frame.width = W;
      frame.height = H;
      const g = frame.getContext("2d");
      g.scale(W / 1920, W / 1920);
      const sequence = ["Neutral", "Shouldering", "Ready"];

      const lerp = T.MathUtils.lerp;
      let last = 0;
      window.shot = (i, source, k) => {
        const stance = ["neutral", "raise", "hold"][source];
        turntable.rotation.y = 0;
        turntable.updateMatrixWorld(true);
        if (k === 0) {
          mark("pose", stance);
          pose();
          last = 0;
        }
        for (; last < k; last++) advance(1 / fps);
        const u = k / (Math.round(lengths[source] * fps) - 1);
        const e = 0.6 * u + 0.4 * u * u * (3 - 2 * u);
        // Alternate the side of the raise. Return along the opposite
        // shoulder, keeping the armhole and harness in view.
        const side = i % 2 === 0 ? 1 : -1;
        let az,
          span,
          eye = 0.05,
          y = 1.365,
          x = 0,
          z = 0.07;
        if (source === 0) {
          az = side * lerp(-0.12, 0.52, e);
          span = lerp(1.37, 1.2, e);
          y = lerp(1.322, 1.393, e);
          eye = 0.035;
        } else if (source === 1) {
          az = side * lerp(1.23, 2.77, e);
          span = lerp(0.946, 0.775, e);
          y = lerp(1.365, 1.327, e);
          x = side * lerp(0.164, 0.052, e);
          z = 0.179;
          eye = lerp(0.005, 0.15, e);
        } else {
          az = -side * lerp(2.42, 1.48, e);
          span = lerp(0.782, 1.042, e);
          y = lerp(1.308, 1.434, e);
          x = -side * lerp(-0.076, 0.156, e);
          z = 0.215;
          eye = 0.028;
        }
        turntable.rotation.y = az;
        camera.position.set(
          x,
          y + eye,
          z + span / (2 * Math.tan((camera.fov * Math.PI) / 360)),
        );
        camera.lookAt(x, y, z);
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
        if (renderer.getContext().getError()) throw Error("WebGL error");
        g.drawImage(renderer.domElement, 0, 0, 1920, 1080);
        g.save();
        g.shadowColor = "rgba(0,0,0,.88)";
        g.shadowBlur = (14 * W) / 1920;
        g.font = "42px Vector";
        g.fillStyle = "#fffcf4";
        g.fillText(
          document.getElementById("name").textContent.toUpperCase(),
          60,
          86,
        );
        g.font = "28px Ridge";
        g.fillStyle = "#d3d4d2";
        g.fillText(document.getElementById("role").textContent, 62, 128);
        g.fillStyle = "#ff9a49";
        g.fillRect(62, 151, 35, 3);
        g.font = "25px Ridge";
        g.fillStyle = "#eeeee9";
        g.fillText(sequence[source].toUpperCase(), 61, 195);
        g.restore();
        return frame.toDataURL("image/jpeg", 0.965).split(",")[1];
      };
    },
    { W, H, fps, lengths },
  );
  if (!proof) {
    encoder = spawn(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-y",
        "-f",
        "image2pipe",
        "-framerate",
        fps + "",
        "-vcodec",
        "mjpeg",
        "-i",
        "-",
        "-pix_fmt",
        "yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "17",
        "-movflags",
        "+faststart",
        join(out, "operator-motion.mp4"),
      ],
      { stdio: ["pipe", "ignore", "inherit"] },
    );
  }
  for (const [i, suit] of suits.entries()) {
    await page.evaluate((i) => {
      viewer.turntable.rotation.y = 0;
      viewer.pick(i);
    }, i);
    await page.waitForFunction((i) => viewer.fine?.op === i, i, {
      timeout: 45000,
    });
    for (let j = 0; j < lengths.length; j++) {
      const n = Math.round(lengths[j] * fps);
      const frames = proof
        ? j === 1
          ? [
              0,
              Math.round(0.8 * fps),
              Math.round(1.36 * fps),
              Math.round(2.2 * fps),
              n - 1,
            ]
          : [0, n - 1]
        : Array.from({ length: n }, (_, k) => k);
      cuts.push([suit, j, f]);
      for (const k of frames) {
        const data = Buffer.from(
          await page.evaluate((a) => window.shot(...a), [i, j, k]),
          "base64",
        );
        if (proof) {
          const number = String(k).padStart(3, "0");
          fs.writeFileSync(join(out, `${suit}-${j}-${number}.jpg`), data);
        } else if (!encoder.stdin.write(data))
          await once(encoder.stdin, "drain");
        f++;
      }
      console.log(suit, j, f);
    }
  }
  assert.deepEqual(errors, []);
  if (!proof)
    fs.writeFileSync(
      join(out, "cuts.json"),
      JSON.stringify({ fps, cuts }, null, 2),
    );
} finally {
  if (encoder) encoder.stdin.end();
  await browser.close();
  if (encoder)
    assert.equal(encoder.exitCode ?? (await once(encoder, "exit"))[0], 0);
}
console.log(out);
