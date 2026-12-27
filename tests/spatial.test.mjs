import { indexShots } from "../src/render/shot-trace.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { createCulling } from "../src/render/rendering.js";
import { staticBatch } from "../src/render/static-batch.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  spatialGeometry,
  spatialInstances,
  sectorVisibility,
} from "../src/render/spatial.js";

const all = { intersectsBox: () => true };
const none = { intersectsBox: () => false };
const right = { intersectsBox: (b) => b.max.x > 6 };

test("static batches preserve indexed and loose faces, normals, tangent signs and UVs", () => {
  const group = new T.Group();
  group.position.set(6, -7, 8);
  group.rotation.set(.1, -.4, .87);
  const box = new T.BoxGeometry();
  box.computeTangents();
  const color = new Uint8Array(box.attributes.position.count * 3);
  for (let i = 0; i < color.length; i++) color[i] = i * 41;
  box.setAttribute("color", new T.BufferAttribute(color, 3, true));
  const original = box.attributes.position.array.slice();
  const meshes = [box, box.toNonIndexed(), box].map((geometry, i) => {
    const mesh = new T.Mesh(geometry);
    mesh.scale.set(2, 1 + .2 * i, .05);
    mesh.rotation.set(.3 * i, -.3, -.9);
    mesh.position.set(i + .2, -.4, 12 - i);
    group.add(mesh);
    return mesh;
  });
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  const expected = mergeGeometries(meshes.map((mesh) => {
    const g = mesh.geometry.clone();
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    return g.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
  }));
  const result = staticBatch(meshes, inverse);
  assert.deepEqual(result.index.array, expected.index.array);
  for (const [name, attr] of Object.entries(expected.attributes)) {
    assert.deepEqual(result.attributes[name].array, attr.array);
    assert.equal(result.attributes[name].normalized, attr.normalized);
  }
  assert.deepEqual(box.attributes.position.array, original);
});

test("static batches use wide indices across the 16-bit restart boundary", () => {
  const triangle = new T.BufferGeometry();
  triangle.setAttribute("position", new T.BufferAttribute(new Float32Array(9), 3));
  const first = new T.Mesh(new T.BufferGeometry());
  first.geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(65535 * 3), 3));
  assert.equal(first.geometry.attributes.position.count, 65535);
  const batch = staticBatch([first, new T.Mesh(triangle)], new T.Matrix4());
  assert.ok(batch.index.array instanceof Uint32Array);
  assert.deepEqual(Array.from(batch.index.array.slice(-3)), [65535, 65536, 65537]);
});

function slab(min, max) {
  return new T.Box3(new T.Vector3(...min), new T.Vector3(...max));
}
function eye(visibility, camera, x, y, z) {
  camera.position.set(x, y, z);
  camera.updateMatrixWorld(true);
  visibility.prepare(camera);
}

test("wall culling keeps the loading door, foreground and silhouettes on both sides", () => {
  const walls = [slab([-6, 0, 2], [-1, 4, 2.4]), slab([1, 0, 2], [6, 4, 2.4])];
  const view = sectorVisibility(all, walls);
  const c = new T.PerspectiveCamera(60, 1, 0.05, 60);
  for (const z of [-2, 6]) {
    eye(view, c, 0, 1.6, z);
    const rear = z < 0 ? 4 : 0.1;
    const visible = (left, right, top = 1.5) =>
      view.intersectsBox(slab([left, 0.7, rear], [right, top, rear + 0.2]));
    assert.equal(visible(-4, -2), false);
    assert.equal(visible(2, 4), false);
    assert.ok(visible(-3, 0.5)); // edge of packet extends into doorway
    assert.ok(visible(-0.2, 0.2));
    assert.ok(visible(2, 4, 7)); // visible over the wall
    assert.ok(visible(3, 13));
    assert.ok(view.intersectsBox(walls[0]));
    assert.ok(view.intersectsBox(slab([2, 0, z], [4, 2, z + 0.5])));
  }
  // No reuse of an old view's occluders for shadow and cutaway cameras.
  c.near = 3;
  for (const camera of [c, new T.OrthographicCamera()]) {
    eye(view, camera, 0, 1.6, -2);
    assert.ok(view.intersectsBox(slab([-4, 0.7, 4], [-2, 1.5, 4.2])));
  }
  const clipped = sectorVisibility(none, walls);
  clipped.prepare(c);
  assert.equal(clipped.intersectsBox(walls[0]), false);
});

