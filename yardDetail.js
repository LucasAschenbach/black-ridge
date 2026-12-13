import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// A compact electrical service point on the right edge of the south apron.
// Its worn face catches the opening view back toward the loading yard while
// staying clear of the straight spawn lane.
export async function yardDetail(world, renderer) {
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
  const frameMat = new T.MeshStandardMaterial({
    color: 0x353c3d,
    metalness: 0.68,
    roughness: 0.72,
  });
  const fadedYellow = new T.MeshStandardMaterial({
    color: 0xb38432,
    metalness: 0.18,
    roughness: 0.81,
  });
  const darkRubber = new T.MeshStandardMaterial({
    color: 0x24292b,
    roughness: 0.92,
  });
  const box = (geometry, material, px, py, pz, sx = 1, sy = 1, sz = 1) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(px, py, pz);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    detail.add(mesh);
    return mesh;
  };

  // A low steel plinth keeps the cabinet clear of rainwater and gives it a
  // convincing attachment point to the concrete apron.
  box(new T.BoxGeometry(0.87, 0.12, 0.59), frameMat, x, 0.08, z);
  const cabinet = scene.clone(true);
  cabinet.scale.setScalar(unit);
  cabinet.position.set(x, 0.14, z - 0.04);
  // Turn the panel toward the playable yard.
  cabinet.rotation.y = Math.PI;
  cabinet.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
      for (const material of Array.isArray(object.material)
        ? object.material
        : [object.material])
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
  });
  detail.add(cabinet);

  // Rain hood, cable drops, and a protected conduit make the single scanned
  // prop read as a working exterior installation from a few metres away.
  box(new T.BoxGeometry(1.02, 0.085, 0.68), frameMat, x, 1.72, z - 0.015);
  for (const dx of [-0.47, 0.47]) {
    const conduit = new T.Mesh(
      new T.CylinderGeometry(0.045, 0.045, 1.42, 10),
      frameMat,
    );
    conduit.position.set(x + dx, 0.88, z + 0.38);
    conduit.castShadow = true;
    conduit.receiveShadow = true;
    detail.add(conduit);
    box(
      new T.BoxGeometry(0.12, 0.08, 0.05),
      fadedYellow,
      x + dx,
      0.44,
      z + 0.35,
    );
    box(
      new T.BoxGeometry(0.12, 0.08, 0.05),
      fadedYellow,
      x + dx,
      1.33,
      z + 0.35,
    );
  }
  for (const yy of [0.46, 1.28])
    box(new T.BoxGeometry(0.9, 0.055, 0.62), darkRubber, x, yy, z + 0.01);

  const warning = new T.Mesh(
    new T.BoxGeometry(0.21, 0.17, 0.09),
    new T.MeshStandardMaterial({
      color: 0xe59a3b,
      emissive: 0xff8b20,
      emissiveIntensity: 0.16,
      roughness: 0.38,
    }),
  );
  warning.position.set(x + 0.51, 1.87, z - 0.02);
  warning.castShadow = true;
  detail.add(warning);

  // Mark the shallow work area without closing the east-west route.
  for (let i = 0; i < 4; i++) {
    const stripe = box(
      new T.BoxGeometry(0.31, 0.009, 0.055),
      fadedYellow,
      x - 0.53 + i * 0.35,
      0.008,
      z - 0.68,
    );
    stripe.rotation.y = (i % 2 ? -1 : 1) * 0.12;
    stripe.castShadow = false;
  }

  return detail;
}
