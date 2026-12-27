// Runs inside the real match loop. The prop cache contains the untouched
// bind pose, even when the first-person rig is halfway through a reload.
import assert from "node:assert/strict";
import { kits } from "../src/game/loadouts.js";
import { timing } from "../src/weapons/weapon-motion.js";

export function magazineProbe() {
  window.checkHandoff = () => {
    // A respawn can change the owner without changing the model name.
    // Catch rebinding to the old owner's withdrawn magazine or open slide.
    const f = pool[0];
    const visible = f.body.visible;
    f.body.visible = true; // previewSetup hides the bots, which skips carry().
    const art = roster[1].secondary.art;
    const clean = weaponProp(art);
    const gap = (part) =>
      f.prop
        .getObjectByName(part)
        .position.distanceTo(clean.getObjectByName(part).position);
    const result = [];
    for (const owner of [1, 3, 1]) {
      remoteKit(f, art, 0, owner);
      f.animate(0);
      const start = gap("Magazine") + gap("ChargingHandle");
      f.animate(
        1 / 60,
        0,
        0,
        0,
        false,
        0,
        0,
        false,
        0,
        0,
        0,
        0,
        0.46,
        1,
        { chamber: true },
        0,
        true,
      );
      result.push([f.animate.suit, start, gap("Magazine")]);
    }
    remoteKit(f, "scarl", 0, f.idx);
    f.animate(0);
    f.body.visible = visible;
    return result;
  };
  window.checkMagazine = (index, empty, cancel) => {
    const kit = window.holdKit(index);
    const mag = viewAssets(kit.art).rig.getObjectByName("Magazine");
    const home = weaponProp(kit.art).getObjectByName("Magazine");
    const cartridge = mag.getObjectByName("Top cartridge");
    const distance = (node) => node.position.distanceTo(home.position);
    const frames = [];
    cast.visible = true;
    motion.reset(0, 19);
    pos.set(0, 1.65, 19);
    yaw = lastYaw = pitch = zoom = loading = cool = queuedShot = swapTime = 0;
    fire = aim = false;
    ammo = empty ? 1 : kit.mag;
    reserve = kit.mag * 2;
    const advance = (n) => {
      for (let i = 0; i < n; i++) {
        for (const f of foes) f.death = f.hp = 0;
        frame(last + 50);
        if (weapon.art !== kit.art) continue;
        const prop = localCaster.root.getObjectByName("Magazine");
        frames.push({
          t: loading ? 1 - loading / loadingTotal : 0,
          aim: model.shouldered,
          visible: mag.visible && prop.visible && !!mag.parent,
          offset: distance(mag),
          rotation: mag.quaternion.angleTo(home.quaternion),
          body: distance(prop),
          round: cartridge.visible,
        });
      }
    };
    advance(2);
    aim = true;
    advance(10);
    queuedShot = 0.095;
    advance(1);
    aim = false;
    reload();
    advance(17);
    if (cancel) {
      const previous = slot;
      switchSlot(1 - previous);
      advance(16);
      if (slot === previous) throw Error("failed to swap away");
      switchSlot(previous);
      advance(16);
    } else advance(23);
    return { frames, ammo, reserve, loading, art: weapon.art };
  };
}

export async function magazineStudy(page) {
  const handoff = await page.evaluate(() => window.checkHandoff());
  assert.deepEqual(
    handoff.map(([suit]) => suit),
    ["gray", "flint", "gray"],
  );
  for (const [suit, start, pulled] of handoff)
    assert.ok(
      start < 1e-5 && pulled > 0.1,
      `${suit} shared sidearm, initial displacement ${start}, withdrawn ${pulled}`,
    );
  for (const [i, kit] of kits.entries()) {
    if (kit.art === "shotgun") continue;
    const { out, seat } = timing(kit);
    for (const mode of ["partial", "empty", "swap"]) {
      const empty = mode === "empty",
        cancel = mode === "swap";
      const id = kit.art + " " + mode;
      const result = await page.evaluate(
        (args) => window.checkMagazine(...args),
        [i, empty, cancel],
      );
      const { frames, ammo, reserve, loading, art } = result;
      assert.equal(art, kit.art, id);
      assert.equal(loading, 0, id);
      assert.equal(ammo, kit.mag - Number(cancel), id);
      assert.equal(
        reserve,
        kit.mag * 2 - (cancel ? 0 : empty ? kit.mag : 1),
        id,
      );
      assert.ok(
        frames.some((f) => f.aim > 0.99),
        id,
      );
      assert.ok(
        frames.some((f) => f.aim > 0 && f.aim < 0.9),
        id,
      );
      assert.ok(
        frames.some((f) => f.offset > 0.7 && f.body > 0.1),
        id,
      );
      assert.ok(
        frames.every(
          (f) => f.visible && Number.isFinite(f.offset + f.body + f.rotation),
        ),
        id,
      );
      // Rest, firing, shouldering, the catch, and the first frame back
      // after a cancelled reload all require a seated magazine.
      for (const f of frames) {
        if (f.t > out - 0.022 && f.t < seat) continue;
        assert.ok(
          f.offset + f.rotation + f.body < 1e-5 && !f.round,
          id + " " + JSON.stringify(f),
        );
      }
      const leaving = frames.find((f) => f.t > out + 0.06);
      assert.equal(leaving.round, !empty, id);
      if (!cancel)
        assert.ok(
          frames.some((f) => f.t > 0.52 && f.round),
          id,
        );
      console.log(id, frames.length, "frames, magazine seated");
    }
  }
}
