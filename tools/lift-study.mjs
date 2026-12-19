// Decode the same meshopt geometry and traversal order as the game, leaving
// compressed images untouched. Write vertex positions/normals, then indices.
import { readFileSync, writeFileSync } from "node:fs";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import * as T from "three";
const file = readFileSync("public/assets/forklift.glb");
const end = 20 + file.readUInt32LE(12);
const json = JSON.parse(file.subarray(20, end));
delete json.textures;
delete json.images;
json.materials = json.materials.map(({ name }) => ({ name }));
const header = Buffer.from(JSON.stringify(json));
const length = (header.length + 3) & ~3;
const glb = Buffer.concat([
  file.subarray(0, 20),
  header,
  Buffer.alloc(length - header.length, 32),
  file.subarray(end),
]);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(length, 12);
const { scene } = await new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(
    glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length),
    "",
  );
const bounds = new T.Box3().setFromObject(scene);
const size = bounds.getSize(new T.Vector3()),
  center = bounds.getCenter(new T.Vector3());
const fit = new T.Matrix4()
  .makeScale(1.48 / size.x, 2.52 / size.y, 4.15 / size.z)
  .multiply(
    new T.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z),
  );
const vertices = [],
  indices = [];
scene.traverse((o) => {
  if (!o.isMesh) return;
  const m = fit.clone().multiply(o.matrixWorld);
  const nm = new T.Matrix3().getNormalMatrix(m);
  const { position, normal } = o.geometry.attributes;
  const base = vertices.length / 6;
  for (let i = 0; i < position.count; i++) {
    const p = new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(m);
    const n = new T.Vector3()
      .fromBufferAttribute(normal, i)
      .applyNormalMatrix(nm);
    vertices.push(...p, ...n);
  }
  for (const i of o.geometry.index.array) indices.push(i + base);
});
const parts = [
  new Uint32Array([vertices.length / 6, indices.length]),
  new Float32Array(vertices),
  new Uint32Array(indices),
];
writeFileSync(
  process.argv[2],
  Buffer.concat(parts.map((p) => Buffer.from(p.buffer))),
);
console.log(vertices.length / 6, indices.length / 3);
