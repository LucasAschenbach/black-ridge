import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { parseProp, readBuffer, siteModels } from "../tools/site-models.mjs";
import { prepareScan } from "../tools/site-scan.mjs";
import { bakeSiteDetail } from "../tools/site-detail.mjs";
import { registerCloseSurface, siteLevel } from "../src/render/site-detail.js";
import { meshKey, unpackLevels } from "../src/render/mesh-levels.js";
import {
  renderView,
  spatialInstances,
  sectorVisibility,
} from "../src/render/spatial.js";
import { createCulling } from "../src/render/rendering.js";

const raw = () =>
  Uint8Array.from(gunzipSync(readFileSync("public/ridge/site-detail.bin")))
    .buffer;
const table = unpackLevels(raw(), 2);

async function barrier() {
  for await (const model of siteModels())
    if (model.name === "concrete_road_barrier_02") return model;
  assert.fail("Missing barrier model");
}

test("the barrier fetches one shared close surface on approach and keeps the original query surface", async () => {
  const { root, name } = await barrier();
  const node = root.children[0],
    base = node.geometry;
  const directory = "public/assets/" + name + "/";
  const gltf = JSON.parse(readFileSync(directory + name + ".gltf"));
  const requests = [];
  const detail = registerCloseSurface(node, {
    async getDependency(type, id) {
      requests.push([type, id]);
      const { bufferView, count } = gltf.accessors[id];
      const { buffer } = gltf.bufferViews[bufferView];
      const blob = readFileSync(directory + gltf.buffers[buffer].uri);
      assert.equal(blob.length, count * 2);
      return new T.BufferAttribute(
        new Uint16Array(blob.buffer, blob.byteOffset, count),
        1,
      );
    },
  });
  assert.ok(detail);
  const mesh = new T.InstancedMesh(base, node.material, 2);
  const draw = spatialInstances(mesh);
  draw.install(table);
  const select = (px, pass = 0) => {
    draw.select({ intersectsBox: () => true, pixels: () => px }, pass);
    const selected = mesh.geometry;
    draw.restore();
    assert.equal(mesh.geometry, base);
    assert.equal(base.index.count, 4048 * 3);
    return selected;
  };
  assert.ok(select(25).index.count < base.index.count);
  assert.equal(select(980, 1), base);
  assert.equal(requests.length, 0);
  assert.equal(select(300), base);
  assert.deepEqual(requests, [["accessor", 4]]);
  assert.equal(select(750), base);
  await detail.load();
  const near = select(750);
  assert.equal(near.index.count, 23822 * 3);
  assert.equal(near.attributes, base.attributes);
  assert.equal(select(320), base);
  assert.equal(select(320, 2), near);
  assert.equal(requests.length, 1);
});

test("a corrupt optional surface cannot replace the resident mesh or trigger a retry every frame", async (t) => {
  const { root } = await barrier();
  const node = root.children[0];
  const index = node.geometry.index;
  const warnings = t.mock.method(console, "warn", () => {});
  const parser = {
    getDependency: t.mock.fn(async () => {
      const bad = new Uint16Array(index.count + 3);
      bad[bad.length - 1] = node.geometry.attributes.position.count;
      return new T.BufferAttribute(bad, 1);
    }),
  };
  const detail = registerCloseSurface(node, parser);
  await Promise.all([detail.load(), detail.load()]);
  await detail.load();
  assert.equal(parser.getDependency.mock.callCount(), 1);
  assert.equal(warnings.mock.callCount(), 1);
  assert.equal(detail.geometry.index, null);
  assert.equal(node.geometry.index, index);
});

test("a stale buffer with the right length and in-range indices also falls back", async (t) => {
  const { root, name } = await barrier();
  const node = root.children[0];
  const good = readBuffer(`public/assets/${name}/${name}_close.bin`);
  const wrong = new Uint16Array(good);
  wrong[0] = wrong[0] === 0 ? 1 : 0;
  const warnings = t.mock.method(console, "warn", () => {});
  const detail = registerCloseSurface(node, {
    getDependency: async () => new T.BufferAttribute(wrong, 1),
  });
  await detail.load();
  assert.equal(warnings.mock.callCount(), 1);
  assert.equal(detail.geometry.index, null);
});

