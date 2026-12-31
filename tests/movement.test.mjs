import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { Motion } from "../src/game/movement.js";
import { traversable, clearPath, surfaceHeight } from "../src/game/match.js";
import { forkliftCollision } from "../src/world/props/forklift-collision.js";
import sector from "../tools/sector07.json" with { type: "json" };
import { headerCollision, returnStands, risers } from "../src/world/props/steam-layout.js";
import { radius } from "../src/game/traversal.js";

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
test("loose tyres beside both containers give one small, grounded step in either direction", () => {
  for (const [x, z, top] of [[-13.16, 19.02, .22], [14.22, -16.07, .21]]) {
    for (const fps of [30, 60, 144]) {
      for (const dir of [-1, 1]) {
        const { m, advance, eye } = simulate(sector, fps);
        m.reset(x - dir * 2, z);
        let y = 1.65, peak = 0, steps = 0;
        for (let i = 0; i < fps; i++) {
          const previous = m.height;
          advance(1 / fps, { KeyW: true }, -dir * Math.PI / 2);
          if (m.height > previous) steps++;
          assert(m.grounded && !m.vault && m.open(m.body.x, m.body.z, radius, m.height));
          assert(Math.abs(eye.y - y) * fps < 3, "no sudden camera jump");
          peak = Math.max(peak, m.height);
          y = eye.y;
        }
        assert.equal(steps, 1);
        assert.equal(peak, top);
        assert.equal(m.height, 0);
        assert((m.body.x - x) * dir > 2 && eye.y < 1.69);
      }
      // Sprinting over the tyre must not let the player step up the container.
      const { m, advance } = simulate(sector, fps);
      m.reset(x, z + 1);
      advance(.6, sprint);
      assert.equal(m.height, top);
      assert(!m.open(x, m.body.z - .08, radius, m.height));
    }
  }
});
test("the Turbine approach clears both drums and the generator at floor level", () => {
  for (const yaw of [.89, Math.PI / 2]) {
    for (const dir of [-1, 1]) {
      for (const [fps, keys] of [[30, sprint], [60, { KeyW: true }], [144, sprint]]) {
        const { m, advance } = simulate(sector, fps);
        const dx = dir * Math.sin(yaw), dz = dir * Math.cos(yaw);
        m.reset(9.615 + 2.4 * dx, -4.44 + 2.4 * dz);
        for (let i = 0; i < fps * (keys.ShiftLeft ? .7 : 1.1); i++) {
          advance(1 / fps, keys, dir > 0 ? yaw : yaw + Math.PI);
          assert.equal(m.height, 0);
          assert(m.grounded && !m.vault && m.open(m.body.x, m.body.z, radius));
        }
        assert((9.615 - m.body.x) * dx + (-4.44 - m.body.z) * dz > 2.2);
        assert(!m.open(9, -3.5, radius));
        assert(!m.open(10.75, -5.58, radius));
      }
    }
  }
});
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

