import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { model } from "../tools/operators/match-models.mjs";
import { indexShots, traceVolley } from "../src/render/shot-trace.js";

function hits(ray, object, trace) {
  const out = [];
  trace.call(object, ray, out);
  return out.map(({ object: owner, ...hit }) => {
    assert.equal(owner, object);
    return hit;
  });
}

test("all four match suits keep exact intersections, including the shortened holster and a second pose", async () => {
  for (const name of ["rook", "gray", "vale", "flint"]) {
    const { scene } = await model("ridge/" + name);
    let mesh;
    scene.traverse((o) => {
      if (o.isSkinnedMesh && o.material.name === "operator") mesh = o;
    });
    scene.rotation.y = 0.54;
    scene.position.set(-1.3, 0.04, 1.9);
    scene.updateMatrixWorld(true);
    const original = mesh.raycast;
    indexShots(mesh);
    assert.notEqual(mesh.raycast, original);
    const ray = new T.Raycaster(),
      g = mesh.geometry,
      index = g.index;
    const point = new T.Vector3(),
      v = new T.Vector3();
    const stowed = g.userData.stowedIndices ?? 0;
    for (let pose = 0; pose < 2; pose++) {
      if (pose) {
        mesh.skeleton.bones.forEach((b, i) => {
          if (i % 6 === 1) b.rotateZ(0.18);
        });
        scene.updateMatrixWorld(true);
        if (stowed) g.setDrawRange(0, index.count - stowed);
      }
      mesh.computeBoundingSphere();
      const bounds = mesh.boundingSphere.clone();
      let count = 0;
      traceVolley(ray, () => {
        for (let i = 0; i < 8; i++) {
          const first =
            i === 0 && stowed
              ? index.count - 3
              : 3 * ((7381 * i + 273) % (index.count / 3));
          point.set(0, 0, 0);
          for (let j = 0; j < 3; j++)
            point.add(mesh.getVertexPosition(index.getX(first + j), v));
          point.multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld);
          ray.ray.direction
            .set(Math.sin(2 * i), 0.27, Math.cos(2 * i))
            .normalize();
          ray.ray.origin.copy(point).addScaledVector(ray.ray.direction, -4);
          const expected = hits(ray, mesh, original);
          count += expected.length;
          assert.deepEqual(hits(ray, mesh, mesh.raycast), expected, name);
          assert.equal(g.index, index);
          assert.equal(
            g.drawRange.count,
            pose && stowed ? index.count - stowed : Infinity,
          );
          assert.deepEqual(mesh.boundingSphere, bounds);
        }
      });
      assert.ok(count > 0, name);
    }
  }
});

test("non-uniformly scaled instances retain object, instance ID, UV, normal and file order", () => {
  const geometry = new T.TorusGeometry(0.74, 0.26, 24, 46);
  const object = new T.InstancedMesh(
    geometry,
    new T.MeshStandardMaterial({ side: T.DoubleSide }),
    4,
  );
  for (let i = 0; i < 4; i++) {
    object.setMatrixAt(
      i,
      new T.Matrix4()
        .makeScale(i * 0.15 + 0.7, 0.8, 1.4)
        .setPosition(0, 0, i === 3 ? 2 : i),
    );
  }
  object.rotation.x = -0.04;
  object.updateMatrixWorld(true);
  const trace = object.raycast;
  indexShots(object);
  assert.notEqual(object.raycast, trace);
  let count = 0;
  for (let i = 0; i < 48; i++) {
    const ray = new T.Raycaster(
      new T.Vector3(0.8 * Math.sin(i), 0.6 * Math.cos(i), 5),
      new T.Vector3(0, 0, -1),
      i % 4,
      5.02,
    );
    const expected = hits(ray, object, trace);
    count += expected.length;
    assert.deepEqual(hits(ray, object, object.raycast), expected);
  }
  assert.ok(count > 100);
});

