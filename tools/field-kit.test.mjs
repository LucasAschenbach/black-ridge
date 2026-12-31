// Exercise the live overlay in the shipping rendering path. Set STUDY to a
// directory for matched card / ADS captures of all six weapon families.
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { filmTools } from "./animation-film.mjs";

// Check the animated skin, including the side of the grip hidden from the
// player's camera. A joint centre can be well inside a floating glove.
function gripProbe(T, rig, art) {
  const pump = art === "shotgun";
  rig.updateWorldMatrix(true, true);
  const skin = rig.getObjectByName("FPArms");
  skin.skeleton.update();
  const inverse = rig.matrixWorld.clone().invert();
  const toRig = (mesh) => inverse.clone().multiply(mesh.matrixWorld);
  const hand = toRig(skin);
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  const prefix = pump ? "Bone_R" : "Bone_L";
  const tips = [7, 11, 15, 19, 22].map((id) => ({
    bone: prefix + String(id).padStart(3, "0"),
    part: pump ? (id === 7 ? "Trigger" : "Receiver") : "BodyAtlas",
    points: [],
  }));
  // Weld UV seams for the surface check. Fingertips can reach all five
  // contacts even when a knuckle has folded back through the glove.
  const vertices = new Map(), fingers = [];
  for (let i = 0; i < position.count; i++) {
    let best = 0;
    for (let j = 1; j < 4; j++)
      if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, best)) best = j;
    const bone = skin.skeleton.bones[skinIndex.getComponent(i, best)].name;
    if (!bone.startsWith(prefix)) continue;
    const id = Number(bone.slice(prefix.length));
    if (id < 5 || id > 22 || [8, 12, 16].includes(id)) continue;
    const point = skin.getVertexPosition(i, new T.Vector3()).applyMatrix4(hand);
    tips.find((tip) => tip.bone === bone)?.points.push(point);
    const key = [position.getX(i), position.getY(i), position.getZ(i)].join();
    if (!vertices.has(key)) vertices.set(key, { id: i, point });
    fingers[i] = vertices.get(key);
  }
  const edges = new Map(), faces = skin.geometry.index, surface = [];
  let worst = 1, checked = 0;
  for (let i = 0; i < faces.count; i += 3) {
    const tri = [0, 1, 2].map((j) => fingers[faces.getX(i + j)]);
    if (!tri.every(Boolean)) continue;
    const [a, b, c] = tri.map((v) => v.point);
    const normal = T.Triangle.getNormal(a, b, c, new T.Vector3());
    surface.push({ points: [a, b, c], box: new T.Box3().setFromPoints([a, b, c]) });
    for (let j = 0; j < 3; j++) {
      const a = tri[j].id, b = tri[(j + 1) % 3].id;
      const key = Math.min(a, b) * position.count + Math.max(a, b);
      if (edges.has(key)) {
        worst = Math.min(worst, edges.get(key).dot(normal));
        checked++;
      } else edges.set(key, normal);
    }
  }
  // Two rounded finger pads can overlap even with good normals. Sweep
  // along X to test only nearby, non-adjacent triangles of the glove.
  const ray = new T.Ray(), hit = new T.Vector3();
  function crosses(points, [a, b, c]) {
    for (let i = 0; i < 3; i++) {
      ray.origin.copy(points[i]);
      ray.direction.subVectors(points[(i + 1) % 3], ray.origin);
      const length = ray.direction.length();
      ray.direction.normalize();
      if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
      const t = ray.origin.distanceTo(hit);
      if (t > 1e-6 && t < length - 1e-6) return true;
    }
    return false;
  }
  surface.sort((a, b) => a.box.min.x - b.box.min.x);
  for (const [i, a] of surface.entries()) {
    for (let j = i + 1; j < surface.length; j++) {
      const b = surface[j];
      if (b.box.min.x > a.box.max.x) break;
      if (!a.box.intersectsBox(b.box) || a.points.some((v) => b.points.includes(v))) continue;
      if (crosses(a.points, b.points) || crosses(b.points, a.points))
        throw new Error(art + " glove intersects itself near " + a.points[0].toArray());
    }
  }
  const segment = (id) => {
    const base = rig.getObjectByName(prefix + "0" + id);
    const at = (joint) => new T.Vector3().setFromMatrixPosition(joint.matrixWorld).applyMatrix4(inverse);
    return at(base.children[0]).sub(at(base)).normalize();
  };
  const contacts = tips.map(({ bone, part, points }) => {
    const mesh = rig.getObjectByName(part);
    const { index, attributes } = mesh.geometry;
    const transform = toRig(mesh);
    const bounds = new T.Box3().setFromPoints(points).expandByScalar(0.01);
    const triangle = new T.Triangle(), nearest = new T.Vector3();
    const dist = points.map(() => Infinity);
    for (let i = 0; i < index.count; i += 3) {
      triangle.setFromAttributeAndIndices(
        attributes.position, index.getX(i), index.getX(i + 1), index.getX(i + 2),
      );
      triangle.a.applyMatrix4(transform);
      triangle.b.applyMatrix4(transform);
      triangle.c.applyMatrix4(transform);
      if (!bounds.intersectsTriangle(triangle)) continue;
      for (let j = 0; j < points.length; j++) {
        triangle.closestPointToPoint(points[j], nearest);
        dist[j] = Math.min(dist[j], nearest.distanceTo(points[j]));
      }
    }
    dist.sort((a, b) => a - b);
    return { bone, part, gap: dist[0], pad: dist[Math.floor(dist.length * 0.05)],
      x: bounds.getCenter(nearest).x };
  });
  const scale = rig.getObjectByName("Scale");
  const uv = scale?.geometry.attributes.uv;
  return {
    contacts, checked, worst,
    thumbBend: segment(21).angleTo(segment(22)) * 180 / Math.PI,
    pinkyDrift: Math.abs(segment(17).z - segment(18).z),
    scaleSpan: uv && uv.getY(2) - uv.getY(1),
  };
}

