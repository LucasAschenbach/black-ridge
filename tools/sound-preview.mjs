import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.route(
    (u) => u.pathname === "/src/audio/foley.js",
    async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        body: (await response.text()).replaceAll(
          "ctx.currentTime",
          "window.simTime",
        ),
      });
    },
  );
  await page.goto("http://127.0.0.1:5173/credits.html");
  const pcm = await page.evaluate(async () => {
    const { foley } = await import("/src/audio/foley.js");
    const ctx = new OfflineAudioContext(2, 44100 * 12, 44100);
    window.simTime = 0;
    const engine = foley(ctx, ctx.destination);
    if (!(await engine.ready).every(Boolean)) throw Error("Missing audio");
    // Dry approach, sprint through shallow water, skid, then into the turbine hall.
    for (let i = 0; i < 720; i++) {
      const t = (window.simTime = i / 60),
        running = i >= 156 && i < 336;
      const position = {
        x: t < 3 ? 0 : t < 7 ? 21 : 13,
        z: t < 3 ? 19 - t * 2 : -7,
      };
      if (i === 420) engine.room(true);
      engine.update(1 / 60, running, position, 0);
      if (i === 336) engine.skid(position);
      if (
        i < 156
          ? i % 27 === 12
          : running
            ? i % 16 === 0
            : i > 400 && i < 620 && i % 30 === 0
      )
        engine.step(false, position, +running);
      if (i > 540 && i % 31 === 0)
        engine.enemyStep(1, 0.83, 4, (640 - i) / 110, true, position);
    }
    const out = await ctx.startRendering(),
      l = out.getChannelData(0),
      r = out.getChannelData(1);
    const shorts = new Int16Array(out.length * 2);
    for (let i = 0; i < out.length; i++) {
      if (Math.max(Math.abs(l[i]), Math.abs(r[i])) > 1) throw Error("Clipping");
      shorts[2 * i] = l[i] * 32767;
      shorts[2 * i + 1] = r[i] * 32767;
    }
    const bytes = new Uint8Array(shorts.buffer);
    let data = "";
    for (let i = 0; i < bytes.length; i += 8192)
      data += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(data);
  });
  execFileSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-f",
      "s16le",
      "-ar",
      "44100",
      "-ac",
      "2",
      "-i",
      "-",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-y",
      "previews/footsteps.m4a",
    ],
    { input: Buffer.from(pcm, "base64") },
  );
} finally {
  await browser.close();
}
