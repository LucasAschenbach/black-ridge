// Explicit allowlist: no callsigns, lobby IDs, auth tokens or chat.
export const versions = {
  schema: 1,
  physics: 1,
  map: "sector07",
  observation: 1,
  action: 1,
  policy: "classical-v2",
};
export function objective(g) {
  return {
    zone: g.index,
    owner: g.owner,
    remaining: g.remaining,
    score0: g.scores[0],
    score1: g.scores[1],
  };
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
    grounded: +(!m.height && !m.vault),
  };
}
export function entity(v) {
  return {
    id: v.idx,
    team: v.team,
    life: v.life,
    operator: v.operator,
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
      if (!last || last.zone !== game.zone || last.owner !== game.owner)
        emit("events", {
          ...time,
          kind: "objective",
          zone: game.zone,
          owner: game.owner,
        });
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
