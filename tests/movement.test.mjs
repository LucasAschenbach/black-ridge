import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { Motion } from "../src/game/movement.js";
import { traversable, clearPath, surfaceHeight } from "../src/game/match.js";
import { forkliftCollision } from "../src/world/props/forklift-collision.js";
function simulate(blocks = [], fps = 60) {
  const open = (x,z,r,above) => traversable(blocks,x,z,r,above);
  open.surface = (x,z,r,ceiling) => surfaceHeight(blocks,x,z,r,ceiling);
  const m = new Motion(open),
    eye = new Vector3();
  const sounds = { play() {}, step() {}, skid() {} };
  m.reset(0, 0);
  const advance = (seconds, k = {}, yaw = 0) => {
    for (let i = 0; i < Math.round(fps * seconds); i++)
      m.advance(1 / fps, k, yaw, false, false, false, eye, sounds);
  };
  return { m, eye, advance };
}
test("players can cross exposed tines on upright and quarter-turned lifts", () => {
  for (const turn of [0, Math.PI/2]) {
    const b = forkliftCollision([[0, 0, 0, 1.48, 2.52, 4.15, turn]]);
    const {m,advance}=simulate(b);
    const x=Math.sin(turn), z=Math.cos(turn);
    m.reset(1.48*x-1.42*z, 1.48*z+1.42*x);
    advance(.82,{KeyD:true},turn);
    assert.ok(m.body.x*z - m.body.z*x>1);
    assert.equal(m.height,0);
    assert.equal(m.vault,null);
    assert.equal(traversable(b,.72*x,.72*z,.1),false);
    assert.equal(traversable(b,-1.79*x,-1.79*z,.21),false);
  }
});
test("cross-cab rays can pass the seat, pillars and overhead guard", () => {
  const b = forkliftCollision([[0, 0, 0, 1.48, 2.52, 4.15, 0]]);
  const across=(z,eye,end=eye)=>clearPath({x:-2,z,eye},{x:2,z,eye:end},b);
  assert(across(-.26,1.58));
  assert(!across(-.8,1.7)); // seat
  assert(!across(.65,1.61)); // mast
  assert(!across(-.26,2.28)); // roof
  assert(!across(-.26,1.6,2.95)); // crosses the underside
  assert(!across(1.58,.058)); // a projectile can still hit a fork
});
const sprint = { KeyW: true, ShiftLeft: true };
for (const fps of [30, 60, 144]) {
  test("sprint, slide, jump and land at " + fps + " Hz", () => {
    const { m, advance, eye } = simulate([], fps);
    advance(0.5, sprint);
    assert(m.velocity.length() > 7);
    m.press("KeyC");
    advance(0.12, { ...sprint, KeyC: true });
    assert(m.slide > 0 && eye.y < 1.1);
    m.press("Space");
    advance(0.16, sprint);
    assert(m.height > 0.42 && m.velocity.length() > 5 && m.slide === 0);
    advance(0.64);
    assert.equal(m.height, 0);
    advance(0.35);
    assert(m.velocity.length() < 0.15);
  });
}
test("lean moves the camera only and stops at walls", () => {
  const { m, advance, eye } = simulate([
    { x: 0.62, z: 0, w: 0.12, d: 2, h: 3 },
  ]);
  advance(0.5, { KeyE: true });
  assert(eye.x > 0 && eye.x <= 0.35);
  advance(0.5, { KeyQ: true });
  assert(eye.x < -0.51);
  advance(0.6);
  assert(Math.abs(eye.x) < 0.001);
  assert.equal(m.body.x, 0);
});
test("one low obstruction can be vaulted, blocked landings cannot", () => {
  const low = { x: 0, z: -1.2, w: 1.75, d: 0.415, h: 1.24 };
  for (const blocked of [true, false]) {
    const { m, advance } = simulate(
      blocked ? [low, { ...low, h: 3, z: -2.3 }] : [low],
    );
    m.press("Space");
    advance(0.2, { KeyW: true });
    assert.equal(!!m.vault, !blocked);
    advance(0.6, { KeyW: true });
    assert(blocked ? m.body.z > -0.45 : m.body.z < -2);
  }
});
test("crouch without speed stays crouched and a slide cannot tunnel", () => {
  const { m, advance } = simulate([{ x: 0, z: -4, w: 1.5, h: 3, d: 0.15 }]);
  m.press("KeyC");
  advance(0.45, { KeyC: true });
  assert.equal(m.slide, 0);
  assert(m.crouch > 0.95);
  advance(0.42, sprint);
  m.press("KeyC");
  advance(0.3, { ...sprint, KeyC: true });
  assert(m.body.z >= -3.48 && m.slide === 0);
});
test("slide weight eases in and carries through the stop", () => {
  const { m, advance } = simulate();
  advance(0.5, sprint);
  m.press("KeyC");
  advance(0.04, { ...sprint, KeyC: true });
  const entering = m.skid;
  assert(entering > 0 && entering < 0.8);
  advance(0.12, { ...sprint, KeyC: true });
  const settled = m.skid;
  assert(settled > entering);
  advance(0.8);
  assert.equal(m.slide, 0);
  assert(m.skid > 0, "visual weight should settle after the slide ends");
  advance(0.45);
  assert(m.skid < 0.05);
});
test("duplicate frame timestamps preserve camera position", () => {
  const { m, advance, eye } = simulate();
  advance(0.5, sprint);
  const before = eye.clone();
  m.advance(0, sprint, 0, false, false, false, eye, {});
  assert(eye.equals(before));
  advance(0.1, sprint);
  assert(eye.toArray().every(Number.isFinite));
});
for (const fps of [30, 60, 144])
  test(
    "prone toggles, crawls and stands before jumping at " + fps + " Hz",
    () => {
      const { m, eye, advance } = simulate(
        [{ x: 0, z: -1, w: 1, d: 0.1, h: 0.8 }],
        fps,
      );
      m.press("KeyZ");
      advance(0.8, { KeyW: true });
      assert(m.prone);
      assert(eye.y > 0.35 && eye.y < 0.46);
      assert(m.body.z >= -0.54);
      assert(!m.slide && !m.run);
      m.press("Space");
      advance(0.8);
      assert(!m.prone && !m.height && eye.y > 1.62);
      m.press("KeyZ");
      advance(0.5);
      m.press("KeyC");
      advance(0.5, { KeyC: true });
      assert(!m.prone && eye.y > 0.97 && eye.y < 1.1);
      m.press("KeyZ");
      advance(0.6);
      m.press("ShiftLeft");
      advance(0.7, sprint);
      assert(!m.prone && m.run > 0.8);
    },
  );

