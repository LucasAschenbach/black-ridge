import { chromium } from "playwright";
import { Client } from "colyseus.js";
import assert from "node:assert/strict";
const errors = [],
  standIns = [],
  browsers = [];
async function client(index) {
  const b = await chromium.launch({
    channel: "chrome",
    args: [
      "--enable-unsafe-swiftshader",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  });
  browsers.push(b);
  const page = await b.newPage({ viewport: { width: 1000, height: 680 } });
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 200));
  });
  // Delay only the second player's game connection. Vite traffic is unaffected.
  if (index === 2)
    await page.route(
      (u) => u.pathname === "/multiplayer/client.js",
      async (r) => {
        const res = await r.fetch();
        const original = await res.text();
        const delayed = original
          .replace(
            'this.room.send("input", i);',
            'setTimeout(()=>{if(!this.closed)this.room.send("input",i)},40);',
          )
          .replace(
            'room.onMessage("frame", (f) => {',
            'room.onMessage("frame", (f) => setTimeout(()=>{',
          )
          .replace("    });\n  }\n  fail()", "    },40));\n  }\n  fail()");
        assert.ok(
          delayed.includes("},40));") &&
            delayed.includes('this.room.send("input",i)'),
        );
        await r.fulfill({ response: res, body: delayed });
      },
    );
  await page.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const res = await r.fetch();
      await r.fulfill({
        response: res,
        body:
          (await res.text()) +
          `
 const placeMark = impacts.hit;
 window.marks = [];
 impacts.hit = (info, secondary) => {
   placeMark(info, secondary);
   window.marks.push(info.point.toArray());
 };
 window.inspectMatch=()=>{
 const f=network?.latest;
 return f&&{tick:f.tick,id:f.id,room:network.room.roomId,ack:f.ack,
 me:f.actors[f.id],predicted:pos.toArray(),ammo,slot,shots,respawn,blood,build:f.state.build,
 kit:fittings.active, sight:weapon.fov, power:fittedSight(weapon).magnification,
 optic:foes.find(v=>v.prop.getObjectByName("prism"))?.recordId,
 humans:f.actors.filter(a=>a.operator>=0),remote:foes.filter(a=>f.actors[a.recordId]?.operator>=0).map(a=>[a.stats.name,a.p.x,a.p.z,a.p.eye,a.prop.name,a.body.rotation.y,a.animate.suit]),active};
 };`,
      });
    },
  );
  await page.goto("http://127.0.0.1:5173");
  await page.waitForSelector("#play:enabled", { timeout: 90000 });
  if (await page.isVisible("#noticeDone")) await page.click("#noticeDone");
  await page.click("#operator button:nth-child(" + index + ")");
  await page.getByRole("button", { name: "Local 4v4" }).click();
  return page;
}
try {
  const [a, b] = await Promise.all([client(1), client(2)]);
  await a.screenshot({ path: "/tmp/br-local-lobby.jpg" });
  await a.click("#play");
  await a.waitForFunction(() => window.inspectMatch()?.ack > 1);
  await b.click("#play");
  for (const p of [a, b])
    await p.waitForFunction(
      () =>
        window.inspectMatch()?.humans.length === 2 &&
        window.inspectMatch()?.remote.length === 1,
    );
  const read = (p) => p.evaluate(() => window.inspectMatch());
  const first = await read(a),
    second = await read(b);
  console.log("Joined", first.room, first.id, second.id);
  assert.equal(first.room, second.room);
  assert.notEqual(first.me.team, second.me.team);
  // Both clients use the same local pool order, but see different operators.
  assert.equal(first.remote[0][6], "gray");
  assert.equal(second.remote[0][6], "rook");
  // Live bots can shoot the inspector and correctly cancel the check.
  // Give the remaining seats to idle clients for the gesture and input tests.
  for (let i = 0; i < 6; i++) {
    const room = await new Client("ws://127.0.0.1:2567").joinById(first.room, {
      operator: 0,
    });
    room.onMessage("frame", () => {});
    standIns.push(room);
  }
  // Verify a gesture on the other client, including the rendered prop,
  // through the same delayed connection that carries actual shots.
  await b.waitForFunction(() => {
    const state = window.inspectMatch();
    return (
      state.ack > 3 &&
      state.humans.length === 8 &&
      !state.respawn &&
      !state.blood
    );
  });
  // Fit a prism on the delayed client. The shared clock must keep running
  // and the other player must see the actual sight on the remote prop.
  await b.keyboard.press("KeyB");
  await b.waitForSelector("#fieldKit:visible");
  await b.click('button[data-part="prism"]');
  await b.waitForFunction(() => window.inspectMatch().build === 18);
  await a.waitForFunction(
    (id) => window.inspectMatch().optic === id,
    second.id,
  );
  const fitted = await read(b);
  assert(fitted.kit && fitted.tick > second.tick);
  assert.equal(fitted.sight, second.sight);
  assert.equal(fitted.power, 2);
  assert.equal(fitted.ammo, second.ammo);
  await b.keyboard.press("KeyB");
  await b.waitForFunction(() => !window.inspectMatch().kit);
  assert((await read(b)).active);
  await b.keyboard.press("KeyI");
  await a.waitForFunction(
    (id) => {
      const state = window.inspectMatch();
      return (
        state.humans.find((actor) => actor.idx === id)?.inspect > 21 &&
        state.remote[0][5] > 0.6
      );
    },
    second.id,
    { timeout: 5500 },
  );
  await b.keyboard.down("KeyD");
  await b.waitForFunction(
    (x) => Math.abs(window.inspectMatch().predicted[0] - x) > 0.35,
    second.me.x,
  );
  await b.keyboard.up("KeyD");
  await a.waitForFunction(
    (id) => {
      const state = window.inspectMatch();
      return (
        !state.humans.find((actor) => actor.idx === id)?.inspect &&
        state.remote[0][5] < 0.1
      );
    },
    second.id,
    { timeout: 3000 },
  );
  await a.waitForFunction(
    (x) => Math.abs(window.inspectMatch().remote[0]?.[1] - x) > 0.25,
    second.me.x,
  );
  await b.waitForFunction(
    () =>
      Math.abs(
        window.inspectMatch().predicted[0] - window.inspectMatch().me.x,
      ) < 0.04,
  );
  await a.keyboard.down("KeyW");
  await a.waitForFunction(
    (z) => window.inspectMatch().me.z < z - 1,
    first.me.z,
  );
  await a.keyboard.up("KeyW");
  await b.waitForFunction(
    (z) => window.inspectMatch().remote[0]?.[2] < z - 0.8,
    first.me.z,
  );
  await a.keyboard.press("KeyZ");
  await b.waitForFunction(() => window.inspectMatch().remote[0]?.[3] < 0.55);
  await a.keyboard.press("KeyZ");
  await a.mouse.move(500, 550);
  await a.mouse.down();
  await a.waitForFunction(() => window.inspectMatch().shots > 1);
  await a.mouse.up();
  for (const p of [a, b]) await p.waitForFunction(() => window.marks.length > 0);
  const mark = (p) => p.evaluate(() => window.marks[0]);
  assert.deepEqual(await mark(a), await mark(b));
  await a.keyboard.press("KeyR");
  await a.waitForFunction(() => window.inspectMatch().ammo === 30);
  await a.keyboard.press("Digit2");
  await a.waitForFunction(() => window.inspectMatch().slot === 1);
  await b.waitForFunction(
    () => window.inspectMatch().remote[0]?.[4] === "Gun_onyx",
  );
  await a.keyboard.down("Tab");
  await a.waitForSelector("#liveBoard:visible");
  const text = await a.innerText("#liveStats");
  assert.match(text, /Flux 2/i);
  assert.match(text, /Rook 1/i);
  await a.screenshot({ path: "/tmp/br-mp-board.jpg" });
  await a.keyboard.up("Tab");
  await b.screenshot({ path: "/tmp/br-mp-play.jpg" });
  await a.keyboard.press("Escape");
  await a.waitForSelector("#return:visible");
  await a.click("#return");
  await a.click("#confirmExit");
  await b.waitForFunction(() => window.inspectMatch().humans.length === 7);
  await Promise.all(standIns.splice(0).map((room) => room.leave()));
  await b.waitForFunction(() => window.inspectMatch().humans.length === 1);
  assert.equal((await read(b)).tick > second.tick, true);
  assert.deepEqual(errors, []);
  console.log(
    "Two browsers, delayed inspection and interruption, movement, stance, fire, reload, swap, shared board and bot handoff passed",
  );
} finally {
  await Promise.all(standIns.map((room) => room.leave()));
  await Promise.all(browsers.map((b) => b.close()));
}
