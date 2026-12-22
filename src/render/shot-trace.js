import { Box3, Matrix4, Mesh, Ray, SkinnedMesh, Sphere, Vector3 } from "three";

// Yard batches can span the whole map. Their builders emit nearby triangles
// consecutively. Keep the original order, material, UVs and face indices by
// narrowing Three's draw range only during the synchronous intersection test.
const stride = 3 * 16;
function build(g, skin) {
  const { position, skinIndex, skinWeight } = g.attributes;
  const length = g.index?.count ?? position.count;
  const shapes = g.morphAttributes.position;
  if (length < 768 || (shapes && (!skin || !g.morphTargetsRelative))) return;
  const cells = [],
    whole = new Map(),
    p = new Vector3(),
    q = new Vector3();
  for (let first = 0; first < length; first += stride) {
    const cell = skin ? new Map() : new Box3();
    const end = Math.min(first + stride, length);
    for (let i = first; i < end; i++) {
      const v = g.index ? g.index.getX(i) : i;
      p.fromBufferAttribute(position, v);
      if (!skin) {
        cell.expandByPoint(p);
        continue;
      }
      // A posed point is a weighted average, hence inside the union's
      // enclosing box. Include the whole 0..1 range of each shape key.
      q.copy(p);
      if (shapes)
        for (const shape of shapes) {
          for (let axis = 0; axis < 3; axis++) {
            const d = shape.getComponent(v, axis);
            const side = d < 0 ? p : q;
            side.setComponent(axis, side.getComponent(axis) + d);
          }
        }
      let sum = 0;
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(v, j);
        if (!w) continue;
        if (w < 0) return;
        sum += w;
        const id = skinIndex.getComponent(v, j);
        if (!cell.has(id)) cell.set(id, new Box3());
        cell.get(id).expandByPoint(p).expandByPoint(q);
      }
      if (Math.abs(sum - 1) > 1e-5) return;
    }
    if (skin) {
      for (const [id, b] of cell) {
        if (!whole.has(id)) whole.set(id, new Box3());
        whole.get(id).union(b);
      }
      cells.push([...cell]);
    } else cells.push(cell.expandByScalar(1e-5));
  }
  return { cells, whole: [...whole] };
}

const inverse = new Matrix4(),
  local = new Ray();
const scratch = new Box3(),
  extent = new Box3(),
  sphere = new Sphere();
function posedBox(parts, transforms) {
  extent.makeEmpty();
  for (const [id, box] of parts)
    extent.union(scratch.copy(box).applyMatrix4(transforms[id]));
  // Account for normalized skin weights and floating point transforms.
  return extent.expandByScalar(0.001);
}

export function indexShots(...roots) {
  const rigid = new WeakMap(),
    animated = new WeakMap();
  for (const root of roots)
    root.traverse((mesh) => {
      const native = mesh.raycast;
      const skin = native === SkinnedMesh.prototype.raycast;
      if (!skin && native !== Mesh.prototype.raycast) return;
      const g = mesh.geometry,
        table = skin ? animated : rigid;
      if (!table.has(g)) table.set(g, build(g, skin));
      const index = table.get(g);
      if (!index) return;
      const { cells, whole } = index;
      const transforms = [];
      for (const [id] of whole) transforms[id] = new Matrix4();
      mesh.raycast = function (ray, hits) {
        if (
          this.geometry !== g ||
          g.drawRange.start ||
          g.drawRange.count !== Infinity ||
          Array.isArray(this.material) ||
          this.morphTargetInfluences?.some((w) => w < 0 || w > 1)
        )
          return native.call(this, ray, hits);
        local
          .copy(ray.ray)
          .applyMatrix4(inverse.copy(this.matrixWorld).invert());
        const saved = this.boundingSphere;
        if (skin) {
          const { bones, boneInverses } = this.skeleton;
          for (const [id] of whole)
            transforms[id]
              .multiplyMatrices(bones[id].matrixWorld, boneInverses[id])
              .multiply(this.bindMatrix)
              .premultiply(this.bindMatrixInverse);
          if (!local.intersectsBox(posedBox(whole, transforms))) return;
          // A bind-pose sphere can exclude a running or crouching limb.
          this.boundingSphere = extent.getBoundingSphere(sphere);
        }
        try {
          let first = -1;
          for (let i = 0; i <= cells.length; i++) {
            const cell = cells[i];
            if (
              cell &&
              local.intersectsBox(skin ? posedBox(cell, transforms) : cell)
            ) {
              if (first === -1) first = i;
            } else if (first !== -1) {
              g.setDrawRange(first * stride, (i - first) * stride);
              native.call(this, ray, hits);
              first = -1;
            }
          }
        } finally {
          g.setDrawRange(0, Infinity);
          if (skin) this.boundingSphere = saved;
        }
      };
    });
}
