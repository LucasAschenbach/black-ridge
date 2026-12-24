import { rivalScore } from "../game/match.js";
// Field uses screen coordinates. Top and bottom occupy adjacent atlas strips.
export function fieldDisplay(
  c,
  {
    W,
    H,
    operator,
    weapon = operator,
    slot = 0,
    stowed,
    ammo,
    reserve,
    hp,
    score,
    count,
    range: activeTargets,
    match,
    points,
    el,
    icon,
    badge,
  },
) {
  const white = "#fafaf6",
    cyan = "#52edf5",
    red = "#ff643f",
    gold = "#ffce62";
  const right = W - 32,
    bottom = 2 * H - 32;
  const { bar, type, corners } = drawing(c);
  function glow(x, y, w, h, color) {
    c.save();
    c.translate(x, y);
    c.scale(w, h);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(1, "transparent");
    bar(-1, -1, 2, 2, g);
    c.restore();
  }
  c.shadowColor = "#000b";
  c.shadowBlur = 3;
  c.lineJoin = "round";
  const range = import.meta.env.DEV ? activeTargets : null;
  const individual = match?.mode === "ffa";
  // Map and opposing progress tracks share the same left edge.
  corners(24, 8, 141, 141, 5, "#e8faff60");
  glow(79, 180, 148, 66, "#07151e8a");
  type(
    range != null
      ? "RANGE"
      : individual ? "FREE FOR ALL"
      : match?.points ? "DOMINATION"
      : match?.tdm
        ? "TEAM DM"
        : match
          ? "HARDPOINT"
          : "ELIMINATION",
    30,
    166,
    14,
    white,
    "left",
    1.8,
  );
  type(el("timer").textContent, 167, 166, 16, cyan, "right");
  const remaining = range ?? count - score;
  for (const [n, y, color, label] of [
    [
      match ? match.score(0) : score,
      189,
      cyan,
      range != null ? "ELIMINATIONS" : individual ? "YOU" : match ? "ALLIES" : "CLEARED",
    ],
    [
      match ? rivalScore(match) : remaining,
      200,
      red,
      range != null ? "TARGETS" : individual ? "BEST RIVAL" : match ? "ENEMY" : "HOSTILES",
    ],
  ]) {
    const fill = Math.min(131, (131 * n) / (match ? match.limit : count));
    bar(30, y, 131, 5, "#0a14186a");
    c.save();
    c.shadowColor = color;
    c.shadowBlur = 7;
    bar(30, y, fill, 5, color);
    bar(30 + fill, y - 1, 1.5, 7, white);
    c.restore();
    const baseline = y === 189 ? 185 : 222;
    type(n, 30, baseline, 22);
    type(label, 161, baseline, 12, white, "right", 1);
  }

  if (score) {
    c.save();
    type(operator.name, 30, H + 43, 16, cyan);
    c.save();
    c.translate(80, H + 31);
    c.scale(0.41, 0.41);
    c.fillStyle = white;
    c.fill(icon);
    c.restore();
    type("Hostile " + String(score).padStart(2, "0"), 142, H + 43, 16, red);
    type(points + " PTS", 30, H + 61, 14, white);
    c.restore();
  }

  // A single active kit, with live magazine, reserve and health indicators.
  c.save();
  c.translate(right, bottom);
  glow(-108, -45, 204, 86, "#0a101681");

  if (stowed) {
    glow(-109, -107, 120, 18, "#070c1294");
    corners(-184, -117, 18, 17, 4, "#ffffff99");
    type(slot ? "1" : "2", -175, -104, 14, white, "center");
    type(stowed.item.weapon, -158, -104, 14, white, "left", 1);
    type(
      stowed.ammo + " / " + stowed.reserve,
      -55,
      -104,
      14,
      stowed.ammo ? white : red,
      "right",
    );
  }
  const health = hp / operator.hp;
  bar(-184, -87, 130, 5, "#101317b3");
  bar(-184, -87, 130 * health, 5, health < 0.4 ? red : white);
  type("+ " + Math.ceil(hp), -184, -64, 16, health < 0.4 ? red : white);
  type(operator.name.toUpperCase(), -54, -65, 14, white, "right", 1.3);
  c.save();
  c.translate(-23, -76);
  c.beginPath();
  c.arc(0, 0, 17, -Math.PI / 2, Math.PI * 2 * health - Math.PI / 2);
  c.lineWidth = 2;
  c.strokeStyle = health < 0.4 ? red : gold;
  c.stroke();
  c.scale(0.63, 0.63);
  c.translate(-16, -16);
  c.strokeStyle = white;
  c.stroke(badge);
  c.restore();
  const low = ammo <= weapon.mag * 0.23;

  glow(-206, -29, 90, 33, low ? "#fc47175e" : "#dfcf722b");
  type(
    String(ammo).padStart(2, "0"),
    -219,
    -12,
    46,
    low ? red : white,
    "right",
  );
  bar(-211, -36, 1, 24, "#ffffff80");
  type(String(reserve).padStart(3, "0"), -203, -15, 27);
  for (let i = 0; i < (weapon.mode === "Auto" ? 3 : 1); i++)
    bar(-161 + i * 4, -25, 2, 8, white);
  type(slot + 1 + "  " + weapon.weapon, -218, 4, 15, white, "right", 1);
  type(weapon.mode.toUpperCase(), -204, 4, 14, gold, "left", 1.2);
  glow(-62, -22, 83, 42, "#10151c82");
  c.save();
  c.translate(-115, -41);
  c.scale(0.9, 0.9);
  c.fillStyle = white;
  c.fill(icon);
  c.restore();
  for (let j = 0; j < weapon.mag; j++) {
    const unit = 105 / weapon.mag;
    bar(
      -115 + j * unit,
      -4,
      unit - 0.9,
      4,
      j < ammo ? (low ? red : gold) : "#ffffff4d",
    );
  }
  c.restore();
}

