// Bake static, supersampled indoor and exterior radiance. Run after the
// three irradiance volumes have been updated. Chrome, WebGL2 and ffmpeg.
// node tools/reflection-bake.mjs [output directory]
import { chromium } from "playwright";
import { createServer } from "vite";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { probeLayout, stations, factor, stops } from "../src/render/probe-atlas.js";

const output = process.argv[2] || "public/ridge";
mkdirSync(output, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", port: 5274, hmr: false, watch: null },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1200, height: 720 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.addInitScript(() => {
    let seed = 3187;
    Math.random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  });
  await page.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      const source = (await response.text())
        .replaceAll("requestAnimationFrame(frame);", "")
        .replace("loadReflections()", "null")
        .replace(
          "captureHall(renderer, world, reflections);",
          "window.field={T,renderer,rooms:captureHall(renderer,world,null,2)};",
        );
      if (!source.includes("window.field="))
        throw Error("Missing cube camera hook");
      await route.fulfill({ response, body: source });
    },
  );
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(
    () => window.field && !document.querySelector("#boot"),
    null,
    { timeout: 120000 },
  );
  for (const [name, [, , , resolution]] of Object.entries(stations)) {
    const layout = probeLayout(resolution);
    const { width, height } = layout;
    const pixels = Buffer.alloc(width * height * 3);
    for (let i = 0; i < 6; i++) {
      const data = await page.evaluate(
        ({ name, i, layout, stops, factor }) => {
          const { T, renderer, rooms } = window.field;
          const target = rooms[name];
          if (target.texture.type !== T.HalfFloatType)
            throw Error("Floating-point capture is required");
          let size = target.width;
          const src = new Uint16Array(size * size * 4);
          renderer.readRenderTargetPixels(target, 0, 0, size, size, src, i);
          if (renderer.getContext().getError())
            throw Error("WebGL readback failed");
          const values = new Float32Array(size * size * 3);
          for (let k = 0; k < values.length; k++) {
            const sample = T.DataUtils.fromHalfFloat(
              src[k + Math.floor(k / 3)],
            );
            if (!Number.isFinite(sample)) throw Error("Nonfinite radiance");
            values[k] = Math.max(0, sample);
          }
          // Box filter in linear light, from the 2x capture to mip zero and
          // down to the coarsest level. Only then quantize to log radiance.
          return layout.layers.map(({ size: w }) => {
            if (size !== 2 * w) throw Error("Bad cube size");
            const rgb = new Uint8Array(w * w * 3);
            let out = 0;
            for (let y = 0; y < w; y++)
              for (let x = 0; x < w; x++) {
                const start = 6 * (y * size + x);
                for (let c = 0; c < 3; c++) {
                  const a = start + c,
                    b = a + size * 3;
                  const level =
                    (values[a] + values[a + 3] + values[b] + values[b + 3]) *
                    0.25;
                  values[out] = level;
                  rgb[out++] = Math.min(
                    255,
                    Math.round((255 * Math.log2(1 + level * factor)) / stops),
                  );
                }
              }
            size = w;
            let b = "";
            for (let j = 0; j < rgb.length; j += 8192)
              b += String.fromCharCode(...rgb.subarray(j, j + 8192));
            return btoa(b);
          });
        },
        { name, i, layout, factor, stops },
      );
      layout.layers.forEach(({ size, faces }, level) => {
        const [u, v] = faces[i];
        const src = Buffer.from(data[level], "base64");
        // Clamp the four guard pixels on all sides of each face.
        for (let row = -4; row < size + 4; row++) {
          const dst = ((row + v) * width + u) * 3;
          const offset = Math.min(size - 1, Math.max(0, row)) * size * 3;
          src.copy(pixels, dst, offset, offset + size * 3);
          pixels.fill(src.subarray(offset, offset + 3), dst - 12, dst);
          pixels.fill(
            src.subarray(offset + size * 3 - 3, offset + size * 3),
            dst + size * 3,
            dst + size * 3 + 12,
          );
        }
      });
    }
    const webp = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        width + "x" + height,
        "-blocksize",
        "1048576",
        "-i",
        "pipe:0",
        "-frames:v",
        "1",
        "-c:v",
        "libwebp",
        "-quality",
        name === "dispatch" ? "93" : "89",
        "-compression_level",
        "6",
        "-f",
        "webp",
        "-",
      ],
      { input: pixels, maxBuffer: 16000000 },
    );
    if (errors.length) throw Error(errors.join("\n"));
    writeFileSync(join(output, "light-" + name + ".webp"), webp);
    console.log(
      name,
      resolution + "px",
      Math.round(webp.length / 1024) + " KiB",
    );
  }
} finally {
  await browser?.close();
  await server.close();
}
