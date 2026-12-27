import * as T from "three";
import { scuffedPaint } from "../world/materials/patina.js";

// The scope uses a separate painted surface from the steel atlas.
// Keep the display finishes local to the prop, including on re-equip.
export function scoutPreview(prop) {
  const finishes = new Map();
  prop.traverse((part) => {
    if (!part.isMesh) return;
    const source = part.material;
    // Separate insert in the thumbhole stock, originally polished brass.
    if (part.name === "Body_4") {
      const insert = source.clone();
      insert.color.setRGB(0.13, 0.072, 0.054);
      insert.metalness = 0;
      insert.roughnessMap = null;
      insert.roughness = 0.69;
      part.material = insert;
      return;
    }
    const scope = part.name === "Body_6";
    const steel = source.name === "gun_atlas" && part.name !== "Body_3";
    if (!scope && !steel && part.name !== "MagazineGeometry") return;
    if (!finishes.has(source)) {
      const finish = source.clone();
      finish.color.multiply(new T.Color(0.54, 0.64, 0.76));
      if (scope) finish.roughness = 0.41;
      if (steel) finish.normalScale.multiplyScalar(1.25);
      scuffedPaint(finish);
      finishes.set(source, finish);
    }
    part.material = finishes.get(source);
  });
  // The original opaque end cap extends to -0.17472 in receiver space,
  // in front of the coated glass. Seat it just inside the retaining lip.
  const lens = prop.getObjectByName("Objective lens");
  lens.position.z = -0.175;
  const lip = new T.Mesh(
    new T.TorusGeometry(0.032, 0.0026, 8, 48),
    prop.getObjectByName("Machined edges").material,
  );
  lip.position.copy(lens.position);
  prop.add(lip);
}