for (const fps of [30, 60, 144]) {
  test("climb stepped crates, go prone, jump on top and fall off at " + fps + " Hz", () => {
    const { m, advance, eye } = simulate([
      {x: 0, z: -1.2, w: .67, d: .67, h: 1.35},
      {x: 0, z: -2.59, w: .67, d: .67, h: 2.72},
    ], fps);
    for (const height of [1.35, 2.72]) {
      m.press("Space");
      advance(.7, {KeyW:true});
      assert(m.grounded);
      assert.equal(m.ground, height);
      assert.equal(m.height, height);
    }
    m.press("KeyZ");
    advance(.6);
    assert(m.prone && eye.y < 3.2);
    m.press("KeyZ");
    advance(.6);
    m.press("Space");
    advance(.28);
    assert(!m.grounded && m.height > 3.4);
    advance(.6);
    assert.equal(m.height, 2.72);
    advance(1.25, {KeyD:true});
    assert(m.grounded && m.height === 0);
  });
}
test("a double stack cannot be climbed directly and a low ceiling blocks a mantle", () => {
  for (const shapes of [
    [{x: 0, z: -1.2, w: .67, d: .67, h: 2.72}],
    [{x: 0, z: -1.2, w: .67, d: .67, h: 1.35},
     {x: 0, z: -1.2, w: .67, d: .67, h: 3, minY: 2.5}],
  ]) {
    const {m,advance}=simulate(shapes);
    m.press("Space");
    advance(1, {KeyW:true});
    assert(m.grounded && m.height === 0 && m.body.z > -.18);
  }
});
