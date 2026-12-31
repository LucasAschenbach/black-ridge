import * as T from "three";

// Draw the site plan once. The same world coordinates work on the asphalt
// and on Freight's slightly higher slab. Red = traffic paint, green = white
// paint, blue = fissures. The black background also keeps mip edges neutral.
const plan = document.createElement("canvas");
plan.width = 2048;
plan.height = 1536;
const ctx = plan.getContext("2d");
ctx.fillStyle = "#000";
ctx.fillRect(0, 0, plan.width, plan.height);
ctx.translate(1024, 768);
ctx.scale(32, 32);
export function paintLine(x, z, w, d, a = 0, white = false) {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(-a);
  ctx.fillStyle = white ? "#0f0" : "#f00";
  ctx.fillRect(-w / 2, -d / 2, w, d);
  ctx.restore();
}
const mask = new T.CanvasTexture(plan);
mask.flipY = false;
mask.anisotropy = 8;

export function floorFinish(shader) {
  shader.uniforms.pavingPlan = { value: mask };
  shader.fragmentShader =
    "uniform sampler2D pavingPlan;\n" + shader.fragmentShader;
}

// Deposit fine sediment around the bigger chips in the existing soil mask.
// Overlapping drifts accumulate, isolated pieces leave only a faint trace.
export function settleGrit(stones) {
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  const falloff = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  falloff.addColorStop(0, "rgba(0,0,0,.47)");
  falloff.addColorStop(0.48, "rgba(0,0,0,.18)");
  falloff.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = falloff;
  for (const [x, , z, w, , d, angle] of stones) {
    if (w < 0.053) continue;
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(-angle);
    ctx.scale(1.65 * w, w * 0.57 + d);
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  ctx.restore();
  mask.needsUpdate = true;
}

export const paintGLSL = `
 vec2 m=lightPosition.xz;
 vec4 planTexel=texture2D(pavingPlan,m/vec2(64.,48.)+.5);
 vec3 marking=planTexel.rgb;
 float tooth=texture2D(map,m*1.76).r;
 float erosion=texture2D(map,m*.37).g;
 float pigment=smoothstep(.04,.31,tooth*.7+erosion*.9);
 vec3 tint=mix(vec3(.83,.465,.06),vec3(.76,.74,.66),marking.g);
 float coverage=smoothstep(.07,.82,marking.r+marking.g)*(.41+.56*pigment);
 diffuseColor.rgb=mix(diffuseColor.rgb,tint*(.48+.85*tooth),coverage);
 diffuseColor.rgb*=1.-marking.b*.84;
`;

export function serviceMarkings(containers) {
  let seed = 681;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "900 22px sans-serif";
  ctx.fillStyle = "#ad0000";
  ctx.scale(1 / 32, 1 / 32);
  ctx.fillText("KEEP CLEAR", 14 * 32, -9.6 * 32, 93);
  ctx.restore();
  for (const x of [12.6, 15.4]) paintLine(x, -8.1, 0.42, 0.07);
  function fracture(x, z, angle, n, width) {
    ctx.strokeStyle = "#0000e0";
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, z);
    for (let i = 0; i < n; i++) {
      angle += (random() - 0.5) * 0.81;
      const step = 0.05 + 0.13 * random();
      x += Math.cos(angle) * step;
      z += Math.sin(angle) * step;
      ctx.lineTo(x, z);
      if (width > 0.02 && random() < 0.18) {
        ctx.stroke();
        fracture(x, z, angle + (random() < 0.5 ? 1 : -1), 6, 0.013);
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x, z);
      }
    }
    ctx.stroke();
  }
  for (const [x, z, a] of [
    [11.89, -8.5, 1.3],
    [9.1, -5, 0.34],
    [17.2, -4, -1.7],
    [15.4, -12, 1.95],
    [7.2, -2.4, -0.23],
    [13, -3.3, 2.4],
  ])
    fracture(x, z, a, 18, 0.024);
  ctx.globalCompositeOperation = "multiply";
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = "rgba(0,0,0,.72)";
    ctx.fillRect(
      6.5 + random() * 13,
      -13 + random() * 12,
      0.016 + random() * 0.045,
      0.008 + random() * 0.047,
    );
  }
  // Inverse alpha stores the damp soil that builds up at the skirt.
  // Leave some alpha to preserve painted RGB in the premultiplied canvas.
  ctx.globalCompositeOperation = "destination-out";
  const loose = ctx.createRadialGradient(0, 0, 0.026, 0, 0, 1);
  loose.addColorStop(0, "#000b");
  loose.addColorStop(0.46, "#0005");
  loose.addColorStop(1, "#0000");
  ctx.fillStyle = loose;
  function collect(x, z, w, d, a) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(a);
    ctx.scale(w, d);
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  for (const [x, z] of containers) {
    for (const side of [-1, 1]) {
      // Windrows along the lower rail and small eddies around its feet.
      // Accumulate scattered cores, never an outline of the bounding box.
      for (let j = 0; j < 20; j++) {
        const end = j >= 14;
        const along = end ? (j - 14) * 0.535 - 1.3 : (j - 6.5) * 0.454;
        const r = 0.34 + random() * 0.81;
        collect(
          x + (end ? side * (3.25 + random() * 0.15) : along),
          z + (end ? along : side * (1.51 + random() * 0.14)),
          0.46 + 0.54 * random(),
          r,
          (end ? Math.PI / 2 : 0) + (random() - 0.5) * 0.84,
        );
      }
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 9; i++)
          collect(
            x + 3.26 * sign + (random() - 0.5) * 1.12,
            z + side * (1.48 + random() ** 2 * 0.99),
            0.29 + 0.57 * random(),
            0.18 + 0.31 * random(),
            random() * 3.14,
          );
      }
    }
  }
  for (const [x, z, w, d] of [
    [-32.23, -15, 0.36, 9.3],
    [-32.22, 7, 0.54, 9],
    [-21.45, -8.6, 1.3, 0.52],
    [-19.1, 7.99, 0.64, 1.84],
    [-1.4, 23.28, 5.1, 0.69],
    [5.16, 16.81, 1.45, 0.62],
    [6.71, 0.12, 1.57, 0.82],
    [-15.84, 9.68, 1.59, 0.66],
    [-24.55, -23.2, 5.68, 0.74],
  ])
    collect(x, z, w, d, 0);
  ctx.globalCompositeOperation = "source-over";
  mask.needsUpdate = true;
}
