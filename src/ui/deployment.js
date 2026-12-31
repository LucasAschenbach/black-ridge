import { roster } from "../game/loadouts.js";
import { assetURL } from "../asset-url.js";
import "./deployment.css";
import "./deploy-action.css";

const modes = {
  elimination:
    '<circle cx="24" cy="24" r="15"/><path d="M24 3v12m0 18v12M3 24h12m18 0h12"/><circle cx="24" cy="24" r="1" fill="currentColor"/>',
  hardpoint:
    '<path d="M9 20V7h30v13M9 27v6l15 10 15-10v-6M4 23h10m20 0h10"/><path fill="currentColor" d="M19 18h10v10H19z"/>',
  tdm: '<path fill="currentColor" stroke="none" d="M3 2l18 13 3 6 16 15-4 4-15-16-6-3zM45 2L27 15l-1 4 4 3 3-1zM20 26L6 40l4 4 14-14z"/><path d="M5 31l12 12m14 0 12-12M10 8l8 13m20-13-8 13"/>',
  ffa:
    '<circle cx="24" cy="24" r="6"/><path d="M24 2v13m0 18v13M2 24h13m18 0h13M8 8l9 9m14 14 9 9M8 40l9-9m14-14 9-9"/><path d="M8 15V8h7m18 0h7v7m0 18v7h-7m-18 0H8v-7"/>',
  domination:
    '<path d="M11 41V6m1 3c10-8 15 7 28 0v18c-12 8-18-8-28 0M5 42h13"/><path fill="currentColor" d="M12 9c10-8 15 7 28 0v6c-13 7-18-8-28 0z"/>',
  royale:
    '<path d="M4 23a20 20 0 0 1 40 0q-5-5-10 0-5-5-10 0-5-5-10 0-5-5-10 0ZM14 22Q14 9 24 3q10 6 10 19M4 23l16 15m-6-15 8 15m12-15-8 15m18-15L28 38"/><path fill="currentColor" d="M20 38h8v6h-8z"/>',
  local:
    '<rect x="4" y="7" width="40" height="27" rx="2"/><path d="M15 42h18m-9-8v8M17 15l-6 6 6 6m14-12 6 6-6 6"/>',
};

export function modeCard(key, name) {
  return `<svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2.4">${modes[key]}</svg><span>${key === "tdm" ? "TDM" : name}</span>`;
}

function meter(value) {
  return `<i class="meter" style="--level:${Math.round(100 * Math.min(1, value))}%"></i>`;
}

function insignia(op) {
  return `<svg class="rank" aria-hidden="true" viewBox="0 0 56 68" fill="none">
    <path d="M5 5h46v43L28 65 5 48Z" fill="#121c25"/>
    <path d="M28 5H5v43l23 17Z" fill="#293642"/>
    <path d="M5 18V5h17m12 0h17v13M5 44v4l23 17 23-17v-4" stroke="#efc688" stroke-width="2.4"/>
    <path d="${op.path}" transform="translate(13.6 1.5) scale(.9)" stroke="#fff" stroke-width="3.1"/>
    <path d="M1 18l27 18 27-18v11L28 47 1 29Zm0 15 27 18 27-18v7L28 58 1 40Z" fill="#f8fafb"/>
    <path d="M28 36l27-18v11L28 47Zm0 15 27-18v7L28 58Z" fill="#d2dce2"/>
  </svg>`;
}

// Visible muzzle-to-butt lengths in metres, measured on the equipped props
// after worldScale. The SVG view boxes are cropped to the same endpoints.
const lengthMetres = {
  scarl: 1.005,
  mp5a5: 0.745,
  vss: 0.969,
  shotgun: 0.962,
  kestrel: 0.22,
  onyx: 0.242,
};

function weaponInfo(kit, slot) {
  return `<button class="weaponInfo" data-slot="${slot}" aria-label="Equip ${kit.weapon}" aria-keyshortcuts="${slot + 1}" aria-pressed="${slot === 0}">
    <span class="weaponPhoto"><img style="--metres:${lengthMetres[kit.art]}" src="${assetURL("/view/loadout/" + kit.art + ".svg")}" alt=""/></span>
    <span class="weaponName"><kbd>${slot + 1}</kbd>${kit.weapon}</span>
    <span class="weaponMeta">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 14V4l1-2 1 2v10zm5 0V4l1-2 1 2v10zm5 0V4l1-2 1 2v10z"/></svg>
      ${kit.mag}<b>·</b>${kit.mode}
    </span>
  </button>`;
}

