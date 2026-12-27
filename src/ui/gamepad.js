import { padLabel, trackController } from "./input-layout.js";
import { gameBounds } from "./viewport.js";
// Standard Gamepad API layout. Keep analog look independent of frame rate.
export function stick(x = 0, y = 0, dead = 0.16, curve = 1) {
  const length = Math.hypot(x, y);
  if (length <= dead) return [0, 0];
  const scale = ((Math.min(1, length) - dead) / (1 - dead)) ** curve / length;
  return [x * scale, y * scale];
}
const bindings = [
  "Space",
  "KeyC",
  "KeyR",
  "swap",
  "KeyQ",
  "KeyE",
  "aim",
  "fire",
  "Tab",
  "Escape",
  "ShiftLeft",
  "KeyZ",
  null,
  "KeyI",
];
const hints = [
  "LS Move",
  "RS Look",
  "L3 Sprint",
  "A Jump",
  "B Slide / crouch",
  "R3 Prone",
  "LT Aim",
  "RT Fire",
  "X Reload",
  "Y Swap",
  "↑ Field kit",
  "↓ Inspect",
  "LB/RB Lean",
  "View Stats",
  "Menu Match menu",
];
function menu({ dx = 0, dy = 0, accept, back, start, previous }) {
  const dialog = document.querySelector("dialog[open]");
  const notice = document.getElementById("replayNotice");
  const root =
    dialog || (notice.hidden ? document.getElementById("start") : notice);
  const controls = [
    ...root.querySelectorAll(
      "button:enabled,input:enabled,select:enabled,a[href],summary",
    ),
  ].filter(
    (el) =>
      el.getClientRects().length &&
      getComputedStyle(el).visibility === "visible",
  );
  const play = document.getElementById("play");
  // Multiplayer rebuilds its rule buttons after a room update.
  const replacement =
    previous?.dataset.key &&
    controls.find(
      (el) =>
        el.dataset.key === previous.dataset.key &&
        el.dataset.value === previous.dataset.value,
    );
  const fallback =
    replacement ||
    controls.find((el) => el.matches("#play,#launch,#joinRoom,#cancelExit")) ||
    controls[0];
  const focused = controls.includes(document.activeElement)
    ? document.activeElement
    : fallback;
  if (back) {
    if (dialog) dialog.close();
    else if (root === notice) focused?.click();
    else if (play.textContent === "Resume") play.click();
    else if (root.classList.contains("multi"))
      document.getElementById("soloTab").click();
    else if (!root.classList.contains("lobby"))
      document.getElementById("return").click();
    return;
  }
  if (!focused) return;
  if (focused !== document.activeElement) focused.focus();
  if (start && controls.includes(play)) return play.click();
  if (accept) return focused.click();
  if (!dx && !dy) return;
  if (dx && (focused.type === "range" || focused.tagName === "SELECT")) {
    if (focused.type === "range")
      dx > 0 ? focused.stepUp() : focused.stepDown();
    else {
      const option = focused.options[focused.selectedIndex + dx];
      if (!option || option.disabled) return;
      focused.selectedIndex += dx;
    }
    for (const type of ["input", "change"])
      focused.dispatchEvent(new Event(type, { bubbles: true }));
    return;
  }
  // A wide input can sit directly above two narrower buttons. Prefer the
  // adjacent row over a distant button that happens to share its center.
  const bounds = (el) => gameBounds(el.closest("label") || el);
  const from = bounds(focused);
  let nearest = focused,
    best = Infinity;
  for (const el of controls) {
    const to = bounds(el);
    const u = (to.left + to.right - from.left - from.right) / 2;
    const v = (to.top + to.bottom - from.top - from.bottom) / 2;
    const along = u * dx + v * dy;
    if (along < 3) continue;
    const cross = Math.abs(u * dy - v * dx);
    const span = dy ? from.width + to.width : from.height + to.height;
    const cost = along + cross * 0.2 + Math.max(0, cross - span / 2) * 3;
    if (cost < best) {
      nearest = el;
      best = cost;
    }
  }
  nearest.focus();
}
export function controller({
  key,
  trigger,
  look,
  swap,
  pause,
  skip,
  move,
  field,
  openKit,
}) {
  let index = null,
    last = 0,
    held = new Set(),
    repeat = 0,
    direction = "",
    using = false;
  const footer = document.querySelector("#start .keys"),
    original = footer.innerHTML;
  function show(value, refresh = false) {
    if (value === using && !refresh) return;
    using = value;
    document.documentElement.classList.toggle("padNav", value);
    if (value) {
      document.getElementById("selectKey").textContent = padLabel("A");
      document.getElementById("backKey").textContent = padLabel("B");
    }
    footer.innerHTML = value
      ? hints
          .map(
            (h) =>
              "<span><kbd>" +
              h.split(" ")[0].split("/").map(padLabel).join("/") +
              "</kbd>" +
              h.slice(h.indexOf(" ") + 1) +
              "</span>",
          )
          .join("")
      : original;
  }
  window.addEventListener("padlayoutchange", () => {
    if (using) show(true, true);
  });
  window.addEventListener("keydown", () => show(false));
  window.addEventListener("pointerdown", () => show(false));
  function release() {
    for (const code of held) {
      if (code === "aim" || code === "fire") trigger(code, false);
      else key(code, false);
    }
    held.clear();
    move(0, 0);
  }
  const settings = document.getElementById("settings");
  const controls = document.getElementById("controlsPanel");
  const skipButton = document.getElementById("skipFinale");
  let lastFocus;
  return (dt, now, active, finale) => {
    if (!navigator.getGamepads) return;
    let pads;
    try {
      pads = navigator.getGamepads();
    } catch {
      return;
    }
    if (index !== null && pads[index]?.mapping !== "standard") {
      trackController(null);
      release();
      if (active && using) pause();
      index = null;
      last = 0;
      show(false);
      return;
    }
    let pad = pads[index];
    if (!pad)
      for (const candidate of pads)
        if (candidate?.mapping === "standard") {
          pad = candidate;
          break;
        }
    if (!pad) return;
    const connected = index === null;
    index = pad.index;
    trackController(pad);
    let mask = 0;
    for (let i = 0; i < Math.min(16, pad.buttons.length); i++) {
      const b = pad.buttons[i];
      if (b.pressed || b.value > 0.3) mask |= 1 << i;
    }
    const pressed = mask & ~last;
    last = mask;
    if (!document.hasFocus()) {
      if (held.size) release();
      return;
    }
    const [x, y] = stick(pad.axes[0], pad.axes[1]);
    const [rx, ry] = stick(pad.axes[2], pad.axes[3], 0.13, 1.7);
    if (settings.open && !controls.hidden) {
      window.dispatchEvent(
        new CustomEvent("padpreview", { detail: { mask, x, y, rx, ry } }),
      );
    }
    if (pressed || x || y || rx || ry || (connected && !active)) show(true);
    // Keep an idle controller's next action visible across screen changes.
    // Only measure the menu when focus is lost or the player navigates.
    if (using && finale) {
      if (document.activeElement !== skipButton) skipButton.focus();
    } else if (using && !active) {
      const current = document.activeElement;
      if (
        current === document.body ||
        current.disabled ||
        current.closest("[hidden]") ||
        current.tagName === "DIALOG"
      )
        menu({ previous: lastFocus });
      lastFocus = document.activeElement;
    } else lastFocus = null;
    if (!mask && !held.size && !x && !y && !rx && !ry) {
      direction = "";
      if (active && !finale) move(0, 0);
      return;
    }
    if (!active || finale || field?.active) {
      if (held.size) release();
      if (active && field?.active) move(x, -y);
      if (finale) {
        if (pressed & 513) skip();
        return;
      }
      const dx =
        mask & 32768
          ? 1
          : mask & 16384
            ? -1
            : !field?.active && Math.abs(x) > 0.55
              ? Math.sign(x)
              : 0;
      const dy =
        mask & 8192
          ? 1
          : mask & 4096
            ? -1
            : !field?.active && Math.abs(y) > 0.55
              ? Math.sign(y)
              : 0;
      const dir = dx + ":" + dy;
      if (
        pressed & (field?.active ? 523 : 515) ||
        ((dx || dy) && (dir !== direction || now >= repeat))
      ) {
        repeat = now + (dir === direction ? 145 : 350);
        if (field?.active)
          field.gamepad(
            dx,
            dy,
            pressed & 1,
            pressed & 2,
            pressed & 512,
            pressed,
          );
        else
          menu({
            dx,
            dy,
            accept: pressed & 1,
            back: pressed & 2,
            start: pressed & 512,
          });
      }
      direction = dir;
      return;
    }
    if (pressed & 4096 && openKit) {
      release();
      openKit(true);
      direction = "0:-1";
      repeat = now + 400;
      return;
    }
    if (pressed & 512) {
      release();
      pause();
      return;
    }
    if (pressed & 8) swap();
    const next = new Set();
    for (let i = 0; i < bindings.length; i++) {
      const code = bindings[i];
      if (
        code &&
        code !== "swap" &&
        code !== "Escape" &&
        mask & (1 << i) &&
        (!(i === 0 || i === 1) || pressed & (1 << i) || held.has(code))
      )
        next.add(code);
    }
    const threshold = Math.max(Math.abs(x), Math.abs(y)) * 0.4142;
    if (Math.abs(x) > threshold) next.add(x > 0 ? "KeyD" : "KeyA");
    if (Math.abs(y) > threshold) next.add(y > 0 ? "KeyS" : "KeyW");
    function send(code, down) {
      if (code === "aim" || code === "fire") trigger(code, down);
      else key(code, down);
    }
    for (const code of held) if (!next.has(code)) send(code, false);
    for (const code of next) if (!held.has(code)) send(code, true);
    held = next;
    move(x, -y);
    if (rx || ry) look(rx * 1750 * dt, ry * 1200 * dt);
  };
}
