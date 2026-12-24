import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { unpack } from "./codec.js";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  const hosted = process.env.GAME_URL;
  await p.addInitScript(() =>
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true }),
  );
  if (process.env.TEST_ONLINE && process.env.TEST_ONLINE !== "shared")
    await p.addInitScript(() =>
      localStorage.setItem(
        "ridge.recording.v1",
        JSON.stringify({ enabled: true, online: false }),
      ),
    );
  await p.goto(hosted || "http://127.0.0.1:5173", {
    waitUntil: "domcontentloaded",
  });
  await p.waitForSelector("#play:enabled", {
    timeout: hosted ? 210000 : 60000,
  });
  const notice =
    !process.env.TEST_ONLINE || process.env.TEST_ONLINE === "shared";
  assert.equal(await p.isVisible("#replayNotice"), notice);
  for (const path of ["/replay-privacy.html", "/replay-terms.html"]) {
    assert.equal(await p.locator(`#recordings a[href="${path}"]`).count(), 1);
    const response = await p.request.get(new URL(path, p.url()).href);
    assert(response.ok() && (await response.text()).includes("<h1>Replay"));
  }
  assert(await p.isChecked("#recEnable"));
  assert.equal(await p.locator("#recOnline").count(), 0);
  assert.equal(await p.locator("#settings #recOpen").count(), 1);
  if (notice) await p.click("#noticeDone");
  for (const [width, height] of [
    [1280, 800],
    [900, 610],
    [640, 480],
  ]) {
    await p.setViewportSize({ width, height });
    for (const [open, dialog, done] of [
      ["#options", "#settings", ".settingsActions button"],
      ["#recOpen", "#settings", ".settingsActions button"],
    ]) {
      if (open === "#recOpen") await p.click("#options");
      await p.click(open);
      const box = await p.locator(dialog).boundingBox(),
        button = await p.locator(done).boundingBox();
      const right = box.x + box.width - button.x - button.width,
        bottom = box.y + box.height - button.y - button.height;
      assert(
        right >= 0 && right < 42 && bottom >= 0 && bottom < 42,
        JSON.stringify({ width, dialog, right, bottom }),
      );
      await p.click(done);
    }
  }
  await p.setViewportSize({ width: 1280, height: 800 });
  if (process.env.TEST_ONLINE) {
    await p.click("#options");
    await p.click("#recOpen");
    if (process.env.TEST_ONLINE !== "shared")
      assert.match(await p.innerText("#recDescription"), /your perspective/);
    await p.click(".settingsActions button");
    if (hosted) {
      await p.click("#privateLobby");
      await p.fill("#partyName", "ReplayTest");
      await p.click("#joinRoom");
      await p.click("#launch");
    } else await p.getByRole("button", { name: "Local 4v4" }).click();
  } else await p.click('#mode [data-mode="hardpoint"]');
  if (!hosted || !process.env.TEST_ONLINE) await p.click("#play");
  await p.waitForFunction(() =>
    document.querySelector("#objective").textContent.includes("Crane Lane"),
  );
  await p.keyboard.down("w");
  await p.mouse.move(100, 100);
  await p.waitForTimeout(process.env.LONG_CAPTURE ? 12500 : 1300);
  await p.keyboard.up("w");
  await p.keyboard.press("Escape");
  await p.click("#return");
  await p.click("#confirmExit");
  if (hosted && process.env.TEST_ONLINE) {
    await p.click("#leaveRoom");
    await p.click("#confirmExit");
  }
  await p.click("#options");
  await p.click("#recOpen");
  await p.waitForFunction(() =>
    document.querySelector("#recList").textContent.includes("leave"),
  );
  await p
    .locator("#recList > div")
    .filter({ hasText: "leave" })
    .getByText("Inspect", { exact: true })
    .click();
  await p.waitForSelector("#recMap:visible");
  assert.equal(
    await p
      .locator("#recList > div:has(#recPreview) button[aria-expanded=true]")
      .count(),
    1,
  );
  await p.click("#recPlay");
  await p.waitForFunction(() => +document.querySelector("#recSeek").value > 0);
  await p.click("#recList button[aria-expanded=true]");
  assert(await p.isHidden("#recPreview"));
  const downloading = p.waitForEvent("download");
  await p
    .locator("#recList > div")
    .filter({ hasText: "leave" })
    .getByText("Export", { exact: true })
    .click();
  const file = await downloading;
  if (process.env.RECORDING_TEST_FILE)
    await file.saveAs(process.env.RECORDING_TEST_FILE);
  const { meta, streams, map } = await unpack(
    new Blob([await readFile(await file.path())]),
  );
  if (process.env.LONG_CAPTURE) {
    assert(meta.count >= 3);
    for (const rows of Object.values(streams))
      assert(rows.every((row, i) => i === 0 || row.us >= rows[i - 1].us));
    const duration = streams.inputs.at(-1).us / 1e6;
    console.log({
      duration,
      checkpoints: meta.count,
      estimatedMiBPerFiveMinutes: ((meta.bytes / duration) * 300) / 1048576,
    });
  }
  assert.equal(meta.mode, "hardpoint");
  assert.equal(meta.end, "leave");
  assert(map.blocks.length > 20);
  assert(streams.inputs.some((i) => i.mask & 1));
  if (process.env.TEST_ONLINE) {
    if (process.env.TEST_ONLINE === "shared") assert(meta.session);
    else {
      assert(meta.personal && !meta.share);
      assert(streams.world.every((a) => a.id === meta.self));
      assert(
        !streams.visible &&
          streams.observations.every(
            (o) => o.visible == null && o.spotted == null,
          ),
      );
      assert(
        streams.events.every((e) => e.actor == null || e.actor === meta.self),
      );
    }
    assert(streams.inputs.some((i) => i.seq > 0));
    assert(streams.observations.some((o) => o.viewTick > 0));
  } else assert(streams.world.some((a) => a.intent));
  assert(streams.observations.length > 1);
  assert(!JSON.stringify(streams).includes("callsign"));
  console.log(
    meta.bytes,
    Object.fromEntries(Object.entries(streams).map(([k, v]) => [k, v.length])),
  );
  await p.uncheck("#recEnable");
  p.once("dialog", (d) => d.accept());
  await p
    .locator("#recList > div")
    .filter({ hasText: "leave" })
    .getByText("Delete", { exact: true })
    .click();
  await p.waitForFunction(
    () => !document.querySelector("#recList").textContent.includes("leave"),
  );
  await p.reload();
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  assert.equal(await p.isChecked("#recEnable"), false);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
