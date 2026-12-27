// Injected into the development build by animation-study.mjs. Measure
// actual projected contact points and read the framebuffer, including
// depth testing, lens occlusion, and the final postprocessing pass.
import assert from "node:assert/strict";
export function sightProbe() {
  const size = new T.Vector2();
  const volts = new Uint8Array(4 * 7 * 7);
  const point = new T.Vector3();
  // Front blade and rear notch/peep in receiver space, measured on the
  // original GLBs. The handgun posts sit below the white HUD cue.
  const posts = {
    scarl: [
      [0.2651, -0.51],
      [0.2652, 0.227],
    ],
    mp5a5: [
      [0.2491, -0.585],
      [0.246, 0.101],
    ],
    shotgun: [
      [0.21, -0.842],
      [0.214, 0.343],
    ],
    kestrel: [
      [0.13794, -0.169],
      [0.14123, 0.141],
    ],
    onyx: [
      [0.13072, -0.198],
      [0.13569, 0.13],
    ],
  };
  let stations;
  window.sightKit = (kit, choice) => {
    const k = window.holdKit(kit);
    cast.visible = false;
    weapon = fitKit(k, choice * 9);
    model.fit(choice * 9);
    stations = null;
    if (!choice && posts[k.art]) {
      const rig = viewAssets(k.art).rig;
      const gun = rig.getObjectByName("MuzzleSocket").parent;
      const part = k.sidearm ? gun.getObjectByName("ChargingHandle") : gun;
      const rest = weaponProp(k.art).getObjectByName(part.name);
      stations = posts[k.art].map(([y, z]) => {
        const local = new T.Vector3(0, y, z);
        if (k.sidearm) local.sub(rest.position);
        // Project the unmodified factory sight picture through the view
        // camera, independently of the current motion and slide travel.
        const offset =
          k.art === "scarl"
            ? (y - 0.2656) / (0.487 - z)
            : k.art === "mp5a5"
              ? (y - 0.25) / (0.469 - z)
              : k.sidearm
                ? (y - 0.16) / (0.647 - z)
                : (0.78 * y - 0.171) / (0.903 - 0.78 * z);
        return { part, local, offset };
      });
    }
    motion.reset(0, 19);
    pos.set(0, 1.65, 19);
    yaw = lastYaw = 0;
    pitch = -0.025;
    ammo = k.mag;
    aim = true;
    fire = false;
    zoom = 1;
    kick = recovery = loading = cool = queuedShot = swapTime = 0;
    $("hud").style.display = "none";
    return k.art;
  };
  window.sightFrame = (frames = 1, dx = 0, dy = 0, fireOnce = false) => {
    if (fireOnce) queuedShot = 0.095;
    for (let i = 0; i < frames; i++) {
      yaw += dx;
      pitch += dy;
      frame(last + 1000 / 60);
    }
    const { x: w, y: h } = renderer.getDrawingBufferSize(size);
    const gl = renderer.getContext();
    const scope = model.scope;
    const sample = (x, y) => {
      gl.readPixels(
        Math.floor(x) - 3,
        Math.floor(y) - 3,
        7,
        7,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        volts,
      );
      let red = 0;
      for (let i = 0; i < volts.length; i += 4)
        red = Math.max(red, volts[i] - volts[i + 1]);
      return red;
    };
    const red = sample(w * (scope?.aim.x ?? 0.5), h * (scope?.aim.y ?? 0.5));
    // Distances from the authored zero in fractions of viewport height.
    const delta = (offset = 0) => {
      point.project(view);
      return (
        Math.hypot(
          point.x * view.aspect,
          point.y - offset * view.projectionMatrix.elements[5],
        ) * 0.5
      );
    };
    const center = (mesh) => {
      mesh.geometry.computeBoundingBox();
      mesh.geometry.boundingBox.getCenter(point).applyMatrix4(mesh.matrixWorld);
      return delta();
    };
    const [front, rear] = (stations ?? []).map(({ part, local, offset }) => {
      point.copy(local).applyMatrix4(part.matrixWorld);
      return delta(offset);
    });
    let combiner, ring;
    hands.traverseVisible((o) => {
      if (o.name === "HoloOptic") {
        // Sample midway between ticks. A plain red dot can't pass.
        const d =
          (0.01897 * h * view.projectionMatrix.elements[5]) / Math.sqrt(8);
        ring = Math.min(
          ...[-d, d].flatMap((x) =>
            [-d, d].map((y) => sample(w / 2 + x, h / 2 + y)),
          ),
        );
      }
      if (o.material?.name === "Combiner") combiner = center(o);
    });
    return {
      front,
      rear,
      combiner,
      ring,
      cue: !$("focusDot").hidden,
      red,
      bell: scope?.bell.toArray(),
      ammo,
      zero:
        scope &&
        Math.hypot((scope.aim.x - 0.5) * view.aspect, scope.aim.y - 0.5),
      zoom,
      error: gl.getError(),
    };
  };
}