test("coincident triangle centers terminate and preserve file order on ties", () => {
  const g = new T.BufferGeometry();
  const corners = [-1, -1, 0, 1, -1, 0, 0, 1, 0];
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute(Array(420).fill(corners).flat(), 3),
  );
  const mesh = new T.Mesh(g);
  const trace = mesh.raycast;
  const ray = new T.Raycaster(new T.Vector3(0, 0, 1), new T.Vector3(0, 0, -1));
  indexShots(mesh);
  const expected = hits(ray, mesh, trace);
  assert.equal(expected.length, 420);
  assert.deepEqual(hits(ray, mesh, mesh.raycast), expected);
  assert.equal(g.index, null);
});

test("a volley reuses joint transforms without rounding mixed weights or signed morphs", () => {
  const g = new T.SphereGeometry(0.65, 36, 20);
  const n = g.attributes.position.count;
  const indices = [],
    weights = [],
    shape = [];
  for (let i = 0; i < n; i++) {
    indices.push(0, 1, 0, 0);
    weights.push(i % 256, 255 - (i % 256), 0, 0);
    shape.push(0.04 * Math.sin(i), 0.07, 0.12 * Math.cos(i));
  }
  g.setAttribute("skinIndex", new T.Uint16BufferAttribute(indices, 4));
  g.setAttribute("skinWeight", new T.Uint8BufferAttribute(weights, 4, true));
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [new T.Float32BufferAttribute(shape, 3)];
  const mesh = new T.SkinnedMesh(
    g,
    new T.MeshStandardMaterial({ side: T.DoubleSide }),
  );
  const root = new T.Bone(),
    joint = new T.Bone();
  root.add(joint);
  joint.position.set(0.05, 0.12, 0.23);
  mesh.add(root);
  mesh.position.set(1.3, 1.8, -0.6);
  mesh.rotation.y = -0.46;
  mesh.scale.set(1.2, 0.87, 1.07);
  mesh.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton([root, joint]));
  const trace = mesh.raycast;
  const sample = mesh.getVertexPosition;
  indexShots(mesh);
  assert.notEqual(mesh.raycast, trace);
  const ray = new T.Raycaster();
  let count = 0;
  for (const pose of [-0.84, 0.19, 1]) {
    mesh.morphTargetInfluences[0] = pose;
    joint.rotation.z = pose * 0.49;
    mesh.updateMatrixWorld(true);
    mesh.computeBoundingSphere();
    traceVolley(ray, () => {
      for (let i = 0; i < 24; i++) {
        ray.ray.direction.set(Math.sin(i), 0.22, Math.cos(i)).normalize();
        ray.ray.origin
          .copy(mesh.position)
          .addScaledVector(ray.ray.direction, -2);
        const expected = hits(ray, mesh, trace);
        count += expected.length;
        assert.deepEqual(hits(ray, mesh, mesh.raycast), expected);
        assert.equal(mesh.getVertexPosition, sample);
      }
    });
  }
  assert.ok(count >= 144);
});

test("an interrupted hit test puts the full source buffers and draw range back", () => {
  const mesh = new T.Mesh(new T.SphereGeometry(1, 40, 40));
  const ray = new T.Raycaster(
    new T.Vector3(0, 0.1, 3),
    new T.Vector3(0, 0, -1),
  );
  const { index } = mesh.geometry;
  const trace = mesh.raycast,
    position = mesh.getVertexPosition;
  indexShots(mesh);
  mesh.getVertexPosition = () => {
    throw Error("cancel");
  };
  assert.throws(
    () => traceVolley(ray, () => ray.intersectObject(mesh)),
    /cancel/,
  );
  assert.equal(mesh.geometry.index, index);
  assert.deepEqual(mesh.geometry.drawRange, { start: 0, count: Infinity });
  mesh.getVertexPosition = position;
  assert.deepEqual(hits(ray, mesh, mesh.raycast), hits(ray, mesh, trace));
});
