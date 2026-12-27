// Geometry-only input for the offline bake and its asset tests.
import { readFileSync } from "node:fs";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import {
  batchWeapon,
  detailPump,
  detailSidearm,
  detailVss,
} from "../../src/weapons/weapon-detail.js";
import { partModel } from "../../src/weapons/field-parts.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register((parser) => ({
  name: "GeometryOnly",
  beforeRoot() {
    parser.json.materials = parser.json.materials?.map(({ name }) => ({
      name,
    }));
  },
}));
export async function model(name) {
  const b = readFileSync("public/" + name + ".glb");
  return loader.parseAsync(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
    "",
  );
}

export async function* matchModels() {
  for (const name of ["rook", "gray", "vale", "flint"]) {
    const { scene } = await model("ridge/" + name);
    yield { name, root: scene, suit: true };
  }
  const optic = (await model("view/optics")).scene.getObjectByName("HoloOptic");
  yield { name: "holo", root: optic };
  // Assemble the same rigid parts as the game, without loading browser
  // textures or drawing dial markings on a canvas.
  const load = T.TextureLoader.prototype.load;
  T.TextureLoader.prototype.load = () => new T.Texture();
  try {
    for (const name of ["scarl", "mp5a5", "680", "vss", "onyx", "kestrel"]) {
      const { scene } = await model("view/" + name);
      if (name === "680") detailPump(scene);
      if (name === "vss") detailVss(scene, () => new T.MeshStandardMaterial());
      if (name === "kestrel") detailSidearm(scene);
      if (name === "vss" || name === "kestrel") batchWeapon(scene);
      const root =
        name === "680" ? scene : scene.getObjectByName("MuzzleSocket").parent;
      yield { name, root };
    }
    for (const name of [
      "brake",
      "bore",
      "weight",
      "stop",
      "ballast",
      "laser",
      "reflex",
      "prism",
      "wide",
      "extender",
    ])
      yield { name, root: partModel(name) };
  } finally {
    T.TextureLoader.prototype.load = load;
  }
}
