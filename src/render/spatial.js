import * as T from "three";
import { detailHeight } from "./mesh-levels.js";
import { instanceLevels } from "./site-detail.js";

// A world draw owns its selection. In particular the narrow lens must never
// inherit the wide view's instance buffers (or overwrite them for that view).
// Shadow baking, impacts and the next camera always see the source geometry.
export function renderView(renderer, world, camera, cull, pass = 0) {
  const target = renderer.getRenderTarget();
  try {
    cull?.begin(camera, pass, detailHeight(renderer, target, camera));
    renderer.render(world, camera);
  } finally {
    cull?.end();
  }
}

// Cull stationary packets hidden behind a solid wall or shipping container.
// Each opaque face defines four planes through the eye and a near limit.
// Reject only when the *entire* packet lies inside all five half-spaces.
// Using full boxes keeps doors, gaps and sight lines around corners intact.
export function sectorVisibility(frustum, solids) {
  const active = [];
  let focal = 0,
    eye;
  function pixels(box, size) {
    if (!focal) return Infinity;
    // Closest point of the box along the optical axis. The cropped water
    // camera and the magnifier both have their own projection and height.
    const { min: a, max: b } = box;
    const depth = -(
      eye[14] +
      eye[2] * (eye[2] > 0 ? b.x : a.x) +
      eye[6] * (eye[6] > 0 ? b.y : a.y) +
      eye[10] * (eye[10] > 0 ? b.z : a.z)
    );
    return depth <= 0 ? Infinity : (size * focal) / depth;
  }
  let count = 0,
    x = 0,
    y = 0,
    z = 0;
  function face(swapped, at, lo, hi, bottom, top) {
    const origin = swapped ? z : x;
    const d = at - (swapped ? x : z);
    const depth = Math.abs(d);
    if (depth < 0.3 || hi - lo < 0.44) return;
    const plane = (active[count] ??= {});
    count++;
    plane.swapped = swapped;
    plane.sign = Math.sign(d);
    plane.depth = depth + 0.03;
    plane.left = (lo + 0.028 - origin) / depth;
    plane.right = (hi - 0.028 - origin) / depth;
    plane.lower = (bottom + 0.016 - y) / depth;
    plane.upper = (top - 0.028 - y) / depth;
  }
  function prepare(camera, height) {
    count = 0;
    focal =
      camera.isPerspectiveCamera && height
        ? height * camera.projectionMatrix.elements[5] * 0.5
        : 0;
    eye = camera.matrixWorldInverse.elements;
    if (!camera.isPerspectiveCamera || camera.near > 0.29) return;
    const e = camera.matrixWorld.elements;
    x = e[12];
    y = e[13];
    z = e[14];
    for (const box of solids) {
      if (!frustum.intersectsBox(box)) continue;
      const { min: a, max: b } = box;
      if (x < a.x || x > b.x)
        face(true, x < a.x ? a.x : b.x, a.z, b.z, a.y, b.y);
      if (z < a.z || z > b.z)
        face(false, z < a.z ? a.z : b.z, a.x, b.x, a.y, b.y);
    }
  }
  function intersectsBox(box) {
    if (!frustum.intersectsBox(box)) return false;
    const { min: a, max: b } = box;
    for (let i = 0; i < count; i++) {
      const p = active[i];
      const first = p.sign > 0 ? a : b;
      const near = p.sign * (p.swapped ? first.x - x : first.z - z);
      if (near < p.depth) continue;
      const last = p.sign > 0 ? b : a;
      const far = p.sign * (p.swapped ? last.x - x : last.z - z);
      if ((p.swapped ? a.z - z : a.x - x) < p.left * (p.left < 0 ? near : far))
        continue;
      if (
        (p.swapped ? b.z - z : b.x - x) >
        p.right * (p.right < 0 ? far : near)
      )
        continue;
      if (a.y - y < p.lower * (p.lower < 0 ? near : far)) continue;
      if (b.y - y > p.upper * (p.upper < 0 ? far : near)) continue;
      return false;
    }
    return true;
  }
  return { prepare, intersectsBox, pixels };
}

