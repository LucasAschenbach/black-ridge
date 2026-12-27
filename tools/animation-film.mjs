// Fixed timestep capture. Schedule the real game's audio graph on a matching
// offline clock so shader compilation and screenshot latency never shift cues.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { writeFileSync, unlinkSync } from "node:fs";
import assert from "node:assert/strict";
import { kits as loadouts } from "../src/game/loadouts.js";
import { sightTakes } from "./sight-study.mjs";
import { sectorTakes, contactTakes } from "./sector-takes.mjs";

// Injected by animation-study.mjs into the local renderer for development only.
export function filmTools() {
  let ctx,
    clock = 0;
  window.holdKit = (kit) => {
    const k = kits[kit];
    operator = k.sidearm
      ? roster.find((primary) => primary.secondary === k)
      : k;
    currentOperator = roster.indexOf(operator);
    equip(+!!k.sidearm);
    const backup = slot ? operator : operator.secondary;
    stowed = {
      item: backup,
      ammo: backup.mag,
      reserve: backup.mag * (slot ? 5 : 2),
    };
    hp = operator.hp;
    return k;
  };
  // Advance the actual idle timer, with no keyboard input and without
  // scheduling the skipped portion's sounds at the start of the take.
  window.waitForIdle = (short, at = 0) => {
    const saved = sounds;
    const args = {
      dt: 1 / 60,
      zoom,
      loading,
      ammo,
      reserve,
      motion,
      time: 0,
      yaw,
      pitch,
    };
    try {
      sounds = undefined;
      for (let i = 0; i < 60 * 36; i++) {
        model.update(args);
        const progress = model.inspectionPhase * (short ? -1 : 1);
        if (progress > 0 && progress >= Math.round(127 * at)) return;
      }
      throw Error("No automatic weapon check");
    } finally {
      sounds = saved;
    }
  };
  window.filmBegin = async (duration) => {
    ctx = new OfflineAudioContext(2, Math.ceil(duration * 48000), 48000);
    const audioClock = new Proxy(ctx, {
      get: (target, key) => {
        if (key === "currentTime") return clock;
        const v = target[key];
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const gain = ctx.createGain();
    gain.gain.value = 0.91;
    gain.connect(ctx.destination);
    sounds = foley(audioClock, gain, undefined, () =>
      shotReflections(pos, yaw, blocks),
    );
    const loaded = await sounds.ready;
    if (!loaded.every(Boolean)) throw Error("Audio loading failed");
    cast.visible = false;
  };
  window.filmFrame = (scene, i, frameTime, dt) => {
    const { kit, point, clip, events } = scene;
    clock = frameTime;
    if (scene.shots) return window.actorFrame(scene, i, frameTime, dt);
    const t = i * dt,
      [x, z, a, b] = point;
    if (i === 0) {
      const k = window.holdKit(kit);
      if (scene.turns) $("hud").style.display = "none";
      if (scene.optic) {
        const code = scene.optic * 9;
        weapon = fitKit(k, code);
        model.fit(code);
      }
      ammo = clip ?? k.mag;
      reserve = k.mag * 2;
      loading = zoom = kick = recovery = queuedShot = swapTime = cool = 0;
      fire = aim = false;
      motion.reset(x, z);
      pos.set(x, 1.65, z);
      yaw = lastYaw = a;
      pitch = b;
      room = hallAt(x, z);
      updateZone(room);
      sounds.room(room);
      for (let j = 0; j < 4; j++) frame(last);
      if (scene.idle) window.waitForIdle(scene.idle === "short");
    }
    for (const [at, key] of events)
      if (Math.round(at / dt) === i) {
        if (key === "aim") aim = true;
        if (key === "lower") aim = false;
        if (key === "shoot") queuedShot = 0.095;
        if (key === "tap") {
          window.onmousedown({ button: 0 });
          window.onmouseup({ button: 0 });
        }
        if (key === "burst") fire = true;
        if (key === "stop") fire = false;
        if (key === "reload") reload();
        if (key === "check") window.onkeydown({ code: "KeyI", repeat: false });
        if (key === "kit")
          window.onkeydown({
            code: "KeyB",
            repeat: false,
            preventDefault() {},
          });
        if (key.startsWith("Digit"))
          window.onkeydown({ code: key, repeat: false, preventDefault() {} });
      }
    if (scene.end) window.placeCast(scene, i, dt);
    else if (scene.turns) {
      let x = a, y = b;
      for (const [at, duration, dx, dy] of scene.turns) {
        const f = T.MathUtils.smoothstep(t, at, at+duration);
        x+=dx*f;
        y+=dy*f;
      }
      model.look((yaw-x)/.0015, (y-pitch)/.0015);
      yaw=x;
      pitch=y;
    } else if (!fittings.active) {
      yaw = a + 0.012 * Math.sin(1.43 * t) + 0.024 * Math.sin(0.67 * t);
      pitch = b + 0.004 * Math.sin(1.77 * t);
      if (scene.bank && t > scene.bank) {
        const s = Math.min(1, (t - scene.bank) / 1.24);
        yaw += 0.117 * (1 - Math.cos(2 * Math.PI * s));
        pitch -= 0.046 * Math.sin(Math.PI * s) ** 2;
      }
    }
    frame(last + 1000 * dt);
    if (!active) throw Error("Inactive capture");
    return [ammo, renderer.getContext().getError(), model.inspectionPhase];
  };
  window.filmAudio = async () => {
    const result = await ctx.startRendering();
    const L = result.getChannelData(0),
      R = result.getChannelData(1);
    const mix = new Float32Array(L.length * 2);
    for (let i = 0; i < L.length; i++) {
      mix[i * 2] = L[i];
      mix[i * 2 + 1] = R[i];
    }
    const bytes = new Uint8Array(mix.buffer);
    let s = "";
    for (let i = 0; i < bytes.length; i += 32768)
      s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  };
}

const scenes = [
  {
    name: "vale",
    kit: 2,
    point: [-5.41, 7.07, -0.32, 0.058],
    clip: 2,
    length: 8.7,
    events: [
      [0.36, "check"],
      [4.64, "aim"],
      [5.36, "shoot"],
      [5.69, "lower"],
      [6.13, "shoot"],
      [6.44, "reload"],
    ],
  },
  {
    name: "flint",
    kit: 3,
    point: [16.04, 13.41, 0.4, 0.06],
    clip: 2,
    length: 6.96,
    events: [
      [0.26, "check"],
      [3.56, "shoot"],
      [4.28, "shoot"],
      [4.83, "reload"],
    ],
  },
  {
    name: "kite",
    kit: 4,
    point: [13.8, -2.1, 0.31, 0.06],
    clip: 3,
    length: 6.25,
    events: [
      [0.17, "check"],
      [2.88, "shoot"],
      [3.11, "shoot"],
      [3.39, "shoot"],
      [3.91, "reload"],
    ],
  },
  {
    name: "onyx",
    kit: 5,
    point: [-19.75, 16.3, 1.03, 0.095],
    clip: 2,
    length: 6.29,
    events: [
      [0.17, "check"],
      [2.97, "shoot"],
      [3.42, "shoot"],
      [3.92, "reload"],
    ],
  },
  {
    name: "flux",
    kit: 1,
    point: [2.74, 5.84, -0.565, 0.067],
    clip: 8,
    length: 7.18,
    events: [
      [0.16, "check"],
      [3.56, "aim"],
      [3.89, "burst"],
      [4.59, "stop"],
      [4.62, "lower"],
      [4.86, "reload"],
    ],
  },
  {
    name: "rook",
    kit: 0,
    point: [14.2, 17.4, -0.54, 0.085],
    clip: 5,
    length: 6.9,
    events: [
      [0.2, "check"],
      [3.76, "burst"],
      [4.3, "stop"],
      [4.53, "reload"],
    ],
  },
];
const cast = [
  {
    name: "approach",
    kit: 2,
    point: [0, 3.2],
    shots: [2.23, 2.52, 4.05],
    length: 4.7,
  },
  {
    name: "breach",
    kit: 3,
    point: [-1, 14.5],
    shots: [0.43, 1.21, 3.98],
    loadAt: 1.88,
    reloadMotion: { shells: 2 },
    length: 4.86,
  },
  {
    name: "scout",
    kit: 2,
    point: [0, 5],
    shots: [0.54, 2.89],
    loadAt: 0.831,
    reloadMotion: { chamber: true },
    length: 3.71,
  },
  {
    name: "watch",
    kit: 3,
    point: [-5.42, 16.61],
    shots: [],
    length: 4.82,
  },
  {
    name: "collar",
    kit: 2,
    point: [12.9, -2.1],
    shots: [],
    length: 4.56,
  },
];

const quiet = [
  ["vale", 2, [-5.42, 16.61, 0.12, 0.064], 2.45],
  ["flint", 3, [-1, 15, -0.36, 0.063], 2],
  ["kite", 4, [-5.41, 7.07, -0.32, 0.058], 1.8],
  ["onyx", 5, [13.8, -2.1, 0.31, 0.06], 2.15],
  ["flux", 1, [16.04, 13.41, 0.4, 0.06], 1.95],
  ["rook", 0, [0, 5, 0, 0.043], 2.2],
].map(([name, kit, point, length]) => ({
  name,
  kit,
  point,
  length,
  idle: "short",
  events: [],
}));
quiet.push({
  name: "interrupt",
  kit: 2,
  point: [-5.41, 7.07, -0.32, 0.058],
  idle: "long",
  events: [
    [1.38, "aim"],
    [2.26, "lower"],
  ],
  length: 2.95,
});

// FIELD=1 records an actual change of parts followed by both hand contacts.
const kitReview = [
  {
    name: "field-kit",
    kit: 0,
    point: [-1.85, 20.8, -0.47, 0.025],
    length: 6.62,
    bank: 4.63,
    events: [
      [0.31, "kit"],
      [1.21, "Digit1"],
      [1.91, "Digit2"],
      [2.62, "Digit3"],
      [3.74, "kit"],
      [4.18, "aim"],
      [6.1, "lower"],
    ],
  },
  ...scenes.slice(0, 2),
];

export async function captureFilm(p, out) {
  const fps = +(process.env.FPS || 30);
  const selected = (
    process.env.SIGHTS
      ? sightTakes
      : process.env.CONTACTS
      ? contactTakes
      : process.env.VISTAS
      ? sectorTakes
      : process.env.FIELD
        ? kitReview
        : process.env.CAST
          ? cast
          : process.env.IDLE
            ? quiet
            : scenes
  ).filter(
    (s) => !process.env.ONLY || process.env.ONLY.split(",").includes(s.name),
  );
  assert.ok(selected.length, "No recording matches ONLY");
  const duration =
    selected.reduce((sum, s) => sum + Math.round(s.length * fps), 0) / fps;
  await p.evaluate((d) => window.filmBegin(d), duration);
  const encoder = spawn(
    "ffmpeg",
    [
      "-y",
      "-v",
      "error",
      "-f",
      "image2pipe",
      "-framerate",
      fps + "",
      "-vcodec",
      "mjpeg",
      "-i",
      "-",
      "-vf",
      "pad=ceil(iw/2)*2:ceil(ih/2)*2",
      "-pix_fmt",
      "yuv420p",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "18",
      out + "/picture.mp4",
    ],
    { stdio: ["pipe", "ignore", "inherit"] },
  );
  let frame = 0;
  const cuts = [];
  try {
    for (const scene of selected) {
      console.log("Recording", scene.name, "at", frame / fps);
      cuts.push([scene.name, frame]);
      for (let i = 0; i < Math.round(scene.length * fps); i++) {
        const [ammo, gl, inspect] = await p.evaluate(
          (args) => window.filmFrame(...args),
          [scene, i, frame / fps, 1 / fps],
        );
        assert.equal(gl, 0);
        if (scene.idle) {
          if (i === Math.round(0.35 * fps))
            assert.equal(Math.sign(inspect), scene.idle === "short" ? -1 : 1);
          if (
            i === Math.round(scene.length * fps) - 1 ||
            (scene.name === "interrupt" && i >= 1.41 * fps)
          )
            assert.equal(inspect, 0);
        }
        if (i === Math.round(scene.length * fps) - 1)
          assert.equal(ammo, scene.remaining ?? loadouts[scene.kit].mag, scene.name);
        const data = await p.screenshot({ type: "jpeg", quality: 94 });
        if (!encoder.stdin.write(data)) await once(encoder.stdin, "drain");
        frame++;
      }
    }
  } finally {
    encoder.stdin.end();
  }
  const nativeAudio = await p.evaluate(() => window.filmAudio());
  writeFileSync(out + "/film.f32", Buffer.from(nativeAudio, "base64"));
  writeFileSync(out + "/cuts.json", JSON.stringify({ fps, cuts }, null, 2));
  assert.equal(await onceOrFinished(encoder), 0);
  const mux = spawn(
    "ffmpeg",
    [
      "-y",
      "-v",
      "error",
      "-i",
      out + "/picture.mp4",
      "-f",
      "f32le",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-i",
      out + "/film.f32",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "224k",
      "-movflags",
      "+faststart",
      out + "/black-ridge.mp4",
    ],
    { stdio: "inherit" },
  );
  assert.equal(await onceOrFinished(mux), 0);
  unlinkSync(out + "/picture.mp4");
  unlinkSync(out + "/film.f32");
}
async function onceOrFinished(proc) {
  return proc.exitCode ?? (await once(proc, "exit"))[0];
}