test("a multi-material crane keeps its attributes and loads all original faces with one additional buffer", async () => {
  const dir = "public/assets/overhead_crane/";
  const file = dir + "overhead_crane.gltf";
  const original = JSON.parse(readFileSync(file, "utf8"));
  const { scene } = await parseProp(original, (b) => readBuffer(dir + b.uri));
  const { json, buffers, parts } = await prepareScan(file);
  assert.equal(parts.length, 4);
  assert.deepEqual(json.materials, original.materials);
  assert.deepEqual(json.images, original.images);
  const requests = [];
  const { scene: root, parser } = await parseProp(json, (_, i) => {
    requests.push(i);
    const b = buffers[i];
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  });
  assert.deepEqual(requests, [0]);
  function meshes(root) {
    const nodes = [];
    root.traverse((o) => {
      if (o.isMesh) nodes.push(o);
    });
    return nodes;
  }
  const old = meshes(scene),
    fresh = meshes(root);
  assert.equal(fresh.length, old.length);
  const { data } = await bakeSiteDetail([{ name: "crane", root }]);
  const levels = unpackLevels(Uint8Array.from(gunzipSync(data)).buffer, 2);
  let streamed = 0;
  for (const [i, node] of fresh.entries()) {
    const g = node.geometry,
      ref = old[i].geometry;
    for (const [name, attr] of Object.entries(ref.attributes))
      assert.deepEqual(g.attributes[name].array, attr.array);
    const close = registerCloseSurface(node, parser);
    if (!close) {
      assert.deepEqual(g.index.array, ref.index.array);
      continue;
    }
    assert.ok(g.index.count < ref.index.count);
    assert.ok(levels.get(meshKey(g)).levels[0].error > close.error);
    await close.load();
    assert.deepEqual(close.geometry.index.array, ref.index.array);
    const mesh = new T.InstancedMesh(g, node.material, 1);
    const draw = spatialInstances(mesh);
    draw.install(levels);
    draw.select({ intersectsBox: () => true, pixels: () => 1e5 }, 2);
    assert.equal(mesh.geometry, close.geometry);
    draw.restore();
    assert.equal(mesh.geometry, g);
    streamed++;
  }
  assert.equal(streamed, parts.length);
  assert.deepEqual(requests, [0, 1]);
});

test("dense scans share a bake with compact props without wrapping vertices or triangle counts", async () => {
  const root = new T.Group();
  const dense = new T.PlaneGeometry(9, 8, 276, 268);
  const small = new T.BoxGeometry(1, 1, 1, 14, 14, 14);
  root.add(new T.Mesh(dense), new T.Mesh(small));
  const { data } = await bakeSiteDetail([{ name: "density", root }]);
  const bytes = Uint8Array.from(gunzipSync(data));
  const decoded = unpackLevels(bytes.slice().buffer, 2);
  const levels = decoded.get(meshKey(dense)).levels;
  assert.ok(
    decoded.get(meshKey(small)).levels[0].index.array instanceof Uint16Array,
  );
  assert.ok(levels[0].index.count / 3 > 65535);
  for (const { index } of levels) {
    assert.ok(index.array instanceof Uint32Array);
    assert.ok(index.array.some((i) => i > 65535));
    assert.ok(index.array.every((i) => i < dense.attributes.position.count));
  }
  const mesh = new T.InstancedMesh(dense, new T.MeshStandardMaterial(), 1);
  const draw = spatialInstances(mesh);
  draw.install(decoded);
  draw.select({ intersectsBox: () => true, pixels: () => 1 }, 0);
  assert.equal(mesh.geometry.index, levels.at(-1).index);
  draw.restore();
  assert.equal(mesh.geometry, dense);
  const truncated = bytes.slice(0, 40);
  new Uint16Array(truncated.buffer).fill(65535, 7, 9);
  assert.throws(
    () => unpackLevels(truncated.buffer, 2),
    /Invalid mesh detail range/,
  );
});

test("each site level matches its decoded asset and keeps its UVs, normals and exposure", async () => {
  const visited = new Set();
  let original = 0,
    rough = 0;
  for await (const { root, name } of siteModels()) {
    root.traverse((part) => {
      const g = part.geometry;
      if (!part.isMesh || !g.index || g.index.count < 3000) return;
      const key = meshKey(g);
      const entry = table.get(key);
      assert.ok(entry, name);
      assert.equal(entry.count, g.attributes.position.count);
      visited.add(key);
      original += g.index.count;
      let error = 0,
        count = g.index.count;
      for (const level of entry.levels) {
        assert.ok(level.error >= error && level.error > 0);
        assert.ok(level.index.count <= count && level.index.count > 0);
        error = level.error;
        count = level.index.count;
      }
      rough += count;
      const mesh = new T.InstancedMesh(g, part.material, 1);
      const draw = spatialInstances(mesh);
      draw.install(table);
      draw.select({ intersectsBox: () => true, pixels: () => 1 }, 0);
      assert.equal(mesh.geometry.index, entry.levels.at(-1).index);
      assert.equal(mesh.geometry.attributes, g.attributes);
      draw.restore();
      assert.equal(mesh.geometry, g);
    });
  }
  assert.equal(visited.size, table.size);
  assert.ok(rough < 0.45 * original);
});

