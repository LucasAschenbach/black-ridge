import {
  Box3,
  BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Ray,
  SkinnedMesh,
  Sphere,
  Vector3,
  Vector4,
} from "three";

// Partition face IDs, leaving the artist's index buffer and tie order intact.
// UV islands and fixed-size chunks of a spatial sort both group distant
// triangles together. Bisect the widest centroid extent twice per node
// to separate limbs on a suit and distant surfaces on merged buildings.
// Only compare centroids, so the common factor of 1/3 can be omitted.
function trianglePartitions(g, total) {
  const {
    index,
    attributes: { position },
  } = g;
  const faces = new Uint32Array(total / 3),
    centers = new Float32Array(total);
  const a = new Vector3(),
    b = new Vector3();
  for (let i = 0; i < faces.length; i++) {
    faces[i] = i;
    a.set(0, 0, 0);
    for (let j = 3 * i; j < 3 * i + 3; j++)
      a.add(b.fromBufferAttribute(position, index ? index.getX(j) : j));
    a.toArray(centers, 3 * i);
  }
  function split(start, end) {
    let minX = Infinity,
      minY = Infinity,
      minZ = Infinity;
    let maxX = -Infinity,
      maxY = -Infinity,
      maxZ = -Infinity;
    for (let i = start; i < end; i++) {
      const j = 3 * faces[i];
      minX = Math.min(minX, centers[j]);
      maxX = Math.max(maxX, centers[j]);
      minY = Math.min(minY, centers[j + 1]);
      maxY = Math.max(maxY, centers[j + 1]);
      minZ = Math.min(minZ, centers[j + 2]);
      maxZ = Math.max(maxZ, centers[j + 2]);
    }
    const dx = maxX - minX,
      dy = maxY - minY,
      dz = maxZ - minZ;
    const axis = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2;
    const mid =
      axis === 0
        ? (minX + maxX) * 0.5
        : axis === 1
          ? (minY + maxY) * 0.5
          : (minZ + maxZ) * 0.5;
    let cut = start;
    for (let i = start; i < end; i++) {
      const f = faces[i];
      if (centers[3 * f + axis] < mid) {
        faces[i] = faces[cut];
        faces[cut++] = f;
      }
    }
    // Coincident centroids must still make progress.
    return cut === start || cut === end ? (start + end) >>> 1 : cut;
  }
  return { faces, split };
}

const p = new Vector3(),
  q = new Vector3();

function build(g, skin) {
  const { position, skinWeight, skinIndex } = g.attributes;
  const total = g.index?.count ?? position.count;
  const shapes = g.morphAttributes.position;
  if (
    total < 768 ||
    total % 3 ||
    (shapes && (!skin || !g.morphTargetsRelative))
  )
    return;
  const { faces, split } = trianglePartitions(g, total);
  // Rigid buildings have a much cheaper triangle test than a skinned
  // suit. Slightly larger leaves keep their loading time and memory down.
  const leaf = skin ? 9 : 24;
  const layers = [],
    boxPool = [],
    links = [],
    bounds = [];
  let valid = true;
  function branch(start, end, depth) {
    // One workspace per tree depth. Keep only the compact bind boxes at
    // runtime. A node rarely needs more than two or three bone transforms.
    const boxes = (layers[depth] ??= new Map());
    const pool = (boxPool[depth] ??= []);
    boxes.clear();
    const group = (id) => {
      let box = boxes.get(id);
      if (!box) {
        box = (pool[boxes.size] ??= new Box3()).makeEmpty();
        boxes.set(id, box);
      }
      return box;
    };
    // Preorder. Jump over a missed subtree using its end link.
    const at = links.length;
    links.push(0, start, end, 0, 0);
    if (end - start > leaf) {
      // Split twice for a four-way node when both sides are large enough.
      const mid = split(start, end);
      const left = mid - start > leaf ? split(start, mid) : mid;
      const right = end - mid > leaf ? split(mid, end) : end;
      for (let i = start; i < end;) {
        const j = i < left ? left : i < mid ? mid : i < right ? right : end;
        branch(i, j, depth + 1);
        for (const [id, b] of layers[depth + 1]) group(id).union(b);
        i = j;
      }
    } else {
      for (let i = start; i < end; i++) {
        const first = 3 * faces[i];
        for (let j = first; j < first + 3; j++) {
          const v = g.index ? g.index.getX(j) : j;
          p.fromBufferAttribute(position, v);
          if (!skin) {
            group(0).expandByPoint(p);
            continue;
          }
          // Relative shapes include signed gaze controls. Bound every pose
          // from -1 to +1, including combinations of independent channels.
          q.copy(p);
          if (shapes)
            for (const shape of shapes) {
              for (let axis = 0; axis < 3; axis++) {
                const d = Math.abs(shape.getComponent(v, axis));
                p.setComponent(axis, p.getComponent(axis) - d);
                q.setComponent(axis, q.getComponent(axis) + d);
              }
            }
          let sum = 0;
          for (let k = 0; k < 4; k++) {
            const w = skinWeight.getComponent(v, k);
            if (!w) continue;
            if (w < 0) valid = false;
            sum += w;
            group(skinIndex.getComponent(v, k))
              .expandByPoint(p)
              .expandByPoint(q);
          }
          if (Math.abs(sum - 1) > 1e-5) valid = false;
        }
      }
    }
    links[at] = links.length;
    links[at + 3] = bounds.length;
    if (!skin) {
      // The bind data uses binary32. Pad for rounding transformed or
      // normalized attribute inputs, including large scene coordinates.
      const { min, max } = boxes.get(0);
      const pad =
        1e-5 + 2e-7 * Math.max(min.manhattanLength(), max.manhattanLength());
      bounds.push(
        min.x - pad,
        min.y - pad,
        min.z - pad,
        max.x + pad,
        max.y + pad,
        max.z + pad,
      );
    } else
      for (const [id, b] of boxes) {
        b.getCenter(p);
        b.getSize(q).multiplyScalar(0.5);
        bounds.push(id, p.x, p.y, p.z, q.x, q.y, q.z);
      }
    links[at + 4] = bounds.length;
  }
  branch(0, faces.length, 0);
  if (valid)
    return {
      links: Uint32Array.from(links),
      bounds: Float32Array.from(bounds),
      faces,
      bones: skin ? [...layers[0].keys()] : [],
    };
}

