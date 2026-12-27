import { execFileSync } from "node:child_process";

// Face data arrives as one base64 string per mip level from the bake page.
export function storeFace(pixels, { width, layers }, i, data) {
  data.forEach((bytes, level) => {
    const { size, faces } = layers[level];
    const [u, v] = faces[i];
    const src = Buffer.from(bytes, "base64");
    // Clamp the four guard pixels on all sides of each face.
    for (let row = -4; row < size + 4; row++) {
      const dst = ((row + v) * width + u) * 3;
      const offset = Math.min(size - 1, Math.max(0, row)) * size * 3;
      src.copy(pixels, dst, offset, offset + size * 3);
      pixels.fill(src.subarray(offset, offset + 3), dst - 12, dst);
      pixels.fill(
        src.subarray(offset + size * 3 - 3, offset + size * 3),
        dst + size * 3,
        dst + size * 3 + 12,
      );
    }
  });
}

export function encodeWebp(pixels, { width, height }, quality) {
  const webp = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-s",
      width + "x" + height,
      "-blocksize",
      "1048576",
      "-i",
      "pipe:0",
      "-frames:v",
      "1",
      "-c:v",
      "libwebp",
      ...(quality ? ["-quality", String(quality)] : ["-lossless", "1"]),
      "-compression_level",
      "6",
      "-f",
      "webp",
      "-",
    ],
    { input: pixels, maxBuffer: 16000000 },
  );
  return webp;
}