test("every culled packet is behind opaque steel for direct and reflected eyes", () => {
  const walls = [slab([-5, 0, -1], [5, 4, 1]), slab([6, 0, -7], [6.5, 8, 7])];
  const c = new T.PerspectiveCamera(55, 1, 0.1, 80);
  const view = sectorVisibility(all, walls);
  let seed = 9034;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  let culled = 0;
  const point = new T.Vector3(),
    hit = new T.Vector3();
  const ray = new T.Ray();
  for (let i = 0; i < 32; i++) {
    const a = (2 * Math.PI * i) / 32;
    eye(view, c, 11 * Math.sin(a), i % 2 ? -1.6 : 1.6, 11 * Math.cos(a));
    ray.origin.copy(c.position);
    for (let n = 0; n < 64; n++) {
      const target = new T.Box3().setFromCenterAndSize(
        new T.Vector3(26 * rand() - 13, 6 * rand(), 26 * rand() - 13),
        new T.Vector3(2 * rand(), 2 * rand(), 2 * rand()),
      );
      if (view.intersectsBox(target)) continue;
      culled++;
      for (let bits = 0; bits < 8; bits++) {
        point.set(
          (bits & 1 ? target.min : target.max).x,
          (bits & 2 ? target.min : target.max).y,
          (bits & 4 ? target.min : target.max).z,
        );
        ray.direction.subVectors(point, ray.origin).normalize();
        assert.ok(
          walls.some(
            (w) =>
              ray.intersectBox(w, hit) &&
              hit.distanceToSquared(ray.origin) <
                point.distanceToSquared(ray.origin),
          ),
        );
      }
    }
  }
  assert.ok(culled > 100);
});

function yard(indexed) {
  const g = new T.BufferGeometry(),
    pts = [],
    idx = [];
  for (const x of [14, -12, 1]) {
    for (let i = 0; i < 3300; i++) {
      if (!indexed || i === 0) pts.push(x, 0, 1, x + 0.3, 0, 1, x, 0.65, 1);
      const n = pts.length / 3;
      idx.push(n - 3, n - 2, n - 1);
    }
  }
  g.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
  if (indexed) g.setIndex(idx);
  const mesh = new T.Mesh(g, new T.MeshStandardMaterial());
  mesh.position.x = -6;
  mesh.updateMatrixWorld(true);
  return mesh;
}
for (const indexed of [true, false])
  test(
    "Static triangle packets retain source data and transformed bounds, indexed = " +
      indexed,
    () => {
      const mesh = yard(indexed);
      const { geometry, material } = mesh;
      const packets = spatialGeometry(mesh);
      const draws = () => mesh.geometry.groups.reduce((n, g) => n + g.count, 0);
      packets.select(right);
      assert.equal(draws(), 9900);
      const { index, groups, attributes } = mesh.geometry;
      assert.equal(attributes.position, geometry.attributes.position);
      for (let i = groups[0].start; i < groups[0].start + 9900; i++)
        assert(attributes.position.getX(index.getX(i)) >= 14);
      packets.restore();
      assert.equal(mesh.geometry, geometry);
      assert.equal(mesh.material, material);
      packets.select(all);
      assert.equal(draws(), 29700);
      assert.equal(mesh.geometry.groups.length, 1);
      packets.restore();
      packets.select(none);
      assert.equal(mesh.visible, false);
      packets.restore();
      assert(mesh.visible);
      mesh.visible = false;
      packets.select(all);
      packets.restore();
      assert.equal(mesh.visible, false);
    },
  );

test("Packing skips partial draws, transparency and pregrouped assets", () => {
  const m = yard(true);
  m.material.transparent = true;
  assert.equal(spatialGeometry(m), undefined);
  m.material.transparent = false;
  m.geometry.setDrawRange(3, 360);
  assert.equal(spatialGeometry(m), undefined);
  m.geometry.setDrawRange(0, Infinity);
  m.geometry.addGroup(0, 6, 0);
  assert.equal(spatialGeometry(m), undefined);
});

test("small props share a cell but only the hidden one leaves the main view", () => {
  const world = new T.Scene();
  const props = new T.InstancedMesh(
    new T.BoxGeometry(2.4, 0.4, 0.3),
    new T.MeshStandardMaterial(),
    2,
  );
  world.add(props);
  props.position.set(1, 0.48, 2);
  props.rotation.y = Math.PI / 2;
  const transform = new T.Matrix4();
  props.setMatrixAt(0, transform);
  props.setMatrixAt(1, transform.makeTranslation(0, 0, 1.4));
  props.setColorAt(0, new T.Color(0xff0000));
  props.setColorAt(1, new T.Color(0x00ff00));
  const { instanceMatrix, instanceColor } = props;
  const wall = slab([-3, 0, 4], [1.1, 3.5, 4.2]);
  const culler = createCulling(world, [], world, [wall]);
  const camera = new T.PerspectiveCamera(73, 2, 0.025, 60);
  camera.position.set(0, 1.55, 8);
  const color = new T.Color();
  for (const pass of [0, 1, 0]) {
    // The reflection camera below the ground sees under the wall.
    camera.position.y = pass ? -1.55 : 1.55;
    culler.begin(camera, pass);
    assert.equal(props.count, pass ? 2 : 1);
    props.getColorAt(0, color);
    assert.equal(color.getHex(), pass ? 0xff0000 : 0x00ff00);
    props.getMatrixAt(0, transform);
    assert.ok(Math.abs(transform.elements[14] - (pass ? 0 : 1.4)) < 1e-6);
    culler.end();
    assert.equal(props.instanceMatrix, instanceMatrix);
    assert.equal(props.instanceColor, instanceColor);
    assert.equal(props.count, 2);
  }
});

