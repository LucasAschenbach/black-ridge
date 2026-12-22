// Bake small veins and broader undulations separately. Alpha-weighted
// differences keep the cutout border from becoming an embossed ridge.
// Run from the project root using Node and ImageMagick.
import { execFileSync } from "node:child_process";

const name = process.argv.includes("--verge") ? "verge" : "hedera";
const n = name === "verge" ? 1024 : 768,
  format = n + "x" + n;
const src = execFileSync(
  "magick",
  [
    "public/ridge/" + name + ".webp",
    "-resize",
    format,
    "-depth",
    "8",
    "rgba:-",
  ],
  { maxBuffer: n * n * 4 + 32 },
);
const height = new Float32Array(n * n);
const rgb = Buffer.alloc(n * n * 3);
for (let i = 0; i < n * n; ++i) {
  height[i] = Math.log(
    22 + src[4 * i] * 0.52 + src[4 * i + 1] * 0.31 + src[4 * i + 2] * 0.17,
  );
}
for (let i = 0; i < n * n; ++i) {
  const at = (delta) => {
    const j = i + delta;
    return j >= 0 && j < height.length && src[4 * j + 3] > 100
      ? height[j]
      : height[i];
  };
  const deriv = (d, l) => {
    const gradient = (t) =>
      (at(d * t) - at(-d * t)) * 0.55 +
      (at(d * t + l) - at(-d * t + l) + at(d * t - l) - at(-d * t - l)) * 0.225;
    return src[4 * i + 3] < 38
      ? 0
      : 0.57 * gradient(1) + 0.26 * gradient(3) + 0.19 * gradient(6);
  };
  let x = -deriv(1, n),
    y = deriv(n, 1);
  if (name === "verge" && src[i * 4 + 3] > 100) {
    // The fold along the midrib is broader than any of the small veins.
    // Use the blade width for the row, so the grasses hold a highlight
    // even when narrow enough that another strip of geometry is wasted.
    const row = Math.floor((i * 4) / (n * n));
    const span = [0.081, 0.18, 0.39, 0.455][row];
    const u = (((((i % n) * 4) / n) % 1) - 0.5) / span;
    const v = ((Math.floor(i / n) * 4) / n) % 1;
    const rib = u + 0.028 * Math.sin(6 * v + row);
    x +=
      (0.25 + 0.07 * Math.sin(v * 7)) * u -
      0.165 * Math.tanh(14 * rib) +
      0.21 * Math.sin(37 * rib) * Math.exp(-34 * rib * rib);
    y += 0.055 * Math.sin(v * 18 + u) * Math.abs(u);
  }
  const a = 127.5 / Math.hypot(x, y, 1);
  rgb[3 * i] = Math.round(127.5 + x * a);
  rgb[3 * i + 1] = Math.round(127.5 + y * a);
  rgb[3 * i + 2] = Math.round(127.5 + a);
}
execFileSync(
  "magick",
  [
    "-size",
    format,
    "-depth",
    "8",
    "rgb:-",
    "-quality",
    "88",
    "-define",
    "webp:use-sharp-yuv=true",
    "public/ridge/" + name + "-normal.webp",
  ],
  { input: rgb },
);
