import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { model, matchModels } from "../tools/operators/match-models.mjs";
import {
  actorBounds,
  actorLevel,
  meshKey,
  unpackLevels,
  setActorDetail,
} from "../src/render/actor-detail.js";
import { createCulling } from "../src/render/rendering.js";

const raw = () => gunzipSync(readFileSync("public/ridge/actor-detail.bin"));
const levels = unpackLevels(Uint8Array.from(raw()).buffer);

test("projected size has a dead band at each detail transition", () => {
  for (const [i, pixels] of [395, 173, 77].entries()) {
    assert.equal(actorLevel(pixels), i);
    assert.equal(actorLevel(0.96 * pixels, i), i);
    assert.equal(actorLevel(0.96 * pixels, i + 1), i + 1);
    assert.equal(actorLevel(0.89 * pixels, i), i + 1);
    assert.equal(actorLevel(pixels, i + 1), i);
  }
  assert.equal(actorLevel(900, 3), 0);
  assert.equal(actorLevel(24, 0), 3);
});

test("incomplete or corrupt index data is rejected before use", () => {
  const data = Uint8Array.from(raw()).buffer;
  assert.throws(() => unpackLevels(data.slice(0, -2)));
  const words = new Uint16Array(data);
  words[7] = words[4]; // first index is outside the vertex array
  assert.throws(() => unpackLevels(data), /vertex/);
});

test("all four outfits, held weapons and the factory optic have current levels", async () => {
  const matched = new Set();
  for await (const { name, root, suit } of matchModels()) {
    let original = 0;
    const counts = [0, 0, 0];
    root.traverseVisible((o) => {
      if (!o.isMesh || o.material.name === "arms") return;
      const g = o.geometry,
        n = g.index?.count ?? g.attributes.position.count;
      if (n < 1500) return;
      const entry = levels.get(meshKey(g));
      matched.add(entry);
      assert.ok(entry, name + " " + o.name);
      original += n;
      assert.equal(entry.count, g.attributes.position.count);
      const holster = g.userData.stowedIndices;
      const grip = holster && new Set(g.index.array.slice(-holster));
      entry.levels.forEach(({ index, stowed }, i) => {
        counts[i] += index.count;
        assert.equal(!!stowed, !!holster);
        if (holster) {
          assert.ok(index.array.subarray(-stowed).every((v) => grip.has(v)));
          assert.ok(
            index.array.subarray(0, -stowed).every((v) => !grip.has(v)),
          );
        }
      });
    });
    if (original)
      assert.ok(
        counts[0] <= original &&
          counts[1] <= counts[0] &&
          counts[2] <= counts[1],
        name,
      );
    if (suit) assert.ok(counts[2] < original * 0.13, name);
  }
  assert.equal(matched.size, levels.size);
});

