import * as T from "three";

// Static incident radiance at the two hall centres, the Dispatch window
// and the loading apron. Keep the order identical to CubeCamera's six views.
export const stations = {
  turbine: [13, 2.1, -7, 256],
  freight: [-12.31, 2.14, 3.54, 256],
  dispatch: [-6, 8.35, -19, 512],
  dock: [1.7, 1.71, 4.2, 128],
};

// A 3x2 base, then one row per smaller level. Padding keeps the codec from
// blending unrelated faces into each other. All mips are baked in linear light.
export function probeLayout(resolution) {
  const layers = [];
  let height = 0;
  for (let size = resolution; size; size >>= 1) {
    const columns = size === resolution ? 3 : 6;
    const stride = size + 8;
    const faces = Array.from({ length: 6 }, (_, i) => [
      (i % columns) * stride + 4,
      height + Math.floor(i / columns) * stride + 4,
    ]);
    height += (stride * 6) / columns;
    layers.push({ size, faces });
  }
  return { width: 3 * resolution + 48, height, layers };
}

// Store as log-encoded RGB in transit. At load time unpack directly into
// RGB9_E5, a filterable 32-bit HDR format in WebGL2. A table keeps the
// conversion to constant-time integer operations for every pixel.
export const stops = 12,
  factor = 64;
function makeTables() {
  const exponent = new Uint32Array(256);
  const component = new Uint16Array(256 * 256);
  const linear = Array.from(
    exponent,
    (_, i) => (2 ** ((i * stops) / 255) - 1) / factor,
  );
  for (let i = 0; i < 256; i++) {
    let e = Math.max(0, 16 + Math.floor(Math.log2(linear[i])));
    if (Math.round(linear[i] * 2 ** (24 - e)) > 511) e++;
    exponent[i] = e << 27;
    for (let j = 0; j <= i; j++)
      component[i * 256 + j] = Math.round(linear[j] * 2 ** (24 - e));
  }
  return { exponent, component };
}
let tables;
export function unpackProbe(layout, pixels) {
  const { exponent, component } = (tables ??= makeTables());
  const levels = layout.layers.map(({ size, faces }) => ({
    image: faces.map(([x, y]) => {
      const packed = new Uint32Array(size * size);
      let i = 0;
      for (let row = 0; row < size; row++) {
        let at = 4 * ((row + y) * layout.width + x);
        for (let col = 0; col < size; col++, at += 4) {
          const r = pixels[at],
            g = pixels[at + 1],
            b = pixels[at + 2];
          const max = Math.max(r, g, b),
            base = max << 8;
          packed[i++] =
            exponent[max] |
            component[base + r] |
            (component[base + g] << 9) |
            (component[base + b] << 18);
        }
      }
      return new T.DataTexture(
        packed,
        size,
        size,
        T.RGBFormat,
        T.UnsignedInt5999Type,
      );
    }),
  }));
  const cube = new T.CubeTexture(levels.shift().image);
  cube.type = T.UnsignedInt5999Type;
  cube.format = T.RGBFormat;
  cube.mipmaps = levels;
  cube.generateMipmaps = false;
  cube.minFilter = T.LinearMipmapLinearFilter;
  cube.needsUpdate = true;
  return cube;
}

async function loadStation(name, size) {
  const res = await fetch("/ridge/light-" + name + ".webp");
  if (!res.ok) throw new Error("Missing reflection data");
  const bitmap = await createImageBitmap(await res.blob(), {
    colorSpaceConversion: "none",
  });
  try {
    const layout = probeLayout(size);
    const { width, height } = layout;
    if (bitmap.width !== width || bitmap.height !== height)
      throw new Error("Unexpected reflection dimensions");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    // Force a CPU canvas. No expensive readback from a second GPU context.
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const cube = unpackProbe(
      layout,
      ctx.getImageData(0, 0, width, height).data,
    );
    cube.name = name;
    return cube;
  } finally {
    bitmap.close();
  }
}

export async function loadReflections() {
  const entries = await Promise.all(
    Object.entries(stations).map(async ([name, [, , , size]]) => {
      try {
        return [name, await loadStation(name, size)];
      } catch {
        // An old asset cache or a browser without the bitmap decoder can
        // still build this one cube on the GPU alongside the static shadow.
        return [name, null];
      }
    }),
  );
  return Object.fromEntries(entries);
}
