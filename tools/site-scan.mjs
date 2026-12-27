// Prepare an indexed, static glTF for a new instanced site prop. Pack only
// the triangle lists separately. UV seams, tangent bases and lighting stay
// attached to the original vertices at all distances.
import assert from "node:assert/strict";
import {
  copyFileSync,
  constants,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { BufferAttribute } from "three";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";
import { indexKey, meshKey, viewOf } from "../src/render/mesh-levels.js";
import { surfaceSimplifier } from "./site-detail.mjs";
import { parseProp, readBuffer } from "./site-models.mjs";

function localName(uri) {
  const name = decodeURIComponent(uri || "");
  assert(
    name &&
      !/[:\\?#]/.test(name) &&
      name.split("/").every((p) => p && p !== "." && p !== ".."),
    "Expected a local glTF resource in the source directory: " + uri,
  );
  return name;
}

// Each view begins on a four-byte boundary, including the view following
// an odd number of triangles stored with unsigned short indices.
function pack(json, index, uri, chunks) {
  const pieces = [];
  let length = 0;
  json.bufferViews.forEach((v, i) => {
    if (v.buffer !== index) return;
    const bytes = chunks[i];
    const pad = (4 - (length % 4)) % 4;
    pieces.push(Buffer.alloc(pad), bytes);
    v.byteOffset = length + pad;
    v.byteLength = bytes.length;
    length = v.byteOffset + bytes.length;
  });
  json.buffers[index] = { uri, byteLength: length };
  return Buffer.concat(pieces);
}

export async function prepareScan(file) {
  const name = basename(file, ".gltf");
  const json = JSON.parse(readFileSync(file, "utf8"));
  assert(
    json.asset.version === "2.0" &&
      json.buffers.length === 1 &&
      !json.skins?.length &&
      !json.animations?.length &&
      !json.accessors.some((a) => a.sparse) &&
      !json.bufferViews.some((v) => v.extensions || v.buffer !== 0) &&
      !json.meshes.some((m) =>
        m.primitives.some(
          (p) => p.targets || p.extensions?.KHR_draco_mesh_compression,
        ),
      ),
    "Export a static, uncompressed glTF 2.0 with one local binary buffer",
  );
  const bytes = readBuffer(join(dirname(file), localName(json.buffers[0].uri)));
  const { scene, parser } = await parseProp(json, () => bytes);
  await MeshoptSimplifier.ready;
  const chunks = json.bufferViews.map((v) =>
    Buffer.from(bytes, v.byteOffset ?? 0, v.byteLength),
  );
  const parts = [];
  const seen = new Set();
  const primitives = json.meshes.flatMap((m) => m.primitives);
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const { meshes, primitives: i } = parser.associations.get(node);
    const primitive = json.meshes[meshes].primitives[i];
    const g = node.geometry;
    if (
      seen.has(primitive) ||
      (primitive.mode ?? 4) !== 4 ||
      !g.index ||
      g.index.count < 12000 ||
      !g.attributes.normal
    )
      return;
    seen.add(primitive);
    const src = json.accessors[primitive.indices];
    const view = json.bufferViews[src.bufferView];
    // Other primitives may use a shared accessor or view. Never replace
    // somebody else's data when only one surface is being simplified.
    if (
      ![5123, 5125].includes(src.componentType) ||
      (src.byteOffset ?? 0) ||
      view.byteStride ||
      json.accessors.some(
        (a) => a !== src && a.bufferView === src.bufferView,
      ) ||
      primitives.some((p) => p !== primitive && p.indices === primitive.indices)
    )
      return;
    const { indices, error } = surfaceSimplifier(g)(0.25, 0.0018, 1200);
    if (indices.length >= g.index.count * 0.85) return;
    const close = json.accessors.length;
    const full = g.index.array;
    const resident = new BufferAttribute(indices, 1);
    const key = meshKey(viewOf(g, { index: resident }));
    const cost = Math.max(1, Math.ceil(error * 1e6)) / 1e6;
    primitive.extras ??= {};
    primitive.extras.closeSurface = {
      accessor: close,
      key,
      error: cost,
      signature: indexKey(full),
    };
    json.accessors.push({
      bufferView: chunks.length,
      componentType: src.componentType,
      count: full.length,
      type: "SCALAR",
    });
    json.bufferViews.push({ buffer: 1, target: 34963 });
    chunks.push(Buffer.from(full.buffer, full.byteOffset, full.byteLength));
    chunks[src.bufferView] = Buffer.from(
      indices.buffer,
      indices.byteOffset,
      indices.byteLength,
    );
    src.count = indices.length;
    delete src.min;
    delete src.max;
    parts.push({
      mesh: meshes,
      primitive: i,
      original: full.length / 3,
      resident: indices.length / 3,
      error: cost,
    });
  });
  assert(
    parts.length,
    "No eligible indexed surface with a meaningful reduction",
  );
  const buffers = [
    pack(json, 0, name + ".bin", chunks),
    pack(json, 1, name + "_close.bin", chunks),
  ];
  return { json, buffers, parts };
}

export async function exportScan(file, target) {
  const { json, buffers, parts } = await prepareScan(file);
  const images = new Set(
    (json.images ?? [])
      .filter((i) => i.uri && !i.uri.startsWith("data:"))
      .map((i) => localName(i.uri)),
  );
  mkdirSync(dirname(target), { recursive: true });
  // Refuse to overwrite either the source asset or an earlier conversion.
  mkdirSync(target);
  for (const image of images) {
    const path = join(target, image);
    mkdirSync(dirname(path), { recursive: true });
    copyFileSync(join(dirname(file), image), path, constants.COPYFILE_EXCL);
  }
  for (const [i, b] of json.buffers.entries())
    writeFileSync(join(target, b.uri), buffers[i], { flag: "wx" });
  writeFileSync(join(target, basename(file)), JSON.stringify(json) + "\n", {
    flag: "wx",
  });
  return parts;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [file, target] = process.argv.slice(2);
  assert(
    file?.endsWith(".gltf") && target,
    "Usage: node tools/site-scan.mjs source.gltf new-output-directory",
  );
  console.table(await exportScan(file, target));
}
