import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 768 } });
  const errors = [];
  const outfits = new Set();
  p.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/\/(gray|flux)(-lobby)?\.glb$/.test(path)) outfits.add(path);
  });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 400));
  });
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const res = await r.fetch();
      await r.fulfill({
        response: res,
        body:
          (await res.text()) +
          `
 window.qaLobby={get ready(){return !swapTime},freeze(){for(const f of foes)f.delay=100},expire(){elapsed=119.99},get count(){return foes.length},get rules(){return rules.label},get blur(){return $("blur").value},
 outfit(){
   const skins=[];
   localCaster.root.traverse(o=>{if(o.isSkinnedMesh && o.material.name==="operator") skins.push(o.name)});
   const arms=viewAssets(weapon.art).rig.getObjectByName("FPArms");
   return [skins, renderer.properties.get(arms.material).uniforms?.grayJacket?.value];
 }};`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled");
  const headerStyle = (id) =>
    p.locator(id).evaluate((button) => {
      const surface = getComputedStyle(button);
      const key = getComputedStyle(button.querySelector("kbd"));
      return [
        surface.height, surface.font, surface.background, surface.border,
        surface.boxShadow, getComputedStyle(button.querySelector("b") ?? button).color,
        key.font, key.height, key.border, key.background,
      ];
    });
  const rangeStyle = await headerStyle("#localRange");
  assert.deepEqual(await headerStyle("#options"), rangeStyle);
  assert(await p.isVisible("#options svg"), "Lobby settings gear");
  assert(await p.isChecked("#hudCurve"));
  assert.equal(await p.inputValue("#bodycam"), "1");
  assert.equal(await p.inputValue("#frameLimit"), "60");
  assert.equal(await p.inputValue("#resolution"), "auto");
  const checkTitles = async (selector) => {
    const titles = await p.locator(selector).evaluateAll(async (items) => {
      await document.fonts.ready;
      return items.map((el) => {
        const family = getComputedStyle(el).fontFamily;
        return (
          family.startsWith('"Black Ridge Vector"') &&
          document.fonts.check('20px "Black Ridge Vector"') &&
          el.scrollWidth <= el.clientWidth + 1
        );
      });
    });
    assert(titles.length && titles.every(Boolean), selector);
  };
  await checkTitles(".brand, #identity, h1");
  if (await p.isVisible("#noticeDone")) await p.click("#noticeDone");
  const checkRatings = async () => {
    assert.deepEqual(
      await p.locator("#kit .weaponRatings span").allTextContents(),
      ["Damage", "Accuracy", "Range"],
    );
    const [bar, tab] = await Promise.all([
      p.locator("#kit .weaponRatings").boundingBox(),
      p.locator("#kit [aria-pressed=true]").boundingBox(),
    ]);
    assert(Math.abs(bar.x - tab.x) < 1 && bar.width <= tab.width + 1);
    assert(bar.y >= tab.y + tab.height);
  };
  const weaponBoxes = () =>
    p.locator("#kit img").evaluateAll((images) =>
      images.map((image) => {
        const { x, width } = image.getBoundingClientRect();
        return { x, width };
      }),
    );
  const before = await weaponBoxes();
  assert(Math.abs(before[0].width / before[1].width - 1.005 / 0.242) < 0.01);
  await checkRatings();
  await p.click('#kit [data-slot="1"]');
  await checkRatings();
  const after = await weaponBoxes();
  for (const [i, image] of after.entries()) {
    assert.equal(image.width, before[i].width);
    assert(image.x < before[i].x);
  }
  assert.equal(await p.getAttribute("#heroName", "data-slot"), "1");
  await p.keyboard.press("1");
  assert.equal(await p.getAttribute("#heroName", "data-slot"), "0");
  await p.keyboard.press("2");
  await p.keyboard.press("a");
  assert.equal(await p.getAttribute("#heroName", "data-slot"), "0");
  assert.equal(await p.textContent("#identity"), "Flint");
  assert.equal(
    await p.locator("#kit img").first().getAttribute("src"),
    "/view/loadout/shotgun.svg",
  );
  await p.keyboard.press("d");
  assert.equal(await p.textContent("#identity"), "Rook");
  await p.keyboard.press("Escape");
  await p.waitForSelector("#settings[open]");
  await p.keyboard.press("Escape");
  await p.waitForSelector("#settings", { state: "hidden" });
  const surface = (selector = "#play") => p.locator(selector).evaluate((el) => {
    const face = getComputedStyle(el, "::after");
    const flash = getComputedStyle(el, "::before");
    return {
      outline: getComputedStyle(el).backgroundColor,
      outer: getComputedStyle(el).clipPath,
      inner: face.clipPath,
      fill: face.backgroundImage,
      stripes: face.getPropertyValue("--stripes"),
      glow: face.boxShadow,
      sweep: flash.transform === "none" ? 0 : new DOMMatrix(flash.transform).m41,
    };
  });
  const normal = await surface();
  await p.hover("#play");
  await p.waitForTimeout(620);
  const hover = await surface();
  assert.match(hover.outer, /^polygon/);
  assert.match(hover.inner, /^polygon/);
  assert.match(hover.fill, /sector07\.jpg/);
  assert.notEqual(normal.outline, hover.outline);
  assert(hover.sweep > 0 && hover.sweep === -normal.sweep);
  await p.mouse.move(640, 360);
  const shot = async (name) => {
    await p.waitForTimeout(470);
    await p.screenshot({ path: "/tmp/" + name + ".jpg", quality: 92 });
  };
  await shot("deploy");
  await p.click("#size button");
  await p.click("#limit button:nth-child(2)");
  await p.click("#difficulty button:last-child");
  for (const [i, name, mag, hp] of [
    [2, "Flux", 36, 85],
    [4, "Flint", 6, 105],
    [3, "Vale", 12, 110],
  ]) {
    await p.click("#operator button:nth-child(" + i + ")");
    await shot(name);
    if (i === 2) await p.keyboard.press("Enter");
    else await p.click("#play");
    await p.waitForSelector("#life:visible");
    // Keep this loadout check independent of random Veteran encounters.
    await p.evaluate(() => window.qaLobby.freeze());
    await p.waitForFunction(
      ([h, m]) =>
        document.getElementById("hp").textContent === String(h) &&
        Number(document.getElementById("mag").textContent) === m,
      [hp, mag],
    );
    assert.equal(await p.evaluate(() => window.qaLobby.count), 4);
    assert.equal(await p.evaluate(() => window.qaLobby.rules), "Veteran");
    await shot(name + "Play");
    if (name === "Flux")
      assert.deepEqual(await p.evaluate(() => window.qaLobby.outfit()), [["gray"], 1]);
    await p.mouse.down({ button: "right" });
    await p.waitForTimeout(900);
    if (name === "Vale") {
      await p.waitForSelector("#scope.ready");
      await p.keyboard.down("d");
      await p.waitForSelector("#scope:not(.ready)");
      await p.keyboard.up("d");
      await p.waitForSelector("#scope.ready");
    }
    await shot(name + "Zoom");
    await p.mouse.down();
    await p.waitForTimeout(650);
    await p.mouse.up();
    await p.mouse.up({ button: "right" });
    const used = mag - Number(await p.innerText("#mag"));
    assert(i !== 2 ? used === 1 : used > 1);
    await p.keyboard.press("r");
    await p.keyboard.press("2");
    await p.waitForFunction(
      (m) =>
        window.qaLobby.ready &&
        Number(document.getElementById("mag").textContent) === m,
      15,
    );
    assert.equal(
      await p.textContent("#callsign").then((x) => x.split(" ")[0]),
      name,
    );
    await shot(name + "Backup");
    // The K–15 is shared. Switching away from Flux must restore full gloves.
    const suit = name === "Flux" ? "gray" : name.toLowerCase();
    assert.deepEqual(await p.evaluate(() => window.qaLobby.outfit()), [[suit], +(name === "Flux")]);
    await p.mouse.click(200, 200);
    await p.waitForFunction(
      (m) => Number(document.getElementById("mag").textContent) < m,
      15,
    );
    const left = await p.textContent("#mag");
    await p.keyboard.press("1");
    await p.waitForFunction(
      (m) =>
        window.qaLobby.ready &&
        Number(document.getElementById("mag").textContent) === m,
      mag - used,
    );
    await p.mouse.wheel(0, 90);
    await p.waitForFunction(
      (m) =>
        window.qaLobby.ready &&
        document.getElementById("mag").textContent === m,
      left,
    );
    if (i === 3) {
      await p.evaluate(() => window.qaLobby.expire());
      await p.waitForSelector("#summary:not(:empty)");
      assert.equal(await p.textContent("h1"), "Defeat");
      assert.equal(await p.locator("#start.completed.won").count(), 0);
      assert.deepEqual(await headerStyle("#options"), rangeStyle);
      assert(await p.isVisible("#options svg"), "After-action settings gear");
      await checkTitles("h1, #summary .tally > span");
      assert.match(
        await p.locator("#start").evaluate((s) => getComputedStyle(s).backgroundImage),
        /sector-report\.webp/,
      );
      const play = await surface(), back = await surface("#return");
      assert.equal(play.stripes, normal.stripes);
      assert.equal(play.glow, normal.glow);
      assert.match(play.outer, /^polygon/);
      assert.match(play.inner, /^polygon/);
      assert.equal(back.outer, play.outer);
      assert.equal(back.inner, play.inner);
      await shot("expired");
    } else {
      await p.keyboard.press("Escape");
      await p.waitForSelector("#return:visible");
      await shot("paused");
      await p.click("#play");
      await p.waitForSelector("#start", { state: "hidden" });
      await p.keyboard.press("Escape");
    }
    await p.click("#return");
    if (i !== 3) await p.click("#confirmExit");
    await p.waitForSelector("#setup:visible");
    console.log(name, used, "rounds used, returned to lobby");
  }
  assert.deepEqual([...outfits].sort(), ["/ridge/gray-lobby.glb", "/ridge/gray.glb"]);
  await p.click("#options");
  await p.selectOption("#frameLimit", "30");
  assert.equal(await p.textContent("#frameLimit option:checked"), "30 FPS");
  await p.selectOption("#blur", "0");
  await p.check("#hudSway");
  await p.uncheck("#hudCurve");
  await p.selectOption("#bodycam", "0.55");
  await p.selectOption("#quality", "1.45");
  await p.selectOption("#resolution", "adaptive");
  assert.equal(await p.inputValue("#resolution"), "adaptive");
  await p.selectOption("#quality", "1");
  assert.equal(await p.inputValue("#resolution"), "auto");
  assert(await p.isDisabled('#resolution option[value="adaptive"]'));
  await p.selectOption("#quality", "1.45");
  assert(await p.isEnabled('#resolution option[value="adaptive"]'));
  await p.selectOption("#resolution", "720");
  const checkSize = async (w, h) => {
    await p.waitForFunction(
      ([w, h]) => {
        const canvas = document.querySelector("body > canvas");
        return canvas.width === w && canvas.height === h;
      },
      [w, h],
    );
    assert.equal(await p.textContent("#renderSize"), w + " × " + h);
  };
  await checkSize(1200, 720);
  await p.click("#settings .settingsActions button");
  await p.click("#privateLobby");
  await p.fill("#partyName", "Ridge_07");
  await p.click("#soloTab");
  await p.reload();
  await p.waitForSelector("#play:enabled");
  await p.click("#privateLobby");
  assert.equal(await p.inputValue("#partyName"), "Ridge_07");
  await p.click("#soloTab");
  assert.equal(await p.textContent("#identity"), "Vale");
  assert.equal(await p.evaluate(() => window.qaLobby.blur), "0");
  assert(await p.isChecked("#hudSway"));
  assert(!(await p.isChecked("#hudCurve")));
  assert.equal(await p.inputValue("#bodycam"), "0.55");
  assert.equal(await p.inputValue("#frameLimit"), "30");
  assert.equal(await p.inputValue("#resolution"), "720");
  await checkSize(1200, 720);
  await p.setViewportSize({ width: 1024, height: 576 });
  await checkSize(1280, 720);
  await p.click("#options");
  await p.selectOption("#resolution", "native");
  await checkSize(1024, 576);
  await p.click("#settings .settingsActions button");
  await p.setViewportSize({ width: 900, height: 610 });
  await shot("compact");
  await checkRatings();
  await p.click('#kit [data-slot="1"]');
  await checkRatings();
  await p.click("#play");
  await p.waitForFunction(
    () => Number(document.getElementById("mag").textContent) === 15,
  );
  await p.waitForSelector("#life:visible");
  await p.keyboard.down("Tab");
  await p.waitForSelector("#liveStats .statrow.self");
  assert.match(await p.textContent("#liveStats .statrow.self strong"), /^Ridge_07 /);
  await p.keyboard.up("Tab");
  await shot("movement");
  for (const [curve, sway, name] of [
    [true, false, "projection"],
    [true, true, "immersive"],
    [false, false, "fixed"],
  ]) {
    await p.keyboard.press("Escape");
    await p.click("#options");
    await p.setChecked("#hudCurve", curve);
    await p.setChecked("#hudSway", sway);
    await p.click("#settings .settingsActions button");
    await p.click("#play");
    await p.waitForSelector("#life:visible");
    assert.equal(await p.isChecked("#hudCurve"), curve);
    assert.equal(await p.isChecked("#hudSway"), sway);
    await shot(name);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
