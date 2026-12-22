import * as T from "three";

const fitted = new WeakMap();

// The two field jackets have only a handful of loops at the elbow. Give
// the close-up rig a continuous cloth surface. Position and skinning use
// welded neighbours, UVs stay on their own atlas island and we never
// subdivide hard armour or the separate face/hand morph targets.
export function portraitCloth(source, classicSkeleton) {
  if (!source.attributes._garment) return source;
  if (!fitted.has(source)) {
    const geometry = refine(refine(source));
    if (classicSkeleton) fitSleeves(geometry, classicSkeleton);
    fitted.set(source, geometry);
  }
  return fitted.get(source);
}

function fitSleeves(geometry, skeleton) {
  const { position, _garment, skinIndex, skinWeight } = geometry.attributes;
  const offset = new T.Vector3(),
    inverse = new T.Matrix4();
  for (const side of ["Left", "Right"]) {
    const [shoulder, arm, forearm, hand] = [
      "Shoulder",
      "Arm",
      "ForeArm",
      "Hand",
    ].map((part) =>
      skeleton.bones.findIndex(
        (bone) =>
          bone.name.replace(/_0[0-9]+$/, "") === "mixamorig" + side + part,
      ),
    );
    if (Math.min(shoulder, arm, forearm, hand) < 0) continue;
    const pivot = (joint) =>
      new T.Vector3().setFromMatrixPosition(
        inverse.copy(skeleton.boneInverses[joint]).invert(),
      );
    const elbow = pivot(forearm);
    const above = elbow.clone().sub(pivot(arm));
    const below = pivot(hand).sub(elbow);
    const upperLength = above.length(),
      lowerLength = below.length();
    // Measure against the bisector of the rest elbow so the blend follows
    // the whole sleeve ring, including the cloth on the inside of the bend.
    const axis = above.normalize().add(below.normalize()).normalize();
    const bend = 0.35 * lowerLength;
    for (let vertex = 0; vertex < position.count; vertex++) {
      if (_garment.getX(vertex) !== 1) continue;
      const t = offset
        .fromBufferAttribute(position, vertex)
        .sub(elbow)
        .dot(axis);
      // Fade back into the authored rig at the shoulder seam and cuff.
      const envelope =
        T.MathUtils.smoothstep(t, -0.9 * upperLength, -0.49 * upperLength) *
        (1 - T.MathUtils.smoothstep(t, 0.47 * lowerLength, 0.88 * lowerLength));
      if (envelope === 0) continue;
      const joints = new Map();
      let total = 0;
      let sleeve = 0;
      for (let slot = 0; slot < 4; slot++) {
        const joint = skinIndex.getComponent(vertex, slot);
        const weight = skinWeight.getComponent(vertex, slot);
        if (weight === 0) continue;
        joints.set(joint, weight);
        total += weight;
        if (joint === shoulder || joint === arm || joint === forearm)
          sleeve += weight;
      }
      if (sleeve < 0.5 * total) continue;
      const ratio =
        0.62 * envelope * T.MathUtils.smoothstep(sleeve / total, 0.5, 0.94);
      const fore = T.MathUtils.smoothstep(t, -bend, bend);
      joints.set(shoulder, (joints.get(shoulder) || 0) * (1 - ratio));
      joints.set(
        arm,
        (joints.get(arm) || 0) * (1 - ratio) + sleeve * ratio * (1 - fore),
      );
      joints.set(
        forearm,
        (joints.get(forearm) || 0) * (1 - ratio) + sleeve * ratio * fore,
      );
      const weights = [...joints].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = weights.reduce((n, joint) => n + joint[1], 0);
      for (let slot = 0; slot < 4; slot++) {
        skinIndex.setComponent(vertex, slot, weights[slot]?.[0] ?? 0);
        skinWeight.setComponent(vertex, slot, (weights[slot]?.[1] ?? 0) / sum);
      }
    }
  }
}

const edgeKey = (a, b) => Math.min(a, b) * 65536 + Math.max(a, b);

