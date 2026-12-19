import * as T from "three";

// Hand-painted traces of the crew who kept the station running.
// Transparent canvas decals are kept just proud of the concrete face and are
// added before the scene's geometry batching pass.
export function markings(yard) {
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
    return (x, y, z, w, h, rot, flat = false) => {
      const plane = new T.PlaneGeometry(w, h);
      const uv = plane.attributes.uv;
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, (u + uv.getX(i)) / 4, (2 - v + uv.getY(i)) / 3);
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
  // Old flow arrows brushed directly onto the turbine annex: a quiet local cue.
  paint(-14.012, 3.05, -18.8, 2.5, 1.28, -Math.PI / 2, (g, W, H) => {
    g.lineCap = "round";
    g.lineJoin = "round";
    g.strokeStyle = "rgba(190,139,67,.72)";
    g.lineWidth = 23;
    g.beginPath();
    g.moveTo(70, 95);
    g.lineTo(300, 95);
    g.lineTo(270, 67);
    g.moveTo(300, 95);
    g.lineTo(270, 124);
    g.stroke();
    g.strokeStyle = "rgba(62,73,61,.72)";
    g.lineWidth = 15;
    g.beginPath();
    g.moveTo(105, 208);
    g.lineTo(412, 208);
    g.stroke();
    g.font = "bold 35px sans-serif";
    g.fillStyle = "rgba(62,73,61,.8)";
    g.fillText("INTAKE  →", 105, 195);
    // Scuffed paint flecks, deterministic irregularity.
    for (let i = 0; i < 55; i++) {
      let q = (i * 137.5) % 512,
        r = (i * 83.7) % 320;
      g.clearRect(q, r, 2 + (i % 5) * 2, 2 + (i % 3) * 2);
    }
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
  tag(-6.986, 1.59, 7.18, 3.44, 1.95, Math.PI / 2);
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

  // Shift crew's kingfisher, on the apron side of Freight.
  paint(-8.53, 1.85, 9.514, 2.94, 2.05, 0, (g) => {
    g.globalAlpha = 0.85;
    g.fillStyle = "#cf5c30";
    g.beginPath();
    g.arc(268, 152, 121, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 45; i++)
      g.fillRect(190 + random() * 151, 224, random() * 4, random() * 75);
    for (const [color, path] of [
      [
        "#16232a",
        "M20 38L184 74 266 131 335 82 467 46 400 119 345 148 359 181 477 260 337 207 301 229 229 195 100 208 144 177 72 146 153 139 65 104 141 112Z",
      ],
      ["#478481", "M276 137L342 91 438 60 367 108 304 140 395 110 342 137Z"],
      [
        "#e5d5ad",
        "M319 190L263 177 178 110 71 60 176 85 278 152 324 157 347 184 330 181 318 212 297 218 258 197Z",
      ],
      ["#498f91", "M102 112L192 128 252 181 140 190 178 171 116 151 206 163Z"],
      ["#d78148", "M225 179L284 194 299 214Z"],
      ["#e5d5ad", "M354 188L426 234 343 195Z"],
      ["#16232a", "M286 164L321 167 338 180 303 177Z"],
      ["#edb253", "M312 169L321 170 318 175 312 174Z"],
    ]) {
      g.fillStyle = color;
      g.fill(new Path2D(path));
    }
    distress(g, 4700);
  });

  // The same crew's smaller diving bird, just above the spillway channel.
  paint(23.58, 1.98, 5.56, 4.28, 2.65, Math.PI, (g) => {
    g.globalAlpha = 0.79;
    for (const [color, path] of [
      [
        "#D9480F",
        "M274 44L290 2L306 44ZM398 134L452 150L398 166ZM182 134L128 150L182 166ZM377 82L403 37L358 63ZM203 82L177 37L222 63ZM377 218L403 263L358 237ZM203 218L177 263L222 237Z",
      ],
      [
        "#F7931E",
        "M180 150a110 110 0 1 0 220 0a110 110 0 1 0 -220 0ZM236 230h16v52a8 8 0 0 1 -16 0ZM300 240h14v66a7 7 0 0 1 -14 0ZM340 220h12v40a6 6 0 0 1 -12 0Z",
      ],
      [
        "#111111",
        "M92 286L134 236L132 228L152 206L179 190L204 165L250 143L288 129L352 80L350 110L378 120L310 160L279 203L238 235L195 254L163 263L148 262ZM199 176L227 93L258 53L350 18L328 47L358 46L326 80L356 84L320 102L344 116L300 128L306 146L262 168ZM240 192L300 180L382 190L446 226L402 228L422 244L378 240L388 258L338 242L296 232Z",
      ],
      [
        "#0D47A1",
        "M246 196L300 186L380 196L430 222L392 222L410 238L372 234L380 250L340 236L300 226Z",
      ],
      [
        "#1E88E5",
        "M140 242L138 230L156 211L182 196L207 171L253 149L292 135L346 91L344 114L367 121L305 155L274 198L235 229L193 248L163 257L150 256Z",
      ],
      [
        "#C2410C",
        "M150 256L163 257L193 248L235 229L274 198L305 155L300 147L270 172L252 184L228 196L205 221L186 228L167 244ZM146 246L172 230L196 222L190 230L166 240Z",
      ],
      [
        "#29B6F6",
        "M205 172L232 96L262 58L338 26L318 52L346 50L318 76L344 82L310 100L332 112L294 124L300 140L262 160Z",
      ],
      [
        "#B3E5FC",
        "M214 160L236 104L252 84L240 120L226 156ZM262 64L326 34L300 52L270 74ZM244 140L276 100L300 92L268 124Z",
      ],
      [
        "#111111",
        "M161 224a7 7 0 1 0 14 0a7 7 0 1 0 -14 0ZM148 238L164 220L172 228Z",
      ],
      [
        "#FFFFFF",
        "M160 250L186 246L181 234ZM187 221L199 203L214 208ZM170 220a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z",
      ],
    ]) {
      g.fillStyle = color;
      g.fill(new Path2D(path));
    }
    distress(g, 4100);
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
