// Canonical names follow the standard Gamepad API button order. Artwork and
// prompts can change without remapping a player's physical inputs.
export const padButtons = [
  "A",
  "B",
  "X",
  "Y",
  "LB",
  "RB",
  "LT",
  "RT",
  "View",
  "Menu",
  "L3",
  "R3",
  "↑",
  "↓",
  "←",
  "→",
];
const ps = {
  A: "×",
  B: "○",
  X: "□",
  Y: "△",
  LB: "L1",
  RB: "R1",
  LT: "L2",
  RT: "R2",
  View: "Create",
  Menu: "Options",
};
export function family(id = "") {
  if (/dualsense|dualshock|playstation|sony|\bps[345]\b|\b054c\b/i.test(id))
    return "ps";
  if (/xbox|xinput|microsoft|\b045e\b/i.test(id)) return "xbox";
  return "generic";
}

let detected = "generic",
  preference = "auto";
try {
  const saved = localStorage.getItem("blackridge.padLayout");
  if (["xbox", "ps", "generic"].includes(saved)) preference = saved;
} catch {}
export const preferenceName = () => preference;
export const layout = () => (preference === "auto" ? detected : preference);
export const padLabel = (key) => (layout() === "ps" ? (ps[key] ?? key) : key);
export function chooseLayout(value) {
  preference = value;
  try {
    localStorage.setItem("blackridge.padLayout", value);
  } catch {}
  window.dispatchEvent(new Event("padlayoutchange"));
}

// Use the same device as gameplay, including when another slot is occupied.
let id = null;
export function trackController(pad) {
  const next = pad ? (pad.id ?? "") : null;
  if (next === id) return;
  id = next;
  detected = family(id ?? "");
  window.dispatchEvent(new Event("padlayoutchange"));
}
export const connectedFamily = () => (id === null ? null : detected);
