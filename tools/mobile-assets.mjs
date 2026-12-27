// Run from the repository root with ImageMagick 7 after reauthoring maps.
// Produce the lower mip before transfer and decode. WebGL's maximum texture
// size only helps after the browser has already allocated the original.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { scenery } from "../src/world/district.js";

const manifest = new Set();
let bytesIn = 0,
  bytesOut = 0;
function save(file, original, data) {
  const relative = file.replace(/\.jpg$/, ".webp");
  const path = "public/mobile/" + relative;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  manifest.add("/" + file);
  bytesIn += original.length;
  bytesOut += data.length;
}

const tmp = mkdtempSync(tmpdir() + "/ridge-texture-");
const sourceFile = tmp + "/image";
const wrapper = tmp + "/basis.cjs";
process.on("exit", () => {
  for (const f of [sourceFile, wrapper]) if (existsSync(f)) unlinkSync(f);
  rmdirSync(tmp);
});
// The delivered WebGL transcoder has a CommonJS entry. Extract the lift's
// original top mip offline, avoiding a live 2K decode and the iOS compressed
// sub-image upload path. No external encoder or service is required.
copyFileSync("public/basis/basis_transcoder.js", wrapper);
const { default: basis } = await import(wrapper);
const engine = await basis({
  wasmBinary: readFileSync("public/basis/basis_transcoder.wasm"),
});
engine.initializeBasis();
function unpack(input) {
  const file = new engine.KTX2File(new Uint8Array(input));
  try {
    const w = file.getWidth(),
      h = file.getHeight();
    const rgba = new Uint8Array(w * h * 4);
    if (
      !file.startTranscoding() ||
      !file.transcodeImage(rgba, 0, 0, 0, 13, 0, -1, -1)
    )
      throw Error("Failed to transcode lift");
    return execFileSync(
      "magick",
      ["-size", w + "x" + h, "-depth", "8", "rgba:-", "png:-"],
      { input: rgba, maxBuffer: 24 << 20 },
    );
  } finally {
    file.close();
    file.delete();
  }
}
function mip(input, size, force = false) {
  writeFileSync(sourceFile, input);
  const magick = (...args) =>
    execFileSync("magick", args, { timeout: 30000, maxBuffer: 16 << 20 });
  const dims = magick("identify", "-ping", "-format", "%w %h", sourceFile)
    .toString()
    .split(" ");
  if (!force && Math.max(...dims) <= size) return input;
  return magick(
    sourceFile,
    "-strip",
    "-filter",
    "Mitchell",
    "-resize",
    size + "x" + size + ">",
    "-define",
    "webp:method=4",
    "-quality",
    "90",
    "webp:-",
  );
}

function map(file, size) {
  const source = readFileSync("public/" + file);
  const bytes = mip(source, size);
  if (source !== bytes) save(file, source, bytes);
}

// Replace only embedded image spans, retaining even the compressed meshopt
// streams byte for byte. Offset corrections must include extension buffers.
function model(file, limit) {
  const source = readFileSync("public/" + file);
  const end = 20 + source.readUInt32LE(12);
  const json = JSON.parse(source.subarray(20, end));
  const bin = source.subarray(end + 8, end + 8 + json.buffers[0].byteLength);
  const edits = [];
  const basis = file === "assets/forklift.glb";
  if (basis) {
    for (const field of ["extensionsUsed", "extensionsRequired"])
      json[field] = json[field].map((k) =>
        k === "KHR_texture_basisu" ? "EXT_texture_webp" : k,
      );
    for (const { extensions } of json.textures) {
      extensions.EXT_texture_webp = extensions.KHR_texture_basisu;
      delete extensions.KHR_texture_basisu;
    }
  }
  const channels = new Map();
  for (const mat of json.materials ?? []) {
    const pbr = mat.pbrMetallicRoughness;
    for (const [type, info] of [
      ["orm", mat.occlusionTexture],
      ["orm", pbr?.metallicRoughnessTexture],
      ["normal", mat.normalTexture],
      ["color", pbr?.baseColorTexture],
    ]) {
      const source =
        json.textures?.[info?.index]?.extensions?.EXT_texture_webp?.source;
      if (source !== undefined) channels.set(source, type);
    }
  }
  for (const [id, image] of (json.images ?? []).entries()) {
    if (image.uri || (!basis && image.mimeType !== "image/webp")) continue;
    const view = json.bufferViews[image.bufferView];
    if (view.buffer !== 0) throw Error("Unexpected image buffer in " + file);
    const start = view.byteOffset ?? 0;
    const original = bin.subarray(start, start + view.byteLength);
    const bytes = mip(
      basis ? unpack(original) : original,
      limit(image.name ?? "", channels.get(id)),
      basis,
    );
    image.mimeType = "image/webp";
    if (bytes === original) continue;
    // Keep every following address aligned to the same 4-byte boundary.
    const delta = 4 * Math.ceil((bytes.length - original.length) / 4);
    edits.push({
      start,
      end: start + original.length,
      bytes,
      delta,
      padding: original.length + delta - bytes.length,
    });
    view.byteLength = bytes.length;
  }
  if (!edits.length) return;
  edits.sort((a, b) => a.start - b.start);
  const sections = [];
  let cursor = 0;
  for (const edit of edits) {
    if (edit.start < cursor) throw Error("Overlapping spans in " + file);
    sections.push(
      bin.subarray(cursor, edit.start),
      edit.bytes,
      Buffer.alloc(edit.padding),
    );
    cursor = edit.end;
  }
  sections.push(bin.subarray(cursor));
  for (const view of json.bufferViews) {
    for (const span of [view, view.extensions?.EXT_meshopt_compression]) {
      if (!span || span.buffer !== 0 || !span.byteOffset) continue;
      const offset = span.byteOffset;
      for (const edit of edits)
        if (edit.end <= offset) span.byteOffset += edit.delta;
    }
  }
  const bytes = Buffer.concat(sections);
  json.buffers[0].byteLength = bytes.length;
  const header = Buffer.from(source.subarray(0, 20));
  const binaryHeader = Buffer.from(source.subarray(end, end + 8));
  const data = Buffer.from(JSON.stringify(json));
  const pad = (b, fill) =>
    Buffer.concat([b, Buffer.alloc(-b.length & 3, fill)]);
  const result = Buffer.concat([
    header,
    pad(data, 32),
    binaryHeader,
    pad(bytes, 0),
  ]);
  result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE((data.length + 3) & ~3, 12);
  result.writeUInt32LE((bytes.length + 3) & ~3, 20 + result.readUInt32LE(12));
  save(file, source, result);
}

