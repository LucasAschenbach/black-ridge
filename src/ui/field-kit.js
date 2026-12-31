import { padLabel } from "./input-layout.js";
import { gameBounds, viewport } from "./viewport.js";
import { assetURL } from "../asset-url.js";
import { Vector3, MathUtils } from "three";
import {
  choices,
  stations,
  stationChoice,
  selectPart,
  variants,
} from "../game/attachments.js";
import "./field-kit.css";

const modLabels = {
  range: ["Range", 1],
  kick: ["Recoil", -1],
  hip: ["Hip spread", -1],
  focus: ["Aim speed", 1],
  aimMove: ["ADS move", 1],
};
function report(part) {
  const effects = Object.keys(part).filter((k) => modLabels[k]);
  const power = part.magnification
    ? `<span><b>${part.magnification}×</b> ${part.icon === "stock" ? "View" : "Lens"}</span>`
    : "";
  if (!effects.length)
    return power + '<span class="standard">Standard issue</span>';
  return (
    power +
    effects
      .map((key) => {
        const [label, sign] = modLabels[key];
        const value = Math.round((part[key] - 1) * 100);
        return `<span class="${value * sign > 0 ? "gain" : "cost"}"><b>${value > 0 ? "+" : "−"}${Math.abs(value)}%</b> ${label}</span>`;
      })
      .join("")
  );
}
const stockIcon =
  '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6"><circle cx="20" cy="20" r="13"/><path d="M11 29 29 11"/></svg>';
