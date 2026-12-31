import { BufferAttribute, BufferGeometry } from "three";
import { assetURL } from "../asset-url.js";

// Keep the level of detail stable when Adaptive changes shading resolution.
// Mirrors and the magnifier still use their own viewport dimensions.
export function detailHeight(renderer, target, camera) {
  // The range can draw the half-height camera's selected triangles
  // directly to the full canvas, without upsampling or blurring them.
  if (import.meta.env?.DEV && !target && camera?.userData?.detailHeight)
    return camera.userData.detailHeight;
  return (
    target?.texture?.userData?.detailHeight ??
    target?.viewport?.w ??
    renderer.domElement.height
  );
}

// A stale close-detail buffer can have the right length and still point
// at the wrong vertices. Match its contents as well as the resident mesh.
export function indexKey(indices, key = indices.length) {
  for (let i = 0; i < indices.length; i++)
    key = Math.imul(key ^ indices[i], 16777619);
  return key >>> 0;
}

// The auxiliary index lists refer to vertices of the shipped meshes. Both
// the baker and the game see the geometry *after* glTF decoding and assembly.
// Ignore names (several receivers share them), and never apply an old list
// to a changed mesh when a model and its companion bake arrive separately.
export function meshKey(geometry) {
  const { position } = geometry.attributes;
  const index = geometry.index?.array;
  let key = position.count;
  for (let i = 0; i < position.count; i++) {
    key = Math.imul(key ^ Math.round(position.getX(i) * 1e5), 16777619);
    key = Math.imul(key ^ Math.round(position.getY(i) * 1e5), 16777619);
    key = Math.imul(key ^ Math.round(position.getZ(i) * 1e5), 16777619);
  }
  if (index) key = indexKey(index, key);
  return (key ^ (geometry.userData.stowedIndices || 0)) >>> 0;
}

// 16-bit words: version, mesh count, then (key low, key high, vertex count)
// followed by three levels of (triangle count, metadata, deltas).
// Metadata is a holster triangle count (actors) or error in ppm (site).
// A zero vertex count on a site mesh introduces 32-bit vertex and triangle
// counts and deltas for that mesh only. The error stays a single word.
export function unpackLevels(buffer, version = 1) {
  const words = new Uint16Array(buffer);
  if (words[0] !== version || !words[1])
    throw Error("Unknown mesh detail data");
  let offset = 2;
  const table = new Map();
  for (let n = 0; n < words[1]; n++) {
    const key = words[offset++] + words[offset++] * 65536;
    const short = words[offset++];
    const wide = version === 2 && short === 0;
    const count = wide ? words[offset++] + words[offset++] * 65536 : short;
    if (!count) throw Error("Invalid mesh vertex count");
    const levels = [];
    for (let i = 0; i < 3; i++) {
      const triangles = words[offset++] + (wide ? words[offset++] * 65536 : 0);
      const length = triangles * 3;
      const end = offset + 1 + length * (wide ? 2 : 1);
      const metadata = words[offset++];
      const stowed = version === 1 ? metadata * 3 : 0;
      if (!length || stowed >= length || end > words.length)
        throw Error("Invalid mesh detail range");
      // Wide entries need not begin on four-byte boundaries. Check the
      // entire byte range before allocating or decoding an index buffer.
      const indices = wide
        ? new Uint32Array(length)
        : words.subarray(offset, end);
      let value = 0;
      for (let j = 0; j < indices.length; j++) {
        value = wide
          ? (value + words[offset++] + words[offset++] * 65536) >>> 0
          : (value + indices[j]) & 65535;
        if (value >= count) throw Error("Invalid mesh detail vertex");
        indices[j] = value;
      }
      const index = new BufferAttribute(indices, 1);
      if (version === 2) {
        const error = metadata / 1e6;
        if (!metadata || error < (levels.at(-1)?.error ?? 0))
          throw Error("Invalid mesh error");
        levels.push({ index, error });
      } else levels.push({ index, stowed });
      offset = end;
    }
    table.set(key, { count, levels });
  }
  if (offset !== words.length || table.size !== words[1])
    throw Error("Inconsistent mesh detail data");
  return table;
}

export async function loadLevels(kind) {
  // A stale deployment, failed download or unsupported decoder should only
  // cost performance. The source models contain the complete meshes.
  try {
    const response = await fetch(assetURL("/ridge/" + kind + "-detail.bin"));
    if (!response.ok) throw Error("HTTP " + response.status);
    const data = response.body.pipeThrough(new DecompressionStream("gzip"));
    return unpackLevels(
      await new Response(data).arrayBuffer(),
      kind === "site" ? 2 : 1,
    );
  } catch (e) {
    console.warn(
      kind === "site" ? "Using full site meshes" : "Using full operator meshes",
      e,
    );
  }
}

export function viewOf(source, { index, stowed }, level = 0) {
  const geometry = new BufferGeometry();
  // The range inspector reads this while the per-camera index is bound.
  if (import.meta.env?.DEV) geometry.userData.detailLevel = level;
  geometry.index = index;
  geometry.attributes = source.attributes;
  geometry.morphAttributes = source.morphAttributes;
  geometry.morphTargetsRelative = source.morphTargetsRelative;
  geometry.boundingBox = source.boundingBox;
  geometry.boundingSphere = source.boundingSphere;
  if (stowed && source.drawRange.count < source.index.count)
    geometry.setDrawRange(0, index.count - stowed);
  return geometry;
}
