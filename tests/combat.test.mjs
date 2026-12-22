import test from "node:test";
import assert from "node:assert/strict";
import { roster } from "../src/game/loadouts.js";
import {
  advanceFocus,
  danger,
  profiles,
  pattern,
  spread,
  hitValue,
} from "../src/game/combat.js";

const still = { stride: 0, skid: 0, height: 0, crouch: 0, proneWeight: 0 };
test("focus tightens every pattern, movement and recent shots widen it", () => {
  for (const p of Object.values(profiles)) {
    const tight = spread(p, 1, still, 0);
    assert.ok(tight < spread(p, 0, still, 0));
    assert.ok(tight < spread(p, 1, { ...still, stride: 1 }, 0));
    assert.ok(tight < spread(p, 1, still, 0.02));
  }
  assert.equal(spread(profiles.scout, 1, still, 0), 0);
});
test("distance penalties are bounded and differ across classes", () => {
  for (const profile of Object.values(profiles)) {
    const kit = { profile, damage: 100 };
    assert.equal(hitValue(kit, 0, false), 100);
    assert.equal(hitValue(kit, 1000, false), Math.round(100 * profile.floor));
    assert.ok(hitValue(kit, 18, true) > hitValue(kit, 18, false));
  }
  const atRange = (profile) => hitValue({ profile, damage: 100 }, 30, false);
  assert.deepEqual(
    [profiles.scout, profiles.assault, profiles.runner, profiles.breach].map(
      atRange,
    ),
    [100, 79, 36, 10],
  );
});
test("Flint has a guaranteed central sample and a bounded outer pattern", () => {
  const points = [];
  pattern(
    profiles.breach,
    0.1,
    (x, y) => points.push(Math.hypot(x, y)),
    () => 0.5,
  );
  assert.equal(points.length, 9);
  assert.equal(points[0], 0);
  assert.ok(points.slice(1).every((r) => r > 0 && r <= 0.1));
});
test("low-health warning ramps up, stops at death or recovery", () => {
  assert.equal(danger(0), 0);
  assert.ok(danger(0.1) > danger(0.35));
  assert.equal(danger(0.55), 0);
  assert.equal(danger(1), 0);
});

const [rook, flux, vale, flint] = roster;
test("Flux wins close races while Rook wins midrange and rewards timing", () => {
  const time = (kit, d) =>
    (Math.ceil(100 / hitValue(kit, d, false)) - 1) * kit.interval;
  assert.ok(time(flux, 5) < time(rook, 5));
  assert.ok(time(rook, 18) < time(flux, 18));
  const penalty = (p) =>
    spread(p, 0, { ...still, stride: 1 }, 0) - spread(p, 0, still, 0);
  assert.ok(penalty(flux.profile) < penalty(rook.profile));
  const group = (kit, n) => spread(kit.profile, 1, still, 0, n);
  assert.equal(group(rook, 0), group(rook, 2));
  assert.ok(group(rook, 3) > group(rook, 2));
  assert.ok(group(flux, 12) > group(rook, 12));
  assert.equal(group(flux, 100), group(flux, 12));
});
test("Vale's scope rewards settling and resets on movement", () => {
  for (const hz of [30, 60, 144]) {
    let charge = 0;
    for (let i = 0; i < hz * 0.25; i++)
      charge = advanceFocus(charge, 1 / hz, 1, still);
    assert.equal(charge, 1);
    assert.equal(hitValue(vale, 42, false, charge), 100);
    assert.ok(hitValue(vale, 42, false, 0) < 100);
    assert.equal(advanceFocus(charge, 0.01, 1, { ...still, stride: 0.4 }), 0);
    assert.equal(advanceFocus(charge, 0.01, 0.5, still), 0);
  }
});
test("Flint rewards centered close hits and both backups have a distinct payoff", () => {
  assert.equal(hitValue(flint, 4, false) * 5, 100);
  assert.ok(hitValue(flint, 12, false) * flint.profile.pellets < 100);
  assert.equal(Math.ceil(100 / hitValue(rook.secondary, 4, false)), 2);
  assert.equal(Math.ceil(100 / hitValue(flux.secondary, 4, false)), 3);
});
