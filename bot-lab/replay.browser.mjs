import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { receiveRecording } from "../tools/collect-recordings.mjs";
import { unpack } from "../recording/codec.js";
import { extract } from "../training/convert.mjs";
import assert from "node:assert/strict";
const dir = await mkdtemp(join(tmpdir(), "lab-replay-"));
const server = await createServer({
  mode: "lab",
  server: { host: "127.0.0.1", port: 5197, strictPort: true },
  plugins: [
    {
      name: "isolated-replays",
      enforce: "pre",
      configureServer(s) {
        s.middlewares.use(
          "/api/lab/replays",
          receiveRecording(dir, null, true),
        );
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 720, height: 480 } });
  p.on("pageerror", console.error);
  p.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url().slice(0, 120));
  });
  const run = process.argv[2] || "20261220-084726-ed4445";
  await p.goto(
    "http://127.0.0.1:5197/?policy=" + run + "&count=7&mode=tdm&loadout=2",
    { waitUntil: "domcontentloaded" },
  );
  await p.waitForSelector("#play:enabled", { timeout: 90000 });
  await p.click("#play");
  await p.keyboard.down("w");
  await p.waitForTimeout(6000);
  await p.keyboard.up("w");
  await p.evaluate(() => document.exitPointerLock());
  const response = p.waitForResponse(
    (r) => r.url().includes("/api/lab/replays/"),
    { timeout: 12000 },
  );
  await p.evaluate(() => document.getElementById("return").click());
  const res = await response;
  assert.equal(res.status(), 200);
  const { id } = await res.json();
  const data = await readFile(join(dir, id + ".brg"));
  const { meta, streams } = await unpack(new Blob([data]));
  assert.equal(meta.checkpoint.run, run);
  assert.equal(meta.online, false);
  assert.deepEqual(meta.checkpoint.neuralSeats, [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(meta.checkpoint.operators.slice(1), Array(7).fill(2));
  assert.deepEqual(
    [...new Set(streams.world.filter((a) => a.human).map((a) => a.id))],
    [0],
  );
  assert.equal(new Set(streams.world.map((a) => a.id)).size, 8);
  const result = extract(data);
  console.log(
    "Checkpoint replay",
    id,
    meta.end,
    streams.inputs.length,
    streams.observations.length,
    result.rows.length,
    "training rows",
  );
  assert.equal(result.checkpoint.run, run);
  assert(result.rows.length > 0);
  await p.click("#options");
  await p.click("#recOpen");
  await p.uncheck("#recEnable");
  await p.click(".settingsActions button");
  await p.click("#play");
  await p.waitForTimeout(2500);
  await p.evaluate(() => document.getElementById("return").click());
  await p.waitForTimeout(700);
  assert.deepEqual(await readdir(dir), [id + ".brg"]);
  assert.deepEqual(
    await p.evaluate(async () =>
      (await (await import("/recording/storage.js")).list()).map((r) => r.id),
    ),
    [id],
  );
  console.log("Recording disabled for second match");
  assert(streams.inputs.some((i) => i.mask));
} finally {
  await browser.close();
  await server.close();
}
