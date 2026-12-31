import { wetness } from "../world/materials/wetness.js";
import { weaponAudio } from "./weapon-audio.js";
import { loadSample } from "./samples.js";
const puddleFile = "puddle-steps.ogg";
const files = [
  "02-footstep.ogg",
  "03-footstep.ogg",
  "04-footstep.ogg",
  "05-footstep.ogg",
  "clink2.wav",
  "clink3.wav",
  "thud2.wav",
  "wind.m4a",
  "scarl_player_near.ogg",
  "scarl_enemy_distant.ogg",
  "scarl_world.ogg",
  "rifle_magout.ogg",
  "rifle_magin.ogg",
  "rifle_boltdrop.ogg",
  "switch.ogg",
  "exertion-0.ogg",
  "exertion-1.ogg",
  "exertion-2.ogg",
  "01-footstep.ogg",
  "06-footstep.ogg",
  ...Array.from({ length: 6 }, (_, i) => "water_splash-0" + (i + 1) + ".ogg"),
  "kestrel.ogg",
  "onyx.ogg",
  puddleFile,
];
const puddleBank = files.indexOf(puddleFile);
const puddleSlot = 0.4;
export function foley(ctx, master, cue, reflections) {
  const buffers = [];
  const bus = ctx.createGain();
  bus.connect(master);
  const weapons = weaponAudio(ctx, bus, reflections);
  const wind = ctx.createGain();
  wind.gain.value = 0.11;
  wind.connect(bus);
  // Short, unequal early reflections give the concrete halls a stereo
  // signature. Only physical contacts feed the taps, never UI or breathing.
  const surfaces = ctx.createGain(),
    send = ctx.createGain();
  surfaces.connect(bus);
  send.gain.value = 0;
  surfaces.connect(send);
  for (const [delay, pan, level] of [
    [0.027, -0.6, 0.21],
    [0.049, 0.53, 0.14],
    [0.086, -0.16, 0.08],
  ]) {
    const tap = ctx.createDelay(0.1),
      wall = ctx.createBiquadFilter(),
      gain = ctx.createGain(),
      side = ctx.createStereoPanner();
    tap.delayTime.value = delay;
    wall.frequency.value = 3600 - delay * 21000;
    side.pan.value = pan;
    gain.gain.value = level;
    send.connect(tap).connect(wall).connect(gain).connect(side).connect(bus);
  }
  function play(
    index,
    volume = 1,
    rate = 1,
    pan = 0,
    delay = 0,
    cutoff = 0,
    slice,
  ) {
    if (!buffers[index]) return;
    const src = ctx.createBufferSource(),
      gain = ctx.createGain(),
      panner = ctx.createStereoPanner();
    src.buffer = buffers[index];
    src.playbackRate.value = rate;
    src.loop = index === 7;
    gain.gain.value = volume;
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    if (cutoff) {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = cutoff;
      filter.Q.value = 0.55;
      src.connect(filter).connect(gain);
    } else src.connect(gain);
    gain
      .connect(panner)
      .connect(
        src.loop
          ? wind
          : index < 4 || (index >= 18 && index < 26) || index === puddleBank
            ? surfaces
            : bus,
      );
    if (slice) src.start(ctx.currentTime + delay, slice.start, slice.duration);
    else src.start(ctx.currentTime + delay);
    return src;
  }
  const legacyReady = Promise.all(
    files.map(async (file, i) => {
      try {
        buffers[i] = await loadSample(ctx, file);
        if (i >= 20 && i < 26) {
          // Match the loudness of quiet trickles and sharp splats with a peak ceiling.
          const a = buffers[i].getChannelData(0);
          let peak = 0,
            energy = 0;
          for (const x of a) {
            peak = Math.max(peak, Math.abs(x));
            energy += x * x;
          }
          const m = Math.min(
            0.56 / Math.max(0.001, peak),
            0.042 / Math.max(0.0001, Math.sqrt(energy / a.length)),
          );
          for (let j = 0; j < a.length; j++) a[j] *= m;
        }
        if (i === 7) play(7);
        return true;
      } catch (e) {
        console.warn("Unavailable sound", file, e.message);
        return false;
      }
    }),
  );
  const ready = Promise.all([legacyReady, weapons.ready]).then((groups) =>
    groups.flat(),
  );
  let step = 0,
    indoors = false,
    enemyPhase = new Map(),
    currentBreath,
    strain = 0,
    coughCooldown = 0,
    breathWait = 0,
    breathLevel = 0,
    lastRun = 0;
  // While both recorded banks are loading, keep Vale's first shot from
  // falling through to the legacy assault rifle and its two loud echoes.
  function suppressedFallback(kit, level = 1, pan = 0, clear = true) {
    if ((kit?.art ?? kit) !== "vss") return false;
    noiseBurst({
      volume: level * 0.58,
      pan,
      low: clear ? 1250 : 620,
      high: 225,
      attack: 0.002,
      duration: 0.12,
    });
    return true;
  }
  function shot(kit, heavy = false) {
    if (weapons.shot(kit, heavy) || suppressedFallback(kit)) return;
    const sample = (typeof kit === "object" ? kit?.sample : kit) ?? 8;
    heavy ||= typeof kit === "object" && kit?.profile?.pellets > 1;
    // Keep an audible report while the recorded bank is still loading.
    if (heavy) {
      play(27, 0.64, random(0.65, 0.72));
    }
    const variation = 0.965 + Math.random() * 0.07;
    play(
      buffers[sample] ? sample : 8,
      heavy ? 0.55 : 0.76,
      heavy ? 0.86 * variation : variation,
    );
    play(
      10,
      indoors ? 0.29 : 0.12,
      0.91 * variation,
      -0.48,
      indoors ? 0.031 : 0.086,
    );
    play(
      9,
      indoors ? 0.18 : 0.095,
      0.83 * variation,
      0.5,
      indoors ? 0.073 : 0.15,
    );
  }

  // Short procedural foley layers keep movement audible without requiring
  // another sample bank. Every transient gets a fresh envelope and filter.
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  function noiseBurst({
    duration = 0.13,
    volume = 0.12,
    pan = 0,
    low = 450,
    high = 2400,
    attack = 0.012,
    delay = 0,
  } = {}) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter(),
      g = ctx.createGain(),
      p = ctx.createStereoPanner();
    const t = ctx.currentTime + delay;
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(low, t);
    filter.frequency.exponentialRampToValueAtTime(high, t + duration * 0.42);
    filter.Q.value = 0.8;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(volume, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(g).connect(p).connect(bus);
    src.start(t, Math.random());
    src.stop(t + duration + 0.01);
  }

  const random = (lo, hi) => lo + Math.random() * (hi - lo);
  // Cuts sit in quiet gaps between complete breaths. Four intensity bands
  // share two recordings, keeping decode and network overhead low.
  function phrases(file, edges) {
    return takes(
      edges
        .slice(1)
        .map((end, i) => ({ file, start: edges[i], duration: end - edges[i] })),
    );
  }
  const breathing = [
    phrases(15, [0, 2.1, 4.26, 6.45, 8.75, 10.79, 12.98]),
    phrases(15, [12.98, 14.93, 16.78, 18.81, 20.72, 22.56, 24.52]),
    phrases(16, [0, 1.6, 3.3, 4.88, 6.66, 8.29, 9.95]),
    phrases(16, [9.95, 11.39, 12.83, 14.27, 15.66, 16.98, 18.39]),
  ];
  const cough = { file: 16, start: 18.39, duration: 0.876 };
  const runningVoice = phrases(17, [0, 1.01, 1.83, 2.69, 3.5]);
  const hurtVoice = phrases(
    17,
    [3.5, 4.25, 4.98, 5.66, 6.36, 6.98, 7.45, 8.01],
  );
  function breathPulse() {
    const level = Math.max(strain, breathLevel);
    const coughing = strain > 0.42 && !coughCooldown && Math.random() < 0.12;
    const band = level < 0.39 ? 0 : level < 0.63 ? 1 : level < 0.86 ? 2 : 3;
    const phrase = coughing ? cough : breathing[band]();
    // Most of the timing and tone variation comes from the actor.
    const rate = random(0.962, 1.014);
    const gain = 0.047 + level * 0.099 + strain * 0.029;
    currentBreath = play(
      phrase.file,
      gain,
      rate,
      0,
      0,
      4700 + level * 1400,
      phrase,
    );
    if (!currentBreath) return;
    if (coughing) coughCooldown = random(16, 26);
    breathWait =
      phrase.duration / rate +
      (coughing
        ? random(0.25, 0.52)
        : random(0.025, 0.11) + (1 - level) * 0.29);
  }
  // Shuffle bags keep full takes intact and prevent end-to-start repeats.
  function takes(indices) {
    let n = 0,
      last;
    return () => {
      if (!n) n = indices.length;
      let i = Math.floor(Math.random() * n);
      if (n > 1 && indices[i] === last) i = (i + 1) % n;
      last = indices[i];
      indices[i] = indices[--n];
      indices[n] = last;
      return last;
    };
  }
  const boot = takes([0, 1, 2, 3, 18, 19]),
    otherBoot = takes([0, 1, 2, 3, 18, 19]);
  // Distinct heel strikes for walking and running through shallow water.
  const bankGroup = (base) =>
    takes(Array.from({ length: 8 }, (_, i) => base + i));
  const wetGravel = bankGroup(0),
    wetWalk = bankGroup(8),
    wetRun = bankGroup(16),
    wash = takes([20, 23, 25]);
  let damp = 0,
    drip = 2;
  function contact(
    point,
    pan,
    gain,
    speed,
    player,
    clear = true,
    landing = false,
  ) {
    const wet = point ? wetness(point.x, point.z) : 0;
    // Water on the sole muffles dry contacts for a step or two. Spray needs
    // water at the contact point, so stepping out of the puddle ends it.
    const sole = player ? Math.max(wet, damp * 0.38) : wet;
    if (player) damp = Math.max(wet, damp * 0.43);
    const blend = buffers[puddleBank]
      ? Math.min(1, Math.max(0, (wet - 0.1) / 0.66))
      : 0;
    const depth = Math.min(1, Math.max(0, (wet - 0.33) / 0.59));
    const index = player ? boot() : otherBoot();
    const cutoff = clear ? random(5400, 10200) * (1 - sole * 0.36) : 1050;
    play(
      index,
      gain * random(0.84, 1.07) * (1 - 0.28 * sole - 0.45 * blend),
      random(0.83, 1.03) + speed * 0.07,
      pan,
      0,
      cutoff,
    );
    if (blend) {
      const pool = Math.random() < depth;
      const take = !pool
        ? wetGravel()
        : speed > 0.56 || landing
          ? wetRun()
          : wetWalk();
      play(
        puddleBank,
        gain * blend * (0.5 + 0.18 * speed + (landing ? 0.12 : 0)),
        random(0.96, 1.04) + speed * 0.055 - (landing ? 0.04 : 0),
        pan,
        0,
        clear ? 9150 + speed * 1300 : 1250,
        { start: take * puddleSlot, duration: puddleSlot - 0.025 },
      );
    }
    if (player) {
      noiseBurst({
        duration: random(0.09, 0.16),
        volume: gain * 0.18,
        pan,
        low: random(155, 255),
        high: 90,
        attack: 0.006,
      });
      if (Math.random() < (0.33 + speed * 0.27) * (1 - 0.8 * blend))
        noiseBurst({
          duration: 0.13,
          volume: gain * 0.049,
          low: random(450, 820),
          high: 1800,
          pan: -pan,
          delay: random(0.04, 0.1),
        });
    }
  }
  let beatAge = Infinity,
    period = 0,
    voiceAfter = 0;
  const voices = new Map();
  // Two soft transients with a falling pitch, locked to the vignette.
  function thump(delay, frequency, level, duration) {
    const t = ctx.currentTime + delay,
      osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.frequency.setValueAtTime(frequency, t);
    osc.frequency.exponentialRampToValueAtTime(frequency * 0.5, t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(bus);
    osc.start(t);
    osc.stop(t + duration);
  }
  function reaction(id, distance, pan, clear, down = false, running = false) {
    const now = ctx.currentTime;
    const reach = running ? 10 : 24;
    if (
      distance >= reach ||
      now < voiceAfter ||
      (!down && now < (voices.get(id) ?? 0))
    )
      return;
    voiceAfter = now + (running ? 0.6 : 0.24);
    voices.set(id, now + (running ? random(3, 5) : 1.25));
    const gain = (1 - distance / reach) * (clear ? 1 : 0.33);
    const phrase = running ? runningVoice() : hurtVoice();
    const rate = (0.93 + 0.03 * (id % 5)) * random(0.98, 1.02);
    play(
      phrase.file,
      gain * (running ? 0.16 : down ? 0.48 : 0.32),
      rate,
      pan,
      0.03,
      clear ? 4400 : 950,
      phrase,
    );
    if (down) {
      play(6, 0.55 * gain, 0.77, pan, 0.31, clear ? 1700 : 650);
      play(4, 0.19 * gain, 0.86, pan, 0.37, clear ? 3500 : 900);
    }
  }
  function cancelReload() {
    weapons.cancel();
  }
  return {
    ready,
    play,
    shot,
    handling(kit, event, delay = 0, strength = 1) {
      if (weapons.handling(kit, event, delay, strength)) return;
      if (event === "draw") play(14, 0.3 * strength, 1.06, 0, delay);
    },
    reaction,
    get pulse() {
      return Math.max(
        Math.exp(-beatAge * 13),
        beatAge < 0.145 ? 0 : 0.66 * Math.exp(-18 * (beatAge - 0.145)),
      );
    },
    vitals(dt, intensity) {
      if (!intensity) {
        beatAge = Infinity;
        period = 0;
        return;
      }
      beatAge += dt;
      if (beatAge < period) return;
      beatAge = 0;
      period = (0.82 - 0.42 * intensity) * random(0.97, 1.03);
      const volume = 0.29 * Math.sqrt(intensity);
      thump(0, 100, volume, 0.21);
      thump(0.145, 124, volume * 0.64, 0.15);
    },
    other(distance, clear, id, pan, kit) {
      const gain = Math.min(0.56, 6 / (distance + 6)) * (clear ? 1 : 0.55);
      cue?.("audibleShot", id, pan, gain);
      if (weapons.other(kit, distance, clear, pan, gain)) return;
      if (suppressedFallback(kit, gain, pan, clear)) return;
      play(
        distance > 16 ? 9 : 10,
        gain,
        0.83 + (id % 4) * 0.055 + Math.random() * 0.06,
        pan,
        0,
        clear ? 0 : 1450,
      );
    },
    cancelReload,
    nearbyHandling(kit, event, source, strength = 1) {
      weapons.handling(kit, event, 0, strength, source);
    },
    skid(point) {
      const wet = point ? wetness(point.x, point.z) : 0;
      if (wet > 0.08)
        play(wash(), 0.16 * wet, random(0.86, 1.13), random(-0.26, 0.26));
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const filter = ctx.createBiquadFilter(),
        amp = ctx.createGain(),
        t = ctx.currentTime;
      filter.type = "bandpass";
      filter.frequency.value = random(980, 1500);
      filter.frequency.exponentialRampToValueAtTime(280, t + 0.73);
      amp.gain.value = 0.001;
      amp.gain.linearRampToValueAtTime(0.16 - wet * 0.06, t + 0.04);
      amp.gain.exponentialRampToValueAtTime(0.002, t + 0.73);
      src.connect(filter).connect(amp).connect(bus);
      src.start(t, Math.random(), 0.73);
      play(6, 0.36, 0.59);
    },
    step(quiet, point, run = 0, landing = false) {
      const pan = (step++ % 2 ? 1 : -1) * random(0.075, 0.15);
      cue?.(
        landing ? "land" : "step",
        null,
        pan,
        landing ? 0.58 : quiet ? 0.17 : 0.43 + run * 0.08,
      );
      contact(
        point,
        pan,
        landing ? 0.58 : quiet ? 0.17 : 0.43 + run * 0.08,
        run,
        true,
        true,
        landing,
      );
    },
    reset() {
      cancelReload();
      currentBreath?.stop();
      currentBreath = undefined;
      strain = coughCooldown = breathWait = breathLevel = lastRun = 0;
      damp = step = 0;
      drip = random(1.4, 4);
      enemyPhase.clear();
      beatAge = Infinity;
      voiceAfter = period = 0;
      voices.clear();
    },
    countdown(count) {
      // Three identical, sustained beeps, then a longer fifth on re-entry.
      const t = ctx.currentTime;
      const hz = count ? 880 : 1320;
      const hold = count ? 0.105 : 0.21;
      const osc = ctx.createOscillator();
      const envelope = ctx.createGain();
      osc.frequency.value = hz;
      envelope.gain.setValueAtTime(0, t);
      envelope.gain.linearRampToValueAtTime(0.085, t + 0.006);
      envelope.gain.linearRampToValueAtTime(0.065, t + hold);
      envelope.gain.setTargetAtTime(0, t + hold, 0.012);
      osc.connect(envelope).connect(master);
      osc.start(t);
      osc.stop(t + hold + 0.09);
    },
    hurt(fatal) {
      if (fatal) {
        cancelReload();
        currentBreath?.stop();
        currentBreath = undefined;
        return;
      }
      // Multiple hits prolong recovery without stacking voices.
      strain = 1;
      breathLevel = Math.max(0.84, breathLevel);
      lastRun = 1;
      if (breathWait <= 0) breathWait = random(0.07, 0.19);
    },
    update(dt, sprinting, position, yaw = 0) {
      // Isolated water sounds originate at the open spillway, not in the listener.
      drip -= dt;
      if (position && drip <= 0) {
        drip = random(2.3, 7.2);
        const x = random(19, 22) - position.x,
          z = random(-11, -4) - position.z;
        const distance = Math.hypot(x, z);
        if (distance < 13) {
          const side =
            (x * Math.cos(yaw) - z * Math.sin(yaw)) / Math.max(1, distance);
          play(
            wash(),
            0.083 * (1 - distance / 13),
            random(1.18, 1.62),
            side,
            0,
            indoors ? 2700 : 5400,
          );
        }
      }
      strain = Math.max(0, strain - dt * 0.29);
      coughCooldown = Math.max(0, coughCooldown - dt);
      breathLevel = Math.min(
        1,
        Math.max(0, breathLevel + dt * (sprinting ? 0.34 : -0.14)),
      );
      if (breathLevel > 0.48) lastRun = 1;
      if (breathLevel < 0.17) lastRun = 0;
      breathWait -= dt;
      if (lastRun && breathWait <= 0) breathPulse();
    },
    enemyStep(id, travel, distance, pan, clear, point, speed = 0) {
      const stride = 0.68 + (id % 4) * 0.035;
      const phase = (enemyPhase.get(id) ?? (id * 0.13) % stride) + travel;
      enemyPhase.set(id, phase % stride);
      if (phase < stride || distance > 23) return;
      const gain = 0.51 * (1 - distance / 23) ** 1.65 * (clear ? 1 : 0.41);
      const run = Math.min(1, Math.max(0, (speed - 2) / 2));
      if (run > 0.52 && distance < 10 && Math.random() < 0.18)
        reaction(id, distance, pan, clear, false, true);
      cue?.("footfall", id, pan, gain);
      contact(point, pan, gain, run, false, clear);
      noiseBurst({
        duration: 0.12,
        volume: gain * 0.28,
        pan,
        low: 150 + Math.random() * 90,
        high: 580,
        attack: 0.008,
      });
      if (Math.random() < 0.34)
        noiseBurst({
          duration: 0.17,
          volume: gain * 0.14,
          pan,
          low: 760,
          high: 2350,
          delay: 0.035,
        });
    },
    foley(kind, intensity = 1, pan = 0) {
      const scale = Math.max(0, Math.min(1, intensity));
      if (!scale) return;
      if (kind === "gear")
        noiseBurst({
          duration: 0.11,
          volume: 0.055 * scale,
          pan,
          low: 900,
          high: 3600,
        });
      else if (kind === "cloth")
        noiseBurst({
          duration: 0.19,
          volume: 0.045 * scale,
          pan,
          low: 320,
          high: 1500,
          attack: 0.035,
        });
      else if (kind === "land")
        noiseBurst({
          duration: 0.16,
          volume: 0.09 * scale,
          pan,
          low: 110,
          high: 580,
          attack: 0.004,
        });
    },
    room(inside) {
      indoors = inside;
      weapons.room(inside);
      send.gain.setTargetAtTime(inside ? 1 : 0, ctx.currentTime, 0.085);
      wind.gain.setTargetAtTime(inside ? 0.024 : 0.11, ctx.currentTime, 0.45);
    },
  };
}
