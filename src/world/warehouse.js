import { paintLine } from "./materials/floor-paint.js";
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
  normalMap.format = roughnessMap.format = T.RGFormat;
  // Match the albedo footprint on oblique floors and corrugated walls.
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
  {
    yard,
    world,
    box,
    solid,
    wall,
    metal,
    sheet,
    stripe,
    rod,
    label,
    road,
    paint,
  },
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
    accent = warm ? paint : 0x49b4ca;
  const lamp = new T.MeshBasicMaterial({
    color: new T.Color(warm ? 0xffda9a : 0xacf0ff).multiplyScalar(2.8),
  });
  const interiorSteel =
    warm && cladding("corrugated_iron_02", 0x9d7150, 4, 1.4, 0.26, 0.86);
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
      beam(metal, post + k * 0.095, 2.018, face, 0.071, 3.962, 0.37);
      const base = warm ? 0.053 : 0.016;
      beam(metal, post + k * 0.032, base, face, 0.237, 0.034, 0.528);
      for (const dz of [-0.203, 0.203])
        rod(
          yard,
          sheet,
          [post + k * 0.111, base + 0.015, face + dz],
          [post + k * 0.111, base + 0.036, face + dz],
          0.02,
          6,
        );
      for (const h of [0.64, 1.085, 1.53])
        beam(stripe, post, h, face, 0.19, 0.173, 0.54);
    }
    lintel(x, face, w, t);
    const signX = x + 1 + side * 3.46;
    const surface = face - sign * t * 0.5;
    const inside = surface - sign * 0.042;
    const enamel = surface - sign * 0.027;
    // Keep the painted lettering on a rigid panel with real standoffs
    // and fixings at the four corner marks in the artwork.
    beam(
      metal,
      signX,
      2.42,
      surface - sign * 0.017,
      2.174,
      1.139,
      0.017,
      0.006,
    );
    for (const dx of [-1.012, 1.012])
      for (const dy of [-0.495, 0.495]) {
        beam(
          metal,
          signX + dx,
          2.42 + dy,
          surface - sign * 0.004,
          0.072,
          0.066,
          0.023,
        );
        rod(
          yard,
          sheet,
          [signX + dx, 2.42 + dy, enamel + sign * 0.004],
          [signX + dx, 2.42 + dy, enamel - sign * 0.01],
          0.016,
          6,
        );
      }
    const panel = new T.Mesh(new T.PlaneGeometry(2.16, 1.125), notice);
    panel.position.set(signX, 2.42, enamel);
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
    // Let the steel return face clear the concrete opening instead of
    // sharing its plane. Set the jamb on a grouted, bolted base plate.
    beam(metal, edge, 2.01, post, 0.54, 3.94, 0.19);
    beam(wall, edge, 0.024, post, 0.62, 0.072, 0.248);
    beam(metal, edge, 0.069, post, 0.62, 0.024, 0.254);
    for (const h of [0.62, 1.03, 1.44])
      beam(stripe, edge, h, post, 0.55, 0.168, 0.197);
    const reveal = post - k * 0.1;
    for (const y of [2.28, 3.31]) {
      beam(metal, edge + side * 0.041, y, reveal, 0.32, 0.155, 0.022);
      for (const a of [-0.088, 0.169])
        rod(
          yard,
          sheet,
          [edge + a * side, y, reveal],
          [edge + a * side, y, reveal - k * 0.031],
          0.022,
          6,
        );
    }
    for (const a of [-0.244, 0.244])
      rod(
        yard,
        sheet,
        [edge + a, 0.078, post - k * 0.113],
        [edge + a, 0.104, post - k * 0.113],
        0.025,
        6,
      );
  }
  lintel(edge - (side * t) / 2, z, t, d);
  beam(metal, edge, 3.85, z, 0.7, 0.36, 4.6);
  beam(lamp, edge, 3.64, z, 0.25, 0.06, 3.95);

  // Share the yard's wet material and mirror pass, but keep the original
  // pour height so the drain grates and tread plates remain flush.
  if (warm) {
    const floor = beam(road, x, 0.018, z, w, 0.035, d);
    floor.geometry = floor.geometry.clone();
    const tex = floor.geometry.attributes.uv;
    for (let i = 0; i < tex.count; i++)
      tex.setXY(i, (tex.getX(i) * w) / 70, (tex.getY(i) * d) / 64);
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
      for (let j = 0; j < 3; j++) {
        const height = [0.19, 1.52, 3.38][j];
        beam(j === 1 ? accent : metal, cx, height, cz, 1.69, 0.1, 3.8);
        if (j === 0)
          for (let i = 0; i < 16; i++)
            beam(
              i % 3 ? 0x20272a : 0x2a3235,
              cx + side * 0.81,
              0.32 + i * 0.074,
              cz,
              0.062,
              0.046,
              3.3,
            ).rotation.z = 0.39;
      }
    }
  if (warm) {
    const lowMainY = 4.19;
    for (let i = 0; i < 3; i++) {
      const px = x - 1.45 + i * 0.3;
      rod(
        yard,
        i ? metal : accent,
        [px, lowMainY, z - d / 2 + t * 0.5],
        [px, lowMainY, z + d / 2 - t * 0.5],
        0.094,
      );
      for (const k of [-1, 1]) {
        const face = z + k * (d / 2 - t);
        rod(
          yard,
          metal,
          [px, lowMainY, face + k * 0.028],
          [px, lowMainY, face - k * 0.084],
          0.133,
          16,
        );
      }
    }
  }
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