model("assets/forklift.glb", (_, type) => (type === "color" ? 768 : 512));
for (const name of ["asphalt_02", "concrete_wall_004"])
  for (const field of ["diff", "nor_gl"])
    map(name + field + ".jpg", field === "diff" ? 768 : 512);
for (const file of readdirSync("public/assets"))
  if (
    /^(concrete_floor|concrete_moss|corrugated_iron|rough_linen|rusty_metal).*\.jpg$/.test(
      file,
    )
  )
    map("assets/" + file, file.includes("rough") ? 256 : 512);
for (const name of [
  "concrete_road_barrier_02",
  "Barrel_01",
  "utility_box_01",
  "utility_box_02",
  "overhead_crane",
  "portable_generator",
  "exterior_aircon_unit",
  "grass_bermuda_01",
]) {
  const dir =
    (name === "utility_box_02" ? "yard_assets/" : "assets/") + name + "/";
  const mesh = JSON.parse(readFileSync("public/" + dir + name + ".gltf"));
  for (const { uri } of mesh.images)
    if (uri && !manifest.has("/" + dir + uri))
      map(
        dir + uri,
        name.startsWith("concrete") ? 512 : name === "Barrel_01" ? 384 : 320,
      );
}
for (const [name, n] of Object.entries({
  weather: 1536,
  basin: 1280,
  alps: 1024,
  "alps-slope": 768,
  treeline: 768,
  squall: 768,
  bark: 384,
  silt: 512,
  setts: 768,
  porosity: 384,
  "steel-wear": 768,
  "steel-normal": 512,
  "rain-glass": 768,
  verge: 384,
  "verge-normal": 384,
  hedera: 512,
  "hedera-normal": 384,
}))
  map("ridge/" + name + ".webp", n);
for (const name of Object.keys(scenery))
  model("ridge/" + name + ".glb", (_, type) => (type === "color" ? 384 : 256));
for (const suit of ["rook", "gray", "flint", "vale"])
  model("ridge/" + suit + ".glb", (name, type) =>
    /^(Eyes|Eyelashes)/.test(name)
      ? 160
      : type === "orm" || /emission|^Skin/i.test(name)
        ? 256
        : name === "uniform color"
          ? 768
          : name.startsWith("uniform") || name.startsWith("HeadGear")
            ? 512
            : 384,
  );
for (const name of [
  "vss",
  "mp5a5",
  "680",
  "scarl",
  "kestrel",
  "onyx",
  "shotgun",
  "optics",
])
  model("view/" + name + ".glb", (_, type) =>
    type === "orm"
      ? 320
      : name === "optics"
        ? 1024
        : type === "normal" ||
            name === "onyx" ||
            name === "kestrel" ||
            name === "shotgun"
          ? 512
          : 640,
  );
for (const name of ["arms_basecolor", "arms_normal", "beads"])
  map("view/" + name + ".webp", 768);
writeFileSync(
  "src/render/mobile-assets.json",
  JSON.stringify([...manifest].sort(), null, 2) + "\n",
);
console.log(
  manifest.size,
  "variants,",
  (bytesIn / 1e6).toFixed(1),
  "MB to",
  (bytesOut / 1e6).toFixed(1),
  "MB",
);
