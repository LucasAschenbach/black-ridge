import test from "node:test";
import assert from "node:assert/strict";
import { Vector3, Object3D, PerspectiveCamera } from "three";
import { muzzleLights } from "../src/render/muzzle-light.js";

const point = (z, x = 0, y = 1.65) => new Vector3(x, y, z);
const eye = point(0);
const wall = { x: 0, z: -0.75, w: 1, d: 0.1, h: 2.5 };

test("a flash stays on the near side of the closest wall without blocking an open cab", () => {
  const lights = muzzleLights();
  const a = lights.uniforms.flashA.value;
  const roof = { ...wall, z: -0.3, minY: 2.2 };
  const far = { ...wall, z: -1.35 };
  lights.burst(point(-1.6), eye, "vss", [roof, far, wall], eye);
  assert.ok(Math.abs(a.shot.z + 0.5) < 1e-6);
  assert.equal(a.near.max.z, wall.z + wall.d);
  assert.equal(a.far.max.z, far.z + far.d);
  lights.clear();
  lights.burst(point(-1), eye, "vss", [roof], eye);
  assert.equal(a.shot.z, -1);
  assert.equal(a.near.min.y, roof.minY);
  assert.equal(a.far.max.length(), 0);
});

test("remote gunfire cannot displace two fresh nearby shots, old flashes expire and clear", () => {
  const lights = muzzleLights();
  const a = lights.uniforms.flashA.value.shot,
    b = lights.uniforms.flashB.value.shot;
  const first = () => lights.burst(point(-0.9), eye, "shotgun", [], eye);
  first();
  lights.burst(point(-2), point(-3), "scarl", [], eye);
  const remote = () => lights.burst(point(22), point(23), "vss", [], eye);
  remote();
  assert.equal(a.z, -0.9);
  assert.equal(b.z, -2);
  const initial = a.w;
  lights.tick(0.039);
  assert.ok(a.w > initial * 0.45 && a.w < initial * 0.6);
  first();
  assert.equal(b.z, -0.9);
  lights.tick(0.07);
  assert.equal(a.w, 0);
  assert.ok(b.w > 0);
  remote();
  assert.equal(a.z, 22);
  lights.clear();
  assert.equal(a.w + b.w, 0);
});

test("first person flash projects to the tip under a different lens and respects barrel extensions", () => {
  const lights = muzzleLights();
  const camera = new PerspectiveCamera(65, 1.9, 0.05, 160);
  const view = new PerspectiveCamera(49, 1.9, 0.01, 6);
  camera.position.set(13, 1.65, 7);
  camera.rotation.set(-0.21, 1.2, 0.03, "YXZ");
  camera.updateMatrixWorld();
  const socket = new Object3D();
  socket.position.set(0.13, -0.04, -0.84);
  const projected = socket.position.clone().project(view);
  for (const extra of [0, 0.08]) {
    lights.clear();
    lights.local(camera, view, socket, "shotgun", [], extra);
    const world = new Vector3().copy(lights.uniforms.flashA.value.shot);
    assert.ok(
      Math.abs(camera.position.distanceTo(world) - (0.95 + extra)) < 1e-6,
    );
    world.project(camera);
    assert.ok(Math.abs(world.x - projected.x) < 1e-6);
    assert.ok(Math.abs(world.y - projected.y) < 1e-6);
  }
});