function ratings({ profile, damage }) {
  return `<span title="Base damage per shot at close range">Damage${meter((damage * profile.pellets) / 100)}</span>
    <span title="Accuracy while aiming">Accuracy${meter(1 - Math.sqrt(profile.aimed / 0.05))}</span>
    <span title="Full damage up to ${profile.near} m">Range${meter(profile.near / 45)}</span>`;
}

export function lobbySlot(multi) {
  return Number(
    document.getElementById(multi ? "partyKit" : "heroName")?.dataset.slot ?? 0,
  );
}

export function showLoadout(container, id) {
  if (container.dataset.operator === String(id)) return;
  container.dataset.operator = id;
  const op = roster[id],
    solo = container.id === "heroName";
  const speed = Math.round(op.pace * 100);
  container.innerHTML = `<div class="operatorInfo">
    ${insignia(op)}
    <div class="opRole" ${solo ? 'id="spec"' : ""}>0${id + 1} &nbsp;/&nbsp; ${op.role}</div>
    <div class="opName" ${solo ? 'id="identity"' : ""}>${op.name}</div>
    <div class="opStats">
      <span><svg viewBox="0 0 16 16" aria-hidden="true"><path fill-rule="evenodd" d="M8 0L1 3v5q1 5 7 8 6-3 7-8V3zM7 4h2v3h3v2H9v3H7V9H4V7h3z"/></svg>${op.hp} HP${meter(op.hp / 125)}</span>
      <span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 0 2 9h5l-1 7 8-10H9z"/></svg>${speed}% SPD${meter(speed / 125)}</span>
    </div>
    ${solo ? `<p id="specialty">${op.specialty}</p>` : ""}
  </div>
  <div class="loadout" role="group" aria-label="Starting weapon" ${solo ? 'id="kit"' : ""}>
    ${weaponInfo(op, 0)}${weaponInfo(op.secondary, 1)}
    <div class="weaponRatings" aria-live="polite">${ratings(op)}</div>
  </div>`;
  container.dataset.slot = "0";
  const buttons = container.querySelectorAll(".weaponInfo");
  for (const button of buttons) {
    button.onclick = () => {
      if (container.dataset.slot === button.dataset.slot) return;
      container.dataset.slot = button.dataset.slot;
      for (const b of buttons)
        b.setAttribute("aria-pressed", String(b === button));
      container.querySelector(".weaponRatings").innerHTML = ratings(
        button.dataset.slot === "1" ? op.secondary : op,
      );
    };
  }
}

export function lobbyKeys() {
  const start = document.getElementById("start");
  window.addEventListener("keydown", (e) => {
    if (
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.repeat ||
      !start.matches(".lobby,.completed") ||
      !start.getClientRects().length ||
      document.querySelector("dialog[open]") ||
      !(e.target instanceof Element) ||
      e.target.matches("input,textarea,select")
    )
      return;
    const completed = start.classList.contains("completed");
    if (completed && !["Escape", "Enter"].includes(e.code)) return;
    const multi = !completed && start.classList.contains("multi");
    const action = start.querySelector(multi ? "#launch" : "#play");
    if (e.code === "Escape") document.getElementById("options").click();
    else if (!action?.getClientRects().length) return;
    else if (e.code === "Digit1" || e.code === "Digit2") {
      const kit = multi ? "#partyKit" : "#heroName";
      start
        .querySelector(
          kit + ' [data-slot="' + (e.code === "Digit1" ? 0 : 1) + '"]',
        )
        ?.click();
    } else if (e.code === "Enter") {
      if (
        e.target.closest("a, button:focus-visible") &&
        !e.target.matches(
          ":is(#operator, #partyOperators, #rules, #partyRules) button[aria-pressed=true]",
        )
      )
        return;
      action.click();
    } else if (e.code === "KeyA" || e.code === "KeyD") {
      const cards = start.querySelector(
        multi ? "#partyOperators" : "#operator",
      );
      const buttons = Array.from(cards.children);
      const current = buttons.findIndex(
        (b) => b.getAttribute("aria-pressed") === "true",
      );
      buttons[
        (current + (e.code === "KeyA" ? -1 : 1) + buttons.length) %
          buttons.length
      ]?.click();
    } else return;
    e.preventDefault();
  });
}
