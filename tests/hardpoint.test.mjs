import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 768 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  // Exercise replay sampling during the countdown, keeping the test replay local.
  await p.addInitScript(() => {
    localStorage.setItem("ridge.recording.v1", JSON.stringify({ enabled: true }));
  });
  await p.context().route("**/*.brg", (r) =>
    r.request().method() === "PUT" ? r.abort() : r.fallback(),
  );
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        body:
          (await response.text()) +
          `
 window.qa={
 blocks,
 get eye(){return pos.y},
 get limits(){return [match.duration,match.limit]},
 get state(){return [actors.filter(a=>!a.team).length,actors.filter(a=>a.team).length,hp,match.seconds]},
 get recording(){return rec.active},
 get lineup(){
   const {actors} = readRecording();
   return actors.map((a,i)=>{
     const f=foes[i-1];
     if(!f)return [a.operator];
     const gun=f.arsenal;
     return [a.operator, f.animate.suit===operatorSuit(a.operator), f.prop.name==="Gun_"+gun.held.art,
       a.slot===gun.slot, a.ammo===gun.ammo[gun.slot]];
   });
 },
 counts:[],
 fall(){const play=sounds.countdown;sounds.countdown=n=>{this.counts.push(n);play(n)};hp=0;respawn=3;foes[0].hp=0;},
 get lives(){return foes[0].lives},
 rotate(){match.tick(60,actors);update(.05)},
 win(){match.scores[0]=match.limit;update(.05)},
 get offline(){return !network && match.tdm && !ring.visible},
 kill(){const enemy=foes.find(f=>f.team && f.hp>0);confirmHit(enemy,1000,false,enemy.p);return match.score(0)},
 clinch(){match.scores[0]=match.limit-1;this.kill()}
 };`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled");
  assert.deepEqual(
    await p.evaluate(() => window.qa.blocks),
    JSON.parse(readFileSync("tools/sector07.json")),
  );
  assert.deepEqual(
    await p.locator('#mode button:not([data-mode="local"]) span').allTextContents(),
    ["Elimination", "TDM", "Domination", "Hardpoint", "Free For All"],
  );
  await p.click('#mode [data-mode="hardpoint"]');
  await p.click("#hardpointLimit button:nth-child(2)");
  await p.click("#hardpointDuration button:last-child");
  await p.click('#mode [data-mode="domination"]');
  await p.click('#mode [data-mode="hardpoint"]');
  await p.click("#play");
  await p.waitForFunction(() =>
    document.getElementById("objective").textContent.includes("Crane Lane"),
  );
  assert.deepEqual(
    await p.evaluate(() => window.qa.state.slice(0, 3)),
    [4, 4, 100],
  );
  assert.deepEqual(await p.evaluate(() => window.qa.limits), [600,75]);
  await p.screenshot({ path: "/tmp/hardpoint.jpg" });
  await p.keyboard.press("z");
  await p.waitForFunction(() => window.qa.eye < 0.5);
  await p.keyboard.press("z");
  await p.waitForFunction(() => window.qa.eye > 1.6);
  await p.keyboard.down("Tab");
  await p.waitForSelector("#liveBoard:visible");
  assert.equal(
    await p.locator("#liveStats .statrow:not(.stathead)").count(),
    8,
  );
  assert.equal(await p.locator("#liveStats .self").count(), 1);
  await p.keyboard.up("Tab");
  await p.waitForSelector("#liveBoard", { state: "hidden" });
  await p.keyboard.press("2");
  await p.waitForFunction(
    () => document.getElementById("mag").textContent === "08",
  );
  await p.evaluate(() => window.qa.fall());
  await p.waitForSelector("#respawning:visible");
  await p.waitForFunction(() => window.qa.counts.includes(0), null, {
    timeout: 20000,
  });
  assert.deepEqual(await p.evaluate(() => window.qa.counts), [3, 2, 1, 0]);
  assert.deepEqual(
    await p.evaluate(() => [window.qa.state[2], window.qa.lives]),
    [100, 1],
  );
  await p.waitForFunction(
    () => document.getElementById("mag").textContent === "30",
  );
  await p.evaluate(() => window.qa.rotate());
  await p.waitForFunction(() =>
    document.getElementById("objective").textContent.includes("Freight Hall"),
  );
  await p.keyboard.press("Escape");
  await p.waitForSelector("#play:visible");
  const time = await p.evaluate(() => window.qa.state[3]);
  await p.waitForTimeout(250);
  assert.equal(await p.evaluate(() => window.qa.state[3]), time);
  await p.click("#play");
  await p.evaluate(() => window.qa.win());
  await p.waitForSelector("#finale:visible");
  await p.keyboard.press("Space");
  await p.waitForSelector("#start.completed:visible");
  assert.equal(await p.textContent("#start h1"), "Victory");
  assert.equal(await p.locator("#summary .statrow:not(.stathead)").count(), 8);
  assert.equal(await p.locator("#summary progress").count(), 1);
  await p.click("#play");
  await p.waitForFunction(() => window.qa.state[3] < 5);
  await p.keyboard.press("Escape");
  await p.click("#return");
  await p.click("#confirmExit");
  await p.click('#mode [data-mode="tdm"]');
  await p.click("#tdmLimit button:first-child");
  await p.click("#tdmDuration button:first-child");
  await p.click("#play");
  await p.waitForFunction(() =>
    document.getElementById("objective").textContent.includes("First to 5"),
  );
  assert.deepEqual(await p.evaluate(() => window.qa.state.slice(0, 2)), [4, 4]);
  assert(await p.evaluate(() => window.qa.offline));
  assert.equal(await p.evaluate(() => window.qa.kill()), 1);
  await p.waitForFunction(() => window.qa.lives >= 1);
  await p.keyboard.press("Escape");
  await p.waitForSelector("#play:visible");
  assert.match(await p.textContent("#kicker"), /Team deathmatch/i);
  await p.click("#play");
  await p.evaluate(() => window.qa.clinch());
  await p.waitForSelector("#finale:visible");
  await p.keyboard.press("Space");
  await p.waitForSelector("#start.completed:visible");
  assert.equal(await p.textContent("#start h1"), "Victory");
  assert.match(await p.textContent("#summary"), /Team deathmatch/i);
  await p.click("#return");
  assert.match(await p.textContent("#start h1"), /Team deathmatch/i);
  assert.equal(await p.isVisible("#kicker"), false);
  assert.match(await p.getAttribute("#rules", "aria-description"), /1 min · First to 5/);
  assert.equal(await p.textContent('#tdmDuration [aria-pressed=true]'), "1 min");
  assert.equal(await p.textContent('#tdmLimit [aria-pressed=true]'), "5");
  await p.click('#mode [data-mode="ffa"]');
  await p.click("#operator button:nth-child(3)");
  await p.click("#difficulty button:last-child");
  await p.click("#play");
  await p.waitForFunction(
    () => window.qa.recording && window.qa.state[3] > 0.3,
  );
  const [hero, ...bots] = await p.evaluate(() => window.qa.lineup);
  assert.equal(hero[0], 2);
  assert.deepEqual(
    bots.map(([op]) => op),
    [3, 0, 1, 2, 0, 1, 2],
  );
  for (const [, ...checks] of bots) assert(checks.every(Boolean));
  assert.deepEqual(errors, []);
  console.log(
    "Hardpoint, Team Deathmatch, redeployment, rotation, pause, victory, restart and Free for All replay loadouts passed",
  );
} finally {
  await browser.close();
}
