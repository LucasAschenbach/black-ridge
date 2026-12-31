// Laboratory-only rule and equipment variation. No roster or global profile mutation.
import { rivalScore } from "../src/game/match.js";
import { roster } from "../src/game/loadouts.js";
import { profiles } from "../src/game/combat.js";

function tune(kit, speed, power, capacity, distance) {
  const p = kit.profile;
  return {
    ...kit,
    interval: kit.interval * speed,
    damage: Math.round(kit.damage * power),
    mag: Math.max(3, Math.round(kit.mag * capacity)),
    profile: { ...p, base: p, near: p.near * distance, far: p.far * distance },
  };
}
export function equipment(index, domain, seed) {
  const kit = roster[index];
  if (domain === "novel") {
    // Four frozen challenge kits outside the sampled cadence and power ranges.
    const [speed, power, capacity, range, mode] = [
      [1.65, 1.46, 0.6, 1.18, "Semi"],
      [1.45, 1.4, 0.75, 1.35, "Auto"],
      [0.63, 0.67, 1.5, 0.8, "Semi"],
      [0.68, 0.7, 1.5, 0.8, "Pump"],
    ][index];
    return [
      { ...tune(kit, speed, power, capacity, range), mode },
      { ...tune(roster[1].secondary, 0.64, 0.68, 1.2, 0.82), mode: "Auto" },
    ];
  }
  if (domain !== "train") return [kit, kit.secondary];
  let state = (seed + Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  const draw = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const weapon = (k) =>
    tune(
      k,
      0.8 + 0.4 * draw(),
      0.82 + 0.36 * draw(),
      0.6 + 0.7 * draw(),
      0.75 + 0.5 * draw(),
    );
  const primary = weapon(kit);
  // Decouple trigger type from the operator for a subset of training kits.
  if (kit.mode === "Auto" && draw() < 0.25) primary.mode = "Semi";
  return [primary, weapon(roster[draw() < 0.5 ? 0 : 1].secondary)];
}
export function validRules(r) {
  return (
    [r.radius, r.period, r.kill, r.inside].every(Number.isFinite) &&
    r.period >= 1 &&
    r.radius > 0 &&
    r.kill >= 0 &&
    r.inside >= 0
  );
}
export function configureRules(sim, rules) {
  const g = sim.game;
  if (g.tdm || !rules) return;
  g.radius = rules.radius;
  // Kill credit supplements the game's normal uncontested zone scoring.
  const hurt = sim.hurt.bind(sim);
  sim.hurt = (a, b, ...rest) => {
    const live = b.hp > 0;
    hurt(a, b, ...rest);
    if (!live || b.hp > 0 || a.team === b.team) return;
    const bonus = rules.kill + (g.inside(a.p) ? rules.inside : 0);
    g.scores[a.team] = Math.min(g.limit, g.scores[a.team] + bonus);
    if (g.scores[a.team] >= g.limit) g.finished = true;
  };
}
function describe(k) {
  const p = k.profile;
  return [
    k.damage / 100,
    k.interval,
    k.mag / 40,
    +(k.mode === "Auto"),
    p.pellets / 9,
    p.near / 50,
    p.far / 80,
    p.floor,
    p.hip * 10,
    p.aimed * 20,
    p.kick * 25,
    p.critical / 2,
    +!!k.scoped,
    k.fov / 60,
    p.focus / 25,
    +((p.base ?? p) === profiles.runner),
  ];
}
export function context(pl, g, team, rules, state) {
  const [a, b] = pl.kits;
  const zone = !g.tdm && g.mode !== "ffa";
  return [
    a.pace,
    a.hp / 100,
    pl.cool,
    pl.recovery,
    ...state.slice(4),
    ...describe(a),
    ...describe(b),
    +zone,
    zone ? (rules?.kill ?? 0) / 4 : 0.25,
    zone ? (rules?.inside ?? 0) / 4 : 0,
    zone ? g.radius / 5 : 0,
    zone && !g.points ? Math.min(2, (rules?.period ?? 60) / 60) : 0,
    g.limit / 150,
    g.scores[team] / g.limit,
    (g.mode === "ffa" ? rivalScore(g, team) : g.scores[1 - team]) / g.limit,
  ];
}
