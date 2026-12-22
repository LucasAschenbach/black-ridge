import { MatchCapture } from "../recording/server.js";
import { Room, Server, type Client } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import sirv from "sirv";
import { Simulation } from "./simulation.js";
import { step } from "./player.js";
import { roster } from "../src/game/loadouts.js";
import { callsign, configure, defaults } from "./rules.js";

type Seat = ReturnType<Simulation["join"]>;
type Member = {
  id: string;
  name: string;
  team: number;
  operator: number;
  online: boolean;
  seat?: Seat;
  saved?: Pick<
    Seat,
    | "player"
    | "stats"
    | "hp"
    | "death"
    | "yaw"
    | "pitch"
    | "shots"
    | "hits"
    | "criticals"
    | "round"
  >;
};
class Arena extends Room {
  sim = new Simulation();
  capture = new MatchCapture();
  onDispose() {
    this.capture.close();
  }
  seats = new Map<Client, Seat>();
  running = true;
  round = 0;
  onCreate() {
    this.maxClients = 8;
    this.setPatchRate(null);
    // Reply immediately, independently of simulation and snapshot scheduling.
    this.onMessage("ping", (client, id) => {
      if (Number.isSafeInteger(id)) client.send("pong", id);
    });
    this.onMessage("record", (client, data) => {
      if (this.running && (!this.round || data?.round === this.round))
        this.record(client, data);
    });
    this.onMessage("input", (client, input) => {
      const seat = this.seats.get(client);
      if (seat && this.running && (!this.round || input?.round === this.round))
        this.sim.input(seat, input);
    });
    let balance = 0;
    this.setSimulationInterval((ms) => {
      if (!this.running || !this.seats.size) return;
      balance += Math.min(ms / 1000, 0.15);
      while (balance >= step) {
        balance -= step;
        this.sim.advance();
        if (this.sim.tick % 3 === 0 || this.sim.game.finished) {
          const frame = this.sim.snapshot();
          this.capture.frame(this.seats, this.sim, frame);
          for (const [client, seat] of this.seats)
            client.send("frame", {
              ...frame,
              round: this.round,
              ...this.sim.personal(seat),
            });
          if (this.sim.game.finished) {
            balance = 0;
            this.capture.close();
            this.running = false;
            this.finished();
            break;
          }
        }
      }
    }, 1000 / 60);
  }
  record(client: Client, data: unknown) {
    if (this.seats.has(client)) this.capture.vote(client, data);
  }
  finished() {
    void this.lock();
  }
  onJoin(client: Client, { operator }: { operator: number }) {
    if (!Number.isInteger(operator) || !roster[operator])
      throw Error("Invalid operator");
    this.seats.set(client, this.sim.join(operator));
  }
  onLeave(client: Client, _consented?: boolean) {
    const seat = this.seats.get(client);
    if (seat) this.sim.replace(seat, null);
    this.capture.votes.delete(client);
    this.seats.delete(client);
  }
}

