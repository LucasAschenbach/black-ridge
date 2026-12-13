import * as T from "three";
export function createImpacts(scene) {
  const marks = [],
    particles = [],
    normal = new T.Vector3(),
    up = new T.Vector3(0, 0, 1);
  const mat = new T.MeshBasicMaterial({
    color: 0x201e1b,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shape = new T.CircleGeometry(0.038, 9);
  let index = 0;
  const positions = new Float32Array(120 * 3),
    geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  const sparks = new T.Points(
    geometry,
    new T.PointsMaterial({
      color: 0xffd698,
      size: 0.039,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sparks.frustumCulled = false;
  scene.add(sparks);
  const matrix = new T.Matrix4();
  function hit(info) {
    const o = info.object;
    matrix.copy(o.matrixWorld);
    if (o.isInstancedMesh) {
      const inst = new T.Matrix4();
      o.getMatrixAt(info.instanceId, inst);
      matrix.multiply(inst);
    }
    normal.copy(info.face.normal).transformDirection(matrix);
    let mark = marks[index];
    if (!mark) {
      mark = new T.Mesh(shape, mat);
      marks.push(mark);
      scene.add(mark);
    }
    index = (index + 1) % 48;
    mark.visible = true;
    mark.position.copy(info.point).addScaledVector(normal, 0.004);
    mark.quaternion.setFromUnitVectors(up, normal);
    for (let i = 0; i < 10; i++)
      particles.push({
        p: mark.position.clone(),
        v: new T.Vector3()
          .randomDirection()
          .addScaledVector(normal, 1.25)
          .multiplyScalar(1 + Math.random() * 2),
        ttl: 0.05 + Math.random() * 0.22,
      });
  }
  function tick(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const a = particles[i];
      a.ttl -= dt;
      if (a.ttl <= 0) {
        particles.splice(i, 1);
        continue;
      }
      a.v.y -= 12 * dt;
      a.p.addScaledVector(a.v, dt);
    }
    particles.slice(0, 120).forEach((a, i) => a.p.toArray(positions, i * 3));
    geometry.setDrawRange(0, Math.min(120, particles.length));
    geometry.attributes.position.needsUpdate = true;
  }
  return {
    hit,
    tick,
    reset() {
      particles.length = 0;
      marks.forEach((m) => (m.visible = false));
      tick(0);
    },
  };
}
