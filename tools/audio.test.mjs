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
  // Render every S–12 take through the game compressor. Compare the
  // same rifle outdoors, indoors and at another player's position.
  const shots = await page.evaluate(async () => {
    const { weaponAudio } = await import("/src/audio/weapon-audio.js");
    const { kits } = await import("/src/game/loadouts.js");
    const { weaponCues } = await import("/src/audio/weapon-cues.js");
    const rate = 44100;
    const count = weaponCues.sniper.sniperShot.length;
    const scout = kits.find((k) => k.art === "vss");
    const spacing = 1.6;
    const ctx = new OfflineAudioContext(2, rate * spacing * (count + 5), rate);
    let time = 0;
    const clock = new Proxy(ctx, {
      get(target, key) {
        if (key === "currentTime") return time;
        const v = target[key];
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const fx = weaponAudio(clock, ctx.destination);
    if (!(await fx.ready).every(Boolean)) throw Error("Missing rifle reports");
    const start = (i) => 0.35 + spacing * i;
    const prior = Math.random;
    try {
      // Rotate to the next take each time.
      Math.random = () => 0.24;
      fx.room(false);
      for (let i = 0; i < count; i++) {
        time = start(i);
        fx.shot(scout);
      }
      time = start(count) - 0.35;
      fx.room(true);
      time = start(count);
      fx.shot(scout);
      time = start(count + 1) - 0.35;
      fx.room(false);
      time = start(count + 1);
      fx.other("vss", 3, true, 0.75, 0.56);
      time = start(count + 2);
      fx.other("vss", 3, false, 0.75, 0.56 * 0.55);
      time = start(count + 3);
      fx.other("vss", 24, true, 0.75, 0.2);
      time = start(count + 4);
      fx.shot("scarl");
    } finally {
      Math.random = prior;
    }
    const mix = await ctx.startRendering();
    function rms(i, offset, length, ear = 0) {
      const t = start(i) + offset;
      const frame = mix
        .getChannelData(ear)
        .subarray(Math.round(t * rate), Math.round((t + length) * rate));
      return Math.sqrt(frame.reduce((n, x) => n + x * x, 0) / frame.length);
    }
    // Check the body of the report independently of the high-frequency crack.
    function bass(i) {
      const alpha = 1 - Math.exp((-2 * Math.PI * 180) / rate);
      const first = Math.round(start(i) * rate);
      const frame = mix.getChannelData(0).subarray(first, first + rate / 10);
      let low = 0,
        energy = 0;
      for (const x of frame) {
        low += alpha * (x - low);
        energy += low * low;
      }
      return Math.sqrt(energy / frame.length);
    }
    return {
      yard: Array.from({ length: count }, (_, i) => ({
        attack: rms(i, 0, 0.1),
        bass: bass(i),
        reflection: rms(i, 0.115, 0.115),
        decay: rms(i, 0.26, 0.16),
        next: rms(i, scout.interval, 0.22),
      })),
      hall: rms(count, 0.26, 0.16),
      nearLeft: rms(count + 1, 0, 0.1),
      nearRight: rms(count + 1, 0, 0.1, 1),
      blocked: rms(count + 2, 0, 0.1, 1),
      far: rms(count + 3, 0, 0.1, 1),
      rifle: rms(count + 4, 0, 0.1),
    };
  });
  console.log("S–12 RMS", shots);
  assert.equal(shots.yard.length, 4);
  for (const { attack, bass, reflection, decay, next } of shots.yard) {
    assert(
      attack > shots.rifle * 1.1 && attack < shots.rifle * 1.75,
      "S–12 attack relative to AR–7",
    );
    assert(bass > attack * 0.45 && bass < attack * 0.8, "S–12 low end");
    assert(
      reflection > attack * 0.1 && reflection < attack * 0.42,
      "S–12 yard return",
    );
    assert(
      decay < reflection * 0.6 && decay < shots.hall * 0.85,
      "S–12 should linger longer indoors",
    );
    assert(
      next < attack * 0.07 && next < decay * 0.55,
      "S–12 echo masking the next shot",
    );
  }
  assert(shots.nearRight > shots.nearLeft * 2, "S–12 shot panning");
  for (const level of [shots.blocked, shots.far])
    assert(level > 0.001 && level < shots.nearRight * 0.6, "S–12 attenuation");
} finally {
  await browser.close();
}
