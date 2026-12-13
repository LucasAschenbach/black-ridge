import * as T from "three";

const up = new T.Vector3(0, 1, 0);
const clamp = T.MathUtils.clamp;
const smooth = T.MathUtils.smoothstep;

// A cosmetic reconstruction from the last hit, independent of the live player
// camera. Match state and the scoreboard are already final when this starts.
export function closingView(camera, world, open, shot) {
  const lens = camera.clone();
  const start = shot?.start,
    end = shot?.end;
  const distance = start?.distanceTo(end) ?? 0;
  const direction = new T.Vector3(),
    side = new T.Vector3(),
    aim = new T.Vector3();
  let width = 0;
  if (distance > 1.5) {
    direction.subVectors(end, start).normalize();
    side.crossVectors(direction, up).normalize();
    // Test the whole dolly path once. Prefer an unobstructed shoulder view.
    for (const candidate of [0.36, -0.36, 0.15, -0.15, 0]) {
      const offset = candidate * (shot.incoming ? 0.36 : 0.9);
      let clear = true;
      for (let i = 1; i < distance / 0.12; i++) {
        const u = (i * 0.12) / distance;
        aim.lerpVectors(start, end, u).addScaledVector(side, offset);
        if (!open(aim.x, aim.z, 0.055, aim.y - 0.05)) {
          clear = false;
          break;
        }
      }
      if (clear) {
        width = offset;
        break;
      }
      if (offset === 0) shot = null;
    }
  } else shot = null;
  let tracer;
  if (shot) {
    tracer = new T.Group();
    const length = clamp(distance * 0.024, 0.085, 0.31);
    for (const [r, color, opacity] of [
      [0.005, 0xfff9cc, 1],
      [0.012, 0xffad40, 0.33],
      [0.022, 0xff7226, 0.095],
    ]) {
      const streak = new T.Mesh(
        new T.ConeGeometry(r, length, 10),
        new T.MeshBasicMaterial({
          color,
          opacity,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          blending: T.AdditiveBlending,
        }),
      );
      streak.rotation.x = -Math.PI / 2;
      streak.position.z = -length / 2;
      tracer.add(streak);
    }
    tracer.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), direction);
    world.add(tracer);
  }
  const duration = shot ? 2.25 : 1.25;
  const initialFov = camera.fov;
  let time = 0;
  return {
    lens,
    shot: !!shot,
    step(dt) {
      const prev = time;
      time += dt;
      lens.aspect = camera.aspect;
      const u = clamp(time / duration, 0, 1);
      if (shot) {
        const travel = smooth(u, 0, 0.63),
          settle = smooth(u, 0.61, 1);
        const to = shot.incoming ? start : end;
        const gap = Math.min(distance * 0.48, 2.15);
        const along = travel * (distance - gap);
        lens.position
          .copy(start)
          .addScaledVector(direction, along + (shot.incoming ? gap : 0))
          .addScaledVector(side, width);
        aim.copy(to);
        aim.y -= settle * (shot.target?.root?.visible ? 0.53 : 0.12);
        lens.lookAt(aim);
        lens.rotateZ(0.037 * Math.sin(u * Math.PI * 2));
        lens.fov = 52 - 15 * travel + 9 * settle;
        const lead = shot.incoming
          ? 0.37 + 0.59 * travel ** 3
          : 0.7 + 0.3 * travel;
        tracer.position.lerpVectors(
          start,
          end,
          (along + gap * lead) / distance,
        );
        tracer.visible = u < 0.63;
        tracer.scale.setScalar(shot.incoming ? 0.65 : 1);
        if (shot.target && u >= 0.63) {
          const fallTime = time - Math.max(prev, duration * 0.63);
          if (fallTime > 0) shot.target.animate(fallTime * 0.54, 0, 0, 0, true);
          if (settle > 0.38) shot.target.body.visible = false;
        }
      } else {
        lens.fov = initialFov * (1 - 0.17 * smooth(u, 0, 1));
        lens.rotateZ(dt * 0.017);
      }
      lens.updateProjectionMatrix();
      return u;
    },
    dispose() {
      if (!tracer) return;
      world.remove(tracer);
      for (const mesh of tracer.children) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
