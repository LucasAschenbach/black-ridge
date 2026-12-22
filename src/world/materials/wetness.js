// CPU counterpart to weatherRoad in atmosphere.js. Sample only on foot
// contact, never read pixels back from the renderer during a match.
const fract = (x) => x - Math.floor(x);
const smooth = (t) => t * t * (3 - 2 * t);
const ramp = (a, b, x) => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));
function hash(x, y) {
  const a = fract(x * 0.1031),
    b = fract(y * 0.103),
    c = fract(x * 0.0973);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  return fract((a + b + 2 * d) * (c + d));
}
function noise(x, z, f) {
  x *= f;
  z *= f;
  const i = Math.floor(x),
    j = Math.floor(z),
    a = smooth(x - i),
    b = smooth(z - j);
  return (
    (1 - b) * ((1 - a) * hash(i, j) + a * hash(i + 1, j)) +
    b * ((1 - a) * hash(i, j + 1) + a * hash(i + 1, j + 1))
  );
}
export function wetness(x, z) {
  // Freight has a raised concrete floor. Turbine is open to the flooded apron.
  if (Math.abs(x + 13) < 6 && Math.abs(z - 3) < 6.5) return 0;
  const u = x * 0.55,
    v = z * 0.32;
  // Mirror the large pools in the material. Tiny crests and individual
  // aggregate grains are below the contact patch of a boot.
  const apron =
    1 -
    ramp(-2, 1.9, Math.max(Math.abs(x - 8.1) - 8.5, Math.abs(z - 7.5) - 6.1));
  const channel = 1 - ramp(-31.9, -29.4, x);
  const runnel = 1 - ramp(0.2, 0.8, Math.abs(z - 4.58));
  const drainage =
    1 - ramp(0.72, 2.4, Math.hypot((x - 1.6) * 1.26, (z - 8.4) * 0.52));
  const grade =
    noise(u, v, 1) * 0.54 +
    noise(u, v, 3.2) * 0.24 +
    noise(u, v, 9.4) * 0.14 +
    noise(u, v, 30) * 0.08;
  const forecourt =
    1 -
    ramp(
      -1,
      1.7,
      Math.max(Math.abs(x - 0.36) - 4.4, Math.abs(z + 8.78) - 4) +
        1.4 * (grade - 0.5),
    );
  const lowPlace = Math.max(
    channel,
    forecourt * (0.88 + 0.34 * runnel),
    apron * (0.91 + 0.14 * runnel + 0.31 * drainage),
  );
  const film = ramp(0.418, 0.588, grade + lowPlace * 0.123);
  if (Math.abs(x - 13) < 6.5 && Math.abs(z + 7) < 6) {
    // The screed has its own slope. Use mean stone height where the GPU
    // samples the normal and roughness scans.
    const level =
      0.56 * noise(u, v, 0.94) +
      0.19 * noise(u, v, 3.1) +
      0.08 * noise(u, v, 11);
    const drain = 1 - ramp(0.06, 1.43, Math.abs(x - 13.24));
    const runoff = 1 - ramp(0.28, 2.4, Math.abs(z + 9.32));
    return ramp(0.386, 0.553, level + 0.184 + drain * 0.087 + runoff * 0.071);
  }
  const edge = Math.max(Math.abs(x - 16.5) - 9, Math.abs(z + 7) - 5);
  if (edge > 2.5) return film;
  const pool = 1 - ramp(-1, 1.7, edge + 1.6 * (noise(u, v, 2) - 0.5));
  return Math.max(
    film,
    pool *
      ramp(
        0.14,
        0.46,
        noise(u, v, 0.7) * 0.6 + noise(u, v, 5) * 0.32 + noise(u, v, 22) * 0.08,
      ),
  );
}
