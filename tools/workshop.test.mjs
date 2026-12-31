import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 850 } });
  const errors = [];
  await p.addInitScript(() => {
    window.musicPlays = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      if (this.src.endsWith(".mp3")) window.musicPlays.push(this);
      return play.apply(this, args);
    };
  });
  p.on("pageerror", (e) => {
    errors.push(e);
    console.log(e.message, e.stack?.slice(0, 300));
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 220));
  });
  p.setDefaultTimeout(8500);
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        body:
          (await response.text()) +
          `
window.dropTargets=()=>foes.forEach(f=>confirmHit(f,300,false,f.p));
window.testState=()=>({active,hp,score,elapsed,targets:foes.map(f=>[f.p.x,f.p.z,f.hp,f.lives]),range:trial?.range,trial:!!trial,mode:!!match,weapon:weapon.weapon,damage:weapon.damage,cover:blocks.length-originalBlocks,x:pos.x,z:pos.z,angle:yaw,fov:camera.fov,zone:match?.zone,clear:open(1,15,.3),fog:world.fog.density});
`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  const snap = async (n) => {
    await p.waitForTimeout(380);
    await p.screenshot({ path: "/tmp/benchwork" + n + ".jpg", quality: 92 });
  };
  const state = () => p.evaluate(() => window.testState());
  await snap(0);
  await p.keyboard.press("F2");
  await p.waitForSelector("#workshop[open]");
  await p.waitForFunction(() => window.musicPlays.every((el) => el.paused));
  const musicAtEntry = await p.evaluate(() => window.musicPlays.length);
  await snap(1);
  await p.locator('[aria-label="Base damage value"]').fill("46");
  await p.keyboard.press("Enter");
  const download = p.waitForEvent("download");
  await p.click("#exportEdit");
  const path = await (await download).path();
  await p.click("#resetEdit");
  assert.equal(await p.inputValue('[aria-label="Base damage"]'), "35");
  await p.setInputFiles("#workFile", path);
  await p.waitForFunction(
    () => document.querySelector('[aria-label="Base damage"]').value === "46",
  );
  assert.equal((await state()).damage, 46);
  await p.click("#testEdit");
  const started = await state();
  assert.equal(started.range, true);
  await p.waitForFunction(() => window.testState().elapsed > 0.5);
  await p.waitForSelector("#frameStats:visible");
  assert.match(await p.textContent("#frameRate"), /\d+ FPS/);
  assert.match(await p.textContent("#frameTimes"), /P95 \d+\.\d ms/);
  assert.match(await p.textContent("#frameWork"), /[1-9]\d* draws/);
  assert.match(await p.textContent("#frameSubmit"), /Submit \d+\.\d ms/);
  assert.match(await p.textContent("#frameGPU"), /(GPU|Peak) \d+\.\d ms/);
  assert.match(await p.textContent("#frameOutput"), /\d+×\d+/);
  assert.match(await p.textContent("#frameScale"), /^World \d+%$/);
  assert(await p.locator("#frameHistory").evaluate((plot) => {
    const ctx = plot.getContext("2d");
    const pixels = ctx.getImageData(0, 0, plot.width, plot.height).data;
    return pixels.some((channel, i) => i % 4 === 3 && channel === 255);
  }));
  await p.keyboard.press("F3");
  assert(await p.isHidden("#frameStats"));
  await p.keyboard.press("F3");
  await p.waitForSelector("#frameStats:visible");
  assert.equal(await p.evaluate(() => window.musicPlays.length), musicAtEntry);
  assert.deepEqual((await state()).targets, started.targets);
  await p.evaluate(() => window.dropTargets());
  await p.waitForFunction(() =>
    window.testState().targets.every((t) => t[3] === 1),
  );
  const loop = await state();
  assert.equal(loop.score, started.targets.length);
  assert.equal(loop.hp, started.hp);
  assert.ok(loop.active);
  assert.deepEqual(
    loop.targets.map((t) => t.slice(0, 3)),
    started.targets.map((t) => t.slice(0, 3)),
  );
  await p.keyboard.press("F2");
  await p.waitForSelector("#workshop[open]");
  await p.click('[data-page="1"]');
  const grid = await p.locator("#plan").boundingBox();
  const place = async (x, z) => {
    await p.mouse.click(
      grid.x + ((x + 33) * grid.width) / 60,
      grid.y + ((z + 24) * grid.height) / 48,
    );
    console.log(await p.textContent("#workNote"));
  };
  await place(0, 17);
  await p.click('[data-tool="6"]');
  await place(1, 15);
  await p.click('[data-tool="1"]');
  await place(0, 8);
  await snap(2);
  await p.click('[data-page="2"]');
  await p.locator('[aria-label="Vertical FOV"]').fill("80");
  await snap(3);
  const before = await state();
  assert.equal(before.score, loop.score);
  assert.equal(before.z, 19);
  assert.ok(before.fov >= 80);
  await p.selectOption("#workMode", "2");
  await p.click("#restartEdit");
  console.log(await state(), await p.textContent("#workNote"));
  await snap(4);
  const test = await state();
  assert(await p.isHidden("#frameStats"));
  await p.keyboard.press("F3");
  await p.waitForSelector("#frameStats:visible");
  assert.equal(test.trial, true);
  assert.equal(test.cover, 1);
  assert.equal(test.damage, 46);
  assert.equal(test.clear, false);
  assert.equal(test.zone.z, 8);
  assert.equal(test.z, 17);
  assert.ok(test.fov >= 80);
  await p.keyboard.press("F2");
  await p.waitForSelector("#workshop[open]");
  await p.click('[data-page="1"]');
  await p.click("#resetEdit");
  await p.click('[data-page="0"]');
  await p.click('[data-kit="5"]');
  await p.click("#restartEdit");
  assert.equal((await state()).weapon, "Onyx–8");
  assert.equal((await state()).cover, 0);
  await p.keyboard.press("Escape");
  await p.click("#return");
  await p.click("#play");
  await snap(5);
  console.log(await state());
  assert.equal((await state()).trial, false);
  assert.equal((await state()).damage, 35);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
