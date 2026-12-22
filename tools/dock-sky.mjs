// Bake the photographed sky into the same solar bearing as the yard probes.
// Input: Poly Haven kloofendal_48d_partly_cloudy_4k.hdr, unmodified.
import { readFileSync, writeFileSync } from "node:fs";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { FloatType } from "three";
const loader = new HDRLoader().setDataType(FloatType);
const read = (file) => loader.parse(readFileSync(file).buffer);
const clouds = read(process.argv[2]),
  old = read("public/ridge/evening.hdr");
if (clouds.width !== 4096 || clouds.height !== 2048) throw Error("Use 4K HDR");
const w = 2048,
  h = 1024,
  mid = h / 2;
const out = Buffer.alloc(w * h * 5);
let cursor = out.write(
  "#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1024 +X 2048\n",
);
const row = new Uint8Array(w * 4);
function encode(a) {
  for (let i = 0; i < a.length;) {
    let j = i + 1;
    while (j < a.length && j - i < 127 && a[j] === a[i]) j++;
    if (j - i >= 4) {
      out[cursor++] = 128 + j - i;
      out[cursor++] = a[i];
      i = j;
      continue;
    }
    while (
      j < a.length &&
      j - i < 128 &&
      !(a[j] === a[j + 1] && a[j] === a[j + 2] && a[j] === a[j + 3])
    )
      j++;
    out[cursor++] = j - i;
    out.set(a.subarray(i, j), cursor);
    cursor += j - i;
    i = j;
  }
}
const clamp = (v) => Math.max(0, Math.min(1, v));
for (let y = 0; y < h; y++) {
  const theta = ((mid - y) * Math.PI) / h;
  // Preserve linear scale locally around the solar disc, compress zenith.
  const lat = Math.max(0, theta);
  const source =
    lat < 0.405
      ? (lat * 545) / 0.405
      : 545 + ((1024 - 545) * (lat - 0.405)) / (Math.PI / 2 - 0.405);
  const sy = Math.max(0, Math.round(1024 - source));
  const blend = clamp((theta - 0.043) / 0.132);
  for (let x = 0; x < w; x++) {
    const sx = (x * 2 - 2 + 4096) % 4096;
    const facing = Math.cos((((x - 1229) * Math.PI) / mid) * 0.5);
    const oldY = mid - Math.round((Math.min(theta, 0.405) * 48) / 0.405);
    const disk = Math.hypot(((x - 1229) * Math.PI) / h, theta - 0.405);
    const rgb = [0, 1, 2].map((c) => {
      const v = clouds.data[4 * (sy * 4096 + sx) + c];
      const haze = old.data[(Math.min(h - 1, oldY) * w + x) * 4 + c];
      const light =
        v * [1.49, 1.42, 1.27][c] +
        Math.pow(Math.max(0, facing), 6) *
          [0.22, 0.15, 0.09][c] *
          Math.exp(-disk * 3);
      return Math.min(24, haze * (1 - blend) + blend * light);
    });
    const e = Math.ceil(Math.log2(Math.max(...rgb, 1e-10)));
    for (let i = 0; i < 3; i++)
      row[w * i + x] = Math.round((255 * rgb[i]) / 2 ** e);
    row[3 * w + x] = 128 + e;
  }
  out.set([2, 2, 8, 0], cursor);
  cursor += 4;
  for (let i = 0; i < 4; i++) encode(row.subarray(i * w, (i + 1) * w));
}
writeFileSync("public/ridge/port.hdr", out.subarray(0, cursor));
