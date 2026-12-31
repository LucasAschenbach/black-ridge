import test from "node:test";
import assert from "node:assert/strict";
import { defaults, validate, tunedKit } from "../src/ui/workshop-data.js";
import { aimFov, kits } from "../src/game/loadouts.js";
import { hitValue, spread } from "../src/game/combat.js";
import { hardpoint, zones } from "../src/game/match.js";
const parse = (input, blocks = []) => validate(input, blocks, [], []);
test("stock Workshop loadouts preserve all six balance profiles", () => {
  const data = parse(defaults());
  const motion = { stride: 0.5, skid: 0, crouch: 0, proneWeight: 0, height: 0 };
  kits.forEach((kit, i) => {
    const copy = tunedKit(i, data.weapons[i]);
    assert.equal(copy.interval, kit.interval);
    assert.notEqual(copy.profile, kit.profile);
    for (const z of [0, 0.5, 1]) {
      assert.ok(
        Math.abs(
          spread(copy.profile, z, motion, 0.02, 6) -
            spread(kit.profile, z, motion, 0.02, 6),
        ) < 1e-9,
      );
      for (const distance of [0, 10, 30, 80])
        assert.equal(
          hitValue(copy, distance, false, z),
          hitValue(kit, distance, false, z),
        );
    }
  });
});
test("old range drafts migrate to a single aimed camera and preserve unrelated edits", () => {
  const old = defaults();
  delete old.camera.aimFov;
  old.weapons[0].damage = 48;
  old.weapons.forEach((w, i) => (w.fov = [37, 44, 20, 50, 55, 51][i]));
  const data = parse(old);
  assert.equal(data.camera.aimFov, aimFov);
  assert.equal(data.weapons[0].damage, 48);
  for (const [i, w] of data.weapons.entries()) {
    assert.ok(!("fov" in w));
    assert.equal(tunedKit(i, w).fov, aimFov);
  }
  data.camera.aimFov = 46;
  assert.equal(parse(data).camera.aimFov, 46);
  data.camera.aimFov = 0;
  assert.throws(() => parse(data));
});
test("tuning is isolated and the configured curve is used", () => {
  const d = defaults();
  Object.assign(d.weapons[0], {
    damage: 60,
    near: 10,
    far: 30,
    floor: 50,
    rpm: 600,
  });
  const k = tunedKit(0, parse(d).weapons[0]);
  assert.equal(k.interval, 0.1);
  assert.deepEqual(
    [0, 20, 40].map((x) => hitValue(k, x, false)),
    [60, 45, 30],
  );
  assert.equal(kits[0].damage, 35);
});
test("presets reject corrupt, blocked and disconnected locations", () => {
  const d = defaults();
  assert.throws(() => parse({ ...d, version: 2 }));
  for (const n of [Infinity, NaN, -1, "80", null])
    assert.throws(() => parse({ ...d, camera: { ...d.camera, fov: n } }));
  const m = d.map;
  m.cover = [{ x: 0, z: 19 }];
  assert.throws(() => parse(d));
  m.cover = [
    { x: 1, z: 15 },
    { x: 2, z: 15 },
  ];
  assert.throws(() => parse(d));
  m.cover = [{ x: 1, z: 15 }];
  assert.equal(parse(d).map.cover.length, 1);
  m.start = { x: 0, z: "18" };
  assert.throws(() => parse(d));
  m.start = { x: 0, z: 17 };
  assert.throws(() => parse(d, [{ x: 0, z: 18, w: 80, h: 2, d: 0.4 }]));
});
test("Workshop rotations leave normal Hardpoint untouched", () => {
  const rotation = [
    { x: 0, z: 9 },
    { x: -7, z: 5 },
  ];
  const g = hardpoint({ rotation, period: 15 });
  g.tick(16, []);
  assert.equal(g.zone, rotation[1]);
  assert.equal(g.remaining, 14);
  assert.equal(hardpoint().zone, zones[0]);
  assert.equal(hardpoint().remaining, 60);
});
