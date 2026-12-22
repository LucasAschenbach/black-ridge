import { arms } from "./stats.js";
import { standings } from "./tournament.js";

const groups = [
  [
    "Starting policy and perception",
    {
      v2: "Frozen reference at update 8,192. No additional training.",
      legacy: "Continue training v2 with its original vision and hearing.",
      v30: "Train with camera zoom, recoil, eye-height cover checks and audible footsteps or gunfire.",
    },
  ],
  [
    "Learning from future rewards",
    {
      critic:
        "Give the training-only value estimator team context, attention and memory. The playing policy stays the same size.",
      horizon:
        "Double rollout length (128 → 256) and recurrent sequence length (32 → 64). Give later rewards more weight.",
      v31: "Combine the new critic with the longer horizon. Compare with critic to isolate the horizon changes.",
    },
  ],
  [
    "Player observations and prediction",
    {
      v32: "Add attention over player tracks remembered for up to four seconds, extra depth samples and HUD information.",
      v32_mean:
        "Give each valid track equal weight instead of learning which players deserve more attention.",
      v32_visible:
        "Hide enemy tracks after sight is lost. Keep teammate tracks, last sighting and recurrent memory.",
      v33: "Train on full v3.2 tracks with extra prediction tasks for movement, damage, contact and point ownership. Remove prediction heads at play time.",
    },
  ],
  [
    "Opponents and rewards",
    {
      mix: "Shift neural / mixed / scripted matches from 55 / 20 / 25% to 85 / 10 / 5%.",
      anneal:
        "Gradually favor winning over intermediate rewards and relax the penalty for deviating from v2.",
      exploit:
        "Add defender, rusher and objective-runner opponents. Sample difficult historical opponents more often.",
      v34: "Combine specialist opponents with the reward and policy-penalty schedule from anneal.",
    },
  ],
  [
    "Specialists",
    {
      defender:
        "Train against a fixed opponent with extra rewards for holding the point and dealing damage.",
      runner:
        "Emphasize objective play and sample Hardpoint more often against a fixed opponent.",
      rusher: "Favor movement and combat against a fixed opponent.",
      weapons:
        "Vary operator loadouts and condition the policy on weapon state and switching preferences.",
    },
  ],
  [
    "Visible attention · baseline and continuations",
    {
      v33_visible:
        "Add v3.3 prediction tasks to visible-only enemy attention. Keep teammate tracks and recurrent memory.",
    },
  ],
];
export const changes = Object.assign({}, ...groups.map(([, items]) => items));
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const fields = new Set([
  "variant",
  "group",
  "comparison_run",
  "comparison_variant",
  "change_note",
  "entity",
  "project",
  "git",
  "code_hash",
  "output",
]);
const canonical = (v) =>
  JSON.stringify(v, (_, a) =>
    a && typeof a === "object" && !Array.isArray(a)
      ? Object.fromEntries(
          Object.entries(a).sort(([a], [b]) => a.localeCompare(b)),
        )
      : a,
  );
export function diff(base, c) {
  return [...new Set([...Object.keys(c), ...Object.keys(base)])]
    .filter((k) => canonical(base[k]) !== canonical(c[k]))
    .sort()
    .map((key) => ({
      key,
      from: base[key],
      to: c[key],
      metadata: fields.has(key),
    }));
}
const label = (r) => r.config.variant || r.config.architecture || "Run";
const source = (c) => c.warm_start || c.init;
const group = (c) => c.group || "Ungrouped";
// These v3 flags are disabled when absent. Preserve the exact raw config.
const optIn = new Set([
  "team_value",
  "entities",
  "visible_enemies",
  "mean_pool",
  "auxiliary",
  "anneal",
  "exploit",
  "weapons",
]);
const pretty = (v, key, c) =>
  v === undefined && c.v3 && optIn.has(key)
    ? "false (default)"
    : v === undefined
      ? "Not recorded"
      : typeof v === "string"
        ? v
        : JSON.stringify(v);
const full = (r) =>
  label(r) + " · " + r.id + " · seed " + (r.config.seed ?? "—");
