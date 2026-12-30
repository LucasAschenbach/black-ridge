export const modes = {
  tdm: { label: "Team deathmatch", limits: [5, 15, 30, 50] },
  domination: { label: "Domination", limits: [50, 100, 150, 200] },
  hardpoint: { label: "Hardpoint", limits: [30, 75, 150, 250] },
  ffa: { label: "Free For All", limits: [5, 10, 20, 30] },
};
export function needsOpponent(settings, members) {
  if (settings.fill) return false;
  const online = members.filter((m) => m.online);
  return settings.mode === "ffa"
    ? online.length < 2
    : [0, 1].some((team) => !online.some((m) => m.team === team));
}
export const defaults = {
  mode: "hardpoint",
  duration: 300,
  limit: 150,
  fill: 4,
  difficulty: 1,
};
export const choices = {
  duration: [60, 180, 300, 600],
  fill: [0, 1, 2, 3, 4],
  difficulty: [0, 1, 2],
};
// A common multiplier on the held weapon preserves the old difficulty
// ratios. Veteran uses stock damage. The victim's controller is irrelevant.
export const difficulty = [
  {
    label: "Recruit",
    reaction: 0.98,
    accuracy: 0.62,
    rate: 1.35,
    damageScale: 10 / 22,
  },
  {
    label: "Regular",
    reaction: 0.51,
    accuracy: 1.1,
    rate: 0.86,
    damageScale: 18 / 22,
  },
  {
    label: "Veteran",
    reaction: 0.32,
    accuracy: 1.3,
    rate: 0.68,
    damageScale: 1,
  },
];
export function configure(settings, key, value) {
  if (
    key === "mode" &&
    typeof value === "string" &&
    Object.hasOwn(modes, value)
  ) {
    settings.mode = value;
    settings.limit = modes[value].limits[2];
  } else if (
    key === "limit"
      ? modes[settings.mode].limits.includes(value)
      : typeof key === "string" &&
        Object.hasOwn(choices, key) &&
        choices[key].includes(value)
  ) {
    settings[key] = value;
  } else return false;
  return true;
}
export function callsign(text) {
  return typeof text === "string" && /^[a-zA-Z0-9_-]{1,14}$/.test(text)
    ? text
    : null;
}
