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
    const ctx = new OfflineAudioContext(2, 44100 * 18, 44100);
    window.simTime = 0;
    const make = ctx.createBufferSource.bind(ctx);
    ctx.createBufferSource = () => {
      const src = make(),
        start = src.start.bind(src);
      src.start = (...args) => {
        if (!src.loop) start(...args);
      };
      return src;
    };
    const engine = foley(ctx, ctx.destination);
    if (!(await engine.ready).every(Boolean)) throw Error("Missing audio");
    // Isolate the voice bus for review without the constant wind loop.
    window.simTime = 0;
    for (let i = 0; i < 1080; i++) {
      window.simTime = i / 60;
      if (i === 600) engine.hurt();
      engine.update(1 / 60, i < 360);
      if (i === 1000) engine.reaction(1, 4, -0.72, true, false, true);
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
      "-af",
      "volume=12dB",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-y",
      "previews/breathing.m4a",
    ],
    { input: Buffer.from(pcm, "base64") },
  );
} finally {
  await browser.close();
}
