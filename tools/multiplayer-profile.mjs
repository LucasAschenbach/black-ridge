// Run with npm run dev and npm run server. One rendered host and two socket
// clients in a new private room. The optional jitter is applied on receive only.
// --4v4 fills the other five spots with bots. --shotgun uses Flint's pump.
import { chromium } from "playwright";
import { Client } from "colyseus.js";
import assert from "node:assert/strict";
import { maskOf } from "../multiplayer/player.js";

const fill = process.argv.includes("--4v4") ? 4 : 2;
const shotgun = process.argv.includes("--shotgun");
const browser = await chromium.launch({ channel: "chrome" });
const clients = [],
  errors = [];
let timer;
const pct = (values, p) => {
  const a = values.sort((a, b) => a - b);
  return +a[Math.floor(p * (a.length - 1))]?.toFixed(3);
};
async function peer(id, i) {
  const room = await new Client("ws://127.0.0.1:2567").joinById(id, {
    name: "Test" + i,
    operator: 0,
  });
  room.onMessage("lobby", ({ phase, round, members }) => {
    const me = members.find((m) => m.id === room.sessionId);
    if (phase !== "playing" && me && !me.ready)
      room.send("lobby", { action: "ready", value: true, round });
  });
  room.send("requestState");
  let frame,
    seq = 0;
  room.onMessage("frame", (f) => (frame = f));
  clients.push({
    room,
    step() {
      if (!frame) return;
      const a = frame.actors[frame.id],
        n = seq % 330;
      room.send("input", {
        round: frame.round,
        life: a.life,
        tick: frame.tick,
        seq: ++seq,
        mask: seq % 120 < 60 ? 4 : 8,
        press: n === 200 ? maskOf({ KeyR: true }) : 0,
        flags: n < 184 ? 2 : 0,
        yaw: a.team ? Math.PI : 0,
        pitch: -0.31,
      });
    },
  });
}
try {
  for (const mode of process.env.SQUAD_ONLY ? ["squad"] : ["solo", "squad"]) {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 960 },
      deviceScaleFactor: 2,
    });
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await page.addInitScript(() =>
      localStorage.setItem(
        "ridge.recording.v1",
        JSON.stringify({ enabled: false, online: false }),
      ),
    );
    const jitter = Number(process.env.JITTER || 0);
    if (jitter)
      await page.route("**/multiplayer/party.js*", async (r) => {
        const response = await r.fetch();
        const body = (await response.text()).replace(
          "receiver?.(f);",
          `
        const delay = 30 + ${jitter} * Math.sin(f.tick*1.72);
        setTimeout(()=>receiver?.(f),delay);`,
        );
        assert(body.includes("const delay = 30"));
        await r.fulfill({ response, body });
      });
    await page.route("**/src/main.js*", async (r) => {
      const response = await r.fetch();
      let body = await response.text();
      const replace = (s, t) => {
        assert(body.includes(s), s);
        body = body.replace(s, t);
      };
      replace(
        "function frame(now) {",
        `
        const rows=window.rows=[];
        let row;
        function frame(now) {
          if (!active || (network && !network.latest)) return renderFrame(now);
          const t=performance.now();
          row={now,remote:0,markMs:0,alive:hp>0};
          renderFrame(now);
          row.cpu=performance.now()-t;
          row.shots=shots;
          row.weapon=weapon.art;
          row.tick=network?.displayTick;
          rows.push(row);
        }
        function renderFrame(now) {`,
      );
      replace(
        "if (active) update(dt);",
        `if(active){
        const t=performance.now();
        update(dt);
        if(row) row.update=performance.now()-t;
      }`,
      );
      replace(
        "const fresh = net.reconcile();",
        `
        const eye=net.player.eye.clone(), t=performance.now();
        const fresh=net.reconcile();
        row.reconcile=performance.now()-t;
        row.correction=fresh?0:eye.distanceTo(net.player.eye);
        row.seats=frame.actors.filter(a=>!a.vacant).length;
        row.pending=net.pending.length;`,
      );
      replace(
        "if (event.rays) networkImpacts(event.rays);",
        `
        if(event.rays) {
          const t=performance.now();
          if(from)row.remote++;
          if(!from || !window.skipRemote)networkImpacts(event.rays);
          row.markMs+=performance.now()-t;
        }`,
      );
      await r.fulfill({ response, body });
    });
    await page.goto("http://127.0.0.1:5173");
    await page.waitForSelector("#play:enabled", { timeout: 90000 });
    if (await page.isVisible("#noticeDone")) await page.click("#noticeDone");
    if (mode === "solo") {
      await page.click('#mode [data-mode="hardpoint"]');
      if (shotgun) await page.click("#operator button:nth-child(4)");
      await page.click("#play");
    } else {
      await page.click("#privateLobby");
      await page.fill("#partyName", "Host");
      await page.click("#joinRoom");
      await page.click(`#rule-fill button[data-value="${fill}"]`);
      if (shotgun) {
        await page.click("#partyOperators button:nth-child(4)");
        await page.waitForSelector('#partyOperators button:nth-child(4)[aria-pressed="true"]');
      }
      const id = new URL(await page.inputValue("#inviteLink")).searchParams.get(
        "room",
      );
      for (const i of [1, 2]) await peer(id, i);
      await page.click("#launch");
      const start = performance.now();
      let ticks = 0;
      timer = setInterval(() => {
        const n = Math.floor((performance.now() - start) * 0.06);
        while (ticks < n) {
          for (const c of clients) c.step();
          ticks++;
        }
      }, 5);
    }
    await page.waitForSelector("#life:visible");
    await page.waitForTimeout(1700);
    for (const skip of mode === "solo" ? [false] : [false, true]) {
      await page.evaluate((skip) => {
        window.skipRemote = skip;
        window.rows.length = 0;
      }, skip);
      await page.mouse.down();
      for (let i = 0; i < 12; i++) {
        const key = i % 2 ? "a" : "d";
        await page.keyboard.down(key);
        await page.waitForTimeout(420);
        await page.keyboard.up(key);
        if (shotgun && (i === 1 || i === 3)) {
          await page.mouse.up();
          await page.mouse.down();
        }
        if (i === 5) await page.mouse.up();
        if (i === 6) await page.keyboard.press("r");
      }
      const rows = await page.evaluate(() => window.rows);
      const live = rows.slice(1).filter((r, i) => r.alive && rows[i].alive);
      const gaps = rows.slice(1).map((r, i) => r.now - rows[i].now);
      const drift = rows
        .slice(1)
        .map((r, i) =>
          Math.abs(((r.tick - rows[i].tick) * 1000) / 60 - gaps[i]),
        );
      const marked = live.filter((r) => r.remote);
      assert(live.length > 20);
      if (mode === "squad") assert.equal(live[0].seats, fill * 2);
      if (shotgun) assert.equal(live[0].weapon, "shotgun");
      console.log(mode, skip ? "own" : "all", {
        weapon: live[0].weapon,
        shots: rows.at(-1).shots - rows[0].shots,
        seats: live[0].seats,
        fps: +(1000 * gaps.length / (rows.at(-1).now - rows[0].now)).toFixed(1),
        worst: pct(gaps, 1),
        frames: rows.length,
        live: live.length,
        frame50: pct(gaps, 0.5),
        frame95: pct(gaps, 0.95),
        cpu95: pct(
          live.map((r) => r.cpu),
          0.95,
        ),
        update95: pct(
          live.map((r) => r.update),
          0.95,
        ),
        ...(mode === "squad" && {
          pending95: pct(
            live.map((r) => r.pending),
            0.95,
          ),
          correctionMax: pct(
            live.map((r) => r.correction),
            1,
          ),
          reconcile95: pct(
            live.map((r) => r.reconcile),
            0.95,
          ),
          clockError95: pct(drift, 0.95),
          remoteFrames: marked.length,
          mark95: pct(
            marked.map((r) => r.markMs),
            0.95,
          ),
          avgMarkCost: +(
            live.reduce((s, r) => s + r.markMs, 0) / live.length
          ).toFixed(3),
        }),
      });
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  clearInterval(timer);
  await Promise.all(clients.map((c) => c.room.leave()));
  await browser.close();
}
