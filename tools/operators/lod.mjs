// Bake alternate index buffers. No textures, skeletons or vertex attributes
// are duplicated. Run after rebuilding the four match suits or field props.
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { Box3, Vector3 } from "three";
import { MeshoptSimplifier as simplify } from "three/addons/libs/meshopt_simplifier.module.js";
import { meshKey } from "../../src/render/actor-detail.js";
import { matchModels } from "./match-models.mjs";

function read(attribute, channels) {
  const data = new Float32Array(attribute.count * channels);
  for (let i = 0; i < attribute.count; i++)
    for (let k = 0; k < channels; k++)
      data[channels * i + k] = attribute.getComponent(i, k);
  return data;
}

// Give each heavily used bone its own channel. Comparing influence slots
// directly would confuse e.g. a bent arm and a rigid pouch both weighted
// entirely to their first, but different, joint. The solver sees the
// changing influences at elbows, hips, sleeve caps and cuffs.
function features(
  { attributes: { position, normal, uv, skinIndex, skinWeight } },
  uniform,
) {
  const influences = new Map();
  if (uniform) {
    for (let i = 0; i < position.count; i++)
      for (let j = 0; j < 4; j++) {
        const joint = skinIndex.getComponent(i, j);
        influences.set(
          joint,
          (influences.get(joint) || 0) + skinWeight.getComponent(i, j),
        );
      }
  }
  const channels = new Map(
    [...influences]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 27)
      .map(([id], i) => [id, i + 5]),
  );
  const stride = 5 + channels.size;
  const data = new Float32Array(position.count * stride);
  for (let i = 0, o = 0; i < position.count; i++, o += stride) {
    if (normal)
      for (let j = 0; j < 3; j++) data[o + j] = normal.getComponent(i, j);
    if (uv) {
      data[o + 3] = uv.getX(i);
      data[o + 4] = uv.getY(i);
    }
    if (uniform)
      for (let j = 0; j < 4; j++) {
        const col = channels.get(skinIndex.getComponent(i, j));
        if (col !== undefined) data[o + col] += skinWeight.getComponent(i, j);
      }
  }
  return { data, stride };
}

// Non-indexed machining details arrive as triangle soup. Weld coincident
// corners of the same surface while keeping seams and hard edges distinct.
function weld(positions, { data, stride }) {
  const map = new Map();
  return Uint16Array.from({ length: positions.length / 3 }, (_, i) => {
    const key = [
      ...positions.subarray(3 * i, 3 * i + 3),
      ...data.subarray(stride * i, stride * i + stride),
    ]
      .map((x) => Math.round(x * 1e6))
      .join(",");
    if (!map.has(key)) map.set(key, i);
    return map.get(key);
  });
}

// Protect radio leads and aerials. They are only a few mm across but
// span many pixels in profile. Find the connected pieces on the chest
// instead of depending on vertex offsets in a particular bake.
function protectLeads({ attributes: { position, _tailor: panel } }, indices) {
  const bounds = new Box3().setFromBufferAttribute(position);
  const size = new Vector3();
  const height = bounds.getSize(size).y;
  const parent = Uint32Array.from({ length: position.count }, (_, i) => i);
  function root(i) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  }
  const equipment = (i) => !panel.getX(i) && !panel.getY(i);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    if (!equipment(a)) continue;
    parent[root(indices[i + 1])] = root(a);
    parent[root(indices[i + 2])] = root(a);
  }
  const parts = new Map();
  for (const i of indices) {
    if (!equipment(i)) continue;
    const id = root(i);
    if (!parts.has(id)) parts.set(id, { box: new Box3(), count: 0 });
    const part = parts.get(id);
    part.count++;
    part.box.expandByPoint(size.fromBufferAttribute(position, i));
  }
  const leads = new Set();
  for (const [id, { box, count }] of parts) {
    if (
      count < 40 * 3 ||
      box.min.y < height * 0.58 ||
      box.max.y > height * 0.93
    )
      continue;
    const { x, y, z } = box.getSize(size).divideScalar(height);
    if (Math.max(x, y, z) > 0.048 && Math.min(x, y, z) < 0.025) leads.add(id);
  }
  return Uint8Array.from(parent, (i) => Number(leads.has(root(i))));
}

