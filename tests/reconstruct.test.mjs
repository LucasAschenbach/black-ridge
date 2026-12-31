import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  fieldAngle,
  magnifiedScope,
  ocularRadius,
  prismRadius,
} from "../src/weapons/eyepiece.js";
import { reconstruction } from "../src/render/reconstruct.js";
import { resolutionBudget, worldScale } from "../src/render/resolution.js";
import { framePacer } from "../src/render/pacing.js";
import { puddles } from "../src/render/daylight.js";
import { equipmentLight } from "../src/render/hall-light.js";
import { coatedLens } from "../src/weapons/weapon-detail.js";

function renderer() {
  return {
    extensions: { has: () => true },
    shadowMap: { autoUpdate: true },
    setRenderTarget(target) {
      this.target = target;
    },
    getRenderTarget() {
      return this.target;
    },
    clear() {},
    render() {},
  };
}
const equal = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " vs " + b);

test("display pacing follows the frame cap without accumulating debt", () => {
  for (const hz of [60, 90, 120, 144]) {
    for (const cap of [0, 20, 30, 60]) {
      const present = framePacer();
      let count = 0;
      for (let i = 0; i < hz * 5; i++)
        count += +present(Math.round((1000 * i) / hz), cap);
      assert.equal(count, 5 * (cap || hz));
    }
  }
  const present = framePacer();
  assert.ok(present(0, 20));
  assert.ok(!present(16, 20));
  assert.ok(present(17, 30)); // deployment
  assert.ok(present(1200, 30));
  assert.ok(!present(1217, 30)); // no catch-up burst
  assert.ok(present(1220, 0));
  assert.ok(present(0, 60));
});

test("distant mirror reuse ends on a cut, close view or translation", () => {
  const gl = renderer(),
    world = new T.Scene();
  const road = new T.Mesh();
  world.add(road);
  const eye = new T.PerspectiveCamera(54, 2, 0.1, 150);
  eye.position.set(0, 1.65, 0);
  const uniforms = {
    reflectedVP: { value: new T.Matrix4() },
    mirrorOn: {},
    reflectionMap: {},
    waterTime: {},
  };
  let captures = 0;
  gl.getDrawingBufferSize = (target) => target.set(2784, 1392);
  gl.render = () => {
    assert.equal(road.visible, false);
    captures++;
  };
  const reflect = puddles(world, gl, road.material, uniforms);
  function draw(clock, focused = true, enabled = true) {
    uniforms.waterTime.value = clock;
    eye.updateMatrixWorld();
    reflect(eye, enabled, null, focused);
    assert.equal(road.visible, true);
    assert.equal(gl.shadowMap.autoUpdate, true);
    assert.equal(uniforms.mirrorOn.value, enabled);
    return captures;
  }
  assert.equal(draw(0), 1);
  const transform = uniforms.reflectedVP.value.clone();
  eye.rotation.y += 0.005;
  assert.equal(draw(0.034), 1);
  assert.ok(uniforms.reflectedVP.value.equals(transform));
  assert.equal(draw(0.05), 1);
  assert.equal(draw(0.066), 2);
  assert.equal(draw(0.1, false), 2);
  eye.rotation.y += 0.02;
  assert.equal(draw(0.116, false), 3);
  eye.rotation.x -= 0.22;
  assert.equal(draw(0.12), 4);
  assert.equal(draw(0.154), 5);
  eye.position.z += 0.4;
  assert.equal(draw(0.16), 6);
  assert.equal(draw(0.165, false, false), 6);
  assert.equal(draw(0.17), 7);
});

