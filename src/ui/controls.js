import { desktop, gamepad } from "./device-art.js";
import {
  chooseLayout,
  connectedFamily,
  layout,
  padButtons,
  padLabel,
  preferenceName,
} from "./input-layout.js";

const bindings = [
  ["Move", "W A S D", "LS"],
  ["Look", "Mouse", "RS"],
  ["Sprint", "Shift", "L3"],
  ["Jump / vault / climb", "Space", "A"],
  ["Crouch / slide", "C Ctrl", "B"],
  ["Toggle prone", "Z", "R3"],
  ["Lean left / right", "Q E", "LB RB"],
  ["Fire", "LMB", "RT"],
  ["Aim", "RMB", "LT"],
  ["Reload", "R", "X"],
  ["Swap weapon", "1 2 Wheel", "Y"],
  ["Inspect", "I", "↓"],
  ["Field kit", "B", "↑"],
  ["Map & stats", "Tab", "View"],
  ["Match menu", "Esc", "Menu"],
];
const names = { xbox: "Xbox", ps: "PlayStation", generic: "Generic" };
const $ = (id) => document.getElementById(id);

export function setupControls(touch = false) {
  const buttons = document.querySelectorAll(".deviceSwitch button");
  buttons[2].hidden = !touch;
  const diagram = $("deviceDiagram"),
    list = $("assignments");
  const status = $("padStatus"),
    selector = $("padLayout");
  const readout = $("inputReadout");
  let pad = false,
    picked = false,
    selected = 0,
    rows,
    parts;
  let previous = "",
    lastInput = "",
    timer;
  const label = (key) => (pad ? padLabel(key) : key);
  const symbol = (key) => /[×○□△↑↓]/.test(label(key));

  function highlight(index, keys = rows[index].keys) {
    const signature = index + ":" + keys.join();
    if (signature === previous) return;
    previous = signature;
    for (const part of parts)
      part.el.classList.toggle(
        "lit",
        part.keys.some((k) => keys.includes(k)),
      );
    rows.forEach(({ button, keys: group }, i) => {
      button.classList.toggle(
        "lit",
        group.some((k) => keys.includes(k)),
      );
      button.setAttribute("aria-pressed", String(i === selected));
    });
    for (const side of ["L", "R"]) {
      const stick = diagram.querySelector(`[data-stick="${side}"] text`);
      if (stick)
        stick.textContent = keys.includes(side + "3") ? side + "3" : side + "S";
    }
    readout.firstElementChild.textContent = rows[index].action;
    readout.lastElementChild.classList.toggle(
      "symbol",
      symbol(rows[index].keys[0]),
    );
    readout.lastElementChild.textContent = rows[index].keys
      .map(label)
      .join("  /  ");
  }

  function preview(index, keys) {
    clearTimeout(timer);
    highlight(index, keys);
  }
  function select(index) {
    selected = index;
    previous = "";
    preview(index);
  }
  function restore() {
    const focused = rows.findIndex(
      ({ button }) => button === document.activeElement,
    );
    preview(focused < 0 ? selected : focused);
  }
  function find(key) {
    return rows.findIndex((row) => row.keys.includes(key));
  }

  function show(device) {
    const focusIndex = rows?.findIndex(
      ({ button }) => button === document.activeElement,
    );
    pad = device === 1;
    lastInput = "";
    buttons.forEach((b, i) => {
      const current = i === device;
      b.setAttribute("aria-pressed", String(current));
      $(b.getAttribute("aria-controls")).hidden = !current;
    });
    $("padOptions").hidden = !pad;
    list.parentElement.hidden = device === 2;
    if (device === 2) {
      clearTimeout(timer);
      return;
    }
    diagram.dataset.device = pad ? layout() : "keyboard";
    diagram.innerHTML = pad ? gamepad(layout()) : desktop();
    parts = Array.from(diagram.querySelectorAll("[data-key]"), (el) => {
      const keys = el.dataset.key.split(" ");
      if (!bindings.some((b) => b[pad ? 2 : 1].split(" ").includes(keys[0]))) {
        el.classList.add("unused");
      }
      return { el, keys };
    });
    rows = bindings.map(([action, kb, controller], index) => {
      const keys = (pad ? controller : kb).split(" ");
      const button = document.createElement("button");
      button.type = "button";
      button.innerHTML = `<span>${action}</span><span>${keys.map((k) => `<kbd class="${symbol(k) ? "symbol" : ""}">${label(k)}</kbd>`).join("")}</span>`;
      button.onpointerenter = button.onfocus = () => preview(index);
      button.onblur = restore;
      button.onclick = () => select(index);
      return { action, button, keys };
    });
    list.replaceChildren(...rows.map((row) => row.button));
    select(0);
    if (focusIndex >= 0) rows[focusIndex].button.focus();
  }

  function onPart(event) {
    const key =
      event.target.dataset.press ||
      event.target.closest("[data-key]")?.dataset.key;
    if (!key) return restore();
    const keys = key.split(" ");
    const index = find(keys[0]);
    if (index < 0) return restore();
    if (event.type === "click") select(index);
    else preview(index, [keys[0]]);
  }
  diagram.onpointerover = diagram.onclick = onPart;
  diagram.onpointerleave = list.onpointerleave = restore;
  buttons.forEach(
    (button, i) =>
      (button.onclick = () => {
        picked = true;
        show(i);
      }),
  );

  function refresh() {
    const family = connectedFamily();
    selector.value = preferenceName();
    status.dataset.connected = String(!!family);
    status.textContent = family
      ? names[family] + " connected"
      : navigator.getGamepads
        ? "Press a controller button to connect"
        : "Controller input unavailable";
    if (!picked || pad) show(picked || family ? 1 : touch ? 2 : 0);
  }
  selector.onchange = () => chooseLayout(selector.value);
  window.addEventListener("padlayoutchange", refresh);
  refresh();

  // Preview input without consuming keyboard navigation or changing bindings.
  const visible = () => $("settings").open && !$("controlsPanel").hidden && $("touchSettings").hidden;
  function pulse(keys) {
    const index = find(keys[0]);
    if (index < 0) return;
    preview(index, keys);
    timer = setTimeout(restore, 650);
  }
  window.addEventListener("keydown", (e) => {
    if (!visible() || pad || e.metaKey || e.altKey) return;
    const key =
      e.key?.toLowerCase() === "z"
        ? "Z"
        : e.code
            .replace(/^(Digit|Key)/, "")
            .replace(/^Control(Left|Right)$/, "Ctrl")
            .replace(/^Shift(Left|Right)$/, "Shift")
            .replace(/^Escape$/, "Esc");
    pulse([key]);
  });
  diagram.addEventListener("pointerdown", (e) => {
    if (!pad && e.button === 2) pulse(["RMB"]);
  });
  diagram.oncontextmenu = (e) => e.preventDefault();
  diagram.addEventListener(
    "wheel",
    () => {
      if (!pad) pulse(["Wheel"]);
    },
    { passive: true },
  );
  window.addEventListener(
    "padpreview",
    ({ detail: { mask, x, y, rx, ry } }) => {
      if (!pad) return;
      const signature = [mask, x, y, rx, ry].join();
      if (signature === lastInput) return;
      lastInput = signature;
      for (const [side, dx, dy] of [
        ["L", x, y],
        ["R", rx, ry],
      ]) {
        diagram
          .querySelector(`[data-stick="${side}"]`)
          .setAttribute("transform", `translate(${dx * 18} ${dy * 18})`);
      }
      clearTimeout(timer);
      const keys = padButtons.filter((k, i) => mask & (1 << i) && find(k) >= 0);
      if (x || y) keys.push("LS");
      if (rx || ry) keys.push("RS");
      if (keys.length) preview(find(keys[0]), keys);
      else timer = setTimeout(restore, 350);
    },
  );
}
