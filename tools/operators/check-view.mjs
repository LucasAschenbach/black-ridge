// Run against npm run dev. Exercise the same GLBs, skeletons and pose
// solvers as the game, including the optional studio-only suit.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 1000));
  });
  const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
  await page.goto(
    base + "/tools/operators/view.html?op=gray&pose=kneel&view=side",
  );
  await page.waitForFunction(
    () =>
      window.viewer ||
      document.querySelector("#bytes")?.textContent.includes("could not"),
    null,
    { timeout: 90000 },
  );
  assert.deepEqual(errors, []);
  const initial = await page.evaluate(async () => {
    const { roster } = await import("/src/game/loadouts.js");
    const { operatorSuit } = await import("/src/assets.js");
    const { op, pose, view } = viewer.state;
    viewer.stop();
    return [
      op,
      pose,
      view,
      roster.length,
      Array.from({ length: 5 }, (_, i) => operatorSuit(i)),
    ];
  });
  assert.deepEqual(initial, [
    4,
    "kneel",
    "side",
    4,
    ["rook", "gray", "vale", "flint", "rook"],
  ]);
  if (process.argv.includes("--record-knees")) await recordKnees(page);
  const suits = ["rook", "flux", "vale", "flint", "gray"];
  for (const [index, suit] of suits.entries()) {
    await page.keyboard.press(String(index + 1));
    await page.waitForFunction((i) => viewer.fine?.op === i, index, {
      timeout: 45000,
    });
    const check = await page.evaluate(
      async ({ suit, index }) => {
        const { T, mark, pose, turntable, renderer, scene, camera } = viewer;
        const issues = [];
        // All maps of the previous suit should have reverted before disposal,
        // including the operator's alternate weapon and portrait instances.
        const fields = [
          "map",
          "normalMap",
          "aoMap",
          "roughnessMap",
          "metalnessMap",
        ];
        if (window.previousDetail) {
          const { retired, actors } = window.previousDetail;
          for (const count of retired.values())
            if (count !== 1)
              issues.push("detail texture disposed " + count + " times");
          for (const actor of actors)
            for (const { material, base, mesh } of actor.skins)
              if (
                mesh.isSkinnedMesh &&
                fields.some((f) => base[f] && base[f] !== material[f])
              )
                issues.push("previous outfit retained detail maps");
        }
        const retired = new Map();
        for (const mat of viewer.fine.maps.values())
          for (const f of fields) {
            const texture = mat[f];
            if (!texture || retired.has(texture)) continue;
            retired.set(texture, 0);
            texture.addEventListener("dispose", () =>
              retired.set(texture, retired.get(texture) + 1),
            );
          }
        const uniform = () =>
          viewer.cur.skins.find((s) => s.material.name === "operator").mesh;
        const point = new T.Vector3();
        const mesh = uniform();
        const g = mesh.geometry;
        if (mesh.name !== suit) issues.push("wrong uniform " + mesh.name);
        const pos = g.attributes.position;
        const kit = g.userData;
        const face = viewer.cur.skins.find(
          (s) => s.material.name === "Skin",
        ).material;
        for (const [material, size] of [
          [mesh.material, 4096],
          [face, 2048],
        ]) {
          const detail = viewer.fine.maps.get(material.name);
          for (const field of fields) {
            const width =
              field === "map" || field === "normalMap" ? size : 2048;
            if (
              !material[field] ||
              material[field] !== detail[field] ||
              material[field].image.width !== width
            )
              issues.push("missing " + material.name + " " + field);
          }
        }
        if (kit.stowedIndices > 0 !== (suit !== "vale"))
          issues.push("unexpected sidearm loadout");
        if (!kit.contacts?.Left?.length || !kit.contacts?.Right?.length)
          issues.push("missing tread profiles");
        const panel = g.getAttribute("_tailor");
        if (panel?.count !== pos.count)
          issues.push("bad material mask");
        let bare = false;
        const feet = [[], []],
          knee = [[], []];
        // Convert the unscaled FBX bind pose to metres as in body.py.
        const unit = 0.9144043768259592e-6;
        for (let i = 0; i < pos.count; ++i) {
          if (panel?.getZ(i) > 0.5) bare = true;
          const y = pos.getY(i) * unit,
            x = pos.getX(i);
          if (y < 0.081) feet[Number(x < 0)].push(i);
          if (y > 0.345 && y < 0.645) knee[Number(x < 0)].push(i);
        }
        if (bare !== (suit === "gray")) issues.push("wrong glove style");
        function height(m, i) {
          return (
            m.getVertexPosition(i, point).applyMatrix4(m.matrixWorld).y * 1000
          );
        }
        // Sample both dressed silhouettes on planes through the deltoid.
        // In the turnarounds the sleeve narrows distinctly from the biceps
        // towards the shoulder. A tall, square sleeve can pass strain tests.
        const shoulders = [[], []];
        const fromStage = new T.Matrix4();
        function checkShoulders(body) {
          fromStage
            .copy(turntable.matrixWorld)
            .invert()
            .multiply(body.matrixWorld);
          for (const [j, y] of [1.49, 1.45, 1.365].entries()) {
            const widths = [0, 0];
            for (let i = 0; i < pos.count; i++) {
              const bindY = pos.getY(i) * unit;
              if (bindY < 1.17 || bindY > 1.72) continue;
              body.getVertexPosition(i, point).applyMatrix4(fromStage);
              if (Math.abs(point.y - y) > 0.008) continue;
              const side = Number(point.x < 0);
              widths[side] = Math.max(widths[side], Math.abs(point.x));
            }
            widths.forEach((v, k) => (shoulders[k][j] = Math.round(v * 1000)));
          }
          for (const [top, cap, arm] of shoulders) {
            if (
              top < 192 ||
              top > 276 ||
              cap < 242 ||
              cap > 308 ||
              arm < 273 ||
              arm > 342 ||
              arm - top < 35 ||
              cap - top < 10
            )
              issues.push("shoulder profile out of range " + [top, cap, arm]);
          }
        }
        // A hand can look clear in front view while sitting too far forward
        // in profile. Measure in stage space, independently of camera orbit.
        function checkRelaxedHands(body) {
          const gloves = [new T.Box3(), new T.Box3()];
          for (let i = 0; i < pos.count; i++) {
            if (g.attributes._tailor.getY(i) < 0.5) continue;
            body.getVertexPosition(i, point).applyMatrix4(fromStage);
            gloves[Number(point.x < 0)].expandByPoint(point);
          }
          for (const box of gloves) {
            const center = box.getCenter(point);
            if (
              box.isEmpty() ||
              Math.abs(center.z) > 0.065 ||
              Math.abs(center.x) < 0.285 ||
              Math.abs(center.x) > 0.39 ||
              box.max.y - box.min.y < 0.15
            )
              issues.push("glove out of place in neutral");
          }
          if (!kit.stowedIndices) return;
          const start = g.index.count - kit.stowedIndices;
          for (const i of new Set(g.index.array.subarray(start))) {
            body.getVertexPosition(i, point).applyMatrix4(fromStage);
            if (gloves[1].distanceToPoint(point) < 0.008) {
              issues.push("relaxed glove too close to sidearm");
              break;
            }
          }
        }
        // The skin, lash strip and globe have different morph layouts.
        // Test the actual deformed vertices as well as the shared weights.
        function checkGaze(actor, name) {
          const find = (part) =>
            actor.skins.find((s) => s.material.name === part)?.mesh;
          const eye = find("Eyes");
          const value = (mesh, key) =>
            mesh?.morphTargetInfluences?.[mesh.morphTargetDictionary?.[key]];
          const up = value(eye, "GazeUp");
          const closed = value(eye, "Blink");
          if (
            name === "neutral" &&
            (value(eye, "GazeRight") !== 0 || up < 0 || closed > 0.1)
          )
            issues.push("glance captured in neutral");
          for (const part of ["Skin", "Eyelashes.001"]) {
            const mesh = find(part);
            const delta =
              mesh?.geometry.morphAttributes.position?.[
                mesh.morphTargetDictionary?.GazeUp
              ];
            let dy = 0;
            if (delta) {
              for (let i = 0; i < delta.count; ++i)
                dy = Math.max(dy, delta.getY(i) * unit);
            }
            if (dy < 0.0009 || dy > 0.0017)
              issues.push("missing or excessive lid travel on " + part);
            if (value(mesh, "GazeUp") !== up || value(mesh, "Blink") !== closed)
              issues.push(part + " out of sync in " + name);
          }
        }
        // Track the right pupil on the deformed eyeball in gun space.
        // Screen-space positions would change with the camera or FOV.
        const sight = {};
        const pupil = (actor) => {
          const eye = actor.skins.find((s) => s.material.name === "Eyes").mesh;
          const { position, uv } = eye.geometry.attributes;
          let id = -1,
            distance = Infinity;
          for (let i = 0; i < position.count; ++i) {
            if (position.getX(i) >= 0) continue;
            const r = Math.hypot(uv.getX(i) - 0.5, uv.getY(i) - 0.5);
            if (r < distance) {
              distance = r;
              id = i;
            }
          }
          const gun = actor.hands.children[0];
          const local = gun.worldToLocal(
            eye
              .getVertexPosition(id, new T.Vector3())
              .applyMatrix4(eye.matrixWorld),
          );
          return local.multiplyScalar(gun.scale.x * 1000);
        };
        // Use the fitted palm offsets as contact points. They move with
        // the removable object, independently of the rest of the rifle.
        const { reloadGrips, chargingGrips } =
          await import("/src/weapons/support-grips.js");
        function checkReload(actor) {
          const gun = actor.hands.children[0];
          const art = gun.name.slice(4);
          const hand = actor.root.getObjectByName("mixamorigLeftHand");
          const handle = suit === "gray";
          const part = gun.getObjectByName(
            handle
              ? "ChargingHandle"
              : suit === "flint"
                ? "Buckshot"
                : "Magazine",
          );
          const grip = handle ? chargingGrips[art] : reloadGrips[art];
          const target = new T.Vector3(...grip.offset).divideScalar(
            gun.scale.x,
          );
          if (!handle) target.applyQuaternion(part.quaternion);
          target.add(part.position);
          const actual = gun.worldToLocal(
            hand.getWorldPosition(new T.Vector3()),
          );
          const error = target.distanceTo(actual) * gun.scale.x * 1000;
          if (!part.visible || !(error < 2)) issues.push("lost " + part.name);

          // A good hold at a single time can hide a one-frame flip as the
          // support wrist goes around the scope. Sample both directions.
          const steps = suit === "flint" ? 280 : 180;
          const args = [...actor.args];
          const joints = [hand.parent, hand];
          const prev = joints.map(() => new T.Quaternion());
          const peak = [0, 0];
          const orientation = new T.Quaternion();
          for (let frame = 0; frame <= steps; ++frame) {
            args[11] = frame / steps;
            actor.animate(1 / 60, ...args);
            joints.forEach((joint, i) => {
              joint.getWorldQuaternion(orientation);
              if (frame)
                peak[i] = Math.max(peak[i], prev[i].angleTo(orientation));
              prev[i].copy(orientation);
            });
          }
          if (!(peak[0] < 0.49 && peak[1] < 0.36))
            issues.push("arm snapped in reload");
          return {
            contactMm: +error.toFixed(2),
            forearmDegrees: +T.MathUtils.radToDeg(peak[0]).toFixed(2),
            wristDegrees: +T.MathUtils.radToDeg(peak[1]).toFixed(2),
            samples: steps + 1,
          };
        }
        let reload;
        const flat = ["hold", "neutral", "aim", "raise", "reload", "pistol"];
        const travel = { Right: 0, Left: 0 };
        let plantedError = 0,
          kneeHeight = 0,
          deepest = 0,
          walkGap = 0,
          samples = 0;
        for (const name of [
          ...flat,
          "crouch",
          "kneel",
          "prone",
          "stride",
          "walk",
          "sprint",
        ]) {
          mark("pose", name);
          pose();
          const body = uniform();
          checkGaze(viewer.cur, name);
          const active = body.geometry;
          const expected =
            g.index.count - (name === "pistol" ? (kit.stowedIndices ?? 0) : 0);
          if (
            Math.min(active.index.count, active.drawRange.count) !== expected ||
            g.drawRange.count < g.index.count
          )
            issues.push("bad holster state " + name);
          const moving = name === "walk" || name === "sprint";
          const kneeDown =
            name === "kneel" || (name === "reload" && suit === "flux");
          const leftDown = kneeDown && name === "reload";
          if (
            kneeDown &&
            viewer.cur.animate.stance !== (leftDown ? "kneelLeft" : "kneel")
          )
            issues.push("missing kneeling pose " + name);
          const frames = kneeDown
            ? 121
            : moving
              ? 54
              : name === "raise"
                ? 217
                : 1;
          const previous = {};
          for (let frame = 0; frame < frames; ++frame) {
            if (frame) viewer.advance(1 / 60);
            turntable.updateMatrixWorld(true);
            if (name === "raise") {
              for (const side of ["Right", "Left"]) {
                const b = viewer.cur.root.getObjectByName(
                  "mixamorig" + side + "Arm",
                );
                const elbow = b.getObjectByName("mixamorig" + side + "ForeArm");
                const rotation = b.getWorldQuaternion(new T.Quaternion());
                const at = elbow.getWorldPosition(new T.Vector3());
                if (frame) {
                  const before = previous[side];
                  travel[side] = Math.max(
                    travel[side],
                    rotation.angleTo(before.rotation),
                  );
                  if (
                    at.distanceTo(before.at) > 0.065 &&
                    !issues.includes(side + " elbow jump")
                  )
                    issues.push(side + " elbow jump");
                }
                previous[side] = { rotation, at };
              }
            }
            if (name === "aim" || name === "kneel" || name === "prone") {
              const { x, y, z } = pupil(viewer.cur);
              sight[name] = [x, y, z].map(Math.round);
              if (!(Math.abs(x) < 10 && y > 85 && y < 210 && z > 135))
                issues.push("eye off sight line in " + name);
              if (suit === "vale" && (Math.abs(y - 100) > 6 || z < 300))
                issues.push("scope alignment in " + name);
              if (name === "kneel" && Math.abs(y - sight.aim[1]) > 5)
                issues.push("eye height changed on kneeling");
            }
            if (name === "neutral") {
              checkShoulders(body);
              checkRelaxedHands(body);
            }
            let support = Infinity;
            for (let leg = 0; leg < 2; ++leg) {
              let min = Infinity,
                heel = Infinity,
                ball = Infinity;
              for (const i of feet[leg]) {
                const y = height(body, i);
                min = Math.min(min, y);
                const z = pos.getZ(i) * unit;
                if (z < -0.07) heel = Math.min(heel, y);
                if (z > 0.055) ball = Math.min(ball, y);
              }
              deepest = Math.min(deepest, min);
              support = Math.min(support, min);
              if (
                (flat.includes(name) && !kneeDown) ||
                (leg === Number(leftDown) && (name === "crouch" || kneeDown))
              ) {
                plantedError = Math.max(
                  plantedError,
                  Math.abs(heel),
                  Math.abs(ball),
                );
              } else if (!moving && name !== "stride")
                plantedError = Math.max(plantedError, Math.abs(min));
            }
            if (name === "walk" || name === "stride")
              walkGap = Math.max(walkGap, support);
            if (kneeDown) {
              const y = Math.min(
                ...knee[Number(!leftDown)].map((i) => height(body, i)),
              );
              if (Math.abs(y) > Math.abs(kneeHeight)) kneeHeight = y;
            }
            ++samples;
          }
          if (name === "reload") reload = checkReload(viewer.cur);
          // Compile all material paths, including the slung primary.
          if (["hold", "kneel", "pistol"].includes(name))
            renderer.render(scene, camera);
        }
        // Exercise live equips on the same actor too. The viewer keeps a
        // separate actor per pose family, which could mask stale draw ranges.
        const { viewAssets, weaponProp } = viewer;
        const { roster } = await import("/src/game/loadouts.js");
        const loadout = roster[suit === "gray" ? 1 : index];
        const activeActor = viewer.cur;
        const peer = viewer
          .actorFor(index, true)
          .skins.find((s) => s.material.name === "operator").mesh;
        const primary = activeActor.hands.children.find(
          (o) => o.name === "Gun_" + loadout.art,
        );
        const pistol = weaponProp(loadout.secondary.art);
        const swap = (old, next, art) => {
          activeActor.hands.remove(old);
          activeActor.hands.add(next);
          activeActor.animate.equip(viewAssets(art).rig, next);
          activeActor.animate(1 / 60, ...activeActor.args);
          const live = uniform().geometry;
          const expected =
            g.index.count - (next === pistol ? (kit.stowedIndices ?? 0) : 0);
          if (
            Math.min(live.drawRange.count, live.index.count) !== expected ||
            peer.geometry !== g ||
            peer.geometry.drawRange.count < g.index.count
          )
            issues.push(
              "equip affected a second actor or left a stale holster",
            );
        };
        swap(primary, pistol, loadout.secondary.art);
        swap(pistol, primary, loadout.art);
        if (uniform().geometry !== g)
          issues.push("stowed mesh was not restored");
        // In the match even code zero has the factory holographic on
        // both rifles. Check the real equip path and the measured eye
        // position against the optical axis of each installation.
        {
          const { remoteKit } = await import("/src/characters/actor-gear.js");
          const { choices } = await import("/src/game/attachments.js");
          const { opticY } = await import("/src/weapons/weapon-motion.js");
          const remote = {
            animate: activeActor.animate,
            body: activeActor.hands,
          };
          const sights = choices(loadout, 2).map((p) => p.icon);
          activeActor.hands.remove(primary);
          for (const step of [0, 1, 2, 0]) {
            remoteKit(remote, loadout.art, 9 * step);
            const installed = remote.prop.children.filter((o) =>
              sights.includes(o.name),
            );
            const expected =
              step || sights[0] === "holo" ? sights[step] : undefined;
            if (installed.length > 1 || installed[0]?.name !== expected)
              issues.push("stale or missing field sight " + sights[step]);
            activeActor.animate.stance = "aim";
            activeActor.animate(0);
            for (let t = 0; t < 40; t++) activeActor.animate(1 / 60);
            turntable.updateMatrixWorld(true);
            const { x, y } = pupil(activeActor);
            const line =
              remote.prop.scale.x *
              1000 *
              (loadout.scoped ? opticY : remote.parts.axis);
            sight["field-" + sights[step]] = [
              Math.round(x),
              Math.round(y - line),
            ];
            if (!(Math.abs(x) < 10 && Math.abs(y - line) < 14))
              issues.push("field sight alignment " + sights[step]);
          }
          if (sights[0] === "holo") {
            // Different actors can share the expensive hardware buffers,
            // but each gun needs its own mount and attachment state.
            // A pooled bot spawns with the rifle already attached.
            // There is no equipment change to initialize its mount.
            const prop = weaponProp(loadout.art);
            const other = {
              prop,
              body: new T.Group(),
              animate: { equip() {} },
            };
            other.body.add(prop);
            remoteKit(other, loadout.art, 0);
            remoteKit(other, loadout.art, 0);
            if (
              other.prop !== prop ||
              prop.children.filter((o) => o.name === "holo").length !== 1 ||
              prop.userData.sightAxis !== other.parts.axis
            )
              issues.push("factory sight on a pooled actor");
            const sightMesh = (prop) =>
              prop.getObjectByName("HoloGeometry")?.getObjectByProperty("isMesh", true);
            const frame = sightMesh(remote.prop);
            const duplicate = sightMesh(other.prop);
            if (
              !frame ||
              !duplicate ||
              frame === duplicate ||
              frame.geometry !== duplicate.geometry
            )
              issues.push("factory holographic geometry or mount ownership");
            remoteKit(other, loadout.art, 9);
            if (
              other.prop.getObjectByName("holo") ||
              !remote.prop.getObjectByName("holo")
            )
              issues.push("changing sights affected a second actor");
          }
          activeActor.hands.remove(remote.prop);
          activeActor.hands.add(primary);
          activeActor.animate.equip(viewAssets(loadout.art).rig, primary);
          pose();
        }
        window.previousDetail = {
          retired,
          actors: [
            activeActor,
            viewer.actorFor(index, true),
            viewer.actorFor(index, false, true),
          ],
        };
        if (!(plantedError < 1)) issues.push("planted sole");
        if (!(Math.abs(kneeHeight) < 0.5)) issues.push("rear knee");
        if (!(deepest > -1)) issues.push("tread penetrates floor");
        if (!(walkGap < 1)) issues.push("both feet airborne during walk");
        for (const [side, delta] of Object.entries(travel)) {
          if (!(delta > 0.01 && delta < 0.32))
            issues.push(side + " upper arm stalled or snapped");
        }
        const mm = (v) => Number(v.toFixed(3));
        return {
          samples,
          shoulders,
          reload,
          sight,
          armStepDegrees: Object.values(travel).map((r) =>
            mm(T.MathUtils.radToDeg(r)),
          ),
          planted: mm(plantedError),
          rearKnee: mm(kneeHeight),
          lowest: mm(deepest),
          walkGap: mm(walkGap),
          issues,
        };
      },
      { suit, index },
    );
    console.log(suit, "contacts (mm)", check);
    if (check.issues.length) errors.push(suit + " " + check.issues.join(", "));
  }
  // A fast A → B → A switch should keep the selected high resolution set.
  const last = await page.evaluate(() => {
    const initial = viewer.state.op;
    viewer.pick((initial + 2) % 5);
    viewer.pick((initial + 1) % 5);
    viewer.pick(initial);
    return initial;
  });
  await page.waitForLoadState("networkidle");
  const live = await page.evaluate(() => [
    viewer.state.op,
    viewer.fine.op,
    [...window.previousDetail.retired.values()].every((count) => count === 0),
  ]);
  assert.deepEqual(live, [last, last, true]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

// The load-bearing knee switches sides for Flux's reload. Capture the
// vertical rows of the actual skin matrices as a function of pivot height.
// The packer applies them to each suit's own pad geometry and weights.
async function recordKnees(page) {
  const rows = await page.evaluate(() => {
    const { T, mark, pose, turntable } = viewer;
    viewer.pick(1);
    const result = {};
    for (const [view, side, field] of [
      ["kneel", "Right", "kneeHeight"],
      ["reload", "Left", "leftKneeHeight"],
    ]) {
      mark("pose", view);
      pose();
      const mesh = viewer.cur.skins.find(
        (s) => s.material.name === "operator",
      ).mesh;
      const kit = mesh.geometry.userData;
      const { bones, boneInverses } = mesh.skeleton;
      const indices = ["Leg", "UpLeg", "_Knee_Pads"].map((suffix) =>
        bones.findIndex((b) =>
          b.name.replace(/_0\d+$/, "").endsWith(side + suffix),
        ),
      );
      const saved = kit[field];
      result[side] = [];
      for (const height of [0.077, 0.088, 0.099, 0.11, 0.121, 0.132]) {
        kit[field] = height;
        pose();
        turntable.updateMatrixWorld(true);
        const row = indices.map((j) => {
          const m = new T.Matrix4()
            .multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse)
            .multiply(bones[j].matrixWorld)
            .multiply(boneInverses[j])
            .multiply(mesh.bindMatrix);
          const unit = 0.9144043768259592e-6;
          return [1, 5, 9].map((k) => +(m.elements[k] / unit).toFixed(7));
        });
        result[side].push([height, ...row]);
      }
      kit[field] = saved;
    }
    return result;
  });
  const { writeFile } = await import("node:fs/promises");
  await writeFile(
    new URL("knee-poses.json", import.meta.url),
    JSON.stringify(rows, null, 2) + "\n",
  );
}
