import { chromium } from "playwright";
import assert from "node:assert/strict";
import { assertFixedZoom } from "../tools/mobile-gestures.mjs";
const touch = process.argv.includes("--touch");
const browsers = [],
  errors = [];
function select(page, selector, options) {
  const target = page.locator(selector, options);
  return touch ? target.tap() : target.click();
}
function pause(page) {
  return touch ? page.tap('[data-action="pause"]') : page.keyboard.press("Escape");
}
async function open(url) {
  const browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--enable-unsafe-swiftshader",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  });
  browsers.push(browser);
  const p = await browser.newPage(touch ? {
    viewport: browsers.length === 1 ? { width: 844, height: 390 } : { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  } : { viewport: { width: 1100, height: 720 } });
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 150));
  });
  p.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url().split("?")[0]);
  });
  await p.goto(url, { timeout: 90000, waitUntil: "domcontentloaded" });
  await p.waitForSelector("#play:enabled", {
    state: "attached",
    timeout: process.env.GAME_URL ? 210000 : 90000,
  });
  if (touch && await p.isVisible("#noticeDone")) await p.tap("#noticeDone");
  return p;
}
async function join(p, name) {
  await p.fill("#partyName", name);
  await select(p, "#joinRoom");
  await p.waitForSelector("#launch", { timeout: 12000 });
}
async function confirmAction(p, selector) {
  await select(p, selector);
  await p.waitForSelector("#exitDialog:visible");
  assert.equal(
    await p.textContent("#exitTitle"),
    selector === "#leaveRoom"
      ? "Leave room?"
      : selector === "#return"
        ? "Leave match?"
        : "End match?",
  );
  await select(p, "#confirmExit");
  await p.waitForSelector("#exitDialog", { state: "hidden" });
}
async function inGame(p) {
  await p.waitForSelector("#life:visible", { timeout: 60000 });
  await p.waitForFunction(() =>
    document.querySelector("#objective").textContent.includes("First to 5"),
  );
}
try {
  const a = await open(process.env.GAME_URL || "http://127.0.0.1:2567");
  await select(a, "#privateLobby");
  assert(await a.isHidden("#soloPanel"));
  await a.screenshot({ path: "/tmp/ridge-entry.jpg" });
  await select(a, "#soloTab");
  assert(await a.isVisible("#play"));
  await select(a, "#privateLobby");
  await join(a, "Orion");
  const link = await a.inputValue("#inviteLink");
  assert.equal(link, a.url());
  await a.evaluate(() => {
    navigator.clipboard.writeText = async (text) => {
      window.invitation = text;
    };
  });
  await select(a, "#copyLink");
  await a.waitForFunction(
    () => document.getElementById("notice").textContent === "Invite copied.",
  );
  assert.equal(await a.evaluate(() => window.invitation), link);
  console.log("Created", link);
  const b = await open(link);
  await join(b, "Vega");
  assert(await b.isDisabled("#rule-mode button:first-child"));
  assert.deepEqual(await a.locator("#rule-mode button span").allTextContents(),
    ["TDM", "Domination", "Hardpoint", "Free For All", "Battle Royale"]);
  assert(await a.isDisabled("#rule-mode .comingSoon"));
  await select(b, "#alpha button");
  await a.waitForSelector("#alpha strong:text('Vega')");
  await select(b, "#bravo button");
  await a.waitForSelector("#bravo strong:text('Vega')");
  for (const [key, value] of Object.entries({
    mode: "tdm",
    limit: "5",
    duration: "60",
    fill: "0",
  })) {
    await select(a, `#rule-${key} button[data-value="${value}"]`);
    await b.waitForFunction(
      ([k, v]) =>
        document.querySelector(`#rule-${k} [aria-pressed="true"]`).dataset
          .value === v,
      [key, value],
    );
  }
  async function readyUp() {
    await a.waitForSelector("#launch:disabled");
    await select(b, "#launch", { hasText: /^Ready$/ });
    await b.locator("#launch", { hasText: "Cancel ready" }).waitFor();
    await a.waitForSelector("#launch:enabled");
  }
  await select(a, '#partyKit [data-slot="1"]');
  await readyUp();
  assert.equal(await a.getAttribute("#partyKit", "data-slot"), "1");
  await a.screenshot({ path: "/tmp/ridge-ready.jpg" });
  await select(a, "#launch");
  await Promise.all([a, b].map(inGame));
  if (touch) {
    for (const client of [a, b])
      assert.ok(await client.evaluate(() => !!document.fullscreenElement));
  }
  await a.waitForFunction(() => Number(document.getElementById("mag").textContent) === 8);
  await b.waitForFunction(() => Number(document.getElementById("mag").textContent) === 30);
  await a.waitForFunction(() =>
    /ping +[0-9]+ ms.*probe loss +[0-9]+%/i.test(
      document.querySelector("#connection").textContent,
    ),
  );
  console.log("Deployed", await a.innerText("#connection"));
  await a.screenshot({ path: "/tmp/ridge-ping.jpg" });
  if (touch) {
    await b.tap('[data-action="aim"]');
    await b.tap('[data-action="fire"]');
    await b.waitForFunction(() => Number(document.getElementById("mag").textContent) < 30);
  }
  await b.reload();
  await inGame(b);
  console.log("Reconnected");
  await a.waitForSelector("#start.completed", { timeout: 80000 });
  await b.waitForSelector("#start.completed");
  assert.equal(await a.locator("#summary .statrow:not(.stathead)").count(), 2);
  if (touch) await assertFixedZoom(b, 430, 123, "match results");
  await select(a, "#play");
  await select(b, "#play");
  await select(a, '#rule-fill button[data-value="1"]');
  await b.waitForSelector(
    '#rule-fill button[data-value="1"][aria-pressed="true"]',
  );
  await confirmAction(b, "#leaveRoom");
  await select(a, "#launch", { hasText: "Start match" });
  await inGame(a);
  await select(b, "#joinMode");
  await b.fill("#roomCode", new URL(link).searchParams.get("room"));
  await join(b, "Vega");
  await b
    .locator("#launch:disabled", { hasText: "Waiting for next match" })
    .waitFor();
  await b.screenshot({ path: "/tmp/ridge-waiting.jpg" });
  assert(await b.isHidden("#endRound"));
  await select(b, "#partyOperators button:nth-child(3)");
  await b.waitForSelector(
    '#partyOperators button:nth-child(3)[aria-pressed="true"]',
  );
  assert(await b.isDisabled("#launch"));
  await pause(a);
  await a.waitForSelector("#endMatch:visible");
  assert.equal(await a.textContent("#start h1"), "Match menu");
  assert.equal(await a.textContent("#return"), "Back to lobby");
  await select(a, "#respawnOperators button:nth-child(4)");
  await a.locator("#operatorStatus", { hasText: "Rejoining as Flint" }).waitFor();
  await a.screenshot({ path: "/tmp/ridge-pause-host.jpg" });
  await select(a, "#endMatch");
  await a.waitForSelector("#exitDialog:visible");
  await a.screenshot({ path: "/tmp/ridge-confirm-end.jpg" });
  await select(a, "#cancelExit");
  assert(await a.isVisible("#endMatch"));
  await confirmAction(a, "#endMatch");
  await a.locator("#launch:disabled", { hasText: "Start match" }).waitFor();
  await b.locator("#launch", { hasText: /^Ready$/ }).waitFor();
  assert.equal(await b.inputValue("#inviteLink"), link);
  await readyUp();
  await select(a, "#launch");
  await Promise.all([a, b].map(inGame));
  await pause(a);
  await select(a, "#return");
  await a.waitForSelector("#exitDialog:visible");
  if (touch) await a.tap("#cancelExit");
  else await a.keyboard.press("Escape");
  await a.waitForSelector("#exitDialog", { state: "hidden" });
  assert(await a.isVisible("#play"));
  await confirmAction(a, "#return");
  await a.waitForSelector("#endRound:visible");
  assert(await a.isHidden("#launch"));
  await a.screenshot({ path: "/tmp/ridge-room-live.jpg" });
  await pause(b);
  await confirmAction(b, "#return");
  await a.locator("#launch:disabled", { hasText: "Start match" }).waitFor();
  await readyUp();
  await select(a, "#launch");
  await Promise.all([a, b].map(inGame));
  await pause(a);
  await confirmAction(a, "#return");
  await a.waitForSelector("#endRound:visible");
  await confirmAction(a, "#leaveRoom");
  await pause(b);
  await b.waitForSelector("#endMatch:visible");
  await confirmAction(b, "#return");
  await b.locator("#launch", { hasText: "Start match" }).waitFor();
  await confirmAction(b, "#leaveRoom");
  await b.goto(link);
  await b.waitForSelector("#play:enabled", {
    state: "attached",
    timeout: 90000,
  });
  await join(b, "Vega");
  assert.equal(await b.inputValue("#inviteLink"), link);
  await b.locator("#launch:enabled", { hasText: "Start match" }).waitFor();
  await confirmAction(b, "#leaveRoom");
  assert.deepEqual(errors, []);
  console.log("Results, rematch, automatic host transfer and leave passed");
} finally {
  await Promise.all(browsers.map((b) => b.close()));
}
