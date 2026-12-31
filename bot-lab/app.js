import { rivalScore } from "../src/game/match.js";
import { Environment } from "../training/environment.js";
import { roster } from "../src/game/loadouts.js";
import { buttons } from "../training/interface.js";
import { spatial } from "./spatial.js";
let scene3D;
import { draw } from "./map.js";
import { leaderboard } from "./board.js";
import { views } from "./views.js";
const $ = (id) => document.getElementById(id),
  tabs = [...document.querySelectorAll("nav button")];
let index,
  run,
  anchor,
  model,
  env,
  frames = [],
  at = 0,
  seat = 0,
  playing = false,
  finding = false,
  last,
  bank = 0,
  tab = "leaderboard";
const layers = {
  paths: true,
  rays: true,
  fog: false,
  select: (n) => {
    if (finding) pause();
    $("actor").value = n;
    seat = n;
    render();
  },
};
function show(name) {
  tab = name;
  document.querySelector(".choices").hidden = name === "leaderboard";
  tabs.forEach((b) =>
    b.classList.toggle("on", b.textContent.toLowerCase() === name),
  );
  document.querySelector("h1").textContent =
    name[0].toUpperCase() + name.slice(1);
  document
    .querySelectorAll("main>section")
    .forEach((s) => (s.hidden = s.id !== name));
  if (name === "simulation") render();
  else pause();
}
tabs.forEach(
  (b) =>
    (b.onclick = () => {
      const name = b.textContent.toLowerCase();
      location.hash =
        name + (name !== "leaderboard" && run ? "/" + run.id : "");
    }),
);
const setup = $("playSetup"),
  form = $("matchForm"),
  fields = form.elements;
for (const [index, kit] of roster.entries())
  fields.loadout.add(
    new Option(
      kit.name + " · " + kit.weapon + " + " + kit.secondary.weapon,
      index,
    ),
  );
// Resolve random kits once per launch so reopening a match URL keeps its lineup.
form.onformdata = ({ formData }) => {
  if (formData.get("loadout") === "random")
    formData.set(
      "loadout",
      Array.from({ length: 7 }, () =>
        Math.floor(Math.random() * roster.length),
      ).join(","),
    );
};
function summarizeSeats() {
  const n = Number(fields.count.value),
    solo = fields.mode.value === "ffa",
    allies = solo ? 0 : Math.max(0, n - 4),
    opponents = solo ? n : Math.min(n, 4);
  fields.difficulty.disabled = n === 7;
  const seats =
    opponents +
    (opponents === 1 ? " opponent" : " opponents") +
    (allies
      ? " and " + allies + (allies === 1 ? " teammate" : " teammates")
      : "");
  $("seatSummary").textContent =
    n === 7
      ? solo
        ? "All 7 opponents use this model."
        : "All 4 opponents and 3 teammates use this model."
      : seats +
        (n === 1 ? " uses" : " use") +
        " this model. The remaining " +
        (7 - n) +
        (n === 6 ? " bot is" : " bots are") +
        " scripted.";
}
$("launch").onclick = () => {
  if (!model || !run) return;
  fields.policy.value = run.id;
  $("setupModel").textContent =
    (run.config.variant ?? run.config.architecture) +
    " · #" +
    model.epoch +
    " · " +
    run.id;
  for (const key of ["mode", "difficulty"]) {
    fields[key].replaceChildren(
      ...Array.from($(key).options, (o) => new Option(o.text, o.value)),
    );
    fields[key].value = $(key).value;
  }
  fields.seed.value = $("seed").value || 7;
  fields.count.value = "7";
  fields.loadout.value = "mirror";
  summarizeSeats();
  setup.showModal();
};
fields.mode.onchange = fields.count.onchange = summarizeSeats;
$("cancelMatch").onclick = () => setup.close();
form.onsubmit = () => setup.close();
function config() {
  return {
    seed: Math.max(1, Math.floor(+$("seed").value) || 7),
    mode: $("mode").value,
    scenario: $("scene").value,
    difficulty: +$("difficulty").value,
    seats:
      $("count").value === "8" && $("scene").value === "match"
        ? [0, 1, 2, 3, 4, 5, 6, 7]
        : Array.from(
            { length: Math.min(4, +$("count").value) },
            (_, i) => i * 2,
          ),
  };
}
function pause() {
  finding = false;
  playing = false;
  $("play").textContent = "▶ Play";
}
function architecture(actor) {
  const net = Array.isArray(env.model)
    ? env.model[actor.team % env.model.length]
    : env.model;
  return net?.architecture === "LSTM" ? "LSTM" : "GRU";
}
function reset() {
  if (!index) return;
  pause();
  const c = config();
  $("count").querySelector('[value="8"]').textContent =
    c.mode === "ffa"
      ? anchor === model
        ? "8 players · mirror"
        : "8 players · 4 per policy"
      : anchor === model
        ? "4v4 mirror"
        : "4v4 vs. BC";
  if (!model) c.seats = [];
  env = new Environment(c, c.seats.length === 8 ? [model, anchor] : model);
  frames = [env.frameData()];
  at = 0;
  seat = 0;
  $("actor").replaceChildren(
    ...env.sim.actors
      .filter((a) => !a.vacant)
      .map(
        (a) =>
          new Option(
            (c.mode === "ffa" ? "Player " : a.team ? "Bravo " : "Alpha ") +
              a.idx +
              " · " +
              (env.controllers.has(a.idx)
                ? architecture(a)
                : a.brain.personality.style),
            a.idx,
          ),
      ),
  );
  $("launch").hidden = !model;
  $("scrub").max = 6000;
  render();
}
const clock = (t) =>
  String(Math.floor(t / 60)).padStart(2, "0") +
  ":" +
  String(Math.floor(t % 60)).padStart(2, "0") +
  "." +
  String((Math.floor(t * 20) % 20) * 5).padStart(2, "0");
