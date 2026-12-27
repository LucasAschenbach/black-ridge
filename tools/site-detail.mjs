// Bake render-only index buffers for scanned machinery and cover. Source
// meshes still supply all attributes, collisions, decals and the sun bake.
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { MeshoptSimplifier as simplify } from "three/addons/libs/meshopt_simplifier.module.js";
import { meshKey } from "../src/render/mesh-levels.js";
import { siteModels } from "./site-models.mjs";

// Keep vertex and attribute numbering stable. Every surface can then
// use the same positions, UVs and vertex lighting, including a full scan.
export function surfaceSimplifier(g) {
  const src = g.index.array;
  const { position, normal, uv, exposurePair } = g.attributes;
  const count = position.count;
  assert(normal && count > 0 && count <= 0xffffffff);
  const pos = new Float32Array(count * 3);
  const channels = [normal, uv, exposurePair].filter(Boolean);
  const weights = channels.flatMap((c) =>
    Array(c.itemSize).fill(c === uv ? 0.043 : c === normal ? 0.005 : 0.019),
  );
  const attr = new Float32Array(count * weights.length);
  for (let i = 0, k = 0; i < count; i++) {
    for (let n = 0; n < 3; n++) pos[i * 3 + n] = position.getComponent(i, n);
    for (const c of channels)
      for (let n = 0; n < c.itemSize; n++) attr[k++] = c.getComponent(i, n);
  }
  return (rate, limit, minimum = 52) => {
    const goal = 3 * Math.max(minimum, Math.round((src.length * rate) / 3));
    const [indices, error] = simplify.simplifyWithAttributes(
      src,
      pos,
      3,
      attr,
      weights.length,
      weights,
      null,
      goal,
      limit,
      ["RegularizeLight", "Prune", "Permissive"],
    );
    assert(
      indices.length &&
        indices.length % 3 === 0 &&
        indices.length / 3 <= 0xffffffff,
    );
    return { indices, error };
  };
}

export async function bakeSiteDetail(models = siteModels()) {
  await simplify.ready;
  const entries = new Map(),
    report = [];
  for await (const { name, root } of models)
    root.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry,
        src = g.index?.array;
      if (!src || src.length < 3000 || entries.has(meshKey(g))) return;
      const count = g.attributes.position.count;
      const reduce = surfaceSimplifier(g);
      // A prepared scan's resident indices already have some error.
      // Accumulate the additional loss for the smaller detail bands.
      const base = g.userData.closeSurface?.error ?? 0;
      let previous = Math.ceil(base * 1e6) + 1;
      const levels = [0.49, 0.22, 0.09].map((rate, level) => {
        const { indices, error } = reduce(rate, [0.003, 0.009, 0.023][level]);
        // Store a normalized upper estimate in millionths so the camera can
        // account for non-uniform instance sizes and the actual lens focal length.
        previous = Math.max(previous, 1, Math.ceil((base + error) * 1e6));
        assert(previous <= 65535);
        return { indices, error: previous };
      });
      const f = levels.map((l) => l.indices.length / 3);
      report.push(
        [
          name,
          o.material.name,
          src.length / 3,
          ...f,
          ...levels.map((l) => l.error),
        ].join(" "),
      );
      if (f[2] < (src.length * 0.8) / 3)
        entries.set(meshKey(g), { count, levels });
    });
  const blocks = [];
  const words = (...v) => blocks.push(Buffer.from(new Uint16Array(v).buffer));
  words(2, entries.size);
  for (const [key, { count, levels }] of entries) {
    // Keep the compact layout for existing props. Large scans and meshes
    // with more than 65k triangles per level need wide counts and indices.
    const wide =
      count > 65535 || levels.some((l) => l.indices.length / 3 > 65535);
    const Index = wide ? Uint32Array : Uint16Array;
    if (wide) words(key, key >>> 16, 0, count, count >>> 16);
    else words(key, key >>> 16, count);
    for (const { indices, error } of levels) {
      const n = indices.length / 3;
      if (wide) words(n, n >>> 16, error);
      else words(n, error);
      const delta = new Index(indices.length);
      for (let i = 0; i < indices.length; i++)
        delta[i] = indices[i] - (indices[i - 1] ?? 0);
      blocks.push(Buffer.from(delta.buffer));
    }
  }
  const data = gzipSync(Buffer.concat(blocks), { level: 9 });
  return { data, report, count: entries.size };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { data, report, count } = await bakeSiteDetail();
  console.log(report.join("\n"));
  console.log(count, "meshes,", data.length, "bytes");
  writeFileSync(process.argv[2] ?? "public/ridge/site-detail.bin", data);
}
