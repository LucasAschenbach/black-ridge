import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { model } from "../tools/operators/match-models.mjs";
import { groundContacts } from "../src/render/ground-contacts.js";
import { soleSamples } from "../src/characters/sole-samples.js";

async function actor(kit) {
  const { scene: root } = await model("ridge/" + kit);
  let uniform;
  root.traverse((o) => {
    if (o.name.startsWith("mixamorig"))
      o.name = o.name.replace(/_0[0-9]+$/, "");
    if (o.isSkinnedMesh && o.material.name === "operator") uniform = o;
  });
  root.updateMatrixWorld(true);
  return {
    root,
    animate: { uniform },
    shadow: { position: new T.Vector3(), visible: true },
  };
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + " vs " + b);

test("contact patches follow the animated soles of every match suit and fade when lifted", async () => {
  const world = new T.Scene();
  const players = await Promise.all(
    ["rook", "gray", "vale", "flint"].map(actor),
  );
  const slab = () => 0.0355;
  const update = groundContacts(world, players, slab);
  const batch = world.getObjectByName("Ground contact");
  const {
    attributes: { spot, strength },
  } = batch.geometry;
  assert.equal(spot.count, 16 * players.length);
  for (const f of players) f.shadow.visible = false;
  update();
  assert.equal(batch.visible, false);
  for (const f of players) {
    const suit = f.animate.uniform;
    const pairs = soleSamples(suit.geometry);
    assert.equal(pairs.length, 10);
    assert.equal(new Set(pairs.flat()).size, 20);
    f.shadow.visible = true;
    f.root.rotation.y = 0.72;
    f.root.position.set(-7, slab(), 1);
    f.shadow.position.copy(f.root.position);
    f.root.updateMatrixWorld(true);
    update();
    assert.equal(batch.visible, true);
    assert.ok(batch.geometry.instanceCount >= 12); // both knees
    const a = new T.Vector3(),
      b = new T.Vector3();
    for (const [i, [l, r]] of pairs.entries()) {
      suit.getVertexPosition(l, a);
      suit.getVertexPosition(r, b);
      a.lerp(b, 0.5).applyMatrix4(suit.matrixWorld);
      close(spot.getX(i), a.x);
      close(spot.getZ(i), a.z);
      close(spot.getY(i), slab() + 0.006);
      assert.ok(strength.getX(i) > 0.5);
    }
    const full = strength.getX(1),
      size = spot.getW(1);
    f.root.position.y += 0.16;
    f.root.updateMatrixWorld(true);
    update();
    assert.ok(strength.getX(1) < 0.25 * full);
    assert.ok(spot.getW(1) > size);
    f.root.visible = false;
    update();
    assert.equal(batch.visible, false);
    assert.equal(batch.geometry.instanceCount, 0);
  }
});

test("raised contact shadows end at the lip of the supporting box", async () => {
  const f = await actor("rook");
  const world = new T.Scene();
  const g = f.animate.uniform;
  const [l, r] = soleSamples(g.geometry)[0];
  const p = g
    .getVertexPosition(l, new T.Vector3())
    .lerp(g.getVertexPosition(r, new T.Vector3()), 0.5)
    .applyMatrix4(g.matrixWorld);
  const crate = { x: p.x, z: p.z, w: 0.009, d: 0.01, h: 0.8 };
  const update = groundContacts(world, [f], () => 0, [
    crate,
    { ...crate, h: 3 },
  ]);
  f.root.position.y = f.shadow.position.y = crate.h;
  f.root.updateMatrixWorld(true);
  update();
  const {
    instanceCount,
    attributes: { spot, support },
  } = world.children[0].geometry;
  assert.equal(instanceCount, 1);
  close(spot.getY(0), 0.806);
  close(support.getX(0), p.x - crate.w);
  close(support.getW(0), p.z + crate.d);
});
