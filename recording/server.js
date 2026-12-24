import { randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { compress, archive } from "./codec.js";
import {
  recordingMeta,
  recordingMode,
  body,
  entity,
  decision,
  timeline,
  objective,
  gameEvent,
} from "./schema.js";
import { zones } from "../src/game/match.js";
import { blocks } from "../multiplayer/simulation.js";

const geometry = { blocks, zones };
const mapHash = createHash("sha256")
  .update(JSON.stringify(geometry))
  .digest("hex");
// One independent, atomically published archive per ten seconds. Keep live
// authority data on the server, including fields unavailable to clients.
export class MatchCapture {
  votes = new Map();
  session = null;
  pending = 0;
  constructor(dir = process.env.RECORDING_DIR) {
    this.dir = dir;
  }
  vote(client, data) {
    if (data?.allow === true) this.votes.set(client, data.share === true);
    else this.votes.delete(client);
  }
  frame(seats, sim, frame) {
    const allowed =
      seats.size &&
      [...seats.keys()].every((c) => this.votes.has(c)) &&
      seats.size === sim.actors.filter((a) => a.player).length;
    if (!allowed) {
      this.close();
      return;
    }
    const share = [...seats.keys()].every((c) => this.votes.get(c));
    if (this.session?.share !== share) {
      this.close();
      this.session = { id: randomUUID(), share, difficulty: sim.rules.label };
      this.index = 0;
      this.streams = {};
      this.world = timeline((k, row) => (this.streams[k] ??= []).push(row));
    }
    frame.capture = this.session;
    if (!this.dir) return;
    const time = { tick: frame.tick, us: Math.round((frame.tick * 1e6) / 60) };
    this.duration = frame.game.duration;
    this.limit = frame.game.limit;
    this.mode = recordingMode(frame.game);
    this.world(
      time,
      objective(frame.game),
      frame.actors.map((v) => {
        const a = sim.actors[v.idx],
          p = a.player;
        return {
          ...entity(v),
          ...(p
            ? {
                ...body(p.motion),
                ammo: p.ammo[p.slot],
                reserve: p.reserve[p.slot],
                zoom: p.zoom,
                cool: p.cool,
                ack: a.ack,
              }
            : a.hp && a.plan
              ? decision(a.plan)
              : {}),
        };
      }),
    );
    for (const e of frame.events)
      (this.streams.events ??= []).push({ ...time, ...gameEvent(e) });
    if (frame.tick % 600 === 0 || frame.game.finished) this.flush();
  }
  close() {
    this.flush();
    this.session = null;
  }
  flush() {
    if (!this.streams?.world?.length) return;
    const streams = this.streams;
    this.streams = {};
    const meta = {
      ...recordingMeta(this.mode),
      session: this.session.id,
      id: randomUUID(),
      part: this.index++,
      mapHash,
      difficulty: this.session.difficulty,
      duration: this.duration,
      limit: this.limit,
      authority: true,
      hz: 60,
      worldHz: 20,
      created: Date.now(),
      build: process.env.BUILD_ID ?? "local",
    };
    if (this.pending >= 4) {
      console.warn("Recording queue full, skipped checkpoint");
      return;
    }
    this.pending++;
    this.write(meta, streams)
      .catch((e) => console.warn("Recording failed", e.message))
      .finally(() => this.pending--);
  }
  async write(meta, streams) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const file = join(this.dir, meta.session + "-" + meta.part + ".brg");
    const data = archive(meta, geometry, [await compress(streams)]);
    await writeFile(file + ".tmp", new Uint8Array(await data.arrayBuffer()), {
      mode: 0o600,
      flag: "wx",
    });
    await rename(file + ".tmp", file);
  }
}
