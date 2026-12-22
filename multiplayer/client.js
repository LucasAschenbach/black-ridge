import { monitor } from "./telemetry.js";
import { Player, step, maskOf } from "./player.js";

const shortcuts = {
  ControlLeft: "KeyC",
  ControlRight: "KeyC",
  ShiftRight: "ShiftLeft",
};
export class Connection {
  constructor(operator, open, motion, disconnected, privateRoom, recording) {
    this.recording = recording;
    this.player = new Player(operator, open, motion);
    this.frames = [];
    this.pending = [];
    this.events = [];
    this.seq = this.bank = this.press = this.tap = 0;
    this.closed = false;
    this.disconnected = disconnected;
    this.connect(operator, privateRoom).catch(() => this.fail());
  }
  async connect(operator, privateRoom) {
    const { Client } = await import("colyseus.js");
    const room =
      privateRoom ??
      (await new Client("ws://127.0.0.1:2567").joinOrCreate("hardpoint", {
        operator,
      }));
    if (this.closed) {
      room.leave();
      return;
    }
    this.room = room;
    if (!privateRoom) monitor(room, (metrics) => (this.metrics = metrics));
    room.onLeave(() => this.fail());
    this.consent();
    room.onMessage("frame", (f) => {
      if (this.closed) return;
      this.seq = Math.max(this.seq, f.ack);
      this.latest = f;
      this.recording?.frame(
        f,
        room.localSimulation ? room.checkpoint : undefined,
      );
      const now = performance.now();
      // Reserve one snapshot interval plus a bounded margin for arrival jitter.
      if (!room.localSimulation && this.received != null) {
        const deviation = Math.min(50, Math.abs(now - this.received - 50));
        this.jitter = (this.jitter ?? 0) * 0.875 + deviation * 0.125;
      }
      this.received = now;
      this.frames.push(f);
      if (this.frames.length > 8) this.frames.shift();
      this.events.push(...f.events);
      if (this.events.length > 80)
        this.events.splice(0, this.events.length - 80);
    });
  }
  fail() {
    if (this.closed) return;
    this.close();
    this.disconnected();
  }
  consent() {
    if (this.recording && this.room && !this.closed)
      this.room.send("record", { ...this.recording.consent() });
  }
  close() {
    this.closed = true;
    this.room?.leave();
  }
  key(code) {
    this.press |= maskOf({ [shortcuts[code] ?? code]: true });
  }
  release() {
    this.tap = this.press = 0;
  }
  reconcile() {
    const f = this.latest;
    if (this.applied === f) return false;
    const self = f.actors[f.id],
      fresh = self.life !== this.life;
    this.applied = f;
    if (fresh || !self.hp) {
      this.pending = [];
      this.bank = 0;
      this.release();
    }
    this.life = self.life;
    this.player.restore(f.state);
    this.pending = this.pending.filter((i) => i.seq > f.ack);
    for (const i of this.pending) this.player.advance(i);
    return fresh;
  }
  advance(dt, keys, yaw, pitch, aim, fire, sounds, fx, inspect = 0) {
    const mask = maskOf({
      ...keys,
      KeyC: keys.KeyC || keys.ControlLeft || keys.ControlRight,
      ShiftLeft: keys.ShiftLeft || keys.ShiftRight,
    });
    this.bank += dt;
    while (this.bank >= step) {
      this.bank -= step;
      // Keep predicting through short RTT spikes instead of freezing at 500 ms.
      if (this.pending.length >= 72) continue;
      const i = {
        seq: ++this.seq,
        life: this.life,
        tick: this.viewTick ?? this.latest.tick,
        mask,
        press: this.press,
        flags: +aim + 2 * fire + 4 * this.tap,
        yaw,
        pitch,
      };
      if (inspect && !i.flags) i.inspect = inspect;
      // Include a pending change until the authoritative frame acknowledges
      // it. Unmodified games and old servers use the original input shape.
      if (
        this.latest.state.build !== undefined &&
        this.build !== undefined &&
        (this.build !== this.player.build ||
          this.build !== this.latest.state.build)
      )
        i.build = this.build;
      this.release();
      this.pending.push(i);
      this.recording?.input(i);
      this.room.send("input", i);
      const swap = this.player.swap;
      const shot = this.player.advance(i, sounds);
      if (shot) fx(shot);
      if (!swap && this.player.swap) {
        sounds.cancelReload();
        sounds.handling?.(this.player.kits[this.player.slot], "stow");
      }
    }
  }
  // Render between two authoritative frames, never across a life boundary.
  sample(now) {
    // Local simulation publishes each tick. Network rooms send every third tick.
    const delay = this.room?.localSimulation
      ? 1
      : 3 + Math.min(2, (this.jitter ?? 0) * 0.12);
    const tick = Math.min(
      this.latest.tick,
      this.latest.tick - delay + (now - this.received) * 0.06,
    );
    // Never play the world backwards when a snapshot arrives late.
    this.displayTick = Math.max(this.displayTick ?? 0, tick);
    this.viewTick = Math.floor(this.displayTick);
    const b = this.frames.findIndex((f) => f.tick >= this.displayTick);
    const end = this.frames[b] ?? this.latest,
      start = this.frames[b - 1] ?? end;
    const t =
      start === end
        ? 1
        : Math.max(
            0,
            Math.min(
              1,
              (this.displayTick - start.tick) / (end.tick - start.tick),
            ),
          );
    return end.actors.map((v, j) => {
      const u = start.actors[j];
      if (u.life !== v.life || !u.hp || !v.hp) return v;
      const result = { ...v };
      for (const k of ["x", "z", "y", "eye", "lean", "pitch", "low", "prone"])
        result[k] = u[k] + (v[k] - u[k]) * t;
      // The timer counts down. Never interpolate from an idle zero into
      // a fresh reload, which would play the whole action backwards.
      if (u.slot === v.slot && v.loading && u.loading >= v.loading)
        result.loading = u.loading + (v.loading - u.loading) * t;
      if (
        u.slot === v.slot &&
        u.inspect * v.inspect > 0 &&
        Math.abs(v.inspect) >= Math.abs(u.inspect)
      )
        result.inspect = u.inspect + (v.inspect - u.inspect) * t;
      const delta = v.yaw - u.yaw;
      result.yaw = u.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * t;
      return result;
    });
  }
}
