// Rebuild the two flat PBR channels on the original VSS. Only the embedded
// WebP data changes. Retain the UV islands, geometry, animation, baked contact,
// painted serials and all other textures. Requires ffmpeg and cwebp.
// node tools/vss-surface.mjs original.glb public/view/vss.glb
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  mkdtempSync,
  rmdirSync,
  unlinkSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import assert from "node:assert/strict";
const [, , src, dest] = process.argv;
const bytes = readFileSync(src),
  base = 20 + bytes.readUInt32LE(12);
const doc = JSON.parse(bytes.subarray(20, base));
const bin = bytes.subarray(base + 8);
const size = 2048,
  count = size * size;
const getView = (kind) =>
  doc.bufferViews[
    doc.images.find((i) => i.name === "atlas_" + kind).bufferView
  ];
function read(kind) {
  const view = getView(kind);
  const input = bin.subarray(
    view.byteOffset,
    view.byteOffset + view.byteLength,
  );
  const buffer = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      "pipe:0",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "pipe:1",
    ],
    { input, maxBuffer: count * 4 },
  );
  assert.equal(buffer.length, 3 * count);
  return buffer;
}
const rgb = read("base"),
  normal = read("normal"),
  mr = read("mr");
const height = new Float32Array(count);
const bound = (v, a, b) => Math.max(a, Math.min(v, b));
for (let i = 0; i < count; i++)
  height[i] = 0.26 * rgb[i * 3] + 0.64 * rgb[i * 3 + 1] + 0.1 * rgb[i * 3 + 2];
// Read direction and scale from the original fine grain. A bounded gradient
// suppresses spurious seams where two unrelated UV charts meet.
function slope(i, step) {
  const high = height[i + step] - height[i - step];
  const low = height[i + step * 2] - height[i - step * 2];
  return bound(high * 0.71 + low * 0.29, -19, 19);
}
for (let y = 2; y < size - 2; y++)
  for (let x = 2; x < size - 2; x++) {
    const i = x + y * size,
      t = i * 3;
    if (!mr[t]) continue;
    const wood = x < 982 && y < 950;
    const strength = wood ? 0.79 : 1.04;
    const dx = slope(i, 1),
      dy = slope(i, size);
    const sx = normal[t] - 128 - dx * strength,
      sy = normal[t + 1] - 128 + dy * strength;
    const sz = normal[t + 2] - 128,
      inv = 127.5 / Math.max(1, Math.sqrt(sx * sx + sy * sy + sz * sz));
    normal[t] = Math.round(127.5 + sx * inv);
    normal[t + 1] = Math.round(127.5 + sy * inv);
    normal[t + 2] = Math.round(127.5 + sz * inv);
    const laplace =
      height[i] -
      0.25 *
        (height[i + 2] +
          height[i - 2] +
          height[i + 2 * size] +
          height[i - 2 * size]);
    if (wood) {
      mr[t + 1] = bound(203 - 0.18 * height[i] - laplace * 0.7, 128, 222);
      mr[t + 2] = 0;
    } else {
      // Oiled black oxide has a dielectric top coat. Abrasion bares brighter
      // metal at the polished corners and on the sliding parts.
      const wear = bound((height[i] - 48) * 0.012 + laplace * 0.018, 0, 1);
      mr[t + 1] = bound(
        98 + 0.34 * mr[t + 1] - wear * 42 - laplace * 1.25,
        69,
        206,
      );
      mr[t + 2] = bound(mr[t + 2] * 0.55 + 95 * wear, 0, 235);
    }
  }
function encode(pixels, q) {
  const input = Buffer.concat([
    Buffer.from("P6\n" + size + " " + size + "\n255\n"),
    pixels,
  ]);
  const dir = mkdtempSync(join(tmpdir(), "vss-")),
    file = join(dir, "map.ppm");
  writeFileSync(file, input);
  try {
    return execFileSync(
      "cwebp",
      ["-quiet", "-m", "5", "-q", String(q), "-sharp_yuv", file, "-o", "-"],
      { maxBuffer: 4 * count, timeout: 30000 },
    );
  } finally {
    unlinkSync(file);
    rmdirSync(dir);
  }
}
const a = getView("normal"),
  b = getView("mr");
assert.equal(a.byteLength, 36834, "Use the original VSS as the input");
const start = a.byteOffset,
  end = b.byteOffset + b.byteLength;
const data = [bin.subarray(0, start)];
let offset = start;
for (const [v, texture] of [
  [a, encode(normal, 94)],
  [b, encode(mr, 91)],
]) {
  const pad = Buffer.alloc((4 - (texture.length % 4)) % 4);
  v.byteOffset = offset;
  v.byteLength = texture.length;
  offset += texture.length + pad.length;
  data.push(texture, pad);
}
for (const v of doc.bufferViews) {
  if (v === a || v === b) continue;
  const chunk = v.extensions?.EXT_meshopt_compression ?? v;
  if (chunk.buffer === 0 && chunk.byteOffset >= end)
    chunk.byteOffset += offset - end;
}
data.push(bin.subarray(end));
const blob = Buffer.concat(data);
doc.buffers[0].byteLength = blob.length;
const header = Buffer.from(JSON.stringify(doc));
const json = Buffer.concat([
  header,
  Buffer.alloc((4 - (header.length % 4)) % 4, 32),
]);
const prefix = Buffer.from(bytes.subarray(0, 20));
prefix.writeUInt32LE(json.length + blob.length + 28, 8);
prefix.writeUInt32LE(json.length, 12);
const marker = Buffer.from(bytes.subarray(base, base + 8));
marker.writeUInt32LE(blob.length, 0);
const file = Buffer.concat([prefix, json, marker, blob]);
writeFileSync(dest, file);
console.log(dest, file.length);
