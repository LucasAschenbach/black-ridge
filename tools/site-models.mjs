// Decode the same geometry the match uses without fetching any textures.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { parkLift } from "../src/world/props/forklift.js";
import { scenery } from "../src/world/district.js";

export const readBuffer = (path) => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

function geometryLoader() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register((parser) => ({
    name: "GeometryOnly",
    beforeRoot() {
      parser.json.materials = parser.json.materials?.map(({ name }) => ({
        name,
      }));
    },
  }));
  return loader;
}

// Parse only the geometry. Leave external buffers lazy so a close surface
// is not pulled in when baking the lighter levels of a resident mesh.
export function parseProp(json, read) {
  const loader = geometryLoader();
  loader.register((parser) => ({
    name: "LocalBuffer",
    beforeRoot() {
      parser.loadBuffer = async (i) => read(json.buffers[i], i);
    },
  }));
  return loader.parseAsync(JSON.stringify(json), "");
}

export async function* siteModels() {
  const loader = geometryLoader();
  const imports = [
    "concrete_road_barrier_02",
    "Barrel_01",
    "utility_box_01",
    "overhead_crane",
    "portable_generator",
    "exterior_aircon_unit",
  ];
  for (const name of [...imports, "forklift", ...Object.keys(scenery)]) {
    let source;
    if (imports.includes(name)) {
      const file = "public/assets/" + name + "/" + name + ".gltf";
      const json = JSON.parse(readFileSync(file, "utf-8"));
      source = (
        await parseProp(json, (b) => readBuffer(join(dirname(file), b.uri)))
      ).scene;
    } else {
      const path = name === "forklift" ? "assets" : "ridge";
      source = (
        await loader.parseAsync(
          readBuffer("public/" + path + "/" + name + ".glb"),
          "",
        )
      ).scene;
    }
    const root =
      name === "forklift"
        ? parkLift(source, readBuffer("public/lift.bin"))
        : source;
    yield { name, root };
  }
}
