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
  const film = ramp(
    0.51,
    0.655,
    noise(u, v, 1) * 0.58 +
      noise(u, v, 3.2) * 0.22 +
      noise(u, v, 9.4) * 0.12 +
      noise(u, v, 30) * 0.08,
  );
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
