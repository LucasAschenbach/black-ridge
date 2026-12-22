import test from "node:test";
import assert from "node:assert/strict";
import { projectFilm, transmission } from "../src/render/sun-film.js";

test("Dirt masks the intact panes, including the sill, and leaves openings clear", () => {
  const dirty = new Uint8Array(4 * 8 * 8).fill(255),
    clean = new Uint8Array(4 * 8 * 8);
  assert(transmission(6.9, 5, dirty, 8) < 0.14);
  assert(transmission(6.9, 5, clean, 8) > 0.9);
  assert(transmission(6.9, 4.56, clean, 8) < transmission(6.9, 5, clean, 8));
  assert.equal(transmission(8.42, 5, dirty, 8), 1);
  assert.equal(transmission(6.9, 3.8, dirty, 8), 1);
  assert.equal(transmission(6.9, 5, null, 8), 1);
});

test("No glass falls back to full transmission with unchanged shadow depths and RGB irradiance", () => {
  const depth = Uint8Array.from({ length: 640 * 640 }, (_, i) => i & 255);
  const chart = new Uint8Array(160 * 352 * 4).fill(39);
  const packed = projectFilm(depth, chart);
  assert.equal(packed.length, 2 * depth.length);
  assert(packed.every((v, i) => v === (i % 2 ? 255 : depth[i >> 1])));
  assert(
    chart.every((v, i) => v === (i < 160 * 160 * 4 && i % 4 === 3 ? 255 : 39)),
  );
});
