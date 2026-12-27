import * as T from "three";

const x = -3.03;
const z = 14.79;
const faceHeight = 0.02;
const slotOffset = 0.032;
const frameRadius = 0.478;
export const apronSteamOutlet = [x, faceHeight, z];

// Keep loose paving fragments beside the seam so they cannot intersect the lid.
export function besideApronCover(px, pz, padding) {
  const dx = px - x;
  const dz = pz - z;
  const clearance = frameRadius + 0.014 + padding;
  if (Math.hypot(dx, dz) >= clearance) return [px, pz];
  const angle = Math.atan2(dz, dx);
  return [x + clearance * Math.cos(angle), z + clearance * Math.sin(angle)];
}

function castGrain() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 31532;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < size * size; i++) {
    const u = i % size;
    const v = Math.floor(i / size);
    const casting = Math.sin(u * 0.2 + v * 0.08) * Math.cos(v * 0.31);
    const wash = Math.cos(v * 0.156 + Math.sin(u * 0.076 + v * 0.025) * 2);
    const oxide = Math.max(0, wash + random() - 0.74) * 38;
    // Iron darkens where runoff collects at the edge of the casting.
    const r = Math.hypot(u - 128, v - 128);
    const grime = T.MathUtils.smoothstep(r + 3 * wash, 87, 102);
    const level = T.MathUtils.clamp(
      139 +
        casting * 21 +
        wash * 24 +
        random() * 55 -
        random() ** 8 * 99 -
        55 * grime,
      oxide,
      231,
    );
    data[4 * i] = level + 0.36 * oxide;
    data[4 * i + 1] = level - 0.38 * oxide;
    data[4 * i + 2] = level - 0.9 * oxide;
    data[4 * i + 3] = 255;
  }
  const texture = new T.DataTexture(data, size, size);
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function pavementSeam() {
  const geometry = new T.RingGeometry(0.448, 0.556, 96, 4).rotateX(
    -Math.PI / 2,
  );
  const p = geometry.attributes.position;
  const colors = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const a = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const edge = (r - 0.448) / 0.108;
    const aggregate = 0.5 * (Math.cos(a * 31) + Math.sin(a * 19));
    const width = 1 + edge * aggregate * 0.061;
    p.setXYZ(i, x * width, 0.003, z * width);
    colors.set(
      [1, 1, 1, Math.max(0, 1 - edge) ** 1.4 * (0.87 + aggregate * 0.12)],
      4 * i,
    );
  }
  geometry.setAttribute("color", new T.BufferAttribute(colors, 4));
  return geometry;
}

function slot(x, z, width, length) {
  const r = length / 2;
  const straight = width / 2 - r;
  const path = new T.Path();
  path.moveTo(x - straight, -z - r);
  path.absarc(x + straight, -z, r, -Math.PI / 2, Math.PI / 2, false);
  path.absarc(x - straight, -z, r, Math.PI / 2, Math.PI * 1.5, false);
  path.closePath();
  return path;
}

export function apronServiceCover(yard) {
  const cover = new T.Group();
  cover.name = "Apron steam inspection cover";
  cover.position.set(x, 0, z);
  yard.add(cover);
  const grain = castGrain();
  const iron = new T.MeshStandardMaterial({
    color: 0x393631,
    metalness: 0.54,
    roughness: 0.82,
    roughnessMap: grain,
    map: grain,
    bumpMap: grain,
    bumpScale: 0.0045,
  });
  const worn = iron.clone();
  worn.color.setHex(0x534c41);
  worn.roughness = 0.68;
  const seal = new T.MeshStandardMaterial({
    color: 0x1d1b19,
    roughness: 0.86,
  });
  const recess = new T.MeshStandardMaterial({
    color: 0x101212,
    roughness: 0.86,
  });

  const add = (geometry, material) => {
    const positions = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, positions.getX(i) + 0.5, positions.getZ(i) + 0.5);
    }
    const mesh = new T.Mesh(geometry, material);
    mesh.receiveShadow = true;
    cover.add(mesh);
    return mesh;
  };
  const turn = (profile, material) =>
    add(
      new T.LatheGeometry(
        profile.map(([r, h]) => new T.Vector2(r, h)),
        72,
      ),
      material,
    );

  add(
    pavementSeam(),
    new T.MeshBasicMaterial({
      color: 0x151210,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    }),
  );

  // The sleeve disappears into the slab. Only the worn bevel stands proud.
  turn(
    [
      [frameRadius, -0.008],
      [0.471, 0.0015],
      [0.457, 0.005],
      [0.441, 0.004],
      [0.431, -0.008],
    ],
    seal,
  );
  turn(
    [
      [0.459, 0.002],
      [0.451, 0.007],
      [0.439, 0.015],
      [0.426, 0.02],
      [0.413, 0.02],
      [0.402, 0.016],
      [0.398, 0.006],
    ],
    worn,
  );
  const well = new T.CircleGeometry(0.448, 72).rotateX(-Math.PI / 2);
  add(well, recess).position.y = 0.003;

  const lid = new T.Shape();
  lid.absarc(0, 0, 0.389, 0, 2 * Math.PI, false);
  lid.holes.push(
    slot(0, -slotOffset, 0.093, 0.023),
    slot(0, slotOffset, 0.093, 0.023),
    slot(-0.219, 0, 0.054, 0.019),
    slot(0.219, 0, 0.054, 0.019),
  );
  const plate = new T.ExtrudeGeometry(lid, {
    depth: 0.009,
    bevelThickness: 0.0015,
    bevelSize: 0.0015,
    bevelSegments: 1,
    curveSegments: 24,
  }).rotateX(-Math.PI / 2);
  add(plate, iron).position.y = faceHeight - 0.0105;
  turn(
    [
      [0.369, 0.019],
      [0.367, 0.024],
      [0.36, 0.025],
      [0.354, 0.022],
      [0.351, 0.019],
    ],
    worn,
  );
  turn(
    [
      [0.114, 0.019],
      [0.11, 0.024],
      [0.104, 0.024],
      [0.1, 0.019],
    ],
    iron,
  );

  // Cast traction lugs and radial ribs leave the vent and lifting slots clear.
  const tread = new T.BoxGeometry(0.046, 0.008, 0.016);
  const rib = new T.BoxGeometry(0.064, 0.009, 0.012);
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    const lug = add(tread, i % 4 === 1 ? worn : iron);
    lug.position.set(
      Math.cos(a) * 0.324,
      faceHeight + 0.001,
      Math.sin(a) * 0.324,
    );
    lug.rotation.y = -a + 0.5;
  }
  for (const side of [-1, 1]) {
    for (let j = -2; j <= 2; j++) {
      for (const width of [0.169, 0.253]) {
        const raised = add(rib, iron);
        raised.position.set(j * 0.072, faceHeight + 0.001, side * width);
        raised.rotation.y = side * (j % 2 ? 0.56 : -0.56);
      }
    }
  }
}
