import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// A compact electrical service point on the right edge of the south apron.
// Its worn face catches the opening view back toward the loading yard while
// staying clear of the straight spawn lane.
export async function yardDetail(world, renderer, finish) {
  const loader = new GLTFLoader();
  const { scene } = await loader.loadAsync(
    "/yard_assets/utility_box_02/utility_box_02.gltf",
  );
  const bounds = new T.Box3().setFromObject(scene);
  const size = bounds.getSize(new T.Vector3());
  const unit = 1.48 / size.y;
  const detail = new T.Group();
  detail.name = "south-apron-electrical-service";
  world.add(detail);

  const x = 5.35;
  const z = 16.65;
  const cabinet = scene.clone(true);
  cabinet.scale.setScalar(unit);
  cabinet.position.set(x, 0.14, z);
  // Turn the panel toward the playable yard.
  cabinet.rotation.y = Math.PI;
  cabinet.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
      for (const material of Array.isArray(object.material)
        ? object.material
        : [object.material]) {
        finish(material);
        for (const map of [
          material.map,
          material.normalMap,
          material.roughnessMap,
        ])
          if (map)
            map.anisotropy = Math.min(
              8,
              renderer.capabilities.getMaxAnisotropy(),
            );
      }
    }
  });
  detail.add(cabinet);

  return detail;
}
