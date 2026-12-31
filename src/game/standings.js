import { rivalScore } from "./match.js";
import { modes } from "../../multiplayer/rules.js";
const names = [
  "Kestrel",
  "Haze",
  "Sable",
  "Reed",
  "Atlas",
  "Knox",
  "Echo",
  "Lynx",
];
export function resetStats(actors, operator) {
  for (const a of actors) {
    a.stats = {
      name: a.idx < 0 ? operator : names[a.idx],
      kills: 0,
      deaths: 0,
      assists: 0,
      damage: 0,
      held: 0,
      streak: 0,
      best: 0,
      points: 0,
    };
    a.contributors = new Map();
  }
}
// Attribute effective damage only. A recent contribution expires with the life.
export function damage(source, target, amount, time, game) {
  const s = source.stats,
    t = target.stats;
  if (target.hp <= 0 || source.team === target.team) return 0;
  const actual = Math.min(amount, target.hp);
  // The damage indicator gives a bearing at impact, never range or identity.
  if (actual > 0 && actual < target.hp && target.brain && source.p) {
    target.recovering = 4;
    target.brain.impact?.(
      Math.atan2(source.p.x - target.p.x, source.p.z - target.p.z),
    );
  }
  s.damage += actual;
  target.contributors.set(source, time);
  if (actual === target.hp) {
    source.brain?.confirmed?.(target.p?.id ?? target.idx);
    if (source.brain && source.arsenal) {
      const gun = source.arsenal;
      gun.reserve[gun.slot] += Math.ceil(gun.held.mag / 2);
    }
    if ((game?.tdm || game?.mode === "ffa") && !game.finished) {
      game.scores[source.team]++;
      if (game.scores[source.team] >= game.limit) game.finished = true;
    }
    s.kills++;
    s.best = Math.max(s.best, ++s.streak);
    t.deaths++;
    t.streak = 0;
    for (const [other, when] of target.contributors)
      if (other !== source && time - when <= 5) other.stats.assists++;
    target.contributors.clear();
  }
  return actual;
}

function clock(seconds) {
  const mm = Math.floor(seconds / 60);
  const ss = Math.floor(seconds % 60);
  return String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
}

function score(a) {
  return a.idx < 0
    ? a.stats.points
    : a.stats.kills * 100 + Math.floor(a.stats.held) * 10;
}

