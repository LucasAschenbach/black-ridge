import { Environment } from "../training/environment.js";
import { roster } from "../src/game/loadouts.js";
import { choices, modes } from "../multiplayer/rules.js";

function botOperators(value, operator) {
  if (!value || value === "mirror") return null;
  const kits = value.split(",");
  if (
    ![1, 7].includes(kits.length) ||
    kits.some((k) => !/^\d+$/.test(k) || !roster[Number(k)])
  )
    return null;
  return [
    operator,
    ...(kits.length === 1 ? Array(7).fill(Number(value)) : kits.map(Number)),
  ];
}

// Keep the 60 Hz simulation and the seven bots off the input/render thread.
self.onmessage = ({ data }) => {
  const { model, opponent, operator, settings } = data;
  const query = new URLSearchParams(settings);
  const takeover = query.has("seat");
  const full = query.get("count") === "8";
  const idSeat = takeover ? Number(query.get("seat")) : 0;
  const mode = Object.hasOwn(modes, query.get("mode"))
    ? query.get("mode")
    : "hardpoint";
  const duration = Number(query.get("duration"));
  const limit = Number(query.get("limit"));
  const env = new Environment(
    {
      human: takeover ? null : 0,
      // In a fresh match the human is seat 0. Fill Bravo before Alpha.
      // Keep count=8 links and simulation takeovers backward compatible.
      seats: takeover
        ? full
          ? [0, 1, 2, 3, 4, 5, 6, 7]
          : [0, 2, 4, 6].slice(0, Math.max(1, +query.get("count") || 1))
        : [1, 3, 5, 7, 2, 4, 6]
            .slice(0, Math.max(1, +query.get("count") || 1))
            .sort((a, b) => a - b),
      seed: +query.get("seed") || 7,
      mode,
      ...(!takeover && choices.duration.includes(duration) && { duration }),
      ...(!takeover && modes[mode].limits.includes(limit) && { limit }),
      operator,
      operators: takeover ? null : botOperators(query.get("loadout"), operator),
      difficulty: +query.get("difficulty") || 0,
    },
    full && takeover ? [model, opponent] : model,
  );
  const sim = env.sim,
    a = sim.actors[idSeat];
  if (takeover) {
    const end = Math.min(6000, Number(query.get("at")));
    if (!env.controllers.has(idSeat)) throw Error("Seat not controlled");
    for (let i = 0; i < end && !sim.game.finished; i++) env.step();
    env.controllers.delete(idSeat);
    env.events = [];
  }

  self.onmessage = ({ data }) => {
    if (data.type === "nextOperator") sim.queueOperator(a, data.operator);
    else sim.input(a, data);
  };
  function send(events) {
    const frame = sim.snapshot();
    for (const actor of frame.actors)
      actor.agent = env.controllers.has(actor.idx);
    self.postMessage({ ...frame, ...sim.personal(a), events });
  }
  send([]);
  const period = 1000 / 60;
  let next = performance.now() + period;
  function advance() {
    const now = performance.now();
    // Bound catch-up after a stall. Don't queue a burst of stale frames.
    next = Math.max(next, now - 2 * period);
    const events = [];
    while (now >= next && !sim.game.finished) {
      // Environment retains events across three ticks for the bots' hearing.
      const offset = sim.tick % 3 === 0 ? 0 : env.events.length;
      env.tick();
      events.push(...env.events.slice(offset));
      next += period;
    }
    send(events);
    if (!sim.game.finished) schedule();
  }
  function schedule() {
    setTimeout(
      () => {
        if (performance.now() < next) schedule();
        else advance();
      },
      Math.max(1, Math.ceil(next - performance.now())),
    );
  }
  if (!sim.game.finished) schedule();
};