test("the wet road at both lower ADS corners stays inside the mirror, including on a cached frame", () => {
  const gl = renderer(), world = new T.Scene(), road = new T.Mesh();
  world.add(road);
  const eye = new T.PerspectiveCamera(54, 1920 / 962, 0.1, 150);
  eye.position.set(0, 1.65, 12);
  const uniforms = {
    reflectedVP: { value: new T.Matrix4() },
    mirrorOn: {}, reflectionMap: {}, waterTime: { value: 0 },
  };
  gl.getDrawingBufferSize = (target) => target.set(1920, 962);
  let captures = 0;
  gl.render = () => {
    captures++;
    assert.equal(gl.target.width, 900, "keep the existing reflection budget");
  };
  const reflect = puddles(world, gl, road.material, uniforms);
  for (const pitch of [-0.035, -0.46]) {
    for (const pan of [0, 0.005]) {
      eye.rotation.set(pitch, -0.07 + pan, 0.026, "YXZ");
      eye.updateMatrixWorld();
      uniforms.waterTime.value += pan ? 0.016 : 1;
      reflect(eye, true, null, true);
      assert(uniforms.mirrorOn.value);
      for (const x of [-1, 1]) {
        const ray = new T.Vector3(x, -1, 0.5).unproject(eye).sub(eye.position);
        const floor = ray.multiplyScalar(-eye.position.y / ray.y).add(eye.position);
        const hit = floor.applyMatrix4(uniforms.reflectedVP.value);
        assert(Math.abs(hit.x) < 0.98 && Math.abs(hit.y) < 0.95,
          "leave space for ripples and the old projection during a turn");
      }
    }
  }
  assert.equal(captures, 2);
});

test("only Adaptive can opt into a smaller high-DPI world", () => {
  assert.equal(worldScale(3840, 2160, false), 1);
  assert.equal(worldScale(1920, 1080, true), 1);
  assert.ok(worldScale(3840, 2160, true) >= 0.625);
  equal(worldScale(2784, 1392, true) ** 2 * 2784 * 1392, 1760000);
});

test("Adaptive ignores isolated spikes, freezes for the scope, recovers quality and respects manual overrides", () => {
  const output = { width: 2784, height: 1392 };
  const budget = resolutionBudget({
    domElement: output,
    getContext: () => ({ getExtension: () => null }),
  });
  const initial = worldScale(output.width, output.height, true);
  const feed = (count, dt, playing = true, adaptive = true) => {
    let scale;
    for (let i = 0; i < count; i++) {
      scale = budget.begin(adaptive, playing, dt);
      budget.end();
    }
    return scale;
  };
  equal(feed(1, 0.049), initial);
  equal(feed(120, 1 / 60), initial);
  equal(feed(90, 1 / 30, false), initial);
  equal(feed(46, 1 / 30), 0.625);
  equal(feed(10, 0.2), 0.625);
  equal(feed(500, 1 / 60), 0.625);
  assert.ok(feed(1900, 1 / 60) > 0.625);
  equal(feed(120, 1 / 30, true, false), 1);
  equal(feed(2, 1 / 60), initial);
  output.width = 1280;
  output.height = 720;
  equal(feed(120, 1 / 30), 1);
});

test("Adaptive does not treat the 30 FPS cap as missed refreshes", () => {
  const budget = resolutionBudget({
    domElement: { width: 1920, height: 1080 },
    getContext: () => ({ getExtension: () => null }),
  });
  for (let i = 0; i < 360; i++) {
    equal(budget.begin(true, true, 1 / 30, 30), 1);
    budget.end();
  }
});

test("Adaptive responds to sustained sub-16 fps overload, ignoring background gaps", () => {
  const output = { width: 1920, height: 1080 };
  const budget = resolutionBudget({
    domElement: output,
    getContext: () => ({ getExtension: () => null }),
  });
  const feed = (dt) => {
    const scale = budget.begin(true, true, dt);
    budget.end();
    return scale;
  };
  for (let i = 0; i < 80; i++) equal(feed(0.5), 1);
  for (let i = 0; i < 80; i++) feed(0.083);
  assert.ok(feed(0.083) < 1);
});

test("Adaptive reads only finished, valid timer samples and leaves other GPU queries alone", () => {
  let busy = true,
    ready = false,
    active = 0,
    reads = 0,
    disjoint = true;
  const gl = {
    getExtension: () => ({}),
    getQuery: () => busy,
    createQuery: () => ({}),
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    beginQuery() {
      assert.equal(active++, 0);
    },
    endQuery() {
      assert.equal(--active, 0);
    },
    deleteQuery() {},
    getParameter: () => disjoint,
    getQueryParameter(q, type) {
      if (type === 1) return ready;
      assert.ok(ready);
      reads++;
      return 8e6;
    },
  };
  const output = { width: 2784, height: 1392 };
  const budget = resolutionBudget({ domElement: output, getContext: () => gl });
  const feed = (count) => {
    let scale;
    for (let i = 0; i < count; i++) {
      scale = budget.begin(true, true, 1 / 60);
      if (busy) assert.equal(active, 0);
      budget.end();
    }
    return scale;
  };
  const initial = feed(120);
  busy = false;
  feed(38);
  assert.equal(reads, 0);
  ready = true;
  equal(feed(160), initial);
  assert.ok(reads > 0);
  disjoint = false;
  assert.ok(feed(64) > initial);
  equal(feed(670), 1);
});