const inverse = new Matrix4(),
  local = new Ray(),
  extent = new Box3(),
  sphere = new Sphere();

// Each posed vertex is a convex combination of bone-transformed points.
// Enclose their union with |linear transform| times the half extents. Only
// transform nodes reached by this ray, never refit all leaves every tick.
function posedBox(data, start, stop, transforms) {
  // Keep the axes explicit in the pellet loop. This avoids repeated
  // getComponent and setComponent calls on every overlapping bone.
  const { min, max } = extent.makeEmpty();
  for (let i = start; i < stop; i += 7) {
    const m = transforms[data[i]].elements;
    const x = data[i + 1],
      y = data[i + 2],
      z = data[i + 3];
    const rx = data[i + 4],
      ry = data[i + 5],
      rz = data[i + 6];
    let c = m[0] * x + m[4] * y + m[8] * z + m[12];
    let r = Math.abs(m[0]) * rx + Math.abs(m[4]) * ry + Math.abs(m[8]) * rz;
    min.x = Math.min(min.x, c - r);
    max.x = Math.max(max.x, c + r);
    c = m[1] * x + m[5] * y + m[9] * z + m[13];
    r = Math.abs(m[1]) * rx + Math.abs(m[5]) * ry + Math.abs(m[9]) * rz;
    min.y = Math.min(min.y, c - r);
    max.y = Math.max(max.y, c + r);
    c = m[2] * x + m[6] * y + m[10] * z + m[14];
    r = Math.abs(m[2]) * rx + Math.abs(m[6]) * ry + Math.abs(m[10]) * rz;
    min.z = Math.min(min.z, c - r);
    max.z = Math.max(max.z, c + r);
  }
  return extent.expandByScalar(0.001);
}

// Pellets tend to traverse the same few shoulder or torso subtrees.
// Bound the cache size independently of map density and player count.
// Keep double precision for the union that the rejection test sees.
const boxes = 8192;
const records = new Float64Array(boxes * 6),
  epochs = new Uint32Array(boxes),
  meshIds = new Uint32Array(boxes),
  nodes = new Uint32Array(boxes);
function poseEnvelope(owner, data, start, stop, transforms) {
  const i = (Math.imul(owner, 4409) + Math.imul(start, 73)) & (boxes - 1);
  const a = i * 6;
  if (epochs[i] !== stamp || meshIds[i] !== owner || nodes[i] !== start) {
    posedBox(data, start, stop, transforms);
    extent.min.toArray(records, a);
    extent.max.toArray(records, a + 3);
    epochs[i] = stamp;
    meshIds[i] = owner;
    nodes[i] = start;
  } else {
    extent.min.fromArray(records, a);
    extent.max.fromArray(records, a + 3);
  }
  return extent;
}

const animated = new WeakMap(),
  rigid = new WeakMap();
// Three raycasts synchronously. Share one candidate index buffer across
// meshes and restore the artist's index even if a material callback fails.
let subset = new BufferAttribute(new Uint32Array(3072), 1);
const candidates = [],
  found = [];