const out = process.env.STUDY;
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", port: 5266, hmr: false, watch: null },
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 810 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.stack.slice(0, 498));
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text().slice(-300));
    }
  });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true }),
  );
  await page.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body:
          (await response.text()).replaceAll(
            "requestAnimationFrame(frame);",
            "",
          ) +
          `
    (${filmTools.toString()})();
    window.gripProbe=()=>(${gripProbe.toString()})(T,viewAssets(weapon.art).rig,weapon.art);
    window.rookSights=()=>{
      const body=viewAssets("scarl").rig.getObjectByName("Body");
      return ["Body_2","Body_3"].map(name=>{
        const {index,attributes}=body.getObjectByName(name).geometry;
        let top=-Infinity, tip=Infinity;
        for(let i=0;i<index.count;i++){
          const vertex=index.getX(i);
          top=Math.max(top,attributes.position.getY(vertex));
          tip=Math.min(tip,attributes.position.getZ(vertex));
        }
        return {
          height:top*body.scale.y+body.position.y,
          tip:tip*body.scale.z+body.position.z,
          indices:index.count,
        };
      });
    };
    window.advanceTest=(n=1)=>{
      for(let j=0;j<n;j++)frame(last+1000/30);
      return {elapsed,yaw,pitch,z:pos.z,ammo,aim,fire,slot,fittings:weapon.fittings??0,active,kit:fittings.active,overrun:fittings.overrun,gl:renderer.getContext().getError(),cant:model.cant,lag:[model.lag.yaw,model.lag.pitch],inspect:model.inspectionPhase};
    };
    window.useKit=(k)=>{
      $("replayNotice").hidden=true;
      for(const f of foes)f.hp=0;
      window.holdKit(k);
      motion.reset(-1.85,20.8);pos.set(-1.85,1.65,20.8);yaw=lastYaw=-.47;pitch=.025;
      zoom=loading=cool=kick=recovery=0;
      ammo=weapon.mag;aim=fire=false;
      return window.advanceTest(12);
    };
    window.sprintTap=(k)=>{
      // Input and simulation run at 120 Hz. Arrange for ignition between
      // frames on the 30 FPS path. Measure the actual model, not its target.
      $("frameLimit").value="30";
      window.useKit(k);
      motion.reset(0,19); pos.set(0,1.65,19); yaw=lastYaw=0; pitch=-.045;
      keys={KeyW:true,ShiftLeft:true};
      const step=()=>frame(last+1000/120);
      for(let i=0;i<55;i++)step();
      const run=motion.run, rounds=ammo;
      onmousedown({button:0});onmouseup({button:0});
      let tick;
      for(let i=1;i<=20;i++){
        step();
        if(ammo===rounds)continue;
        tick??=i;
        if(renderTime!==last)continue;
        const muzzle=hands.getObjectByName("MuzzleSocket");
        let rig=muzzle;
        while(rig.parent.parent!==hands)rig=rig.parent;
        const pivot=rig.parent;
        const stock=pivot.worldToLocal(muzzle.getWorldPosition(new T.Vector3()));
        const centre=pivot.worldToLocal(new T.Vector3(0,0,-9/worldScale[weapon.art]));
        const miss=Math.hypot(centre.x-stock.x,centre.y-stock.y);
        const pitchError=Math.abs(camera.rotation.x-pitch);
        keys={};
        return {run,tick,shown:i,miss,pitchError,gl:renderer.getContext().getError()};
      }
    };
  `,
      });
    },
  );
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#play:enabled", { timeout: 45000 });
  await page.evaluate(
    () => (document.getElementById("replayNotice").hidden = true),
  );
  await page.click("#play");
  const step = async (n) => page.evaluate((n) => window.advanceTest(n), n);
  const use = async (k) => page.evaluate((k) => window.useKit(k), k);
  const key = async (code) => page.keyboard.press(code);
  const checkSurface = async (name) => {
    const data = await page.evaluate(() => window.gripProbe());
    const { checked, worst } = data;
    assert(checked > 1000 && worst > 0, `${name} finger surface fold (min normal dot ${worst})`);
    return data;
  };
  const checkGrip = async (name) => {
    const { contacts, scaleSpan, thumbBend, pinkyDrift } = await checkSurface(name);
    for (const { bone, part, gap, pad, x } of contacts) {
      assert(gap < 0.0015 && pad < 0.006,
        `${name} ${bone} lost contact with ${part} (nearest ${gap}, pad ${pad})`);
      if (name === "vale")
        assert(bone.endsWith("022") ? x < 0 : x > 0, "thumb opposes the four fingers");
    }
    if (name === "vale") {
      assert(thumbBend < 15, "thumb follows the flat of the fore-end");
      assert(pinkyDrift < 0.3, "little finger curls around the rifle without a sideways kink");
      assert.equal(scaleSpan, 1, "full scale fits on the flat of the dial");
    }
  };
  const checkCards = async (name) => {
    const overflow = await page.locator(".kitCard").evaluateAll((cards) => {
      const failures = [];
      for (const card of cards) {
        const bounds = card.getBoundingClientRect();
        for (const item of card.querySelectorAll(".kitLabel span,button,.kitTrade > *")) {
          const r = item.getBoundingClientRect();
          if (r.right > Math.min(innerWidth, bounds.right) + 1 ||
              r.left < Math.max(0, bounds.left) - 1 ||
              r.bottom > Math.min(innerHeight, bounds.bottom) + 1 ||
              r.top < Math.max(0, bounds.top) - 1)
            failures.push([innerWidth, card.dataset.slot, item.textContent, r.width]);
        }
      }
      return failures;
    });
    assert.deepEqual(overflow, [], name + " attachment overflow " + JSON.stringify(overflow));
  };
  const shot = async (n) => {
    assert.deepEqual(errors, []);
    if (out)
      await page.screenshot({ path: out + "/" + n + ".jpg", quality: 94 });
  };
  for (const [k, name] of [
    "rook",
    "flux",
    "vale",
    "flint",
    "kestrel",
    "onyx",
  ].entries()) {
    if (process.env.ONLY && !process.env.ONLY.includes(name)) continue;
    const before = await use(k);
    assert(before.active);
    if (k === 2 || k === 3) {
      await checkGrip(name);
      await page.mouse.down({ button: "right" });
      await step(23);
      await checkGrip(name);
      await page.mouse.up({ button: "right" });
      await step(12);
    }
    const sights = () => page.evaluate(() => window.rookSights());
    const raised = k === 0 && (await sights());
    if (raised) assert(raised.every(({ height }) => height > 0.27));
    await key("b");
    await page.waitForSelector("#fieldKit", { state: "attached" });
    await page.keyboard.down("w");
    const live = await step(6);
    await page.keyboard.up("w");
    const settled = await step(10);
    assert(live.overrun>.05 && settled.overrun<.005,"the receiver overshoots then settles");
    assert(live.kit);
    assert(live.elapsed > before.elapsed);
    assert(live.z < before.z, "movement remains live while fitting parts");
    assert.equal(live.gl, 0);
    if (name === "flint") {
      const { contacts } = await checkSurface("B-6 inspection");
      assert(contacts[0].x > 0.045, "index clears the trigger guard while inspecting");
    }
    assert.equal(
      await page.locator(".kitParts button[aria-pressed=true]").count(),
      3,
    );
    await page.evaluate(() =>
      Promise.all(
        Array.from(document.querySelectorAll(".kitParts img"), (i) =>
          i.decode(),
        ),
      ),
    );
    if (out) await shot(name + "-stock");
    for (let mode = 1; mode <= 2; mode++) {
      if (mode === 1) {
        for (const i of [1, 2, 3]) await key(String(i));
      } else {
        for (const i of [0, 1, 2])
          await page.click(
            '.kitCard[data-slot="' + i + '"] button:nth-child(3)',
          );
        await page.mouse.move(7, 7);
      }
      const selected = await step(2);
      if (raised) {
        const [front, rear] = await sights();
        assert.equal(front.indices, raised[0].indices, "front sight stays attached");
        assert.equal(rear.indices, raised[1].indices, "rear sight stays attached");
        assert(
          front.tip < -0.599 && front.tip > -0.605,
          "hood folds toward the muzzle",
        );
        assert(
          front.height > 0.19 && front.height < 0.20,
          "front mount stays in place",
        );
        assert(
          rear.height > 0.219 && rear.height < 0.224,
          "rear leaf folds into the bracket",
        );
      }
      assert.equal(selected.fittings, mode * 13);
      assert.equal(selected.ammo, before.ammo);
      assert(!selected.fire && !selected.aim);
      await checkCards(name);
      await shot(name + "-kit" + mode);
      if ((k === 4 && mode === 2) || (k === 0 && mode === 1 && out) || process.env.ALL_SIZES) {
        for (const [width, height] of [
          [1920, 962],
          [1024, 768],
          [844, 390],
          [390, 844],
        ]) {
          await page.setViewportSize({ width, height });
          await page.evaluate(
            () =>
              new Promise((request) =>
                requestAnimationFrame(() => requestAnimationFrame(request)),
              ),
          );
          await step(2);
          await checkCards(name);
          await shot(name + "-" + mode + "-" + width);
        }
        await page.setViewportSize({ width: 1440, height: 810 });
        await page.evaluate(
          () =>
            new Promise((request) =>
              requestAnimationFrame(() => requestAnimationFrame(request)),
            ),
        );
        await step(2);
      }
      if (mode === 1) await key("b");
      else await page.click(".kitDone");
      if (mode === 1) await key("i");
      const back = await step(11);
      assert(back.active && !back.kit && !back.fire);
      if (mode === 1) assert(back.inspect>0,"inspect immediately after closing the panel");
      assert.equal(back.ammo, before.ammo);
      if (out) await shot(name + "-hip" + mode);
      if (mode === 1 && name === "vale") {
        await step(62);
        const { thumbBend } = await checkSurface("S-12 scope adjustment");
        assert(thumbBend > 20 && thumbBend < 55, "thumb curls around the dial without folding");
      }
      await page.mouse.down({ button: "right" });
      await step(20);
      const held = await step(3);
      assert(held.aim);
      if (k === 2 || k === 3) await checkGrip(name);
      if (out) await shot(name + "-aim" + mode);
      await page.evaluate(() => {
        for (let n = 0; n < 10; n++) {
          window.onmousemove({ movementX: 32, movementY: 17 });
          window.advanceTest();
        }
      });
      const turn = await step(1);
      assert(turn.cant > 0.004);
      assert(turn.lag[0]>.0006 && turn.lag[1]>.0003,"front sight trails yaw and pitch");
      if (out) await shot(name + "-bank" + mode);
      const level=await step(15);
      assert(Math.hypot(...level.lag)<.00001,"sight settles on target");
      await page.mouse.up({ button: "right" });
      await step(12);
      await key("b");
      await step(12);
    }
    if (raised) {
      await key("3");
      assert.equal((await step(1)).fittings, 8, "only the optic was removed");
      assert.deepEqual(await sights(), raised, "removing the optic raises both sights");
      await key("3");
    }
    await key("r");
    assert.equal((await step(1)).fittings, 0);
    if (raised) assert.deepEqual(await sights(), raised, "both irons return on reset");
    await key("Escape");
    await page.evaluate(() => {
      window.onmousedown({ button: 0 });
      window.onmouseup({ button: 0 });
    });
    assert.equal((await step(3)).ammo, before.ammo, "no shot while side-on");
    const reset = await step(9);
    assert(reset.active && !reset.kit);
    assert.equal(
      reset.ammo,
      before.ammo - 1,
      "quick tap fires once as the weapon returns",
    );
    assert.equal(reset.gl, 0);
    if (name === "vale") {
      await step(8);
      await key("r");
      await step(16);
      const { thumbBend } = await checkSurface("S-12 reload");
      assert(thumbBend > 15 && thumbBend < 40, "open enough for the magazine");
    }
    console.log(name, "ok");
  }
  for (let k=0;k<6;k++) {
    const tap = await page.evaluate((k) => window.sprintTap(k), k);
    assert(tap && tap.run > .95 && tap.tick === 11 && tap.shown > tap.tick,
      "Tap is retained through the sprint exit and frame limiter for weapon " + k);
    assert(tap.miss < .001 && tap.pitchError < .0001, JSON.stringify({ k, tap }));
    assert.equal(tap.gl, 0);
  }
  console.log("All six sprint exits aligned at 120 Hz with a 30 FPS cap");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
