import * as T from "three";

// Hand-painted traces of the crew who kept the station running.
// Transparent canvas decals are kept just proud of the concrete face and are
// added before the scene's geometry batching pass.
export function markings(yard) {
  function paint(x, y, z, w, h, rot, draw) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 320;
    const g = c.getContext("2d");
    draw(g, c.width, c.height);
    const map = new T.CanvasTexture(c);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 8;
    const m = new T.MeshStandardMaterial({
      map,
      transparent: true,
      alphaTest: 0.025,
      side: T.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      depthWrite: false,
    });
    const o = new T.Mesh(new T.PlaneGeometry(w, h), m);
    o.position.set(x, y, z);
    o.rotation.y = rot;
    yard.add(o);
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
}