function escapeText(name) {
  return String(name ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function scoreStrip(game, [left, right], seconds, { range, map, difficulty }) {
  const mode = range
    ? "Range"
    : (modes[game?.mode]?.label ?? (game ? "Hardpoint" : "Elimination"));
  const labels = !game
    ? ["Kills", range ? "Targets" : "Enemies"]
    : game.mode === "ffa"
      ? ["You", "Best rival"]
      : null;
  const tally = `<div class="tally">
      <span>${left}${labels ? `<small>${labels[0]}</small>` : ""}</span>
      <i>/</i>
      <span>${right}${labels ? `<small>${labels[1]}</small>` : ""}</span>
    </div>`;
  const classes = `scoreStrip${labels ? " labeled" : ""}${Math.max(left, right) >= 100 ? " triple" : ""}`;
  const time = clock(seconds);
  return `<div class="${classes}">
    <div class="matchDetails">
      <b>${mode}</b>
      <span>${escapeText(map)}</span>
      ${difficulty && !range ? `<span>${escapeText(difficulty)}</span>` : ""}
      <time aria-label="Elapsed ${time}">${time}</time>
    </div>
    ${tally}
  </div>`;
}

const mvp = `<span class="mvp" title="Match leader"><svg viewBox="0 0 24 18" aria-hidden="true">
  <path fill="currentColor" d="M1 4l6 4 5-7 5 7 6-4-3 10H4zM4 15h16v2H4z"/>
</svg>MVP</span>`;

function playerRow(actor, rank, leader, objective) {
  const s = actor.stats;
  const self = actor.idx < 0;
  const name = escapeText(s.name);
  const identity = [
    `<span class="callsign" title="${name}">${name}</span>`,
    self && "<em>You</em>",
    actor === leader && mvp,
  ]
    .filter(Boolean)
    .join(" ");
  return `<tr class="statrow${self ? " self" : ""}">
    <td>${rank}</td>
    <th scope="row"><strong${s.name?.length > 10 ? ' class="longName"' : ""}>${identity}</strong></th>
    <td>${score(actor)}</td><td>${s.kills}</td><td>${s.deaths}</td><td>${s.assists}</td>
    <td>${Math.round(s.damage)}</td><td>${objective ? clock(s.held) : s.best}</td>
  </tr>`;
}

function rankPanel(progress) {
  if (!progress)
    return '<div class="xp playtest">Playtest · No XP or records</div>';
  const { xp, earned } = progress;
  const step = 2000;
  return `<div class="xp">
    <b>Rank ${1 + Math.floor(xp / step)}</b>
    <progress aria-label="XP toward next rank" value="${xp % step}" max="${step}"></progress>
    <div><span>${xp % step} / ${step} XP</span>
    <strong>+${earned} XP</strong></div>
  </div>`;
}

export function standings(
  actors,
  game,
  seconds,
  shots,
  hits,
  criticals,
  final,
  { progress, range = false, map = "Sector 07", difficulty } = {},
) {
  const player = actors[0].stats;
  const solo = game?.mode === "ffa";
  const objective = game && !game.tdm && !solo;
  // Match the HUD in both the headline and roster headers. Elimination counts
  // the whole wave, while the range counts only currently active targets.
  const totals = game
    ? [game.score(0), rivalScore(game)]
    : [player.kills, actors.slice(1).filter((a) => !range || a.hp > 0).length];
  const compare = (a, b) =>
    (solo ? b.stats.kills - a.stats.kills : 0) ||
    score(b) - score(a) ||
    b.stats.kills - a.stats.kills ||
    b.stats.damage - a.stats.damage;
  const ranked = [...actors].sort(compare);
  const leader = game && score(ranked[0]) > 0 ? ranked[0] : null;
  const labels = solo
    ? ["Players"]
    : [game ? "Allies" : "Solo", range ? "Targets" : "Opposition"];
  const teams = labels
    .map((label, i) => {
      const list = solo ? ranked : ranked.filter((a) => a.team === i);
      return `<table class="squad${i ? " red" : ""}" aria-label="${label}">
      <colgroup><col class="positionCol"><col></colgroup>
      <colgroup><col class="scoreCol"><col class="countCol" span="3"><col class="damageCol"><col class="lastCol"></colgroup>
      <thead><tr class="statrow stathead">
        <th scope="colgroup" colspan="2">${label}${solo ? "" : ` (${totals[i]})`}</th>
        <th scope="col">Score</th><th scope="col" title="Kills">K</th>
        <th scope="col" title="Deaths">D</th><th scope="col" title="Assists">A</th>
        <th scope="col" title="Damage">DMG</th>
        <th scope="col" title="${objective ? "Time held" : "Best streak"}">${objective ? "Time" : "Best"}</th>
      </tr></thead>
      <tbody>${list.map((a, j) => playerRow(a, j + 1, leader, objective)).join("")}</tbody>
    </table>`;
    })
    .join("");
  const stats = [
    ["K/D", (player.kills / Math.max(1, player.deaths)).toFixed(2)],
    [
      "Accuracy",
      (shots ? Math.round((100 * hits) / shots) : 0) + "%",
      `${hits}/${shots} hits`,
    ],
    ["Critical", criticals],
  ];
  if (!final) {
    stats.push(["Best streak", player.best]);
    if (objective) stats.push(["Time held", clock(player.held)]);
  }
  return `<div class="report">
    ${scoreStrip(game, totals, seconds, { range, map, difficulty })}
    <div class="teamTables">${teams}</div>
    <section class="performance">
      <h2>Your performance${final && progress?.personalBest ? "<span>Personal best</span>" : ""}</h2>
      <div class="metrics">${stats
        .map(
          ([key, value, detail]) =>
            `<div><span>${key}</span><b>${value}</b>${detail ? `<small>${detail}</small>` : ""}</div>`,
        )
        .join("")}</div>
      ${final ? rankPanel(progress) : ""}
    </section>
  </div>`;
}
