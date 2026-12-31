import { aimFov, kits } from "../game/loadouts.js";
import { zones, spawn } from "../game/match.js";
import { makeField } from "../game/navigation.js";

export const weaponFields = {
  rpm: ["Fire rate", 60, 1500, 1, " RPM"],
  damage: ["Base damage", 1, 200, 1, ""],
  near: ["Falloff starts", 0, 99, 1, " m"],
  far: ["Falloff ends", 1, 100, 1, " m"],
  floor: ["Damage retained", 0, 100, 1, "%"],
  hip: ["Hip spread", 0, 20, 0.1, "%"],
  aimed: ["Aimed spread", 0, 20, 0.1, "%"],
  burst: ["Burst buildup", 0, 250, 5, "%"],
  kick: ["View kick", 0, 50, 0.5, ""],
};
export const cameraFields = {
  fov: ["Vertical FOV", 45, 105, 1, "°"],
  aimFov: ["Aimed FOV", 10, 80, 1, "°"],
  body: ["Body camera", 0, 100, 1, "%"],
  sway: ["Camera roll", 0, 200, 5, "%"],
  blur: ["Motion blur", 0, 100, 1, "%"],
  ev: ["Exposure", -2, 2, 0.05, " EV"],
  grain: ["Film grain", 0, 250, 5, "%"],
  fog: ["Distance haze", 0, 200, 5, "%"],
};
export const mapFields = {
  heading: ["Start direction", -180, 180, 5, "°"],
  period: ["Zone rotation", 10, 120, 5, " s"],
};
const stock = kits.map(({ interval, damage, profile: p }) => ({
  rpm: Math.round(60 / interval),
  damage,
  near: p.near,
  far: p.far,
  floor: Math.round(p.floor * 100),
  hip: +(p.hip * 100).toFixed(1),
  aimed: +(p.aimed * 100).toFixed(1),
  burst: 100,
  kick: p.kick * 1000,
}));
export function defaults({ fov = 66, body = 55, blur = 40 } = {}) {
  return {
    version: 1,
    weapons: structuredClone(stock),
    camera: { fov, aimFov, body, blur, sway: 100, ev: 0, grain: 100, fog: 100 },
    map: {
      heading: 0,
      period: 60,
      start: { x: 0, z: 19 },
      zones: zones.map(({ x, z }) => ({ x, z })),
      cover: [],
    },
  };
}
export function tunedKit(i, v) {
  const k = kits[i];
  return {
    ...k,
    damage: v.damage,
    interval: v.rpm === stock[i].rpm ? k.interval : 60 / v.rpm,
    profile: {
      ...k.profile,
      base: k.profile,
      near: v.near,
      far: v.far,
      floor: v.floor / 100,
      hip: v.hip / 100,
      aimed: v.aimed / 100,
      kick: v.kick / 1000,
      burst: v.burst / 100,
    },
  };
}
export const coverBox = ({ x, z }) => ({ x, z, w: 0.67, d: 0.67, h: 1.34 });
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
function fields(input, spec) {
  const result = {};
  for (const [key, [title, min, max, step]] of Object.entries(spec)) {
    const n = input?.[key];
    check(
      Number.isFinite(n) &&
        n >= min &&
        n <= max &&
        Math.abs((n - min) / step - Math.round((n - min) / step)) < 0.0001,
      "Invalid " + title.toLowerCase(),
    );
    result[key] = n;
  }
  return result;
}
function point(p) {
  const { x, z } = p ?? {};
  check(
    Number.isFinite(x) &&
      Number.isFinite(z) &&
      Number.isInteger(x * 2) &&
      Number.isInteger(z * 2) &&
      x >= -32 &&
      x <= 26 &&
      z >= -23 &&
      z <= 23 &&
      (x < 20 || (z > -18 && z < 6)),
    "Place inside Sector 07",
  );
  return { x, z };
}
// Read known fields only. Imported presets and interactive edits share the
// same collision and reachability checks, including every team spawn.
export function validate(input, blocks, routes, foes) {
  check(
    input?.version === 1 &&
      Array.isArray(input.weapons) &&
      input.weapons.length === kits.length,
    "Expected a Black Ridge v1 preset",
  );
  const weapons = input.weapons.map((v) => {
    const row = fields(v, weaponFields);
    check(row.far > row.near, "Falloff end must follow its start");
    return row;
  });
  const m = input.map;
  check(
    Array.isArray(m?.zones) &&
      m.zones.length === zones.length &&
      Array.isArray(m.cover) &&
      m.cover.length <= 24,
    "Use five zones and up to 24 crates",
  );
  const map = {
    ...fields(m, mapFields),
    start: point(m.start),
    zones: m.zones.map(point),
    cover: m.cover.map(point),
  };
  const boxes = [...blocks];
  const clear = (x, z, r) =>
    !boxes.some(
      (b) =>
        b.h > 0 && Math.abs(b.x - x) < b.w + r && Math.abs(b.z - z) < b.d + r,
    );
  for (const p of map.cover) {
    check(clear(p.x, p.z, 0.68), "Crates need clear ground");
    boxes.push(coverBox(p));
  }
  const nav = makeField(clear);
  nav.refresh(0, 19);
  const accessible = (x, z) => clear(x, z, 0.42) && nav.reachable(x, z);
  check(
    accessible(map.start.x, map.start.z),
    "Choose a reachable start on open ground",
  );
  check(
    foes.every((f) => Math.hypot(f.x - map.start.x, f.z - map.start.z) > 1.5),
    "Too close to a hostile start",
  );
  for (const [i, p] of map.zones.entries()) {
    check(accessible(p.x, p.z), "Zone " + (i + 1) + " needs reachable ground");
    check(
      map.zones.slice(0, i).every((q) => Math.hypot(p.x - q.x, p.z - q.z) > 1),
      "Separate the zone centers",
    );
  }
  const fixed = [...foes, { x: 0, z: 19 }];
  for (let i = 0; i < 8; i++) fixed.push(spawn(i % 2, i >> 1));
  check(
    fixed.every((p) => accessible(p.x, p.z)) &&
      routes.every(([x, z]) => nav.reachable(x, z)),
    "Keep spawns and routes open",
  );
  return {
    version: 1,
    weapons,
    // Older v1 drafts persisted the previous six weapon-specific zooms.
    // Upgrade just those, keeping the rest of the user's tuning intact.
    camera: fields({ aimFov, ...input.camera }, cameraFields),
    map,
  };
}
