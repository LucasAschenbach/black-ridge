import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5173/credits.html");
  const levels = await page.evaluate(async () => {
    const { foley } = await import("/src/audio/foley.js");
    const result = {};
    for (const name of [
      "countdown",
      "redeploy",
      "pulse",
      "actor",
      "healthy",
      "short",
      "long",
      "injured",
      "recovered",
      "left",
      "right",
      "distant",
      "wet",
      "concrete",
      "slide",
      "landing",
      "vault",
    ]) {
      const ctx = new OfflineAudioContext(2, 44100, 44100);
      // Decode the real clips but isolate the effects from the ambient wind.
      const make = ctx.createBufferSource.bind(ctx);
      ctx.createBufferSource = () => {
        const src = make();
        const start = src.start.bind(src);
        src.start = (...args) => {
          if (!src.loop) start(...args);
        };
        return src;
      };
      const engine = foley(ctx, ctx.destination);
      const loaded = await Promise.race([
        engine.ready,
        new Promise((_, reject) =>
          setTimeout(() => reject(Error("audio load timeout")), 8000),
        ),
      ]);
      if (!loaded.every(Boolean)) throw Error("Missing sound");
      const water = { x: 21, z: -7 },
        dry = { x: -13, z: 3 };
      if (name === "countdown") engine.countdown(3);
      else if (name === "redeploy") engine.countdown(0);
      else if (name === "pulse" || name === "healthy") {
        engine.vitals(0.016, name === "pulse" ? 0.75 : 0);
        if (name === "pulse" && engine.pulse !== 1)
          throw Error("Missing visual heartbeat");
      } else if (name === "actor") engine.reaction(2, 3, -1, true, true);
      else if (name === "wet") engine.step(false, water, 1);
      else if (name === "concrete") {
        engine.room(true);
        engine.step(false, dry, 0);
      } else if (name === "slide") engine.skid(water);
      else if (name === "landing") engine.step(false, water, 0, true);
      else if (name === "vault") engine.step(false, dry, 0, true);
      else if (name === "left" || name === "right" || name === "distant")
        engine.enemyStep(
          0,
          0.9,
          name === "distant" ? 24 : 2,
          name === "left" ? -1 : 1,
          true,
        );
      else if (name === "injured") {
        engine.hurt();
        engine.update(0.25, false);
      } else if (name === "recovered") {
        engine.update(1, true);
        engine.update(4, false);
      } else
        for (let i = 0; i < (name === "short" ? 30 : 101); i++)
          engine.update(1 / 60, true);
      const rendered = await ctx.startRendering();
      result[name] = [0, 1].map((n) =>
        Math.sqrt(
          rendered.getChannelData(n).reduce((sum, v) => sum + v * v, 0) / 44100,
        ),
      );
    }
    return result;
  });
  console.log(levels);
  assert.equal(levels.healthy[0], 0);
  for (const cue of ["countdown", "redeploy"])
    assert(levels[cue].every((x) => x > 0.002 && x < 0.05));
  assert(levels.pulse.every((x) => x > 0.005 && x < 0.09));
  assert(levels.actor[0] > 0.001 && levels.actor[1] < 0.0001);
  assert.equal(levels.short[0] + levels.recovered[0] + levels.distant[0], 0);
  for (const key of ["wet", "concrete", "slide", "landing", "vault"])
    assert(
      levels[key].every((x) => x > 0.0003 && x < 0.08),
      key + " outside mix range",
    );
  assert(levels.long[0] > 0.001);
  assert(levels.injured[0] > 0.001);
  assert(levels.left[0] > 0.001 && levels.left[1] < 0.0001);
  assert(levels.right[1] > 0.001 && levels.right[0] < 0.0001);

  const puddleContacts = await page.evaluate(async () => {
    const { foley } = await import("/src/audio/foley.js");
    const ctx = new OfflineAudioContext(2, 44100, 44100);
    const response = await fetch("/audio/puddle-steps.ogg");
    const bank = await ctx.decodeAudioData(await response.arrayBuffer());
    const make = ctx.createBufferSource.bind(ctx);
    const takes = [];
    ctx.createBufferSource = () => {
      const source = make();
      const start = source.start.bind(source);
      source.start = (...args) => {
        if (source.loop) return;
        if (source.buffer.length === bank.length) takes.push(args[1]);
        start(...args);
      };
      return source;
    };
    const engine = foley(ctx, ctx.destination);
    if (!(await engine.ready).every(Boolean)) throw Error("Missing sound");
    function contact(x, z, run = 0) {
      engine.step(false, { x, z }, run);
      return takes.splice(0);
    }
    return [
      contact(12, 7.5), // Wet gravel at the loading apron
      contact(3.3, 7.5), // Standing water at the loading apron
      contact(8, 8, 1),
      contact(-13, 3), // Dry slab immediately after wet contacts
    ];
  });
  const [edge, walk, run, dry] = puddleContacts;
  assert(edge.length === 1 && edge[0] >= 0 && edge[0] < 3.2);
  assert(walk.length === 1 && walk[0] >= 3.2 && walk[0] < 6.4);
  assert(run.length === 1 && run[0] >= 6.4 && run[0] < 9.6);
  assert.deepEqual(dry, []);

  // Schedule a complete take on one offline clock. The quiet opening
  // catches leaked pump sounds when a reload is cancelled by a switch.
  const weapons = await page.evaluate(async () => {
    const { weaponAudio } = await import("/src/audio/weapon-audio.js");
    const { kits } = await import("/src/game/loadouts.js");
    const rate = 48000;
    const ctx = new OfflineAudioContext(2, 17 * rate, rate);
    let time = 0;
    const clock = new Proxy(ctx, {
      get(target, key) {
        if (key === "currentTime") return time;
        const value = target[key];
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const fx = weaponAudio(clock, ctx.destination);
    if (!(await fx.ready).every(Boolean))
      throw Error("Weapon bank decode failed");
    fx.handling("shotgun", "pumpForward", 0.37);
    time = 0.2;
    fx.cancel();
    const checks = [];
    for (const [i, kit] of kits.entries()) {
      time = 0.72 + 1.52 * i;
      const event = kit.scoped
        ? "dial"
        : kit.art === "shotgun"
          ? "shellIn"
          : "magIn";
      if (!fx.handling(kit, event)) throw Error(kit.art + " missing " + event);
      checks.push([kit.art + " " + event, time, time + 0.19, 0.003]);
      time += 0.3;
      if (!fx.shot(kit)) throw Error(kit.art + " missing report");
      checks.push([kit.art + " attack", time, time + 0.115, 0.09]);
    }
    time = 9.91;
    fx.room(true);
    for (let i = 0; i < 36; i++) {
      time = 10.16 + i * 0.068;
      fx.shot("mp5a5");
    }
    time = 13.95;
    fx.room(false);
    for (const [i, kit] of kits.entries()) {
      time = 14.15 + 0.4 * i;
      if (!fx.handling(kit, "checkGrip", 0, 0.79))
        throw Error(kit.art + " missing idle contact");
      checks.push([kit.art + " idle", time, time + 0.24, 0.014]);
    }
    const mix = await ctx.startRendering();
    function peak(from, to) {
      let max = 0;
      for (let c = 0; c < 2; c++) {
        const pcm = mix.getChannelData(c);
        for (let i = Math.round(from * rate); i < Math.round(to * rate); i++)
          max = Math.max(max, Math.abs(pcm[i]));
      }
      return max;
    }
    return {
      cancelled: peak(0, 0.71),
      burst: peak(10.16, 13),
      contacts: checks.map(([name, start, end, min]) => [
        name,
        peak(start, end),
        min,
      ]),
    };
  });
  assert.equal(weapons.cancelled, 0, "cancelled pump stroke");
  assert(
    weapons.burst > 0.1 && weapons.burst < 0.99,
    "indoor burst outside mix range",
  );
  for (const [name, peak, min] of weapons.contacts)
    assert(peak > min && peak < 0.99, name + " peak " + peak);
  console.log("Weapon mix", weapons);
  // Keep the scout's low end and outdoor decay audible, even after the
  // mix compressor. Force the sample picker through all four dry takes.
  const shots = await page.evaluate(async () => {
    const { weaponAudio } = await import("/src/audio/weapon-audio.js");
    const { kits } = await import("/src/game/loadouts.js");
    const { weaponCues } = await import("/src/audio/weapon-cues.js");
    const rate = 44100;
    const count = weaponCues.sniper.sniperShot.length;
    // Let the longest pitched ridge return die out before the next shot.
    const spacing = 5.5;
    const ctx = new OfflineAudioContext(2, rate * spacing * count, rate);
    let time = 0;
    const clock = new Proxy(ctx, {
      get(target, key) {
        if (key === "currentTime") return time;
        const v = target[key];
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const lows = ctx.createBiquadFilter();
    lows.type = "lowpass";
    lows.frequency.value = 205;
    const fx = weaponAudio(clock, lows);
    lows.connect(ctx.destination);
    if (!(await fx.ready).every(Boolean)) throw Error("Missing rifle reports");
    const prior = Math.random;
    try {
      Math.random = () => 0.24;
      for (let i = 0; i < count; i++) {
        time = 0.05 + spacing * i;
        fx.shot(kits.find((k) => k.art === "vss"));
      }
    } finally {
      Math.random = prior;
    }
    const pcm = (await ctx.startRendering()).getChannelData(0);
    function rms(start, length) {
      const frame = pcm.subarray(
        Math.round(start * rate),
        Math.round((start + length) * rate),
      );
      return Math.sqrt(frame.reduce((n, x) => n + x * x, 0) / frame.length);
    }
    return Array.from({ length: count }, (_, i) => [
      rms(spacing * i + 0.06, 0.106),
      rms(spacing * i + 0.56, 0.34),
      rms(spacing * i + 2.45, 0.45),
      rms(spacing * i + 5.2, 0.2),
    ]);
  });
  for (const [attack, echo, tail, silence] of shots) {
    assert(attack > 0.135, "S–12 missing pressure");
    assert(
      echo > 0.006 && echo < attack * 0.32,
      "S–12 outdoor return outside mix range",
    );
    assert(tail > 0.00055 && tail < echo * 0.27, "S–12 ridge echo should recede");
    assert(silence < 0.00001, "S–12 decay leaked into the next cue");
  }
  console.log("S–12 low-band RMS", shots);
} finally {
  await browser.close();
}
