import { standings } from "./tournament.js";
import { changelog } from "./changelog.js";
import { cups, builder, selection } from "./cups.js";
import { roster } from "../src/game/loadouts.js";
import { arms, avg, estimate, points, rank } from "./stats.js";
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const pct = (v) => (100 * v).toFixed(1) + "%";
const signed = (v) => (v > 0 ? "+" : "") + v.toFixed(1);
const millions = (n) => +(n / 1e6).toFixed(2) + "M";
const options = (id, list, value) => {
  const s = $(id);
  s.replaceChildren(...list.map(([v, t]) => new Option(t, v)));
  if (list.some(([v]) => v === value)) s.value = value;
};
let runs = [],
  pending = false;
const board = $("leaderboard");
board.innerHTML = `
<div class="switcher"><button id="ranking" class="on">Sweep rankings</button><button id="cup">Tournament</button><button id="changelog">Changelog</button><button id="library">All runs</button></div>
<div id="rankings"><div class="filters"><label>Experiment<select id="sweep"></select></label>
<label>Training seed<select id="replica"></select></label>
<label>Rank by<select id="discipline"><option value="both">Both modes</option><option value="tdm">Team deathmatch</option><option value="hardpoint">Hardpoint</option></select></label>
<span id="updated"></span></div>
<div id="standings"></div></div>
<div id="changes" hidden></div><div id="cupBar" hidden><div class="filters"><label>Saved tournament<select id="chooseCup"></select></label><button id="extendCup" class="on">Add checkpoints</button><button id="copyCup">New from this</button><button id="newCup">New tournament</button></div><p id="cupDetail"></p></div><dialog id="cupBuilder" aria-label="New tournament"></dialog><div id="roundRobin" hidden></div><div id="catalog" hidden><div class="filters"><input id="findRun" type="search" aria-label="Search runs" placeholder="Search variant, run ID, seed or experiment"><small id="found"></small></div><p id="cupNote"></p><article class="scroll" id="directory"></article></div>`;
let catalog = [],
  field,
  scores = new Map();
function entry(id, ready) {
  const score = scores.get(id);
  const link = score
    ? '<a href="#leaderboard/tournament/' + field.key + '">' + score + "</a> "
    : "";
  if (!field || !ready) return link || "—";
  return (
    link +
    '<button data-add="' +
    id +
    '" ' +
    (field.status.done !== field.status.total || field.names.length >= 32
      ? "disabled"
      : "") +
    ">" +
    (score ? "Add checkpoint" : "Add to tournament") +
    "</button>"
  );
}
$("directory").onclick = (e) => {
  const id = e.target.closest("[data-add]")?.dataset.add;
  if (id) builder(field, "extend", id);
};
function directory() {
  const query = $("findRun").value.toLowerCase().trim().split(/\s+/);
  const items = catalog.filter(({ id, config: c }) =>
    query.every((q) =>
      [id, c.variant, c.architecture, c.group, c.seed]
        .join(" ")
        .toLowerCase()
        .includes(q),
    ),
  );
  $("found").textContent = items.length + " runs";
  $("directory").innerHTML = items.length
    ? `<table><thead><tr><th>Training run</th><th>Experiment</th><th>Seed</th><th>Progress</th><th>Checkpoint</th><th>Tournament</th><th>Inspect</th></tr></thead><tbody>${items.map(({ id, config: c, last, ready }) => `<tr><td><a href="#training/${id}">${esc(c.variant ?? c.architecture)} · ${id}</a></td><td>${esc(c.group ?? c.architecture)}</td><td>${c.seed ?? "—"}</td><td>${c.budget ? millions(last["train/budget_used"] ?? 0) + " / " + millions(c.budget) : last.update ? "Update " + last.update : "Epoch " + (last.best_epoch ?? last.epoch ?? "—")}</td><td>${ready ? "Exported" : "Pending"}</td><td>${entry(id, ready)}</td><td><a href="#leaderboard/changelog/${id}">Changes</a> <a href="#training/${id}">Training</a> ${ready ? `<a href="#evaluation/${id}">Evaluation</a> <a href="#simulation/${id}">Simulate</a>` : ""}</td></tr>`).join("")}</tbody></table>`
    : "<p>No matching runs.</p>";
}
$("findRun").oninput = directory;
const sections = ["ranking", "cup", "changelog", "library"];
function switchBoard(id) {
  $("rankings").hidden = id !== "ranking";
  $("cupBar").hidden = $("roundRobin").hidden = id !== "cup";
  $("changes").hidden = id !== "changelog";
  $("catalog").hidden = id !== "library";
  for (const k of sections) $(k).classList.toggle("on", id === k);
}
for (const id of sections)
  $(id).onclick = () => {
    const sub = id === "cup" ? "tournament" : id;
    if (location.hash !== "#leaderboard/" + sub)
      location.hash = "leaderboard/" + sub;
    else leaderboard(sub);
  };