test("incomplete, mismatched and malformed levels fail before installing", () => {
  assert.throws(() => unpackLevels(raw(), 1));
  assert.throws(() => unpackLevels(raw().slice(0, -2), 2));
  const other = new Uint16Array(raw());
  other[6] = 0;
  assert.throws(() => unpackLevels(other.buffer, 2), /error/);
  const mesh = new T.InstancedMesh(
    new T.SphereGeometry(1, 36, 22),
    new T.MeshStandardMaterial(),
    1,
  );
  const original = mesh.geometry;
  const draw = spatialInstances(mesh);
  draw.install(table);
  draw.select({ intersectsBox: () => true, pixels: () => 0 }, 0);
  assert.equal(mesh.geometry, original);
  draw.restore();
});

test("projected error uses the near end of the bound, the lens and viewport height", () => {
  const levels = [{ error: 0.002 }, { error: 0.004 }, { error: 0.009 }];
  assert.equal(siteLevel(levels, 300, 255, 1), 1);
  assert.equal(siteLevel(levels, 300, 255, 2), 0);
  assert.equal(siteLevel(levels, 350, 0, 0), 0);
  assert.equal(siteLevel(levels, 350, 1, 0), 1);
  const camera = new T.PerspectiveCamera(90, 2, 0.02, 100);
  camera.position.set(1, 2, 4);
  camera.rotation.y = Math.PI / 2;
  camera.updateMatrixWorld();
  const bounds = new T.Box3(new T.Vector3(-11, -1, 3), new T.Vector3(-9, 2, 5));
  const view = sectorVisibility(new T.Frustum(), []);
  view.prepare(camera, 1200);
  assert.ok(Math.abs(view.pixels(bounds, 2) - 120) < 1e-8);
  view.prepare(camera, 600);
  assert.ok(Math.abs(view.pixels(bounds, 2) - 60) < 1e-8);
  view.prepare(camera);
  assert.equal(view.pixels(bounds, 2), Infinity);
});

test("different-sized tinted debris in a single draw splits by view and restores on a renderer exception", () => {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(90, 1, 0.05, 150);
  const mesh = new T.InstancedMesh(
    new T.SphereGeometry(0.5, 12, 10),
    new T.MeshStandardMaterial(),
    4,
  );
  mesh.userData.chipDetail = true;
  const matrix = new T.Matrix4(),
    color = new T.Color();
  const radii = [0.4, 0.08, 0.03, 0.002];
  for (const [id, d] of radii.entries()) {
    mesh.setMatrixAt(
      id,
      matrix.makeScale(d, d, d).setPosition(id * 0.02, 0, -6),
    );
    mesh.setColorAt(id, new T.Color(id, 1, 0));
  }
  scene.add(mesh);
  const initial = [mesh.instanceMatrix, mesh.instanceColor, mesh.geometry];
  const cull = createCulling(scene, [], scene);
  const renderer = {
    getRenderTarget: () => ({ viewport: new T.Vector4(0, 0, 1024, 1200) }),
    render() {
      const draws = [mesh, ...mesh.children];
      assert.deepEqual(
        draws.map((x) => x.geometry.type),
        ["SphereGeometry", "IcosahedronGeometry", "OctahedronGeometry"],
      );
      draws.forEach((g, i) => {
        assert.equal(g.count, 1);
        g.getMatrixAt(0, matrix);
        g.getColorAt(0, color);
        assert.equal(color.r, i);
        assert.ok(Math.abs(matrix.elements[0] - radii[i]) < 1e-5);
      });
      throw Error("cancel pass");
    },
  };
  assert.throws(() => renderView(renderer, scene, camera, cull), /cancel pass/);
  assert.equal(mesh.children.length, 0);
  assert.equal(mesh.count, 4);
  assert.ok(mesh.visible);
  assert.equal(mesh.instanceMatrix, initial[0]);
  assert.equal(mesh.instanceColor, initial[1]);
  assert.equal(mesh.geometry, initial[2]);
  cull.begin(camera, 1, 500);
  assert.equal(mesh.children.length, 1);
  const reflected = mesh.instanceMatrix;
  cull.end();
  cull.begin(camera, 0, 1200);
  assert.notEqual(mesh.instanceMatrix, reflected);
  cull.end();
});