for (const fps of [30, 60, 144]) {
  test("steps ease up and down and respect clearance at " + fps + " Hz", () => {
    const curb = { x: 0, z: -1.5, w: 1.1, d: .65, h: .42 };
    const { m, advance, eye } = simulate([curb], fps);
    let y = 1.65, peak = 0;
    for (let i = 0; i < fps; i++) {
      advance(1 / fps, { KeyW: true });
      assert(m.grounded && !m.vault);
      assert(Math.abs(eye.y - y) * fps < 4.7);
      peak = Math.max(peak, eye.y);
      y = eye.y;
    }
    assert(peak > 2.04 && m.body.z < -3 && m.height === 0 && eye.y < 1.68);
    const roof = { ...curb, minY: 2, h: 2.5 };
    const blocked = simulate([curb, roof], fps);
    blocked.advance(.45, sprint);
    assert(blocked.m.height === 0 && blocked.m.body.z > -.5);
  });
  test("an early jump catches a tall ledge without a second jump at " + fps + " Hz", () => {
    const box = { x: 0, z: -3.4, w: 1.5, d: 1, h: 1.89 };
    const { m, advance, eye } = simulate([box], fps);
    m.press("Space");
    advance(.1, sprint);
    assert(m.vy > 0 && !m.vault);
    advance(.31, sprint);
    assert(m.vault?.top === box.h);
    advance(.62);
    assert(m.grounded && m.height === box.h && eye.y > 3.4);
    // Taking off a few metres earlier cannot extend the reach to a roof.
    const tall = simulate([{ ...box, h: 2.45 }], fps);
    tall.m.press("Space");
    tall.advance(.9, sprint);
    assert(tall.m.grounded && tall.m.height === 0 && tall.m.body.z >= -2.04);
  });
  test("a diagonal vault clears the face and carries momentum at " + fps + " Hz", () => {
    const barrier = { x: 0, z: -1.25, w: 2, d: .38, h: 1.24 };
    const { m, advance, eye } = simulate([barrier], fps);
    const a = .45;
    m.velocity.set(-Math.sin(a), 0, -Math.cos(a)).multiplyScalar(6.6);
    m.press("Space");
    let y = 1.65;
    for (let i = 0; i < fps; i++) {
      const was = m.body.clone();
      advance(1 / fps, sprint, a);
      assert(traversable([barrier], m.body.x, m.body.z, .37, m.height));
      assert(was.distanceTo(m.body) * fps < 7.6);
      assert(Math.abs(eye.y - y) * fps < 5.4);
      y = eye.y;
      if (!m.vault) break;
    }
    assert(m.body.x < -1 && m.body.z < -2 && m.grounded && m.velocity.length() > 4);
  });
}
test("a jump just after leaving an edge works once", () => {
  const { m, advance } = simulate([{ x: 0, z: 0, w: 1, d: .45, h: 1.35 }]);
  m.height = m.ground = 1.35;
  while (m.grounded && m.body.z > -1) advance(1 / 60, { KeyW: true });
  assert(m.grace > 0 && !m.grounded);
  advance(.033, { KeyW: true });
  m.press("Space");
  advance(.067);
  assert(m.vy > 3 && m.height > 1.53 && !m.grace);
  const vy = m.vy;
  m.press("Space");
  advance(.05);
  assert(m.vy < vy);
});
test("vaulting adjoining drums clears the higher barrier at the shoulder", () => {
  const shapes = [
    { x: 0, z: -0.8, w: 0.35, d: 0.35, h: 1.1 },
    { x: -0.25, z: -1.59, w: 0.35, d: 0.35, h: 1.1 },
    { x: 1.9, z: -1.2, w: 1.75, d: 0.41, h: 1.24 },
  ];
  const { m, advance } = simulate(shapes);
  m.press("Space");
  let peak = 0;
  for (let i = 0; i < 80; i++) {
    advance(1 / 60, { KeyW: true });
    peak = Math.max(peak, m.height);
    assert(traversable(shapes, m.body.x, m.body.z, 0.37, m.height));
    if (!m.vault) break;
  }
  assert(peak >= 1.24 && m.grounded && m.body.z < -2.31);
});
test("jumping past nearby cover never steers into it from an open lane", () => {
  const { m, advance } = simulate([{ x: 0.81, z: -1.1, w: 0.35, d: 0.35, h: 1.1 }]);
  m.press("Space");
  advance(0.35, sprint);
  assert(!m.vault && !m.body.x && m.height > 0.78);
});
test("jumping in place at a lip climbs onto low cover with a wall behind it", () => {
  const drum = { x: 0, z: -1.2, w: .35, d: .35, h: 1.1 };
  const wall = { x: 0, z: -2.05, w: 1.6, d: .35, h: 3.2 };
  const { m, advance } = simulate([drum, wall]);
  m.reset(0, -.43);
  m.press("Space");
  advance(.1);
  assert.equal(m.vault?.top, drum.h);
  advance(.8);
  assert(m.grounded && m.height === drum.h && m.body.z > -1.33);
  assert(traversable([drum, wall], m.body.x, m.body.z, .37, m.height));
});

test("Turbine pipe bases stay accessible without entering a riser or its overhead return", () => {
  for (const z of returnStands) {
    const slab = sector.findIndex(b => b.x === 18 && b.z === z && b.h === 0.48);
    const headers = headerCollision(z);
    assert.deepEqual(sector.slice(slab + 1, slab + 1 + headers.length), headers);
    const side = Math.sign(z + 7);
    for (const [x] of risers) {
      const behind = z + side * 1.04;
      assert.equal(traversable(sector, x, behind, radius, 0.48), true);
      assert.equal(traversable(sector, x, behind, radius, 0.8), false);
      assert.equal(clearPath({x, z: z - 1}, {x, z: z + 1}, sector), false);
      for (const direction of [-1, 1]) {
        for (const sprint of [false, true]) {
          for (const jump of [false, true]) {
            const {m, advance} = simulate(sector);
            const start = direction === side ? 1.04 : 2;
            m.reset(x, z + direction * start);
            if (start < 1.27) m.stepTo(0.48);
            for (let frame = 0; frame < 60; frame++) {
              if (jump && frame === 6) m.press("Space");
              advance(1/60, {KeyW:true, ShiftLeft:sprint}, direction > 0 ? 0 : Math.PI);
              assert.ok((m.body.z - z) * direction > 0.8);
              assert.ok(traversable(sector, m.body.x, m.body.z, radius, m.height));
            }
          }
        }
      }
    }
    const {m, advance} = simulate(sector);
    m.reset(15.8, z + side * 1.04);
    advance(0.55, {KeyD:true});
    assert.equal(m.ground, 0.48);
    assert.ok(m.body.x > 17);
  }
});

test("angled sprint jumps cannot clip the Turbine valves and pipe elbows", () => {
  for (const z of returnStands) {
    const headers = headerCollision(z);
    for (let i = -10; i <= 10; i++) {
      const {m, advance} = simulate(sector);
      m.reset(15.6, z + i * 0.15);
      for (let frame = 0; frame < 60; frame++) {
        if (frame === 9) m.press("Space");
        advance(1/60, {KeyW:true, ShiftLeft:true}, -Math.PI/2 + Math.atan2(i * 0.15, 2));
        assert.ok(traversable(headers, m.body.x, m.body.z, radius, m.height),
          JSON.stringify({z,i,frame,body:m.body,height:m.height}));
      }
    }
  }
});
