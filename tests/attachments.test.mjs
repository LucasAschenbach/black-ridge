import test from "node:test";
import assert from "node:assert/strict";
import { aimFov, kits } from "../src/game/loadouts.js";
import { burstSpread, hitValue } from "../src/game/combat.js";
import { Player, validInput, maskOf, step } from "../multiplayer/player.js";
import { Simulation, open } from "../multiplayer/simulation.js";
import {
  forSlot,
  validBuild,
  selectPart,
  stationChoice,
  variants,
  choices,
  fittedSight,
  fitKit,
} from "../src/game/attachments.js";

test("only the sniper starts scoped and the rifles keep their selectable holographic", () => {
  for (const kit of kits) {
    const [base, second, third] = choices(kit, 2);
    if (kit.art === "vss") {
      assert.equal(base.icon, "scope");
      continue;
    }
    assert.equal(base.name, "Iron sights");
    const rifle = kit.art === "scarl" || kit.art === "mp5a5";
    assert.equal(second.icon, rifle ? "holo" : "reflex");
    assert.equal(third.icon, "prism");
  }
});

const input = {
  mask: 0,
  press: 0,
  flags: 0,
  tick: 0,
  seq: 1,
  yaw: 0,
  pitch: 0,
};
test("only complete, bounded part selections cross the network", () => {
  assert.ok(validInput(input));
  for (const n of [-1, variants ** 2, 1.1, null, "4", Infinity, NaN, {}, [0]]) {
    assert.equal(validBuild(n), false);
    assert.equal(validInput({ ...input, build: n }), false);
  }
  for (let n = 0; n < variants ** 2; n++) {
    assert.ok(validInput({ ...input, build: n }));
    assert.equal(forSlot(n, 0) + variants * forSlot(n, 1), n);
    for (const slot of [0, 1]) {
      const code = forSlot(n, slot);
      let result = 0;
      for (let j = 2; j >= 0; j--)
        result = selectPart(result, j, stationChoice(code, j));
      assert.equal(result, code);
    }
  }
});
test("pistol rails fit two compact parts in the existing build codes", () => {
  for (const stock of kits.filter((kit) => kit.sidearm)) {
    const rail = choices(stock, 1);
    assert.deepEqual(
      rail.map((part) => part.icon),
      ["stock", "ballast", "laser"],
    );
    for (const selection of [1, 2]) {
      const code = selectPart(0, 1, selection);
      const fit = fitKit(stock, code);
      assert.equal(stationChoice(fit.fittings, 1), selection);
      assert.ok(fit.profile.hip < stock.profile.hip);
      assert.equal(fit.profile.kick, stock.profile.kick * rail[selection].kick);
      assert.equal(
        fit.profile.focus,
        stock.profile.focus * rail[selection].focus,
      );
    }
  }
  for (const stock of kits.filter((kit) => !kit.sidearm))
    assert.deepEqual(
      choices(stock, 1).map((part) => part.icon),
      ["stock", "weight", "stop"],
    );
});
test("all 162 builds retain gun-specific damage, charge, burst and ammo rules", () => {
  for (const stock of kits) {
    const baseline = JSON.stringify(stock);
    assert.strictEqual(fitKit(stock, 0), stock);
    for (let n = 0; n < variants; n++) {
      const fitted = fitKit(stock, n);
      assert.equal(fitted.mag, stock.mag);
      assert.equal(fitted.interval, stock.interval);
      assert.equal(fitted.profile.pellets, stock.profile.pellets);
      assert.equal(
        burstSpread(fitted.profile, 7),
        burstSpread(stock.profile, 7),
      );
      assert.equal(hitValue(fitted, 0, false), stock.damage);
      assert.equal(fitted.fov, aimFov);
      const optic = stationChoice(n, 2);
      assert.equal(
        fittedSight(fitted).magnification,
        (stock.scoped ? [3, 2, 4.5] : [1, 1, 2])[optic],
      );
      assert.equal(fitted.scoped, stock.scoped);
      assert.equal(fitted.profile.aimed, stock.profile.aimed);
      if (stock.scoped) assert.equal(hitValue(fitted, 90, false, 1), 100);
    }
    assert.equal(JSON.stringify(stock), baseline);
    assert.ok(fitKit(stock, 1).profile.kick < stock.profile.kick);
    assert.ok(fitKit(stock, 1).profile.near < stock.profile.near);
    assert.ok(fitKit(stock, 2).profile.far > stock.profile.far);
    assert.ok(fitKit(stock, 3).profile.hip < stock.profile.hip);
    assert.ok(fitKit(stock, 6).profile.focus > stock.profile.focus);
    assert.ok(fitKit(stock, 9).profile.focus > stock.profile.focus);
    assert.ok(fitKit(stock, 18).profile.focus < stock.profile.focus);
  }
});
test("sight weight changes movement only while aiming and leaves the hip pace alone", () => {
  for (const operator of [0, 1, 2, 3]) {
    for (const slot of [0, 1]) {
      function travel(optic, aim) {
        const p = new Player(operator, () => true);
        p.fit(optic * 9 * variants ** slot);
        p.slot = slot;
        const cmd = { ...input, mask: maskOf({ KeyD: true }), flags: +aim };
        for (let j = 0; j < 15; j++) p.advance(cmd);
        return p;
      }
      const stock = travel(0, true);
      const walk = travel(0, false);
      const scout = stock.kits[slot].scoped;
      for (const optic of [1, 2]) {
        const aimed = travel(optic, true);
        const fraction = scout ? 1 : optic === 1 ? 0.96 : 0.94;
        assert.ok(stock.eye.x > 0);
        assert.ok(Math.abs(aimed.eye.x - stock.eye.x * fraction) < 1e-7);
        assert.equal(walk.eye.x, travel(optic, false).eye.x);
        assert.ok(
          optic === 1 ? aimed.zoom > stock.zoom : aimed.zoom < stock.zoom,
        );
        assert.equal(aimed.focus, 0);
      }
    }
  }
});
test("a fit is deterministic across prediction, authority, restore and respawn", () => {
  const sim = new Simulation();
  const a = sim.join(0);
  const local = new Player(0, open);
  local.restore(a.player.save());
  const build = 1 + variants * 18;
  let seq = 0;
  function tick(data = {}) {
    const command = {
      ...input,
      seq: ++seq,
      tick: sim.tick,
      life: a.life,
      ...data,
    };
    assert.ok(sim.input(a, command));
    sim.advance();
    return local.advance(command);
  }
  const ammo = a.player.ammo.slice();
  tick({ build, flags: 1 });
  assert.equal(a.player.build, 0);
  tick({ build });
  assert.equal(a.player.build, build);
  assert.deepEqual(a.player.save(), local.save());
  assert.equal(sim.snapshot().actors[a.idx].fittings, 1);
  assert.equal(tick({ flags: 2, build: 0 }), undefined);
  assert.equal(a.player.build, build);
  assert.deepEqual(a.player.ammo, ammo);
  for (let i = 0; i < 0.23 / step; i++) tick();
  const shot = tick({ flags: 2 });
  assert.equal(shot.kit.fittings, 1);
  assert.equal(a.player.recovery, local.recovery);
  assert.equal(local.ammo[0], ammo[0] - 1);
  tick({ press: maskOf({ Digit2: true }) });
  for (let i = 0; i < 0.52 / step; i++) tick();
  assert.equal(sim.snapshot().actors[a.idx].fittings, 18);
  assert.equal(a.player.kits[1].fov, local.kits[1].fov);
  assert.deepEqual(a.player.save(), local.save());
  const state = a.player.save();
  local.fit(0);
  local.restore(state);
  local.reset(0, 0);
  assert.equal(local.kits[0].fittings, 1);
  assert.equal(local.kits[1].fittings, 18);
  delete state.build;
  local.restore(state);
  assert.strictEqual(local.kits[0], kits[0]);
  assert.strictEqual(local.kits[1], kits[0].secondary);
});
