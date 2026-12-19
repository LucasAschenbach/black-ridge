import { finishSlab, paintLine } from "./floor-paint.js";
import * as T from "three";

const textureLoader = new T.TextureLoader();
function hallTexture(file, repeatX, repeatY) {
  const texture = textureLoader.load(`/assets/${file}`);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  return texture;
}

function cladding(name, color, rx, ry, metalness, strength) {
  // Sharing the standard material program measured faster than a custom
  // packed-channel decoder on the apron and hall camera paths.
  const normalMap = hallTexture(name + "_nor_gl_1k.jpg", rx, ry);
  const roughnessMap = hallTexture(name + "_rough_1k.jpg", rx, ry);
  normalMap.colorSpace = roughnessMap.colorSpace = T.NoColorSpace;
  normalMap.anisotropy = roughnessMap.anisotropy = 2;
  return new T.MeshStandardMaterial({
    color,
    metalness,
    normalMap,
    roughnessMap,
    normalScale: new T.Vector2(strength, strength),
    map: hallTexture(name + "_diff_1k.jpg", rx, ry),
  });
}

export function fitWarehouse(
  { yard, world, box, solid, wall, metal, sheet, stripe, rod, label },
  x,
  z,
  w,
  h,
  d,
  num,
) {
  const side = -Math.sign(x),
    edge = x + (side * w) / 2,
    t = 0.32,
    opening = 4;
  const warm = side > 0,
    accent = warm ? 0xe9a441 : 0x49b4ca;
  const lamp = new T.MeshBasicMaterial({
    color: new T.Color(warm ? 0xffda9a : 0xacf0ff).multiplyScalar(2.8),
  });
  const interiorSteel =
    warm && cladding("corrugated_iron_02", 0x9d7150, 4, 1.4, 0.26, 0.86);
  const concrete =
    warm && cladding("concrete_floor", 0xb7a58f, 4, 4.33, 0, 1.05);
  const notice = placard(warm);
  const beam = (m, ...a) => box(yard, m, ...a);
  const lintel = (a, b, width, depth) =>
    beam(wall, a, 4.17, b, width, 0.34, depth);
  // Open loading doors at both ends, plus a cross-aisle into the yard.
  for (const sign of [-1, 1]) {
    const face = z + (sign * (d - t)) / 2;
    for (const k of [-1, 1]) {
      const length = (w - opening) / 2 - k;
      solid(wall, x + 1 + (k * (opening + length)) / 2, 2, face, length, 4, t);
      const post = x + 1 + k * 2.08;
      beam(metal, post, 2, face, 0.18, 4, 0.53);
      for (let j = 0; j < 4; j++)
        beam(stripe, post, 0.3 + j * 0.43, face, 0.19, 0.21, 0.54);
    }
    lintel(x, face, w, t);
    const signX = x + 1 + side * 3.46;
    const inside = face - sign * (t * 0.5 + 0.042);
    const panel = new T.Mesh(new T.PlaneGeometry(2.16, 1.125), notice);
    panel.position.set(signX, 2.42, inside);
    panel.rotation.y = sign > 0 ? Math.PI : 0;
    yard.add(panel);
    for (const yy of [0.32, 0.54, 0.69]) {
      rod(
        yard,
        metal,
        [signX - 1.28, yy, inside - sign * 0.085],
        [signX + 1.28, yy, inside - sign * 0.085],
        0.045,
      );
    }
    for (const xx of [-1, 1])
      beam(metal, signX + xx, 0.51, inside - sign * 0.09, 0.065, 0.58, 0.13);
    beam(metal, signX, 3.26, inside - sign * 0.07, 1.55, 0.12, 0.25);
    beam(lamp, signX, 3.19, inside - sign * 0.11, 1.36, 0.045, 0.155);

    beam(metal, x + 1, 3.85, face, 4.1, 0.38, 0.6);
    beam(lamp, x + 1, 3.64, face, 2.9, 0.06, 0.14);
  }
  if (warm) solid(wall, x - (side * (w - t)) / 2, 2.15, z, t, 4.3, d);
  else
    for (const k of [-1, 1])
      solid(wall, x + (w - t) / 2, 2.15, z + k * 4, t, 4.3, 4);
  for (const k of [-1, 1]) {
    const length = (d - 4.4) / 2;
    solid(
      wall,
      edge - (side * t) / 2,
      2,
      z + k * (2.2 + length / 2),
      t,
      4,
      length,
    );
    const post = z + k * 2.28;
    beam(metal, edge, 2, post, 0.54, 4, 0.16);
    for (let j = 0; j < 5; j++)
      beam(stripe, edge, 0.27 + j * 0.41, post, 0.55, 0.2, 0.18);
  }
  lintel(edge - (side * t) / 2, z, t, d);
  beam(metal, edge, 3.85, z, 0.7, 0.36, 4.6);
  beam(lamp, edge, 3.64, z, 0.25, 0.06, 3.95);

  if (warm) beam(concrete, x, 0.018, z, w, 0.035, d);
  const joint = new T.MeshStandardMaterial({
    color: 0x373431,
    roughness: 0.95,
  });
  if (warm) {
    finishSlab(concrete);
    for (const dz of [-4, 0, 4]) beam(joint, x, 0.036, z + dz, w, 0.001, 0.016);
    for (const dx of [-3, 3]) beam(joint, x + dx, 0.036, z, 0.018, 0.001, d);
  }
  for (const k of [-1, 1])
    for (let i = 0; i < 5; i++)
      paintLine(
        x + 0.14 + 0.42 * i,
        z + k * (d * 0.5 - 0.72),
        0.15,
        0.68,
        k * 0.52,
      );
  // Corrugated inner lining on the blind wall, with a painted curb and
  // regularly spaced steel uprights that break up the large flat surface.
  const blindWall = x - side * (w / 2 - t);
  if (warm) {
    beam(
      interiorSteel,
      blindWall + side * 0.025,
      2.48,
      z,
      0.045,
      3.85,
      d - 0.2,
    );
    beam(metal, blindWall + side * 0.07, 0.48, z, 0.12, 0.48, d - 0.3);
    for (let j = -d / 2 + 0.5; j < d / 2; j += 1.35) {
      beam(metal, blindWall + side * 0.08, 2.35, z + j, 0.12, 3.75, 0.075);
      beam(sheet, blindWall + side * 0.09, 4.32, z + j, 0.16, 0.12, 0.14);
    }
  }
  // Loading lanes run into each bay and terminate before the dock edge.
  for (const k of [-1, 1]) {
    paintLine(x + k * (w / 2 - 0.38), z, 0.07, d - 1.2);
    beam(
      metal,
      x + k * (w / 2 - 0.22),
      warm ? 0.0445 : 0.009,
      z,
      0.06,
      0.018,
      d - 1.2,
    );
  }
  for (const k of [-1, 1]) {
    paintLine(x + 1 + k * 1.72, z, 0.09, d);
  }
  if (warm)
    for (const k of [-1, 1]) {
      const cx = x - side * 4.25,
        cz = z + 3 * k;
      solid(metal, cx, 1.72, cz, 1.6, 3.44, 3.7);
      for (let j = 0; j < 4; j++) {
        beam(accent, cx, 0.25 + j * 0.9, cz, 1.69, 0.1, 3.8);
        for (let i = 0; i < 8; i++)
          beam(
            0x242c30,
            cx + side * 0.81,
            0.38 + j * 0.9 + i * 0.069,
            cz,
            0.04,
            0.032,
            3.3,
          );
      }
    }
  if (warm)
    for (let i = 0; i < 3; i++)
      rod(
        yard,
        i ? metal : accent,
        [x - 1.45 + i * 0.3, 4.19, z - d / 2],
        [x - 1.45 + i * 0.3, 4.19, z + d / 2],
        0.094,
      );
  label(
    num,
    edge - side * 0.36,
    2.57,
    z + 3.74,
    2.45,
    2.1,
    "#303338",
    (-side * Math.PI) / 2,
  );
  label(
    warm ? "FREIGHT" : "TURBINE",
    edge + side * 0.04,
    4.34,
    z,
    3.75,
    0.49,
    "#25313b",
    (side * Math.PI) / 2,
  );
}

