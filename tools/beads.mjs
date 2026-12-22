// Bake a seamless field on a 39 cm tile. RG stores signed, prefiltered
// surface slope, blue stores coverage. It is intentionally not an albedo.
// Run with node tools/beads.mjs (ImageMagick is used for lossless packing).
import { execFileSync } from "node:child_process";
const n = 1024,
  data = Buffer.alloc(n * n * 3);
for (let i = 0; i < n * n; i++) {
  data[3 * i] = 128;
  data[3 * i + 1] = 128;
}
let seed = 21378;
const rand = () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const clamp = (t) => Math.max(0, Math.min(1, t));
function drop(x, y, r, stretch) {
  const k = rand() - 0.5;
  const rY = r * (1 + stretch);
  for (let j = Math.floor(y - rY - 1); j <= Math.ceil(y + rY + 1); j++)
    for (let i = Math.floor(x - r - 1); i <= Math.ceil(x + r + 1); i++) {
      const v = (j - y) / rY;
      const u = (i - x) / r + 0.19 * k * v;
      const d = Math.hypot(u, v) + k * 0.13 * v * v;
      if (d > 1 + 0.5 / r) continue;
      const a = clamp(0.5 + (1 - d) * r);
      const q = 3 * (((i + n) % n) + ((j + n) % n) * n);
      if (a * 255 < data[q + 2]) continue;
      const magnitude =
        (a * 110) / Math.sqrt(Math.max(0.9, 1.38 - 0.63 * d * d));
      data[q] = Math.round(128 + u * magnitude);
      data[q + 1] = Math.round(128 + (v * magnitude) / (1 + 0.38 * stretch));
      data[q + 2] = Math.round(255 * a);
    }
}
for (let i = 0; i < 1640; i++) {
  const r = 0.76 + rand() ** 2.7 * 4.92;
  const x = rand() * n,
    y = rand() * n;
  drop(x, y, r, rand() ** 5 * 0.75);
  if (r > 2.6) {
    for (let j = 0; j < 2; j++)
      drop(
        x + 24 * (rand() - 0.5),
        y + 23 * (rand() - 0.5),
        0.44 + rand() * 0.83,
        0.14,
      );
  }
}
execFileSync(
  "magick",
  [
    "-size",
    n + "x" + n,
    "-depth",
    "8",
    "rgb:-",
    "-define",
    "webp:lossless=true",
    "-define",
    "webp:method=6",
    "public/view/beads.webp",
  ],
  { input: data },
);
