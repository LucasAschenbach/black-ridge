import "./workshop.css";
import { rangeInspector } from "./range-inspector.js";
import { kits, roster } from "../game/loadouts.js";
import { hitValue } from "../game/combat.js";
import {
  coverBox,
  defaults,
  validate,
  weaponFields,
  cameraFields,
  mapFields,
  tunedKit,
} from "./workshop-data.js";

const key = "blackridge.workshop.v1";
const $ = (id) => document.getElementById(id);
const select = (id, labels) =>
  `<select id="${id}" aria-label="${id}">${labels.map((s, i) => `<option value="${i}">${s}</option>`).join("")}</select>`;
export function workshop({
  blocks,
  routes,
  foes,
  options,
  launch,
  tune,
  resume,
  leave,
}) {
  const initial = () =>
    defaults({
      fov: +$("fov").value,
      body: Math.round(+$("bodycam").value * 100),
      blur: Math.round(+$("blur").value * 100),
    });
  const parse = (data) => validate(data, blocks, routes, foes);
  let draft = initial(),
    tab = 0,
    kit = options.operator,
    tool = 0,
    history = [];
  const dialog = document.createElement("dialog");
  dialog.id = "workshop";
  dialog.setAttribute("aria-labelledby", "workTitle");
  dialog.innerHTML = `<div class="workShell">
 <header><h2 id="workTitle">Live tuning</h2>
 <button id="exitTools">Lobby</button></header>
 <nav>${["Weapons", "Map", "Camera"].map((name, i) => `<button data-page="${i}">${name}</button>`).join("")}</nav>
 <section><article id="workView"></article><aside id="workFields"></aside></section>
 <footer><div><button id="undoEdit">Undo</button><button id="resetEdit">Reset tab</button><button id="exportEdit">Export</button><button id="importEdit">Import</button><input type="file" id="workFile" accept=".json" hidden></div>
 <div id="workNote" role="status"></div>
 <div>${select("workMode", ["Range", "Elimination", "Hardpoint"])}<button id="restartEdit">Restart</button><button id="testEdit">Playtest</button></div></footer></div>`;
  document.body.append(dialog);
  const inspector = rangeInspector(dialog, $("inGame"), $("quality"));
  const flag = document.createElement("div");
  flag.hidden = true;
  flag.id = "testFlag";
  flag.textContent = "Local test   /   F2 to tune";
  $("inGame").append(flag);
  const shortcut = document.createElement("button");
  shortcut.id = "localRange";
  shortcut.innerHTML = "Range <kbd>F2</kbd>";
  shortcut.onclick = () => enter(options.operator);
  $("musicSwitch").before(shortcut);
  let appliedMap = "",
    appliedMode = "0",
    owner = options.operator;
  function config() {
    const index =
      kit < roster.length
        ? kit
        : roster[owner].secondary === kits[kit]
          ? owner
          : roster.findIndex((k) => k.secondary === kits[kit]);
    return {
      ...structuredClone(draft),
      index,
      sidearm: !!kits[kit].sidearm,
      range: $("workMode").value === "0",
      mode: Number($("workMode").value === "2"),
    };
  }
  function status() {
    const pending =
      appliedMap !== JSON.stringify(draft.map) ||
      appliedMode !== $("workMode").value;
    $("restartEdit").classList.toggle("pending", pending);
    note(
      pending
        ? "Restart to apply map or mode edits"
        : "Changes live · F2 to resume",
    );
  }
  $("workMode").onchange = status;
  const note = (s, bad = false) => {
    $("workNote").textContent = s;
    $("workNote").classList.toggle("bad", bad);
  };

  try {
    const saved = localStorage.getItem(key);
    if (saved) draft = parse(JSON.parse(saved));
  } catch (e) {
    note("Draft unavailable · " + e.message, true);
  }
  function save() {
    tune(config());
    $("undoEdit").disabled = !history.length;
    try {
      localStorage.setItem(key, JSON.stringify(draft));
      status();
    } catch {
      note("Session only · export to keep changes", true);
    }
  }
  function remember() {
    history.push(structuredClone(draft));
    if (history.length > 60) history.shift();
  }
  const current = () => [draft.weapons[kit], draft.map, draft.camera][tab];
  const content = $("workView"),
    panel = $("workFields");
  function draw() {
    for (const b of dialog.querySelectorAll("[data-page]"))
      b.setAttribute("aria-pressed", String(+b.dataset.page === tab));
    $("undoEdit").disabled = !history.length;
    $("resetEdit").textContent = tab ? "Reset tab" : "Reset weapon";
    const spec = [weaponFields, mapFields, cameraFields][tab],
      v = current();
    dialog.dataset.tab = tab;
    const help = [
      "Spread is the radius as a percentage of distance. Movement and sustained fire add dispersion.",
      "Choose a marker, then click open ground. Crates block movement and shots. Each test starts at the triangle. Numbered zones apply to Hardpoint.",
      "Aimed FOV applies to every weapon. Optics magnify only inside the lens. Body camera adds up to 7°. Exposure, blur and grain require High quality.",
    ][tab];
    panel.innerHTML = `<p>${help}</p>`;
    if (tab === 0) {
      content.innerHTML = `<div class="workKits">${kits.map((k, i) => `<button data-kit="${i}" aria-pressed="${i === kit}">${k.weapon} <small>${k.name || "Sidearm"}</small></button>`).join("")}</div><details><summary>Damage curve</summary><div id="curve"></div></details>`;
      for (const b of content.querySelectorAll("button"))
        b.onclick = () => {
          kit = +b.dataset.kit;
          tune(config());
          draw();
        };
    } else if (tab === 1) {
      content.innerHTML =
        '<canvas id="plan" width="960" height="768" aria-label="Placement grid"></canvas>';
      panel.insertAdjacentHTML(
        "beforeend",
        '<div class="workTools">' +
          [
            "Start",
            "Zone 1",
            "Zone 2",
            "Zone 3",
            "Zone 4",
            "Zone 5",
            "+ Crate",
            "Erase crate",
          ]
            .map(
              (s, i) =>
                `<button data-tool="${i}" aria-pressed="${tool === i}">${s}</button>`,
            )
            .join("") +
          '</div><p id="coords"></p>',
      );
      for (const b of panel.querySelectorAll("button"))
        b.onclick = () => {
          tool = +b.dataset.tool;

          draw();
        };
      const point = (e) => {
        const r = $("plan").getBoundingClientRect();
        return {
          x: Math.round(((e.clientX - r.left) / r.width) * 120) / 2 - 33,
          z: Math.round(((e.clientY - r.top) / r.height) * 96) / 2 - 24,
        };
      };
      $("plan").onpointermove = (e) => paint(point(e));
      $("plan").onpointerleave = () => paint();
      $("plan").onclick = (e) => {
        const p = point(e),
          next = structuredClone(draft),
          m = next.map;
        if (!tool) m.start = p;
        else if (tool <= 5) m.zones[tool - 1] = p;
        else if (tool === 6) m.cover.push(p);
        else {
          const i = m.cover.findIndex(
            (q) => Math.hypot(p.x - q.x, p.z - q.z) < 1.15,
          );
          if (i < 0) return note("Select an orange crate to erase it", true);
          m.cover.splice(i, 1);
        }
        try {
          const valid = parse(next);
          remember();
          draft = valid;
          save();
          draw();
        } catch (e) {
          note(e.message, true);
        }
      };
    } else {
      content.innerHTML = "";
    }
    for (const [id, [name, min, max, step, unit]] of Object.entries(spec)) {
      if (tab === 0 && id === "burst" && kit > 1) continue;
      const row = document.createElement("div");
      row.className = "workRow";
      row.innerHTML = `<span>${name}</span><input type="range" aria-label="${name}" min="${min}" max="${max}" step="${step}" value="${v[id]}"><output><input type="number" aria-label="${name} value" min="${min}" max="${max}" step="${step}">${unit}</output>`;
      panel.append(row);
      const input = row.querySelector("input");
      const number = row.querySelector("output input");
      function sync() {
        input.value = v[id];
        number.value = v[id];
        input.style.setProperty(
          "--amount",
          (100 * (v[id] - min)) / (max - min) + "%",
        );
      }
      sync();
      let started = false;
      input.oninput = () => {
        if (!started) remember();
        started = true;
        v[id] = input.valueAsNumber;
        if (id === "near") v.near = Math.min(v.near, v.far - 1);
        if (id === "far") v.far = Math.max(v.far, v.near + 1);
        sync();
        save();
        paint();
      };
      input.onchange = () => {
        started = false;
      };
      number.onchange = () => {
        if (!number.value) return sync();
        input.value = number.value;
        input.oninput();
        started = false;
      };
      number.onkeydown = (e) => {
        if (e.key === "Enter") number.blur();
      };
    }
    paint();
  }
  function paint(cursor) {
    if (tab === 2) return;
    if (tab === 1) {
      const c = $("plan").getContext("2d"),
        m = draft.map;
      c.setTransform(16, 0, 0, 16, 528, 384);
      const box = (x, z, w, d, color) => {
        c.fillStyle = color;
        c.fillRect(x - w / 2, z - d / 2, w, d);
      };
      box(-3, 0, 60, 48, "#090e12");
      box(-6, 0, 54, 48, "#233038");
      box(24, -6, 6, 24, "#233038");
      for (let i = -32; i <= 28; i += 4) {
        box(i, 0, 0.06, 48, "#455158");
        box(-3, i, 60, 0.06, "#455158");
      }
      for (const b of blocks) box(b.x, b.z, b.w * 2, b.d * 2, "#728088");
      for (const p of m.cover) box(p.x, p.z, 1.34, 1.34, "#ff943e");
      c.textAlign = "center";
      c.font = "bold 1.3px Arial";
      m.zones.forEach(({ x, z }, i) => {
        c.beginPath();
        c.arc(x, z, 3.25, 0, Math.PI * 2);
        c.fillStyle = "#49dcd535";
        c.fill();
        c.lineWidth = tool === i + 1 ? 0.21 : 0.085;
        c.strokeStyle = tool === i + 1 ? "white" : "#53ddd6";
        c.stroke();
        c.fillStyle = "white";
        c.fillText(i + 1, x, z + 0.44);
      });
      if (cursor) box(cursor.x, cursor.z, 1.35, 1.35, "#ffbd7299");
      c.translate(m.start.x, m.start.z);
      c.rotate((m.heading * Math.PI) / 180);
      c.fillStyle = "#ffc064";
      c.beginPath();
      c.moveTo(0, -1.15);
      c.lineTo(0.82, 0.74);
      c.lineTo(-0.82, 0.74);
      c.fill();
      const p = cursor ?? m.zones[tool - 1] ?? m.start;
      $("coords").textContent =
        `X ${p.x}    Z ${p.z}    /    ${m.cover.length} of 24 crates`;
      return;
    }
    const w = tunedKit(kit, current()),
      p = w.profile,
      end = Math.max(50, p.far + 10);
    const line = (k) =>
      Array.from({ length: 101 }, (_, i) => [
        i * 5,
        156 -
          (140 * hitValue(k, (i * end) / 100, false)) /
            Math.max(w.damage, kits[kit].damage),
      ])
        .map((a) => a.join(","))
        .join(" ");
    $("curve").innerHTML =
      `<svg viewBox="-4 0 510 186" role="img" aria-label="Damage falloff">
  ${[16, 51, 86, 121, 156].map((y) => `<path d="M0 ${y}h500" stroke="#ffffff22"/>`).join("")}
  <polyline points="${line(kits[kit])}" fill="none" stroke="#adb9bf" stroke-width="2" stroke-dasharray="5 4"/>
  <polyline points="${line(w)}" fill="none" stroke="#ff923b" stroke-width="3"/>
  ${[0, 0.25, 0.5, 0.75, 1].map((x) => `<text x="${x * 500}" y="178" text-anchor="${x === 1 ? "end" : x ? "middle" : "start"}" fill="#aebac0" font-size="12">${+(x * end).toFixed(1)} m</text>`).join("")}</svg>
  <small>Orange · Draft &nbsp; / &nbsp; Dashed · Default</small>
  <div class="workStats">${[5, 20, 50].map((d) => `<div>${d} m <strong>${hitValue(w, d, false)}</strong></div>`).join("")}</div>
  <p>${p.pellets > 1 ? "Per pellet · " + p.pellets + " pellets per shot" : w.scoped ? "Body damage before full focus. Full focus deals 100." : "Body damage per hit."} ${w.sidearm ? "Sidearm equipped." : ""}</p>`;
  }
  dialog.querySelectorAll("[data-page]").forEach(
    (b) =>
      (b.onclick = () => {
        tab = +b.dataset.page;
        draw();
      }),
  );
  $("undoEdit").onclick = () => {
    if (history.length) {
      draft = history.pop();
      save();
      draw();
    }
  };
  $("resetEdit").onclick = () => {
    remember();
    const d = initial();
    if (!tab) draft.weapons[kit] = d.weapons[kit];
    else if (tab === 1) draft.map = d.map;
    else draft.camera = d.camera;
    save();
    draw();
  };
  $("exportEdit").onclick = () => {
    const link = document.createElement("a");
    link.download = "black-ridge.json";
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }),
    );
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  $("importEdit").onclick = () => $("workFile").click();
  $("workFile").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 65536) throw Error("Preset exceeds 64 KB");
      const data = parse(JSON.parse(await file.text()));
      remember();
      draft = data;
      save();
      draw();
    } catch (e) {
      note("Import failed · " + e.message, true);
    }
  };
  function play() {
    if (!dialog.open) return;
    document.activeElement?.blur();
    dialog.close();
    resume();
  }
  function start(editing) {
    try {
      draft = parse(draft);
      const data = config();
      owner = data.index;
      inspector.setRange(data.range);
      flag.textContent = data.range
        ? "Range   /   F2 tune   ·   ← → views   ·   F4 toggle"
        : "Local test   /   F2 to tune";
      appliedMode = $("workMode").value;
      appliedMap = JSON.stringify(data.map);
      status();
      dialog.close();
      launch(data, editing);
    } catch (e) {
      note(e.message, true);
    }
  }
  function enter(index) {
    kit = owner = index;
    tab = 0;
    $("workMode").value = "0";
    start(true);
  }
  $("restartEdit").onclick = () => start(false);
  $("testEdit").onclick = play;
  $("exitTools").onclick = () => {
    dialog.close();
    leave();
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    play();
  };
  return {
    enter,
    inspector,
    flag,
    coverBox,
    tunedKit,
    resume: play,
    report(amount, distance, hp) {
      flag.textContent =
        distance.toFixed(1) +
        " m   /   " +
        amount +
        " dmg   /   " +
        Math.max(0, hp) +
        " HP   ·   F2   ·   ← → views   ·   F4 toggle";
    },
    get open() {
      return dialog.open;
    },
    show(index) {
      kit = index;
      draw();
      status();
      dialog.showModal();
      dialog.querySelector("section").scrollTop = 0;
    },
  };
}