// Screen-printed bay placards with chipped enamel and fixings. Each hall
// uses one drawing for both end walls and keeps the doorway unobstructed.
function placard(warm) {
  const c = document.createElement("canvas");
  c.width = 768;
  c.height = 400;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ded9c9";
  ctx.fillRect(0, 0, 768, 400);
  ctx.fillStyle = "#20282a";
  ctx.fillRect(10, 10, 748, 380);
  ctx.fillStyle = warm ? "#dfa441" : "#6bb3bf";
  ctx.fillRect(20, 20, 728, 80);
  ctx.fillStyle = "#171c20";
  ctx.font = "bold 46px Arial";
  ctx.fillText("BLACK RIDGE    /    LOGISTICS", 43, 76, 666);
  ctx.fillStyle = "#f8f1d9";
  ctx.font = "900 164px Arial";
  ctx.fillText(warm ? "02" : "04", 35, 266);
  ctx.font = "bold 68px Arial";
  ctx.fillText(warm ? "FREIGHT" : "TURBINE", 282, 198);
  ctx.font = "bold 42px Arial";
  ctx.fillText(warm ? "GOODS IN" : "SERVICE BAY", 286, 256);
  ctx.fillRect(38, 289, 690, 3);
  ctx.font = "bold 38px Arial";
  ctx.fillText("KEEP ACCESS CLEAR", 43, 352);
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(552 + i * 20, 311);
    ctx.transform(1, 0, -0.42, 1, 0, 0);
    ctx.fillRect(0, 0, 10, 48);
    ctx.restore();
  }
  for (let i = 0; i < 5200; i++) {
    ctx.fillStyle = i % 2 ? "#13161936" : "#e3d1ac30";
    ctx.fillRect(
      Math.random() * 768,
      Math.random() * 400,
      1 + Math.random() * 4,
      Math.random() * 3,
    );
  }
  for (const x of [24, 744])
    for (const y of [24, 376]) {
      ctx.fillStyle = "#807868";
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  const map = new T.CanvasTexture(c);
  map.anisotropy = 8;
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ map, roughness: 0.64, metalness: 0.16 });
}
