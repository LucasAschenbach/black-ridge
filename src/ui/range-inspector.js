import { rangeRenderer, rangeViews } from "../render/range-views.js";

// Temporary range controls. They never enter presets, recordings or a
// player's saved display settings.
export function rangeInspector(dialog, hud, quality) {
  const selector = document.createElement("div");
  selector.id = "rangeInspector";
  selector.innerHTML = `
    <label for="renderView">Render view</label>
    <button id="prevView" aria-label="Previous render view" title="Previous view (←)">←</button>
    <select id="renderView"></select>
    <button id="nextView" aria-label="Next render view" title="Next view (→)">→</button>`;
  dialog.querySelector("nav").after(selector);
  const input = selector.querySelector("select");
  for (const view of rangeViews) input.add(new Option(view.name, view.id));
  const banner = document.createElement("output");
  banner.id = "viewReadout";
  banner.hidden = true;
  hud.append(banner);
  const counts = document.createElement("div");
  counts.className = "viewTotals";
  // Keep the selected view announcement without reading out every frame.
  counts.setAttribute("aria-live", "off");
  const fmt = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumSignificantDigits: 3,
  });
  let nextCount = 0;
  const inspector = rangeRenderer((wide, lens, hands, half) => {
    const now = performance.now();
    if (now < nextCount) return;
    nextCount = now + 250;
    counts.textContent = [
      "Tris",
      (half ? "World ½ " : "World ") + fmt.format(wide),
      lens && "Lens " + fmt.format(lens),
      hands && "Weapon " + fmt.format(hands),
    ]
      .filter(Boolean)
      .join("  ·  ");
  });
  const lit = rangeViews[0];
  let view = lit,
    previous = rangeViews[1],
    high;
  function show() {
    banner.innerHTML = `<div><strong>${view.name}</strong><span>F4 Lit &nbsp; ← → Cycle &nbsp; H ${inspector.hideHands ? "Show" : "Hide"} weapon</span></div>`;
    if (view.hint)
      banner.insertAdjacentHTML("beforeend", `<div>${view.hint}</div>`);
    if (view.key) {
      const row = document.createElement("div");
      for (const [color, label] of view.key)
        row.insertAdjacentHTML(
          "beforeend",
          `<span><i style="background:${color}"></i>${label}</span>`,
        );
      banner.append(row);
    }
    if (inspector.geometry) {
      nextCount = 0;
      banner.append(counts);
    }
  }
  function select(next) {
    input.value = next.id;
    view = next;
    if (next !== lit) {
      previous = next;
      inspector.select(next);
      show();
    }
  }
  function cycle(step) {
    let i = input.selectedIndex;
    do {
      i = (i + step + rangeViews.length) % rangeViews.length;
    } while (input.options[i].disabled);
    select(rangeViews[i]);
  }
  function available() {
    high = +quality.value > 1;
    rangeViews.forEach((v, i) => {
      const disabled = v.pixel != null && !high;
      input.options[i].disabled = disabled;
      input.options[i].text = v.name + (disabled ? " · High only" : "");
    });
    if (!high && view.pixel != null) select(lit);
    if (!high && previous.pixel != null) previous = rangeViews[1];
  }
  available();
  selector.querySelector("#prevView").onclick = () => cycle(-1);
  selector.querySelector("#nextView").onclick = () => cycle(1);
  input.onchange = () => select(rangeViews[input.selectedIndex]);
  quality.addEventListener("input", available);

  return {
    setRange(range) {
      selector.hidden = !range;
      if (range) available();
      else {
        select(lit);
        previous = rangeViews[1];
        inspector.hideHands = false;
        banner.hidden = true;
        hud.classList.remove("inspecting");
      }
    },
    key(e) {
      if (e.metaKey || e.isComposing) return false;
      // F2 leaves the scene visible. Preserve native navigation in the
      // other workshop fields, including sliders and the mode picker.
      if (
        dialog.open &&
        e.target !== input &&
        e.target?.matches?.("input, select, textarea, [contenteditable]")
      )
        return false;
      // Option / AltGr can produce brackets from the number row. Match
      // the typed symbol before falling back to US physical positions.
      const bracket = e.key === "[" ? -1 : e.key === "]" ? 1 : 0;
      if ((e.altKey || e.ctrlKey) && !bracket) return false;
      const code = e.code;
      const step =
        bracket ||
        (code === "ArrowLeft" || code === "BracketLeft"
          ? -1
          : code === "ArrowRight" || code === "BracketRight"
            ? 1
            : 0);
      if (step) {
        if (!e.repeat) cycle(step);
      } else if (code === "F4") {
        if (!e.repeat) select(view === lit ? previous : lit);
      } else if (code === "KeyH" && view !== lit) {
        if (!e.repeat) {
          inspector.hideHands = !inspector.hideHands;
          show();
        }
      } else return false;
      e.preventDefault();
      return true;
    },
    current(isHigh, display) {
      if (high !== isHigh) available();
      const on = view !== lit && !display;
      if (banner.hidden === on) {
        banner.hidden = !on;
        hud.classList.toggle("inspecting", on);
      }
      return on ? inspector : null;
    },
  };
}
