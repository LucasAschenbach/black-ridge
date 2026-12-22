import * as T from "three";
import { pallet } from "./pallet.js";
import { transformer } from "./transformer.js";
import { freightLabels } from "./freight-label.js";
import { scenery } from "../district.js";

// Build once per finish. The permanent loads join the static yard batches,
// while temporary editor cover instances the same geometry.
export function makeFreight({
  box,
  rod,
  combine,
  metal,
  dark,
  sheet,
  paint,
  metalWear,
  metalRelief,
  surfaceContainer,
}) {
  const label = freightLabels();
  const enamel = (color) => surfaceContainer(color, 1.35);
  const wood = new T.MeshStandardMaterial({
    color: 0xa28863,
    roughness: 0.88,
    map: metalWear,
    normalMap: metalRelief,
  });
  wood.normalScale.setScalar(0.23);
  function load(index, transitCover = false) {
    const yard = new T.Group();
    pallet(yard, box, wood);
    if (index === 2) {
      const tank = new T.Group();
      transformer({
        yard: tank,
        box,
        rod,
        metal: enamel(0x687d76),
        dark,
        sheet,
        paint,
        transitCover,
      });
      tank.scale.set(1.21, 0.89, 1.21);
      tank.position.y = 0.145;
      yard.add(tank);
      if (transitCover) {
        // Removable packing keeps the carton off the porcelain bushings.
        // Four cleats spread its weight over the tank lid.
        for (const x of [-0.395, 0.395]) {
          for (const z of [-0.254, 0.254]) {
            box(yard, wood, x, 1.2455, z, 0.075, 0.145, 0.128);
            rod(yard, metal, [x, 1.346, z], [x, 1.352, z], 0.009, 6);
          }
        }
        for (const z of [-0.226, 0.226])
          box(yard, wood, 0, 1.334, z, 0.87, 0.032, 0.446);
      }
      box(yard, dark, 0, 0.73, 0.646, 0.38, 0.234, 0.032);
      label(yard, 0, 0.73, 0.664, 0, 3);
    } else {
      const body = enamel(index ? 0x677780 : 0x888362);
      const slab = (m, y, w, h, r = 0) => box(yard, m, 0, y, 0, w, h, w, r);
      slab(body, 0.67, 1.246, 1.05, 0.037);
      slab(metal, 0.19, 1.3, 0.09);
      slab(dark, 1.18, 1.3, 0.055);
      slab(body, 1.276, 1.316, 0.148, 0.026);
      for (let i = 0; i < 4; i++) {
        const face = new T.Group();
        face.rotation.y = (i * Math.PI) / 2;
        yard.add(face);
        const part = (m, x, y, w, h, z, d) => box(face, m, x, y, z, w, h, d);
        for (const sign of [-1, 1]) {
          part(sheet, sign * 0.59, 0.696, 0.11, 0.93, 0.627, 0.036);
          part(body, sign * 0.27, 0.698, 0.058, 0.926, 0.633, 0.041);
          part(metal, sign * 0.43, 1.167, 0.098, 0.218, 0.647, 0.036);
          part(sheet, sign * 0.43, 1.15, 0.064, 0.125, 0.667, 0.006);
          part(paint, sign * 0.563, 1.277, 0.124, 0.084, 0.659, 0.004);
        }
        part(dark, 0, 0.927, 0.29, 0.098, 0.625, 0.014);
        part(metal, 0, 0.945, 0.26, 0.033, 0.646, 0.034);
        if (i % 2 === 0) label(face, 0, 0.586, 0.626, 0, index * 2 + i / 2);
      }
    }
    combine(yard);
    return yard;
  }
  const loads = [0, 1, 2].map((index) => load(index));
  const coveredTransformer = load(2, true);
  return {
    place(parent, x, y, z, j) {
      const n = Math.abs(Math.round(x * 3 + z * 7));
      const index =
        j === 1 && (z % 2 === 0 || z === 1)
          ? 2
          : (n + j + (j === 2 ? 1 : 0)) % 2;
      const carton =
        index === 2 &&
        scenery.cardboard_box_01.some(
          ([cx, bottom, cz]) =>
            bottom === 1.35 && Math.abs(x - cx) < 0.04 && z === cz,
        );
      const item = (carton ? coveredTransformer : loads[index]).clone();
      item.position.set(x, y, z);
      item.rotation.y = ((n % 4) * Math.PI) / 2;
      parent.add(item);
    },
    preview(parent, cover) {
      const matrix = new T.Matrix4();
      for (const { geometry, material } of loads[0].children) {
        const batch = new T.InstancedMesh(geometry, material, cover.length);
        cover.forEach(({ x, z }, i) =>
          batch.setMatrixAt(i, matrix.makeTranslation(x, 0, z)),
        );
        batch.castShadow = batch.receiveShadow = true;
        parent.add(batch);
      }
    },
  };
}
