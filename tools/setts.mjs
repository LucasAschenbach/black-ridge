// Interlocking cast blocks, 3.2 m square repeat. Encode two slope channels
// and recess / stone value, leaving alpha for the turbine slab's roughness.
// The renderer can keep using a single sampler for these two ground types.
import { execFileSync } from "node:child_process";

const n = 1024,
  cellsX = 11,
  cellsY = 18,
  dx = n / cellsX,
  dy = n / cellsY;
let seed = 7331;
const random = () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const index = (x, y) => ((n + y) % n) * n + ((n + x) % n);
const sat = (x) => Math.max(0, Math.min(x, 1));
const ease = (t) => t * t * (3 - 2 * t);
const fade = (lo, hi, x) => ease(sat((x - lo) / (hi - lo)));
const knots = new Float32Array(128 * 128).map(() => random() - 0.5);
function noise(x, y, freq) {
  const u = (x * freq) / n + freq,
    v = (y * freq) / n + freq;
  const i = Math.floor(u),
    j = Math.floor(v),
    t = ease(u - i),
    s = ease(v - j);
  function at(i, j) {
    return knots[(i % freq) * 128 + (j % freq)];
  }
  return (
    (1 - s) * ((1 - t) * at(i, j) + t * at(i + 1, j)) +
    s * ((1 - t) * at(i, j + 1) + t * at(i + 1, j + 1))
  );
}
const height = new Float32Array(n * n),
  tone = new Float32Array(n * n);
const wear = new Float32Array(n * n);
for (let k = 0; k < 16600; k++) {
  const cx = random() * n,
    cy = random() * n,
    r = 0.45 + random() ** 6 * 4.4;
  const d = 0.33 + 0.6 * random();
  for (let y = Math.floor(cy - r); y <= cy + r; y++)
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const radial = sat(1 - ((x - cx) ** 2 + (y - cy) ** 2) / (r * r));
      wear[index(x, y)] += d * radial;
    }
}
const variations = Array.from({ length: cellsX * cellsY }, () => ({
  tiltX: 0.41 * (random() - 0.5),
  tiltY: 0.28 * (random() - 0.5),
  light: 0.243 * (random() - 0.5),
  groove: 0.79 + random() * 0.91,
  fracture: random() < 0.16,
  offset: random() - 0.5,
}));
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const k = index(x, y),
      pit = wear[k];
    const a = noise(x, y, 68),
      grain = random() - 0.5;
    // Shoulders mesh with the wider ends of the adjacent course. Both
    // neighbours see exactly the same wandering contour across a joint.
    const X = x + 1.6 * noise(x, y, 9) + 0.88 * a + 0.35 * grain,
      phase = X / dx;
    const ledge = fade(0.151, 0.265, Math.abs(phase - Math.round(phase)));
    const Y =
      y +
      (0.5 - ledge) * 9.4 * Math.cos((y / dy) * Math.PI) +
      1.57 * noise(y, x, 6) +
      1.4 * noise(y, x, 96);
    const row = Math.floor(Y / dy),
      v = Y / dy - row - 0.5;
    const col = Math.floor(phase + (row & 1) * 0.5),
      u = phase + (row & 1) * 0.5 - col - 0.5;
    const b =
      variations[
        ((row + cellsY) % cellsY) * cellsX + ((col + cellsX) % cellsX)
      ];
    const i = (0.5 - Math.abs(u)) * dx,
      j = (0.5 - Math.abs(v)) * dy;
    const corner = Math.max(0, 4 - Math.max(i, j));
    const dist = Math.min(i, j) - 0.68 * corner - a * 1.9 - pit * 2.7;
    const lip = fade(b.groove - 0.88, b.groove + 3.46, dist);
    const coarse = grain * 0.24 + noise(x, y, 124) * 0.4 + a * 0.46;
    const groove = b.fracture
      ? 1 -
        fade(
          0.16,
          1.3,
          Math.abs(
            dx * (u - v * 0.41 - b.offset * 0.83) +
              a * 4 +
              noise(y, x, 128) * 1.6,
          ),
        )
      : 0;
    height[k] =
      lip *
      (2.03 +
        b.tiltX * u +
        b.tiltY * v -
        pit * 0.64 +
        coarse * 0.083 -
        groove * 0.84);
    tone[k] =
      0.086 +
      lip *
        (0.598 +
          b.light +
          0.054 * coarse +
          0.069 * (1 - lip) -
          0.106 * pit -
          groove * 0.34);
  }
const rough = execFileSync(
  "magick",
  [
    "public/assets/concrete_floor_rough_1k.jpg",
    "-channel",
    "G",
    "-separate",
    "-depth",
    "8",
    "gray:-",
  ],
  { maxBuffer: n * n + 128 },
);
if (rough.length !== n * n) throw Error("Expected 1K roughness scan");
const pixels = Buffer.alloc(n * n * 4);
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const k = index(x, y);
    const a = height[index(x - 1, y)] - height[index(x + 1, y)];
    const b = height[index(x, y - 1)] - height[index(x, y + 1)];
    const s = 117 / Math.hypot(a, b, 1.77);
    pixels[4 * k] = Math.round((128 + s * a) / 4) * 4;
    pixels[4 * k + 1] = Math.round((128 + s * b) / 4) * 4;
    pixels[4 * k + 2] = Math.round(63 * sat(tone[k])) * 4;
    // No fully transparent texels. The browser must retain the RGB here.
    pixels[4 * k + 3] = Math.max(
      4,
      Math.min(252, Math.round(rough[k] / 4) * 4),
    );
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
    "public/ridge/setts.webp",
  ],
  { input: pixels },
);
