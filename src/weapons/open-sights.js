import * as T from "three";
import { scuffedPaint } from "../world/materials/patina.js";
import { rainFinish } from "../world/materials/condensation.js";

// Keep the authored frame, rail clamp and screws together. The original
// window is 52 × 40 in the unscaled mesh. Only the eye camera replaces
// the tinted pane with a live combiner when the part is fitted.
export function factoryHolo(template) {
  const part = new T.Group();
  part.name = "holo";
  const sight = template.clone();
  sight.scale.setScalar(1.24);
  sight.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    scuffedPaint(m);
    if (m.map) m.map.anisotropy = 8;
    if (m.normalMap) m.normalMap.anisotropy = 4;
    m.envMapIntensity = 0.85;
    o.material = rainFinish(m);
  });
  const lens = new T.Mesh(
    new T.PlaneGeometry(0.052, 0.04),
    new T.MeshStandardMaterial({
      color: 0x5ca0b1,
      roughness: 0.12,
      metalness: 0.59,
      transparent: true,
      opacity: 0.22,
      side: T.DoubleSide,
      depthWrite: false,
    }),
  );
  lens.name = "Coating";
  lens.position.z = 0.002;
  sight.add(lens);
  part.add(sight);
  return part;
}

export function windowPath(w, b, t, r) {
  const shape = new T.Shape();
  shape.moveTo(-w, b);
  shape.lineTo(w, b);
  shape.lineTo(w, t - r);
  shape.quadraticCurveTo(w, t, w - r, t);
  shape.lineTo(-w + r, t);
  shape.quadraticCurveTo(-w, t, -w, t - r);
  shape.closePath();
  return shape;
}
