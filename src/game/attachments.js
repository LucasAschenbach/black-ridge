// A field kit is three base-3 digits. Only these choices cross the network.
// Derive modifiers from the original profile on both sides, never from a
// previously modified profile or client-supplied numbers.
export const stations = ["Muzzle", "Rail", "Optic"];
export const variants = 27;
export function validBuild(n) {
  return Number.isInteger(n) && n >= 0 && n < variants * variants;
}
export function stationChoice(code, slot) {
  return Math.floor(code / 3 ** slot) % 3;
}
export function selectPart(code, slot, choice) {
  return code + (choice - stationChoice(code, slot)) * 3 ** slot;
}
export function forSlot(build, secondary) {
  return secondary ? Math.floor(build / variants) : build % variants;
}
const factory = { name: "Factory", icon: "stock" };
const muzzle = [
  factory,
  { name: "Port brake", icon: "brake", kick: 0.76, range: 0.9 },
  { name: "Long bore", icon: "bore", range: 1.16, focus: 0.88 },
];
const rail = [
  factory,
  { name: "Balance weight", icon: "weight", hip: 0.75, focus: 0.88 },
  { name: "Index stop", icon: "stop", focus: 1.16, kick: 1.14 },
];
const pistolRail = [
  factory,
  { name: "Rail ballast", icon: "ballast", hip: 0.83, kick: 0.87, focus: 0.9 },
  { name: "Laser module", icon: "laser", hip: 0.81, focus: 1.12, kick: 1.12 },
];
const reflex = {
  name: "Micro reflex",
  icon: "reflex",
  zoom: 0.83,
  focus: 1.14,
};
const prism = { name: "Prism sight", icon: "prism", zoom: 1.52, focus: 0.82 };
const irons = { name: "Iron sights", icon: "stock" };
const holographic = { ...reflex, name: "Holographic", icon: "holo" };
const optics = {
  vss: [
    { name: "Marksman", icon: "scope" },
    { name: "Wide converter", icon: "wide", zoom: 0.72, focus: 1.14 },
    { name: "Range extender", icon: "extender", zoom: 1.52, focus: 0.82 },
  ],
  rifle: [irons, holographic, prism],
  iron: [irons, reflex, prism],
};
export function choices(kit, station) {
  if (station === 0) return muzzle;
  if (station === 1) return kit.sidearm ? pistolRail : rail;
  return kit.scoped
    ? optics.vss
    : kit.sidearm || kit.art === "shotgun"
      ? optics.iron
      : optics.rifle;
}
// Scale optical magnification in projection space. An additive change in
// degrees would have a very different effect on a 20° scope vs a 55° pistol.
export function fitKit(kit, code) {
  if (!code) return kit;
  const p = { ...kit.profile, base: kit.profile.base ?? kit.profile };
  let fov = kit.fov;
  for (let i = 0; i < stations.length; i++) {
    const part = choices(kit, i)[stationChoice(code, i)];
    p.near *= part.range ?? 1;
    p.far *= part.range ?? 1;
    p.kick *= part.kick ?? 1;
    p.hip *= part.hip ?? 1;
    p.focus *= part.focus ?? 1;
    if (part.zoom)
      fov =
        (360 / Math.PI) *
        Math.atan(Math.tan((fov * Math.PI) / 360) / part.zoom);
  }
  return { ...kit, profile: p, fov, fittings: code };
}
