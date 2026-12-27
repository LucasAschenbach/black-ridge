// Draw static architecture once. Only actor markers move while the map is open.
const ink = "#dce8e8",
  amber = "#ffc25c";
const vector = '"Black Ridge Vector", Arial, sans-serif';

function drawBase(canvas, blocks) {
  const base = document.createElement("canvas");
  base.width = canvas.width;
  base.height = canvas.height;
  const c = base.getContext("2d");
  c.fillStyle = "#0c171ff5";
  c.fillRect(0, 0, 800, 880);
  c.textAlign = "left";
  c.fillStyle = amber;
  c.font = "17px " + vector;
  c.fillText("BLACK RIDGE    /    01", 40, 42);
  c.font = "34px " + vector;
  c.fillStyle = ink;
  c.fillText("SECTOR MAP", 39, 81);
  c.textAlign = "right";
  c.font = "bold 16px Arial";
  c.fillText("SECTOR 07     ↑  N", 758, 77);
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
  c.font = "bold 16px Arial";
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
    c.fillStyle = "#0c171fbc";
    c.fillRect(cx - 65, cy - 14, 130, 28);
    c.fillStyle = ink;
    c.fillText(title, cx, cy + 5);
  }
  c.fillStyle = amber;
  c.fillText("▲  YOU", 142, 837);
  c.fillStyle = "#ff8374";
  c.fillText("◆  HOSTILE", 304, 837);
  c.fillStyle = ink;
  c.textAlign = "right";
  c.fillText(document.documentElement.classList.contains("phone") ?
    "TAP TO CLOSE" : "RELEASE TAB TO CLOSE", 755, 837);
  return base;
}

export function overview(canvas, blocks) {
  const live = canvas.getContext("2d");
  // Pre-render once Vector is ready. Tab can still open before the font loads.
  let base;
  document.fonts.load("34px " + vector).then(
    () => {
      base = drawBase(canvas, blocks);
    },
    () => {
      base ??= drawBase(canvas, blocks);
    },
  );
  return (show, pos, yaw, foes, match) => {
    canvas.hidden = !show;
    if (!show) return;
    base ??= drawBase(canvas, blocks);
    live.clearRect(0, 0, 800, 880);
    live.drawImage(base, 0, 0);
    if (match && !match.tdm && match.mode !== "ffa") {
      live.save();
      for (const [i, point] of (match.points ?? [match.zone]).entries()) {
        const x = 436 + 12 * point.x, y = 455 + 12 * point.z;
        live.beginPath();
        live.arc(x, y, match.radius * 12, 0, 2 * Math.PI);
        live.strokeStyle = point.contested ? amber : ["#ffe292", "#5aebff", "#ff765e"][(point.owner ?? -1) + 1];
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
      live.fillStyle = f.team ? "#ff5942" : "#57f4ff";
      live.strokeStyle = "#44130f";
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