// Pellets in one synchronous shot sample the same pose. Share the skin
// evaluation of a given mesh vertex only until that shot ends. Collisions
// in this small direct-mapped cache cause a recomputation, never a false hit.
const size = 16384,
  positions = new Float64Array(size * 3),
  stamps = new Uint32Array(size),
  owners = new Uint32Array(size),
  vertices = new Uint32Array(size);
let stamp = 0,
  volley;
function invalidate() {
  if (++stamp >= 4294967296) {
    stamps.fill(0);
    epochs.fill(0);
    stamp = 1;
  }
}
export function traceVolley(ray, run) {
  const prior = volley;
  invalidate();
  volley = ray;
  try {
    return run();
  } finally {
    volley = prior;
    invalidate();
  }
}
const base = new Vector4(),
  blended = new Vector4();
// Match SkinnedMesh.getVertexPosition in the original order, including
// morphs and both bind transforms. The joint palette is shared by the
// bounds and the vertices. Using already composed matrices for the
// vertices here would change rounding at shared triangle edges.
function cachedVertex(palette, index, out) {
  const slot = (Math.imul(this.id, 4051) + index) & (size - 1);
  if (
    stamps[slot] !== stamp ||
    owners[slot] !== this.id ||
    vertices[slot] !== index
  ) {
    Mesh.prototype.getVertexPosition.call(this, index, out);
    base.set(out.x, out.y, out.z, 1).applyMatrix4(this.bindMatrix);
    out.set(0, 0, 0);
    const { skinWeight, skinIndex } = this.geometry.attributes;
    for (let i = 0; i < 4; i++) {
      const w = skinWeight.getComponent(index, i);
      if (!w) continue;
      const transform = palette[skinIndex.getComponent(index, i)];
      out.addScaledVector(blended.copy(base).applyMatrix4(transform), w);
    }
    out.applyMatrix4(this.bindMatrixInverse);
    stamps[slot] = stamp;
    owners[slot] = this.id;
    vertices[slot] = index;
    out.toArray(positions, slot * 3);
    return out;
  }
  return out.fromArray(positions, slot * 3);
}
const fileOrder = (a, b) => a.faceIndex - b.faceIndex;
function traceMesh(mesh, table, skin) {
  const { links, bounds, faces, bones } = table;
  const source = mesh.geometry,
    native = mesh.raycast;
  const transforms = [],
    palette = [];
  const sample = skin && cachedVertex.bind(mesh, palette);
  let posedAt = -1;
  for (const id of bones) {
    transforms[id] = new Matrix4();
    palette[id] = new Matrix4();
  }

  function boxAt(i) {
    const offset = links[i + 3];
    if (skin)
      return volley
        ? poseEnvelope(mesh.id, bounds, offset, links[i + 4], transforms)
        : posedBox(bounds, offset, links[i + 4], transforms);
    extent.min.fromArray(bounds, offset);
    extent.max.fromArray(bounds, offset + 3);
    return extent;
  }

  // Three tests near and far at the final triangle. Prune cover behind
  // a struck actor much earlier, using the transformed end point so this
  // still holds on nonuniformly scaled props. From inside a box the far
  // face may lie beyond the segment even when its contents do not.
  let limit;
  function crosses(box) {
    if (!local.intersectBox(box, p)) return false;
    return (
      limit === Infinity ||
      p.distanceToSquared(local.origin) <= limit ||
      box.containsPoint(local.origin)
    );
  }

  function collect(start, stop) {
    candidates.length = 0;
    for (let i = 0; i < links.length;) {
      const next = links[i];
      if (i && !crosses(boxAt(i))) {
        i = next;
        continue;
      }
      if (next === i + 5) {
        for (let j = links[i + 1]; j < links[i + 2]; j++) {
          const face = faces[j];
          if (face >= start && face < stop) candidates.push(face);
        }
      }
      i += 5;
    }
  }

  mesh.raycast = function (ray, hits) {
    const g = this.geometry;
    const { start, count } = g.drawRange;
    // The empty holster is a view over the same buffers with a shorter
    // range. Unrelated replacement geometry and custom ranges can opt out.
    if (
      (g !== source &&
        (g.index !== source.index ||
          g.attributes.position !== source.attributes.position ||
          g.attributes.skinIndex !== source.attributes.skinIndex ||
          g.attributes.skinWeight !== source.attributes.skinWeight ||
          g.morphAttributes.position !== source.morphAttributes.position)) ||
      start % 3 ||
      (count !== Infinity && count % 3) ||
      Array.isArray(this.material) ||
      this.morphTargetInfluences?.some((w) => Math.abs(w) > 1)
    )
      return native.call(this, ray, hits);
    local.copy(ray.ray).applyMatrix4(inverse.copy(this.matrixWorld).invert());
    limit = Infinity;
    if (Number.isFinite(ray.far)) {
      ray.ray.at(ray.far, p).applyMatrix4(inverse);
      limit = (p.distanceTo(local.origin) + 1e-5) ** 2;
    }
    if (skin && ray !== volley) invalidate();
    if (skin && (ray !== volley || posedAt !== stamp)) {
      posedAt = stamp;
      const { bones: joints, boneInverses } = this.skeleton;
      for (const id of bones) {
        palette[id].multiplyMatrices(joints[id].matrixWorld, boneInverses[id]);
        transforms[id]
          .multiplyMatrices(palette[id], this.bindMatrix)
          .premultiply(this.bindMatrixInverse);
      }
    }
    const box = boxAt(0);
    if (!crosses(box)) return;
    if (skin) box.getBoundingSphere(sphere);
    collect(start / 3, (start + count) / 3);
    const length = candidates.length * 3;
    if (!length) return;
    const saved = this.boundingSphere,
      index = g.index;
    if (subset.count < length)
      subset = new BufferAttribute(new Uint32Array(length * 2), 1);
    const scratch = subset.array;
    for (let i = 0; i < candidates.length; i++) {
      const a = 3 * candidates[i];
      for (let j = 0; j < 3; j++)
        scratch[3 * i + j] = index ? index.getX(a + j) : a + j;
    }
    const cache =
      skin &&
      index &&
      this.getVertexPosition === SkinnedMesh.prototype.getVertexPosition &&
      this.applyBoneTransform === SkinnedMesh.prototype.applyBoneTransform;
    try {
      if (skin) this.boundingSphere = sphere;
      if (cache) this.getVertexPosition = sample;
      g.index = subset;
      g.setDrawRange(0, length);
      // One native call preserves near/far, vertex interpolation, side,
      // UVs and normals. Sort only real hits to retain file order on ties.
      native.call(this, ray, found);
      for (const h of found) h.faceIndex = candidates[h.faceIndex];
      if (found.length > 1) found.sort(fileOrder);
      for (const h of found) hits.push(h);
    } finally {
      if (cache)
        this.getVertexPosition = SkinnedMesh.prototype.getVertexPosition;
      found.length = 0;
      g.index = index;
      g.setDrawRange(start, count);
      if (skin) this.boundingSphere = saved;
    }
  };
}