// Co-locate triangles in memory, even when the source meshes were packed by
// material across the whole site. A camera then needs only a handful of
// contiguous index ranges. Neither triangles nor index data move per frame.
function morton(v) {
  let n = (Math.floor(v / 5) + 128) & 255;
  n = (n | (n << 4)) & 0x0f0f;
  n = (n | (n << 2)) & 0x3333;
  return (n | (n << 1)) & 0x5555;
}
function tile(x, z) {
  return morton(x) | (morton(z) << 1);
}
function cluster(key, cells, ordered) {
  let c = cells.get(key);
  if (!c) {
    c = {
      id: ordered.length,
      key,
      bounds: new T.Box3(),
      count: 0,
      start: 0,
      cursor: 0,
    };
    cells.set(key, c);
    ordered.push(c);
  }
  return c;
}
function pack(ordered) {
  const ranges = ordered.slice().sort((a, b) => a.key - b.key);
  let length = 0;
  for (const part of ranges) {
    part.start = part.cursor = length;
    length += part.count;
  }
  return ranges;
}

export function spatialGeometry(mesh) {
  const source = mesh.geometry,
    mat = mesh.material;
  const pos = source.attributes.position;
  const total = source.index?.count ?? pos.count;
  if (
    total < 28500 ||
    mat.transparent ||
    Array.isArray(mat) ||
    source.groups.length ||
    source.drawRange.start ||
    source.drawRange.count < total
  )
    return;
  if (!source.boundingBox) source.computeBoundingBox();
  const bounds = source.boundingBox;
  if (Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) < 9)
    return;
  const cells = new Map(),
    ordered = [];
  const partitions = new Uint16Array(total / 3);
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  const idx = source.index?.array;
  for (let i = 0; i < total; i += 3) {
    a.fromBufferAttribute(pos, idx ? idx[i] : i);
    b.fromBufferAttribute(pos, idx ? idx[i + 1] : i + 1);
    c.fromBufferAttribute(pos, idx ? idx[i + 2] : i + 2);
    // Keep beams spanning several cells out of the bounds of small props.
    const key =
      Math.max(
        a.distanceToSquared(b),
        a.distanceToSquared(c),
        b.distanceToSquared(c),
      ) > 28
        ? -1
        : tile((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3);
    const cell = cluster(key, cells, ordered);
    cell.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    cell.count += 3;
    partitions[i / 3] = cell.id;
  }
  if (ordered.length < 3) return;
  const ranges = pack(ordered);
  for (const cell of ranges)
    cell.bounds.applyMatrix4(mesh.matrixWorld).expandByScalar(0.012);
  const geometry = new T.BufferGeometry();
  geometry.attributes = source.attributes;
  geometry.boundingBox = source.boundingBox;
  geometry.boundingSphere = source.boundingSphere;
  const index =
    pos.count >= 65535 ? new Uint32Array(total) : new Uint16Array(total);
  for (let i = 0; i < total; i += 3) {
    const block = ordered[partitions[i / 3]];
    index[block.cursor++] = idx ? idx[i] : i;
    index[block.cursor++] = idx ? idx[i + 1] : i + 1;
    index[block.cursor++] = idx ? idx[i + 2] : i + 2;
  }
  geometry.setIndex(new T.BufferAttribute(index, 1));
  const materials = [mat],
    groups = ranges.map(() => ({ start: 0, count: 0, materialIndex: 0 }));
  let live = false;
  return {
    select(frustum) {
      if (!mesh.visible) return;
      live = true;
      let first = -1,
        last = -1,
        n = 0;
      // Coalesce short holes. A few extra vertices in an adjacent sector
      // cost less than dispatching another material group.
      for (const cell of ranges) {
        if (!frustum.intersectsBox(cell.bounds)) continue;
        if (first < 0) first = cell.start;
        else if (cell.start - last > 3600) {
          const group = groups[n];
          group.start = first;
          group.count = last - first;
          geometry.groups[n++] = group;
          first = cell.start;
        }
        last = cell.start + cell.count;
      }
      if (first >= 0) {
        const group = groups[n];
        group.start = first;
        group.count = last - first;
        geometry.groups[n++] = group;
      }
      geometry.groups.length = n;
      mesh.geometry = geometry;
      mesh.material = materials;
      mesh.visible = n > 0;
    },
    restore() {
      if (!live) return;
      mesh.material = mat;
      mesh.geometry = source;
      mesh.visible = true;
      live = false;
    },
  };
}

