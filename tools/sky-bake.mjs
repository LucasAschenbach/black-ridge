// Bake Three's GGX-filtered sky once for every client, including targets
// that support floating point texture filtering but cannot render to them.
// node tools/sky-bake.mjs [output directory]
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  probeLayout,
  factor,
  stops,
  skySize,
  skyLevels,
} from "../src/render/probe-atlas.js";
import { storeFace, encodeWebp } from "./probe-writer.mjs";

const output = process.argv[2] || "public/ridge";
mkdirSync(output, { recursive: true });
const server = await createServer({
  plugins: [
    {
      name: "sky-input",
      enforce: "pre",
      load(id) {
        if (id === resolve("src/main.js"))
          return `import * as T from "three";
        import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
        window.skyApi = {T,HDRLoader};`;
      },
    },
  ],
  server: { host: "127.0.0.1", port: 5275, hmr: false, watch: null },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.skyApi);
  await page.evaluate(
    async ({ skySize, skyLevels }) => {
      const { T, HDRLoader } = window.skyApi;
      const r = new T.WebGLRenderer();
      if (!r.extensions.has("EXT_color_buffer_float"))
        throw Error("Sky bake requires floating point render targets");
      const hdr = await new HDRLoader().loadAsync("/ridge/port.hdr");
      hdr.mapping = T.EquirectangularReflectionMapping;
      const generator = new T.PMREMGenerator(r);
      const target = generator.fromEquirectangular(hdr);
      if (
        target.width !== skySize ||
        target.texture.mipmaps.length !== skyLevels
      )
        throw Error(
          "Unexpected sky mip chain. Check source dimensions and Three version.",
        );
      window.sky = { r, target };
    },
    { skySize, skyLevels },
  );
  const layout = probeLayout(skySize);
  const pixels = Buffer.alloc(layout.width * layout.height * 3);
  for (let i = 0; i < 6; i++) {
    const data = await page.evaluate(
      ({ i, skyLevels, stops, factor }) => {
        const { r, target } = window.sky;
        const gl = r.getContext();
        return Array.from({ length: skyLevels }, (_, lod) => {
          const size = target.width >> lod;
          // A loaded texture uses the opposite X convention to CubeCamera.
          // Reflect its direction along X once here, including both poles.
          r.setRenderTarget(target, i < 2 ? 1 - i : i, lod);
          const a = new Float32Array(4 * size * size);
          gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, a);
          if (gl.getError() !== gl.NO_ERROR)
            throw Error("Could not read sky pixels");
          const rgb = new Uint8Array(3 * size * size);
          let cursor = 0;
          for (let y = 0; y < size; y++)
            for (let x = size - 1; x >= 0; x--) {
              const at = 4 * (y * size + x);
              for (let c = 0; c < 3; c++) {
                const l = Math.round(
                  (255 * Math.log2(1 + Math.max(0, a[at + c]) * factor)) /
                    stops,
                );
                if (!Number.isFinite(l) || l > 255)
                  throw Error("Sky radiance out of range");
                rgb[cursor++] = l;
              }
            }
          let bytes = "";
          for (let j = 0; j < rgb.length; j += 8192)
            bytes += String.fromCharCode(...rgb.subarray(j, j + 8192));
          return btoa(bytes);
        });
      },
      { i, skyLevels, stops, factor },
    );
    storeFace(pixels, layout, i, data);
  }
  if (errors.length) throw Error(errors.join("\n"));
  const webp = encodeWebp(pixels, layout);
  writeFileSync(join(output, "light-sky.webp"), webp);
  console.log(
    "Sky",
    skySize + "px",
    skyLevels + " levels",
    Math.round(webp.length / 1024) + " KiB",
  );
} finally {
  await browser?.close();
  await server.close();
}
