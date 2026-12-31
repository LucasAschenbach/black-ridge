import { pairs } from "./stats.js";
const pct = (v) => (100 * v).toFixed(1) + "%";
const pp = (v) => (v > 0 ? "+" : "") + (100 * v).toFixed(1);
const label = (n) =>
  n >= 1e6 ? +(n / 1e6).toFixed(1) + "M" : n.toLocaleString();

// Resample whole scenario seeds. Keep both sides, modes, and (for deltas)
// both checkpoints together. The same seeds recur throughout a run.
export function blocks(games, n, mode) {
  if (!n || !games?.length) return null;
  const paired = pairs(games, n, mode);
  if (!paired) return null;
  const seeds = new Map();
  for (const [key, value] of paired) {
    const seed = key.split("/")[1];
    seeds.set(seed, (seeds.get(seed) ?? 0) + value / (mode === "both" ? 2 : 1));
  }
  return seeds.size === n ? seeds : null;
}
export function interval(current, base) {
  if (
    !current ||
    current.size < 2 ||
    (base &&
      (base.size !== current.size ||
        [...current.keys()].some((k) => !base.has(k))))
  )
    return null;
  const values = [...current].map(([k, v]) => v - (base?.get(k) ?? 0));
  let state = 601;
  const sample = Array.from({ length: 2000 }, () => {
    let sum = 0;
    for (let j = 0; j < values.length; j++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      sum += values[Math.floor((state / 4294967296) * values.length)];
    }
    return sum / values.length;
  }).sort((a, b) => a - b);
  return [sample[50], sample[1949]];
}

