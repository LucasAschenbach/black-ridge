// Keep the full animation library as an art source. Ship just the curves
// consumed by createActor, without loading its unused reference soldier.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const source = readFileSync("public/ridge/actor.glb");
const end = 20 + source.readUInt32LE(12);
const { nodes, animations, scene, scenes, bufferViews, accessors } = JSON.parse(
  source.toString("utf8", 20, end),
);
const clips = new Set([
  "aim_idle",
  "aim_walk",
  "aim_run",
  "ready_idle",
  "ready_walk",
  "mocap_walk_B",
  "mocap_walk_L",
  "mocap_walk_R",
  "death",
]);
const used = animations.filter((c) => clips.has(c.name.split("@")[0]));
assert.equal(used.length, clips.size);
for (const node of nodes) {
  delete node.mesh;
  delete node.skin;
}

// Each track in this GLB is a tightly packed float array. Copy the exact
// bytes including the time axis, sharing any repeated accessors.
const remap = new Map(),
  curves = [],
  blocks = [];
let length = 0;
function copy(id) {
  if (remap.has(id)) return remap.get(id);
  const a = accessors[id],
    view = bufferViews[a.bufferView];
  const channels = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
  assert(channels && a.componentType === 5126 && !view.byteStride && !a.sparse);
  const start = end + 8 + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const size = 4 * a.count * channels;
  blocks.push(source.subarray(start, start + size));
  remap.set(id, curves.length);
  curves.push({ ...a, bufferView: 0, byteOffset: length });
  length += size;
  return remap.get(id);
}
for (const clip of used)
  for (const s of clip.samplers) {
    s.input = copy(s.input);
    s.output = copy(s.output);
  }
const json = JSON.stringify({
  asset: { version: "2.0", generator: "tools/operators/motion.mjs" },
  nodes,
  scene,
  scenes,
  animations: used,
  accessors: curves,
  bufferViews: [{ buffer: 0, byteLength: length }],
  buffers: [{ byteLength: length }],
});
const header = Buffer.from(json + " ".repeat(-Buffer.byteLength(json) & 3));
const words = (...values) => Buffer.from(new Uint32Array(values).buffer);
const glb = Buffer.concat([
  words(0x46546c67, 2, 28 + header.length + length, header.length, 0x4e4f534a),
  header,
  words(length, 0x004e4942),
  ...blocks,
]);
assert.equal(glb.length, glb.readUInt32LE(8));
writeFileSync(process.argv[2] ?? "public/ridge/actor-motion.glb", glb);
console.log(used.length, "clips,", glb.length, "bytes");
