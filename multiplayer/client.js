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
    this.previousEye = this.player.eye.clone();
    this.eyeOffset = this.player.eye.clone().setScalar(0);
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
    if (fresh && self.operator >= 0 && self.operator !== this.player.operator)
      this.player.selectOperator(self.operator);
    this.eyeOffset.add(this.player.eye);
    this.previousEye.sub(this.player.eye);
    this.player.restore(f.state);
    this.pending = this.pending.filter((i) => i.seq > f.ack);
    // Rebuild both ends of the presentation interval on the corrected path.
    if (!this.pending.length) this.previousEye.add(this.player.eye);
    for (let j = 0; j < this.pending.length; j++) {
      if (j === this.pending.length - 1) this.previousEye.copy(this.player.eye);
      this.player.advance(this.pending[j]);
    }
    // Keep small corrections out of the camera for a few frames. Simulation,
    // including the next shot, always uses the fully reconciled position.
    this.eyeOffset.sub(this.player.eye);
    if (fresh || !self.hp || this.eyeOffset.lengthSq() > 0.5 ** 2) {
      this.eyeOffset.setScalar(0);
      this.previousEye.copy(this.player.eye);
    }
    return fresh;
  }
  renderEye(out, dt) {
    // Only interpolate the camera position. Aim and firing use current input.
    out.lerpVectors(this.previousEye, this.player.eye, this.bank / step);
    const offset = this.eyeOffset;
    if (offset.lengthSq() < 1e-6) return out;
    offset.multiplyScalar(Math.exp(-dt / 0.045));
    if (!this.player.motion.open(out.x + offset.x, out.z + offset.z, 0.15, this.player.motion.height)) {
      offset.setScalar(0);
      return out;
    }
    return out.add(offset);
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
      if (this.pending.length >= 72) {
        this.previousEye.copy(this.player.eye);
        continue;
      }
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
      this.previousEye.copy(this.player.eye);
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
    const local = this.room?.localSimulation;
    // Reserve four mean deviations, capped at one extra 50 ms snapshot.
    const delay = local
      ? 1
      : 3 + Math.min(3, (4 * (this.jitter ?? 0)) / (1000 * step));
    const latest = this.latest.tick;
    const target = latest - delay + (now - this.received) / (1000 * step);
    const previous = this.displayTick ?? 0;
    const delta = now - this.sampleTime;
    this.sampleTime = now;
    // Packet delivery can bunch up even on a fast connection. Steer playback
    // toward the buffer target at up to +/- 8%, re-locking after long stalls.
    let tick = target;
    if (
      !local &&
      this.displayTick != null &&
      delta <= 250 &&
      latest - previous <= 12
    ) {
      const advance = Math.max(0, delta) / (1000 * step);
      const error = target - (previous + advance);
      tick =
        previous +
        advance * (1 + Math.max(-0.08, Math.min(0.08, error * 0.06)));
    }
    this.displayTick = Math.max(previous, Math.min(latest, tick));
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
      const current = this.latest.actors[j];
      if (current.life !== v.life || !current.hp) return current;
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