export async function sightStudy(page, save) {
  const rows = [];
  for (const kit of [2, 0, 1, 3, 4, 5])
    for (const part of [0, 1, 2]) {
      const art = await page.evaluate(
        (args) => window.sightKit(...args),
        [kit, part],
      );
      const id = art + "-" + part;
      const see = async (label, ...args) => {
        const state = await page.evaluate((a) => window.sightFrame(...a), args);
        assert.equal(state.error, 0, id);
        if (label) await save(id + "-" + label);
        return state;
      };
      // Changing station teleports the test camera. Seed its previous
      // transform before measuring the stationary view.
      const still = await see("rest", 3);
      assert.equal(still.cue, !part && kit >= 3, id + " iron cue");
      if (part === 1 && (kit === 0 || kit === 1))
        assert.ok(still.ring > 35, id + " missing holographic ring");
      const sweep = await see("turn", 6, -0.027, 0.007);
      const kick = await see("kick", 2, 0, 0, true);
      const row = {
        id,
        red: still.red,
        panRed: sweep.red,
        front: still.front,
        tip: sweep.front,
        rear: still.rear,
        stock: sweep.rear,
        window: still.combiner,
        travel: sweep.combiner,
        zero: sweep.zero,
        diameter: still.bell?.[2] * 2 || undefined,
      };
      rows.push(row);
      assert.equal(kick.ammo, still.ammo - 1, id);
      const settled = await see("recovered", 32);
      assert.ok(settled.zoom > 0.995, id);
      assert.ok(
        (settled.front ?? settled.combiner ?? settled.zero) < 0.003,
        id,
      );
    }
  console.table(
    rows.map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [
          k,
          typeof v === "number" ? +v.toFixed(5) : v,
        ]),
      ),
    ),
  );
  for (const r of rows) {
    if (r.front != null) {
      assert.ok(r.front < 0.001 && r.rear < 0.002, r.id);
      assert.ok(r.tip < 0.003 && r.stock > 0.007 && r.stock < 0.03, r.id);
    } else {
      assert.ok(r.red > 35 && r.panRed > 35, r.id + " reticle missing");
      if (r.diameter) {
        assert.ok(r.diameter > 0.56 && r.diameter < 0.61, r.id);
        assert.ok(r.zero < 0.006, r.id);
      } else {
        assert.ok(r.window < 0.003 && r.travel > 0.003, r.id);
      }
    }
  }
}

// Short first-person passes, with a fast lateral sweep, brief hold, shot
// and recovery. Each turn is [start, seconds, yaw change, pitch change].
export const sightTakes = [
  {
    name: "marksman",
    kit: 2,
    point: [0, 19, 0.062, -0.026],
    length: 4.7,
    remaining: 11,
    events: [
      [0.54, "aim"],
      [2.62, "shoot"],
      [4.18, "lower"],
    ],
    turns: [
      [0.12, 0.52, -0.055, 0.019],
      [1.28, 0.25, -0.148, 0.019],
      [1.96, 0.21, 0.169, -0.027],
      [3.29, 0.43, -0.103, 0.019],
    ],
  },
  {
    name: "aperture",
    kit: 3,
    point: [-3.59, 16.3, 1.31, -0.012],
    length: 3.18,
    remaining: 5,
    events: [
      [0.34, "aim"],
      [1.93, "shoot"],
      [2.89, "lower"],
    ],
    turns: [
      [0.04, 0.55, 0.162, -0.021],
      [0.89, 0.34, -0.324, 0.045],
      [1.34, 0.24, 0.192, -0.052],
    ],
  },
  {
    name: "iron-rifle",
    kit: 0,
    point: [-1.85, 20.8, -0.47, 0.025],
    length: 3.4,
    remaining: 24,
    events: [
      [0.38, "aim"],
      [1.23, "burst"],
      [1.61, "stop"],
      [2.23, "burst"],
      [2.39, "stop"],
      [2.93, "lower"],
    ],
    turns: [
      [0.06, 0.47, -0.218, -0.044],
      [0.72, 0.32, 0.282, 0.045],
      [1.7, 0.32, 0.208, -0.041],
      [2.67, 0.43, -0.295, 0.038],
    ],
  },
  {
    name: "prism",
    kit: 1,
    optic: 2,
    point: [13.8, -2.1, 0.31, 0.06],
    length: 2.7,
    remaining: 31,
    events: [
      [0.25, "aim"],
      [1.34, "burst"],
      [1.64, "stop"],
      [2.29, "lower"],
    ],
    turns: [
      [0, 0.49, -0.139, -0.04],
      [0.77, 0.27, 0.25, -0.039],
      [1.83, 0.24, -0.125, 0.02],
    ],
  },
  {
    name: "reflex",
    kit: 4,
    optic: 1,
    point: [2.74, 5.84, -0.565, 0.045],
    length: 2.55,
    remaining: 13,
    events: [
      [0.28, "aim"],
      [1.16, "shoot"],
      [1.6, "shoot"],
      [2.21, "lower"],
    ],
    turns: [
      [0.08, 0.38, 0.213, -0.048],
      [0.68, 0.22, -0.235, 0.035],
      [1.82, 0.33, 0.13, -0.023],
    ],
  },
  {
    name: "notch",
    kit: 5,
    point: [-7.8, 11.31, 2.78, 0.061],
    length: 2.85,
    remaining: 6,
    events: [
      [0.31, "aim"],
      [1.39, "shoot"],
      [1.97, "shoot"],
      [2.45, "lower"],
    ],
    turns: [
      [0, 0.51, 0.147, -0.046],
      [0.86, 0.31, -0.297, -0.017],
      [2.22, 0.42, 0.134, 0.025],
    ],
  },
];
