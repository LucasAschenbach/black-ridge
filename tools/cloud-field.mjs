// Input: Poly Haven Citrus Orchard Road (Pure Sky) 8K HDR. Only the upper
// half is visible. Pack the HDR exposure logarithmically to keep both the
// overcast side and highlights around the thin opening on the north side.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { FloatType } from "three";

const source = readFileSync(process.argv[2]);
const { data, width, height } = new HDRLoader()
  .setDataType(FloatType)
  .parse(source.buffer);
if (width !== 8192 || height !== 4096)
  throw Error("Expected an 8K equirectangular .hdr file");
const n = 6144,
  h = n / 4;
const pixels = Buffer.alloc(3 * n * h);
for (let y = 0; y < h; y++)
  for (let x = 0; x < n; x++) {
    const u = ((x + 0.5) * width) / n - 0.5,
      v = ((y + 0.5) * width) / n - 0.5;
    const ix = Math.floor(u),
      iy = Math.floor(v),
      base = 4 * (iy * width + ix);
    const a = u - ix,
      b = v - iy;
    for (let k = 0; k < 3; k++) {
      const i = base + k;
      const c =
        (1 - b) * (data[i] * (1 - a) + data[i + 4] * a) +
        b * (data[i + 4 * width] * (1 - a) + data[i + 4 * width + 4] * a);
      pixels[(y * n + x) * 3 + k] = Math.min(
        255,
        Math.round((255 * Math.log2(1 + 2 * c)) / 4.3),
      );
    }
  }
execFileSync(
  "magick",
  [
    "-size",
    n + "x" + h,
    "-depth",
    "8",
    "rgb:-",
    "-quality",
    "91",
    "-define",
    "webp:use-sharp-yuv=true",
    "public/ridge/weather.webp",
  ],
  { input: pixels },
);
