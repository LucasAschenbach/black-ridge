// Inputs: Poly Haven green_metal_rust and rusty_metal_05 2K JPG sets.
// Name each scan <id>.jpg, <id>-nor_gl.jpg and <id>-Rough.jpg.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const n = 2048,
  area = n * n;
function read(name, width = n) {
  const image = execFileSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-i",
      join(process.argv[2], name + ".jpg"),
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    ],
    { maxBuffer: area * 4 },
  );
  if (image.length !== 3 * width * width)
    throw Error("Incorrect scan size for " + name);
  return image;
}
const paint = read("green_metal_rust"),
  oxide = read("rusty_metal_05");
const pn = read("green_metal_rust-nor_gl"),
  on = read("rusty_metal_05-nor_gl");
const pr = read("green_metal_rust-Rough"),
  or = read("rusty_metal_05-Rough");
const mask = new Uint8Array(area * 3),
  normal = new Uint8Array(area * 3);
const relief = new Float32Array(area),
  chips = new Float32Array(area);
let seed = 714321;
const rand = () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const clamp = (t) => Math.max(0, Math.min(t, 1));
const pixel = (x, y) => (x & 2047) + (y & 2047) * n;
// Groups of gouges and rock chips. Wrap features at the scan boundary.
for (let k = 0; k < 790; k++) {
  const x = n * rand(),
    y = n * rand(),
    extent = 3 + rand() ** 3 * 40,
    angle = rand() * 6.283;
  for (let j = 0; j < 14; j++) {
    const t = rand() ** 2 * extent;
    const u = Math.round(x + t * Math.cos(angle) + rand() * 13),
      v = Math.round(y + t * Math.sin(angle) + rand() * 12);
    const r = 0.6 + rand() ** 4 * extent * 0.25,
      spread = Math.ceil(r);
    for (let a = -spread; a <= spread; a++)
      for (let b = -spread; b <= spread; b++) {
        const i = pixel(u + a, v + b);
        chips[i] = Math.max(
          chips[i],
          clamp(1.62 - Math.hypot(a, b) / r + rand() * 0.31),
        );
      }
  }
}
for (let i = 0; i < area; i++) {
  const j = 3 * i;
  const rust = clamp((oxide[j] - oxide[j + 2] - 18) / 72);
  const grain = clamp((paint[j + 1] - 35) / 83);
  const wear = clamp(
    rust * 0.49 + chips[i] * 0.78 + (or[j] - 176) / 325 + (pr[j] - 91) / 250,
  );
  const chip = clamp((wear - 0.62) * 8);
  mask[j] = 255 * wear;
  mask[j + 1] = 255 * clamp(grain * 0.65 + oxide[j + 1] / 440);
  mask[j + 2] = pr[j] * 0.66 + or[j] * 0.34;
  relief[i] = -0.36 * chip + 0.085 * grain + 0.058 * rust;
}
for (let i = 0; i < area; i++) {
  const j = 3 * i,
    x = i % n,
    y = Math.floor(i / n);
  const dx = relief[pixel(x - 1, y)] - relief[pixel(x + 1, y)];
  const dy = relief[pixel(x, y + 1)] - relief[pixel(x, y - 1)];
  for (let k = 0; k < 2; k++) {
    const v =
      (pn[j + k] - 127.5) * 0.021 +
      (on[j + k] - 127.5) * 0.013 +
      (k ? dy : dx) * 1.12;
    normal[j + k] = Math.round(255 * clamp(0.5 + 0.5 * v));
  }
  normal[j + 2] = 242;
}
function encode(name, bytes, size) {
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-s",
      size,
      "-i",
      "-",
      "-frames:v",
      "1",
      "-c:v",
      "libwebp",
      "-quality",
      "94",
      "public/ridge/" + name + ".webp",
    ],
    { input: bytes },
  );
}

encode("steel-wear", mask, "2048x2048");
encode("steel-normal", normal, "2048x2048");
// Brown Mud Leaves 01 uses a one-metre tile. Pack luminance behind the
// tangent normal to keep the pavement within the WebGL sampler budget.
const mud = read("silt-diff", 1024),
  leaves = read("silt-nor_gl", 1024);
for (let i = 0; i < leaves.length; i += 3)
  leaves[i + 2] = Math.min(
    255,
    0.55 * mud[i] + 0.65 * mud[i + 1] + 0.13 * mud[i + 2],
  );
encode("silt", leaves, "1024x1024");
