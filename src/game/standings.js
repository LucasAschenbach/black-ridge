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
export function standings(
  actors,
  game,
  seconds,
  shots,
  hits,
  criticals,
  final,
) {
  const clock = (t) =>
    String(Math.floor(t / 60)).padStart(2, "0") +
    ":" +
    String(Math.floor(t % 60)).padStart(2, "0");
  const player = actors[0].stats;
  const solo = game?.mode === "ffa";
  const objective = game && !game.tdm && !solo;
  const compare = (a, b) =>
    (solo ? b.stats.kills - a.stats.kills : 0) ||
    score(b) - score(a) ||
    b.stats.kills - a.stats.kills ||
    b.stats.damage - a.stats.damage;
  const score = (a) =>
    a.idx < 0
      ? a.stats.points
      : a.stats.kills * 100 + Math.floor(a.stats.held) * 10;
  const leader = actors.reduce(
    (best, a) => (compare(a, best) < 0 ? a : best),
    actors[0],
  );
  const spotlight =
    final && game && score(leader) > 0
      ? `<div class="spotlight"><span>Match leader &nbsp; <b>${leader.stats.name}</b> &nbsp; / &nbsp; ${score(leader)} pts</span><span>${leader.stats.kills} eliminations &nbsp; · &nbsp; ${!objective ? leader.stats.best + " streak" : clock(leader.stats.held) + " held"}</span></div>`
      : "";
  const teams = (solo ? [0] : [0, 1])
    .map((i) => {
      const list = actors
        .filter((a) => solo || a.team === i)
        .sort(compare);
      const total = solo ? "#" : game
        ? game.score(i)
        : list.reduce((n, a) => n + a.stats.kills, 0);
      return `<section class="squad ${i ? "red" : ""}"><div class="statrow stathead"><b>${total}</b><strong>${solo ? "Players" : i ? "Opposition" : game ? "Allies" : "Solo"}</strong><span>Score</span><span>K</span><span>D</span><span>A</span><span>DMG</span><span>${objective ? "Time" : "Best"}</span></div>${list
        .map((a, j) => {
          const s = a.stats;
          return `<div class="statrow ${a.idx < 0 ? "self" : ""}"><small>${j + 1}</small><strong>${s.name} ${a.idx < 0 ? "<em>YOU</em>" : ""}</strong><b>${score(a)}</b><span>${s.kills}</span><span>${s.deaths}</span><span>${s.assists}</span><span>${Math.round(s.damage)}</span><span>${objective ? clock(s.held) : s.best}</span></div>`;
        })
        .join("")}</section>`;
    })
    .join("");
  const stats = [
    ["K / D", (player.kills / Math.max(1, player.deaths)).toFixed(2)],
    ["Accuracy", (shots ? Math.round((100 * hits) / shots) : 0) + "%"],
    ["Critical", criticals],
    ["Best streak", player.best],
    [
      objective ? "Time held" : "Hits",
      objective ? clock(player.held) : hits + "/" + shots,
    ],
  ];
  return `<div class="report"><div class="reportTitle"><b>${modes[game?.mode]?.label ?? (game ? "Hardpoint" : "Elimination")} &nbsp; / &nbsp; ${final ? "Final standings" : "Live standings"}</b><span>${clock(seconds)} &nbsp; elapsed</span></div>${teams}<div class="metrics">${stats.map(([key, value]) => `<div><small>${key}</small><b>${value}</b></div>`).join("")}</div>${spotlight}</div>`;
}
