import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5173/credits.html");
  const levels = await page.evaluate(async () => {
    const { foley } = await import("/foley.js");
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
} finally {
  await browser.close();
}
