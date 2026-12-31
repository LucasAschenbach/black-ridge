import { captureSeconds, dominationZones, zones } from "../src/game/match.js";

const flagZones = dominationZones.map((zone) => zones.indexOf(zone));

// Explicit allowlist: no callsigns, lobby IDs, auth tokens or chat.
export const versions = {
  schema: 1,
  objective: 2,
  physics: 1,
  map: "sector07",
  observation: 1,
  action: 1,
  policy: "classical-v5",
};

export function recordingMeta(mode) {
  return {
    ...versions,
    mode,
    ...(mode === "domination" && { captureSeconds }),
  };
}

// Older snapshots only distinguish Team Deathmatch from Hardpoint.
export function recordingMode(game) {
  return game.mode ?? (game.tdm ? "tdm" : "hardpoint");
}

export function objective(g) {
  const row = { seconds: g.seconds };
  // In FFA the actor's team is its score index, even for solo self (id -1).
  for (let i = 0; i < g.scores.length; i++) row["score" + i] = g.scores[i];
  if (g.points) {
    g.points.forEach((point, i) => {
      const key = "flag" + i;
      // Retain the compact replay colour code alongside the independent state.
      row[key] = point.contested ? 2 : point.owner;
      row[key + "Zone"] = flagZones[i];
      row[key + "Owner"] = point.owner;
      row[key + "Capturing"] = point.capturing;
      row[key + "Progress"] = point.progress;
      row[key + "Contested"] = +point.contested;
    });
  } else if (recordingMode(g) === "hardpoint") {
    row.zone = g.index;
    row.owner = g.owner;
    row.remaining = g.remaining;
  }
  return row;
}
export function body(m) {
  return {
    vx: m.velocity.x,
    vz: m.velocity.z,
    vy: m.vy,
    run: m.run,
    low: m.crouch,
    prone: m.proneWeight,
    slide: m.slide,
    vault: +!!m.vault,
    grounded: +(m.grounded ?? (!m.height && !m.vault)),
  };
}
export function entity(v) {
  return {
    id: v.idx,
    team: v.team,
    life: v.life,
    operator: v.botOperator ?? v.operator,
    human: +(v.operator >= 0 && !v.agent),
    vacant: +!!v.vacant,
    x: v.x,
    z: v.z,
    y: v.y,
    eye: v.eye,
    yaw: v.yaw,
    pitch: v.pitch,
    lean: v.lean,
    low: v.low,
    prone: v.prone,
    hp: v.hp,
    slot: v.slot,
    ...(v.fittings && { fittings: v.fittings }),
    loading: v.loading,
  };
}
export function decision(plan) {
  return {
    mode: plan.mode,
    intent: plan.intent,
    source: plan.source,
    confidence: plan.confidence,
    goalX: plan.destination?.x,
    goalZ: plan.destination?.z,
    wishX: plan.vx,
    wishZ: plan.vz,
    gaze: plan.heading,
  };
}
export function gameEvent(e) {
  return {
    kind: e.kind,
    actor: e.from,
    target: e.to,
    critical: e.critical == null ? null : +e.critical,
    dead: e.dead == null ? null : +e.dead,
  };
}
// Changes detected from snapshots also cover bot replacement and respawns.
export function timeline(emit) {
  let previous = new Map(),
    last;
  return (time, game, actors) => {
    if (game) {
      emit("game", { ...time, ...game });
      if (
        game.zone != null &&
        (last?.zone !== game.zone || last?.owner !== game.owner)
      )
        emit("events", {
          ...time,
          kind: "objective",
          zone: game.zone,
          owner: game.owner,
        });
      // Emit transitions only. Continuous capture progress lives in game rows.
      for (let i = 0; game["flag" + i + "Owner"] != null; i++) {
        const key = "flag" + i;
        if (
          last?.[key + "Owner"] === game[key + "Owner"] &&
          last?.[key + "Capturing"] === game[key + "Capturing"] &&
          last?.[key + "Contested"] === game[key + "Contested"]
        )
          continue;
        emit("events", {
          ...time,
          kind: "objective",
          flag: i,
          zone: game[key + "Zone"],
          owner: game[key + "Owner"],
          capturing: game[key + "Capturing"],
          contested: game[key + "Contested"],
          progress: game[key + "Progress"],
        });
      }
      last = game;
    }
    for (const a of actors) {
      const old = previous.get(a.id);
      const event = (kind) =>
        emit("events", { ...time, kind, actor: a.id, life: a.life });
      if (!old || old.vacant !== a.vacant || old.human !== a.human)
        event(a.vacant ? "vacant" : a.human ? "player" : "bot");
      if (!a.vacant) {
        if (!old || a.life !== old.life || (!old.hp && a.hp)) event("spawn");
        else if (a.hp < old.hp) {
          emit("events", {
            ...time,
            kind: "damage",
            actor: a.id,
            amount: old.hp - a.hp,
          });
          if (!a.hp) event("death");
        }
        if (old && old.slot !== a.slot) event("equip");
        if (a.loading && !old?.loading) event("reload");
      }
      emit("world", { ...time, ...a });
      previous.set(a.id, a);
    }
  };
}
