const series = [
  [
    "ppo/anchor_kl",
    "Drift from starting policy",
    "KL divergence · nats",
    "#61d5f1",
  ],
  ["critic/loss", "Value prediction error", "Critic loss", "#ffac52"],
  ["ppo/kl", "Policy update size", "Approximate KL · nats", "#61d5f1"],
  ["ppo/clip_fraction", "Clipped samples", "Share of decisions", "#ffac52"],
  ["ppo/key_entropy", "Action entropy", "Key distribution · nats", "#61d5f1"],
  [
    "train/decisions_sec",
    "Training throughput",
    "Decisions per second",
    "#ffac52",
  ],
];
const short = (n) =>
  n >= 1e6
    ? +(n / 1e6).toFixed(2) + "M"
    : n >= 1000
      ? +(n / 1000).toFixed(1) + "k"
      : String(+n.toPrecision(3));
const format = (v, key) =>
  !Number.isFinite(v)
    ? "—"
    : key === "ppo/clip_fraction"
      ? (100 * v).toFixed(1) + "%"
      : short(v);
const decisions = (r) =>
  r["train/budget_used"] ?? r["train/decisions"] ?? r.update;
function chart(rows, [key, title, unit, color], windowSize) {
  const xMax = decisions(rows.at(-1)) || 1;
  const vals = rows.map((r) => r[key]);
  if (!vals.some(Number.isFinite)) return "";
  const high = Math.max(1e-8, ...vals.filter(Number.isFinite));
  const low = Math.min(0, ...vals.filter(Number.isFinite));
  const x = (r) => 62 + (448 * decisions(r)) / xMax;
  const y = (v) => 144 - (124 * (v - low)) / (high - low);
  let sum = 0,
    count = 0;
  const smooth = vals.map((v, i) => {
    if (Number.isFinite(v)) {
      sum += v;
      count++;
    }
    const drop = vals[i - windowSize];
    if (Number.isFinite(drop)) {
      sum -= drop;
      count--;
    }
    return count ? sum / count : NaN;
  });
  const line = (values) =>
    values
      .map((v, i) =>
        Number.isFinite(v)
          ? (Number.isFinite(values[i - 1]) ? "L" : "M") +
            x(rows[i]).toFixed(2) +
            " " +
            y(v).toFixed(2)
          : "",
      )
      .join("");
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return `<article data-metric="${key}"><div class="row"><div><h2>${title}</h2><span>${unit}</span></div><strong style="color:${color}"></strong></div>
 <svg class="plot" viewBox="0 0 540 190" role="img" aria-label="${title} by learner decisions">
 ${ticks
   .map(
     (
       f,
     ) => `<path d="M62 ${144 - 124 * f}H510 M${62 + 448 * f} 20V144" stroke="#30414b"/>
 <text x="54" y="${148 - 124 * f}" text-anchor="end">${format(low + (high - low) * f, key)}</text>
 <text x="${62 + 448 * f}" y="163" text-anchor="middle">${short(f * xMax)}</text>`,
   )
   .join("")}
 <text x="286" y="185" text-anchor="middle">Learner decisions</text>
 <path d="${line(vals)}" fill="none" stroke="${color}" opacity=".24"/>
 <path d="${line(smooth)}" fill="none" stroke="${color}" stroke-width="2"/>
 <line y1="20" y2="144" stroke="#b7cbd4" stroke-dasharray="3 4"/>
 <circle r="4" fill="${color}" stroke="#0d1317"/></svg></article>`;
}
export function curves(el, steps) {
  const container = el.querySelector(".charts");
  function draw() {
    const size = +el.querySelector("#smoothing").value;
    container.innerHTML = series.map((s) => chart(steps, s, size)).join("");
    const graphs = [...container.querySelectorAll("article")];
    const max = decisions(steps.at(-1)) || 1;
    function cursor(i) {
      const row = steps[i];
      el.querySelector("#cursor").textContent =
        "Update " +
        row.update.toLocaleString() +
        " · " +
        decisions(row).toLocaleString() +
        " decisions";
      for (const g of graphs) {
        const key = g.dataset.metric;
        g.querySelector("strong").textContent = format(row[key], key);
        const x = 62 + (448 * decisions(row)) / max;
        const line = g.querySelector("line");
        line.setAttribute("x1", x);
        line.setAttribute("x2", x);
        const dot = g.querySelector("circle");
        dot.setAttribute("cx", x);
        const [lo, hi] = g.range;
        dot.setAttribute("cy", 144 - (124 * (row[key] - lo)) / (hi - lo));
        dot.style.display = Number.isFinite(row[key]) ? "" : "none";
      }
    }
    for (const g of graphs) {
      const values = steps
        .map((s) => s[g.dataset.metric])
        .filter(Number.isFinite);
      g.range = [Math.min(0, ...values), Math.max(1e-8, ...values)];
      const svg = g.querySelector("svg");
      svg.onpointermove = (e) => {
        const b = svg.getBoundingClientRect();
        const target =
          ((((e.clientX - b.left) * 540) / b.width - 62) * max) / 448;
        let l = 0,
          r = steps.length - 1;
        while (l < r) {
          const mid = (l + r) >> 1;
          if (decisions(steps[mid]) < target) l = mid + 1;
          else r = mid;
        }
        cursor(
          l > 0 &&
            target - decisions(steps[l - 1]) < decisions(steps[l]) - target
            ? l - 1
            : l,
        );
      };
      svg.onpointerleave = () => cursor(steps.length - 1);
    }
    cursor(steps.length - 1);
  }
  el.querySelector("#smoothing").onchange = draw;
  draw();
}
