import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gyroDelta, stickInput } from "../src/ui/touch.js";
import { gameBounds, gamePoint, sizeViewport, viewport } from "../src/ui/viewport.js";
import { mobileAirScale, mobileRatio, resolutionBudget } from "../src/render/resolution.js";
import { loadSample } from "../src/audio/samples.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " vs " + b);

test("landscape coordinates follow the canvas, including portrait-locked phones", () => {
  const box = { top: 200, bottom: 350, left: 80, right: 135, width: 55, height: 150 };
  const element = { getBoundingClientRect: () => box };
  const contact = { clientX: 135, clientY: 200 };
  sizeViewport(true, 390, 844);
  assert.deepEqual(viewport, { width: 844, height: 390, turned: true });
  assert.deepEqual(gamePoint(contact), { x: 200, y: 255 });
  assert.deepEqual(gameBounds(element), {
    top: 255, bottom: 310, left: 200, right: 350, width: 150, height: 55,
  });
  for (const [phone, width, height] of [[true, 844, 390], [false, 390, 844]]) {
    sizeViewport(phone, width, height);
    assert.deepEqual(viewport, { width, height, turned: false });
    assert.deepEqual(gamePoint(contact), { x: 135, y: 200 });
    assert.deepEqual(gameBounds(element), box);
  }
});

test("touch movement keeps analog magnitude and the same eight directions in network packets", () => {
  const center = stickInput(-3, 4, 50);
  near(center.x, 0);
  near(center.z, 0);
  assert.ok(!center.KeyS && !center.KeyA);
  const half = stickInput(0, -28, 50);
  near(half.z, 0.5);
  assert.ok(half.KeyW && !half.ShiftLeft);
  const diagonal = stickInput(-92, -100, 50);
  near(Math.hypot(diagonal.x, diagonal.z), 1);
  assert.ok(
    diagonal.ShiftLeft &&
      diagonal.KeyA &&
      diagonal.KeyW &&
      !diagonal.KeyS &&
      !diagonal.KeyD,
  );
  const strafe = stickInput(140, -50, 50);
  assert.ok(strafe.KeyD && !strafe.KeyW && !strafe.ShiftLeft);
  const backward = stickInput(6, 94, 50);
  assert.ok(backward.KeyS && !backward.KeyD && !backward.ShiftLeft);
});

test("aim motion uses screen axes, a dead zone and a bounded integration step", () => {
  for (const [angle, x, y] of [
    [0, -40, -10],
    [90, -10, 40],
    [-90, 10, -40],
    [180, 40, 10],
  ]) {
    const [dx, dy] = gyroDelta({ beta: 10, gamma: 40 }, angle, 0.02);
    near(dx, ((x * Math.PI) / 180) * 0.02);
    near(dy, ((y * Math.PI) / 180) * 0.02);
  }
  const [dx, dy] = gyroDelta({ beta: 0.3, gamma: 90 }, 0, 3);
  near(dx, -Math.PI / 40);
  near(dy, 0);
});

test("mobile output respects pixel density and bounds in both orientations", () => {
  for (const [w, h, dpr] of [
    [844, 390, 3],
    [320, 568, 2],
    [1024, 768, 2],
    [2560, 1440, 1.5],
    [640, 300, 1],
  ]) {
    const s = mobileRatio(w, h, dpr);
    assert.ok(s <= dpr);
    near(s, mobileRatio(h, w, dpr));
    assert.ok(Math.max(w, h) * s <= 1280.001 && Math.min(w, h) * s <= 600.001);
  }
  near(mobileRatio(640, 300, 1), 1);
  near(mobileRatio(2560, 1440, 1.5), 600 / 1440);
});

test("the mobile light grid follows the world budget and caps large outputs and scopes", () => {
  const normal = mobileAirScale(1280, 600, 1);
  near(normal, 0.25);
  near(mobileAirScale(1280, 600, 0.8), normal * 0.8);
  near(mobileAirScale(360, 640, 1), mobileAirScale(640, 360, 1));
  const native = mobileAirScale(3840, 2160, 1);
  near(native * native * 3840 * 2160, 320 * 160);
  const lens = mobileAirScale(896, 896, 1, true);
  near(lens * 896, 128);
});

test("mobile auto scales for sustained missed frames even without GPU timing support", () => {
  const renderer = {
    getContext: () => ({ getExtension: () => null }),
    domElement: { width: 1140, height: 540 },
  };
  const budget = resolutionBudget(renderer);
  const run = (dt, n, active = true, mobile = true, auto = true) => {
    let scale;
    while (n--) {
      scale = budget.begin(auto, active, dt, 30, mobile);
      budget.end();
    }
    return scale;
  };
  near(run(1 / 30, 250), 1);
  near(run(0.07, 260, false), 1);
  near(run(0.07, 280), 360 / 540);
  near(run(1 / 30, 1400), 1);
  near(run(0.06, 300, true, false), 1);
  near(run(0.06, 300, true, true, false), 1);
  renderer.domElement.height = 360;
  near(run(0.06, 300), 1);
});

