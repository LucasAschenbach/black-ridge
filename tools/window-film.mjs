// Bake two metres of wired glass. R is mineral dust, G is the residual
// film after vertical runoff, B stores the two lips of each water bead.
// All fields wrap. No noise loops run on the fragment processor.
import { execFileSync } from "node:child_process";

const n = 1024,
  rgb = Buffer.alloc(n * n * 3);
let seed = 90914;
const rand = () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const clamp = (t) => Math.max(0, Math.min(1, t));
const mix = (a, b, f) => a + (b - a) * f;
const smooth = (f) => f * f * (3 - 2 * f);
const tile = new Float32Array(n * n).map(rand);
function noise(x, y, w, h = w) {
  const u = (x * w) / n,
    v = (y * h) / n;
  const i = Math.floor(u),
    j = Math.floor(v),
    fx = smooth(u - i),
    fy = smooth(v - j);
  const a = i & (w - 1),
    b = (i + 1) & (w - 1),
    c = (j & (h - 1)) * n,
    d = ((j + 1) & (h - 1)) * n;
  return mix(
    mix(tile[a + c], tile[b + c], fx),
    mix(tile[a + d], tile[b + d], fx),
    fy,
  );
}
const index = (x, y) => (x & (n - 1)) + n * (y & (n - 1));
const tracks = new Float32Array(n * n);
const beads = new Float32Array(n * n);
// Wide, broken bands of runoff. Streams split, wander and leave two
// fine pale margins where dirt accumulates as the water evaporates.
for (let i = 0; i < 1640; i++) {
  let x = rand() * n,
    y0 = Math.floor(rand() * n);
  const w = 0.48 + rand() ** 3 * 5.2,
    length = 8 + Math.floor(rand() ** 2 * 385);
  const strength = 0.27 + 0.62 * rand();
  let vx = 0;
  for (let j = 0; j < length; j++) {
    const y = y0 + j;
    vx = 0.87 * vx + 0.12 * (rand() - 0.5);
    x += vx;
    const r = w * (0.78 + 0.22 * Math.sin(j / 29) + 0.18 * rand());
    const fade = Math.min(1, j / 14, (length - j) / 7) * strength;
    for (let k = Math.floor(x - r - 2); k <= x + r + 2; k++) {
      const d = Math.abs(k - x);
      const q = index(k, y);
      const edge = clamp(1.14 - Math.abs(r - d));
      tracks[q] = Math.max(
        -0.35,
        Math.min(0.86, tracks[q] * 0.8 + fade * (clamp(r - d) - 0.47 * edge)),
      );
    }
  }
}
for (let i = 0; i < 7230; i++) {
  const x = rand() * n,
    y = rand() * n;
  const r = 0.59 + rand() ** 3 * 2.15,
    h = r * (1 + rand() ** 4 * 2.8);
  for (let j = Math.floor(y - h - 1); j <= y + h + 1; j++)
    for (let k = Math.floor(x - r - 1); k <= x + r + 1; k++) {
      const v = (j - y) / h,
        u = (k - x) / r;
      const d = Math.hypot(u * (1 - v * 0.19), v);
      if (d < 1.17)
        beads[index(k, j)] =
          clamp((1.17 - d) * r) *
          Math.max(-1, Math.min(1, 1.52 * v + 0.34 * u));
    }
}
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const q = index(x, y);
    const warp = 8 * noise(x, y, 16) + 2 * noise(x, y, 128);
    const a =
      noise(x + warp, y, 4, 4) * 0.36 +
      noise(x, y, 8, 4) * 0.18 +
      noise(x + warp, y, 32, 16) * 0.16 +
      noise(x, y, 64, 64) * 0.13 +
      noise(x + warp, y, 128, 64) * 0.095 +
      noise(x, y, 512) * 0.075;
    const grain = rand() - 0.5;
    const flow =
      0.34 * noise(x + warp, y, 32, 4) +
      0.24 * noise(x + warp * 0.45, y, 128, 8) +
      0.3 * noise(x + warp * 0.3, y, 256, 32) +
      0.12 * noise(x, y, 512, 16);
    rgb[3 * q] = Math.round(
      255 * clamp(0.51 + (a - 0.5) * 1.8 + 0.105 * grain),
    );
    rgb[3 * q + 1] = Math.round(
      255 * clamp(0.56 + (flow - 0.5) * 1.37 - 0.59 * tracks[q] + 0.08 * grain),
    );
    rgb[3 * q + 2] = Math.round(127 + beads[q] * 126);
  }
execFileSync(
  "magick",
  [
    "-size",
    n + "x" + n,
    "-depth",
    "8",
    "rgb:-",
    "-quality",
    "88",
    "-define",
    "webp:use-sharp-yuv=true",
    "public/ridge/rain-glass.webp",
  ],
  { input: rgb },
);
