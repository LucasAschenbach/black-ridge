import {
  BufferAttribute,
  BufferGeometry,
  Frustum,
  Matrix4,
  Sphere,
} from "three";

import { detailHeight, loadLevels, meshKey, viewOf } from "./mesh-levels.js";
export { meshKey, unpackLevels } from "./mesh-levels.js";
export const loadActorDetail = () => loadLevels("actor");

// Height in target pixels of a standing operator at this depth. Use a
// different history per camera, so mirrors and the magnifier cannot make
// the main image chatter. Switch up a little earlier than switching down.
const thresholds = [395, 173, 77];
// These are separate draw calls for details smaller than a pixel at the
// two furthest bands. Keep them on nearby actors and inside the scope.
const smallParts = new Set([
  "Coating", "Eyelashes001_rig", "Trigger", "Shell lifter",
  "ChargingHandleGeometry", "Scale", "Diopter stop", "Turned lip",
  "Mount hardware", "Machined edges", "Ocular lens", "Objective lens",
]);
export function actorLevel(pixels, previous) {
  let level = 0;
  while (
    level < thresholds.length &&
    pixels < thresholds[level] * (previous <= level ? 0.9 : 1)
  )
    level++;
  return level;
}

// Measured from the root of the live rig. The trailing boot in a crawl
// sweeps a 1.58 m radius, farther than the muzzle at full lean. Allow
// some margin for the stride and the slab under the feet. Falling actors
// can move farther off the root during their animation.
export function actorBounds(actor, sphere) {
  sphere.center.copy(actor.root.position);
  sphere.center.y += 0.92;
  sphere.radius = actor.hp > 0 ? 1.7 : 2.6;
  return sphere;
}

// Only the animated silhouette contributes to the sun map. Compact the
// referenced vertices of the small meshes into one depth draw per outfit.
// Face expressions are sub-texel here. The eye and mirror still use them.
function depthBody(parts) {
  const positions = [],
    joints = [],
    weights = [],
    indices = [];
  for (const part of parts) {
    const { position, skinIndex, skinWeight } = part.attributes;
    const remap = new Int32Array(position.count).fill(-1);
    const count = Math.min(part.drawRange.count, part.index.count);
    for (let i = 0; i < count; i++) {
      const v = part.index.getX(i);
      if (remap[v] === -1) {
        remap[v] = positions.length / 3;
        positions.push(position.getX(v), position.getY(v), position.getZ(v));
        for (let j = 0; j < 4; j++) {
          joints.push(skinIndex.getComponent(v, j));
          weights.push(skinWeight.getComponent(v, j));
        }
      }
      indices.push(remap[v]);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint16Array(joints), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array(weights), 4),
  );
  return geometry;
}

// One temporary view per source and level, shared across every seat. Only
// the triangle list changes. Restore it before any simulation or ray test.
export function setActorDetail(world, cast, pool, local, table) {
  if (!table) return;
  const meshes = new WeakMap(),
    history = new WeakMap();
  function views(geometry) {
    if (!meshes.has(geometry)) {
      const pos = geometry.attributes.position;
      const entry =
        pos && (geometry.index?.count ?? pos.count) >= 1500
          ? table.get(meshKey(geometry))
          : null;
      const levels =
        entry && entry.count === pos.count
          ? entry.levels.map((level, i) => viewOf(geometry, level, i + 1))
          : null;
      meshes.set(geometry, levels);
    }
    return meshes.get(geometry);
  }
  const changed = [],
    originals = [],
    hidden = [];
  function swap(o, geometry) {
    changed.push(o);
    originals.push(o.geometry);
    o.geometry = geometry;
  }
  let level;
  function select(o) {
    if (!o.isMesh) return;
    if (world.userData?.mobile && level >= 2 && !o.children.length && smallParts.has(o.name)) {
      o.visible = false;
      hidden.push(o);
      return;
    }
    const variants = views(o.geometry);
    if (!variants) return;
    swap(o, variants[level - 1]);
  }
  const frustum = new Frustum(),
    matrix = new Matrix4(),
    bounds = new Sphere();
  function selectEye(renderer, scene, camera, target) {
    if (!cast.visible || !camera.isPerspectiveCamera) return;
    let last = history.get(camera);
    if (!last) history.set(camera, (last = []));
    const reflected = camera.layers.isEnabled(3);
    const height = detailHeight(renderer, target, camera);
    const focal = 0.5 * height * camera.projectionMatrix.elements[5];
    const inverse = camera.matrixWorldInverse;
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, inverse),
    );
    for (let i = 0; i < pool.length; i++) {
      const f = pool[i];
      if (!f.root.visible) continue;
      const { center } = actorBounds(f, bounds);
      // Captures and preview cameras can also render without site culling.
      if (!frustum.intersectsSphere(bounds)) {
        f.root.visible = false;
        hidden.push(f.root);
        continue;
      }
      const depth = -center.applyMatrix4(inverse).z;
      let pixels = (1.93 * focal) / Math.max(0.1, depth);
      if (world.userData?.mobile && pixels < 300) pixels *= .8;
      level = last[i] = actorLevel(pixels, last[i]);
      if (reflected) level = Math.max(1, level);
      if (level) f.root.traverseVisible(select);
    }
    if (reflected && local.root.visible) {
      level = 1;
      local.root.traverseVisible(select);
    }
  }
  const actors = [...pool, local],
    skins = [],
    bodies = new WeakMap();
  function gather(o) {
    if (o.isSkinnedMesh && o.castShadow) skins.push(o);
    // At the smaller atlas size the gun parts cast sub-texel shadows.
    // The full skinned silhouette (including arms and gear) still casts.
    else if (world.userData?.mobile && o.isMesh && o.castShadow && !o.children.length) {
      o.visible = false;
      hidden.push(o);
    }
    else select(o);
  }
  function compatible(o) {
    const first = skins[0];
    return (
      o.skeleton === first.skeleton &&
      o.bindMatrix.equals(first.bindMatrix) &&
      o.bindMatrixInverse.equals(first.bindMatrixInverse) &&
      !o.children.length &&
      o.geometry.index &&
      (o.geometry.index.count < 1500 || views(o.geometry))
    );
  }
  function selectSun() {
    // At this atlas scale even a standing operator is only ~90 texels tall.
    level = 3;
    for (const { root } of actors) {
      if (!root.visible) continue;
      skins.length = 0;
      root.traverseVisible(gather);
      const base = skins.find((o) => o.material.name === "operator");
      if (!base || !skins.every(compatible)) {
        skins.forEach(select);
        continue;
      }
      const source = base.geometry;
      if (!bodies.has(source))
        bodies.set(
          source,
          depthBody(skins.map((o) => views(o.geometry)?.[2] ?? o.geometry)),
        );
      swap(base, bodies.get(source));
      for (const mesh of skins)
        if (mesh !== base) {
          mesh.visible = false;
          hidden.push(mesh);
        }
    }
  }
  function restore() {
    for (let i = 0; i < changed.length; i++) changed[i].geometry = originals[i];
    for (const root of hidden) root.visible = true;
    changed.length = originals.length = hidden.length = 0;
  }
  // Prepare the roster before the first frame. Later loadouts follow the
  // same path, including a distinct silhouette when the holster is empty.
  selectSun();
  restore();
  world.onBeforeRender = selectEye;
  cast.onBeforeRender = selectSun;
  world.onAfterRender = cast.onAfterRender = restore;
}
