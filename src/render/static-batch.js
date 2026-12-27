import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, Vector3 } from "three";

// The yard contains thousands of rigid primitives. Write them straight into
// the final buffers instead of constructing a transformed clone for each
// primitive, then flattening their indices into a second, boxed JS array.
// Preserve the traversal order for ray hits, triangle IDs and material UVs.
export function staticBatch(meshes, inverse) {
  const attributes = meshes[0].geometry.attributes;
  const names = Object.keys(attributes);
  let vertices = 0, indices = 0;
  for (const { geometry: g } of meshes) {
    vertices += g.attributes.position.count;
    indices += g.index?.count ?? g.attributes.position.count;
  }
  const result = new BufferGeometry();
  for (const name of names) {
    const a = attributes[name];
    const array = new a.array.constructor(vertices * a.itemSize);
    result.setAttribute(name, new BufferAttribute(array, a.itemSize, a.normalized));
  }
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  result.setIndex(new BufferAttribute(index, 1));
  const matrix = new Matrix4(), normal = new Matrix3(), v = new Vector3();
  let base = 0, cursor = 0;
  for (const { geometry: g, matrixWorld } of meshes) {
    const count = g.attributes.position.count;
    if (g.index) {
      const source = g.index.array;
      for (let i = 0; i < source.length; i++) index[cursor++] = base + source[i];
    } else {
      for (let i = 0; i < count; i++) index[cursor++] = base + i;
    }
    matrix.multiplyMatrices(inverse, matrixWorld);
    if (Object.keys(g.attributes).length !== names.length)
      throw Error("Incompatible static vertex attributes");
    for (const name of names) {
      const src = g.attributes[name], dst = result.attributes[name];
      if (!src || src.isInterleavedBufferAttribute || src.itemSize !== dst.itemSize ||
          src.normalized !== dst.normalized || src.array.constructor !== dst.array.constructor)
        throw Error("Incompatible static attribute: " + name);
      if (name === "position") {
        for (let i = 0; i < count; i++) {
          v.fromBufferAttribute(src, i).applyMatrix4(matrix);
          dst.setXYZ(base + i, v.x, v.y, v.z);
        }
      } else if (name === "normal") {
        normal.getNormalMatrix(matrix);
        for (let i = 0; i < count; i++) {
          v.fromBufferAttribute(src, i).applyNormalMatrix(normal);
          dst.setXYZ(base + i, v.x, v.y, v.z);
        }
      } else if (name === "tangent") {
        for (let i = 0; i < count; i++) {
          v.fromBufferAttribute(src, i).transformDirection(matrix);
          dst.setXYZW(base + i, v.x, v.y, v.z, src.getW(i));
        }
      } else dst.array.set(src.array, base * dst.itemSize);
    }
    base += count;
  }
  return result;
}
