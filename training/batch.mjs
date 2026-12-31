// Local binary pipe. One process advances a small batch of independent matches.
// All float arrays use host endianness. Seats are ordered learner team first.
import { readSync, writeSync } from "node:fs";
import { Environment } from "./environment.js";
import { zones } from "../src/game/match.js";
import { names, buttons, version } from "./interface.js";
import { feedbackNames, feedbackVersion } from "./feedback.js";
import { strategicTail, modeWidth } from "./strategy.js";
const n = Number(process.argv[2]),
  games = Array(n);
const stride = 55,
  width = Number(process.argv[3] ?? 448),
  input = 8 * 17;
const multimode = width === 1088 + 8 * (strategicTail + modeWidth) + 4;
const tailWidth = strategicTail + (multimode ? modeWidth : 0);
const strategic = width === 1088 + 8 * tailWidth + 4;
const result = new Float32Array(width * n),
  controls = new Float32Array(input * n);
function read(bytes) {
  for (let pos = 0; pos < bytes.length;) {
    const got = readSync(0, bytes, pos, bytes.length - pos);
    if (!got) process.exit(pos ? 1 : 0);
    pos += got;
  }
  return bytes;
}
function send(bytes) {
  for (let pos = 0; pos < bytes.length;)
    pos += writeSync(1, bytes, pos, bytes.length - pos);
}
function advance(g, v) {
  const { env, order } = g;
  for (let j = 0; j < 8; j++)
    g.actions[order[j]] = v.subarray(j * 17, j * 17 + 17);
  for (let j = 0; j < 3; j++) env.tick(g.actions);
}
function frame(i) {
  const { env, order } = games[i],
    { game, actors, tick } = env.sim;
  const off = i * width;
  result.fill(0, off, off + width);
  for (let j = 0; j < 8; j++) {
    const id = order[j],
      c = env.controllers.get(id),
      a = actors[id],
      k = off + j * stride;
    if (c?.obs) result.set(strategic ? c.obs.x.slice(0, 48) : c.obs.x, k);
    if (width > 448) {
      const base = off + 448 + j * 80;
      if (c?.obs?.extra) {
        const extra = c.obs.extra;
        if (width > 1088) {
          const count = strategic ? tailWidth : (width - 1088) / 8;
          if (extra.length !== 72 + count - (strategic ? 6 : 0))
            throw Error("Missing weapon state");
          result.set(extra.slice(0, 72), base);
          const tail = off + 1088 + j * count;
          if (strategic) {
            if (c.obs.x.length !== 54) throw Error("Missing HUD inputs");
            // Recover delayed target identity for auxiliary labels only.
            // Zero means no match. Never feed this field to either network.
            const target = c.target;
            if (j < 4 && target && actors[target.id].life === target.life)
              result[off + width - 4 + j] =
                order.indexOf(target.id) + (multimode ? 1 : -3);
            result.set(extra.slice(72, 128), tail);
            result.set(c.obs.x.slice(48), tail + 56);
            result.set(extra.slice(128), tail + 62);
          } else result.set(extra.slice(72), tail);
        } else result.set(extra, base);
      }
      // Eight privileged fields for value estimation and future targets only.
      result.set(
        [
          a.p.x / 32,
          a.p.z / 24,
          a.hp / 100,
          Math.sin(a.yaw),
          Math.cos(a.yaw),
          a.life,
          Number(game.inside(a.p)),
          a.player?.zoom ?? 0,
        ],
        base + 72,
      );
    }
    const s = a.stats;
    result.set(
      [
        a.life,
        s.damage,
        s.kills,
        s.deaths,
        s.held,
        a.hp > 0 && game.inside(a.p) ? 1 : 0,
        a.vacant && game.mode === "ffa" ? -1 : Number(!!c),
      ],
      k + 48,
    );
  }
  const side = order[0] % 2;
  result.set(
    [
      game.mode === "ffa" ? 0 : game.scores[side],
      game.mode === "ffa" ? 0 : game.scores[1 - side],
      tick,
      Number(game.finished),
      zones.indexOf(game.zone),
      game.mode === "ffa" ? -1 : game.points ? 2 : Number(!game.tdm),
      tick / (game.duration * 60),
      game.owner,
    ],
    off + 8 * stride,
  );
}
const header = Buffer.alloc(5);
const schema = Buffer.from(
  JSON.stringify(
    strategic
      ? {
          version: feedbackVersion,
          names: [...names, ...feedbackNames],
          buttons,
        }
      : { version, names, buttons },
  ),
);
send(Buffer.from(JSON.stringify(schema.length) + "\n"));
send(schema);
for (;;) {
  read(header);
  const op = header[0],
    arg = header.readUInt32LE(1);
  if (op === 1) {
    const specs = JSON.parse(read(Buffer.alloc(arg)));
    for (const { i, config, order, steps } of specs) {
      const env = new Environment(
        multimode ? { ...config, multimode: true } : config,
      );
      env.tape = null; // Python retains the exact float32 action tape.
      const g = (games[i] = { env, order, actions: [] });
      const tape = new Float32Array(steps * input);
      read(Buffer.from(tape.buffer));
      for (let k = 0; k < steps; k++)
        advance(g, tape.subarray(k * input, (k + 1) * input));
      frame(i);
    }
  } else if (op === 2) {
    read(Buffer.from(controls.buffer));
    for (let i = 0; i < n; i++) {
      advance(games[i], controls.subarray(i * input, (i + 1) * input));
      frame(i);
    }
  } else throw Error("Invalid batch command");
  send(Buffer.from(result.buffer));
}