const settings = {
  operator: [0.48, 0.24, 0.14],
  Hood: [0.25, 0.105, 0.05],
  Skin: [0.68, 0.34, 0.18],
  Eyes: [0.68, 0.4, 0.24],
  "HeadGear.001": [0.32, 0.144, 0.069],
  "night vis goggles": [0.38, 0.18, 0.09],
  holo: [0.128, 0.048, 0.019],
  prop: [0.46, 0.25, 0.1],
};

function reduce(g, kind) {
  const pos = read(g.attributes.position, 3);
  assert(pos.length / 3 <= 65535, kind + " needs 32-bit indices");
  const attr = features(g, kind === "operator");
  const original = g.index?.array ?? weld(pos, attr);
  const split = original.length - (g.userData.stowedIndices || 0);
  const body = original.subarray(0, split),
    holstered = original.subarray(split);
  const cloth = kind === "operator";
  const keep = cloth ? protectLeads(g, body) : null;
  const levels = settings[kind].map((fraction, level) => {
    function simplifyPart(src, pistol) {
      if (!src.length) return src;
      const ratio = pistol ? [0.14, 0.06, 0.026][level] : fraction;
      const goal = 3 * Math.max(12, Math.round((ratio * src.length) / 3));
      const smooth = cloth && !pistol;
      const n = smooth ? 0.008 : 0.023,
        uv = smooth ? 0.175 : 0.11;
      const weights = [n, n, n, uv, uv, ...Array(attr.stride - 5).fill(0.038)];
      const flags = ["Prune", "RegularizeLight"];
      if (!g.attributes.skinIndex || pistol || (level === 2 && !smooth))
        flags.push("Permissive");
      const [indices] = simplify.simplifyWithAttributes(
        src,
        pos,
        3,
        attr.data,
        attr.stride,
        weights,
        smooth ? keep : null,
        Math.min(goal, src.length),
        [0.009, 0.019, 0.04][level],
        flags,
      );
      return indices;
    }
    const a = simplifyPart(body, false),
      b = simplifyPart(holstered, true);
    const indices = new Uint16Array(a.length + b.length);
    indices.set(a);
    indices.set(b, a.length);
    assert(a.length && (!holstered.length || b.length));
    return { indices, stowed: b.length };
  });
  return levels;
}

const entries = new Map();
const summary = [];
function bake(root, name, suit = false) {
  const row = { name, full: 0, medium: 0, far: 0, small: 0 };
  root.traverseVisible((o) => {
    if (!o.isMesh || o.material.name === "arms") return;
    const g = o.geometry,
      count = g.index?.count ?? g.attributes.position.count;
    row.full += count / 3;
    const key = meshKey(g);
    if (count >= 500 * 3 && !entries.has(key)) {
      const kind = suit ? o.material.name : name === "holo" ? "holo" : "prop";
      const levels = reduce(g, kind);
      entries.set(key, { count: g.attributes.position.count, levels });
      if (process.env.DETAIL)
        console.log(
          name,
          o.name,
          o.material.name,
          count / 3,
          ...levels.map((a) => a.indices.length / 3),
        );
    }
    const levels = entries.get(key)?.levels;
    for (const [i, tag] of ["medium", "far", "small"].entries())
      row[tag] += (levels?.[i].indices.length ?? count) / 3;
  });
  summary.push(row);
}

await simplify.ready;
for await (const { name, root, suit } of matchModels()) bake(root, name, suit);

const blocks = [];
const words = (...values) =>
  blocks.push(Buffer.from(new Uint16Array(values).buffer));
words(1, entries.size);
for (const [key, { count, levels }] of entries) {
  words(key, key >>> 16, count);
  for (const { indices, stowed } of levels) {
    assert(indices.length / 3 <= 65535 && indices.length % 3 === 0);
    words(indices.length / 3, stowed / 3);
    // Adjacent triangles usually reuse vertices. Encode differences mod
    // 65536 so the small steps across a panel compress together.
    const delta = indices.map((value, i) => value - (indices[i - 1] ?? 0));
    blocks.push(Buffer.from(delta.buffer));
  }
}
const packed = gzipSync(Buffer.concat(blocks), { level: 9 });
console.table(summary);
console.log(entries.size, "meshes,", packed.length, "bytes");
writeFileSync(process.argv[2] ?? "public/ridge/actor-detail.bin", packed);