// Thousands of individually tinted fragments share one instance buffer.
// Compact entire visible cells at a time, keeping transforms and colours in
// lockstep. Leave the source stream intact for raycasts and static captures.
export function spatialInstances(mesh) {
  const matrix = mesh.instanceMatrix,
    color = mesh.instanceColor;
  const capacity = mesh.count;
  const chips = mesh.userData.chipDetail;
  const cells = new Map(),
    ordered = [],
    byID = new Uint16Array(capacity);
  // Keep the actual extents of long, thin parts. A tyre or generator can
  // disappear behind one container, even when its neighbours remain visible.
  // Only group the dense scatter (gravel and screed) into larger cells.
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const size = mesh.geometry.boundingBox.getSize(new T.Vector3());
  const span = Math.max(size.x, size.y, size.z);
  const transform = new T.Matrix4(),
    center = new T.Vector3(),
    box = new T.Box3();
  for (let i = 0; i < capacity; i++) {
    mesh.getMatrixAt(i, transform);
    transform.premultiply(mesh.matrixWorld);
    box
      .copy(mesh.geometry.boundingBox)
      .applyMatrix4(transform)
      .expandByScalar(0.012);
    box.getCenter(center);
    const diameter = span * transform.getMaxScaleOnAxis();
    const key = chips
      ? tile(center.x * 2, center.z * 2) * 16 +
        Math.min(15, Math.max(0, Math.ceil(Math.log2(diameter * 128) * 2)))
      : capacity < 128
        ? i
        : tile(center.x, center.z);
    const group = cluster(key, cells, ordered);
    group.diameter = Math.max(group.diameter ?? 0, diameter);
    byID[i] = group.id;
    group.count++;
    group.bounds.union(box);
  }
  const ranges = pack(ordered);
  const packed = new Float32Array(matrix.array.length);
  const pigments = color && new Float32Array(color.array.length);
  for (let i = 0; i < capacity; i++) {
    const slot = ordered[byID[i]].cursor++;
    packed.set(matrix.array.subarray(i * 16, i * 16 + 16), slot * 16);
    if (color) pigments.set(color.array.subarray(i * 3, i * 3 + 3), slot * 3);
  }
  const streams = [];
  for (const cell of ranges) {
    cell.matrices = packed.subarray(
      16 * cell.start,
      16 * (cell.start + cell.count),
    );
    if (color)
      cell.pigments = pigments.subarray(
        3 * cell.start,
        3 * (cell.start + cell.count),
      );
  }
  let detail = chips && instanceLevels(mesh, ranges);
  let live = false;
  return {
    install(table) {
      if (!chips && table) detail = instanceLevels(mesh, ranges, table);
    },
    select(frustum, pass) {
      if (detail) return detail.select(frustum, pass);
      if (!mesh.visible) return;
      live = true;
      const data = (streams[pass] ??= {
        matrix: matrix.clone().setUsage(T.DynamicDrawUsage),
        color: color?.clone().setUsage(T.DynamicDrawUsage),
        visible: new Uint8Array(ranges.length),
      });
      let count = 0,
        dirty = false;
      for (const cell of ranges) {
        const show = +frustum.intersectsBox(cell.bounds);
        if (data.visible[cell.id] !== show) {
          dirty = true;
          data.visible[cell.id] = show;
        }
        if (!show) continue;
        if (dirty) {
          data.matrix.array.set(cell.matrices, 16 * count);
          if (color) data.color.array.set(cell.pigments, 3 * count);
        }
        count += cell.count;
      }
      if (dirty && count) {
        data.matrix.needsUpdate = true;
        if (color) data.color.needsUpdate = true;
      }
      mesh.instanceMatrix = data.matrix;
      if (color) mesh.instanceColor = data.color;
      mesh.count = count;
      mesh.visible = count > 0;
    },
    restore() {
      if (detail) return detail.restore();
      if (!live) return;
      mesh.instanceMatrix = matrix;
      if (color) mesh.instanceColor = color;
      mesh.count = capacity;
      mesh.visible = true;
      live = false;
    },
  };
}