test("Reflections and the view keep independent instance lists and matching tints", () => {
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(0.2, 0.2, 0.2),
    new T.MeshStandardMaterial(),
    144,
  );
  mesh.geometry.computeBoundingSphere();
  const mat = new T.Matrix4(),
    col = new T.Color();
  for (let i = 0; i < 144; i++) {
    mesh.setMatrixAt(i, mat.makeTranslation([2, 10, -10][i % 3], i, 2));
    mesh.setColorAt(i, col.setRGB(i / 256, 0.5, 0.75));
  }
  const { instanceMatrix, instanceColor } = mesh;
  const parts = spatialInstances(mesh);
  const verify = (n) => {
    assert.equal(mesh.count, n);
    for (let i = 0; i < n; i++) {
      mesh.getMatrixAt(i, mat);
      mesh.getColorAt(i, col);
      assert.equal(col.r * 256, mat.elements[13]);
    }
    parts.restore();
    assert.equal(mesh.instanceMatrix, instanceMatrix);
    assert.equal(mesh.instanceColor, instanceColor);
    assert.equal(mesh.count, 144);
  };
  parts.select(right, 0);
  const first = mesh.instanceMatrix;
  const version = first.version;
  verify(48);
  parts.select(all, 1);
  assert.notEqual(mesh.instanceMatrix, first);
  verify(144);
  parts.select(right, 0);
  assert.equal(mesh.instanceMatrix.version, version);
  verify(48);
  parts.select(none, 1);
  assert(!mesh.visible);
  verify(0);
  parts.select(all, 1);
  verify(144);
  parts.select(all, 0);
  assert(first.version > version);
  verify(144);
});

function checkShots(mesh, rays) {
  const trace = mesh.raycast;
  indexShots(mesh);
  const fast = mesh.raycast;
  assert.notEqual(fast, trace);
  const run = (ray, fn) => {
    mesh.raycast = fn;
    if (mesh.isSkinnedMesh) mesh.computeBoundingSphere();
    return ray
      .intersectObject(mesh, false)
      .map((h) => [h.distance, h.faceIndex, h.uv, h.point, h.normal]);
  };
  let hits = 0;
  for (const ray of rays) {
    const expected = run(ray, trace);
    hits += expected.length;
    assert.deepEqual(run(ray, fast), expected);
    assert.deepEqual(mesh.geometry.drawRange, { start: 0, count: Infinity });
  }
  assert.ok(hits > 0);
}

test("shot acceleration preserves cover faces, UVs and range on transformed indexed and unindexed batches", () => {
  const shape = new T.BoxGeometry(6, 4, 2, 12, 10, 7);
  for (const geo of [shape, shape.toNonIndexed()]) {
    const mesh = new T.Mesh(
      geo,
      new T.MeshBasicMaterial({ side: T.DoubleSide }),
    );
    mesh.position.set(0.9, 0, -1);
    mesh.scale.set(1, 0.7, 1.4);
    mesh.rotation.y = 0.35;
    mesh.updateMatrixWorld(true);
    checkShots(
      mesh,
      Array.from(
        { length: 60 },
        (_, i) =>
          new T.Raycaster(
            new T.Vector3(((i % 15) - 7) * 0.53, ((i % 7) - 3) * 0.52, 5),
            new T.Vector3(0, 0, -1),
            0,
            i % 3 ? 20 : 4,
          ),
      ),
    );
    geo.setDrawRange(3, 60);
    new T.Raycaster(
      new T.Vector3(0, 0, 6),
      new T.Vector3(0, 0, -1),
    ).intersectObject(mesh);
    assert.deepEqual(geo.drawRange, { start: 3, count: 60 });
  }
});

test("shot acceleration follows skinning and shape keys without changing hit order", () => {
  const geo = new T.PlaneGeometry(3, 2, 20, 20);
  const pos = geo.attributes.position,
    delta = pos.clone();
  const ids = [],
    weights = [];
  for (let i = 0; i < pos.count; i++) {
    const t = 0.5 + pos.getX(i) / 3;
    ids.push(0, 1, 0, 0);
    weights.push(1 - t, t, 0, 0);
    delta.setXYZ(i, 0, 0.4 * Math.cos(i), 0.3);
  }
  geo.setAttribute("skinIndex", new T.Uint16BufferAttribute(ids, 4));
  geo.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = [delta];
  const mesh = new T.SkinnedMesh(
    geo,
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
  );
  const bones = [new T.Bone(), new T.Bone()];
  mesh.add(...bones);
  mesh.bind(new T.Skeleton(bones));
  mesh.position.x = -0.5;
  mesh.morphTargetInfluences[0] = 0.8;
  bones[1].rotation.y = 0.7;
  bones[1].position.set(2, 0.8, 0);
  mesh.updateMatrixWorld(true);
  checkShots(
    mesh,
    Array.from(
      { length: 70 },
      (_, i) =>
        new T.Raycaster(
          new T.Vector3(((i % 17) - 7) * 0.39, ((i % 7) - 3) * 0.41, 4),
          new T.Vector3(0, 0, -1),
        ),
    ),
  );
});