export function strength(el, steps, c) {
  const tests = steps.filter((s) => Number.isFinite(s["eval/tdm_points"]));
  if (!tests.length) {
    if (c.eval_pairs)
      el.innerHTML =
        "<p>Playing strength will appear after the first fixed-opponent evaluation.</p>";
    return;
  }
  const baseline =
    c.strategic && !c.multimode && !c.comparison_sha
      ? "FiLM"
      : (c.comparison_variant ?? "Frozen parent");
  const foes = [
    ["baseline", baseline],
    [
      "novel",
      c.strategic ? baseline + " · held-out scenarios" : "Parent · unseen kits",
    ],
    ["static", "Parent · static control"],
    ["joint", "Parent · both changes"],
    [
      "initial",
      c.strategic
        ? "LSTM · imitation"
        : c.v3
          ? "Frozen v2"
          : c.warm_start
            ? "Frozen v1"
            : "Initial policy",
    ],
    [
      "eval",
      c.warm_start || c.strategic ? "Regular scripts" : "Behavior cloning",
    ],
  ].filter(([key]) =>
    tests.some((s) => Number.isFinite(s[key + "/hardpoint_points"])),
  );
  el.innerHTML = `<article class="strength"><div class="row"><h2>Playing strength</h2>
 <select aria-label="Fixed opponent"></select>
 <select aria-label="Benchmark mode"><option value="both">Both modes</option><option value="tdm">Team deathmatch</option><option value="hardpoint">Hardpoint</option></select></div>
 <div class="strengthBody"><div class="trajectory"></div><div class="readout"><small></small><strong></strong><div class="bounds"></div><div class="split"></div><label>Compare with <select aria-label="Reference checkpoint"></select></label><div class="difference"></div></div></div>
 <p></p></article>`;
  const [foe, mode, base] = el.querySelectorAll("select");
  if (c.strategic) {
    mode.options[0].text = "TDM + Hardpoint";
    mode.add(new Option("Elimination", "elimination"));
    if (c.multimode) {
      mode.add(new Option("Free-for-All", "ffa"));
      mode.add(new Option("Domination", "domination"));
    }
  }
  for (const [k, name] of foes) foe.add(new Option("vs " + name, k));
  const plot = el.querySelector(".trajectory");
  let selectedStep;
  function draw() {
    const key = foe.value,
      single = ["static", "joint"].includes(key);
    if (single && !mode.disabled) {
      mode.dataset.previous = mode.value;
      mode.value = "hardpoint";
    }
    if (!single && mode.disabled) mode.value = mode.dataset.previous;
    mode.disabled = single;
    mode.options[2].text = single ? "Static control" : "Hardpoint";
    const m = mode.value;
    const points = tests.flatMap((s) => {
      const tdm = s[key + "/tdm_points"],
        hp = s[key + "/hardpoint_points"];
      if ((!single && !Number.isFinite(tdm)) || !Number.isFinite(hp)) return [];
      const games = s.matches?.[key];
      const seeds = blocks(
        m === "both" && c.strategic
          ? games?.filter((g) => ["tdm", "hardpoint"].includes(g.mode))
          : games,
        c.eval_pairs,
        m,
      );
      return [
        {
          step: s.update,
          x: s["train/budget_used"] ?? s["train/decisions"] ?? s.update,
          tdm,
          hp,
          score: m === "both" ? (tdm + hp) / 2 : s[key + "/" + m + "_points"],
          elimination: s[key + "/elimination_points"],
          ffa: s[key + "/ffa_points"],
          dom: s[key + "/domination_points"],
          seeds,
          ci: interval(seeds),
        },
      ];
    });
    if (!points.length) return;
    const prior = base.value;
    base.replaceChildren(
      ...points.map((p) => new Option(label(p.x) + " · #" + p.step, p.step)),
    );
    if (points.some((p) => String(p.step) === prior)) base.value = prior;
    base.closest("label").hidden = points.length < 2;
    const min = points[0].x,
      max = points.at(-1).x;
    const x = (p) =>
      max === min ? 366 : 55 + (620 * (p.x - min)) / (max - min);
    const y = (v) => 207 - 184 * v;
    const stride = Math.ceil(points.length / 6);
    plot.innerHTML = `<svg viewBox="-32 0 794 287" role="img" aria-label="Checkpoint scores by learner decisions">
 ${[0, 0.25, 0.5, 0.75, 1].map((f) => `<text x="44" y="${y(f) + 5}" text-anchor="end">${f * 100}%</text><path d="M55 ${y(f)}H675" stroke="${f === 0.5 ? "#afbfca" : "#30404a"}" stroke-dasharray="${f === 0.5 ? "5 4" : "none"}"/>`).join("")}
 <polyline points="${points.map((p) => x(p) + "," + y(p.score)).join(" ")}" fill="none" stroke="#61d5f1" stroke-width="2.5"/>
 ${points
   .map(
     (
       p,
       i,
     ) => `${p.ci ? `<path stroke="#61d5f1" stroke-opacity=".65" d="M${x(p)} ${y(p.ci[0])}V${y(p.ci[1])}m-5 0h10 M${x(p) - 5} ${y(p.ci[0])}h10"/>` : ""}
 <circle cx="${x(p)}" cy="${y(p.score)}" r="5" fill="#61d5f1" stroke="#151e24"/>
 ${i === points.length - 1 || (!(i % stride) && x(points.at(-1)) - x(p) > 98) ? `<text x="${x(p)}" y="239" text-anchor="middle">${label(p.x)}</text>` : ""}`,
   )
   .join("")}
 <text x="365" y="275" text-anchor="middle">Learner decisions</text></svg>`;
    const svg = plot.querySelector("svg"),
      dots = [...svg.querySelectorAll("circle")];
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Inspected checkpoint");
    points.forEach((p) =>
      select.add(new Option(label(p.x) + " decisions · #" + p.step, p.step)),
    );
    el.querySelector("small").replaceChildren(select);
    let active;
    function show(i) {
      if (active != null) dots[active].setAttribute("fill", "#61d5f1");
      active = select.selectedIndex = i;
      selectedStep = points[i].step;
      dots[i].setAttribute("fill", "#ffac52");
      const p = points[i],
        ref = points[base.selectedIndex];
      el.querySelector("strong").textContent = pct(p.score);
      el.querySelector(".bounds").textContent = p.ci
        ? "95% interval " + p.ci.map(pct).join(" – ")
        : "";
      el.querySelector(".split").textContent = single
        ? "Static zone · kills and control"
        : "TDM " +
          pct(p.tdm) +
          " · HP " +
          pct(p.hp) +
          (c.strategic ? " · Elimination " + pct(p.elimination) : "") +
          (c.multimode
            ? " · FFA " + pct(p.ffa) + " · Domination " + pct(p.dom)
            : "");
      const range = p.seeds && ref.seeds ? interval(p.seeds, ref.seeds) : null;
      el.querySelector(".difference").textContent =
        points.length === 1
          ? ""
          : ref === p
            ? "Same checkpoint"
            : pp(p.score - ref.score) +
              " pp" +
              (range ? " · 95% interval " + range.map(pp).join(" to ") : "");
    }
    base.onchange = () => show(active);
    select.onchange = () => show(select.selectedIndex);
    svg.onpointermove = svg.onpointerdown = (e) => {
      const b = svg.getBoundingClientRect(),
        at = ((e.clientX - b.left) * 794) / b.width - 32;
      const nearest = points.reduce(
        (best, p, i) =>
          Math.abs(x(p) - at) < Math.abs(x(points[best]) - at) ? i : best,
        0,
      );
      if (nearest !== active) show(nearest);
    };
    el.querySelector("p").textContent =
      (c.eval_pairs
        ? c.eval_pairs * (m === "both" ? 4 : 2) + " games per checkpoint. "
        : "") +
      (m === "ffa"
        ? "Mean placement against rival seats. Ties count half. "
        : "Draws count half. ") +
      (points.some((p) => p.ci)
        ? "Whiskers resample whole seeds, keeping swapped sides together. Differences use matched seeds and are in percentage points. "
        : "") +
      "Only dots are measured.";
    const selected = points.findIndex((p) => p.step === selectedStep);
    show(selected < 0 ? points.length - 1 : selected);
  }
  foe.onchange = mode.onchange = draw;
  draw();
}
