import test from "node:test";
import assert from "node:assert/strict";
import { kits } from "../src/game/loadouts.js";
import { Object3D, Vector3 } from "three";
import { shotReflections } from "../src/audio/weapon-audio.js";
import {
  reloadDuration,
  reloadTransfer,
  shellClock,
  shellContact,
  shellPhase,
} from "../src/game/combat.js";
import {
  wallRaise,
  actionStroke,
  feedRim,
  focusRotation,
  inspectionPose,
  inspectionTime,
  performanceFor,
  pumpStroke,
  seatShell,
  shellFeed,
  reloadCues,
  smallParts,
  triggerPressure,
  sightInertia,
} from "../src/weapons/weapon-motion.js";

const [rifle, smg, scout, pump, pistol] = kits;
const rest = [0, 0, 0, 0, 0, 0];

test("shotgun reload duration scales with inserted shells while other guns stay fixed", () => {
  assert.equal(reloadDuration(pump, 0), 0);
  assert.ok(Math.abs(reloadDuration(pump, pump.mag) - 2.34) < 1e-8);
  assert.ok(Math.abs(reloadDuration(pump, 3) - 1.26) < 1e-8);
  assert.equal(reloadDuration(pump, 1), 0.54);
  assert.equal(reloadDuration(rifle, 1), 1.85);
});
test("one-shell reload feed and sound contacts land on the shortened clock", () => {
  const duration = reloadDuration(pump, 1),
    state = {},
    sounds = [];
  let insertedAt;
  for (let frame = 0; frame <= 240; frame++) {
    const time = (duration * frame) / 240,
      t = time / duration;
    shellFeed(state, t, 1);
    if (state.feed > 0 && insertedAt === undefined) insertedAt = time;
    reloadCues(pump, (frame - 1) / 240, t, 1, false, (name) =>
      sounds.push([name, time]),
    );
  }
  assert.ok(insertedAt > shellClock.period * shellClock.start);
  assert.ok(
    Math.abs(shellPhase(insertedAt / duration, 1) - shellClock.start) < 1 / 200,
  );
  const shellIn = sounds.find(([name]) => name === "shellIn");
  assert.ok(shellIn);
  assert.ok(
    Math.abs(
      shellIn[1] - (shellClock.open + shellClock.period * shellContact),
    ) <=
      duration / 240,
  );
  assert.ok(sounds.every(([, time]) => time <= duration));
  assert.ok(duration < 1.85);
});
test("short top-up exposes the port without the full roll, even with one round left in reserve", () => {
  const motion = performanceFor(pump, () => {});
  const mid = (ammo, reserve) =>
    Math.abs(motion.update(0, 0.5, true, ammo, reserve, 0, 1, false).curve[5]);
  const single = mid(5, 14),
    pair = mid(4, 14);
  assert.equal(mid(0, 1), single);
  assert.ok(single > 0.45 && single < 0.68 * pair);
  assert.equal(pair, mid(0, 2));
  assert.ok(mid(0, 30) > 1.48);
  const step = 0.05 / reloadDuration(pump, 1);
  for (let phase = 0; phase < step; phase += 0.01) {
    const calls = [];
    for (let t = phase; t < 1; t += step)
      reloadCues(pump, t - step, t, 1, false, (name) => calls.push(name));
    assert.equal(calls.filter((n) => n === "shellIn").length, 1);
  }
  reloadCues(pump, 0, 0.86, 1, false, () =>
    assert.fail("old contact after late join"),
  );
});

test("sight cant responds to turn rate, decays at rest and ignores camera cuts", () => {
  const bank = (hz) => {
    const aim = sightInertia();
    const dt = 1 / hz;
    let b = 0;
    for (let i = 0; i <= hz / 2; i++) b = aim.update(dt, -i * dt, 0, 1);
    assert.ok(b > 0.04 && b < 0.083);
    for (let i = 0; i < hz / 2; i++) aim.update(dt, -0.5, 0, 1);
    assert.ok(Math.abs(aim.update(dt, -0.5, 0, 1)) < 0.0004);
    assert.ok(aim.update(dt, -0.5 + dt, 0, 1) < 0);
    assert.equal(aim.update(dt, 2, 0, 1), 0);
    assert.equal(aim.update(dt, 2.01, 0, 0), 0);
    return b;
  };
  assert.ok(Math.abs(bank(30) - bank(120)) < 1e-6);
});

