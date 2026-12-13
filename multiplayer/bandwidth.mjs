import { Simulation } from "./simulation.js";
import { getMessageBytes, Protocol } from "@colyseus/core";
import { createDeflateRaw, constants } from "node:zlib";
import { once } from "node:events";

// One representative recipient, 60 seconds of synthetic movement at 20 snapshots/s.
for (const count of [2, 4, 8]) {
  const sim = new Simulation();
  const players = Array.from({ length: count }, (_, i) => sim.join(i % 4));
  const zip = createDeflateRaw({ level: 2 });
  let raw = 0,
    compressed = 0;
  zip.on("data", (chunk) => (compressed += chunk.length));
  for (let t = 1; t <= 3600; t++) {
    players.forEach((a, i) =>
      sim.input(a, {
        seq: t,
        tick: sim.tick,
        life: a.life,
        mask: 1 + (t % 240 < 120 ? 4 : 8),
        press: 0,
        flags: t % 90 < 20 ? 2 : 0,
        yaw: i + Math.sin(t / 90 + i) * 3,
        pitch: Math.cos(t / 55 + i) * 0.1,
      }),
    );
    sim.advance();
    if (t % 3) continue;
    const msg = getMessageBytes.raw(Protocol.ROOM_DATA, "frame", {
      ...sim.snapshot(),
      round: 1,
      ...sim.personal(players[0]),
    });
    raw += msg.length;
    zip.write(msg);
    zip.flush(constants.Z_SYNC_FLUSH);
  }
  zip.end();
  await once(zip, "end");
  console.log(
    count,
    "players, GiB per player-hour before / after deflate:",
    ...[raw, compressed].map((n) => ((n * 60) / 2 ** 30).toFixed(4)),
  );
}
