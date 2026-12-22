import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  probeLayout,
  stations,
  stops,
  factor,
  unpackProbe,
} from "../src/render/probe-atlas.js";

test("reflection levels leave independent codec guards around each face", () => {
  for (const size of new Set(Object.values(stations).map((s) => s[3]))) {
    const { width, height, layers } = probeLayout(size);
    const rects = [];
    assert.equal(layers.length, 1 + Math.log2(size));
    for (const [level, layer] of layers.entries()) {
      assert.equal(layer.size, size >> level);
      assert.equal(layer.faces.length, 6);
      for (const [x, y] of layer.faces) {
        const l = x - 4,
          t = y - 4,
          r = x + layer.size + 4,
          b = y + layer.size + 4;
        assert.ok(l >= 0 && t >= 0 && r <= width && b <= height);
        assert.ok(
          rects.every(([a, u, c, v]) => l >= c || r <= a || t >= v || b <= u),
        );
        rects.push([l, t, r, b]);
      }
    }
  }
});

test("decoding preserves cube order, mip orientation and overbright energy to half a shared-exponent step", () => {
  const layout = probeLayout(8);
  const bytes = new Uint8ClampedArray(layout.width * layout.height * 4).fill(
    255,
  );
  const color = (x, y, i, level) =>
    x + y + i + level === 0
      ? [0, 0, 0]
      : [
          (x * 37 + y + 11 * i + 5 * level) & 255,
          (y * 31 + 2 * x + i + 8 * level) & 255,
          i === 5 ? 255 : (x * 3 + 13 * y + 7 * i + level) & 255,
        ];
  for (const [level, { size, faces }] of layout.layers.entries()) {
    for (const [i, [ox, oy]] of faces.entries()) {
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          bytes.set(
            color(x, y, i, level),
            ((oy + y) * layout.width + ox + x) * 4,
          );
    }
  }
  const cube = unpackProbe(layout, bytes);
  assert.equal(cube.type, T.UnsignedInt5999Type);
  assert.equal(cube.generateMipmaps, false);
  assert.equal(cube.mipmaps.length, 3);
  assert.equal(cube.minFilter, T.LinearMipmapLinearFilter);
  for (const [level, { size }] of layout.layers.entries()) {
    const faces = level === 0 ? cube.image : cube.mipmaps[level - 1].image;
    assert.equal(faces.length, 6);
    for (const [i, face] of faces.entries()) {
      assert.equal(face.image.width, size);
      assert.equal(face.image.height, size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const bits = face.image.data[y * size + x];
          const unit = 2 ** ((bits >>> 27) - 24);
          const linear = color(x, y, i, level).map(
            (byte) => (2 ** ((stops * byte) / 255) - 1) / factor,
          );
          const max = Math.max(...linear);
          if (!max) assert.equal(bits, 0);
          else assert.ok(max >= 255.5 * unit && max <= 511.5 * unit);
          for (let k = 0; k < 3; k++) {
            const channel = (bits >>> (9 * k)) & 511;
            assert.ok(Math.abs(linear[k] - channel * unit) <= unit * 0.5);
          }
        }
    }
  }
  cube.dispose();
});
