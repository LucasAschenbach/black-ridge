import * as T from "three";
import { soleSamples } from "../characters/sole-samples.js";

// The sun atlas covers the whole station. The last centimetre of contact
// under a moving boot is smaller than the bias of that shadow. Draw the
// attenuation of ambient light at the actual support points in one batch.
// Each patch has a footprint in metres and optical depth at its centre.
const joints = [
  ["LeftLeg", 0.094, 0.25, 1.24],
  ["RightLeg", 0.094, 0.25, 1.24],
  ["LeftForeArm", 0.072, 0.22, 0.93],
  ["RightForeArm", 0.072, 0.22, 0.93],
  ["Hips", 0.137, 0.45, 0.89],
  ["Spine2", 0.176, 0.48, 0.96],
];
const bind = new WeakMap();
function landmarks(suit) {
  if (!bind.has(suit)) {
    const { userData } = suit.geometry;
    const anchors = joints.map(([name, height, radius, strength]) => {
      const joint = suit.skeleton.getBoneByName("mixamorig" + name);
      if (name === "LeftLeg") height = userData.leftKneeHeight ?? height;
      if (name === "RightLeg") height = userData.kneeHeight ?? height;
      return { joint, height, radius, strength };
    });
    bind.set(suit, { anchors, soles: soleSamples(suit.geometry) });
  }
  return bind.get(suit);
}

export function groundContacts(world, players, slabHeight, blocks = []) {
  const capacity = players.length * (10 + joints.length);
  const patches = new T.InstancedBufferGeometry();
  const shape = new T.PlaneGeometry(2, 2);
  patches.attributes = shape.attributes;
  patches.index = shape.index;
  const centers = new T.InstancedBufferAttribute(
    new Float32Array(4 * capacity),
    4,
  );
  const strengths = new T.InstancedBufferAttribute(
    new Float32Array(capacity),
    1,
  );
  const support = new T.InstancedBufferAttribute(
    new Float32Array(4 * capacity),
    4,
  );
  centers.setUsage(T.DynamicDrawUsage);
  strengths.setUsage(T.DynamicDrawUsage);
  support.setUsage(T.DynamicDrawUsage);
  patches.setAttribute("spot", centers);
  patches.setAttribute("support", support);
  patches.setAttribute("strength", strengths);
  const batch = new T.Mesh(
    patches,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
      attribute vec4 spot;
      attribute vec4 support;
      attribute float strength;
      varying vec2 coord;
      varying float weight;
      void main(){
        weight=strength;
        vec3 p=spot.xyz+vec3(position.x,0.,-position.y)*spot.w;
        p.xz=clamp(p.xz,support.xy,support.zw);
        coord=(p.xz-spot.xz)/spot.w;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
      fragmentShader: `
      varying vec2 coord;
      varying float weight;
      void main(){
        float t=max(0.,1.-dot(coord,coord));
        gl_FragColor=vec4(0.,0.,0.,1.-exp(-t*t*t*weight));
      }`,
    }),
  );
  batch.name = "Ground contact";
  batch.frustumCulled = batch.visible = false;
  batch.raycast = () => {};
  world.add(batch);
  const point = new T.Vector3(),
    other = new T.Vector3();
  let n = 0,
    floor = 0;
  function contact(height, radius, strength) {
    // At the edge of a crate the body can be supported while one foot
    // hangs free. Intersect each footprint with the support under it.
    const { x, z } = point;
    let top = null;
    if (floor > 0.001) {
      for (const b of blocks) {
        if (
          b.h <= (top?.h ?? 0) ||
          b.h > floor + 0.001 ||
          b.walkable ||
          Math.abs(x - b.x) >= b.w ||
          Math.abs(z - b.z) >= b.d
        )
          continue;
        top = b;
      }
    }
    const y = (top?.h ?? 0) + slabHeight(x, z);
    const gap = Math.max(0, point.y - y - height);
    const weight = strength * Math.exp((-gap * 1.94) / radius);
    if (weight < 0.009) return;
    const r = radius + 0.65 * gap;
    if (top)
      support.setXYZW(
        n,
        top.x - top.w,
        top.z - top.d,
        top.x + top.w,
        top.z + top.d,
      );
    else support.setXYZW(n, x - r, z - r, x + r, z + r);
    centers.setXYZW(n, x, y + 0.006, z, r);
    strengths.setX(n++, weight);
  }
  for (const f of players) if (f.animate?.uniform) landmarks(f.animate.uniform);
  return function update() {
    n = 0;
    for (const f of players) {
      if (!f.root.visible || !f.shadow.visible) continue;
      const suit = f.animate?.uniform;
      if (!suit) continue;
      floor =
        f.shadow.position.y -
        slabHeight(f.shadow.position.x, f.shadow.position.z);
      const { anchors, soles } = landmarks(suit);
      for (const [a, b] of soles) {
        suit.getVertexPosition(a, point);
        suit.getVertexPosition(b, other);
        point.lerp(other, 0.5).applyMatrix4(suit.matrixWorld);
        contact(0.006, 0.145, 1.24);
      }
      for (const { joint, height, radius, strength } of anchors) {
        if (!joint) continue;
        point.setFromMatrixPosition(joint.matrixWorld);
        contact(height, radius, strength);
      }
    }
    batch.visible = n > 0;
    patches.instanceCount = n;
    if (n) {
      centers.needsUpdate = true;
      strengths.needsUpdate = true;
      support.needsUpdate = true;
    }
  };
}