test("overlay samples fixed views asynchronously without influencing adaptive resolution", () => {
  let queries = 0, reads = 0, deleted = 0, disjoint = false, ready = false;
  const gl = {
    getExtension: () => ({}),
    getQuery: () => null,
    createQuery: () => ++queries,
    beginQuery() {},
    endQuery() {},
    deleteQuery() { deleted++; },
    getParameter: () => disjoint,
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    getQueryParameter(q, key) {
      if (key === 1) return ready;
      assert(ready);
      reads++;
      return 23e6;
    },
  };
  const budget = resolutionBudget({
    domElement: { width: 2784, height: 1392 }, getContext: () => gl,
  });
  function fixed(profile, frames) {
    let ms;
    for (let i = 0; i < frames; i++) {
      assert.equal(budget.begin(false, true, 1 / 60, 60, false, profile), 1);
      ms = budget.end();
    }
    return ms;
  }
  fixed(false, 40);
  assert.equal(queries, 0);
  assert.equal(fixed(true, 27), undefined);
  assert.equal(queries, 1);
  assert.equal(reads, 0);
  ready = true;
  assert.equal(fixed(true, 13), 23);
  disjoint = true;
  assert.equal(fixed(true, 13), undefined);
  fixed(false, 1);
  assert.equal(deleted, queries);
  disjoint = false;
  // An expensive scoped view must never push a returning player to a
  // lower scale, or supply a stale timing for the unscoped camera.
  const scale = worldScale(2784, 1392, true);
  for (let i = 0; i < 80; i++) {
    equal(budget.begin(true, false, 1 / 30, 60, false, true), scale);
    budget.end();
  }
  equal(budget.begin(true, true, 1 / 60, 60, false, true), scale);
  assert.equal(budget.end(), undefined);
  assert.equal(deleted, queries);
});

test("jitter affects only world draws and discards the old pair on resize or camera change", () => {
  const r = renderer(),
    view = new T.PerspectiveCamera(54, 2, 0.025, 250);
  view.setViewOffset(3000, 1500, 43, 12, 2700, 1350);
  const original = view.projectionMatrix.clone(),
    inverse = view.projectionMatrixInverse.clone();
  const buffer = new T.WebGLRenderTarget(2700, 1350);
  const history = reconstruction(
    r,
    new T.PlaneGeometry(2, 2),
    "",
    { value: new T.Matrix4() },
    T.HalfFloatType,
    true,
  );
  const { uniforms: u } = history.scene.children[0].material;
  let pushes = 0,
    pops = 0;
  let offset = [];
  const cull = {
    begin(camera, pass, height) {
      pushes++;
      assert.equal(pass, 0);
      assert.equal(height, buffer.height);
      assert.ok(r.target.height < height);
      assert.equal(r.target.texture.type, T.UnsignedInt101111Type);
      assert.notEqual(r.target, buffer);
      const m = camera.projectionMatrix;
      offset.push(
        ((m.elements[8] - original.elements[8]) * r.target.width) / 2,
      );
      equal(offset.at(-1), u.phase.value.x);
      equal(m.clone().multiply(camera.projectionMatrixInverse).elements[0], 1);
    },
    end() {
      pops++;
    },
  };
  const frame = (paired, cam = view, scale = 0.7) => {
    history.capture({}, cam, buffer, scale, cull);
    assert.equal(r.target, buffer);
    assert.deepEqual(cam.projectionMatrix, original);
    assert.deepEqual(cam.projectionMatrixInverse, inverse);
    assert.equal(u.paired.value, paired);
    assert.equal(u.present.value !== u.past.value, paired);
    assert.equal(u.depthNow.value !== u.depthThen.value, paired);
  };
  frame(false);
  frame(true);
  equal(Math.abs(offset[0]), 0.25);
  equal(offset[0] + offset[1], 0);
  frame(false, view, 0.75);
  frame(false, view.clone());
  frame(false);
  frame(true);
  const previous = u.past.value;
  history.reset(true);
  assert.equal(previous.image.width, 1);
  frame(false);
  r.render = () => {
    throw new Error("cancel");
  };
  assert.throws(() => history.capture({}, view, buffer, 0.7, cull), /cancel/);
  assert.deepEqual(view.projectionMatrix, original);
  assert.deepEqual(view.projectionMatrixInverse, inverse);
  assert.equal(r.target, buffer);
  assert.equal(pushes, pops);
  r.render = () => {};
  frame(false);
});