test("the lens, mirror and shadow atlas select and restore independent meshes", async () => {
  const { scene: root } = await model("ridge/rook");
  const world = new T.Scene(),
    cast = new T.Scene();
  world.add(cast);
  const local = { root: new T.Group() };
  local.root.visible = false;
  cast.add(root, local.root);
  root.position.z = -12;
  world.updateMatrixWorld(true);
  const parts = [];
  root.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.castShadow = true;
      parts.push(o);
    }
  });
  const body = parts.find((o) => o.material.name === "operator");
  const original = body.geometry;
  const entry = levels.get(meshKey(original));
  const camera = new T.PerspectiveCamera(60, 1, 0.05, 60);
  const lens = new T.PerspectiveCamera(12, 1, 0.05, 60);
  const mirror = camera.clone();
  mirror.layers.enable(3);
  const pool = [{ root, hp: 100 }];
  const view = (eye, height = 1080, detailHeight) => {
    world.onBeforeRender(null, world, eye, {
      viewport: new T.Vector4(0, 0, 1920, height),
      texture: { userData: { detailHeight } },
    });
    const g = body.geometry;
    world.onAfterRender();
    return g;
  };
  setActorDetail(world, cast, pool, local, levels);
  const eye = view(camera);
  assert.equal(eye.index, entry.levels[1].index);
  assert.equal(eye.attributes, original.attributes);
  assert.equal(view(camera, 480, 1080), eye);
  assert.equal(view(camera, 480).index, entry.levels[2].index);
  assert.equal(view(lens), original);
  assert.equal(view(mirror, 320).index, entry.levels[2].index);
  assert.equal(view(camera), eye);
  assert.equal(body.geometry, original);
  cast.onBeforeRender();
  const depth = body.geometry;
  assert.deepEqual(
    parts.filter((o) => o.visible).map((o) => o.name),
    [body.name],
  );
  assert.ok(depth.index.count < original.index.count * 0.2);
  assert.ok(depth.attributes.position.count < depth.index.count);
  cast.onAfterRender();
  assert.ok(parts.every((o) => o.visible));
  assert.equal(body.geometry, original);
  // A second draw range references the same vertices and drops the pistol.
  const empty = original.clone();
  empty.setDrawRange(0, original.index.count - original.userData.stowedIndices);
  body.geometry = empty;
  assert.equal(
    view(camera).drawRange.count,
    eye.index.count - entry.levels[1].stowed,
  );
  cast.onBeforeRender();
  assert.equal(
    body.geometry.index.count,
    depth.index.count - entry.levels[2].stowed,
  );
  cast.onAfterRender();
  assert.equal(body.geometry, empty);
  assert.equal(eye.drawRange.count, Infinity);
  const changed = original.clone();
  changed.attributes.position.setY(0, 999);
  body.geometry = changed;
  assert.equal(view(camera), changed);
  root.position.x = 30;
  root.updateMatrixWorld();
  world.onBeforeRender(null, world, lens, {
    viewport: new T.Vector4(0, 0, 880, 880),
  });
  assert.equal(root.visible, false);
  world.onAfterRender();
  assert.equal(root.visible, true);
});

test("the visibility volume includes the trailing boot and raised muzzle", () => {
  const root = new T.Group();
  root.position.set(6, 0.3, -17);
  const bounds = actorBounds({ root, hp: 100 }, new T.Sphere());
  for (const point of [
    new T.Vector3(-1.04, 0.03, -0.79), // trailing boot at full crawl
    new T.Vector3(0.51, -0.26, 0.83), // muzzle as Vale drops to prone
  ]) {
    assert.ok(bounds.containsPoint(point.add(root.position)));
  }
});

test("an opaque wall hides a whole operator, never a partial silhouette", () => {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(70, 2, 0.05, 80);
  camera.position.set(0, 1.6, 8);
  const wall = new T.Box3(new T.Vector3(-3, 0, 2), new T.Vector3(3, 4, 2.4));
  const root = new T.Group();
  scene.add(root);
  const culler = createCulling(scene, [{ root, hp: 100 }], scene, [wall]);
  for (const [x, z, seen] of [
    [0, -3, false],
    [5, -3, true],
    [0, 4, true],
  ]) {
    root.position.set(x, 0, z);
    culler.begin(camera);
    assert.equal(root.visible, seen);
    culler.end();
    assert.ok(root.visible);
  }
});

test("the match animation subset has identical keyframes and no reference mesh", async () => {
  const source = await model("ridge/actor");
  const motion = await model("ridge/actor-motion");
  motion.scene.traverse((o) => assert.ok(!o.isMesh));
  assert.equal(motion.animations.length, 9);
  for (const clip of motion.animations) {
    const original = source.animations.find((c) => c.name === clip.name);
    assert.equal(clip.duration, original.duration);
    assert.equal(clip.tracks.length, original.tracks.length);
    for (const [i, t] of clip.tracks.entries()) {
      const s = original.tracks[i];
      assert.equal(t.name, s.name);
      assert.equal(t.getInterpolation(), s.getInterpolation());
      assert.deepEqual(t.times, s.times);
      assert.deepEqual(t.values, s.values);
    }
  }
});