const storage = "black-ridge.field-kit.v1";
function read() {
  try {
    return JSON.parse(localStorage.getItem(storage)) ?? {};
  } catch {
    return {};
  }
}
export function fieldKit(change, exit) {
  const root = document.createElement("section");
  root.id = "fieldKit";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Field kit");
  root.setAttribute("aria-modal", "true");
  root.tabIndex = -1;
  root.innerHTML = `
    <svg class="kitPins" aria-hidden="true">${stations
      .map(
        () => `
      <g><path/><g><circle r="10"/><circle r="3"/></g></g>`,
      )
      .join("")}</svg>
    <div class="kitStations">${stations
      .map(
        (name, i) => `
      <section class="kitCard" data-slot="${i}" aria-label="${name}">
        <div class="kitLabel"><kbd>${i + 1}</kbd>${name}<span></span></div>
        <div class="kitParts"></div><div class="kitTrade"></div>
      </section>`,
      )
      .join("")}
    </div>
    <div class="kitFooter">
      <button type="button" class="kitReset"><kbd>R</kbd> Reset weapon</button>
      <span class="kitHint"></span>
      <button type="button" class="kitDone">Ready <kbd>B</kbd></button>
    </div>`;
  document.body.append(root);
  const el = (sel) => root.querySelector(sel);
  const cards = [...root.querySelectorAll(".kitCard")];
  const pins = [...el(".kitPins").children],
    endpoints = pins.map(() => new Vector3());
  const done = el(".kitDone"),
    restore = el(".kitReset");
  let saved = read();
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) saved = {};
  let kit,
    code,
    station = 0,
    pad = false,
    t = 0,
    speed = 0,
    layout,
    active = false;
  const get = (k) => {
    const n = saved[k.art];
    return Number.isInteger(n) && n >= 0 && n < variants ? n : 0;
  };
  function measure() {
    if (!active) return;
    layout = cards.map(gameBounds);
  }
  const observer = new ResizeObserver(measure);
  observer.observe(root);
  for (const card of cards) observer.observe(card);
  function inputStyle(isPad) {
    pad = isPad;
    root.classList.toggle("usingPad", pad);
    done.querySelector("kbd").textContent = pad ? padLabel("A") : "B";
    restore.querySelector("kbd").textContent = pad ? padLabel("Y") : "R";
    el(".kitHint").textContent = pad
      ? "D-pad   Choose parts"
      : "1  2  3   Cycle parts";
  }
  function mark(i) {
    station = i;
    cards.forEach((card, j) => {
      card.classList.toggle("selected", i === j);
      pins[j].classList.toggle("selected", i === j);
    });
  }
  function describe(i, j) {
    const part = choices(kit, i)[j];
    const card = cards[i];
    card.querySelector(".kitLabel span").textContent = part.name;
    card.querySelector(".kitTrade").innerHTML = report(part);
  }
  function refresh() {
    cards.forEach((card, i) => {
      const selection = stationChoice(code, i);
      describe(i, selection);
      card.querySelectorAll("button").forEach((button, j) => {
        button.setAttribute("aria-pressed", String(selection === j));
      });
    });
    restore.disabled = !code;
    mark(station);
  }
  function choose(n) {
    if (n === code) return;
    code = n;
    saved[kit.art] = code;
    try {
      localStorage.setItem(storage, JSON.stringify(saved));
    } catch {}
    change(code);
    refresh();
  }
  function cycle(i, direction) {
    mark(i);
    cards[i]
      .querySelectorAll("button")
      [(stationChoice(code, i) + direction + 3) % 3].click();
  }
  restore.onclick = () => choose(0);
  done.onclick = () => exit();
  root.onpointermove = () => {
    if (pad) inputStyle(false);
  };
  function open(weapon, controller) {
    kit = weapon;
    active = true;
    station = 0;
    code = get(kit);
    root.setAttribute("aria-label", "Field kit · " + kit.weapon);
    cards.forEach((card, i) => {
      const row = card.querySelector(".kitParts");
      row.replaceChildren();
      choices(kit, i).forEach((part, j) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.part = part.icon;
        btn.setAttribute("aria-label", stations[i] + " · " + part.name);
        btn.innerHTML =
          part.icon === "stock"
            ? stockIcon
            : `<img alt="" draggable="false" src="${assetURL("/view/parts/" + part.icon + ".webp")}">`;
        btn.onpointerenter = () => {
          mark(i);
          describe(i, j);
        };
        btn.onfocus = () => {
          mark(i);
          describe(i, j);
        };
        btn.onpointerleave = btn.onblur = () =>
          describe(i, stationChoice(code, i));
        btn.onclick = () => {
          mark(i);
          choose(selectPart(code, i, j));
        };
        row.appendChild(btn);
      });
    });
    refresh();
    inputStyle(controller);
    root.hidden = false;
    document.getElementById("inGame").classList.add("fitting");
    measure();
    root.focus({ preventScroll: true });
  }
  function hide(immediate) {
    active = false;
    if (immediate) t = speed = 0;
    root.hidden = true;
    document.getElementById("inGame").classList.remove("fitting");
  }
  return {
    get,
    get active() {
      return active;
    },
    get returning() {
      return !active && t > 0.09;
    },
    get overrun() {
      return Math.max(0, t - 1);
    },
    open,
    hide,
    tick(dt) {
      // Closed-form damped spring. Retain velocity on an interrupted turn.
      // Let the receiver overshoot. Keep the glove blend and pins bounded.
      const target = active ? 1 : 0;
      if (t === target && speed === 0) return target;
      const drag = active ? 13 : 26;
      const rate = active ? 16.8 : 13.4;
      const c = Math.cos(dt * rate),
        s = Math.sin(dt * rate);
      const fall = Math.exp(-dt * drag);
      const a = t - target,
        b = (speed + drag * a) / rate;
      t = target + fall * (a * c + b * s);
      speed = fall * rate * (b * c - a * s) - drag * (t - target);
      if (
        (!active && t < 0) ||
        (Math.abs(t - target) < 0.001 && Math.abs(speed) < 0.024)
      ) {
        speed = 0;
        t = target;
      }
      return MathUtils.clamp(t, 0, 1);
    },
    key(e) {
      if (e.code === "Tab") {
        const all = root.querySelectorAll("button:enabled");
        if (
          e.shiftKey &&
          (document.activeElement === all[0] || document.activeElement === root)
        ) {
          e.preventDefault();
          all[all.length - 1].focus();
        } else if (
          !e.shiftKey &&
          document.activeElement === all[all.length - 1]
        ) {
          e.preventDefault();
          all[0].focus();
        }
        return;
      }
      if (e.code === "Space" || e.code === "Enter") {
        if (!e.repeat && document.activeElement === root) done.click();
        else if (!e.repeat && root.contains(document.activeElement))
          document.activeElement.click();
        e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      if (e.repeat) return;
      if (pad) inputStyle(false);
      if (e.code === "Escape" || e.code === "KeyB") done.click();
      else if (e.code === "KeyR") restore.click();
      else if (/^Digit[123]$/.test(e.code)) cycle(+e.code.at(-1) - 1, 1);
      else if (e.code === "ArrowDown" || e.code === "ArrowUp")
        mark((station + (e.code === "ArrowDown" ? 1 : 2)) % 3);
      else if (e.code === "ArrowLeft" || e.code === "ArrowRight")
        cycle(station, e.code === "ArrowRight" ? 1 : -1);
    },
    gamepad(dx, dy, accept, back, start, buttons) {
      if (!pad) {
        inputStyle(true);
        root.focus({ preventScroll: true });
      }
      if (accept || back || start) return done.click();
      if (buttons & 8) return restore.click();
      if (dy) mark((station + dy + 3) % 3);
      else if (dx) cycle(station, dx);
    },
    draw(model, view, phase) {
      if (!active) return;
      root.style.setProperty(
        "--show",
        String(MathUtils.smoothstep(phase, 0.12, 0.87)),
      );
      if (phase <= 0.12) return;
      model.pins(view, endpoints);
      for (let i = 0; i < 3; i++) {
        const point = endpoints[i],
          box = layout[i],
          pin = pins[i];
        const x = (0.5 + 0.5 * point.x) * viewport.width,
          y = (0.5 - 0.5 * point.y) * viewport.height;
        const toX = MathUtils.clamp(x, box.left + 20, box.right - 20);
        const toY = y < box.top ? box.top : box.bottom;
        const kneeY = toY + (y - toY) * 0.45;
        pin.firstElementChild.setAttribute(
          "d",
          `M${toX} ${toY}V${kneeY}L${x} ${y}`,
        );
        pin.lastElementChild.setAttribute("transform", `translate(${x} ${y})`);
      }
    },
  };
}
