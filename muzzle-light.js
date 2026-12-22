import { Box3, Vector3, Vector4, Ray } from "three";

// Two transient sources shared by the world and its water reflection. The
// lighting pass is already shading these surfaces, even at the low preset.
const powers = {
  scarl: 2.85,
  mp5a5: 1.94,
  shotgun: 4.65,
  vss: 3.36,
  kestrel: 1.44,
  onyx: 1.98,
};
const barrel = {
  scarl: 0.85,
  mp5a5: 0.73,
  shotgun: 0.95,
  vss: 1.03,
  kestrel: 0.62,
  onyx: 0.65,
};
// Give a shot a bright core even on a 30 Hz display. The falloff reaches
// zero before a fresh rifle report, without a long constant point light.
const lifetime = 0.105;
const peak = 0.012;
const probe = new Box3(),
  ray = new Ray(),
  hit = new Vector3(),
  source = new Vector3();

function bounds(b) {
  probe.min.set(b.x - b.w, b.minY ?? 0, b.z - b.d);
  probe.max.set(b.x + b.w, b.h, b.z + b.d);
  return probe;
}

// The gun is rendered with a separate lens. Preserve its image-space muzzle
// position but limit the throw to an arm's reach plus the length of the barrel.
function firstPerson(camera, view, socket, art, extra) {
  socket.getWorldPosition(source);
  const lens =
    view.projectionMatrix.elements[5] / camera.projectionMatrix.elements[5];
  source.x *= lens;
  source.y *= lens;
  return source
    .setLength((barrel[art] ?? 0.8) + extra)
    .applyQuaternion(camera.quaternion)
    .add(camera.position);
}

function sourceSlot() {
  const shot = new Vector4(0, 0, 0, 0),
    near = new Box3(),
    far = new Box3();
  return { shot, near, far, age: 0, power: 0, rank: 0 };
}

export function muzzleLights() {
  const a = sourceSlot(),
    b = sourceSlot();
  const slots = [a, b];
  function burst(muzzle, eye, art, blocks, observer) {
    source.copy(muzzle);
    // Viewmodels, and also the longer third-person barrels, can pass through
    // cover. Pull the source back to the shooter's side of the nearest hit.
    ray.origin.copy(eye);
    const reach = ray.direction.subVectors(source, eye).length();
    if (reach < 0.001) return;
    ray.direction.divideScalar(reach);
    let extent = reach;
    for (const obstacle of blocks) {
      if (bounds(obstacle).distanceToPoint(eye) > extent) continue;
      if (ray.intersectBox(probe, hit))
        extent = Math.min(extent, Math.max(0.025, hit.distanceTo(eye) - 0.15));
    }
    ray.at(extent, source);
    const power = 3.4 * (powers[art] ?? powers.scarl);
    const rank = power / (1 + source.distanceToSquared(observer) * 0.17);
    const slot = a.rank <= b.rank ? a : b;
    if (rank < slot.rank) return;
    slot.power = power;
    slot.age = 0;
    slot.rank = rank;
    slot.shot.set(source.x, source.y, source.z, power);
    // Per discharge, keep the two most prominent nearby occluders for
    // contact shadows. No mesh traversals, texture reads or shadow renders.
    let first = 0,
      second = 0;
    slot.near.min.setScalar(0);
    slot.near.max.setScalar(0);
    slot.far.min.setScalar(0);
    slot.far.max.setScalar(0);
    for (const obstacle of blocks) {
      const d = bounds(obstacle).distanceToPoint(source);
      if (d > 6.4 || d < 0.001) continue;
      const size =
        Math.min(3, obstacle.h - (obstacle.minY ?? 0)) *
        Math.min(3, 2 * Math.max(obstacle.w, obstacle.d));
      const weight = size / (0.25 + d * d);
      if (weight <= second) continue;
      if (weight > first) {
        slot.far.copy(slot.near);
        second = first;
        slot.near.copy(probe);
        first = weight;
      } else {
        slot.far.copy(probe);
        second = weight;
      }
    }
  }
  return {
    uniforms: { flashA: { value: a }, flashB: { value: b } },
    burst,
    local(camera, view, socket, art, blocks, extra = 0) {
      burst(
        firstPerson(camera, view, socket, art, extra),
        camera.position,
        art,
        blocks,
        camera.position,
      );
    },
    tick(dt) {
      for (const s of slots) {
        if (!s.shot.w) continue;
        s.age += dt;
        const tail = Math.max(0, s.age - peak) / (lifetime - peak);
        s.shot.w = s.age >= lifetime ? 0 : s.power * (1 - tail) ** 2;
        s.rank *= Math.exp(-dt * 38);
        if (!s.shot.w) s.rank = 0;
      }
    },
    clear() {
      for (const s of slots) s.shot.w = s.rank = 0;
    },
  };
}

export const gunLight = muzzleLights();
export const flashFunctions = `
struct FlashBox { vec3 min; vec3 max; };
struct Discharge { vec4 shot; FlashBox near; FlashBox far; };
uniform Discharge flashA, flashB;
float flashVisibility(FlashBox b, vec3 origin, vec3 reciprocal){
  vec3 t0=(b.min-origin)*reciprocal;
  vec3 t1=(b.max-origin)*reciprocal;
  vec3 a=min(t0,t1), z=max(t0,t1);
  float thick=min(.985,min(z.x,min(z.y,z.z)))-max(0.,max(a.x,max(a.y,a.z)));
  return 1.-smoothstep(.0,.045,thick);
}
// Finite flash source. A broad specular lobe avoids sparkling point
// highlights on rain beads. Use the actual perturbed surface normal.
vec3 flashLight(Discharge pulse, vec3 p, vec3 N, vec3 base, vec3 spec, float rough) {
  vec3 delta=p-pulse.shot.xyz;
  float rr=dot(delta,delta);
  if(rr>46.24) return vec3(0.);
  vec3 inv=1./(delta+mix(vec3(-.0001),vec3(.0001),step(vec3(0.),delta)));
  float mask=flashVisibility(pulse.near,pulse.shot.xyz,inv)*flashVisibility(pulse.far,pulse.shot.xyz,inv);
  vec3 L=-delta*inversesqrt(max(.0001,rr));
  float facing=max(0.,dot(N,L));
  vec3 H=normalize(L+normalize(cameraPosition-p));
  float gloss=1.-rough;
  float h=max(0.,dot(H,N));
  float h2=h*h, h4=h2*h2, h8=h4*h4, h16=h8*h8;
  float hot=mix(h8,h16*h16,gloss);
  float fall=1.-rr/46.24;
  vec3 warm=vec3(1.,.457,.162)*(pulse.shot.w*mask*fall*fall/(.78+rr));
  return warm*(base*(.043+.957*facing)+spec*hot*(.46+4.8*gloss*gloss)*facing);
}
`;
export const flashLighting = `
 if (flashA.shot.w>0.) reflectedLight.directDiffuse+=flashLight(flashA,lightPosition,nGrid,material.diffuseContribution,material.specularColor,material.roughness);
 if (flashB.shot.w>0.) reflectedLight.directDiffuse+=flashLight(flashB,lightPosition,nGrid,material.diffuseContribution,material.specularColor,material.roughness);
`;
