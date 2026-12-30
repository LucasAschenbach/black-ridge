import {
  recordingMeta,
  recordingMode,
  entity,
  timeline,
  objective,
  gameEvent,
  body,
} from "./schema.js";
import { maskOf, actions } from "../multiplayer/player.js";

export function canRecord() {
  return !!globalThis.crypto?.randomUUID && !!globalThis.crypto.subtle &&
    typeof CompressionStream !== "undefined";
}

export function createRecorder(config, notice) {
  let worker,
    current,
    pending = 0,
    blockedSession;
  const send = (data) => {
    try {
      if (!worker) {
        worker = new Worker(new URL("./worker.js", import.meta.url), {
          type: "module",
        });
        worker.onmessage = ({ data }) => {
          if (data.id || data.failed) pending--;
          if (data.failed && current?.meta.id === data.failed) {
            blockedSession = current.meta.session ?? "personal";
            current = null;
          }
          notice(data.notice);
        };
        worker.onerror = () => {
          current = null;
          worker.terminate();
          worker = null;
          pending = 0;
          notice("Recorder unavailable");
        };
      }
      worker.postMessage(data);
    } catch {
      current = null;
      if (data.meta) pending--;
      notice("Browser recording unavailable");
    }
  };
  function flush(end) {
    const r = current;
    if (!r) return;
    if (pending >= 4) {
      blockedSession = r.meta.session ?? "personal";
      current = null;
      notice("Recording interrupted. Storage is too slow.");
      return;
    }
    if (end) r.meta.end = end;
    if (!Object.keys(r.streams).length && !end) return;
    pending++;
    send({
      meta: r.meta,
      streams: r.streams,
      map: r.map,
      // Even with zero retention, checkpoints need space before a receipt.
      budget: (config.limit || 64) * 1024 * 1024,
    });
    r.meta.count++;
    r.streams = {};
    r.saved = performance.now();
  }
  function emit(name, row) {
    if (!current) return;
    (current.streams[name] ??= []).push(row);
    if (
      (name === "inputs" || name === "observations" || name === "game") &&
      (performance.now() - current.saved >= 10000 ||
        current.streams[name].length >= 5000)
    )
      flush();
  }
  function stamp() {
    return {
      us: Math.round((performance.now() - current.start) * 1000),
      tick: current.tick,
    };
  }
  function event(kind, actor, extra = {}) {
    if (current?.meta.personal && actor != null && actor !== current.meta.self)
      return;
    if (current) emit("events", { ...stamp(), kind, actor, ...extra });
  }
  function stop(reason) {
    if (!current) return;
    event(reason);
    flush(reason);
    current = null;
  }
  function start(info, map) {
    stop("restart");
    if (!config.enabled) return;
    if (!canRecord()) {
      blockedSession = info.session ?? "personal";
      notice("Recording requires a modern browser on HTTPS or localhost.");
      return;
    }
    const start = performance.now();
    const meta = {
      ...recordingMeta(info.mode),
      id: crypto.randomUUID(),
      created: Date.now(),
      count: 0,
      build:
        import.meta.env.VITE_BUILD_ID ||
        (import.meta.env.PROD
          ? new URL(import.meta.url).pathname.split("/").pop()
          : "development"),
      actions: [...actions, "aim", "fire", "scoreboard"],
      share: !!config.uploadURL,
      endpoint: config.uploadURL || undefined,
      ...info,
    };
    current = {
      meta,
      start,
      saved: start,
      tick: 0,
      streams: {},
      map,
      next: 0,
      dx: 0,
      dy: 0,
      mask: 0,
      press: 0,
      release: 0,
      world: timeline(emit),
    };
    event("start");
  }
  function snapshot(f, map, checkpoint) {
    if (!config.enabled) return;
    // A client may always keep its own trajectory. Only the server can
    // authorize a shared segment, and each change starts a separate archive.
    const capture = !checkpoint && config.online ? f.capture : null;
    const session = capture?.id ?? null;
    if (blockedSession === (session ?? "personal")) return;
    if (!current || current.meta.session !== session) {
      start(
        {
          online: !checkpoint,
          personal: !checkpoint && !session,
          session,
          self: f.id,
          mode: recordingMode(f.game),
          hz: 60,
          worldHz: checkpoint ? 60 : 20,
          difficulty: checkpoint?.difficulty ?? capture?.difficulty,
          duration: f.game.duration,
          limit: f.game.limit,
          ...(checkpoint
            ? {
                policy: "bot-lab",
                checkpoint: {
                  ...checkpoint,
                  startTick: f.tick,
                  neuralSeats: f.actors
                    .filter((a) => a.agent)
                    .map((a) => a.idx),
                  operators: f.actors.map((a) => a.botOperator ?? a.operator),
                },
                operator: f.actors[f.id].operator,
                share: !!(config.uploadURL || config.labURL),
                endpoint: config.uploadURL || config.labURL,
              }
            : {
                share: !!(
                  session &&
                  config.uploadURL &&
                  capture.share === true
                ),
              }),
        },
        map,
      );
      if (!current) return;
    }
    const r = current;
    r.tick = f.tick;
    const time = { ...stamp(), ack: f.ack };
    if (r.meta.personal) {
      r.world(time, objective(f.game), [entity(f.actors[f.id])]);
    } else {
      r.world(time, objective(f.game), f.actors.map(entity));
      for (const e of f.events) emit("events", { ...time, ...gameEvent(e) });
    }
    if (f.game.finished) stop("finished");
  }
  function input(keys, yaw, pitch, aim, fire, slot, dt, packet) {
    const r = current;
    if (!r) return;
    if (!r.meta.online && !r.meta.checkpoint) r.tick++;
    const mask =
      (packet?.mask ??
        maskOf({
          ...keys,
          KeyC: keys.KeyC || keys.ControlLeft || keys.ControlRight,
          ShiftLeft: keys.ShiftLeft || keys.ShiftRight,
        })) |
      (+aim << actions.length) |
      (+fire << (actions.length + 1)) |
      (+!!keys.Tab << (actions.length + 2));
    emit("inputs", {
      ...stamp(),
      dt,
      seq: packet?.seq,
      view: packet?.tick,
      life: packet?.life,
      flags: packet?.flags,
      build: packet?.build,
      mask,
      pressed: r.press | (mask & ~r.mask) | (packet?.press ?? 0),
      released: r.release | (r.mask & ~mask),
      dx: r.dx,
      dy: r.dy,
      yaw,
      pitch,
      slot,
    });
    r.mask = mask;
    r.dx = r.dy = r.press = r.release = 0;
  }
  function edge(code, down) {
    if (!current) return;
    const key =
      {
        ControlLeft: "KeyC",
        ControlRight: "KeyC",
        ShiftRight: "ShiftLeft",
        Tab: "scoreboard",
      }[code] ?? code;
    const bit = current.meta.actions.indexOf(key);
    if (bit >= 0) current[down ? "press" : "release"] |= 1 << bit;
  }
  function sample(seconds, reader, force = false) {
    const r = current;
    if (!r || (!force && seconds + 1e-6 < r.next)) return;
    r.next = Math.floor((seconds + 1e-6) * 20 + 1) / 20;
    const { game, actors, view, motion, own, visibleActors } = reader();
    const time = { ...stamp(), seconds };
    if (!r.meta.online && !r.meta.checkpoint)
      r.world(time, game ? objective(game) : null, actors);
    if (r.meta.personal) {
      delete view.visible;
      delete view.spotted;
    } else {
      for (const actor of visibleActors) emit("visible", { ...time, ...actor });
    }
    emit("observations", { ...time, ...view, ...body(motion), ...own });
  }
  return {
    start,
    stop,
    snapshot,
    input,
    edge,
    event,
    sample,
    get active() {
      return !!current;
    },
    get personal() {
      return !!current?.meta.personal;
    },
    get online() {
      return !!current?.meta.online;
    },
    mouse(x, y) {
      if (current) {
        current.dx += x;
        current.dy += y;
      }
    },
    pause() {
      const r = current;
      if (r) {
        event("pause");
        flush();
        r.dx = r.dy = r.mask = r.press = r.release = 0;
      }
    },
    update(trimLimit = false) {
      if (
        current &&
        !config.uploadURL &&
        !(current.meta.checkpoint && config.labURL && config.enabled)
      )
        current.meta.share = false;
      if (!config.enabled || (!config.online && current?.meta.session))
        stop("disabled");
      blockedSession = undefined;
      if (worker || config.enabled || trimLimit)
        send({
          uploadURL:
            config.uploadURL || (config.enabled && config.labURL) || "",
          deleteAfterUpload: config.limit === 0,
          trimBudget: trimLimit ? config.limit * 1048576 : 0,
        });
    },
  };
}
