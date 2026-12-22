// Camera and blocking for the lighting regression reel. These only set
// controls on the real game in the Playwright page. Angles are in radians.
export const sectorTakes = [
  {
    name: "freight",
    kit: 0,
    point: [-13.27, 8.75, -0.175, 0.135],
    end: [-12.78, 6.17, -0.057, 0.011],
    length: 4.15,
    actors: [
      {
        start: [-12.98, -0.52],
        speed: 1.21,
        heading: 0.067,
        stop: 3.26,
        kit: 0,
        shots: [0.96, 1.08, 1.2, 2.4, 2.52, 2.64],
        down: 3.11,
      },
    ],
    events: [],
  },
  {
    name: "reverse",
    kit: 0,
    point: [-12.5, -1.84, 3.073, 0.161],
    end: [-12.25, 0.601, 3.238, 0.01],
    length: 3.8,
    actors: [
      {
        start: [-12.1, 7.36],
        speed: 1.32,
        heading: 3.264,
        stop: 2.44,
        kit: 0,
        shots: [1.66, 1.785, 1.9],
      },
    ],
    events: [],
  },
  {
    name: "dispatch",
    kit: 0,
    point: [5.37, -2.36, 0.74, 0.121],
    end: [3.8, -4.94, 0.668, 0.021],
    length: 4.12,
    actors: [
      {
        start: [-2.95, -8.59],
        heading: 1.38,
        speed: 1.33,
        stop: 2.48,
        kit: 0,
        shots: [1.66, 1.79, 1.91],
      },
    ],
    events: [],
  },
  {
    name: "apron",
    kit: 3,
    point: [-2.37, 1.08, -1.881, 0.161],
    end: [0.287, 3.54, -2.16, -0.052],
    length: 4.62,
    events: [],
  },
  {
    name: "canopy",
    kit: 3,
    point: [-29.973, -9.097, 0.467, 0.15],
    end: [-31.36, -11.44, 0.55, 0.254],
    length: 4.27,
    events: [],
  },
  {
    name: "sector",
    kit: 0,
    point: [-3.41, 21.57, -0.618, 0.183],
    end: [-0.73, 18.49, -0.257, 0.101],
    length: 3.64,
    events: [],
  },
  {
    name: "field-kit",
    kit: 4,
    point: [-2.42, 17.92, -0.451, 0.083],
    end: [-0.76, 15.77, -0.124, -0.023],
    length: 6.46,
    bank: 4.74,
    events: [
      [0.41, "kit"],
      [1.32, "Digit1"],
      [2.28, "Digit2"],
      [3.04, "Digit3"],
      [3.86, "kit"],
      [4.32, "aim"],
      [6.03, "lower"],
    ],
  },
  {
    name: "shade",
    kit: 2,
    point: [18.09, -14.33, 2.304, -0.243],
    end: [13.35, -13.27, 2.91, 0.044],
    length: 6.42,
    events: [
      [3.41, "shoot"],
      [3.91, "reload"],
    ],
  },
  {
    name: "intake",
    kit: 3,
    point: [10.38, -5.88, 0.124, 0.18],
    end: [13.41, -5.1, 0.838, 0.079],
    length: 3.75,
    events: [],
  },
  {
    name: "steam",
    kit: 3,
    point: [15.68, -4.76, -0.985, 0.075],
    end: [15.93, -2.54, -1.647, 0.225],
    length: 3.31,
    events: [],
  },
  {
    name: "return",
    kit: 3,
    point: [14.242, -1.48, -0.237, 0.103],
    end: [14.99, -1.147, 0.247, -0.033],
    length: 6.11,
    actors: [
      {
        start: [13.07, -11.8],
        speed: 1.41,
        heading: 0.175,
        stop: 3.76,
        kit: 2,
        shots: [1.68, 2.39, 3.22],
        down: 3.61,
      },
      {
        start: [18.93, -8.94],
        speed: 0.826,
        heading: -0.4,
        stop: 2.9,
        kit: 0,
        shots: [0.95, 1.06, 1.17, 2.86, 2.98],
      },
    ],
    events: [
      [3.26, "shoot"],
      [3.86, "reload"],
    ],
  },
];