function drawing(c) {
  const white = "#fafaf6";
  function bar(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function type(value, x, y, size, color = white, align = "left", spacing = 0) {
    c.font = "500 " + size + "px Ridge, sans-serif";
    c.textAlign = align;
    c.letterSpacing = spacing + "px";
    c.fillStyle = color;
    c.strokeStyle = "#050b12a6";
    c.lineWidth = 1.15;
    c.strokeText(value, x, y);
    c.fillText(value, x, y);
  }
  function corners(x, y, w, h, n = 5, color = "#ffffffba") {
    for (const a of [0, 1])
      for (const b of [0, 1]) {
        bar(x + a * w, y + b * h, a ? -n : n, 1, color);
        bar(x + a * w, y + b * h, 1, b ? -n : n, color);
      }
  }
  return { bar, type, corners };
}
export function drawBearing(c, yaw, area) {
  const white = "#fafaf6",
    cx = 260;
  const { bar, type, corners } = drawing(c);
  c.save();
  c.scale(880 / 520, 104 / 68);
  c.shadowOffsetY = 1;
  // Continuous degree tape with the current bearing and named area below it.
  const bearing = ((((-yaw * 180) / Math.PI) % 360) + 360) % 360;
  const cardinal = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const half = 253;
  c.save();
  for (
    let i = Math.floor(bearing / 5) - 13;
    i <= Math.floor(bearing / 5) + 13;
    i++
  ) {
    const x = (i * 5 - bearing) * 4.15,
      deg = (i * 5 + 360) % 360;
    if (Math.abs(x) >= half) continue;
    c.globalAlpha = Math.min(1, (half - Math.abs(x)) / 56);
    bar(cx + x, 31, 1, i % 3 ? 3 : 6, "#ffffffcf");
    if (!(i % 3))
      type(
        deg % 45 ? deg : cardinal[deg / 45],
        cx + x,
        26,
        deg % 45 ? 13 : 16,
        white,
        "center",
      );
  }
  c.restore();
  c.fillStyle = white;
  c.fill(new Path2D("M" + (cx - 3) + " 39l3 -5 3 5Z"));
  c.font = "500 16px Ridge";
  const start = cx - (60 + c.measureText(area).width) / 2;
  bar(start, 43, 52, 19, "#0c141c42");
  corners(start, 43, 52, 19, 3, "#ffffff6a");
  type(
    cardinal[Math.round(bearing / 45) % 8] + "  " + (Math.round(bearing) % 360),
    start + 26,
    58,
    16,
    white,
    "center",
  );
  type(area, start + 60, 58, 16);
  c.restore();
}
