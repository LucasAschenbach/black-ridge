// A geometry view of the collision arena. Same world coordinates as the match.
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { blocks } from "../multiplayer/simulation.js";
import { zones, dominationZones } from "../src/game/match.js";
export function spatial(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new T.Scene(),
    orbit = new T.PerspectiveCamera(48, 1, 0.05, 180),
    eye = new T.PerspectiveCamera(73, 1, 0.04, 180);
  scene.background = new T.Color(0x131e25);
  scene.fog = new T.Fog(0x131e25, 48, 115);
  orbit.position.set(20, 32, 33);
  const controls = new OrbitControls(orbit, canvas);
  controls.target.set(-3, 0, 0);
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  controls.maxDistance = 90;
  controls.update();
  scene.add(new T.HemisphereLight(0xe4f3ff, 0x69828b, 1.9));
  const sun = new T.DirectionalLight(0xfff4db, 2);
  sun.position.set(-14, 24, 8);
  scene.add(sun);
  function mesh(geometry, color, parent = scene) {
    const m = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ color, roughness: 1 }),
    );
    parent.add(m);
    return m;
  }
  mesh(new T.BoxGeometry(61, 0.1, 49), 0x1c2e36).position.set(-3, -0.06, 0);
  scene.add(new T.GridHelper(76, 38, 0x53616d, 0x304049));
  const outline = new T.LineBasicMaterial({ color: 0x69808b });
  for (const b of blocks) {
    const m = mesh(
      new T.BoxGeometry(2 * b.w, b.h, 2 * b.d),
      b.h > 1.5 ? 0x415663 : 0x766752,
    );
    m.position.set(b.x, b.h / 2, b.z);
    m.add(new T.LineSegments(new T.EdgesGeometry(m.geometry), outline));
  }
  const ring = mesh(new T.RingGeometry(3.1, 3.25, 64), 0xffb052);
  ring.rotation.x = -Math.PI / 2;
  const points = dominationZones.map((zone) => {
    const point = mesh(ring.geometry, 0xffb052);
    point.rotation.x = ring.rotation.x;
    point.position.set(zone.x, 0.04, zone.z);
    return point;
  });
  const actors = Array.from({ length: 8 }, (_, i) => {
    const g = new T.Group(),
      color = i % 2 ? 0xff686a : 0x50d4ea;
    const torso = mesh(new T.CapsuleGeometry(0.25, 0.65, 6, 12), color, g);
    torso.position.y = 0.91;
    mesh(new T.SphereGeometry(0.2), color, g).position.y = 1.56;
    mesh(new T.BoxGeometry(0.14, 0.12, 0.9), 0xc5d3db, g).position.set(
      0.14,
      1.27,
      0.48,
    );
    for (const x of [-0.13, 0.13])
      mesh(new T.BoxGeometry(0.18, 0.53, 0.24), color, g).position.set(
        x,
        0.26,
        0,
      );
    scene.add(g);
    return g;
  });
  const halo = mesh(new T.RingGeometry(0.53, 0.63, 32), 0xffad54);
  halo.rotation.x = -Math.PI / 2;
  controls.addEventListener("change", () => renderer.render(scene, orbit));
  return function update(frame, id, first, limited) {
    const a = frame.actors[id],
      camera = first ? eye : orbit;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    if (
      canvas.width !== Math.floor(w * renderer.getPixelRatio()) ||
      canvas.height !== Math.floor(h * renderer.getPixelRatio())
    )
      renderer.setSize(w, h, false);
    controls.enabled = !first;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    eye.position.set(a.x, a.eye, a.z);
    eye.rotation.set(a.pitch, a.yaw - Math.PI, 0, "YXZ");
    const zone = zones[frame.game.index];
    ring.visible =
      !frame.game.tdm && frame.game.mode !== "ffa" && !frame.game.points;
    points.forEach((ring, i) => {
      const p = frame.game.points?.[i];
      ring.visible = !!p;
      if (p)
        ring.material.color.setHex(
          p.contested ? 0xffb052 : ([0x50d4ea, 0xff686a][p.owner] ?? 0xa9b5b9),
        );
    });
    ring.position.set(zone.x, 0.04, zone.z);
    halo.visible = !first && a.hp > 0;
    halo.position.set(a.x, 0.03, a.z);
    actors.forEach((g, n) => {
      const b = frame.actors[n];
      g.visible =
        !b.vacant &&
        b.hp > 0 &&
        (id === n
          ? !first
          : !limited || a.obs?.visible.includes(n) || a.scripted?.target === n);
      const friendly = frame.game.mode === "ffa" ? n === id : b.team === 0;
      for (const [index, part] of g.children.entries())
        if (index !== 2)
          part.material.color.setHex(friendly ? 0x50d4ea : 0xff686a);
      g.position.set(b.x, b.y, b.z);
      g.rotation.y = b.yaw;
      g.scale.y = (b.eye - b.y) / 1.65;
    });
    renderer.render(scene, camera);
  };
}