function refine(source) {
  const { position, color, uv, _garment, skinIndex, skinWeight } =
    source.attributes;
  const count = position.count,
    weld = new Map(),
    pts = new Array(count);
  const corners = [],
    cloth = [],
    edges = new Map(),
    insert = new Map();
  function point(i) {
    if (pts[i]) return pts[i];
    const p = new T.Vector3().fromBufferAttribute(position, i);
    const key = p.toArray().map(Math.round).join(",");
    if (!weld.has(key))
      weld.set(key, { i, p, adj: new Set(), seam: [], n: new T.Vector3() });
    return (pts[i] = weld.get(key));
  }
  function split(i, j, k) {
    const a = point(i),
      b = point(j),
      c = point(k);
    const key = edgeKey(a.i, b.i);
    if (!edges.has(key)) {
      a.adj.add(b);
      b.adj.add(a);
      edges.set(key, { a, b, opp: [], n: new T.Vector3() });
    }
    const edge = edges.get(key);
    edge.opp.push(c);
    // Duplicate corner attributes for separate UVs, even at welded edges.
    const pair = edgeKey(i, j);
    if (!insert.has(pair)) {
      insert.set(pair, [count + insert.size, i, j]);
      pts.push(edge);
    }
    return insert.get(pair)[0];
  }
  const idx = source.index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2];
    if (
      _garment.getX(a) !== 1 ||
      _garment.getX(b) !== 1 ||
      _garment.getX(c) !== 1
    ) {
      corners.push(a, b, c);
      continue;
    }
    const ab = split(a, b, c),
      bc = split(b, c, a),
      ca = split(c, a, b);
    cloth.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  for (const { a, b, opp } of edges.values()) {
    if (opp.length !== 2) {
      a.seam.push(b);
      b.seam.push(a);
    }
  }

  // Loop edge stencil on the garment cage, softened near cut edges to
  // preserve the cuff diameter. Blend the same weights into the skeleton.
  function blend(node, stencil) {
    const joints = new Map();
    node.out = new T.Vector3();
    for (const [pt, weight] of stencil) {
      node.out.addScaledVector(pt.p, weight);
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(pt.i, j) * weight;
        const id = skinIndex.getComponent(pt.i, j);
        if (w > 0) joints.set(id, (joints.get(id) || 0) + w);
      }
    }
    node.joints = [...joints].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }
  for (const node of weld.values()) {
    const n = node.adj.size;
    if (node.seam.length || n < 3) blend(node, [[node, 1]]);
    else {
      const rate = (n === 3 ? 0.5625 : 0.375) * 0.78;
      blend(node, [
        [node, 1 - rate],
        ...[...node.adj].map((p) => [p, rate / n]),
      ]);
    }
  }
  for (const edge of edges.values()) {
    const { a, b, opp } = edge;
    blend(
      edge,
      opp.length === 2
        ? [
            [a, 0.375],
            [b, 0.375],
            [opp[0], 0.125],
            [opp[1], 0.125],
          ]
        : [
            [a, 0.5],
            [b, 0.5],
          ],
    );
  }
  const v = new T.Vector3(),
    w = new T.Vector3();
  for (let i = 0; i < cloth.length; i += 3) {
    const a = pts[cloth[i]],
      b = pts[cloth[i + 1]],
      c = pts[cloth[i + 2]];
    v.subVectors(b.out, a.out).cross(w.subVectors(c.out, a.out));
    a.n.add(v);
    b.n.add(v);
    c.n.add(v);
  }
  const geo = new T.BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes)) {
    const dst = new T.BufferAttribute(
      new attr.array.constructor(pts.length * attr.itemSize),
      attr.itemSize,
      attr.normalized,
    );
    dst.array.set(attr.array);
    geo.setAttribute(name, dst);
  }
  const dst = geo.attributes;
  for (const [i, a, b] of insert.values()) {
    dst.uv.setXY(
      i,
      (uv.getX(a) + uv.getX(b)) / 2,
      (uv.getY(a) + uv.getY(b)) / 2,
    );
    dst._garment.setX(i, 1);
    for (let k = 0; k < 4; k++)
      dst.color.setComponent(
        i,
        k,
        (color.getComponent(a, k) + color.getComponent(b, k)) / 2,
      );
  }
  pts.forEach(({ out, n, joints }, id) => {
    dst.position.setXYZ(id, out.x, out.y, out.z);
    n.normalize();
    dst.normal.setXYZ(id, n.x, n.y, n.z);
    const total = joints.reduce((s, j) => s + j[1], 0);
    for (let j = 0; j < 4; j++) {
      dst.skinIndex.setComponent(id, j, joints[j]?.[0] ?? 0);
      dst.skinWeight.setComponent(id, j, (joints[j]?.[1] ?? 0) / total);
    }
  });
  geo.setIndex(corners.concat(cloth));
  geo.name = source.name + " tailored";
  return geo;
}