// Show the live counter for the two reload takes. The other cameras
// isolate the footfalls, shaded air, actor highlights and outdoor decay.
export const contactTakes = [
  {
    name: "six-shells",
    kit: 3,
    point: [0, 19, 0.587, 0.018],
    end: [0, 19, 0.525, 0.083],
    clip: 0,
    hud: true,
    length: 3.4,
    events: [[0.39, "reload"]],
  },
  {
    name: "interrupt",
    kit: 3,
    point: [15.03, -2.04, -1.02, -0.146],
    end: [15.46, -2.21, -1.54, -0.163],
    clip: 2,
    hud: true,
    length: 2.85,
    events: [
      [0.25, "shoot"],
      [1, "reload"],
      [1.859, "tap"],
    ],
    remaining: 2,
  },
  {
    name: "puddles",
    kit: 0,
    point: [0.18, 12.91, -1.02, -0.158],
    end: [0.86, 2.19, 0.4, 0.037],
    length: 4.25,
    events: [],
  },
  {
    name: "crossfire",
    kit: 1,
    point: [-13.48, 7.72, -0.096, -0.029],
    end: [-13.74, 5.84, -0.071, -0.056],
    actors: [
      {
        start: [-13.53, 1.59],
        speed: 0.85,
        heading: -0.06,
        stop: 2.26,
        kit: 0,
        shots: [0.83, 0.93, 1.03, 1.13, 2.03, 2.13, 2.23],
      },
    ],
    length: 3,
    events: [],
  },
  {
    name: "ridge",
    kit: 2,
    point: [1.08, 19.35, 0.553, 0.06],
    end: [0.25, 17.73, 0.072, 0.077],
    length: 5.7,
    events: [[0.72, "shoot"]],
    remaining: 11,
  },
];

// Test-only helpers, injected into main.js by animation-study.mjs. Use
// analog input for player movement so actual collision, footfalls and
// motion blur remain visible. Explicit actor marks remove AI variance.
export function sectorTools() {
  const smooth = T.MathUtils.smoothstep;
  window.placeCast = (scene, i, dt) => {
    const t = i * dt,
      [x, z, a, b] = scene.point;
    const [ex, ez, ea, eb] = scene.end;
    if (!i) {
      options.operator = roster.indexOf(operator);
      $("hud").style.display = scene.hud ? "" : "none";
      foes = [];
      for (const f of pool) f.root.visible = f.shadow.visible = false;
      cast.visible = true;
    }
    const turn = smooth(t, -0.28, scene.length + 0.17);
    yaw = a + (ea - a) * turn + 0.006 * Math.sin(2.07 * t);
    pitch = b + (eb - b) * turn + 0.004 * Math.sin(2.49 * t);
    if (scene.bank && t > scene.bank) {
      const arc = Math.min(1, (t - scene.bank) / 1.17);
      yaw += 0.193 * (1 - Math.cos(2 * Math.PI * arc));
      pitch -= 0.074 * Math.sin(Math.PI * arc) ** 2;
    }
    const v = (s) =>
      (0.24 * s) / scene.length + 0.76 * smooth(s, 0, scene.length);
    const speed = (v(t + dt) - v(t)) / dt;
    const vx = (ex - x) * speed,
      vz = (ez - z) * speed;
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      ahead = -vx * s - vz * c;
    const pace = (motion.pace ?? 1) * (ahead < 0 ? 3.62 : 4.65);
    keys.stickX = (vx * c - vz * s) / pace;
    keys.stickZ = ahead / pace;
    for (const [j, m] of (scene.actors || []).entries()) {
      const f = pool[j];
      if (!i) {
        f.root.visible = f.shadow.visible = f.body.visible = true;
        f.spark.clear();
        remoteKit(f, kits[m.kit].art);
        f.animate(0);
      }
      f.spark.tick(dt);
      const d = (q) =>
        m.speed *
        (q < m.stop ? q : m.stop + 0.18 * (1 - Math.exp(-(q - m.stop) / 0.18)));
      const speed = (d(t + dt) - d(t)) / dt,
        body = f.root.position;
      body.set(
        m.start[0] + Math.sin(m.heading) * d(t),
        0,
        m.start[1] + Math.cos(m.heading) * d(t),
      );
      const xx = pos.x - body.x,
        zz = pos.z - body.z,
        distance = Math.hypot(xx, zz);
      f.root.rotation.set(0, Math.atan2(xx, zz) + 0.04, 0);
      f.rig.position.y = slabHeight(body.x, body.z);
      f.shadow.position.set(body.x, f.rig.position.y, body.z);
      let shot = 1;
      for (const at of m.shots) {
        const age = (i - Math.round(at / dt)) * dt;
        if (age >= 0) shot = Math.min(shot, age);
      }
      const low = m.down === undefined ? 0 : smooth(t, m.down, m.down + 0.61);
      const draw = (h) =>
        f.animate(
          h,
          speed,
          0,
          0,
          false,
          speed,
          0,
          false,
          0,
          0.03 + 0.065 * low,
          low,
          0,
          0,
          shot,
        );
      if (!i) for (let k = 0; k < 23; k++) draw(1 / 60);
      draw(dt);
      const pan = (zz * s - xx * c) / distance;
      if (!shot) {
        f.spark.trigger();
        sounds.other(distance, true, j, pan, kits[m.kit]);
      }
      sounds.enemyStep(j, speed * dt, distance, pan, true, body, speed);
    }
  };
}
