import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.on("console", (e) => {
    if (e.type() === "error") console.log(e.text().slice(0, 200));
  });
  const base = "http://127.0.0.1:5190";
  // Keep synthetic test matches out of the replay archive.
  await p.context().route("**/*.brg", (r) =>
    r.request().method() === "PUT" ? r.abort() : r.fallback(),
  );
  const privateFile = await p.request.get(base + "/.bot-lab/datasets/current");
  assert(!privateFile.ok());
  await p.goto(base + "/bot-lab/");
  await p.click("#ranking");
  await p.getByRole("button", { name: "Simulation", exact: true }).click();
  await p.waitForSelector("#inspect h2", { timeout: 10000 });
  assert.match(await p.innerText("#inspect h2"), /^(GRU|LSTM) policy$/);
  await p.selectOption("#count", "0");
  await p.selectOption("#mode", "tdm");
  await p.selectOption("#actor", "1");
  assert.equal(await p.innerText("#inspect h2"), "Haze · Trickster");
  assert.match(await p.innerText("#inspect"), /Rook · AR–7/);
  assert.match(await p.innerText("#inspect"), /30 \/ 30/);
  await p.selectOption("#camera", "follow");
  assert(await p.isVisible("#map"));
  await p.click("#nextTactic");
  await p.waitForFunction(() =>
    document.querySelector("#nextTactic").textContent.includes("Next"),
  );
  assert.match(await p.innerText("#inspect"), /Plan age/);
  const tactic = await p.inputValue("#scrub");
  assert(+tactic > 0);
  await p.click("#back");
  await p.click("#nextTactic");
  await p.waitForFunction(
    (t) => document.querySelector("#scrub").value === t,
    tactic,
  );
  await p.selectOption("#mode", "hardpoint");
  await p.selectOption("#camera", "map");
  await p.selectOption("#count", "8");
  assert(await p.isHidden("#nextTactic"));
  assert.equal(
    await p
      .locator("#actor option")
      .filter({ hasText: /GRU|LSTM/ })
      .count(),
    8,
  );
  await p.click("#next");
  await p.selectOption("#actor", "1");
  await p.waitForSelector("meter");
  await p.selectOption("#count", "1");
  await p.click("#next");
  await p.waitForSelector("meter");
  await p.click("#play");
  await p.waitForFunction(() => +document.querySelector("#scrub").value >= 25);
  await p.click("#play");
  await p.screenshot({ path: "/tmp/ridge-lab.png", fullPage: true });
  await p.selectOption("#camera", "orbit");
  await p.waitForSelector("#spatial:visible");
  await p.screenshot({ path: "/tmp/ridge-orbit.png" });
  await p.selectOption("#camera", "pov");
  await p.click("#next");
  await p.selectOption("#camera", "map");
  await p.click("#save");
  await p.selectOption("#marks", "");
  await p.selectOption("#scene", "behind");
  assert.match(await p.innerText("#inspect"), /None/);
  await p.click("#reset");
  await p.selectOption("#marks", "0");
  assert.equal(await p.inputValue("#scene"), "match");
  await p.getByText("Evaluation", { exact: true }).first().click();
  await p.click("#runEval");
  await p.waitForSelector("#evaluation table");
  await p.waitForSelector("#runEval:enabled");
  await p.getByText("Dataset", { exact: true }).first().click();
  await p.selectOption("#filter", "tdm");
  assert(await p.locator("#files tbody tr").count());
  await p.locator("[data-clip]").first().click();
  await p.waitForSelector("#clip input");
  await p.locator("#clip input").fill("4");
  assert.match(await p.innerText("#clip"), /Recorded controls/i);
  await p.getByText("Training", { exact: true }).first().click();
  await p.waitForSelector(".plot");
  await p.getByText("Simulation", { exact: true }).first().click();
  const take = await p.getAttribute("#takeover", "href");
  await p.selectOption("#count", "8");
  await p.click("#launch");
  assert.equal(await p.inputValue("#matchForm [name=count]"), "7");
  await p.selectOption("#matchForm [name=mode]", "tdm");
  await p.context().route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        body:
          (await response.text()) +
          `
          window.pauseLab = pause;
          window.inspectLab = () => {
            const f = network?.latest;
            return [f?.tick, f?.actors.filter(a=>a.agent).length, rec.active, f?.ack,
              network?.room?.localSimulation, f?.game, f?.nextOperator,
              network?.room?.checkpoint?.seed, f?.actors.filter(a=>a.agent).map(a=>a.operator)];
          };`,
      });
    },
  );
  const [game] = await Promise.all([
    p.context().waitForEvent("page"),
    p.click("#startMatch"),
  ]);
  await game.waitForSelector("#play:enabled");
  assert.equal(
    await game.getAttribute("#mode [data-mode=tdm]", "aria-pressed"),
    "true",
  );
  assert.equal(await game.innerText("#neuralSeats [aria-pressed=true]"), "7");
  await game.click("#mode [data-mode=domination]");
  await game.click("#neuralSeats button:nth-child(4)");
  await game.click("#difficulty button:nth-child(3)");
  await game.click("#dominationDuration button:nth-child(2)");
  await game.click("#dominationLimit button:first-child");
  await game.selectOption("#labLoadout", "1");
  await game.fill("#labSeed", "42");
  await game.click("#play");
  await game.waitForFunction(() => window.inspectLab()[0] >= 60);
  const state = await game.evaluate(() => window.inspectLab());
  console.log("Playtest", state);
  assert.equal(state[1], 4);
  assert(state[2]);
  assert(state[3] > 0);
  assert(state[4]);
  assert.equal(state[5].mode, "domination");
  assert.equal(state[5].duration, 180);
  assert.equal(state[5].limit, 50);
  assert.equal(state[7], 42);
  assert.deepEqual(state[8], [1, 1, 1, 1]);
  await game.evaluate(() => window.pauseLab());
  await game.click("#respawnOperators button:nth-child(4)");
  await game.waitForFunction(() => window.inspectLab()[6] === 3);
  await game.click("#respawnOperators button:first-child");
  await game.waitForFunction(() => window.inspectLab()[6] === undefined);
  await game.close();
  await p.goto(new URL(take, base).href);
  await p.waitForSelector("#play:enabled");
  assert(await p.isHidden("#rules"));
  assert(await p.isVisible("#objectiveHelp a"));
  await p.click("#play");
  await p.waitForFunction(
    () =>
      window.inspectLab()[0] >=
      Number(new URLSearchParams(location.search).get("at")) * 3 + 30,
  );
  const branch = await p.evaluate(() => window.inspectLab());
  console.log("Takeover", branch);
  assert.equal(branch[1], 0);
  assert(branch[2]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