function forest(rows, delta = false) {
  if (!rows.length) return "<p>Waiting for paired evaluations.</p>";
  const extent = delta
    ? Math.max(
        10,
        Math.ceil(
          Math.max(...rows.map(([, d]) => Math.max(-d.low, d.high))) * 10,
        ) * 10,
      )
    : 50;
  const x = (v) => 149 + ((100 * v - (delta ? 0 : 50)) / extent + 1) * 161;
  const fmt = (v) => (delta ? signed(v * 100) : pct(v));
  const height = rows.length * 36 + 42;
  return `<svg viewBox="0 0 550 ${height}" role="img" aria-label="${delta ? "Paired difference in percentage points" : "Direct match score"} with 95% bootstrap intervals">
 ${[-1, -0.5, 0, 0.5, 1]
   .map((t) => {
     const v = ((delta ? 0 : 50) + t * extent) / 100;
     return `<path d="M${x(v)} 24V${height - 7}" stroke="${t ? "#314049" : "#92a7b3"}" stroke-dasharray="${t ? "0" : "4 4"}"/><text x="${x(v)}" y="15" text-anchor="middle">${+(v * 100).toFixed(1)}${delta ? "" : "%"}</text>`;
   })
   .join("")}
 ${rows
   .map(([label, d], i) => {
     const y = 43 + i * 36,
       c = d.value >= (delta ? 0 : 0.5) ? "#61d5f1" : "#ffac52";
     return `<g><title>${esc(label)} · ${fmt(d.value)} [${fmt(d.low)}, ${fmt(d.high)}] · ${d.count} games · ${d.seeds} seed(s)</title>
 <text x="0" y="${y + 4}">${esc(label)}</text>
 <path d="M${x(d.low)} ${y}H${x(d.high)} M${x(d.low)} ${y - 5}v10 M${x(d.high)} ${y - 5}v10" stroke="${c}" stroke-width="2"/>
 <circle cx="${x(d.value)}" cy="${y}" r="5" fill="${c}" stroke="#151e24"/>
 <text x="548" y="${y + 4}" text-anchor="end" style="fill:${c}">${fmt(d.value)}</text></g>`;
   })
   .join("")}</svg>`;
}
function operators(ranked, mode) {
  const rows = ranked.map((r) => {
    const games = r.list
      .flatMap((x) => x.games)
      .filter((g) => mode === "both" || mode === g.mode);
    const cells = roster
      .map((op, i) => {
        const records = games.filter((g) => g.operator === i);
        if (!records.length) return "<td>—</td>";
        const score = avg(records.map(points));
        return `<td style="background:rgba(${score >= 0.5 ? "43,172,198" : "204,114,50"},${Math.abs(score - 0.5) * 1.12})">${pct(score)} <span>· ${records.length} games</span></td>`;
      })
      .join("");
    return `<tr><td>${esc(r.name)}</td>${cells}</tr>`;
  });
  return `<article><div class="boardHead"><h2>Score by operator</h2><small>Frozen v2 · ${mode === "both" ? "Both modes" : mode}</small></div>
 <div class="scroll"><table class="heat"><thead><tr><th>Variant</th>${roster.map((op) => `<th>${op.name} · ${op.weapon}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>
 <p>Blue is above 50%, orange below. Both teams use the same operator. Each operator has different seeds and starting zones, so compare variants within a column.</p></article>`;
}
function draw() {
  const all = runs.filter((r) => r.cohort === $("sweep").value);
  if (!all.length) {
    $("standings").textContent = "No compatible frozen v2 evaluations found.";
    return;
  }
  const seeds = [
    ...new Set(all.filter((r) => !r.role).map((r) => r.seed)),
  ].sort();
  options(
    "replica",
    [["all", "All available"], ...seeds.map((s) => [String(s), String(s)])],
    $("replica").value,
  );
  const mode = $("discipline").value;
  const subset = all.filter(
    (r) =>
      !r.role &&
      ($("replica").value === "all" || String(r.seed) === $("replica").value),
  );
  const ranked = rank(subset, mode);
  const latest = $("replica").value === "all" ? all[0] : subset[0];
  const reference = $("baseline")?.value;
  const expanded = board.querySelector("details")?.open;
  const latestLabel =
    latest.used < latest.budget ? "Latest update" : "Budget reached";
  const link = (r, text) =>
    r.link
      ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">${text} ↗</a>`
      : text;
  const intro = `<div class="progress"><span>${latestLabel} &nbsp; <strong>${esc(latest.variant)}</strong> · seed ${latest.seed}</span><progress max="${latest.budget}" value="${latest.used}"></progress><span>${millions(latest.used)} / ${millions(latest.budget)}</span><a href="#training/${latest.id}">Inspect training →</a> ${link(latest, "W&B")}</div>`;
  if (!ranked.length) {
    $("standings").innerHTML =
      intro + "<p>No final evaluations for this selection yet.</p>";
    return;
  }
  const title =
    mode === "both" ? "Balanced" : mode === "tdm" ? "TDM" : "Hardpoint";
  $("standings").innerHTML =
    intro +
    `
 <article><div class="boardHead"><h2>Final scores against frozen v2</h2><small>${ranked.length} variants · ${millions(ranked[0].list[0].budget)} decisions each</small></div>
 <div class="scroll"><table><thead><tr><th>Rank</th><th>Variant</th><th>${title} score</th><th>95% interval</th><th>TDM</th><th>Hardpoint</th><th>Δ kills</th><th>Δ HP points</th><th>7 bots</th><th>Games</th><th>Inspect seed</th></tr></thead>
 <tbody>${ranked.map((r) => `<tr><td>${1 + ranked.findIndex((a) => a.score.value === r.score.value)}</td><td title="${esc(r.key)}"><a href="#training/${r.list[0].id}">${esc(r.name)}</a> <span class="code">${esc(r.key)}</span></td><td><strong>${pct(r.score.value)}</strong></td><td>${pct(r.score.low)} – ${pct(r.score.high)}</td><td>${pct(r.tdm)}</td><td>${pct(r.hp)}</td><td>${signed(r.kills)}</td><td>${signed(r.held)}</td><td>${Number.isFinite(r.ms) ? r.ms.toFixed(2) + " ms" : "—"}</td><td>${r.score.count}</td><td>${r.list.map((r) => `<a href="#training/${r.id}">${r.seed} →</a>`).join(" ")}</td></tr>`).join("")}</tbody></table></div>
 <p>Wins count 1 and draws ½. Balanced scores weight both modes equally. Margins show average TDM kills and Hardpoint points above the opponent. Timing covers seven bots’ inference only.</p></article>
 <div class="plots"><article><div class="boardHead"><h2>Paired score difference</h2><select id="baseline" aria-label="Comparison baseline"></select></div>
 <p>Percentage points against v2 relative to the selected variant, using matching seeds and sides.</p><div id="effects"></div></article>
 <article><div class="boardHead"><h2>Direct matchups</h2><small>50% = even</small></div>
 <p>First variant’s score when the two play each other. These games use a separate set of evaluation seeds.</p>
 ${forest(
   ranked
     .filter((r) => r.list.some((a) => a.duel))
     .map((r) => [
       r.key + " vs " + arms[r.key]?.[1],
       estimate(r.list, mode, "duel"),
     ])
     .filter((a) => a[1]),
 )}</article></div>
 <p>Whiskers show 95% bootstrap intervals resampling training seeds and side-swapped match pairs. With one training seed they reflect match uncertainty only. Hover a point for details.</p>
 ${operators(ranked, mode)}
 <details ${expanded ? "open" : ""}><summary>How to read W&B and this leaderboard</summary><p>Use <code>initial/tdm_points</code> and <code>initial/hardpoint_points</code> for frozen v2. The corresponding <code>_margin</code> metrics measure the size of the lead. <code>eval/</code> measures regular scripted opponents. <code>league/</code> accumulates changing opponents and checkpoints during training. Compare training curves by <code>train/budget_used</code>. Rankings use final evaluations only. Specialist training jobs have no common evaluation and are excluded. Check the changelog for sensor differences.</p></details>`;
  options(
    "baseline",
    ranked.map((r) => [r.key, r.name]),
    reference ||
      (ranked.some((r) => r.key === "v33_visible") ? "v33_visible" : "v30"),
  );
  function effects() {
    const ref = ranked.find((r) => r.key === $("baseline").value);
    $("effects").innerHTML = forest(
      ranked
        .filter((r) => r !== ref)
        .map((r) => [r.key, estimate(r.list, mode, "games", ref.list)])
        .filter((a) => a[1]),
      true,
    );
  }
  $("baseline").onchange = effects;
  effects();
}
for (const id of ["sweep", "replica", "discipline"]) $(id).onchange = draw;
export async function leaderboard(section) {
  if (section)
    switchBoard(
      section === "tournament"
        ? "cup"
        : sections.includes(section)
          ? section
          : "ranking",
    );
  if (pending) {
    pending = "refresh";
    return;
  }
  pending = true;
  try {
    if (!$("changes").hidden) {
      const [index, cup] = await Promise.all([
        fetch("/api/lab/index"),
        selection().catch(() => null),
      ]);
      if (!index.ok) throw Error();
      const { runs } = await index.json();
      const data = cup;
      if (!$("changes").hidden) changelog($("changes"), runs, data);
      return;
    }
    if (!$("roundRobin").hidden) {
      await cups($("roundRobin"));
      return;
    }
    if (!$("catalog").hidden) {
      const [response, cup] = await Promise.all([
        fetch("/api/lab/index"),
        selection().catch(() => null),
      ]);
      if (!response.ok) throw Error();
      catalog = (await response.json()).runs;
      field = cup;
      scores.clear();
      if (field) {
        for (const id of Object.values(field.ids))
          scores.set(id, "Awaiting round");
        const { rows, passes } = standings(field.names, field.fixtures);
        for (const r of rows) {
          const id = field.ids[r.name],
            epoch = field.current.models.find((m) => m.name === r.name)?.epoch;
          const text =
            (epoch == null ? "" : "#" + epoch + " · ") +
            pct(r.score) +
            (passes < 20 ? " · live" : "");
          scores.set(
            id,
            scores.get(id) === "Awaiting round"
              ? text
              : scores.get(id) + " / " + text,
          );
        }
      }
      $("cupNote").textContent =
        (field ? "Selected tournament · " + field.title + ". " : "") +
        (!field
          ? "No tournament available."
          : field.status.done !== field.status.total
            ? "Tournament in progress. You can add another model after it finishes."
            : "Change the selection under Tournament. Preview the game count before starting.");
      directory();
      return;
    }
    const res = await fetch("/api/lab/results");
    if (!res.ok) throw Error();
    const data = await res.json();
    if (!runs.length || JSON.stringify(data) !== JSON.stringify(runs)) {
      runs = data;
      const groups = [
        ...new Set(runs.filter((r) => !r.role).map((r) => r.cohort)),
      ];
      const comparison = groups.find(
        (group) =>
          new Set(
            runs
              .filter((r) => r.cohort === group && r.games)
              .map((r) => r.variant),
          ).size > 1,
      );
      options(
        "sweep",
        groups.map((g) => [
          g,
          (([name, budget, duration, pairs]) =>
            name +
            " · " +
            millions(budget) +
            " · " +
            duration +
            "s · " +
            pairs +
            " pairs/mode")(JSON.parse(g)),
        ]),
        $("sweep").value || comparison || runs.find((r) => r.games)?.cohort,
      );
      draw();
    }
    $("updated").textContent =
      "Updated " + new Date().toLocaleTimeString() + " · every 60 s";
  } catch {
    if (!$("catalog").hidden)
      $("cupNote").textContent = "Runs unavailable. Retry with Refresh.";
    if (!$("changes").hidden)
      $("changes").textContent = "Run history unavailable. Retry with Refresh.";
    if (!$("roundRobin").hidden)
      $("roundRobin").textContent =
        "Tournament unavailable. Retry with Refresh.";
    $("updated").textContent = "Update failed · retry with Refresh";
  } finally {
    const again = pending === "refresh";
    pending = false;
    if (again) leaderboard();
  }
}
setInterval(() => {
  if (!board.hidden && $("changes").hidden && !document.hidden) leaderboard();
}, 60000);
