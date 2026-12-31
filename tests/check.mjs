import { checkSpillway } from "../tools/routes.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 740 },
  });
  const errors = [];
  page.on("pageerror", console.error);
  page.on("requestfailed", (r) => console.log(r.url(), r.failure()));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (m) => {
    if (/Shader Error|INVALID_OPERATION|program not valid/.test(m.text()))
      errors.push(m.text().slice(0, 500));
    console.log(m.text().slice(0, 300));
  });
  // Inject test-only access to the player camera. No debug hook ships with the game.
  if (!process.env.GAME_URL)
    await page.route(
      (url) => url.pathname === "/src/main.js",
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          body:
            (await response.text()) +
            `
      window.qa={blocks,
       holdTarget(){
        // This check deliberately stands in the open through a screenshot,
        // a kill and a full reload. Isolate the weapon from live crossfire.
        for(const f of foes)f.delay=100;
        const target=foes[0];
        target.p.set(target.x,0,target.z);
        const steer=target.brain.steer.bind(target.brain);
        target.brain.steer=(...args)=>({...steer(...args),vx:0,vz:0});
       },
       route(x,z,angle=0){
        if(!open(x,z,.37))throw Error("Invalid route start");
        motion.reset(x,z);pos.set(x,1.65,z);yaw=angle;pitch=0;aim=false;fire=false;
        for(const f of foes)f.delay=100;
       },
       get pos(){return pos.toArray()},
       finish(){
        score=foes.length-1;
        const target=foes[0];
        target.hp=1;
        target.p.set(0,0,11);
        pos.set(0,1.65,19);
        confirmHit(target,100,false,target.p.clone().add(new T.Vector3(0,1.36,0)));
        hud();
       },
       get ready(){return zoom>.97},
       get active(){return active},
       get jump(){return motion.height},get slide(){return motion.slide},get vault(){return !!motion.vault},get lean(){return motion.lean},get speed(){return motion.velocity.length()}
      };
    `,
        });
      },
    );
  await page.goto(process.env.GAME_URL || "http://127.0.0.1:5173");
  await page.waitForSelector("#play:enabled");
  await page.waitForTimeout(1100);
  await page.screenshot({ path: "/tmp/blackridge.jpg" });
  await page.click("#play");
  // Isolate the hit/reload check from randomized sidesteps during screenshots.
  if (!process.env.GAME_URL) await page.evaluate(() => window.qa.holdTarget());
  await page.evaluate(() =>
    document.dispatchEvent(
      new MouseEvent("mousemove", {
        movementX: -44,
        movementY: 3,
        bubbles: true,
      }),
    ),
  );
  await page.mouse.down({ button: "right" });
  if (!process.env.GAME_URL) await page.waitForFunction(() => window.qa.ready);
  else await page.waitForTimeout(850);
  await page.waitForSelector("#protection", { state: "hidden" });
  await page.screenshot({ path: "/tmp/aim.jpg" });
  await page.mouse.down();
  await page.waitForFunction(
    () => document.querySelector("#count").textContent.startsWith("1"),
    null,
    { timeout: 6500 },
  );
  await page.mouse.up();
  assert(
    ["critical", "kill"].includes(await page.getAttribute("#hit", "data-kind")),
  );
  assert.match(await page.textContent("#award"), /^\+(100|150)$/);
  assert(Number(await page.locator("#mag").innerText()) < 30);
  await page.keyboard.press("r");
  await page.waitForFunction(
    () => document.querySelector("#mag").textContent === "30",
  );
  console.log(await page.locator("#ammo").innerText());
  assert.equal(await page.locator("#count").innerText(), "1 / 8");
  await page.mouse.up({ button: "right" });
  if (!process.env.GAME_URL) {
    for (const [x, z, name] of [
      [-12, 11, "Freight hall"],
      [14, 0.5, "Turbine hall"],
    ]) {
      await page.evaluate(([x, z]) => window.qa.route(x, z), [x, z]);
      await page.keyboard.down("w");
      await page.waitForFunction((z) => window.qa.pos[2] < z - 4, z, {
        timeout: 7500,
      });
      await page.keyboard.up("w");
      assert.equal(await page.locator("#zone").textContent(), name);
      await page.screenshot({ path: "/tmp/" + name.split(" ")[0] + ".jpg" });
      await page.keyboard.down("c");
      await page.waitForFunction(() => window.qa.pos[1] < 1.14);
      await page.keyboard.up("c");
      await page.keyboard.press("Space");
      await page.waitForFunction(() => window.qa.jump > 0.5);
      await page.waitForFunction(() => window.qa.jump === 0);
      await page.keyboard.down("w");
      await page.waitForFunction((z) => window.qa.pos[2] < z - 15, z, {
        timeout: 10000,
      });
      await page.keyboard.up("w");
      console.log(name, "traversal, crouch, jump passed");
    }
  }
  if (!process.env.GAME_URL) {
    checkSpillway(await page.evaluate(() => window.qa.blocks));
    await page.evaluate(() => window.qa.route(23.3, -7, Math.PI / 2));
    await page.keyboard.down("w");
    await page.waitForFunction(() => window.qa.pos[0] < 17.3);
    await page.keyboard.up("w");
    assert.equal(await page.locator("#zone").textContent(), "Turbine hall");
    console.log("Spillway collision, navigation and east entrance passed");
    await page.evaluate(() => window.qa.route(0, 19));
    await page.keyboard.down("q");
    await page.waitForFunction(() => window.qa.lean < -0.95);
    assert((await page.evaluate(() => window.qa.pos[0])) < -0.5);
    await page.keyboard.up("q");
    await page.keyboard.down("e");
    await page.waitForFunction(() => window.qa.lean > 0.95);
    await page.keyboard.up("e");
    await page.waitForFunction(() => Math.abs(window.qa.lean) < 0.02);
    await page.keyboard.down("w");
    await page.keyboard.down("Shift");
    await page.waitForFunction(() => window.qa.speed > 6.4);
    await page.keyboard.down("c");
    await page.waitForFunction(
      () => window.qa.slide > 0 && window.qa.pos[1] < 1.04,
    );
    await page.keyboard.up("c");
    await page.keyboard.press("Space");
    await page.waitForFunction(
      () => window.qa.jump > 0.38 && window.qa.slide === 0,
    );
    await page.keyboard.up("w");
    await page.keyboard.up("Shift");
    await page.waitForFunction(() => window.qa.jump === 0);
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", {code: "KeyY", key: "z"})));
    await page.waitForFunction(() => window.qa.pos[1] < .5);
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keyup", {code: "KeyY", key: "z"})));
    await page.keyboard.press("z");
    await page.waitForFunction(() => window.qa.pos[1] > 1.6);
    await page.evaluate(() => window.qa.route(-4, 13.42));
    await page.keyboard.down("w");
    await page.keyboard.press("Space");
    await page.waitForFunction(() => window.qa.vault);
    await page.keyboard.up("w");
    await page.waitForFunction(() => !window.qa.vault);
    assert((await page.evaluate(() => window.qa.pos[2])) < 11.15);
    console.log("Lean, sprint, slide, jump cancel and barrier vault passed");
    await page.keyboard.down("Tab");
    await page.waitForSelector("#overview:visible");
    await page.screenshot({ path: "/tmp/board.jpg" });
    await page.keyboard.up("Tab");
    await page.evaluate(() => window.qa.finish());
    await page.waitForSelector("#finale:visible");
    assert.equal(await page.textContent("#finale strong"), "Final shot");
    await page.waitForSelector("#summary:not(:empty)");
    assert.equal(await page.textContent("#start h1"), "Victory");
    await page.click("#play");
    await page.waitForFunction(
      () => document.querySelector("#count").textContent === "0 / 8",
    );
  }
  await page.keyboard.press("Escape");
  await page.waitForSelector("#play");
  await page.click("#options");
  await page.selectOption("#quality", "0.75");
  await page.locator("#vol").fill("45");
  await page.locator("#fov").fill("74");
  await page.click("#controlsTab");
  await page.locator("#ads").fill("62");
  await page.locator("#sens").fill("110");
  await page.click('[aria-controls="padSettings"]');
  await page.locator("#stickSens").fill("125");
  assert.equal(await page.inputValue("#sens"), "110");
  await page.click("#settings .settingsActions button");
  assert.equal(
    await page.evaluate(() => localStorage.getItem("blackridge.vol")),
    "45",
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("blackridge.sens")),
    "110",
  );
  assert.equal(
    await page.locator("body > canvas").getAttribute("width"),
    "900",
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
