// WebSockets retransmit missing TCP segments. Measure application delivery,
// counting a probe only once, with a two-second deadline and 30-sample window.
export class ProbeWindow {
  pending = new Map();
  samples = [];
  serial = 0;
  send(time) {
    this.expire(time);
    this.pending.set(++this.serial, time);
    return this.serial;
  }
  expire(time) {
    for (const [id, start] of this.pending) {
      if (time - start < 2000) break;
      this.record(id, null);
    }
  }
  record(id, ms) {
    if (!this.pending.delete(id)) return;
    this.samples.push(ms);
    if (this.samples.length > 30) this.samples.shift();
  }
  receive(id, time) {
    this.expire(time);
    this.record(id, time - this.pending.get(id));
  }
  summary() {
    const valid = this.samples.filter((n) => n !== null);
    const recent = valid.slice(-5).sort((a, b) => a - b);
    const ping =
      recent.length && this.samples.slice(-3).some((n) => n !== null)
        ? Math.round(recent[Math.floor(recent.length / 2)])
        : null;
    const loss = this.samples.length
      ? Math.round(100 * (1 - valid.length / this.samples.length))
      : null;
    return { ping, loss };
  }
}
export function monitor(room, update) {
  const probes = new ProbeWindow();
  const show = () => update(probes.summary());
  room.onMessage("pong", (id) => {
    probes.receive(id, performance.now());
    show();
  });
  const tick = () => {
    if (document.hidden) {
      probes.pending.clear();
      return;
    }
    room.send("ping", probes.send(performance.now()));
    show();
  };
  const timer = setInterval(tick, 1000);
  const reset = () => {
    probes.pending.clear();
    probes.samples = [];
    tick();
  };
  document.addEventListener("visibilitychange", reset);
  room.onLeave(() => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", reset);
  });
  tick();
}