test("the cropped field preserves full lens coordinates at acquisition and full zoom", () => {
  const r = renderer();
  const glass = new T.Mesh(new T.CircleGeometry(ocularRadius, 32));
  const scope = magnifiedScope(glass);
  const world = new T.Scene();
  for (const [w, h, shoulder, high] of [
    [1280, 720, 0.54, false],
    [1920, 1080, 0.85, true],
    [2784, 1392, 1, true],
    [1440, 1600, 0.94, true],
  ]) {
    const cam = new T.PerspectiveCamera(52, w / h, 0.025, 250);
    cam.position.set(-4, 1.56, 13);
    cam.rotation.set(-0.04, 0.46, 0.016);
    cam.updateMatrixWorld();
    const view = new T.PerspectiveCamera(60, w / h, 0.01, 5);
    glass.position.set(0.007 * shoulder, 0.011 * (1 - shoulder), -0.17);
    glass.rotation.set(0.015, -0.007, 0.06);
    scope.prepare(cam, view, shoulder, 3);
    const ref = cam.clone();
    ref.aspect = 1;
    ref.fov = fieldAngle(52, 0.79 / 3);
    ref.updateProjectionMatrix();
    ref.updateMatrixWorld();
    const buffer = new T.WebGLRenderTarget(w, h);
    let passCount = 0,
      ended = 0,
      field;
    const cull = {
      begin(camera, pass, height) {
        field = camera;
        assert.equal(pass, 2);
        assert.equal(r.shadowMap.autoUpdate, false);
        const { viewport: v, width: pixels } = r.target;
        assert.equal(height, v.w);
        assert.ok(v.w < pixels && v.z < pixels);
        assert.ok(v.z > 0 && v.w > 0 && v.x >= 0 && v.y >= 0);
        const point = new T.Vector3();
        for (const [x, y] of [
          [0, 0],
          [0.17, -0.28],
          [-0.38, 0.22],
        ]) {
          point.set(x, y, 0).unproject(ref).project(camera);
          equal(v.x + 0.5 * (1 + point.x) * v.z, 0.5 * (1 + x) * pixels);
          equal(v.y + 0.5 * (1 + point.y) * v.w, 0.5 * (1 + y) * pixels);
        }
        passCount++;
      },
      end() {
        ended++;
      },
    };
    scope.capture(r, buffer, world, high, cull);
    assert.equal(passCount, 1);
    assert.equal(ended, 1);
    assert.equal(field.view.enabled, false);
    assert.equal(r.shadowMap.autoUpdate, true);
    assert.equal(r.target, buffer);
    const center = cam
      .getWorldDirection(new T.Vector3())
      .multiplyScalar(5)
      .add(cam.position);
    if (scope.bell.w > 0.45) {
      assert.ok(scope.projectMarker(center, cam));
      equal(center.x, 2 * scope.aim.x - 1);
      equal(center.y, 2 * scope.aim.y - 1);
    } else {
      assert.equal(scope.projectMarker(center, cam), false);
    }
    r.render = () => {
      throw Error("cancel");
    };
    assert.throws(() => scope.capture(r, buffer, world, high, cull), /cancel/);
    assert.equal(field.view.enabled, false);
    assert.equal(r.shadowMap.autoUpdate, true);
    assert.equal(r.target, buffer);
    assert.equal(ended, 2);
    r.render = () => {};
  }
});

