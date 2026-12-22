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
    // Expand the projected segment in view space. A soft longitudinal
    // falloff avoids exposing a polygonal end cap on the close pass.
    tracer = new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        uniforms: {
          span: { value: clamp(distance * 0.019, 0.07, 0.23) },
          fade: { value: 1 },
        },
        vertexShader: `
          uniform float span;
          varying vec2 v;
          void main(){
            vec3 front=modelViewMatrix[3].xyz;
            vec3 tail=front-modelViewMatrix[2].xyz*span;
            vec2 delta=front.xy/max(.01,-front.z)-tail.xy/max(.01,-tail.z);
            vec2 tangent=normalize(delta+vec2(.000001,0.));
            vec2 normal=vec2(-tangent.y,tangent.x);
            v=uv;
            vec3 p=mix(tail,front,v.x);
            float width=min(.011,.009*abs(p.z));
            p.xy+=width*((2.*v.y-1.)*normal+(2.*v.x-1.)*tangent);
            gl_Position=projectionMatrix*vec4(p,1.);
          }`,
        fragmentShader: `
          uniform float fade;
          varying vec2 v;
          void main(){
            float y=(v.y-.5)*2.;
            float along=smoothstep(0.,.83,v.x)*(1.-smoothstep(.82,1.,v.x));
            float core=exp(-65.*y*y);
            float haze=exp(-6.*y*y);
            gl_FragColor=vec4(vec3(2.4,1.55,.67)*core+vec3(.63,.19,.035)*haze,along*fade);
            #include <colorspace_fragment>
          }`,
      }),
    );
    tracer.frustumCulled = false;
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
        tracer.material.uniforms.fade.value =
          smooth(u, 0, 0.035) * (1 - smooth(u, 0.49, 0.62));
        tracer.visible = u < 0.62;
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
      tracer.geometry.dispose();
      tracer.material.dispose();
    },
  };
}
