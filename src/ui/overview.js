// Draw static architecture once. Only actor markers move while the map is open.
const ink = "#edf4f8",
  amber = "#ffb252",
  allies = "#5ce2f4",
  opposition = "#ff7769";
const vector = '"Black Ridge Vector", Arial, sans-serif';
const mapTitle = "29px " + vector;
const labels = "500 23px Ridge, sans-serif";

function drawBase(canvas, blocks, teams, closeHint) {
  const base = document.createElement("canvas");
  base.width = canvas.width;
  base.height = canvas.height;
  const c = base.getContext("2d");
  c.fillStyle = "#0c141deb";
  c.fillRect(0, 0, 800, 880);
  c.fillStyle = "#c0d3e13b";
  c.fillRect(0, 109, 800, 1);
  c.fillRect(0, 795, 800, 1);
  c.textAlign = "left";
  c.font = mapTitle;
  c.fillStyle = ink;
  c.fillText("TACTICAL MAP", 38, 67);
  const ruleStart = 64 + c.measureText("TACTICAL MAP").width;
  c.fillStyle = "#cad7db99";
  c.fillRect(ruleStart, 54, 694 - ruleStart, 1);
  c.fillStyle = ink;
  c.textAlign = "center";
  c.font = "700 24px Ridge, sans-serif";
  c.fillText("N", 740, 83);
  c.beginPath();
  c.moveTo(740, 23);
  c.lineTo(753, 58);
  c.lineTo(740, 49);
  c.lineTo(727, 58);
  c.fill();
  c.translate(436, 455);
  c.scale(12, 12);
  const region = (x, z, w, d, color) => {
    c.fillStyle = color;
    c.fillRect(x - w / 2, z - d / 2, w, d);
  };
  region(-6, 0, 54, 48, "#172832");
  region(-26, 0, 12, 48, "#885c3a66");
  region(23.5, -6, 6, 24, "#326b7266");
  region(-13, 3, 12, 13, "#73512c66");
  region(13, -7, 13, 12, "#1a637066");
  for (let i = -24; i <= 24; i += 4) {
    region(i, 0, 0.046, 48, "#a1c9d520");
    region(0, i, 48, 0.046, "#a1c9d520");
  }
  for (const b of blocks)
    region(b.x, b.z, b.w * 2, b.d * 2, b.h > 3 ? "#71818a" : "#44565f");
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.textAlign = "center";
  c.font = "500 20px Ridge, sans-serif";
  for (const [title, x, z] of [
    ["TRANSFER", -26, -5],
    ["NORTH YARD", -6, -19],
    ["FREIGHT", -13, 3],
    ["TURBINE", 13, -7],
    ["SPILLWAY", 23, -1],
    ["CRANE LANE", 0, -5],
    ["SOUTH APRON", 0, 16],
  ]) {
    const cx = 436 + 12 * x,
      cy = 455 + 12 * z;
    const width = c.measureText(title).width + 20;
    c.fillStyle = "#060e16d9";
    c.fillRect(cx - width / 2, cy - 16, width, 32);
    c.fillStyle = ink;
    c.fillText(title, cx, cy + 7);
  }
  c.textAlign = "left";
  c.font = labels;
  c.fillStyle = amber;
  c.fillText("▲  YOU", 39, 846);
  if (teams) {
    c.fillStyle = allies;
    c.fillText("◆  ALLIES", 146, 846);
  }
  c.fillStyle = opposition;
  c.fillText("◆  HOSTILE", teams ? 275 : 146, 846);
  c.fillStyle = "#bfced8";
  c.textAlign = "right";
  c.fillText(closeHint, 761, 846);
  return base;
}

export function overview(canvas, blocks) {
  const live = canvas.getContext("2d");
  // Cache the geometry and labels across frames. A new match or input
  // device can change the legend even on the same map.
  let base, legend;
  Promise.allSettled([document.fonts.load(mapTitle), document.fonts.load(labels)])
    .then(() => { base = null; });
  return (show, pos, yaw, foes, match) => {
    canvas.hidden = !show;
    if (!show) return;
    const teams = !!match && match.mode !== "ffa";
    const hint = canvas.closest(".touchHUD") ? "TAP TO CLOSE"
      : document.documentElement.classList.contains("padNav")
        ? "RELEASE VIEW TO CLOSE" : "RELEASE TAB TO CLOSE";
    const key = hint + teams;
    if (!base || key !== legend) {
      base = drawBase(canvas, blocks, teams, hint);
      legend = key;
    }
    live.clearRect(0, 0, 800, 880);
    live.drawImage(base, 0, 0);
    if (match && !match.tdm && match.mode !== "ffa") {
      live.save();
      for (const [i, point] of (match.points ?? [match.zone]).entries()) {
        const x = 436 + 12 * point.x, y = 455 + 12 * point.z;
        live.beginPath();
        live.arc(x, y, match.radius * 12, 0, 2 * Math.PI);
        live.strokeStyle = point.contested ? amber : ["#ffe292", allies, opposition][(point.owner ?? -1) + 1];
        live.lineWidth = 4;
        live.stroke();
        if (match.points) {
          live.fillStyle = live.strokeStyle;
          live.font = "22px " + vector;
          live.textAlign = "center";
          live.fillText("ABC"[i], x, y + 8);
        }
      }
      live.restore();
    }
    for (const f of foes) {
      if (f.hp <= 0 || !f.spotted) continue;
      live.save();
      live.translate(
        436 + 12 * f.root.position.x,
        455 + 12 * f.root.position.z,
      );
      live.rotate(Math.PI / 4);
      live.fillStyle = f.team ? opposition : allies;
      live.strokeStyle = "#09141d";
      live.lineWidth = 2;
      live.fillRect(-7, -7, 12, 12);
      live.strokeRect(-7, -7, 12, 12);
      live.restore();
    }
    live.save();
    live.translate(436 + 12 * pos.x, 455 + 12 * pos.z);
    live.rotate(-yaw);
    live.fillStyle = "#ffbf4738";
    live.beginPath();
    live.moveTo(0, 0);
    live.arc(0, 0, 77, -2.3, -0.84);
    live.fill();
    live.fillStyle = amber;
    live.beginPath();
    live.moveTo(0, -18);
    live.lineTo(13, 13);
    live.lineTo(0, 6);
    live.lineTo(-13, 13);
    live.fill();
    live.restore();
  };
}