test("the front sight trails both axes at any refresh rate and settles on the rear", () => {
  const sweep = (hz) => {
    const sight = sightInertia();
    for (let i = 0; i <= hz / 2; i++)
      sight.update(1 / hz, -i / hz, (i * 0.7) / hz, 1);
    const lag = [sight.yaw, sight.pitch];
    assert.ok(lag[0] > 0.014 && lag[1] < -0.01);
    for (let i = 0; i < hz / 2; i++) sight.update(1 / hz, -0.5, 0.35, 1);
    assert.ok(Math.hypot(sight.yaw, sight.pitch) < 2e-6);
    sight.update(1 / hz, -0.56, 0.375, 1);
    sight.update(1 / hz, 2, 0.81, 1);
    assert.equal(sight.yaw, 0);
    assert.equal(sight.pitch, 0);
    return lag;
  };
  const baseline = sweep(30);
  for (const hz of [60, 120])
    sweep(hz).forEach((a, i) => assert.ok(Math.abs(a - baseline[i]) < 1e-6));
});

test("trigger, index finger and shell carrier follow the same contact clock", () => {
  const Trigger = new Object3D(),
    Carrier = new Object3D();
  const Body_5 = {
    morphTargetDictionary: { Squeeze: 0 },
    morphTargetInfluences: [0],
  };
  const bind = (parts) =>
    smallParts({ getObjectByName: (name) => parts[name] });
  const buck = bind({ Trigger, Carrier });
  const scout = bind({ Body_5 });
  for (const age of [0, 0.006, 0.02, 0.05, 0.1, 0.27, 0.8]) {
    scout(age, 0, 0, false);
    buck(age, pumpStroke(age), 0, false);
    assert.equal(Body_5.morphTargetInfluences[0], triggerPressure(age));
    assert.equal(Trigger.rotation.x, -0.19 * triggerPressure(age));
    assert.equal(Carrier.rotation.x > 0, age === 0.27);
  }
  buck(1, 0, 0.455);
  assert.ok(Carrier.rotation.x > 0);
  buck(1, 0, 0.7);
  assert.ok(Carrier.rotation.x < 0);
});

test("one visible round, one contact, one transfer per B-6 pass at any frame rate", () => {
  const round = new Object3D(),
    rim = new Vector3(),
    anchor = new Vector3(),
    state = {};
  const period = shellClock.period;
  for (const hz of [20, 30, 60, 120, 144]) {
    for (let count = 1; count <= pump.mag; count++) {
      const total = reloadDuration(pump, count);
      let shown = 0,
        loaded = 0,
        clicks = 0,
        held = false,
        previous = 0;
      for (let i = 1; previous < 1; i++) {
        const t = Math.min(1, i / hz / total);
        const feed = shellFeed(state, t, count);
        seatShell(round, feed);
        if (round.visible) {
          if (!held) shown++;
          round.localToWorld(rim.set(0, -0.0784, 0));
          feedRim(anchor, feed);
          assert.ok(anchor.distanceTo(rim) < 1e-6);
        }
        const transfer = reloadTransfer(
          pump,
          count,
          total * (1 - previous),
          total * (1 - t),
        );
        assert.equal(transfer, Number(held && !round.visible));
        if (transfer) {
          const expected = shellClock.open + period * (loaded + shellContact);
          assert.ok(Math.abs(expected - t * total) <= 1 / hz);
        }
        loaded += transfer;
        reloadCues(pump, previous, t, count, false, (event) => {
          if (event === "shellIn") clicks++;
        });
        assert.equal(loaded, clicks);
        held = round.visible;
        previous = t;
      }
      assert.equal(loaded, count);
      assert.equal(shown, count);
      assert.equal(reloadTransfer(pump, count, total, 0), count);
    }
  }
  assert.equal(reloadTransfer(rifle, 8, 1.85, 0.01), 0);
  assert.equal(reloadTransfer(rifle, 8, 0.01, 0), 8);
});

test("the S-12 ring moves only under the hand, then returns before release", () => {
  const state = {};
  let previous = 0,
    travel = 0;
  for (let i = 0; i <= 500; i++) {
    inspectionPose(state, "vss", i / 500, false, true, 1);
    if (state.collar > 0) assert.equal(state.dial, 1);
    travel += Math.abs(previous - state.collar) * Math.abs(focusRotation);
    previous = state.collar;
  }
  assert.ok(travel > 1.3 && travel < 1.9);
  assert.equal(state.collar, 0);
  assert.equal(state.dial, 0);
});

test("the shell rim clears the opening before disappearing", () => {
  const round = new Object3D();
  seatShell(round, shellClock.seat - 0.001);
  assert.ok(round.visible);
  assert.ok(Math.abs(round.position.x) < 0.001);
  assert.ok(round.position.z + 0.0784 < 0.084);
  seatShell(round, shellClock.seat);
  assert.equal(round.visible, false);
});