function seek(n) {
  if (!env) return;
  n = Math.max(0, Math.min(6000, n));
  while (frames.length <= n && !env.sim.game.finished) {
    env.step();
    frames.push(env.frameData());
  }
  if (env.sim.game.finished) $("scrub").max = frames.length - 1;
  at = Math.min(n, frames.length - 1);
  if (frames[at].game.finished) pause();
  render();
}
// Use the same timeline and simulation state as playback. Cap each batch
// so the inspector remains responsive even with several neural opponents.
function findTactic() {
  const until = performance.now() + 10;
  while (at < 6000 && !frames[at].game.finished) {
    const previous = frames[at].actors[seat].scripted;
    if (frames.length === at + 1) {
      env.step();
      frames.push(env.frameData());
    }
    const next = frames[++at].actors[seat].scripted;
    if (
      next.elapsed != null &&
      (previous.elapsed == null ||
        previous.phase !== next.phase ||
        previous.elapsed > next.elapsed)
    ) {
      finding = false;
      break;
    }
    if (performance.now() >= until) break;
  }
  if (frames[at].game.finished || at === 6000) finding = false;
  seek(at);
}
$("nextTactic").onclick = () => {
  const start = !finding;
  pause();
  finding = start;
  render();
};

const styleNotes = {
  Hunter: "Closes the gap and checks a likely exit after losing sight.",
  Trickster: "Shoots, slips behind cover and waits for a chase.",
  Flanker: "Looks for another angle on a sighting or a teammate’s report.",
  Sentry: "Holds corners and watches lanes used in earlier encounters.",
};
const phases = {
  rush: "Sprinting into range",
  press: "Closing the gap",
  pursue: "Last sighting",
  cutoff: "Checking exit",
  sweep: "Looking around",
  withdraw: "Breaking sight",
  peek: "Peeking out",
  ambush: "Holding the angle",
  cross: "Moving wide",
  intercept: "Cutting in",
  close: "Closing behind cover",
  angle: "Finding a firing angle",
  check: "Checking the sightline",
  position: "Moving to cover",
  guard: "Watching busy lane",
};
const outcomes = {
  threat: "New threat",
  timeout: "Time limit",
  cold: "Trail went cold",
  objective: "Objective priority",
  contact: "Contact regained",
  checked: "Area checked",
  angle: "New angle reached",
  hurt: "Under fire",
  blocked: "Route blocked",
  cover: "Taking cover",
  kill: "Target eliminated",
  left: "Target left",
};
const title = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "Waiting");
function render() {
  if (!env || tab !== "simulation") return;
  const frame = frames[at],
    a = frame.actors[seat],
    g = frame.game;
  const cam = $("camera").value;
  const map = cam === "map" || cam === "follow";
  $("map").hidden = !map;
  $("spatial").hidden = map;
  $("rays").hidden = $("paths").hidden = !map;
  if (map) draw($("map"), frames, at, seat, layers, cam === "follow");
  else {
    scene3D ??= spatial($("spatial"));
    scene3D(frame, seat, cam === "pov", layers.fog);
  }
  const solo = g.mode === "ffa";
  $("teamKey").hidden = solo;
  $("rivalKey").textContent = solo ? "Rivals" : "Bravo";
  $("score").classList.toggle("solo", solo);
  $("score").innerHTML =
    "<b>" +
    Math.floor(g.scores[solo ? seat : 0]) +
    "</b> &nbsp; / &nbsp; <em>" +
    (solo ? rivalScore(g, seat) : Math.floor(g.scores[1])) +
    "</em> &nbsp; " +
    (g.finished
      ? "Final"
      : solo
        ? "Free-for-All · selected / best rival"
        : g.points
          ? "Domination"
          : g.tdm
            ? "Team deathmatch"
            : "Hardpoint");
  $("time").textContent = clock(frame.tick / 60);
  $("scrub").value = at;
  const takeover = $("takeover");
  takeover.hidden =
    !a.agent || g.finished || env.config.scenario !== "match" || a.hp <= 0;
  takeover.href =
    "/?" +
    new URLSearchParams({
      policy: run?.id,
      seed: env.config.seed,
      count: env.config.seats.length,
      difficulty: env.config.difficulty,
      mode: env.config.mode,
      seat,
      at,
    });
  takeover.textContent = "Take seat " + seat + " ↗";
  historyPlot();

  const row = (k, v) =>
    '<div class="row"><span class="muted">' +
    k +
    "</span><span>" +
    v +
    "</span></div>";
  const x = a.obs?.x;
  const bot = a.scripted;
  const operator = roster[a.botOperator];
  const held = a.slot ? operator?.secondary : operator;
  const jump = $("nextTactic");
  jump.hidden = !bot;
  jump.disabled = g.finished || at === 6000;
  jump.textContent = finding
    ? "Stop search"
    : jump.disabled
      ? "End of match"
      : "Next tactic ↦";
  const probs = a.action?.probabilities;
  const controls = [
    "Forward",
    "Back",
    "Left",
    "Right",
    "Lean L",
    "Lean R",
    "Crouch",
    "Sprint",
    "Jump",
    "Prone",
    "Reload",
    "Primary",
    "Sidearm",
    "Aim",
    "Fire",
  ];
  $("inspect").innerHTML =
    "<h2>" +
    (a.agent ? architecture(a) + " policy" : a.stats.name + " · " + bot.style) +
    "</h2>" +
    row("Health", Math.round(a.hp) + " HP") +
    row("Kills / deaths", a.stats.kills + " / " + a.stats.deaths) +
    (solo || g.tdm
      ? row("Damage", Math.round(a.stats.damage))
      : row("On point", a.stats.held.toFixed(1) + " s")) +
    "<hr>" +
    (a.hp <= 0
      ? "Respawning…"
      : a.agent
        ? "<small>Observation · tick " +
          frame.tick +
          "</small>" +
          (a.mechanics
            ? row("Mechanics", a.mechanics.name) +
              row(
                "Vision / cues",
                a.mechanics.vision + " / " + a.mechanics.cue + " ms",
              ) +
              row(
                "Enemy radar",
                a.obs.extra
                  .slice(152, 160)
                  .flatMap((v, i) =>
                    v ? [i > 4 ? (i - 8) * 45 + "°" : i * 45 + "°"] : [],
                  )
                  .join(", ") || "None",
              ) +
              row("Nearby reload", a.obs.extra[181] ? "Audible" : "—")
            : "") +
          row(
            a.mechanics ? "Delayed sight" : "Visible players",
            a.obs.visible.join(", ") || "None",
          ) +
          row(
            "Last sighting",
            x[31] ? ((1 - x[31]) * 4).toFixed(2) + " s ago" : "None",
          ) +
          row("Target range", x[25] ? (x[28] * 32).toFixed(1) + " m" : "—") +
          (x.length === 54
            ? row(
                "Damage arrow",
                x[50] || x[51]
                  ? Math.round((Math.atan2(x[50], x[51]) * 180) / Math.PI) + "°"
                  : "—",
              ) + row("Hit marker", x[52] ? "On" : "Off")
            : "") +
          "<hr><small>Previous action · likelihood</small>" +
          (probs
            ? buttons
                .map(
                  (_, i) =>
                    '<div class="metric"><span>' +
                    (a.action.values[i + 2]
                      ? "<u>" + controls[i] + "</u>"
                      : controls[i]) +
                    '</span><meter min="0" max="1" value="' +
                    probs[i] +
                    '"></meter><span>' +
                    Math.round(probs[i] * 100) +
                    "%</span></div>",
                )
                .join("") +
              row(
                "Yaw / pitch",
                a.action.values
                  .slice(0, 2)
                  .map((v) => ((v * 180) / Math.PI).toFixed(1) + "°")
                  .join(" / "),
              )
            : "<p>Step forward to inspect the first decision.</p>")
        : "<small>Scripted bot</small>" +
          row("Operator", operator.name + " · " + held.weapon) +
          row(
            "Magazine",
            bot.ammo +
              " / " +
              held.mag +
              (bot.swap
                ? " · Switching"
                : a.loading
                  ? " · Reloading"
                  : bot.focus >= 1
                    ? " · Focused"
                    : ""),
          ) +
          row("Plan", title(a.intent)) +
          row("Action", phases[bot.phase] ?? title(bot.phase)) +
          (bot.elapsed != null
            ? row("Plan age", bot.elapsed.toFixed(1) + " s")
            : "") +
          (bot.read
            ? row(
                "Opponent",
                bot.read === "camp"
                  ? "Suspected camper"
                  : bot.read === "hold"
                    ? "Holding an angle"
                    : bot.read === "push"
                      ? "Often pushes"
                      : "Often falls back",
              )
            : "") +
          (bot.outcome
            ? row(
                title(bot.outcome.kind) +
                  (bot.outcome.paused ? " paused" : " ended"),
                outcomes[bot.outcome.reason],
              )
            : "") +
          row(
            "Cue",
            bot.target != null
              ? "Sight · " + bot.target
              : bot.alerted
                ? "Incoming fire"
                : bot.read === "camp"
                  ? "Remembered firing position"
                  : bot.phase === "guard" || bot.phase === "position"
                    ? "Past encounters"
                    : bot.phase === "cutoff" || bot.phase === "sweep"
                      ? "Predicted exit"
                      : bot.source === "sight"
                        ? "Last sighting"
                        : bot.source
                          ? title(bot.source)
                          : "None",
          ) +
          "<p>" +
          styleNotes[bot.style] +
          "</p>" +
          (map && (bot.goal || bot.watch)
            ? '<p class="muted">' +
              [
                bot.goal && "Dashed line · destination",
                bot.watch && "Crosshair · watch point",
              ]
                .filter(Boolean)
                .join("<br>") +
              "</p>"
            : ""));
}
function loop(now) {
  if (finding) findTactic();
  else if (playing) {
    bank += Math.min(100, now - last) * +$("speed").value;
    if (bank >= 50) {
      seek(at + Math.floor(bank / 50));
      bank %= 50;
    }
  }
  last = now;
  requestAnimationFrame(loop);
}
$("play").onclick = () => {
  if (playing) return pause();
  if (finding) pause();
  if (frames[at].game.finished) seek(0);
  playing = true;
  bank = 0;
  $("play").textContent = "Ⅱ Pause";
};
$("next").onclick = () => {
  pause();
  seek(at + 1);
};
$("back").onclick = () => {
  pause();
  seek(at - 1);
};
$("scrub").onchange = (e) => {
  pause();
  seek(+e.target.value);
};
$("actor").onchange = (e) => layers.select(+e.target.value);
for (const id of ["fog", "rays", "paths"])
  $(id).onclick = () => {
    layers[id] = !layers[id];
    $(id).classList.toggle("on", layers[id]);
    render();
  };