class Squad extends Arena {
  members = new Map<string, Member>();
  settings = { ...defaults };
  host = "";
  phase = "waiting";
  lastActivity = Date.now();
  emptySince = 0;
  endReason = "";
  async onCreate() {
    super.onCreate();
    // A round with no deployed players has no simulation clock. Allow time
    // for the first deployment or a lost socket to reconnect, then release it.
    this.clock.setInterval(() => {
      if (
        this.running &&
        this.emptySince &&
        Date.now() - this.emptySince >= 30000
      )
        this.finished("No players deployed.");
    }, 1000);
    if (cloud)
      this.clock.setInterval(() => {
        if (!this.running && Date.now() - this.lastActivity >= 600000)
          void this.disconnect();
      }, 15000);
    this.running = false;
    this.roomId = randomBytes(6).toString("hex").toUpperCase();
    await this.setPrivate(true);
    this.onMessage("requestState", (client) => this.sync(client));
    this.onMessage("lobby", (c, data) => this.request(c, data));
  }
  sync(client?: Client) {
    const members = Array.from(
      this.members.values(),
      ({ seat, saved, ...m }) => ({
        ...m,
        deployed: !!seat,
        canChoose: !seat && !saved,
      }),
    );
    const state = {
      members,
      endReason: this.endReason,
      host: this.host,
      phase: this.phase,
      round: this.round,
      settings: this.settings,
    };
    if (client) client.send("lobby", state);
    else this.broadcast("lobby", state);
  }
  team(team: number) {
    return [...this.members.values()].filter((m) => m.team === team);
  }
  onJoin(c: Client, data: { operator: number; name?: string }) {
    const name = callsign(data.name);
    if (!name || !Number.isInteger(data.operator) || !roster[data.operator])
      throw Error("Invalid player");
    if (this.members.size >= 8) throw Error("Room full");
    this.lastActivity = Date.now();
    if (!this.members.get(this.host)?.online) this.host = c.sessionId;
    const team = this.team(0).length <= this.team(1).length ? 0 : 1;
    this.members.set(c.sessionId, {
      id: c.sessionId,
      name,
      operator: data.operator,
      team,
      online: true,
    });
    this.sync();
  }
  record(c: Client, data: unknown) {
    // Already-open v36 tabs only send the initial recording preference
    // when Deploy is pressed. Keep them playable during the rollout.
    const member = this.members.get(c.sessionId);
    if (member?.online && !member.seat && !member.saved) this.deploy(c, member);
    super.record(c, data);
  }
  deploy(c: Client, member: Member) {
    if (member.seat) return;
    // Replace a bot first, then expand into a vacant slot on the same team.
    const available = this.sim.actors.filter(
      (a) => a.team === member.team && !a.player,
    );
    const seat = available.find((a) => !a.vacant) ?? available[0];
    this.capture.close();
    this.sim.replace(seat, member.operator);
    if (member.saved) {
      // Keep health, ammo, position and score. Never reuse the previous
      // occupant's input queue, acknowledgment or lag compensation history.
      Object.assign(seat, member.saved);
      const { x, y, z } = seat.player.eye;
      Object.assign(seat.p, { x, z, eye: y });
      delete member.saved;
    }
    seat.stats.name = member.name;
    member.seat = seat;
    this.seats.set(c, seat);
    this.emptySince = 0;
    this.sync();
  }
  withdraw(c: Client, member: Member) {
    const seat = member.seat;
    if (!seat) return;
    this.capture.close();
    this.capture.votes.delete(c);
    this.seats.delete(c);
    seat.player.queued = 0;
    const {
      player,
      stats,
      hp,
      death,
      yaw,
      pitch,
      shots,
      hits,
      criticals,
      round,
    } = seat;
    member.saved = {
      player,
      stats,
      hp,
      death,
      yaw,
      pitch,
      shots,
      hits,
      criticals,
      round,
    };
    delete member.seat;
    const count = this.sim.actors.filter(
      (a) => a.team === member.team && !a.vacant,
    ).length;
    if (count <= this.settings.fill) this.sim.replace(seat, null);
    else this.sim.vacant(seat);
    if (!this.seats.size) this.emptySince = Date.now();
  }
  request(c: Client, data: any) {
    const member = this.members.get(c.sessionId);
    const error = (msg: string) => c.send("notice", msg);
    if (!member?.online || !data) return;
    if (this.running) {
      if (data.round !== this.round) return;
      if (data.action === "end") {
        if (member.id !== this.host)
          return error("Only the host can end the match.");
        return this.finished("The host ended the match.");
      }
      if (data.action === "deploy") return this.deploy(c, member);
      if (data.action === "return" && member.seat) {
        this.withdraw(c, member);
        if (!this.seats.size)
          return this.finished("Everyone returned to the room.");
        return this.sync();
      }
      if (data.action !== "operator" || member.seat || member.saved) return;
    }
    if (data.action === "team" && (data.value === 0 || data.value === 1)) {
      if (this.team(data.value).length >= 4) return error("Team is full.");
      member.team = data.value;
    } else if (
      data.action === "operator" &&
      Number.isInteger(data.value) &&
      roster[data.value]
    ) {
      member.operator = data.value;
    } else if (c.sessionId !== this.host)
      return error("Only the host can change match rules.");
    else if (data.action === "configure") {
      if (!configure(this.settings, data.key, data.value))
        return error("Invalid match setting.");
    } else if (data.action === "start") {
      if (
        !this.settings.fill &&
        [0, 1].some((team) => !this.team(team).some((m) => m.online))
      )
        return error("Both teams need a player when bots are off.");
      this.capture.close();
      this.capture.votes.clear();
      this.sim = new Simulation(this.settings);
      this.seats.clear();
      for (const seat of this.sim.actors)
        if (seat.slot >= this.settings.fill) this.sim.vacant(seat);
      this.round++;
      this.running = true;
      this.phase = "playing";
      this.endReason = "";
      this.emptySince = Date.now();
      // Leave admission to Colyseus' eight-client cap, including reservations.
    } else return;
    this.lastActivity = Date.now();
    this.sync();
  }
  finished(reason = "") {
    this.running = false;
    this.lastActivity = Date.now();
    this.capture.close();
    this.capture.votes.clear();
    this.phase = "results";
    this.endReason = reason;
    this.seats.clear();
    for (const m of this.members.values()) {
      delete m.seat;
      delete m.saved;
    }
    this.sync();
  }
  electHost() {
    if (!this.members.get(this.host)?.online)
      this.host = [...this.members.values()].find((m) => m.online)?.id ?? "";
  }
  async onLeave(c: Client, consented = false) {
    const member = this.members.get(c.sessionId);
    if (!member) return;
    const deployed = !!member.seat;
    this.withdraw(c, member);
    member.online = false;
    this.electHost();
    if (!consented) {
      this.sync();
      try {
        await this.allowReconnection(c, 30);
        member.online = true;
        this.electHost();
        this.sync();
        return;
      } catch {
        // Reservation expired. A new join can still use the same invite.
      }
    }
    this.members.delete(member.id);
    if (this.running) {
      if (deployed && consented && !this.seats.size)
        return this.finished("Everyone left the match.");
      if (!this.settings.fill && !this.team(member.team).length)
        return this.finished("One team left the room.");
    }
    this.sync();
  }
}
const lan = process.argv.includes("--lan");
const cloud = process.argv.includes("--cloud");
const origin = process.env.GAME_ORIGIN;
if (cloud && !origin) throw Error("Set GAME_ORIGIN to the frontend origin");
const http = createServer(
  cloud
    ? (req, res) => {
        res.writeHead(req.url === "/health" ? 200 : 404, {
          "Cache-Control": "no-store",
        });
        res.end(req.url === "/health" ? "ok" : "");
      }
    : sirv("dist", { etag: true }),
);
const server = new Server({
  transport: new WebSocketTransport({
    server: http,
    maxPayload: 2048,
    perMessageDeflate: cloud
      ? { zlibDeflateOptions: { level: 2 }, clientNoContextTakeover: true }
      : false,
    verifyClient: cloud ? ({ origin: source }) => source === origin : undefined,
  }),
  greet: false,
});
if (!cloud) server.define("hardpoint", Arena);
server.define("squad", Squad);
const port = cloud ? Number(process.env.PORT || 8080) : lan ? 2568 : 2567;
await server.listen(
  port,
  cloud ? process.env.GAME_BIND || "0.0.0.0" : lan ? "0.0.0.0" : "127.0.0.1",
);
if (cloud) {
  // Gate the matchmaker separately from WebSocket upgrades.
  const handlers = http.listeners("request");
  http.removeAllListeners("request");
  http.on("request", (req, res) => {
    if (req.url !== "/health") {
      if (
        req.headers.origin !== origin ||
        !/^\/matchmake\/(create\/squad|(joinById|reconnect)\/[A-F0-9]{12})$/.test(
          req.url ?? "",
        )
      ) {
        res.writeHead(403).end();
        return;
      }
      if (
        req.method === "POST" &&
        !(Number(req.headers["content-length"]) <= 2048)
      ) {
        res.writeHead(413).end();
        return;
      }
    }
    for (const handler of handlers) handler.call(http, req, res);
  });
  console.log("Black Ridge online on port " + port);
} else console.log("Black Ridge local multiplayer on http://127.0.0.1:" + port);
if (lan)
  for (const net of Object.values(networkInterfaces()).flat()) {
    if (net && !net.internal && net.family === "IPv4")
      console.log("Network lobby: http://" + net.address + ":" + port);
  }