test("early returns follow the nearest wall and turn with the player", () => {
  const eye = { x: 1, y: 1.6, z: 0 };
  const surface = { x: 4, z: 0, w: 1, d: 4, h: 3 };
  const walls = [
    { ...surface, x: 14 },
    surface,
    { ...surface, x: -3, h: 0.49 },
  ];
  const facing = shotReflections(eye, 0, walls);
  assert.equal(facing.length, 1);
  assert.equal(facing[0].delay, 4 / 343);
  assert.equal(facing[0].pan, 0.81);
  assert.equal(shotReflections(eye, Math.PI, walls)[0].pan, -0.81);
  assert.deepEqual(shotReflections(eye, 0, [{ ...surface, x: 41 }]), []);
  assert.equal(
    shotReflections(eye, 0, [
      ...walls,
      { ...surface, x: -7 },
      { ...surface, x: 1, z: 9 },
    ]).length,
    2,
  );
});

test("all six weapons inspect, settle exactly and interrupt on the shot frame", () => {
  for (const kit of kits)
    for (const fps of [30, 60, 144]) {
      const sequence = [],
        dt = 1 / fps;
      const move = performanceFor(kit, (e) => sequence.push(e));
      function tick(shot = 1, busy = false) {
        return move.update(dt, 0, false, kit.mag, kit.mag, 0, shot, busy);
      }
      move.inspect();
      for (let i = 0; i < Math.floor(inspectionTime(kit) * fps * 0.65); i++)
        tick();
      const s = tick();
      assert.ok(s.check > 0.64);
      assert.ok(Math.max(...s.curve.map(Math.abs)) > 0.1, kit.art);
      if (kit.scoped) assert.ok(s.collar > 0.94);
      const firing = tick(0);
      assert.equal(firing.check, 0);
      assert.equal(firing.collar, 0);
      assert.deepEqual([...firing.curve], rest);
      move.reset();
      move.inspect();
      for (let i = 0; i < fps; i++) tick();
      tick(1, true);
      const end = Array.from({ length: Math.ceil(0.14 * fps) }, () =>
        tick(),
      ).at(-1);
      assert.deepEqual([...end.curve], rest);
      move.inspect();
      for (let i = 0; i < Math.ceil(fps * inspectionTime(kit)); i++) tick();
      assert.deepEqual([...tick().curve], rest);
    }
});
test("quiet checks alternate and never restart while moving or aiming", () => {
  for (const kit of kits) {
    const sequence = [],
      move = performanceFor(kit, (e) => sequence.push(e));
    const tick = (zoom = 0, busy = false) =>
      move.update(1 / 60, 0, false, kit.mag, kit.mag, zoom, 1, busy);
    for (let i = 0; i < 720; i++) assert.equal(tick(0, true).weight, 0);
    for (let i = 0; i < 720; i++) assert.equal(tick(1).weight, 0);
    assert.deepEqual(sequence, ["aimIn"]);
    let long = false,
      quick = false;
    for (let i = 0; i < 60 * 31; i++) {
      const s = tick();
      long ||= s.check > 0.5;
      quick ||= s.tap > 0.9;
      assert.equal(s.shells, 0);
    }
    assert.ok(long && quick, kit.art);
  }
});
test("short checks have distinct poses, one contact and a settled neutral phase", () => {
  const poses = new Set();
  for (const kit of kits) {
    const sounds = [];
    const move = performanceFor(kit, (event) => sounds.push(event));
    let active = false,
      contact = false,
      settled = false;
    for (let frame = 0; frame < 60 * 34; frame++) {
      const state = move.update(1 / 60, 0, false, kit.mag, 12, 0, 1, false);
      if (state.inspect < 0 && !active) {
        active = true;
        sounds.length = 0;
      }
      if (!active) continue;
      if (state.inspect < -70 && !contact) {
        contact = true;
        poses.add(state.curve.join(","));
        assert.ok(state.tap > 0.99);
        assert.equal(state.windup, 0);
      }
      if (!state.weight) {
        settled = true;
        assert.equal(state.inspect, 0);
        assert.deepEqual([...state.curve], rest);
        assert.deepEqual(sounds, ["stow", "easeGrip", "checkGrip", "aimOut"]);
        break;
      }
    }
    assert.ok(contact && settled, kit.art);
  }
  assert.equal(poses.size, kits.length);
});
test("a visible opponent suppresses and interrupts automatic checks only", () => {
  const kit = kits.find((entry) => entry.scoped);
  const move = performanceFor(kit, () => {});
  const tick = (visible) =>
    move.update(1 / 60, 0, false, kit.mag, kit.mag, 0, 1, false, visible);
  for (let i = 0; i < 60 * 15; i++) assert.equal(tick(true).inspect, 0);
  for (let i = 0; i < 60 * 8; i++) assert.equal(tick(false).inspect, 0);
  for (let i = 0; i < 60 * 2; i++) tick(false);
  assert.ok(tick(false).focus > 0.9);
  assert.equal(tick(true).inspect, 0);
  for (let i = 0; i < 8; i++) tick(false);
  assert.deepEqual([...tick(false).curve], rest);
  move.inspect();
  for (let i = 0; i < 60; i++) tick(true);
  assert.ok(tick(true).focus > 0.9);
});
test("each inspection has its own motion, contact sounds and safe empty state", () => {
  const poses = new Set();
  for (const kit of kits)
    for (const dry of [false, true]) {
      const sounds = [],
        move = performanceFor(kit, (e) => sounds.push(e));
      move.inspect();
      const length = inspectionTime(kit);
      let press = 0;
      for (let i = 1; i <= 180; i++) {
        const state = move.update(
          length / 180,
          0,
          false,
          dry ? 0 : 1,
          12,
          0,
          1,
          false,
        );
        if (i === 90) {
          if (!dry) poses.add(state.curve.join(","));
          assert.equal(state.focus, 1);
        }
        if (state.press > 0)
          assert.ok(state.reach > 0.99, "slide moved without a hand");
        press = Math.max(press, state.press);
        if (i === 180) assert.equal(state.focus, 0);
      }
      const checksAction = !dry && (kit === smg || kit.art === "onyx");
      assert.equal(press, checksAction ? 1 : 0);
      assert.deepEqual(
        sounds.filter((e) => e.startsWith("slide")),
        checksAction ? ["slideCheck", "slideHome"] : [],
      );
      if (kit.scoped)
        assert.equal(sounds.filter((e) => e === "dial").length, 2);
    }
  assert.equal(poses.size, kits.length);
});
test("normalized reload contacts conserve rounds and survive time corrections", () => {
  for (const kit of kits)
    for (const hz of [30, 60, 144])
      for (const missing of [1, 2, 3, 4, 5, kit.mag]) {
        const sounds = [],
          move = performanceFor(kit, (e) => sounds.push(e));
        const run = (limit, dt = 1 / hz) => {
          const s = move.update(
            dt,
            limit,
            true,
            kit.mag - missing,
            kit.mag,
            0,
            1,
            false,
          );
          assert.ok(s.curve.every(Number.isFinite));
        };
        run(0, 0);
        const frames = Math.floor(hz * reloadDuration(kit, missing));
        for (let n = 0; n < frames; n++) {
          if (n === Math.floor(frames * 0.74))
            for (let j = n - 5; j < n; j++) run(j / frames);
          run(n / frames);
        }
        if (kit === pump) {
          assert.equal(sounds.filter((e) => e === "shellIn").length, missing);
          assert.equal(
            sounds.filter((e) => e === "shellRetrieve").length,
            missing,
          );
        } else {
          const events = [
            "reloadRaise",
            "magRelease",
            "magOut",
            "easeGrip",
            "magIn",
          ];
          if (missing === kit.mag) events.push("chamber");
          assert.deepEqual(sounds, [...events, "reloadClose"]);
        }
        const s = move.update(1 / hz, 0, false, kit.mag, kit.mag, 0, 1, false);
        assert.equal(s.feed, 0);
        assert.equal(s.pass, 0);
      }
});
test("action travel tracks empty slides, charging handles and the pump stroke", () => {
  for (const gun of [pistol, kits[5]]) {
    assert.equal(actionStroke(gun.art, 1, 0.34, true), 1);
    assert.equal(actionStroke(gun.art, 1, 0.81, true), 0);
    assert.equal(actionStroke(gun.art, 1, 0.34, false), 0);
  }
  for (const gun of [rifle, smg]) {
    assert.equal(actionStroke(gun.art, 1, 0.78, true), 1);
    assert.equal(actionStroke(gun.art, 1, 0.78, false), 0);
  }
  assert.equal(actionStroke(scout.art, 1, 0.765, true), 0);
  assert.equal(actionStroke(scout.art, 1, 0.825, true), 1);
  assert.equal(actionStroke(scout.art, 1, 0.825, false), 0);
  assert.equal(actionStroke(scout.art, 1, 0.86, true), 0);
  assert.equal(pumpStroke(0.1), 0);
  assert.equal(pumpStroke(0.28), 1);
  assert.equal(pumpStroke(0.49), 0);
});

test("wall raise follows bore direction, obstruction height and weapon length", () => {
  const box = {x: 0, z: -1, w: 1, d: .5, h: 2};
  const eye = new Vector3(0, 1.65, 0);
  const raise = (pitch, kit = {}) => wallRaise([box], eye, 0, pitch, kit);
  assert(raise(0) > .75);
  assert(raise(0, {sidearm:true}) < raise(0));
  assert.equal(wallRaise([box], eye, Math.PI, 0, {}), 0);
  box.h = 1.3;
  assert.equal(raise(0), 0);
  assert(raise(-.5) > .5);
  assert.deepEqual(eye.toArray(), [0,1.65,0]);
});
