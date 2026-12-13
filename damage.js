// Paint a pair of irregular lens stains once. Only opacity changes during
// recovery, so even a rapid sequence of hits requires no texture uploads.
export function damageLens(root) {
  const layers = [];
  for (let side = 0; side < 2; side++) {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 900;
    root.append(canvas);
    layers.push(canvas);
    const ctx = canvas.getContext("2d");
    // Use a private sequence so cosmetic variation never affects game logic.
    let seed = 314159 + side * 907;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    function drop(x, y, r, alpha, blur) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(random() * Math.PI);
      ctx.scale(r * (0.72 + random() * 0.4), r);
      const g = ctx.createRadialGradient(0.12, -0.14, 0, 0, 0, 1);
      g.addColorStop(0, "#9315108a");
      g.addColorStop(0.48 * (1 - blur), "#740804ab");
      g.addColorStop(0.81 * (1 - blur), "#430504d5");
      g.addColorStop(1, "#5b080000");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    for (let j = 0; j < 12; j++) {
      const y = (j + random()) * 75,
        x = 8 + random() ** 2 * 126;
      const strength = 0.32 + 0.65 * random();
      drop(x - 54, y, 78 + random() * 125, 0.34 * strength, 0.85);
      for (let k = 0; k < 5; k++) {
        const dx = x + (random() - 0.5) * 95,
          dy = y + (random() - 0.5) * 85;
        const r = 3 + random() ** 2 * 28;
        drop(dx, dy, r, strength, 0.19 + random() * 0.5);
        for (let n = 0; n < 13; n++) {
          const distance = random() ** 2;
          drop(
            dx + distance * 170,
            dy + (random() - 0.5) * (30 + distance * 125),
            1 + random() ** 3 * 6,
            strength * (1 - 0.58 * distance),
            random() * 0.55,
          );
        }
      }
    }
  }
  let flip = 0;
  return (angle) => {
    const bias = Math.sin(angle);
    flip = (flip + 1) % 4;
    for (const [i, layer] of layers.entries()) {
      const toward = i ? bias : -bias;
      layer.style.opacity = 0.63 + 0.32 * toward;
      layer.style.transform =
        "scale(" + (i ? -1 : 1) + "," + (flip & (1 << i) ? -1 : 1) + ")";
    }
  };
}
