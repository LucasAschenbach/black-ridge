import * as T from "three";

// Hand-painted traces of the crew who kept the station running.
// Transparent canvas decals are kept just proud of the concrete face and are
// added before the scene's geometry batching pass.
export function markings({ yard, box, rod, mesh, metal, dark, galvanized }) {
  // Atlas all of the painted details into a single transparent yard batch.
  const atlas = document.createElement("canvas");
  atlas.width = 2048;
  atlas.height = 960;
  const map = new T.CanvasTexture(atlas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new T.MeshStandardMaterial({
    map,
    transparent: true,
    alphaTest: 0.025,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    depthWrite: false,
    roughness: 0.93,
  });
  let slot = 0,
    seed = 472;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  function stamp(draw) {
    const u = slot % 4,
      v = Math.floor(slot++ / 4);
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 320;
    const g = c.getContext("2d");
    draw(g, 512, 320);
    // Transparent gutters prevent paint from bleeding at lower mip levels.
    atlas.getContext("2d").drawImage(c, 512 * u + 6, 320 * v + 6, 500, 308);
    return (x, y, z, w, h, rot, flat = false, v0 = 0, v1 = 1) => {
      const plane = new T.PlaneGeometry(w, h);
      const uv = plane.attributes.uv;
      for (let i = 0; i < uv.count; i++)
        uv.setXY(
          i,
          (u + uv.getX(i)) / 4,
          (2 - v + v0 + (v1 - v0) * uv.getY(i)) / 3,
        );
      const o = new T.Mesh(plane, material);
      o.position.set(x, y, z);
      o.rotation.set(flat ? -Math.PI / 2 : 0, rot, 0, "YXZ");
      yard.add(o);
    };
  }
  function paint(x, y, z, w, h, rot, draw) {
    stamp(draw)(x, y, z, w, h, rot);
  }
  // A faded union notice, pasted on the quiet north retaining wall.
  paint(-12, 2.03, 23.485, 2.25, 1.4, Math.PI, (g, W, H) => {
    g.save();
    g.translate(6, 5);
    g.rotate(-0.018);
    g.fillStyle = "rgba(185,166,124,.82)";
    g.fillRect(14, 14, W - 28, H - 28);
    g.fillStyle = "rgba(66,70,58,.94)";
    g.fillRect(28, 28, W - 56, 8);
    g.font = "bold 46px sans-serif";
    g.fillText("KEEP THE", 42, 105);
    g.fillText("WATER MOVING", 42, 158);
    g.fillStyle = "#8b5035";
    g.fillRect(42, 182, 130, 8);
    g.font = "bold 23px sans-serif";
    g.fillStyle = "rgba(55,61,51,.88)";
    g.fillText("SHIFT 3  •  1987", 42, 222);
    // Torn corners, damp blooms and rubbed ink break the clean print edges.
    g.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 45; i++) {
      const px = 20 + ((i * 137.5) % (W - 40)),
        py = 20 + ((i * 83.7) % (H - 40));
      g.globalAlpha = 0.08 + (i % 7) * 0.03;
      g.beginPath();
      g.ellipse(
        px,
        py,
        3 + ((i * 7) % 15),
        2 + ((i * 5) % 8),
        (i % 9) * 0.19,
        0,
        Math.PI * 2,
      );
      g.fill();
    }
    g.restore();
  });
  // The intake crew stencilled the route toward the inspection entrance.
  paint(-14.012, 3.16, -18.72, 3.32, 1.25, -Math.PI / 2, (g) => {
    g.fillStyle = "rgba(222,212,182,.85)";
    g.font = "900 86px Arial";
    g.fillText("INTAKE", 31, 163, 303);
    g.font = "bold 33px monospace";
    g.fillText("SERVICE ACCESS", 34, 214);
    g.fillStyle = "rgba(187,151,82,.89)";
    g.fill(new Path2D("M356 109H429V84L475 132L429 178V152H356Z"));
    // Narrow gaps left by the stencil bridges.
    g.clearRect(28, 132, 307, 6);
    g.clearRect(394, 100, 6, 60);
    // Keep wear on this stamp independent from the other atlas entries.
    const previousSeed = seed;
    seed = 44937;
    distress(g, 4400);
    seed = previousSeed;
  });
  // A small, partly lost recruiting poster beside the service bridge, away
  // from the numbered facade plaques and the player's main sight line.
  paint(19.512, 2.15, -3.3, 1.55, 1.95, Math.PI / 2, (g, W, H) => {
    g.fillStyle = "rgba(151,126,83,.72)";
    g.fillRect(16, 12, W - 32, H - 24);
    g.fillStyle = "rgba(49,64,58,.9)";
    g.fillRect(27, 24, W - 54, 7);
    g.font = "bold 40px sans-serif";
    g.fillText("POWER", 37, 100);
    g.fillText("IS PEOPLE", 37, 148);
    g.fillStyle = "rgba(157,76,46,.86)";
    g.beginPath();
    g.arc(382, 202, 49, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(239,211,151,.85)";
    g.font = "bold 22px sans-serif";
    g.fillText("JOIN THE", 39, 208);
    g.fillText("NIGHT SHIFT", 39, 239);
    g.globalCompositeOperation = "destination-out";
    g.clearRect(284, 0, 228, 68);
    g.clearRect(0, 257, 512, 63);
    for (let i = 0; i < 28; i++) {
      let q = (i * 97) % 512,
        r = (i * 61) % 320;
      g.globalAlpha = 0.13;
      g.fillRect(q, r, 9 + (i % 4) * 5, 4);
    }
  });

  function distress(g, count = 1800) {
    g.save();
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    for (let i = 0; i < count; i++) {
      g.globalAlpha = 0.2 + random() * 0.79;
      g.fillRect(
        random() * 512,
        random() * 320,
        random() * 6,
        random() ** 3 * 8 + 1,
      );
    }
    g.restore();
  }

  // Survey marks, rust below the old waterline and the last recorded flood.
  const level = stamp((g) => {
    g.fillStyle = "#e4d9b8";
    g.fillRect(32, 8, 90, 306);
    g.fillStyle = "#42291e";
    g.font = "bold 22px monospace";
    for (let i = 0; i < 30; i++) {
      const major = i % 5 === 0;
      g.fillRect(33, 304 - i * 10, major ? 44 : 22, major ? 4 : 2);
      if (major) g.fillText(String(2 * i).padStart(2, "0"), 85, 311 - i * 10);
    }
    g.fillStyle = "#9e4122";
    g.fillRect(12, 91, 478, 6);
    g.font = "bold 28px monospace";
    g.fillText("HIGH WATER   86", 146, 82);
    for (let i = 0; i < 44; i++)
      g.fillRect(12 + random() * 475, 94, random() * 4, random() ** 5 * 96);
    distress(g);
  });
  level(6.487, 1.5, -3.9, 2.28, 2.95, -Math.PI / 2);
  level(19.513, 1.51, -10.75, 2.25, 2.95, Math.PI / 2);

  // Hand-painted tag on the outside of the goods entrance.
  const tag = stamp((g) => {
    g.lineJoin = "round";
    g.lineCap = "round";
    const lines = new Path2D(
      "M28 193 Q100 132 164 65L77 239 191 146 161 211 253 77 211 198 304 108 243 243 M290 163 Q330 92 418 74 L333 161 413 123 361 194 457 157 M55 257 Q253 178 474 209 L408 226 M361 55l38-27 11 28 48-31-17 36",
    );
    for (const [color, width] of [
      ["#bd643f", 40],
      ["#191f22", 32],
      ["#b8c6b0", 17],
      ["#e1ddc4", 6],
    ]) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.globalAlpha = 0.85;
      g.stroke(lines);
    }
    g.fillStyle = "#171b20";
    for (let i = 0; i < 74; i++) {
      const x = 42 + random() * 407;
      g.fillRect(
        x,
        210 + 0.0006 * (x - 365) ** 2,
        random() * 3,
        random() ** 6 * 55,
      );
    }
    distress(g, 3100);
  });
  tag(5.3, 1.32, -23.482, 3.1, 1.72, 0);
  const forms = stamp((g) => {
    for (let i = 0; i < 8; i++) {
      g.save();
      g.translate(
        72 + 115 * (i % 4) + random() * 15,
        74 + 137 * Math.floor(i / 4),
      );
      g.rotate((random() - 0.5) * 0.18);
      g.fillStyle = ["#c2b89c", "#ae8967", "#999d8e"][i % 3];
      g.fillRect(-56, -61, 113, 136);
      g.fillStyle = "#343331";
      g.font = "bold 15px Arial";
      g.fillText(["DISPATCH", "ROSTER", "RETURNS"][i % 3], -47, -34);
      for (let j = 0; j < 14; j++)
        g.fillRect(-46, j * 6 - 20, 48 + random() * 46, 1.6);
      g.strokeStyle = "#93392b";
      g.lineWidth = 3;
      g.strokeRect(1, 36, 43, 21);
      g.restore();
    }
    distress(g, 780);
  });
  forms(-14.98, 1.57, -3.168, 1.57, 0.98, 0);
  forms(-8.81, 1.58, 9.167, 1.88, 1.12, Math.PI);

  const tyres = stamp((g) => {
    g.fillStyle = "#18191a";
    for (let i = 0; i < 4; i++) {
      g.save();
      g.translate(0, 35 + i * 76);
      g.rotate((random() - 0.5) * 0.065);
      for (let j = 0; j < 62; j++) {
        g.globalAlpha = 0.11 + random() * 0.19;
        g.fillRect(j * 9, 0, 6, 18);
      }
      for (let j = 0; j < 18; j++) {
        g.globalAlpha = random() * 0.12;
        g.fillRect(random() * 130, j, 220 + random() * 190, 2);
      }
      g.restore();
    }
    distress(g, 2400);
  });
  tyres(-12, 0.039, 4.7, 8.9, 2.6, 1.57, true);
  tyres(-11.49, 0.04, 1.55, 8.64, 2.35, -0.12, true);
  tyres(-12.12, 0.039, -1.26, 3.9, 2.6, 1.66, true);

  const freight = stamp((g) => {
    g.fillStyle = "#efe2c1";
    g.font = "bold 44px monospace";
    g.fillText("BR / 07", 34, 66);
    g.fillRect(34, 83, 425, 5);
    g.font = "bold 24px monospace";
    [
      "MAX. GR.   30 480 KG",
      "TARE        2 240 KG",
      "NET        28 240 KG",
      "CU. CAP.     33.2 M3",
    ].forEach((s, i) => g.fillText(s, 34, 128 + 31 * i));
    g.fillStyle = "#e9aa3c";
    g.fillRect(35, 250, 286, 44);
    g.fillStyle = "#28211a";
    g.fillText("CAUTION   2.6 M", 46, 281);
    distress(g);
  });
  freight(11, 1.42, 10.396, 1.48, 1.04, 0);
  freight(-5.98, 1.42, -7.604, 1.48, 1.04, 0);

  // Pair the concrete stencil and the enamel plate in one atlas cell.
  const loadingBay = stamp((g) => {
    g.save();
    g.translate(256, 96);
    g.scale(1.47, 1);
    g.textAlign = "center";
    g.font = "900 212px Arial, sans-serif";
    g.fillStyle = "rgba(231,221,193,.87)";
    g.fillText("02", 0, 76);
    g.clearRect(-61, -88, 5, 176);
    g.clearRect(56, -88, 5, 176);
    g.restore();
    g.fillStyle = "#b68a48";
    g.fillRect(6, 201, 500, 112);
    g.fillStyle = "#191d1e";
    g.fillRect(11, 205, 490, 78);
    g.fillStyle = "#e1c689";
    g.textAlign = "center";
    g.font = "bold 63px Arial, sans-serif";
    g.fillText("FREIGHT", 256, 267);
    g.fillStyle = "#433222";
    g.font = "bold 16px monospace";
    g.fillText("S O U T H   /   R E C E I V I N G", 256, 303);
    distress(g, 2400);
  });
  const signX = -9.26;
  loadingBay(-6.986, 1.86, 7.61, 1.89, 1.56, Math.PI / 2, false, 0.4, 1);
  box(yard, dark, signX, 2.56, 9.537, 1.59, 0.667, 0.08, 0.018);
  loadingBay(signX, 2.56, 9.581, 1.6, 0.666, 0, false, 0, 0.392);
  for (const x of [signX - 0.704, signX + 0.704])
    for (const y of [2.4, 2.757])
      rod(yard, galvanized, [x, y, 9.564], [x, y, 9.596], 0.021, 6);

  // The feed turns below the disconnect, then climbs into the cooler.
  for (const d of [0, 0.092]) {
    const x = -7.3 - d,
      y = 1.19 + d,
      tail = -9.49 + d;
    const run = new T.CurvePath();
    const p = (a, b) => new T.Vector3(a, b, 9.578);
    const line = (a, b, c, e) => run.add(new T.LineCurve3(p(a, b), p(c, e)));
    line(tail, 0.022, tail, y - 0.14);
    run.add(
      new T.QuadraticBezierCurve3(
        p(tail, y - 0.14),
        p(tail, y),
        p(tail + 0.14, y),
      ),
    );
    line(tail + 0.14, y, x - 0.15, y);
    run.add(
      new T.QuadraticBezierCurve3(p(x - 0.15, y), p(x, y), p(x, y + 0.15)),
    );
    line(x, y + 0.15, x, 3.89);
    mesh(yard, new T.TubeGeometry(run, 72, 0.03, 8), galvanized, 0, 0, 0);
    for (const yy of [1.73, 2.93, 3.62]) {
      box(yard, metal, x, yy, 9.549, 0.089, 0.048, 0.105);
      rod(yard, dark, [x, yy - 0.028, 9.578], [x, yy + 0.028, 9.578], 0.04, 8);
    }
  }
  for (const x of [-9.1, -8.34, -7.67])
    box(yard, metal, x, 1.236, 9.56, 0.051, 0.24, 0.12);
  for (const x of [-7.985, -7.831])
    rod(yard, dark, [x, 1.239, 9.578], [x, 1.63, 9.578], 0.031, 8);
  box(yard, dark, -7.908, 1.806, 9.589, 0.449, 0.629, 0.182, 0.025);
  box(yard, galvanized, -7.908, 1.806, 9.696, 0.421, 0.587, 0.047, 0.013);
  box(yard, metal, -7.908, 1.806, 9.719, 0.363, 0.536, 0.02);
  box(yard, dark, -7.783, 1.784, 9.74, 0.043, 0.134, 0.046);
  for (let i = 0; i < 4; i++)
    box(yard, dark, -7.936, 2.009 - i * 0.03, 9.735, 0.224, 0.011, 0.02);

  // The painted bay beside the warning plate. Position the bird close to
  // the concrete face so both details pick up the wall's seams and light.
  paint(22.67, 1.93, 5.572, 3.94, 2.43, Math.PI, (g) => {
    g.globalAlpha = 0.71;
    g.shadowBlur = 4;
    for (const [color, path] of [
      [
        "#9d4c30",
        "M274 44L290 2L306 44ZM398 134L452 150L398 166ZM182 134L128 150L182 166ZM377 82L403 37L358 63ZM203 82L177 37L222 63ZM377 218L403 263L358 237ZM203 218L177 263L222 237Z",
      ],
      [
        "#be8038",
        "M180 150a110 110 0 1 0 220 0a110 110 0 1 0 -220 0ZM236 230h16v52a8 8 0 0 1 -16 0ZM300 240h14v66a7 7 0 0 1 -14 0ZM340 220h12v40a6 6 0 0 1 -12 0Z",
      ],
      [
        "#2e312b",
        "M92 286L134 236L132 228L152 206L179 190L204 165L250 143L288 129L352 80L350 110L378 120L310 160L279 203L238 235L195 254L163 263L148 262ZM199 176L227 93L258 53L350 18L328 47L358 46L326 80L356 84L320 102L344 116L300 128L306 146L262 168ZM240 192L300 180L382 190L446 226L402 228L422 244L378 240L388 258L338 242L296 232Z",
      ],
      [
        "#294c72",
        "M246 196L300 186L380 196L430 222L392 222L410 238L372 234L380 250L340 236L300 226Z",
      ],
      [
        "#3d7399",
        "M140 242L138 230L156 211L182 196L207 171L253 149L292 135L346 91L344 114L367 121L305 155L274 198L235 229L193 248L163 257L150 256Z",
      ],
      [
        "#995745",
        "M150 256L163 257L193 248L235 229L274 198L305 155L300 147L270 172L252 184L228 196L205 221L186 228L167 244ZM146 246L172 230L196 222L190 230L166 240Z",
      ],
      [
        "#5197a4",
        "M205 172L232 96L262 58L338 26L318 52L346 50L318 76L344 82L310 100L332 112L294 124L300 140L262 160Z",
      ],
      [
        "#afbbb0",
        "M214 160L236 104L252 84L240 120L226 156ZM262 64L326 34L300 52L270 74ZM244 140L276 100L300 92L268 124Z",
      ],
      [
        "#2e312b",
        "M161 224a7 7 0 1 0 14 0a7 7 0 1 0 -14 0ZM148 238L164 220L172 228Z",
      ],
      [
        "#c7c0a9",
        "M160 250L186 246L181 234ZM187 221L199 203L214 208ZM170 220a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z",
      ],
    ]) {
      g.fillStyle = color;
      g.shadowColor = color + "48";
      g.fill(new Path2D(path));
    }
    g.shadowBlur = 0;
    g.shadowColor = "transparent";
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    let grain = 78;
    const wear = () =>
      (grain = (Math.imul(grain, 1664525) + 1013904223) >>> 0) / 4294967296;
    // Fine, irregular pores where the spray failed to reach the substrate,
    // with deeper losses where rain runs down the painted surface.
    for (let i = 0; i < 6300; i++) {
      const x = wear() * 512,
        y = wear() * 320;
      const worn =
        (Math.sin(x * 0.11) + Math.cos(x * 0.045 + y * 0.13)) * 0.25 + 0.5;
      const size = 0.38 + worn * wear() ** 3 * 3.2;
      g.globalAlpha = 0.1 + wear() * 0.58 * worn;
      g.beginPath();
      g.ellipse(
        x,
        y,
        size,
        size * (0.32 + wear()),
        wear() * Math.PI,
        0,
        Math.PI * 2,
      );
      g.fill();
    }
    // Broad, faint washouts soften the painted fill where the wall takes rain.
    for (let i = 0; i < 230; i++) {
      const x = wear() * 512,
        y = wear() * 320;
      const radius = 3 + wear() ** 2 * 26;
      const runoff = g.createRadialGradient(x, y, 0, x, y, radius);
      runoff.addColorStop(0, "#0003");
      runoff.addColorStop(1, "#0000");
      g.globalAlpha = 0.8;
      g.fillStyle = runoff;
      g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    g.globalAlpha = 1;
    const damp = g.createLinearGradient(0, 205, 0, 320);
    damp.addColorStop(0, "#0000");
    damp.addColorStop(1, "#0008");
    g.fillStyle = damp;
    g.fillRect(0, 205, 512, 115);
  });

  // The turbine foundation was marked before the new feed was installed.
  const stencil = stamp((g) => {
    g.fillStyle = "#e0c378";
    g.font = "900 118px sans-serif";
    g.fillText("T – 04", 22, 151, 430);
    g.font = "bold 44px monospace";
    g.fillText("CLOSE INLET", 28, 220);
    g.fillRect(22, 241, 436, 8);
    g.clearRect(285, 0, 6, 230);
    g.clearRect(40, 0, 5, 178);
    distress(g, 9500);
  });
  stencil(9.05, 0.31, -8.554, 0.97, 0.49, 0);
  stencil(11.93, 0.31, -10.65, 0.91, 0.46, Math.PI / 2);
  const warning = stamp((g) => {
    g.fillStyle = "#312e28";
    g.fillRect(4, 4, 504, 312);
    g.fillStyle = "#d4cdbc";
    g.fillRect(12, 12, 488, 296);
    g.fillStyle = "#952c1c";
    g.fillRect(23, 21, 466, 88);
    g.fillStyle = "#ebe0cf";
    g.font = "900 76px sans-serif";
    g.fillText("DANGER", 61, 95);
    g.fillStyle = "#201e19";
    g.font = "900 48px sans-serif";
    g.fillText("HIGH VOLTAGE", 42, 175);
    g.font = "bold 33px sans-serif";
    g.fillText("ISOLATE BEFORE", 100, 225);
    g.fillText("SERVICING", 152, 270);
    distress(g, 3200);
  });
  for (const z of [-9.99, -4.01])
    warning(18.737, 1.58, z, 0.45, 0.278, -Math.PI / 2);
}