test("Web Audio probes Ogg once for concurrent clips, keeps native support and falls back on decode failure", async (t) => {
  const paths = [];
  t.mock.method(globalThis, "fetch", async (path) => {
    paths.push(path);
    return { ok: true, arrayBuffer: async () => path };
  });
  const aac = {
    decodeAudioData(path) {
      if (path.endsWith(".ogg"))
        return Promise.reject(new Error("unsupported"));
      return Promise.resolve(path);
    },
  };
  const files = ["one.ogg", "weapons/two.ogg", "three.ogg"];
  const sounds = await Promise.all(files.map((p) => loadSample(aac, p)));
  assert.deepEqual(sounds, [
    "/audio/aac/one.m4a",
    "/audio/aac/weapons/two.m4a",
    "/audio/aac/three.m4a",
  ]);
  assert.equal(paths.filter((p) => p.endsWith(".ogg")).length, 1);
  const ogg = { decodeAudioData: async (p) => p };
  assert.deepEqual(
    await Promise.all(files.map((p) => loadSample(ogg, p))),
    files.map((p) => "/audio/" + p),
  );
  for (const dir of ["", "weapons/"]) {
    for (const file of readdirSync("public/audio/" + dir).filter((f) =>
      f.endsWith(".ogg"),
    )) {
      const data = readFileSync(
        "public/audio/aac/" + dir + file.replace(/\.ogg$/, ".m4a"),
      );
      assert.equal(data.toString("ascii", 4, 8), "ftyp", file);
    }
  }
});

function readModel(file) {
  assert.equal(file.toString("ascii", 0, 4), "glTF");
  assert.equal(file.readUInt32LE(8), file.length);
  const end = 20 + file.readUInt32LE(12);
  // Serializing the glTF JSON to rewrite buffer offsets normalizes -0.
  const json = JSON.parse(file.toString("utf8", 20, end), (_, v) =>
    v === 0 ? 0 : v,
  );
  const bin = file.subarray(end + 8);
  assert.equal(file.readUInt32LE(end), bin.length);
  const bytes = ({ byteOffset: start = 0, byteLength: length }) => {
    assert.ok(start + length <= bin.length);
    return bin.subarray(start, start + length);
  };
  return { json, bytes };
}

test("the mobile pack preserves rigs, geometry, animations, UVs and compressed vertex data", () => {
  const manifest = JSON.parse(
    readFileSync("src/render/mobile-assets.json", "utf8"),
  );
  for (const path of [
    "/assets/forklift.glb",
    ...["rook", "gray", "vale", "flint"].map(
      (name) => "/ridge/" + name + ".glb",
    ),
  ])
    assert.ok(manifest.includes(path), path);
  let large = 0,
    small = 0;
  for (const path of manifest) {
    const full = readFileSync("public" + path);
    const lite = readFileSync(
      "public/mobile" + path.replace(/\.jpg$/, ".webp"),
    );
    large += full.length;
    small += lite.length;
    if (!path.endsWith(".glb")) {
      assert.equal(lite.toString("ascii", 8, 12), "WEBP", path);
      continue;
    }
    const a = readModel(full),
      b = readModel(lite);
    for (const key of [
      "nodes",
      "meshes",
      "animations",
      "skins",
      "accessors",
      "scenes",
      "materials",
    ])
      assert.deepEqual(a.json[key], b.json[key], path + " " + key);
    assert.equal(a.json.bufferViews.length, b.json.bufferViews.length);
    const images = new Set(b.json.images.map((image) => image.bufferView));
    for (const [i, v] of b.json.bufferViews.entries()) {
      if (images.has(i)) {
        const bytes = b.bytes(v);
        assert.equal(
          bytes.toString("ascii", 8, 12),
          "WEBP",
          path + " image " + i,
        );
        continue;
      }
      const orig = a.json.bufferViews[i];
      if (v.buffer === 0)
        assert.ok(a.bytes(orig).equals(b.bytes(v)), path + " view " + i);
      const compressed = orig.extensions?.EXT_meshopt_compression;
      if (compressed)
        assert.ok(
          a
            .bytes(compressed)
            .equals(b.bytes(v.extensions.EXT_meshopt_compression)),
          path + " meshopt " + i,
        );
    }
  }
  assert.ok(small < large * 0.5, "pack should cut transfer by at least half");
});
