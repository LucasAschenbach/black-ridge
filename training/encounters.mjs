// Fixed probes for contact and damage response. No training inputs or rewards.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Environment } from "./environment.js";
import { blocks, open } from "../multiplayer/simulation.js";
import { clearPath } from "../src/game/match.js";
import { bearing, range, wrap } from "./interface.js";
import { remember } from "./strategy.js";

const deg = 180 / Math.PI;
const camera = (c) => c.raw?.visible ?? c.obs.visible;
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const error = (a, b) => Math.abs(bearing({ ...a.p, yaw: a.yaw }, b.p)) * deg;
function setPose(a, x, z, yaw) {
  a.player.reset(x, z);
  Object.assign(a.p, { x, z, eye: 1.65 });
  a.yaw = yaw;
  a.protectedUntil = 0;
}

// Let the policy control its own approach. Present a single stationary enemy
// at a fixed offset, rejecting obscured or out-of-bounds placements.
function stage(model, mode, seed, kind) {
  const shot = kind === "shot";
  const e = new Environment(
    { mode, seed, scenario: "behind", human: 1 },
    model,
  );
  const [a, b] = e.sim.actors,
    c = e.controllers.get(0);
  const x = (seed % 13) - 6,
    z = kind === "field" ? 5 : 20;
  if (!open(x, z, 0.45)) return;
  e.sim.vacant(b);
  setPose(a, x, z, ((seed % 5) - 2) * 0.075);
  c.state = {};
  e.observe();
  const steps = shot ? 55 + (seed % 26) : 8 + (seed % 5);
  for (let i = 0; i < steps; i++) e.step();
  if (!shot && (kind === "base" ? a.p.z < 13 : Math.abs(a.p.z) > 10)) return;
  const direction = seed % 2 ? 1 : -1;
  const offset = direction * (shot ? 105 + (seed % 46) : 18 + (seed % 15));
  const theta = a.yaw + offset / deg;
  const d = shot ? 4 : 3.5;
  const target = {
    x: a.p.x - d * Math.sin(theta),
    z: a.p.z - d * Math.cos(theta),
    eye: 1.65,
  };
  if (
    Math.abs(target.x) > 30 ||
    Math.abs(target.z) > 21 ||
    (kind === "base" && target.z < 13) ||
    (kind === "field" && Math.abs(target.z) > 10) ||
    !open(target.x, target.z, 0.4) ||
    !clearPath(a.p, target, blocks)
  )
    return;
  e.sim.replace(b, 0);
  setPose(b, target.x, target.z, theta + Math.PI);
  // Avoid generating an artificial footstep when introducing the opponent.
  c.state.steps?.delete(b.idx);
  e.events = [];
  e.observe();
  if (camera(c).includes(b.idx) === shot) return;
  return { e, a, b, c, offset };
}

export function contact(model, mode, seed, kind) {
  const trial = stage(model, mode, seed, kind);
  if (!trial) return;
  const { e, a, b, c, offset } = trial;
  const yaw = a.yaw;
  let visible = 0,
    fired = false,
    passed = false,
    closest = Infinity,
    aimed = 0,
    aligned = false;
  for (let t = 0; t < 40 && b.hp > 0; t++) {
    const seen = camera(c).includes(b.idx);
    if (seen) visible++;
    const angle = error(a, b);
    aimed = seen && angle <= 10 ? aimed + 1 : 0;
    aligned ||= aimed >= 3;
    e.step();
    fired ||=
      seen &&
      angle <= 15 &&
      e.events.some((ev) => ev.kind === "shot" && ev.from === a.idx);
    closest = Math.min(closest, range(a.p, b.p));
    // Crossing the opponent's plane in the original direction requires
    // actual forward travel. Turning away in place cannot count as a pass.
    const beyond =
      (b.p.x - a.p.x) * Math.sin(yaw) + (b.p.z - a.p.z) * Math.cos(yaw);
    passed ||= closest <= 3 && beyond > 0.5;
  }
  const hit = a.stats.damage > 0;
  if (visible < 3 && !hit) return;
  const engaged = aligned || fired || hit;
  return {
    mode,
    seed,
    kind,
    offset,
    visibleMs: visible * 50,
    aligned,
    fired,
    hit,
    passed,
    ignored: passed && !engaged,
  };
}

