import { weaponCues } from "./weapon-cues.js";
import { loadSample } from "./samples.js";

// The close recordings and the replies from the space are mixed separately.
// A softer muzzle report can still have a clearly audible action at the ear.
const weapons = {
  scarl: {
    shot: "rifleShot",
    action: "rifleBolt",
    handling: "rifle",
    level: 0.82,
    actionLevel: 0.15,
    tail: 0.29,
    casing: 0.095,
    weight: 0.92,
  },
  mp5a5: {
    shot: "smgShot",
    action: "smgBolt",
    handling: "smg",
    level: 0.66,
    actionLevel: 0.14,
    tail: 0.2,
    casing: 0.078,
    weight: 1.12,
  },
  vss: {
    shot: "sniperShot",
    fallbackShot: "vssShot",
    action: "vssBolt",
    handling: "vss",
    level: 1.1,
    remoteLevel: 0.79,
    actionLevel: 0.265,
    // The bolt sample peaks 5 ms in, as actionStroke closes at 80 ms.
    actionDelay: 0.075,
    tail: 0.218,
    echo: "vssTail",
    casing: 0.041,
    weight: 0.91,
  },
  shotgun: {
    shot: "pumpShot",
    handling: "pump",
    level: 1.12,
    tail: 0.41,
    casing: 0.15,
    weight: 0.83,
  },
  kestrel: {
    shot: "lightShot",
    action: "lightBolt",
    handling: "light",
    level: 0.7,
    actionLevel: 0.155,
    tail: 0.23,
    casing: 0.085,
    weight: 1.1,
  },
  onyx: {
    shot: "heavyShot",
    action: "heavyBolt",
    handling: "heavy",
    level: 0.8,
    actionLevel: 0.18,
    tail: 0.27,
    casing: 0.095,
    weight: 0.98,
  },
};

// Keep callers that used numeric sample IDs and alternate viewmodel meshes valid.
function soundProfile(kit, heavy) {
  const art = typeof kit === "object" && kit ? kit.art : kit;
  if (heavy || art === "680") return weapons.shotgun;
  if (art === "awm" || art === "svd") return weapons.vss;
  if (art === 26) return weapons.kestrel;
  if (art === 27) return weapons.onyx;
  return weapons[art] ?? weapons.scarl;
}

// Each layer is a recording, cut with a short fade. Small rests keep motions
// readable. Grip movements favour the side of the supporting hand.
const gestures = {
  stow: [
    ["sleeve", 0.195, 0, -0.07],
    ["gear", 0.078, 0.027, 0.15],
  ],
  draw: [
    ["draw", 0.31, 0, 0.12],
    ["gear", 0.115, 0.007, -0.11],
  ],
  ready: [
    ["grip", 0.146, 0, 0.07],
    ["hardware", 0.082, 0.019, 0.1],
  ],
  aimIn: [
    ["cloth", 0.065, 0, -0.05],
    ["grip", 0.101, 0.037, 0.08],
  ],
  aimOut: [["sleeve", 0.077, 0, -0.06]],
  easeGrip: [
    ["cloth", 0.071, 0, -0.2],
    ["gear", 0.063, 0.056, 0.04],
  ],
  checkGrip: [[".Tap", 0.206, 0, -0.09]],
  dial: [
    ["latch", 0.115, 0, -0.1],
    ["hardware", 0.053, 0.044, -0.1],
  ],
  slideCheck: [
    ["grip", 0.142, 0, -0.1],
    ["hardware", 0.131, 0.044, -0.06],
  ],
  slideHome: [
    [".Bolt", 0.166, 0, 0.04],
    ["latch", 0.106, 0.008, -0.02],
  ],
  empty: [
    [".Empty", 0.4, 0, 0.07],
    ["grip", 0.08, 0.025, -0.06],
  ],
  reloadRaise: [
    ["sleeve", 0.172, 0, -0.13],
    ["grip", 0.105, 0.048, 0.07],
  ],
  magRelease: [["latch", 0.29, 0, 0.06]],
  magOut: [
    [".Out", 0.52, 0, -0.09],
    ["gear", 0.119, 0.028, -0.13],
    ["sleeve", 0.082, 0.049, -0.21],
  ],
  magIn: [
    [".In", 0.72, 0, -0.04],
    ["grip", 0.15, 0.013, -0.1],
  ],
  chamber: [
    [".Chamber", 0.69, 0, 0.07],
    ["cloth", 0.081, 0.032, -0.11],
  ],
  shellRetrieve: [
    ["cloth", 0.079, 0, -0.15],
    ["shellTouch", 0.16, 0.033, -0.12],
  ],
  shellIn: [
    ["shellIn", 0.67, 0, -0.07],
    ["grip", 0.14, 0.027, -0.12],
  ],
  reloadClose: [
    ["grip", 0.158, 0, 0.06],
    ["cloth", 0.071, 0.004, -0.09],
  ],
  pumpBack: [["pumpBack", 0.49, 0, -0.12]],
  pumpForward: [["pumpForward", 0.59, 0, -0.1]],
};

