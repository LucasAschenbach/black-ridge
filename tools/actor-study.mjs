// Fixed third-person takes. Injected by animation-study.mjs in the test
// browser only. The actor keeps the same skin, sun, culling and reflections.
export function actorTools() {
  const { smoothstep } = T.MathUtils;
  // Sample the deformed surface as well as the joints. In particular a
  // kneepad can be under the yard even when both ankles look correct.
  window.groundCheck = (subject) => {
    const f = pool[subject],
      root = f.root;
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    f.body.visible = root.visible = true;
    remoteKit(f, subject ? "shotgun" : "vss");
    const sections = [];
    root.traverse((m) => {
      if (!m.isSkinnedMesh) return;
      const { skinIndex } = m.geometry.attributes;
      const names = m.skeleton.bones.map((b) => {
        const n = b.name;
        if (/Hand/.test(n)) return n.includes("Left") ? "hand" : "trigger";
        if (/Leg/.test(n)) return n.includes("Left") ? "left" : "right";
        if (/Arm/.test(n)) return "elbow";
        if (/Foot|Toe/.test(n)) return "foot";
        return "gear";
      });
      const ids = Array.from(
        { length: skinIndex.count },
        (_, i) => names[skinIndex.getX(i)],
      );
      sections.push([m, ids]);
    });
    const v = new T.Vector3(),
      out = [];
    f.animate(0);
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      f.animate(1 / 45, 0, 0, 0, false, 0, 0, false, 0, 0, 1, t);
      root.updateMatrixWorld(true);
      const heights = {};
      for (const [mesh, ids] of sections)
        for (let j = 0; j < ids.length; j++) {
          mesh.getVertexPosition(j, v).applyMatrix4(mesh.matrixWorld);
          const part = ids[j];
          heights[part] = Math.min(
            heights[part] ?? Infinity,
            Math.round(v.y * 1000),
          );
        }
      out.push({ t, ...heights });
    }
    return out;
  };
  // Check real boot vertices, not only joint heights. Both source models
  // have different sole thicknesses and slightly different ankle weights.
  window.checkFeet = (subject) => {
    const f = pool[subject],
      root = f.root;
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    f.body.visible = root.visible = true;
    remoteKit(f, subject ? "shotgun" : "vss");
    const at = (s, part) => root.getObjectByName("mixamorig" + s + part);
    const vec = new T.Vector3(),
      a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3();
    const sides = ["Left", "Right"].map((side) => {
      const verts = [];
      root.traverse((mesh) => {
        if (!mesh.isSkinnedMesh) return;
        const { skinIndex, skinWeight } = mesh.geometry.attributes;
        const mask = mesh.skeleton.bones.map(
          (bone) =>
            bone.name.startsWith("mixamorig" + side + "Toe") ||
            bone === at(side, "Foot"),
        );
        for (let i = 0; i < skinWeight.count; i++) {
          if (mask[skinIndex.getX(i)] && skinWeight.getX(i) > 0.25)
            verts.push([mesh, i]);
        }
      });
      if (!verts.length) throw Error("No boot vertices");
      return {
        foot: at(side, "Foot"),
        knee: at(side, "Leg"),
        hip: at(side, "UpLeg"),
        elbow: at(side, "ForeArm"),
        verts,
      };
    });
    const data = {};
    for (const [name, forward, side, bend, prone] of [
      ["stand", 0, 0, 0, 0],
      ["kneel", 0, 0, 1, 0],
      ["prone", 0, 0, 1, 1],
      ["walk", 1.82, 0, 0, 0],
      ["run", 6.4, 0, 0, 0],
      ["low", 1.9, 0, 1, 0],
      ["strafe", 0, 2.4, 0, 0],
      ["crawl", 0.94, 0, 1, 1],
      ["rise", 0, 0, 1, -1],
    ]) {
      f.animate(0);
      const samples = [];
      for (let j = -16; j <= 40; j++) {
        const s = Math.max(0, j / 40);
        const p = prone === -1 ? 1 - smoothstep(s, 0.04, 0.89) : prone;
        const crouch = prone === -1 ? 1 - smoothstep(s, 0.03, 0.992) : bend;
        f.animate(
          1 / 30,
          Math.hypot(forward, side),
          side,
          0,
          false,
          forward,
          0,
          false,
          0,
          0,
          crouch,
          p,
        );
        if (j < 0) continue;
        root.updateMatrixWorld(true);
        samples.push(
          sides.map(({ foot, knee, hip, elbow, verts }) => {
            let sole = 1;
            for (const [mesh, i] of verts) {
              mesh.getVertexPosition(i, vec).applyMatrix4(mesh.matrixWorld);
              sole = Math.min(sole, vec.y);
            }
            a.setFromMatrixPosition(hip.matrixWorld);
            b.setFromMatrixPosition(knee.matrixWorld);
            c.setFromMatrixPosition(foot.matrixWorld);
            const height = c.y;
            const position = c.clone();
            c.sub(a).normalize();
            b.sub(a);
            const kneeForward = b.addScaledVector(c, -b.dot(c)).z;
            return {
              sole,
              kneeForward,
              elbow: elbow.matrixWorld.elements[13],
              height,
              x: position.x,
              z: position.z,
            };
          }),
        );
      }
      const feet = samples.flat();
      const bounds = (arr) =>
        [Math.min(...arr), Math.max(...arr)].map((x) => Math.round(x * 1000));
      const slips = [];
      if (side || forward)
        for (let i = 1; i < samples.length; i++) {
          for (const [k, boot] of samples[i].entries()) {
            const prev = samples[i - 1][k];
            if (prev.sole < 0.03 && boot.sole < 0.03) {
              slips.push(
                Math.hypot(
                  boot.x - prev.x + side / 30,
                  boot.z - prev.z + forward / 30,
                ),
              );
            }
          }
        }
      data[name] = {
        ground: bounds(samples.map(([l, r]) => Math.min(l.sole, r.sole))),
        separation: bounds(samples.map(([l, r]) => l.x - r.x)),
        knee: bounds(feet.map((b) => b.kneeForward)),
        elbow: bounds(feet.map((b) => b.elbow)),
        slip: slips.length
          ? Math.round((slips.reduce((a, b) => a + b) / slips.length) * 1000)
          : null,
      };
    }
    return data;
  };
  window.stageTake = ({
    kit,
    subject = kit % 2,
    x = 0,
    z = 5,
    heading = 0,
    az = 1.28,
    low = 0,
    prone = 0,
    speed = 0,
    side = 0,
    pitch = 0,
    patrol = false,
    loading = 0,
    shot = 1,
    distance = 3.63,
    stare = 1.03,
    height = 1.09,
    dt = 1 / 60,
    time = 0,
    reset = true,
    reloadMotion,
    inspect,
    slideOpen,
    leadIn = 0,
  }) => {
    const f = pool[subject];
    if (reset) {
      $("hud").style.display = "none";
      cast.visible = true;
      for (const other of pool)
        other.root.visible = other.shadow.visible = false;
      f.root.visible = f.shadow.visible = f.body.visible = true;
      f.spark.clear();
      remoteKit(f, kits[kit].art);
    }
    f.root.position.set(x, 0, z);
    f.root.rotation.set(0, heading, 0);
    const step = (h) =>
      f.animate(
        h,
        Math.hypot(speed, side),
        side,
        0,
        false,
        speed,
        0,
        patrol,
        0,
        pitch,
        low,
        prone,
        loading,
        shot,
        reloadMotion,
        inspect,
        slideOpen,
      );
    if (reset) {
      step(0);
      for (let j = 0; j < 20 + 60 * leadIn; j++) step(1 / 60);
    }
    step(dt);
    if (shot === 0) f.spark.trigger();
    else f.spark.tick(dt);
    f.shadow.position.set(x, hallAt(x, z) ? 0.031 : 0, z);
    const eye = camera;
    eye.position.set(
      x + Math.sin(az) * distance,
      height,
      z + Math.cos(az) * distance,
    );
    eye.lookAt(x, stare, z);
    eye.fov = 34;
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    animateAir(time);
    reflections.waterTime.value = time;
    world.updateMatrixWorld();
    refreshSun();
    reflect(eye, true, cull);
    cull.begin(eye);
    drawScene(world, eye, time, true, 0, dt);
    cull.end();
    return renderer.getContext().getError();
  };
  let examine;
  window.actorFrame = (scene, i, time, dt) => {
    const {
      name,
      kit,
      shots,
      loadAt,
      point: [x, z],
      reloadMotion,
    } = scene;
    const t = i * dt,
      held = kits[kit];
    let shot = 1;
    for (const at of shots) {
      const age = (i - Math.round(at / dt)) * dt;
      if (age >= 0) shot = Math.min(shot, age);
    }
    const duration = reloadDuration(held, reloadMotion?.shells);
    const progress = (s) =>
      s >= loadAt && s < loadAt + duration ? (s - loadAt) / duration : 0;
    const loading = progress(t);
    const state = {
      kit,
      subject: kit,
      x,
      z,
      time,
      dt,
      shot,
      loading,
      reset: i === 0,
      reloadMotion,
    };
    if (name === "collar") {
      if (i === 0)
        examine = performanceFor(held, (event, gain) =>
          sounds.handling(held, event, 0, gain * 0.67),
        );
      if (i === Math.round(0.27 / dt)) examine.inspect();
      state.inspect = examine.update(
        dt,
        0,
        false,
        held.mag,
        held.mag,
        0,
        1,
        false,
      ).inspect;
      state.heading = 2.2;
      const move = smoothstep(t, -1, scene.length + 0.78);
      state.az = state.heading + 0.15 + 1.5 * move;
      state.height = 1.39 + 0.29 * move;
      state.stare = 1.415 + 0.015 * move;
      state.distance = 2.1 - 0.48 * move;
    } else if (name === "watch") {
      state.patrol = true;
      state.heading = 2.12;
      state.leadIn = 4;
      const move = smoothstep(t, -0.8, scene.length + 0.6);
      state.az = state.heading + 0.23 - 0.81 * move;
      state.stare = 1.49 + 0.16 * move;
      state.height = 1.45 + 0.18 * move;
      state.distance = 1.73 - 0.86 * move;
      if (i === Math.round(0.64 / dt))
        sounds.handling(held, "easeGrip", 0, 0.5);
      if (i === Math.round(2.94 / dt)) sounds.handling(held, "stow", 0, 0.28);
    } else if (name === "approach") {
      const walk = (s) =>
        1.5 * Math.min(s, 1.56) +
        0.28 * (1 - Math.exp(-Math.max(0, s - 1.56) * 5.35));
      const arrive = smoothstep(t, 1.43, 2.1);
      state.z += walk(t);
      state.speed = (walk(t + dt) - walk(t)) / dt;
      state.az = 0.63 + 0.83 * smoothstep(t, 0, 4.2);
      state.low = arrive;
      state.prone = smoothstep(t, 2.74, 3.54);
      state.distance = 3.63 - 0.48 * arrive - 0.61 * state.prone;
      state.stare = 0.987 - 0.295 * arrive - 0.39 * state.prone;
      state.height = 1.32 - 0.62 * arrive - 0.427 * state.prone;
      for (const at of [0.12, 0.51, 0.89, 1.31, 1.69])
        if (i === Math.round(at / dt)) sounds.step(0.55, state, 0.2);
      for (const at of [1.71, 2.92, 3.37])
        if (i === Math.round(at / dt)) sounds.handling(held, "stow", 0, 0.43);
    } else if (name === "breach") {
      state.az = 0.52 + 1.12 * smoothstep(t, 0.12, scene.length);
      state.stare = 1.29;
      state.height = 1.5 - 0.42 * smoothstep(t, 0.6, 3.7);
      state.distance = 2.45 - 0.43 * smoothstep(t, 0, scene.length);
    } else {
      state.az = -0.45 - 1.14 * smoothstep(t, 0, scene.length);
      state.stare = 1.32;
      state.height = 1.48;
      state.distance = 2.12;
    }
    if (shot === 0) sounds.other(state.distance, true, kit, 0.04, held);
    if (loading)
      reloadCues(
        held,
        progress(t - dt),
        loading,
        reloadMotion.shells,
        reloadMotion.chamber,
        (event, gain) =>
          sounds.nearbyHandling(
            held,
            event,
            { distance: state.distance, clear: true, pan: 0 },
            gain,
          ),
      );
    return [held.mag, window.stageTake(state)];
  };
}
