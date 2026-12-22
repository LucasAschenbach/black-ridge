import { sunlight } from "./daylight.js";

// Project the north clerestory once. G in the light-space depth map is
// the in-scattering weight. The lower-frequency version fits in the unused
// alpha of the floor light chart, so the opaque pass needs no extra sampler.
const fract = (x) => x - Math.floor(x);
const clamp = (x) => Math.min(1, Math.max(0, x));
const tiltX = sunlight.x / sunlight.z,
  tiltY = sunlight.y / sunlight.z;

export const hallTransmission = `
float northLight(vec3 p,float bank){
  vec2 at=p.xy-(p.z+7.)*vec2(${tiltX},${tiltY});
  vec2 uv=clamp((at-vec2(13.,5.))/22.+.5,.004,.996);
  return textureLod(hallChart,(uv+vec2(bank,0.))*160./vec2(544.,768.),0.).a;
}`;

// Adjacent panes have been replaced at different times. Matching integer
// arithmetic avoids disagreement between GLSL float noise and the JS bake.
function paneID(x, y) {
  const k = x * 31 + y * 73 + 11;
  return ((k * 19 + x * y * 7) % 97) / 97;
}
export const paneIDGLSL = `
  float paneID(vec2 q){
    float k=q.x*31.+q.y*73.+11.;
    return mod(k*19.+q.x*q.y*7.,97.)/97.;
  }`;

export function transmission(x, y, film, n, west = false) {
  const left = west ? -19 : 6.5;
  if (
    x <= left ||
    x >= left + (west ? 12 : 13) ||
    y <= 4.55 ||
    y >= (west ? 8.68 : 10.48) ||
    !film
  )
    return 1;
  const u = (x - left) / (west ? 1.5 : 0.8125),
    v = (y - 4.55) / (west ? 1.0325 : 0.74125);
  const i = Math.floor(u),
    j = Math.floor(v);
  // Same missing sections as the glazed panels in powerhouse.js.
  const section = west
    ? i + 3 * Math.floor(j / 2)
    : Math.floor(i / 2) + 3 * Math.floor(j / 4);
  if ((section - 1) % 5 === 0) return 1;
  const age = paneID(i + 12, j + 12);
  const offset = (west ? -3.5 : -13) * 0.053;
  const a = x * 0.433 + offset,
    b = y * 0.396 + offset;
  const texel = (u, v) =>
    4 * (Math.floor(fract(u) * n) + n * (n - 1 - Math.floor(fract(v) * n)));
  const fine = texel(a, b),
    runs = texel(0.46 * a, 0.305 * b);
  const haze =
    (0.42 * film[fine] + 0.31 * film[fine + 1] + 0.27 * film[runs]) / 255;
  const opaque = clamp(0.17 + 1.93 * (haze - 0.45) + 0.81 * (age - 0.36));
  const sill = Math.max(0, 1 - 7 * fract(v));
  return (
    0.11 + 0.89 * (1 - opaque * opaque * (3 - 2 * opaque)) * (1 - 0.58 * sill)
  );
}

export function projectFilm(depth, chart, image, west = false) {
  const n = 128;
  let film;
  if (image?.width) {
    const c = document.createElement("canvas");
    c.width = c.height = n;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, n, n);
    film = ctx.getImageData(0, 0, n, n).data;
  }
  const size = 640;
  const packed = new Uint8Array(size * size * 2);
  for (let j = 0; j < size; j++) {
    const distance = west ? 6.5 : 6;
    const y = 5 + 22 * ((j + 0.5) / size - 0.5) - distance * tiltY;
    for (let i = 0; i < size; i++) {
      const x =
        (west ? -13 : 13) + 22 * ((i + 0.5) / size - 0.5) - distance * tiltX;
      const k = 2 * (j * size + i);
      packed[k] = depth[k >> 1];
      packed[k + 1] = Math.round(255 * transmission(x, y, film, n, west));
    }
  }
  for (let j = 0; j < 160; j++)
    for (let i = 0; i < 160; i++) {
      let sum = 0;
      for (let v = 0; v < 4; v++)
        for (let u = 0; u < 4; u++)
          sum += packed[2 * ((4 * j + v) * size + 4 * i + u) + 1];
      chart[(j * 160 + i) * 4 + 3] = Math.round(sum / 16);
    }
  return packed;
}
