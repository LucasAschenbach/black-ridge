import * as T from "three";

// Sweep the section between the inner shroud and the outer retaining ring.
// Coordinates are fractions of one blade pitch and axial depth in metres.
// The leading edge rolls back under the suction side of the vane.
const section = [
  [-0.52, -0.24],
  [-0.385, -0.191],
  [-0.18, -0.147],
  [0.09, -0.116],
  [0.31, -0.101],
  [0.43, -0.097],
  [0.492, -0.099],
  [0.513, -0.106],
  [0.49, -0.115],
  [0.427, -0.121],
  [0.2, -0.134],
  [-0.1, -0.162],
  [-0.36, -0.208],
  [-0.52, -0.248],
];

export function impeller(count) {
  const pos = [],
    uv = [],
    index = [],
    ring = section.length;
  const pitch = (2 * Math.PI) / count;
  for (let k = 0; k < count; k++) {
    for (let i = 0; i <= 7; i++) {
      const span = i / 7,
        radius = 0.547 + 0.855 * span;
      const sweep = k * pitch + 0.197 * span - 0.109 * span * span - 0.026;
      const base = pos.length / 3;
      for (let j = 0; j < ring; j++) {
        const [u, z] = section[j];
        const d = sweep + pitch * u * (0.867 + 0.037 * span);
        // Taper the inlet and bury the blade ends inside both raceways.
        const edge = Math.abs(2 * span - 1);
        pos.push(
          Math.cos(d) * radius,
          Math.sin(d) * radius,
          z - 0.035 * edge ** 5 - 0.023 * span * u,
        );
        uv.push(j / (ring - 1), span);
        if (i > 0) {
          const a = base + j,
            b = base + ((j + 1) % ring);
          index.push(a - ring, a, b - ring, b - ring, a, b);
        }
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// Stencil on the existing inspection cover. Keep the paint within the
// retaining lip, with two narrow bridges and worn-through enamel.
export function bearingStamp() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const c = canvas.getContext("2d");
  c.textAlign = "center";
  c.fillStyle = "#dad3b8";
  c.font = "900 266px Arial";
  c.fillText("04", 256, 346, 322);
  c.fillRect(139, 380, 234, 3);
  c.font = "bold 23px monospace";
  c.fillText("BR  •  104-63", 256, 415);
  c.fillText("UNIT", 256, 122);
  c.clearRect(173, 138, 9, 221);
  c.clearRect(330, 138, 9, 221);
  let seed = 391;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  c.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 3130; i++) {
    c.globalAlpha = 0.21 + rand() * 0.78;
    const r = rand() ** 3 * 5 + 0.62;
    c.fillRect(rand() * 512, rand() * 512, r, r * rand() * 1.84);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return new T.Mesh(
    new T.PlaneGeometry(0.543, 0.543),
    new T.MeshStandardMaterial({
      map,
      transparent: true,
      opacity: 0.81,
      depthWrite: false,
      roughness: 0.65,
    }),
  );
}
