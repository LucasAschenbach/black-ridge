import { strength } from "./strength.js";
import { changeNote } from "./changelog.js";
import { curves } from "./curves.js";
import { inspectClip } from "./clip.js";
const $ = (id) => document.getElementById(id);
const tile = (k, v) =>
  '<div class="tile"><small>' + k + "</small><strong>" + v + "</strong></div>";
const table = (head, rows) =>
  "<table><thead><tr>" +
  head.map((x) => "<th>" + x + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows
    .map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>")
    .join("") +
  "</tbody></table>";
const mean = (a, k) => a.reduce((s, r) => s + r[k], 0) / a.length;
const pct = (n) => Math.round(100 * n) + "%";
const escape = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function mechanics(run, tests, foes) {
  const human = run.config.calibration?.human;
  if (!human) return "";
  const latest = tests.at(-1);
  const columns = [["Recordings", (k) => human[k]]];
  if (latest)
    for (const [key, name] of Object.entries(foes))
      columns.push(["vs " + name, (k) => latest["mechanics_" + key + "/" + k]]);
  const value = (get, key, unit = "") => {
    const n = get(key);
    return Number.isFinite(n)
      ? unit === "%"
        ? pct(n)
        : +n.toFixed(1) + unit
      : "—";
  };
  const observations = [
    ["Fresh contacts", "contacts"],
    ["Trigger within 1 s", "trigger_count"],
    ["Median time to trigger", "trigger_ms", " ms"],
    ["Initial yaw error", "preaim_deg", "°"],
    ["Time to turn halfway", "half_turn_ms", " ms"],
    ["Tracking yaw error", "tracking_yaw_deg", "°"],
    ["Turned toward hit / trials", "hit_turns", "", "hit_trials"],
    ["Time to turn 15° after hit", "hit_turn_ms", " ms"],
    ["Turn speed · p95", "active_speed_p95", "°/s"],
    ["Turn ≥45° in 500 ms", "yaw_45_in_500ms", "%"],
    ["First shot · under 10°", "near_first_accuracy", "%", "near_first_shots"],
    [
      "First shot · 10° or more",
      "wide_first_accuracy",
      "%",
      "wide_first_shots",
    ],
  ];
  return (
    '<div class="panel"><h2>Human mechanics</h2><p>' +
    (latest
      ? "Update " + latest.update + " across all modes."
      : "Bot measurements arrive at the first full evaluation.") +
    ' Timings start at camera contact or impact and include only responses inside the measurement window. First-shot rates show shot counts in parentheses. A dash means no estimate.</p><div style="overflow:auto">' +
    table(
      ["Measure", ...columns.map(([label]) => label)],
      observations.map(([label, key, unit, count]) => [
        label,
        ...columns.map(([, get]) => {
          const text = value(get, key, unit);
          if (!count || get(count) == null || text === "—") return text;
          return (
            text + (unit === "%" ? " (" + get(count) + ")" : " / " + get(count))
          );
        }),
      ]),
    ) +
    "</div></div>"
  );
}
function benchmark(run) {
  const tests = run.history.filter((x) => "eval/tdm_points" in x);
  const v2 = !!run.config.warm_start;
  if (!tests.length && !run.config.strategic)
    return run.config.eval_pairs
      ? "<p>Fixed-opponent evaluation is pending. You can run local trials below.</p>"
      : "";
  if (run.config.strategic) {
    const modes = ["hardpoint", "tdm", "elimination"];
    if (run.config.multimode) modes.push("ffa", "domination");
    const reference =
      run.config.multimode || run.config.comparison_sha
        ? escape(run.config.comparison_variant)
        : "FiLM";
    const foes = {
      baseline: reference,
      novel: reference + " · held-out",
      initial: "LSTM · imitation",
      eval: "Scripted",
    };
    return (
      '<div class="panel"><h2>Playing strength by mode</h2><p>' +
      run.config.eval_pairs +
      " paired seeds per mode. Sides swap and draws earn half a point." +
      (run.config.multimode
        ? " FFA scores compare individual placements across rival policies."
        : "") +
      "</p>" +
      table(
        [
          "Update",
          "Opponent",
          "Hardpoint",
          "TDM",
          "Elimination",
          ...(run.config.multimode ? ["FFA", "Domination"] : []),
        ],
        tests.flatMap((r) =>
          Object.entries(foes).map(([key, label]) => [
            r.update,
            label,
            ...modes.map((m) => pct(r[key + "/" + m + "_points"])),
          ]),
        ),
      ) +
      "</div>" +
      mechanics(run, tests, foes) +
      '<div class="panel"><h2>Responses across checkpoints</h2><p>Base pass measures ignored visible enemies. Route change compares the same start with and without two prior deaths in one lane. Clearance and forward progress show the difference in metres after three seconds.</p><div style="overflow:auto">' +
      table(
        [
          "Update",
          "Mode",
          "Base pass",
          "Field pass",
          "Oriented",
          "Found shooter",
          "Route changed ≥1 m",
          "Clearance Δ",
          "Progress Δ",
        ],
        run.history
          .filter((r) => "encounter/tdm_route_changed" in r)
          .flatMap((r) =>
            modes.slice(0, 2).map((m) => {
              const get = (k) => r["encounter/" + m + "_" + k];
              return [
                r.update,
                m === "tdm" ? "TDM" : "HP",
                ...[
                  "base_ignored",
                  "field_ignored",
                  "shot_turned",
                  "shot_saw",
                  "route_changed",
                ].map((k) => pct(get(k))),
                get("route_clearance").toFixed(2),
                get("route_progress").toFixed(2),
              ];
            }),
          ),
      ) +
      "</div></div>"
    );
  }
  const r = tests.at(-1),
    ref =
      r["baseline/tdm_points"] != null
        ? "baseline"
        : r["initial/tdm_points"] != null
          ? "initial"
          : "eval";
  const foe =
    ref === "baseline"
      ? escape(run.config.comparison_variant)
      : ref === "initial"
        ? run.config.v3
          ? "v2"
          : v2
            ? "v1"
            : "step 0"
        : "BC";
  return (
    '<div class="stats">' +
    ["tdm", "hardpoint"]
      .map(
        (m) =>
          tile(m + " vs " + foe, pct(r[ref + "/" + m + "_points"])) +
          tile(m + " margin", r[ref + "/" + m + "_margin"].toFixed(2)),
      )
      .join("") +
    "</div>" +
    (tests.length
      ? '<div class="panel"><h2>4v4 benchmark · latest evaluation at update ' +
        r.update +
        "</h2><p>" +
        run.config.eval_pairs +
        " seed pairs per mode, sides swapped. Draws count as half a win. " +
        (v2
          ? "Each match lasts up to " + run.config.eval_duration + " seconds."
          : "Step 0 uses imitation weights with the new action sampler.") +
        "</p>" +
        table(
          [
            "Update",
            "Opponent",
            "TDM points",
            "TDM margin",
            "Hardpoint points",
            "Hardpoint margin",
          ],
          tests.flatMap((r) =>
            ["baseline", "initial", "eval"]
              .filter((k) => k + "/tdm_points" in r)
              .map((k) => [
                r.update,
                k === "baseline"
                  ? escape(run.config.comparison_variant) +
                    " · " +
                    run.config.fork_step
                  : v2
                    ? k === "eval"
                      ? "Regular scripts"
                      : (run.config.v3 ? "RL v2 · " : "RL v1 · ") +
                        run.config.source_update
                    : k === "eval"
                      ? "Original BC"
                      : "Step 0",
                ...["tdm", "hardpoint"].flatMap((m) => [
                  pct(r[k + "/" + m + "_points"]),
                  r[k + "/" + m + "_margin"].toFixed(2),
                ]),
              ]),
          ),
        ) +
        "</div>"
      : "") +
    (v2 && tests.length
      ? '<div class="panel"><h2>Hardpoint vs. regular scripts · update ' +
        tests.at(-1).update +
        "</h2>" +
        table(
          ["Point", "Scored", "Conceded", "Reached", "First entry"],
          [
            "Crane Lane",
            "Freight Hall",
            "Turbine Hall",
            "West Transfer",
            "Spillway",
          ].map((name, i) => {
            const metric = (k) => tests.at(-1)["eval/zone_" + i + "_" + k];
            return [
              name,
              metric("score")?.toFixed(1) ?? "—",
              metric("conceded")?.toFixed(1) ?? "—",
              metric("entered") == null ? "—" : pct(metric("entered")),
              metric("arrival_s") == null
                ? "—"
                : metric("arrival_s").toFixed(1) + " s",
            ];
          }),
        ) +
        "</div>"
      : "") +
    ""
  );
}
function encounters(run, index) {
  if (!run.encounters)
    return run.config.feedback
      ? '<div class="panel"><h2>Opponent encounters</h2><p>No encounter report yet.</p></div>'
      : "";
  const peers = [
    run,
    ...index.runs.filter((r) => r.id !== run.id && r.encounters),
  ];
  const rows = peers.flatMap((r) =>
    ["hardpoint", "tdm"].map((mode) => {
      const { epoch, stats } = r.encounters;
      const label = escape(r.config.variant || r.id) + " · " + epoch;
      const link = '<a href="#evaluation/' + r.id + '">' + label + "</a>";
      const get = (k) => stats["encounter/" + mode + "_" + k];
      return {
        lead: [
          r === run ? "<strong>" + label + "</strong>" : link,
          mode === "tdm" ? "TDM" : "HP",
        ],
        get,
      };
    }),
  );
  function panel(title, description, head, fields) {
    return (
      '<div class="panel"><h2>' +
      title +
      "</h2><p>" +
      description +
      '</p><div style="overflow:auto">' +
      table(
        ["Checkpoint", "Mode", "Trials", ...head],
        rows.map(({ lead, get }) => [
          ...lead,
          get(fields[0].split("_")[0] + "_n"),
          ...fields.map((k) => pct(get(k))),
        ]),
      ) +
      "</div></div>"
    );
  }
  return (
    panel(
      "Visible opponents",
      "A pass means walking past a nearby opponent without aiming at them, shooting toward them or hitting them within two seconds. Lower is better. Base and midfield use the same seeds and approach angles.",
      [
        "Base pass",
        "Field pass",
        "Base hit",
        "Field hit",
        "Base aimed",
        "Field aimed",
      ],
      [
        "base_ignored",
        "field_ignored",
        "base_hit",
        "field_hit",
        "base_aligned",
        "field_aligned",
      ],
    ) +
    panel(
      "Response to damage",
      "A flank shot after 2.75–4 seconds of play is paired with the same sound without damage. Over the next second we measure an extra 15° toward the shooter, a path change of at least 0.5 m, ducking and reaching cover. A path change alone may be ineffective.",
      [
        "Oriented",
        "Path changed",
        "Ducked",
        "Cover",
        "Saw after hit",
        "Saw after miss",
        "Hit back",
      ],
      [
        "shot_turned",
        "shot_shifted",
        "shot_low",
        "shot_cover",
        "shot_saw",
        "shot_sawMiss",
        "shot_returned",
      ],
    )
  );
}
function robustness(run, index) {
  if (run.config.feedback) return "";
  const read = (r) =>
    r.last?.["robust/tdm_points"] != null ? r.last : r.diagnostic;
  const scores = read(run);
  if (!scores)
    return run.config.robust
      ? '<div class="panel"><h2>Robustness</h2><p>Rear attacks, silent controls, opening routes and held-out opponents are evaluated at the end of training.</p></div>'
      : "";
  const rows = [];
  for (const r of [
    run,
    ...index.runs.filter(
      (r) => r.id !== run.id && read(r) && read(r).bank === scores.bank,
    ),
  ]) {
    const s = read(r);
    for (const mode of ["tdm", "hardpoint"]) {
      const get = (k) => s["robust/" + mode + "_" + k];
      rows.push([
        '<a href="#evaluation/' +
          r.id +
          '">' +
          escape(r.config.variant || r.id) +
          "</a>",
        mode === "tdm" ? "TDM" : "HP",
        pct(get("rear_sight")),
        pct(get("diagonal_sight")),
        pct(get("walk_sight")),
        ...["cover_10", "cover_20"].map((k) =>
          get(k) == null ? "—" : pct(get(k)),
        ),
        Math.round(get("rear_ms")),
        pct(get("rear_survival")),
        pct(get("silent_turn")),
        get("route_m").toFixed(1),
        get("breaches").toFixed(1),
        get("unseen").toFixed(1),
        pct(get("points")),
      ]);
    }
  }
  return (
    '<div class="panel"><h2>Robustness · ' +
    escape(scores.bank) +
    '</h2><p>First three columns after mode show detection within 2 s. Cover measures how often a stationary bot still has the target in view within 10° horizontally on reappearance. Rear turn time charges missed responses 2,000 ms. Silent measures turns beyond 90° without a cue. Compare both against survival after a second shot.</p><div style="overflow:auto">' +
    table(
      [
        "Model",
        "Mode",
        "Rear",
        "Diagonal",
        "Steps",
        "Cover ½s",
        "Cover 1s",
        "Turn ms",
        "Survive",
        "Silent",
        "Route m",
        "Entries",
        "Unseen",
        "Points",
      ],
      rows,
    ) +
    "</div><p>Route spread averages same-seat median separation after 3 s. Entries and unseen entries are per game against a held-out opponent. Points count draws as half. " +
    Number(scores["robust/trials"]) +
    " seeds per drill and mode, " +
    Number(scores["robust/trials"]) / 2 +
    " side-swapped match pairs per mode.</p></div>"
  );
}
function evaluation(rows, model, index, run) {
  const el = $("evaluation");
  if (!model) {
    el.textContent = run
      ? "Evaluation will be available after the first policy export."
      : "Train a model first.";
    return;
  }
  const recurrent = model.architecture === "LSTM" ? "LSTM" : "GRU";
  const matches = rows.filter(
    (r) => r.scenario === "match" && r.kind === recurrent,
  );
  const groups = [
    ...new Set(rows.map((r) => (r.scenario === "match" ? r.mode : r.scenario))),
  ];
  el.innerHTML =
    encounters(run, index) +
    robustness(run, index) +
    benchmark(run) +
    '<div class="panel"><div class="row"><h2>Policy vs. scripted baseline</h2><button id="runEval">Run 42 trials</button></div><p>Seat 0 changes controller. Three paired seeds per scenario. Full matches run for 60 seconds, drills for 12 seconds. Each row shows a mean.</p></div>' +
    (matches.length
      ? '<div class="stats">' +
        tile("Policy kills", mean(matches, "kills").toFixed(1)) +
        tile("Damage", Math.round(mean(matches, "damage"))) +
        tile("Shot accuracy", pct(mean(matches, "accuracy"))) +
        tile(
          "Point time",
          mean(
            matches.filter((r) => r.mode === "hardpoint"),
            "held",
          ).toFixed(1) + " s",
        ) +
        '</div><div class="panel">' +
        table(
          [
            "Scenario",
            "Controller",
            "Kills",
            "Deaths",
            "Damage",
            "Held (s)",
            "Distance (m)",
            "Cells",
            "Stall (s)",
            "Yaw / step",
          ],
          groups.flatMap((g) =>
            [recurrent, "Scripted"].map((kind) => {
              const a = rows.filter(
                (r) =>
                  (r.scenario === "match" ? r.mode : r.scenario) === g &&
                  r.kind === kind,
              );
              return [
                g,
                kind === recurrent ? "<u>" + recurrent + "</u>" : kind,
                ...[
                  "kills",
                  "deaths",
                  "damage",
                  "held",
                  "distance",
                  "cells",
                  "maxStall",
                  "yawDegrees",
                ].map((k) => mean(a, k).toFixed(1)),
              ];
            }),
          ),
        ) +
        "</div>"
      : "");
  if (matches.length && index.runs.some((r) => r.evaluation?.length)) {
    const board = index.runs.filter((r) => r.evaluation?.length);
    el.insertAdjacentHTML(
      "beforeend",
      '<div class="panel"><h2>Checkpoint comparison</h2><p>Same full-match seeds and scripted opponents. Human yaw is measured from each run’s held-out controls.</p>' +
        table(
          [
            "Run",
            "Kills",
            "Deaths",
            "Damage",
            "Point time",
            "Fire rate",
            "Yaw / step",
            "Human yaw / step",
          ],
          board.map((r) => {
            const game = r.evaluation.filter(
              (v) => v.kind !== "Scripted" && v.scenario === "match",
            );
            const test = r.last?.best_epoch ? r.last : null;
            return [
              r === run ? "<u>" + r.id + "</u>" : r.id,
              ...["kills", "deaths", "damage"].map((k) =>
                mean(game, k).toFixed(1),
              ),
              mean(
                game.filter((x) => x.mode === "hardpoint"),
                "held",
              ).toFixed(1) + " s",
              pct(mean(game, "fireRate")),
              mean(game, "yawDegrees").toFixed(2) + "°",
              test ? test["test/human_yaw_deg"].toFixed(2) + "°" : "—",
            ];
          }),
        ) +
        "</div>",
    );
  }
  $("runEval").onclick = () => {
    const w = new Worker(new URL("./benchmark.js", import.meta.url), {
      type: "module",
    });
    const b = $("runEval");
    b.disabled = true;
    w.onmessage = ({ data }) => {
      if (data.rows) {
        w.terminate();
        if (b.isConnected) evaluation(data.rows, model, index, run);
      } else b.textContent = data.done + " / " + data.total;
    };
    w.onerror = () => {
      b.textContent = "Retry";
      b.disabled = false;
      w.terminate();
    };
    w.postMessage(model);
  };
}
function dataset(d, model) {
  if (!d) {
    $("dataset").textContent = "Run npm run bots:data to prepare a dataset.";
    return;
  }
  const records = [...d.records].sort((a, b) => b.created - a.created);
  $("dataset").innerHTML =
    '<div class="stats">' +
    tile("Replays", records.length) +
    tile("Player time", (d.seconds / 3600).toFixed(2) + " h") +
    tile("Late starts", d.late) +
    tile(
      "Rejected",
      Object.values(d.rejected).reduce((a, b) => a + b, 0),
    ) +
    '</div><div class="panel"><div class="row"><h2>Current dataset · ' +
    d.id +
    "</h2><span>" +
    Object.entries(d.counts)
      .map(([k, v]) => k + " " + v.toLocaleString())
      .join(" &nbsp; / &nbsp; ") +
    '</span></div><p>Late indicates a shared capture starting more than two seconds into a round. Clips with fewer than 20 aligned samples are excluded.</p><select id="filter"><option value="">All modes</option><option>elimination</option><option>tdm</option><option>hardpoint</option></select> <select id="split"><option value="">All splits</option><option>train</option><option>val</option><option>test</option></select><div id="clip" hidden></div><div id="files"></div></div>';
  function update() {
    $("files").innerHTML = table(
      [
        "Started locally",
        "Mode",
        "Group",
        "Player time",
        "Start tick",
        "End",
        "Samples",
        "Split",
        "",
      ],
      records
        .filter(
          (r) =>
            (!$("filter").value || r.mode === $("filter").value) &&
            (!$("split").value || r.split === $("split").value),
        )
        .map((r) => [
          new Date(r.created).toLocaleString(),
          escape(r.mode),
          r.group.slice(0, 8),
          Math.round(r.secs) + " s",
          r.late ? "<u>" + r.first + "</u>" : r.first,
          escape(r.end),
          r.samples,
          r.usable ? r.split : "Excluded",
          r.usable ? '<button data-clip="' + r.id + '">Inspect</button>' : "",
        ]),
    );
  }
  $("files").onclick = (e) => {
    if (e.target.dataset.clip)
      inspectClip($("clip"), e.target.dataset.clip, model);
  };
  $("filter").onchange = $("split").onchange = update;
  update();
}
function training(run, model, index) {
  const el = $("training");
  const h = run?.history.filter((r) => r.epoch) ?? [];
  const test = run?.history.find((r) => r.best_epoch);

  el.innerHTML = "";
  if (!run) return;
  const c = run.config;
  const steps = run.history.filter((r) => r.update);
  const last = steps.at(-1);
  const used = last?.["train/budget_used"] ?? last?.["train/decisions"] ?? 0;
  const epoch = h.at(-1)?.epoch ?? c.start_epoch ?? 0;
  const stopped = test && epoch < c.epochs && c.patience;
  const progress = c.budget
    ? used / c.budget
    : last
      ? last.update / c.updates
      : epoch / c.epochs;
  const config = [
    ["Architecture", c.strategic ? "LSTM · MAPPO" : c.architecture],
    ["Seed", c.seed],
    ["Hidden units", c.hidden],
    ["Learning rate", c.learning_rate],
    ["Sequence", c.sequence ?? c.sequence_length],
    ["Horizon", c.horizon],
    ["Arenas", c.envs],
    ["PPO epochs", last ? c.epochs : null],
    ["Dataset", c.dataset],
  ].filter(([, v]) => v != null);
  el.innerHTML = `<article class="runSummary"><div class="row"><h2>${escape(c.variant ?? c.architecture)} · ${run.id}</h2>
 ${run.link?.startsWith("https://") ? `<a href="${escape(run.link)}" target="_blank" rel="noopener">Open W&B ↗</a>` : ""}</div>
 ${changeNote(run, index.runs)}
 <div class="params">${config.map(([k, v]) => `<div><small>${k}</small><div>${escape(v)}</div></div>`).join("")}</div>
 ${Number.isFinite(progress) ? `<div class="row"><progress max="1" value="${progress}"></progress><span>${c.budget ? used.toLocaleString() + " / " + c.budget.toLocaleString() + " decisions" : last ? "Update " + last.update : (stopped ? "Early stop at epoch " : "Epoch ") + epoch + " of " + c.epochs} · ${pct(progress)}</span></div>` : ""}</article>`;
  if (c.architecture === "MAPPO") {
    if (!last) {
      el.innerHTML += "<p>Waiting for the first update.</p>";
      return;
    }
    const result = steps.findLast((x) => "eval/tdm_points" in x);
    el.innerHTML +=
      '<div id="strength"></div><div class="stats">' +
      tile("Exported update", model?.epoch?.toLocaleString() ?? "Pending") +
      tile("Matches", last["league/games"]) +
      tile("Frozen policies", last["league/size"]) +
      tile(
        "Decisions / s",
        Math.round(last["train/decisions_sec"]).toLocaleString(),
      ) +
      "</div>" +
      `<div class="row trace"><h2>Training diagnostics</h2><span id="cursor"></span><select id="smoothing" aria-label="Trailing average"><option value="1">Raw updates</option><option value="10">10 updates</option><option value="25" selected>25 updates</option><option value="100">100 updates</option></select></div>
 <p>Bright lines show the trailing average. Hover to inspect a raw update across all charts. <a href="#evaluation/${run.id}">${result ? "View benchmark · update " + result.update : c.eval_pairs ? "Benchmark pending" : "No scheduled benchmark"} →</a></p><div class="charts"></div>` +
      '<details class="panel"><summary>Last 100 updates</summary>' +
      table(
        ["Update", "Policy KL", "Anchor KL", "Clipped", "Critic loss"],
        steps
          .slice(-100)
          .reverse()
          .map((r) => [
            r.update,
            ...[
              "ppo/kl",
              "ppo/anchor_kl",
              "ppo/clip_fraction",
              "critic/loss",
            ].map((k) => r[k]?.toFixed(4) ?? "—"),
          ]),
      ) +
      "</details>";
    strength(el.querySelector("#strength"), steps, c);
    curves(el, steps);
    return;
  }
  if (!h.length) return;
  if (test)
    el.innerHTML +=
      '<div class="stats">' +
      tile("Best epoch", test.best_epoch) +
      tile("Movement F1", test["test/movement_f1"].toFixed(3)) +
      tile("Fire F1", test["test/fire_f1"].toFixed(3)) +
      tile("Yaw error", test["test/yaw_mae_deg"].toFixed(2) + "°") +
      tile("Human fire rate", pct(test["test/human_fire_rate"])) +
      "</div>";
  const values = h.flatMap((r) => [r["val/loss"], r["train/loss"]]);
  const lo = Math.min(...values) - 0.005,
    hi = Math.max(...values) + 0.005;
  const line = (k, color) =>
    '<polyline fill="none" stroke="' +
    color +
    '" stroke-width="3" points="' +
    h
      .map((r, i) =>
        [
          5 + (990 * i) / Math.max(1, h.length - 1),
          185 - (170 * (r[k] - lo)) / (hi - lo),
        ].join(","),
      )
      .join(" ") +
    '"/>';
  el.innerHTML +=
    '<div class="panel"><div class="row"><h2>Loss by epoch</h2><span><b>Training</b> &nbsp; <u>Validation</u></span></div><svg class="plot" viewBox="0 0 1000 200" preserveAspectRatio="none">' +
    line("train/loss", "#61d5f1") +
    line("val/loss", "#ffac52") +
    "</svg>" +
    table(
      [
        "Epoch",
        "Train loss",
        "Validation loss",
        "Movement F1",
        "Fire F1",
        "Samples / s",
      ],
      h.map((r) => [
        r.epoch,
        ...["train/loss", "val/loss", "val/movement_f1", "val/fire_f1"].map(
          (k) => r[k].toFixed(4),
        ),
        Math.round(r["train/samples_per_sec"]),
      ]),
    ) +
    "</div>";
}
export function views(index, run, model) {
  evaluation(run?.evaluation ?? [], model, index, run);
  dataset(index.dataset, model);
  training(run, model, index);
}
