import { Simulation } from "./simulation.js";
import { getMessageBytes, Protocol } from "@colyseus/core";
import { createDeflateRaw, constants } from "node:zlib";
import { once } from "node:events";

function meter() {
  const zip = createDeflateRaw({ level: 2 });
  let raw = 0,
    compressed = 0;
  zip.on("data", (chunk) => (compressed += chunk.length));
  return {
    write(frame) {
      const msg = getMessageBytes.raw(Protocol.ROOM_DATA, "frame", frame);
      raw += msg.length;
      zip.write(msg);
      zip.flush(constants.Z_SYNC_FLUSH);
    },
    async totals() {
      zip.end();
      await once(zip, "end");
      return [raw, compressed];
    },
  };
}

// One representative recipient, 60 seconds of synthetic movement at 20 snapshots/s.
// --marks sends identical 2v2 snapshots to two encoders, only stripping remote
// impact rays from the second. Keep shot audio and damage events in both.
const marks = process.argv.includes("--marks");
for (const count of marks ? [3] : [2, 4, 8]) {
  let seed = 123;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const sim = new Simulation(undefined, marks ? random : Math.random);
  const players = Array.from({ length: count }, (_, i) =>
    sim.join(marks ? 0 : i % 4),
  );
  if (marks) for (const actor of sim.actors.slice(4)) sim.vacant(actor);
  const all = meter(),
    own = marks && meter();
  for (let t = 1; t <= 3600; t++) {
    players.forEach((a, i) =>
      sim.input(a, {
        seq: t,
        tick: sim.tick,
        life: a.life,
        mask: marks ? (t % 120 < 60 ? 4 : 8) : 1 + (t % 240 < 120 ? 4 : 8),
        press: marks && t % 330 === 200 ? 1024 : 0,
        flags: (marks ? t % 330 < 184 : t % 90 < 20) ? 2 : 0,
        yaw: marks ? a.team * Math.PI : i + Math.sin(t / 90 + i) * 3,
        pitch: marks ? -0.31 : Math.cos(t / 55 + i) * 0.1,
      }),
    );
    sim.advance();
    if (t % 3) continue;
    const frame = {
      ...sim.snapshot(),
      ...sim.personal(players[0]),
      round: 1,
    };
    all.write(frame);
    if (marks) {
      for (const event of frame.events)
        if (event.from !== frame.id) delete event.rays;
      own.write(frame);
    }
  }
  const bytes = await all.totals();
  if (marks) {
    const local = await own.totals();
    console.log(
      "Additional remote impact bytes/s per client before / after deflate",
      ...bytes.map((n, i) => ((n - local[i]) / 60).toFixed(1)),
    );
  } else
    console.log(
      count,
      "players, GiB per player-hour before / after deflate:",
      ...bytes.map((n) => ((n * 60) / 2 ** 30).toFixed(4)),
    );
}