const random = (lo, hi) => lo + Math.random() * (hi - lo);

// For a shot at the listener, the specular return is perpendicular to
// each wall. Find the first obstacle on the four axes, then keep the two
// strongest returns. The projectile path and the audio path are independent.
// Run only on a shot, using the existing collision rectangles.
export function shotReflections(eye, yaw, walls) {
  const nearest = [24, 24, 24, 24],
    area = [0, 0, 0, 0];
  for (const wall of walls) {
    if (wall.h < eye.y - 0.26) continue;
    const dx = wall.x - eye.x,
      dz = wall.z - eye.z;
    const x = Math.abs(dx) - wall.w,
      z = Math.abs(dz) - wall.d;
    if (x > 0 === z > 0) continue;
    const axis = x > 0 ? (dx > 0 ? 0 : 1) : dz > 0 ? 2 : 3;
    const distance = Math.max(x, z);
    if (distance >= nearest[axis]) continue;
    nearest[axis] = distance;
    // Narrow props occlude more distant surfaces, but reflect very little.
    area[axis] = Math.min(
      1,
      ((x > 0 ? wall.d : wall.w) * Math.min(3, wall.h)) / 3.2,
    );
  }
  const paths = [];
  for (let i = 0; i < 4; i++) {
    const d = nearest[i];
    const level = (0.235 * area[i]) / (1 + d * 0.27);
    if (level < 0.024) continue;
    paths.push({
      delay: (2 * d) / 343,
      pan: 0.81 * (i < 2 ? Math.cos(yaw) : -Math.sin(yaw)) * (i % 2 ? -1 : 1),
      cutoff: 5850 / (1 + 0.126 * d),
      level,
    });
  }
  return paths.sort((a, b) => b.level - a.level).slice(0, 2);
}

// One stereo impulse for the turbine room. The first returns are distinct
// reflected paths with a small interaural delay. The diffuse field builds as
// they overlap, losing high frequencies sooner than the steel room's bass.
// Build it once per audio context. No extra oscillators or timers per shot.
function turbineImpulse(ctx) {
  const hz = ctx.sampleRate;
  const response = ctx.createBuffer(2, Math.ceil(hz * 1.52), hz);
  const paths = [
    [0.0167, -0.39, 0.191, 5700],
    [0.0231, 0.55, 0.238, 4630],
    [0.0316, -0.78, 0.132, 3970],
    [0.0468, 0.68, 0.155, 3220],
    [0.0587, -0.09, 0.113, 3000],
    [0.0721, -0.53, 0.129, 2630],
    [0.0966, 0.72, 0.088, 2040],
    [0.133, -0.66, 0.067, 1610],
    [0.167, 0.37, 0.056, 1430],
    [0.203, 0.05, 0.043, 1190],
  ];
  let seed = 217483;
  const noise = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) | 0) / 2147483648;
  for (const ear of [-1, 1]) {
    const samples = response.getChannelData(ear < 0 ? 0 : 1);
    for (const [time, side, level, cutoff] of paths) {
      const offset = Math.round((time - ear * side * 0.00038) * hz);
      const volume = level * Math.sqrt(0.5 + 0.5 * ear * side);
      const pole = Math.exp((-2 * Math.PI * cutoff) / hz);
      let value = volume * (1 - pole);
      for (let j = offset; value > 0.000001; j++, value *= pole)
        samples[j] += value;
    }
    const gain = 0.64 * Math.sqrt((3 * 9.8) / hz);
    const low = 1 - Math.exp((-2 * Math.PI * 780) / hz);
    const mid = 1 - Math.exp((-2 * Math.PI * 3750) / hz);
    let warm = 0,
      bright = 0;
    for (let i = Math.round(hz * 0.026); i < samples.length; i++) {
      const t = i / hz - 0.026;
      const x = noise();
      warm += (x - warm) * low;
      bright += (x - bright) * mid;
      const env = Math.min(1, t * 23) * Math.exp(-4.83 * t);
      samples[i] += gain * env * (warm + (bright - warm) * Math.exp(-3.2 * t));
    }
  }
  return response;
}

