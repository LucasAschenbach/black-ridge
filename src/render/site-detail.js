import {
  InstancedMesh,
  DynamicDrawUsage,
  IcosahedronGeometry,
  OctahedronGeometry,
} from "three";
import { indexKey, meshKey, viewOf } from "./mesh-levels.js";

const hidden = 255;
const closeSurfaces = new WeakMap();

// A scan can supply a finer triangle list in a separate glTF buffer.
// The ordinary primitive stays resident for bullets, sunlight and fallback.
// All copies of the scan share a single request and the same vertex data.
export function registerCloseSurface(node, parser) {
  const source = node.geometry;
  // Primitive extras follow their geometry even when multiple materials
  // on the same glTF node become separate draw calls.
  const extra = source?.userData.closeSurface ?? node.userData.closeSurface;
  if (!extra || !source?.index || closeSurfaces.has(source)) return;
  const { accessor, error, key, signature } = extra;
  if (
    !(error > 0) ||
    !Number.isInteger(accessor) ||
    accessor < 0 ||
    meshKey(source) !== key
  )
    return;
  const geometry = viewOf(source, { index: null }, -1);
  let pending;
  async function fetchIndex() {
    const index = await parser.getDependency("accessor", accessor);
    if (
      index.itemSize !== 1 ||
      index.normalized ||
      index.count % 3 ||
      index.count <= source.index.count ||
      !(
        index.array instanceof Uint16Array || index.array instanceof Uint32Array
      ) ||
      index.array.some((i) => i >= source.attributes.position.count) ||
      (signature !== undefined && indexKey(index.array) !== signature)
    )
      throw Error("Invalid close surface indices");
    geometry.index = index;
  }
  const load = () => {
    pending ??= fetchIndex()
      .catch((e) => {
        console.warn("Keeping the resident surface", e);
      })
      .finally(() => {
        // Only this one request needs the glTF parser and its caches.
        parser = null;
      });
    return pending;
  };
  const detail = { error, geometry, load };
  closeSurfaces.set(source, detail);
  return detail;
}

// Compare estimated object-space error with a pixel budget. Keep history
// per camera, including a 15% dead band so a stationary silhouette doesn't
// chatter as the player breathes or the lens moves through its eye box.
export function siteLevel(levels, pixels, previous, pass) {
  const budget = pass === 1 ? 1.15 : pass === 2 ? 0.52 : 0.72;
  let i = 0;
  while (
    i < levels.length &&
    pixels * levels[i].error < budget * (previous <= i ? 0.85 : 1)
  )
    i++;
  return i;
}

export function instanceLevels(mesh, ranges, table) {
  const source = mesh.geometry,
    matrix = mesh.instanceMatrix,
    color = mesh.instanceColor,
    capacity = mesh.count;
  const chips = mesh.userData.chipDetail;
  let levels, geometries, close;
  if (chips) {
    // At a few pixels per fragment retain volume and the individual tint.
    // The full irregular stones remain active around the player's feet.
    levels = [{ error: 0.072 }, { error: 0.19 }];
    geometries = [
      source,
      new IcosahedronGeometry(0.51),
      new OctahedronGeometry(0.54),
    ];
    if (import.meta.env?.DEV) {
      geometries[1].userData.detailLevel = 1;
      geometries[2].userData.detailLevel = 2;
    }
  } else {
    if (
      !source.index ||
      source.index.count < 3000 ||
      source.groups.length ||
      source.drawRange.start ||
      source.drawRange.count < source.index.count
    )
      return;
    const entry = table.get(meshKey(source));
    if (!entry || entry.count !== source.attributes.position.count) return;
    levels = entry.levels;
    geometries = [source, ...levels.map((l, i) => viewOf(source, l, i + 1))];
    close = closeSurfaces.get(source);
    if (close && close.error < levels[0].error) {
      levels = [close, ...levels];
      geometries.unshift(close.geometry);
    } else close = null;
  }

  // Group only the visible instances at a given detail into a draw. Reuse
  // the source object for the first group so the common case adds no calls.
  const extras = [],
    views = [];
  const createView = () => ({
    choices: new Uint8Array(ranges.length).fill(hidden),
    bands: geometries.map((geometry) => ({
      geometry,
      count: 0,
      matrices: null,
      colors: null,
    })),
  });

  function pack({ choices, bands }) {
    for (const band of bands) band.count = 0;
    for (const cell of ranges) {
      const band = bands[choices[cell.id]];
      if (!band) continue;
      band.matrices ??= matrix.clone().setUsage(DynamicDrawUsage);
      band.matrices.array.set(cell.matrices, band.count * 16);
      if (color) {
        band.colors ??= color.clone().setUsage(DynamicDrawUsage);
        band.colors.array.set(cell.pigments, band.count * 3);
      }
      band.count += cell.count;
    }
    for (const { matrices, colors, count } of bands) {
      if (!count) continue;
      matrices.clearUpdateRanges();
      matrices.addUpdateRange(0, count * 16);
      matrices.needsUpdate = true;
      if (colors) {
        colors.clearUpdateRanges();
        colors.addUpdateRange(0, count * 3);
        colors.needsUpdate = true;
      }
    }
  }

  let live = false;
  function select(visibility, pass) {
    if (!mesh.visible) return;
    live = true;
    const view = (views[pass] ??= createView());
    let changed = false;
    for (const cell of ranges) {
      const prev = view.choices[cell.id];
      let next = hidden;
      if (visibility.intersectsBox(cell.bounds)) {
        let pixels = visibility.pixels(cell.bounds, cell.diameter);
        // Keep the full close surface and magnified detail. Limit the
        // additional error to distant geometry in the wide camera.
        if (visibility.mobile && pass !== 2 && pixels < 225)
          pixels *= 0.65 + 0.35 * (pixels / 225);
        if (!chips || pixels > (pass === 1 ? 1.2 : 0.55))
          next = siteLevel(levels, pixels, prev, pass);
        // Prefetch one band ahead. A reflection alone never triggers a
        // download. A completed request takes effect on the next select.
        if (close && next <= 1 && !close.geometry.index) {
          if (pass !== 1) close.load();
          next = 1;
        }
      }
      if (next !== prev) {
        view.choices[cell.id] = next;
        changed = true;
      }
    }
    if (changed) pack(view);
    let used = 0;
    for (const band of view.bands) {
      if (!band.count) continue;
      let draw = mesh;
      if (used) {
        draw = extras[used - 1];
        if (!draw) {
          draw = extras[used - 1] = new InstancedMesh(
            band.geometry,
            mesh.material,
            0,
          );
          draw.name = mesh.name;
          draw.frustumCulled = draw.matrixAutoUpdate = false;
          draw.receiveShadow = mesh.receiveShadow;
          draw.renderOrder = mesh.renderOrder;
          draw.layers.mask = mesh.layers.mask;
          draw.raycast = () => {};
        }
        draw.matrixWorld.copy(mesh.matrixWorld);
        mesh.add(draw);
      }
      draw.instanceMatrix = band.matrices;
      draw.instanceColor = band.colors;
      draw.geometry = band.geometry;
      draw.count = band.count;
      used++;
    }
    mesh.visible = used > 0;
  }
  function restore() {
    if (!live) return;
    for (const draw of extras) if (draw.parent) draw.removeFromParent();
    mesh.geometry = source;
    mesh.instanceMatrix = matrix;
    mesh.instanceColor = color;
    mesh.count = capacity;
    mesh.visible = true;
    live = false;
  }
  return { select, restore };
}