// InstancedMesh normally visits every triangle of a scan once its instance
// sphere intersects the ray. Reuse a single tree and preserve instance IDs.
function traceInstances(batch, table) {
  const single = new Mesh(batch.geometry, batch.material);
  traceMesh(single, table, false);
  const transform = new Matrix4();
  const native = batch.raycast;
  batch.raycast = function (ray, hits) {
    if (this.geometry !== single.geometry || this.morphTexture)
      return native.call(this, ray, hits);
    single.material = this.material;
    for (let i = 0; i < this.count; i++) {
      this.getMatrixAt(i, transform);
      single.matrixWorld.multiplyMatrices(this.matrixWorld, transform);
      const from = hits.length;
      single.raycast(ray, hits);
      for (let j = from; j < hits.length; j++) {
        hits[j].object = this;
        hits[j].instanceId = i;
      }
    }
  };
}

function indexObject(mesh) {
  const skin = mesh.raycast === SkinnedMesh.prototype.raycast;
  const instances = mesh.raycast === InstancedMesh.prototype.raycast;
  if (!skin && !instances && mesh.raycast !== Mesh.prototype.raycast) return;
  const g = mesh.geometry,
    cache = skin ? animated : rigid;
  if (!cache.has(g)) cache.set(g, build(g, skin));
  const table = cache.get(g);
  if (!table) return;
  if (instances) traceInstances(mesh, table);
  else traceMesh(mesh, table, skin);
}

export function indexShots(...roots) {
  for (const root of roots) root.traverse(indexObject);
}

// Overlap the initial build with shader compilation and GPU uploads.
// Yield between meshes so the browser can still draw the loading screen.
// Equipping a second copy of a suit later reuses the same weakly held tree.
export async function prepareShots(...roots) {
  const meshes = [];
  for (const root of roots)
    root.traverse((part) => {
      if (part.isMesh) meshes.push(part);
    });
  let start = performance.now();
  for (const mesh of meshes) {
    indexObject(mesh);
    if (performance.now() - start < 10) continue;
    await new Promise((resume) => setTimeout(resume, 0));
    start = performance.now();
  }
}