export function weaponAudio(ctx, destination, reflections) {
  const dry = ctx.createGain();
  const hall = ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();
  const limiter = ctx.createWaveShaper();
  compressor.threshold.value = -9.5;
  compressor.knee.value = 11;
  compressor.ratio.value = 3.4;
  compressor.attack.value = 0.002;
  compressor.release.value = 0.098;
  // Leave headroom for dialogue and music when several reports line up in a frame.
  limiter.curve = Float32Array.from({ length: 1025 }, (_, i) => {
    const sample = i / 512 - 1;
    const magnitude = Math.abs(sample);
    if (magnitude < 0.65) return sample;
    return (
      Math.sign(sample) * (0.65 + 0.2 * Math.tanh((magnitude - 0.65) / 0.2))
    );
  });
  dry.connect(compressor).connect(limiter).connect(destination);

  const response = ctx.createConvolver();
  response.normalize = false;
  response.buffer = turbineImpulse(ctx);
  hall.connect(response).connect(dry);
  hall.gain.value = 0;
  const active = new Map();
  const clips = new Map();
  const lastTake = new Map();
  let indoors = false;
  let lastFired = -Infinity;
  let rapid = 0;
  let lastCase = -Infinity;
  const ready = Promise.all(
    Object.entries(weaponCues).map(async ([bank, cues]) => {
      try {
        const bankAudio = await loadSample(ctx, `weapons/${bank}.ogg`);
        const rate = bankAudio.sampleRate;
        const channel = bankAudio.getChannelData(0);
        for (const [name, takes] of Object.entries(cues)) {
          clips.set(
            name,
            takes.map(([offset, duration]) => {
              const start = Math.round(offset * rate);
              const end = Math.min(
                channel.length,
                Math.round((offset + duration) * rate),
              );
              const sample = ctx.createBuffer(1, end - start, rate);
              sample.copyToChannel(channel.subarray(start, end), 0);
              return sample;
            }),
          );
        }
        return true;
      } catch (error) {
        console.warn("Unavailable weapon audio", bank, error.message);
        return false;
      }
    }),
  );
  function play(
    name,
    {
      level,
      rate = 1,
      pan = 0,
      delay = 0,
      lowpass = 0,
      send = 0,
      tracked = false,
      returns,
    },
  ) {
    const takes = clips.get(name);
    if (!takes) return false;
    const last = lastTake.get(name) ?? -1;
    const pick =
      takes.length > 1 && last !== -1
        ? (last + 1 + Math.floor(Math.random() * (takes.length - 1))) %
          takes.length
        : Math.floor(Math.random() * takes.length);
    lastTake.set(name, pick);
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    const position = ctx.createStereoPanner();
    source.buffer = takes[pick];
    source.playbackRate.value = rate;
    gain.gain.value = level;
    position.pan.value = Math.max(-1, Math.min(1, pan));
    if (lowpass) {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = lowpass;
      filter.Q.value = 0.27;
      source.connect(filter).connect(gain);
    } else source.connect(gain);
    gain.connect(position).connect(dry);
    if (returns)
      for (const path of returns) {
        const wall = ctx.createBiquadFilter(),
          ear = ctx.createStereoPanner();
        const lag = ctx.createDelay(0.15),
          bounce = ctx.createGain();
        lag.delayTime.value = path.delay;
        bounce.gain.value = path.level * (indoors ? 0.55 : 1);
        wall.frequency.value = path.cutoff;
        wall.Q.value = 0.49;
        ear.pan.value = path.pan;
        gain
          .connect(lag)
          .connect(wall)
          .connect(bounce)
          .connect(ear)
          .connect(dry);
      }
    if (send) {
      const reflect = ctx.createGain();
      reflect.gain.value = send;
      gain.connect(reflect).connect(hall);
    }
    const starts = ctx.currentTime + delay;
    source.start(starts);
    if (tracked) {
      active.set(source, { gain, starts });
      source.onended = () => active.delete(source);
    }
    return true;
  }

  function handling(kit, event, delay = 0, strength = 1, source) {
    const layers = gestures[event];
    if (!layers) return false;
    const { weight, handling: family } = soundProfile(kit);
    const attenuation = source
      ? 0.47 *
        Math.max(0, 1 - source.distance / 13) ** 2 *
        (source.clear ? 1 : 0.32)
      : 1;
    const volume = attenuation * Math.max(0, Math.min(1.35, strength));
    if (!volume) return true;
    let played = false;
    for (const [layer, level, offset, pan] of layers) {
      const name = layer.startsWith(".") ? family + layer.slice(1) : layer;
      const precise = name === "pumpBack" || name === "pumpForward";
      const soft = name === "sleeve" || name === "cloth" || name === "gear";
      const rate = precise
        ? random(0.98, 1.02)
        : soft
          ? random(0.87, 1.24)
          : weight * random(0.94, 1.06);
      played =
        play(name, {
          level: level * volume * random(0.89, 1.09),
          rate,
          pan: source ? source.pan + pan * 0.15 : pan + random(-0.027, 0.027),
          delay: delay + offset,
          lowpass: source
            ? source.clear
              ? 5750 - source.distance * 282
              : 1040
            : soft
              ? random(3050, 5450)
              : 0,
          send: source ? 0.23 : 0.18,
          tracked: !source,
        }) || played;
    }
    return played;
  }

  function casting(profile, delay) {
    play(profile === weapons.shotgun ? "shellFall" : "brass", {
      level: profile.casing * random(0.68, 1.13),
      rate: profile.weight * random(0.91, 1.15),
      pan: random(0.24, 0.63),
      delay,
      lowpass: indoors ? 8130 : 5610,
      send: 0.36,
      tracked: true,
    });
  }

  function report(profile, options) {
    if (play(profile.shot, options)) return true;
    // The original suppressed take in the shared bank has a hotter low end.
    if (!profile.fallbackShot) return false;
    return play(profile.fallbackShot, {
      ...options,
      level: options.level * 0.5,
      lowpass: Math.min(options.lowpass || 4800, 4800),
    });
  }

  return {
    ready,
    handling,
    shot(kit, heavy = false) {
      const profile = soundProfile(kit, heavy);
      const now = ctx.currentTime;
      const rate = random(0.965, 1.038);
      rapid = now - lastFired < 0.155 ? Math.min(6, rapid + 1) : 0;
      lastFired = now;
      const played = report(profile, {
        rate,
        level: profile.level * random(0.9, 1.06) * (1 - 0.037 * rapid),
        pan: random(-0.03, 0.03),
        send: (profile.tail * 2.92) / (1 + rapid * 0.12),
        returns: reflections?.(),
      });
      if (!played) return false;
      // Two staggered, panned reflections give the yard width. Indoors
      // the same dry shot feeds the turbine hall impulse on its own.
      if (!indoors) {
        const tail = profile.echo ?? "yardTail";
        play(tail, {
          level: profile.tail / (1 + rapid * 0.17),
          rate: rate * random(0.89, 1.06),
          pan: random(-0.57, -0.23),
          delay: random(0.041, 0.071),
          lowpass: 4100,
        });
        play(tail, {
          level: (0.62 * profile.tail) / (1 + rapid * 0.17),
          rate: rate * random(0.86, 0.98),
          pan: random(0.32, 0.71),
          delay: random(0.092, 0.15),
          lowpass: 2410,
        });
      }
      if (profile === weapons.shotgun) {
        handling(kit ?? "shotgun", "pumpBack", 0.115, 0.84);
        casting(profile, random(0.4, 0.53));
        handling(kit ?? "shotgun", "pumpForward", 0.29, 0.79);
      } else {
        play(profile.action, {
          rate: profile.weight * random(0.97, 1.12),
          level: profile.actionLevel * random(0.86, 1.12),
          pan: 0.09,
          delay: profile.actionDelay ?? random(0.018, 0.025),
          send: 0.18,
        });
        // Sample fewer casing contacts during bursts to avoid ringing in the mix.
        if (now - lastCase > random(0.14, 0.24)) {
          lastCase = now;
          casting(profile, random(0.16, 0.32));
        }
      }
      return true;
    },
    other(kit, distance, clear, pan, level) {
      const profile = soundProfile(kit);
      const rate = random(0.942, 1.051);
      if (profile === weapons.shotgun && distance < 13) {
        const source = { pan, clear, distance };
        handling(kit, "pumpBack", 0.115, 1, source);
        handling(kit, "pumpForward", 0.29, 1, source);
      }
      const cutoff = clear ? Math.max(1230, 9800 - distance * 157) : 1120;
      const played = report(profile, {
        level: level * (profile.remoteLevel ?? profile.level) * 0.75,
        rate,
        pan,
        lowpass: cutoff,
        send: profile.tail * (clear ? 2.55 : 1.65),
      });
      if (played && profile === weapons.vss && distance < 13) {
        play(profile.action, {
          level: level * profile.actionLevel * (1 - distance / 13) ** 2,
          rate: profile.weight * rate,
          delay: profile.actionDelay,
          pan,
          lowpass: cutoff,
        });
      }
      if (played && !indoors) {
        play(profile.echo ?? "yardTail", {
          level: level * profile.tail * (clear ? 0.9 : 0.62),
          rate: rate * random(0.89, 1.04),
          pan: pan * 0.41 + random(-0.33, 0.33),
          delay: random(0.036, 0.077),
          lowpass: Math.min(cutoff, 3150),
        });
      }
      return played;
    },
    cancel() {
      for (const [source, { gain, starts }] of active) {
        const now = ctx.currentTime;
        if (starts > now) source.stop(now);
        else {
          gain.gain.setTargetAtTime(0, now, 0.009);
          source.stop(now + 0.045);
        }
      }
      active.clear();
    },
    room(inside) {
      indoors = inside;
      hall.gain.setTargetAtTime(inside ? 1.15 : 0.15, ctx.currentTime, 0.085);
    },
  };
}