export function comparison(run, runs) {
  const c = run.config;
  if (c.comparison_run)
    return {
      base: runs.find((r) => r.id === c.comparison_run),
      reason: "Recorded control",
    };
  const key =
    c.comparison_variant ||
    (c.v3
      ? arms[c.variant]?.[1]
      : c.group?.startsWith("regularization-") && c.variant !== "control"
        ? "control"
        : null);
  if (key && c.group) {
    const matches = runs.filter(
      (r) =>
        r.id !== run.id &&
        r.config.group === c.group &&
        r.config.seed === c.seed &&
        r.config.variant === key &&
        r.config.architecture === c.architecture,
    );
    return {
      base: matches.length === 1 ? matches[0] : null,
      reason:
        matches.length === 1
          ? c.comparison_variant
            ? "Recorded control"
            : "Matched by group and seed"
          : "No unique matching control",
    };
  }
  if (source(c))
    return {
      base: runs.find((r) => r.id === source(c)),
      reason: "Initialization only",
    };
  return { base: null, reason: "No recorded control" };
}
function note(run, runs) {
  const c = run.config;
  if (c.change_note) return c.change_note;
  if (c.v3 && Object.hasOwn(changes, c.variant)) {
    const control = arms[c.variant]?.[1];
    return (
      (control ? "Compared with " + control + " · " : "") + changes[c.variant]
    );
  }
  const { base } = comparison(run, runs);
  if (base && base.config.architecture === c.architecture) {
    const keys = diff(base.config, c)
      .filter((d) => !d.metadata)
      .map((d) => d.key);
    return keys.length
      ? "Settings changed from " +
          label(base) +
          ": " +
          keys.slice(0, 5).join(", ") +
          (keys.length > 5 ? " and " + (keys.length - 5) + " more." : ".")
      : "Same recorded training settings as " + label(base) + ".";
  }
  if (c.variant === "control") return "Reference settings for this sweep.";
  if (c.init)
    return "Start self-play from an imitation policy. The initialization run uses a different training objective.";
  return "No ablation was recorded. Choose a run below to compare its saved settings.";
}
export function changeNote(run, runs) {
  return `<p class="changeNote"><a href="#leaderboard/changelog/${run.id}">Changelog &amp; config ↗</a> · ${esc(note(run, runs))}</p>`;
}
const scoreText = (n) => (100 * n).toFixed(1) + "%";
const link = (id) => "#leaderboard/changelog/" + id;
export function changelog(el, runs, cup) {
  if (!runs.length) {
    el.textContent = "No local training runs yet.";
    return;
  }
  const requested = location.hash.split("/")[2];
  const run = runs.find((r) => r.id === requested) ?? runs[0];
  const { base, reason } = comparison(run, runs);
  const c = run.config;
  const scores = new Map();
  if (cup?.ids)
    for (const r of standings(cup.names, cup.fixtures).rows)
      if (
        Object.values(cup.ids).filter((id) => id === cup.ids[r.name]).length ===
        1
      )
        scores.set(cup.ids[r.name], r.score);
  const old = el.querySelector("#changeSearch")?.value || "";
  const filter = el.querySelector("#changeGroup")?.value || "";
  const groups = [...new Set(runs.map((r) => group(r.config)))];
  el.innerHTML = `
 <div class="filters"><label>Search checkpoints<input type="search" id="changeSearch" placeholder="Variant, seed or run ID"></label><label>Experiment<select id="changeGroup"><option value="">All experiments</option></select></label><small id="changeCount"></small></div>
 <div class="changeLayout"><article id="changeList"></article>
 <article id="changeDetail"><div class="boardHead"><h2>${esc(label(run))} · ${run.id}</h2><a href="#training/${run.id}">Training →</a></div>
 <div class="changeBody">
 ${requested && run.id !== requested ? "<p>Requested run unavailable. Showing the latest run.</p>" : ""}
 <small>${esc(group(c))} · Seed ${esc(c.seed ?? "—")} · ${esc(c.architecture)}</small>
 <p class="changeDescription">${esc(note(run, runs))}</p>
 <div class="origin">Initialized from ${source(c) ? (runs.some((r) => r.id === source(c)) ? `<a href="${link(source(c))}">${esc(source(c))}</a>` : esc(source(c))) : "no recorded checkpoint"}${c.source_update ? " · update " + esc(c.source_update) : c.bc_epoch ? " · epoch " + esc(c.bc_epoch) : ""}</div>
 <details id="exports"><summary>Saved checkpoints</summary><div>Loading…</div></details>
 <div class="compareControls"><label>Compare settings with<select id="changeBase"><option value="">Choose a run</option></select></label><span id="baseReason"></span></div>
 <div id="changeDiff"></div>
 <details id="rawConfig"><summary>Full run config · ${Object.keys(c).length} fields</summary><pre>${esc(JSON.stringify(c, null, 2))}</pre></details>
 </div></article></div>`;
  const $ = (id) => el.querySelector("#" + id);
  const search = $("changeSearch"),
    select = $("changeGroup"),
    list = $("changeList"),
    pick = $("changeBase");
  for (const g of groups) select.add(new Option(g, g));
  if (
    !requested ||
    !el.dataset.selected ||
    el.dataset.selected === run.id ||
    el.dataset.fromList
  ) {
    search.value = old;
    select.value = filter;
  }
  el.dataset.selected = run.id;
  delete el.dataset.fromList;
  function render() {
    const terms = search.value.toLowerCase().trim().split(/\s+/);
    const items = runs.filter(
      (r) =>
        (!select.value || select.value === group(r.config)) &&
        terms.every((t) =>
          (full(r) + " " + group(r.config) + " " + r.config.architecture)
            .toLowerCase()
            .includes(t),
        ),
    );
    $("changeCount").textContent =
      items.length + " of " + runs.length + " runs";
    list.innerHTML =
      items
        .map(
          (r) =>
            `<a href="${link(r.id)}" ${r === run ? 'aria-current="true"' : ""}><strong>${esc(label(r))}</strong><span>Seed ${esc(r.config.seed ?? "—")}</span><div>${r.id} · ${r.ready ? "Exported" : "Pending"}</div></a>`,
        )
        .join("") || "<p>No matching runs.</p>";
    const active = list.querySelector("[aria-current]");
    if (active) list.scrollTop = active.offsetTop - list.clientHeight / 3;
  }
  search.oninput = select.onchange = render;
  list.onclick = (e) => {
    if (e.target.closest("a")) el.dataset.fromList = "1";
  };
  render();
  for (const r of runs) if (r !== run) pick.add(new Option(full(r), r.id));
  pick.value = base?.id ?? "";
  function compare() {
    const ref = runs.find((r) => r.id === pick.value);
    $("baseReason").textContent =
      pick.value === (base?.id ?? "") ? reason : "Manual comparison";
    const score = scores.get(run.id),
      against = scores.get(ref?.id),
      delta = (score - against) * 100;
    let html =
      score != null
        ? `<p><a href="#leaderboard/tournament/${cup.key}">${esc(cup.title)} ↗</a> ${scoreText(score)}${Number.isFinite(delta) ? ` · ${delta >= 0 ? "+" : ""}${delta.toFixed(1)} pp vs ${esc(label(ref))}` : ""}</p>`
        : "";
    if (ref) {
      const rows = diff(ref.config, c);
      const table = (items) =>
        `<table><thead><tr><th>Setting</th><th>Comparison</th><th>Selected run</th></tr></thead><tbody>${items.map((d) => `<tr><td>${esc(d.key)}</td><td>${esc(pretty(d.from, d.key, ref.config))}</td><td>${esc(pretty(d.to, d.key, c))}</td></tr>`).join("")}</tbody></table>`;
      const settings = rows.filter((d) => !d.metadata),
        meta = rows.filter((d) => d.metadata);
      html += settings.length
        ? table(settings)
        : "<p>No recorded training settings differ.</p>";
      if (meta.length)
        html += `<details><summary>Metadata changes · ${meta.length}</summary>${table(meta)}</details>`;
    } else if (c.comparison_run)
      html += "<p>Recorded comparison unavailable locally.</p>";
    $("changeDiff").innerHTML = html;
  }
  pick.onchange = compare;
  compare();
  const exports = $("exports");
  fetch("/api/lab/exports/" + run.id)
    .then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    })
    .then((files) => {
      exports.querySelector("summary").textContent =
        "Saved checkpoints · " + files.length;
      exports.querySelector("div").innerHTML = files.length
        ? `<p>All exports share this run’s config. Training opens the current model export.</p>` +
          files
            .map(
              (f) =>
                `<span>${esc(f.file)} · ${c.architecture === "MAPPO" ? "update" : "epoch"} ${esc(f.step ?? "—")}</span>`,
            )
            .join("")
        : "No exported weights yet.";
    })
    .catch(() => {
      exports.querySelector("div").textContent = "Checkpoint list unavailable.";
    });
}
