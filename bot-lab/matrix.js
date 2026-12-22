import { standings } from "./tournament.js";
const pct = (x) => (x * 100).toFixed(1) + "%";
const shade = (x) =>
  `background:rgba(${x >= 0.5 ? "43,172,198" : "204,114,50"},${Math.abs(x - 0.5) * 1.25})`;
const interval = (r) =>
  r.error == null
    ? "—"
    : pct(Math.max(0, r.score - r.error)) +
      " – " +
      pct(Math.min(1, r.score + r.error));
let mode = "both";
let original = false;
export function matrix(el, data) {
  if (!data) {
    el.textContent = "No local tournament yet.";
    return;
  }
  const { status } = data;
  const extended = !data.custom && data.names.length > 14;
  const prior = extended && original;
  const names = prior ? data.names.slice(0, -1) : data.names;
  const fixtures = prior
    ? data.fixtures.filter((f) => names.includes(f.a) && names.includes(f.b))
    : data.fixtures;
  const count = (names.length * (names.length - 1)) / 2;
  const newTotal = 80 * (data.names.length - 1);
  const added = status.done - (status.total - newTotal);
  if (data.names.some((k) => !/^\w+$/.test(k))) throw Error("Invalid roster");
  const { passes, rows } = standings(names, fixtures, mode);
  const seconds =
    (status.elapsed * (status.total - status.done)) /
    (status.done - status.previous);
  const eta =
    status.done === status.total
      ? "Complete"
      : Date.now() - status.updated > 180000
        ? "No recent results"
        : Number.isFinite(seconds)
          ? `Estimated finish ${new Date(status.updated + 1000 * seconds).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
          : "Measuring speed";
  el.innerHTML = `<div class="progress"><strong>${status.done.toLocaleString()} / ${status.total.toLocaleString()} games</strong><progress value="${status.done}" max="${status.total}"></progress><span>${eta}</span><span>Updated ${new Date(status.updated).toLocaleTimeString()}</span></div>
 ${extended ? `<div class="row"><span>${data.names.at(-1)} · ${added.toLocaleString()} / ${newTotal.toLocaleString()} new games</span><button id="toggleField">${prior ? "Show expanded field" : "Show previous field"}</button></div>` : ""}
 <article><div class="boardHead"><h2>Round robin · ${names.length} policies</h2><small>${passes} / 20 complete rounds</small>
 <select aria-label="Tournament ranking"><option value="both">Both modes</option><option value="tdm">Team deathmatch</option><option value="hardpoint">Hardpoint</option></select></div>
 <p>Every team uses updated vision and hearing. Each round tests all ${count} matchups on both sides in both modes. Standings include complete rounds only. Draws count half.</p>
 ${
   !passes
     ? `<p>First standings when all ${extended ? 4 * (names.length - 1) + " new" : count * 4} games in the first round finish. Refreshes every minute.</p>`
     : `<div class="scroll"><table><thead><tr><th>Rank</th><th>Policy</th><th>Score</th><th>95% interval</th><th>W / D / L</th><th>TDM</th><th>Hardpoint</th><th>Rook</th><th>Flux</th><th>Vale</th><th>Flint</th></tr></thead>
 <tbody>${rows.map((r) => `<tr><td>${1 + rows.findIndex((x) => Math.abs(x.score - r.score) < 1e-10)}</td><td><a href="#training/${data.ids[r.name]}">${r.name}</a></td><td><strong>${pct(r.score)}</strong></td><td>${interval(r)}</td><td>${r.wins} / ${r.draws} / ${r.losses}</td><td>${pct(r.tdm)}</td><td>${pct(r.hardpoint)}</td>${r.operators.map((v) => `<td>${v == null ? "—" : pct(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
 <p>Approximate 95% intervals start after four rounds. They measure match variation across paired sides within each opponent and mode. Operator coverage balances every four rounds.</p>`
 }</article>
 ${
   !passes
     ? ""
     : `<article class="matchups"><div class="boardHead"><h2>Head-to-head scores</h2><small>Row vs column · ${passes * (mode === "both" ? 4 : 2)} games each</small></div>
 <div class="scroll"><table><thead><tr><th>Policy</th>${rows.map((r) => `<th>${r.name}</th>`).join("")}</tr></thead>
 <tbody>${rows
   .map(
     (r) =>
       `<tr><td>${r.name}</td>${rows
         .map((o) => {
           const cell = r.vs[o.name];
           return cell
             ? `<td title="${r.name} vs ${o.name} · ${pct(cell.score)}" style="${shade(cell.score)}">${Math.round(cell.score * 100)}%</td>`
             : "<td>—</td>";
         })
         .join("")}</tr>`,
   )
   .join("")}</tbody></table></div></article>`
 }
 ${data.custom ? "" : "<p>v2 is the frozen 8,192-update checkpoint. Legacy is continued v2. Both run with the new sensors here. Sweep rankings use each model’s original settings against frozen v2.</p>"}`;
  if (extended)
    el.querySelector("#toggleField").onclick = () => {
      original = !original;
      matrix(el, data);
    };
  const select = el.querySelector("select");
  select.value = mode;
  select.onchange = () => {
    mode = select.value;
    matrix(el, data);
  };
}