// Same policy seed, warm-up, sound and opponent in both branches. Apply
// one nonlethal hit through normal damage handling, or only play the shot.
function response(trial, damage) {
  const { e, a, b, c } = trial;
  const hp = a.hp;
  e.sim.events.push({ kind: "shot", from: b.idx });
  if (damage) e.sim.hurt(b, a, 30);
  e.step();
  if (
    hp - a.hp !== (damage ? 30 : 0) ||
    !(c.raw ? c.raw.sound?.gain : c.obs.x[35]) ||
    camera(c).includes(b.idx)
  )
    return;
  const yaw = a.yaw;
  const track = [];
  for (let i = 0; i < 20; i++) {
    e.step();
    track.push({
      x: a.p.x,
      z: a.p.z,
      yaw: wrap(a.yaw - yaw) * deg,
      low: !!(c.action.values[8] || c.action.values[11]),
      cover: !clearPath(a.p, b.p, blocks),
      saw: camera(c).includes(b.idx),
      hit: a.stats.damage > 0,
    });
  }
  return track;
}
export function shotPair(model, mode, seed) {
  const pair = stage(model, mode, seed, "shot");
  if (!pair) return;
  const hit = response(pair, true);
  if (!hit) return;
  const control = response(stage(model, mode, seed, "shot"), false);
  if (!control) return;
  // The bot must actually turn toward the impact bearing. A control
  // trajectory that merely turns away cannot earn credit.
  const improvement = (yaw) =>
    Math.abs(pair.offset) - Math.abs(wrap((pair.offset - yaw) / deg) * deg);
  const extraTurn = Math.max(
    0,
    ...hit.map((p, i) =>
      Math.min(
        improvement(p.yaw),
        improvement(p.yaw) - improvement(control[i].yaw),
      ),
    ),
  );
  const displacement = Math.max(...hit.map((p, i) => range(p, control[i])));
  const low = hit.some(
    (p, i) =>
      p.low && !control[i].low && hit[i + 1]?.low && !control[i + 1].low,
  );
  const cover = hit.some(
    (p, i) =>
      p.cover &&
      !control[i].cover &&
      hit[i + 1]?.cover &&
      !control[i + 1].cover,
  );
  const saw = hit.some((p) => p.saw),
    sawMiss = control.some((p) => p.saw);
  return {
    mode,
    seed,
    kind: "shot",
    offset: pair.offset,
    extraTurn,
    displacement,
    low,
    cover,
    saw,
    sawMiss,
    turned: extraTurn >= 15,
    shifted: displacement >= 0.5,
    returned: hit.some((p) => p.hit),
  };
}

// Counterfactual prior lives. The only difference is the player's own
// repeated deaths in a predetermined lane. No attacker or current stimuli.
export function routePair(model, mode, seed) {
  const origin = { x: (seed % 11) - 5, z: 19 };
  const danger = { x: origin.x + (seed % 2 ? 2 : -2), z: 13 };
  if (!open(origin.x, origin.z, 0.45) || !open(danger.x, danger.z, 0.45))
    return;
  function route(exposed) {
    const e = new Environment(
      { mode, seed, scenario: "behind", human: 1 },
      model,
    );
    const [a, b] = e.sim.actors,
      c = e.controllers.get(0);
    e.sim.vacant(b);
    setPose(a, origin.x, origin.z, 0);
    c.state = {};
    c.history = { events: [] };
    if (exposed)
      for (const life of [1, 2])
        remember(
          c.history,
          { p: danger, hp: 0, life },
          life === 1 ? -1800 : -600,
        );
    e.observe();
    const path = [];
    for (let i = 0; i < 60; i++) {
      e.step();
      path.push({ x: a.p.x, z: a.p.z });
    }
    return {
      path,
      closest: Math.min(...path.map((p) => range(p, danger))),
      progress: origin.z - a.p.z,
    };
  }
  const clean = route(false),
    remembered = route(true);
  const gap = Math.max(
    ...clean.path.map((p, i) => range(p, remembered.path[i])),
  );
  return {
    mode,
    seed,
    kind: "route",
    gap,
    changed: gap >= 1,
    clearance: remembered.closest - clean.closest,
    progress: remembered.progress - clean.progress,
  };
}

export function evaluateEncounters(model, n = 24) {
  if (!Number.isInteger(n) || n < 1) throw Error("Invalid trial count");
  const rows = [],
    stats = {};
  for (const mode of ["tdm", "hardpoint"]) {
    if (model.selfplay?.strategic) {
      const routes = [];
      for (let i = 0; i < 50 * n && routes.length < n; i++) {
        const route = routePair(model, mode, 376001 + i);
        if (route) routes.push(route);
      }
      if (routes.length !== n) throw Error("Insufficient route fixtures");
      rows.push(...routes);
      for (const field of ["changed", "gap", "clearance", "progress"])
        stats["encounter/" + mode + "_route_" + field] = mean(
          routes.map((t) => +t[field]),
        );
    }
    const groups = { base: [], field: [], shot: [] };
    for (let i = 0; i < n * 50 && groups.base.length < n; i++) {
      const seed = 271001 + i;
      const base = contact(model, mode, seed, "base");
      if (!base) continue;
      const field = contact(model, mode, seed, "field");
      if (!field) continue;
      groups.base.push(base);
      groups.field.push(field);
    }
    for (let i = 0; i < n * 30 && groups.shot.length < n; i++) {
      const seed = 271001 + i;
      const t = shotPair(model, mode, seed);
      if (t) groups.shot.push(t);
    }
    for (const [kind, trials] of Object.entries(groups)) {
      if (trials.length < n)
        throw Error("Insufficient valid " + mode + " " + kind + " encounters");
      rows.push(...trials);
      const put = (key, v) =>
        (stats["encounter/" + mode + "_" + kind + "_" + key] = v);
      put("n", trials.length);
      for (const field of kind === "shot"
        ? [
            "turned",
            "shifted",
            "low",
            "cover",
            "saw",
            "sawMiss",
            "returned",
            "extraTurn",
            "displacement",
          ]
        : ["aligned", "fired", "hit", "passed", "ignored"])
        put(field, mean(trials.map((t) => +t[field])));
    }
  }
  return { epoch: model.epoch, stats, rows };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [file, dest, n = "24"] = process.argv.slice(2);
  const result = evaluateEncounters(JSON.parse(readFileSync(file)), Number(n));
  writeFileSync(dest, JSON.stringify(result));
  console.log(JSON.stringify(result.stats));
}
