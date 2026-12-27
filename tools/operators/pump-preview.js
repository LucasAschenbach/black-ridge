import * as T from "three";

// The reference pump has a plain ribbed slide. The in-game version also
// has a rail, mounting plate and vertical handle, all in the same mesh.
// Drop those three connected components on the studio clone only.
// A cut across the faces at y = 0 would leave the tops of the mounts.
function plainSlide(source) {
  const pos = source.getAttribute("position");
  const idx = source.index.array;
  const parent = new Int32Array(pos.count);
  const same = new Map();
  function find(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < pos.count; ++i) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].join("/");
    if (!same.has(key)) same.set(key, i);
    parent[i] = same.get(key);
  }
  for (let j = 0; j < idx.length; j += 3) {
    const root = find(idx[j]);
    parent[find(idx[j + 1])] = parent[find(idx[j + 2])] = root;
  }
  const extras = new Set();
  for (let i = 0; i < pos.count; ++i) {
    if (pos.getY(i) < 0) extras.add(find(i));
  }
  const geometry = new T.BufferGeometry();
  for (const [k, attr] of Object.entries(source.attributes))
    geometry.setAttribute(k, attr);
  geometry.setIndex(
    new T.BufferAttribute(
      idx.filter((i) => !extras.has(find(i))),
      1,
    ),
  );
  return geometry;
}

const slides = new WeakMap();
export function pumpPreview(prop) {
  const pump = prop.getObjectByName("Pump");
  const source = pump.geometry;
  if (!slides.has(source)) slides.set(source, plainSlide(source));
  pump.geometry = slides.get(source);
  prop.traverse((part) => {
    if (!part.isMesh || part.material.name !== "Model 680") return;
    const steel = part.material.clone();
    steel.color.multiply(new T.Color(0.36, 0.38, 0.41));
    steel.roughness = 0.91;
    part.material = steel;
  });
  // Local to the pump. The usual cycle and shell handling still apply.
  prop.userData.cradle = {
    // Curl the support elbow as the butt comes up. The horizontal ribs
    // allow the glove to settle one hand-width closer to the receiver.
    pull: 0.111,
    reach: 0.5,
    contact: [0, 0.068, -0.348],
    offset: [-0.11247, -0.03974, 0.0358],
    cant: [0.056, -0.118, 0.189],
    Thumb: [
      [0.701, 0.426, -0.12],
      [-0.235, -0.014, 0.562],
      [-0.494, -0.034, -0.157],
    ],
    Index: [-0.017, 1.482, 0.694, -0.067],
    Middle: [0.642, 1.044, 0.445, -0.03],
    Ring: [0.873, 0.789, 0.773, 0.019],
    Pinky: [0.439, 1.198, 0.325, -0.059],
  };
}
