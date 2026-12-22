import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  p.setDefaultTimeout(12000);
  await p.goto(
    "http://127.0.0.1:5190/bot-lab/#simulation/20261220-084726-ed4445",
  );
  await p.waitForSelector("#launch:visible");
  const id = await p.inputValue("#run");
  const take = await p.getAttribute("#takeover", "href");
  await p.click("#launch");
  const select = (name) => p.locator("#matchForm [name=" + name + "]");
  assert.equal(await select("count").inputValue(), "7");
  assert(await select("difficulty").isDisabled());
  await p.locator("#playSetup").screenshot({ path: "/tmp/launch-setup.png" });
  assert.equal(await select("loadout").inputValue(), "mirror");
  await select("loadout").selectOption("random");
  await select("mode").selectOption("tdm");
  await select("count").selectOption("5");
  assert(await select("difficulty").isEnabled());
  await select("difficulty").selectOption("2");
  await select("seed").fill("619");
  const [tab] = await Promise.all([
    p.context().waitForEvent("page"),
    p.click("#startMatch"),
  ]);
  await tab.waitForURL(/policy=/, { waitUntil: "commit" });
  const query = new URL(tab.url()).searchParams;
  const rolled = query.get("loadout");
  assert.match(rolled, /^[0-3](,[0-3]){6}$/);
  assert.deepEqual(Object.fromEntries(query), {
    policy: id,
    loadout: rolled,
    mode: "tdm",
    count: "5",
    difficulty: "2",
    seed: "619",
  });
  await tab.close();
  assert.equal(await p.getAttribute("#takeover", "href"), take);
  assert.equal(await p.inputValue("#mode"), "hardpoint");
  await p.selectOption("#count", "0");
  await p.click("#launch");
  assert.equal(await select("count").inputValue(), "7");
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Training", exact: true }).click();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click("#launch");
  assert(
    await p
      .locator("#playSetup")
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
  );
  await p.click("#cancelMatch");
  const assignments = await p.evaluate(
    async ({ id, rolled }) => {
      const model = await (await fetch("/api/lab/" + id)).json();
      return Promise.all(
        [1, 4, 5, 6, 7, 8].map(
          (count) =>
            new Promise((resolve, reject) => {
              const worker = new Worker("/bot-lab/play-worker.js", {
                type: "module",
              });
              worker.onerror = (e) => reject(Error(e.message));
              worker.onmessage = ({ data }) => {
                worker.terminate();
                resolve([
                  data.game.tdm,
                  data.actors.map((a) => a.operator),
                  data.actors.filter((a) => a.agent).map((a) => a.idx),
                ]);
              };
              worker.postMessage({
                model,
                operator: 1,
                settings:
                  "count=" +
                  count +
                  "&mode=tdm&difficulty=1&loadout=" +
                  (count === 7 ? rolled : count === 5 ? "2" : "mirror"),
              });
            }),
        ),
      );
    },
    { id, rolled },
  );
  assert.deepEqual(
    assignments,
    [
      [1],
      [1, 3, 5, 7],
      [1, 2, 3, 5, 7],
      [1, 2, 3, 4, 5, 7],
      [1, 2, 3, 4, 5, 6, 7],
      [1, 2, 3, 4, 5, 6, 7],
    ].map((ids, i) => [
      true,
      [
        1,
        ...Array.from({ length: 7 }, (_, k) =>
          !ids.includes(k + 1)
            ? -1
            : i === 4
              ? Number(rolled.split(",")[k])
              : i === 2
                ? 2
                : 1,
        ),
      ],
      ids,
    ]),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Match form, popup, takeover isolation, mobile and seat assignments passed",
  );
} finally {
  await browser.close();
}