for (const id of ["scene", "seed", "count", "mode", "difficulty"])
  $(id).onchange = reset;
$("reset").onclick = reset;
const marks = JSON.parse(localStorage.getItem("ridge.bookmarks") || "[]");
function markOptions() {
  $("marks").replaceChildren(
    new Option("Bookmarks", ""),
    ...marks.map(
      (m, i) =>
        new Option(m.scene + " · " + m.seed + " · " + clock(m.at / 20), i),
    ),
  );
}
markOptions();
$("save").onclick = () => {
  marks.unshift({
    at,
    id: run?.id,
    seat,
    ...Object.fromEntries(
      ["scene", "seed", "count", "mode", "difficulty"].map((k) => [
        k,
        $(k).value,
      ]),
    ),
  });
  localStorage.setItem("ridge.bookmarks", JSON.stringify(marks));
  markOptions();
  $("marks").value = "0";
};
$("marks").onchange = async (e) => {
  const m = marks[e.target.value];
  if (!m) return;
  if (m.id && run?.id !== m.id) {
    $("run").value = m.id;
    await navigate("simulation", m.id, true);
  }
  for (const k of ["scene", "seed", "count", "mode", "difficulty"])
    $(k).value = m[k];
  reset();
  seek(m.at);
  layers.select(m.seat);
  $("marks").value = "";
};
let request = 0;
async function get(path) {
  const res = await fetch("/api/lab/" + path);
  if (!res.ok) throw Error("Unable to load " + path);
  return res.json();
}
async function navigate(name, id, force = false) {
  const token = ++request;
  if (!tabs.some((b) => b.textContent.toLowerCase() === name))
    name = "leaderboard";
  const previous = tab;
  show(name);
  if (name !== previous) window.scrollTo(0, 0);
  $("message").hidden = true;
  if (name === "leaderboard") return leaderboard(id);
  if (
    !force &&
    index &&
    previous !== "leaderboard" &&
    (!id || id === run?.id)
  ) {
    $("message").hidden = !!model;
    return;
  }
  pause();
  $("message").hidden = false;
  index = null;
  $("message").textContent = "Loading checkpoint…";
  $("launch").hidden = true;
  document.querySelectorAll("main>section").forEach((s) => (s.hidden = true));
  try {
    const next = await get("index");
    if (token !== request) return;
    const chosen = id
      ? next.runs.find((r) => r.id === id)
      : next.runs.find((r) => r.ready);
    if (id && !chosen)
      throw Error("Checkpoint unavailable. Choose a run on the leaderboard.");
    const base = next.runs.find((r) => r.ready && r.id === chosen?.config.init);
    const [policy, prior, history] = await Promise.all([
      chosen?.ready ? get(chosen.id) : null,
      base ? get(base.id) : null,
      chosen ? get("history/" + chosen.id) : [],
    ]);
    if (token !== request) return;
    index = next;
    run = chosen;
    model = policy;
    anchor = prior ?? model;
    if (run) run.history = history;
    $("run").replaceChildren(
      ...index.runs.map(
        (r) =>
          new Option(
            (r.config.variant
              ? r.config.variant + " · " + r.config.seed
              : r.config.architecture) +
              " · " +
              r.id +
              (r.ready ? "" : " · pending"),
            r.id,
          ),
      ),
    );
    if (run) $("run").value = run.id;
    else $("run").add(new Option("No exported policies", ""));
    window.history.replaceState(
      null,
      "",
      "#" + name + (run ? "/" + run.id : ""),
    );
    $("message").hidden = !!model;
    $("message").textContent = run
      ? "Awaiting policy export. Simulation uses scripted players."
      : "Scripted preview. Run npm run bots:train to add a policy.";
    views(index, run, model);
    reset();
    show(name);
  } catch (e) {
    if (token === request) {
      index = null;
      $("message").hidden = false;
      $("message").textContent = e.message;
    }
  }
}
function route() {
  const [name, id] = location.hash.slice(1).split("/");
  navigate(name || "leaderboard", id);
}
window.addEventListener("hashchange", route);
$("run").onchange = () => (location.hash = tab + "/" + $("run").value);
$("refresh").onclick = () =>
  tab === "leaderboard" ? leaderboard() : navigate(tab, run?.id, true);