test("scope light follows the field projection and releases its sampled depth when disabled", () => {
  const r = renderer();
  const glass = new T.Mesh(new T.CircleGeometry(ocularRadius, 32));
  glass.position.set(0.007, 0, -0.17);
  const scope = magnifiedScope(glass);
  const camera = new T.PerspectiveCamera(52, 2, 0.025, 250);
  const view = new T.PerspectiveCamera(60, 2, 0.01, 5);
  const world = new T.Scene();
  const buffer = new T.WebGLRenderTarget(1280, 600);
  const air = new T.WebGLRenderTarget(112, 112);
  const shader = { uniforms: {}, fragmentShader: "#include <opaque_fragment>" };
  glass.material.onBeforeCompile(shader, r);
  const u = shader.uniforms;
  scope.prepare(camera, view, 1, 3);
  const illuminate = (field, image) => {
    assert.equal(field.view.enabled, false);
    equal(field.fov, fieldAngle(52, 0.79 / 3));
    assert.equal(field.aspect, 1);
    assert.equal(image.texture, u.scopeScene.value);
    assert.ok(image.depthTexture?.isDepthTexture);
    assert.notEqual(image.depthTexture, buffer.depthTexture);
    r.setRenderTarget(air);
    return air.texture;
  };
  scope.capture(r, buffer, world, false, null, illuminate);
  assert.equal(r.target, buffer);
  assert.equal(u.scopeAir.value, air.texture);
  assert.ok(u.scopeDepth.value.isDepthTexture);
  assert.ok(u.scopeLit.value);
  scope.capture(r, buffer, world, false, null);
  assert.equal(u.scopeAir.value, null);
  assert.equal(u.scopeDepth.value, null);
  assert.equal(u.scopeLit.value, false);
  assert.throws(() => scope.capture(r, buffer, world, false, null, (field, image) => {
    illuminate(field, image);
    throw Error("cancel");
  }), /cancel/);
  assert.equal(r.target, buffer);
  assert.equal(r.shadowMap.autoUpdate, true);
});

test("both magnifiers keep live map probe bindings and a separate aiming field", () => {
  const camera = new T.PerspectiveCamera(55, 2, 0.01, 100);
  for (const prism of [false, true]) {
    const radius = prism ? prismRadius : ocularRadius;
    const glass = coatedLens(new T.Group(), 0, 0, -0.18, radius, false);
    const scope = magnifiedScope(glass, prism);
    const shader = { ...T.ShaderLib.standard, uniforms: {} };
    glass.material.onBeforeCompile(shader, renderer());
    for (const key of ["dockProbe", "powerProbe", "eyeRotation", "shelter"])
      assert.equal(shader.uniforms[key], equipmentLight[key]);
    assert.match(shader.fragmentShader, /reflectedMap\(-sight/);
    assert.ok(shader.uniforms.scopeScene);
    scope.prepare(camera, camera, 0, 3);
    assert.equal(shader.uniforms.sightLight.value, 0);
    scope.prepare(camera, camera, 1, 3);
    assert.equal(shader.uniforms.sightLight.value, 1);
  }
});

test("prisms share a small field buffer and do no scene work before acquisition", () => {
  const r = renderer(),
    scene = new T.Scene();
  const world = new T.PerspectiveCamera(52, 2, 0.025, 250);
  const view = new T.PerspectiveCamera(60, 2, 0.01, 5);
  const buffer = new T.WebGLRenderTarget(1920, 960);
  const images = [];
  r.render = (s, camera) => {
    images.push(r.target);
    assert.equal(s, scene);
    assert.ok(r.target.height < buffer.height / 2);
    // A world point 12 pixels to the right lands 24 pixels from the reticle.
    const target = new T.Vector3(24 / buffer.width, 0, 0.5).unproject(world);
    target.project(camera);
    const v = r.target.viewport;
    const u = (v.x + 0.5 * (1 + target.x) * v.z) / r.target.width;
    equal((u - 0.5) * 0.38 * buffer.height, 24);
  };
  for (const z of [-0.31, -0.37]) {
    const glass = new T.Mesh(new T.CircleGeometry(prismRadius, 32));
    glass.position.z = z;
    const scope = magnifiedScope(glass, true);
    for (const shoulder of [0, 0.46, 1, 0]) {
      scope.prepare(world, view, shoulder, 2);
      scope.capture(r, buffer, scene, true);
      assert.equal(world.fov, 52);
    }
  }
  assert.equal(images.length, 2);
  assert.equal(images[0], images[1]);
  assert.equal(r.target, buffer);
});
