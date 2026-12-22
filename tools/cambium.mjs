// Tileable bark relief for the old climbing stems. The growth lines wander
// around elongated cells of peeling bark. RG is normal XY, B is pigmentation
// and occlusion. Runtime cost is one existing normal-map fetch.
import { execFileSync } from "node:child_process";
const w = 384,
  h = 768;
const id = (x, y) => ((x + w) % w) + ((y + h) % h) * w;
const height = new Float32Array(w * h),
  colour = new Float32Array(w * h);
const sat = (x) => Math.min(1, Math.max(x, 0));
const mix = (a, b, t) => a + (b - a) * t;
const lut = Float32Array.from({ length: 16384 }, (_, i) => {
  let v = Math.imul(i + 17, 940391);
  v = Math.imul(v ^ (v >>> 13), 0x85ebca6b);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
});
const hash = (x, y, s) => lut[(x * 7793 + y * 3191 + 6527 * s) & 16383];
const smooth = (t) => t * t * (3 - 2 * t);
function noise(u, v, n, m, s = 0) {
  const x = u * n,
    y = v * m,
    i = Math.floor(x),
    j = Math.floor(y);
  const a = smooth(x - i),
    b = smooth(y - j);
  const z = (k, l) => hash((k + n) % n, (l + m) % m, s);
  return (
    mix(mix(z(i, j), z(i + 1, j), a), mix(z(i, j + 1), z(i + 1, j + 1), a), b) -
    0.5
  );
}
function fissure(u, v, n, m) {
  const x = u * n,
    y = v * m,
    i = Math.floor(x),
    j = Math.floor(y);
  let min = 10,
    next = 10;
  for (let b = j - 1; b <= j + 1; b++)
    for (let a = i - 1; a <= i + 1; a++) {
      const p = (a + n) % n,
        q = (b + m) % m;
      const dx = x - (a + 0.11 + 0.78 * hash(p, q, 0)),
        dy = y - (b + 0.07 + 0.86 * hash(p, q, 4));
      const d = dx * dx + dy * dy;
      if (d < min) {
        next = min;
        min = d;
      } else if (d < next) next = d;
    }
  return Math.sqrt(next) - Math.sqrt(min);
}
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const t = id(x, y),
      u = x / w,
      v = y / h;
    const bent =
      u +
      0.134 * noise(u, v, 4, 4) +
      0.036 * noise(u, v, 11, 15) +
      0.013 * noise(u, v, 23, 27) +
      0.003 * noise(u, v, 93, 91);
    const a = fissure(bent, v + 0.016 * noise(u, v, 17, 7), 16, 10);
    const b = fissure(bent, v, 41, 23);
    const lump = noise(bent, v, 15, 7, 5),
      strip = noise(bent, v, 59, 22);
    const splinter = noise(bent, v, 158, 68);
    const spot = noise(u, v, 68, 124, 3);
    const pin = noise(u, v, 174, 314);
    const age = sat(0.7 - 0.86 * noise(u, v, 13, 16));
    const split = sat(1 - a * 5.7) * age;
    const ridge = sat(1 - Math.abs(a - 0.196) * 7.4) * age;
    const hair = sat(1 - b * 6) * sat(0.58 + 1.63 * strip);
    height[t] =
      lump * 3 +
      strip * 0.9 +
      splinter * 0.78 +
      spot * 0.58 +
      0.45 * pin -
      2.45 * split +
      0.509 * ridge -
      hair;
    colour[t] = sat(
      0.495 +
        lump * 0.31 +
        0.32 * strip -
        0.405 * split +
        0.21 * ridge -
        0.23 * hair +
        0.21 * spot +
        0.13 * pin +
        0.24 * splinter,
    );
  }
const rgb = Buffer.alloc(3 * w * h);
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const t = id(x, y),
      nx = height[id(x - 1, y)] - height[id(x + 1, y)],
      ny = height[id(x, y + 1)] - height[id(x, y - 1)];
    const r = 124 / Math.hypot(nx, ny, 2.38);
    rgb[t * 3] = 128 + Math.round((r * nx) / 6) * 6;
    rgb[t * 3 + 1] = 128 + Math.round((r * ny) / 6) * 6;
    rgb[t * 3 + 2] = Math.round(51 * colour[t]) * 5;
  }
execFileSync(
  "magick",
  [
    "-size",
    w + "x" + h,
    "-depth",
    "8",
    "rgb:-",
    "-define",
    "webp:lossless=true",
    "-define",
    "webp:method=6",
    "public/ridge/bark.webp",
  ],
  { input: rgb },
);