$("camera").onchange = render;
window.onresize = render;
route();
requestAnimationFrame(loop);

function historyPlot() {
  const canvas = $("history"),
    w = (canvas.width = canvas.clientWidth);
  const ctx = canvas.getContext("2d");
  ctx.font = "13px Ridge";
  ctx.fillStyle = "#61d5f1";
  ctx.fillText("HP", 10, 16);
  ctx.fillStyle = "#ffac52";
  ctx.fillText("Turn", 10, 31);
  ctx.fillStyle = "#ff7876";
  ctx.fillText("Shot", 10, 46);
  const step = (w - 56) / 200;
  for (let j = Math.max(0, at - 199); j <= at; j++) {
    const f = frames[j],
      a = f.actors[seat],
      x = w - 6 - (at - j + 1) * step;
    ctx.fillStyle = "#61d5f1";
    ctx.fillRect(x, 19, step + 0.2, -a.hp / 8);
    const angle = a.yaw - (frames[j - 1]?.actors[seat].yaw ?? a.yaw);
    ctx.fillStyle = "#ffac52";
    ctx.fillRect(x, 34, step + 0.2, -Math.min(12, Math.abs(angle) * 100));
    if (f.events.some((e) => e.kind === "shot" && e.from === seat)) {
      ctx.fillStyle = "#ff7876";
      ctx.fillRect(x, 39, step, 8);
    }
  }
}
