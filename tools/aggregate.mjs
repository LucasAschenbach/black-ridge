// Porosity of board-formed concrete, about 110 cm square. Occasional
// larger air pockets have a chipped edge and clusters of pinholes.
// RG encodes signed slopes. B is cavity occlusion and aggregate colour.
// A carries the existing scanned roughness, keeping the sampler count flat.
import { execFileSync } from "node:child_process";
const n = 1024,
  top = new Float32Array(n * n),
  tone = new Float32Array(n * n);
let seed = 3672;
const rand = () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const index = (x, y) => ((n + y) % n) * n + ((n + x) % n);
const sat = (t) => Math.max(0, Math.min(1, t));
function stone(x, y, r, depth) {
  const reach = Math.ceil(1.48 * r + 1),
    c = 0.65 + rand() * 0.65,
    k = 1.65 * (rand() - 0.5);
  const a = rand() * 0.37,
    b = rand() * 6.28,
    grey = rand() - 0.4;
  for (let j = Math.floor(y) - reach; j <= y + reach; j++)
    for (let i = Math.floor(x) - reach; i <= x + reach; i++) {
      const u = (i - x) / r,
        v = (j - y) / r;
      const theta = Math.atan2(v, u);
      const d =
        Math.hypot(u + 0.26 * k * v, v / c) +
        a *
          (0.36 * Math.sin(3 * theta + b) +
            0.23 * Math.sin(7 * theta - 2 * b)) +
        0.1 * rand();
      const f = sat((0.87 - d) * Math.min(4, r));
      const lip = sat(1 - Math.abs(d - 0.9) * 4);
      if (!(f || lip)) continue;
      const h = depth * (f * (0.67 + 0.34 * rand()) - 0.2 * lip);
      const t = index(i, j);
      if (Math.abs(h) >= Math.abs(top[t])) {
        top[t] = h;
        const clean = depth > 0;
        tone[t] = clean
          ? grey * 0.56 * f
          : 0.15 * lip - (0.56 + 0.21 * rand()) * f;
      }
    }
}
for (let i = 0; i < 7010; i++) {
  const r = 0.69 + rand() ** 3.8 * 4.44;
  stone(rand() * n, rand() * n, r, 0.19 + rand() * 0.42);
}
for (let i = 0; i < 1350; i++) {
  const r = 0.95 + rand() ** 4.7 * 5.73,
    x = rand() * n,
    y = rand() * n;
  stone(x, y, r, -Math.min(3.43, 0.5 * r + 0.3));
  if (r > 2.7)
    for (let k = 0; k < 8; k++)
      stone(
        x + (rand() - 0.5) * 8 * r,
        y + (rand() - 0.5) * 6 * r,
        1 + 1.6 * rand(),
        -0.92,
      );
}
const rough = execFileSync(
  "magick",
  ["public/assets/concrete_moss_rough_1k.jpg", "-depth", "8", "gray:-"],
  { maxBuffer: n * n + 128 },
);
if (rough.length !== n * n)
  throw new Error("Expected the original 1k roughness map");
const data = Buffer.alloc(n * n * 4);
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const i = x + y * n;
    const dx = top[index(x - 1, y)] - top[index(x + 1, y)];
    const dy = top[index(x, y + 1)] - top[index(x, y - 1)];
    const s = 117 / Math.hypot(dx, dy, 1.34);
    data[4 * i] = Math.round((128 + s * dx) / 4) * 4;
    data[4 * i + 1] = Math.round((128 + s * dy) / 4) * 4;
    data[4 * i + 2] = Math.round(62 * sat(0.645 + tone[i] * 0.81)) * 4;
    data[4 * i + 3] = rough[i];
  }
execFileSync(
  "magick",
  [
    "-size",
    n + "x" + n,
    "-depth",
    "8",
    "rgba:-",
    "-define",
    "webp:lossless=true",
    "-define",
    "webp:method=6",
    "public/ridge/porosity.webp",
  ],
  { input: data },
);
