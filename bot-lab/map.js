import { blocks } from "../multiplayer/simulation.js";
import { zones } from "../src/game/match.js";
const blue = "#61d5f1",
  red = "#ff7876",
  gold = "#ffac52";
export function draw(canvas, frames, i, id, layers) {
  const f = frames[i],
    selected = f.actors[id],
    obs = selected.obs;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const dpi = Math.min(2, devicePixelRatio);
  canvas.width = w * dpi;
  canvas.height = h * dpi;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpi, dpi);
  const k = Math.min((w - 22) / 63, (h - 46) / 50);
  const X = (x) => w / 2 + (x + 3) * k,
    Y = (z) => (h + 28) / 2 + z * k;
  function circle(x, z, r, color, fill = true) {
    ctx.beginPath();
    ctx.arc(X(x), Y(z), r, 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle = color;
    if (fill) ctx.fill();
    else ctx.stroke();
  }
  function line(x, z, a, b, color, width = 1) {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(X(x), Y(z));
    ctx.lineTo(X(a), Y(b));
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  function label(x, z, txt, color, size = 12) {
    ctx.fillStyle = color;
    ctx.font = "bold " + size + "px Ridge";
    ctx.textAlign = "center";
    ctx.fillText(txt, X(x), Y(z) + 4);
  }
  for (let x = -32; x <= 28; x += 2) line(x, -24, x, 24, "#1c2b32");
  for (let z = -24; z <= 24; z += 2) line(-33, z, 27, z, "#1c2b32");
  for (const b of blocks) {
    ctx.fillStyle = b.h >= 1.5 ? "#394c55" : "#263940";
    ctx.strokeStyle = "#51626a";
    const r = [X(b.x - b.w), Y(b.z - b.d), 2 * b.w * k, 2 * b.d * k];
    ctx.fillRect(...r);
    ctx.strokeRect(...r);
  }
  if (!f.game.tdm) {
    const q = zones[f.game.index],
      c = [blue, red, gold][f.game.owner] ?? gold;
    circle(q.x, q.z, k * 3.25, c + "22");
    circle(q.x, q.z, k * 3.25, c, false);
    label(q.x, q.z - 4.4, q.name.toUpperCase(), c);
  }
  if (obs && selected.hp > 0) {
    const a = selected.yaw;
    ctx.beginPath();
    ctx.moveTo(X(selected.x), Y(selected.z));
    ctx.arc(
      X(selected.x),
      Y(selected.z),
      12 * k,
      Math.PI / 2 - a - 1.04,
      Math.PI / 2 - a + 1.04,
    );
    ctx.closePath();
    ctx.fillStyle = "#ffad541b";
    ctx.fill();
    if (layers.rays)
      obs.x.slice(-12).forEach((r, j) => {
        const angle = a + (j * Math.PI) / 6;
        line(
          selected.x,
          selected.z,
          selected.x + Math.sin(angle) * r * 24,
          selected.z + Math.cos(angle) * r * 24,
          gold + "66",
        );
      });
    const memory = obs.memory;
    if (memory && obs.x[31] > 0 && obs.x[25] === 0) {
      circle(memory.x, memory.z, 10, gold, false);
      label(memory.x, memory.z, "?", gold);
    }
  }
  const pick = [];
  for (const a of f.actors) {
    const n = a.idx,
      focus = n === id;
    if (a.vacant || (!focus && layers.fog && !obs?.visible.includes(n)))
      continue;
    const c = focus ? gold : a.team ? red : blue;
    if (layers.paths && (!layers.fog || focus)) {
      for (let j = Math.max(i - 80, 1); j <= i; j++) {
        const b = frames[j - 1].actors[n],
          d = frames[j].actors[n];
        if (b.life === d.life && b.hp > 0)
          line(b.x, b.z, d.x, d.z, c + "88", focus ? 3 : 1.5);
      }
    }
    pick.push({ n, x: X(a.x), y: Y(a.z) });
    if (a.hp <= 0) {
      label(a.x, a.z, "×", c, 19);
      continue;
    }
    ctx.lineWidth = 1.5;
    if (focus) circle(a.x, a.z, 14, gold, false);
    ctx.save();
    ctx.translate(X(a.x), Y(a.z));
    ctx.rotate(-a.yaw);
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(-6, 7);
    ctx.lineTo(0, 17);
    ctx.lineTo(6, 7);
    ctx.fill();
    ctx.restore();
    circle(a.x, a.z, 9, c);
    label(a.x, a.z, String(n), "#10191e", 13);
  }
  canvas.onclick = (e) => {
    const nearest = pick.sort(
      (a, b) =>
        Math.hypot(a.x - e.offsetX, a.y - e.offsetY) -
        Math.hypot(b.x - e.offsetX, b.y - e.offsetY),
    )[0];
    if (
      nearest &&
      Math.hypot(nearest.x - e.offsetX, nearest.y - e.offsetY) < 24
    )
      layers.select(nearest.n);
  };
}
