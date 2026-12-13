import * as T from "three";
const V = T.Vector3,
  Q = T.Quaternion;

// A two-link solve in world space keeps the elbow on the outside of the
// torso, even when the idle animation changes the shoulder position.
function arm(root, side) {
  const bone = (name) => root.getObjectByName("mixamorig" + side + name);
  const upper = bone("Arm"),
    lower = bone("ForeArm"),
    hand = bone("Hand"),
    finger = bone("HandMiddle1");
  const sign = side === "Right" ? -1 : 1;
  // The idle clip curls the right fingers away from this model’s palm.
  // Pose in local joint space after the mixer, without accumulating rotations.
  const joints = [];
  if (sign < 0) {
    for (const [name, bends] of Object.entries({
      Thumb: [0.75, 0.3, 0.42],
      Index: [0.32, 0.75, 0.42],
      Middle: [0.66, 1.2, 0.68],
      Ring: [0.69, 1.22, 0.72],
      Pinky: [0.73, 1.24, 0.78],
    }))
      bends.forEach((angle, i) =>
        joints.push([bone("Hand" + name + (i + 1)), angle]),
      );
  }
  const a = new V(),
    b = new V(),
    c = new V(),
    d = new V(),
    pole = new V(),
    delta = new V(),
    q = new Q(),
    parent = new Q(),
    wrist = new Q();
  function rotate(joint, from, to) {
    joint.parent.getWorldQuaternion(parent);
    q.setFromUnitVectors(from.normalize(), to.normalize());
    joint.quaternion.premultiply(
      parent.clone().invert().multiply(q).multiply(parent),
    );
    joint.updateWorldMatrix(true, false);
  }
  return (target) => {
    upper.getWorldPosition(a);
    lower.getWorldPosition(b);
    hand.getWorldPosition(c);
    hand.getWorldQuaternion(wrist);
    const l = a.distanceTo(b),
      r = b.distanceTo(c);
    d.subVectors(target, a);
    const length = Math.min(l + r - 0.001, Math.max(0.001, d.length()));
    d.normalize();
    const along = (length * length + l * l - r * r) / (2 * length);
    pole.set(sign * 0.57, -1, -0.93).applyQuaternion(root.quaternion);
    pole
      .addScaledVector(d, -pole.dot(d))
      .normalize()
      .multiplyScalar(Math.sqrt(Math.max(0, l * l - along * along)))
      .addScaledVector(d, along);
    rotate(upper, delta.subVectors(b, a), pole);
    lower.getWorldPosition(b);
    hand.getWorldPosition(c);
    rotate(lower, delta.subVectors(c, b), d.subVectors(target, b));
    hand.quaternion
      .copy(lower.getWorldQuaternion(parent).invert())
      .multiply(wrist);
    hand.getWorldPosition(c);
    finger.getWorldPosition(b);
    const dir = sign < 0 ? [0.51, -0.46, 0.86] : [-0.52, 0.78, 0.23];
    rotate(
      hand,
      delta.subVectors(b, c),
      d.set(...dir).applyQuaternion(root.quaternion),
    );
    // Orient the palm independently of the knuckle direction.
    if (sign < 0) {
      finger.getWorldPosition(b);
      lower.getWorldQuaternion(parent);
      q.setFromAxisAngle(b.sub(c).normalize(), 1.55 + Math.PI);
      for (const [joint, angle] of joints) joint.rotation.x = angle;
      hand.quaternion.premultiply(
        parent.clone().invert().multiply(q).multiply(parent),
      );
    }
  };
}
export function fitPortrait(root, body, rig, prop, index) {
  const right = arm(root, "Right"),
    left = arm(root, "Left");
  const chest = root.getObjectByName("mixamorigSpine2");
  const back = rig.getObjectByName("GripR").position,
    front = rig.getObjectByName("GripL").position;
  const offset = new V(),
    a = new V(),
    b = new V();
  const scale = [0.6, 0.54, 0.61, 0.59][index];
  prop.scale.setScalar(scale);
  prop.rotation.set(0, Math.PI, 0);
  body.rotation.order = "YXZ";
  return () => {
    root.worldToLocal(chest.getWorldPosition(offset));
    body.rotation.set([0.32, 0.24, 0.38, 0.3][index], 0.79, -0.09);
    body.position
      .copy(back)
      .applyQuaternion(prop.quaternion)
      .multiplyScalar(-scale)
      .applyQuaternion(body.quaternion);
    body.position.add(offset).add(a.set(-0.125, -0.075, 0.245));
    body.updateWorldMatrix(true, true);
    prop.localToWorld(a.copy(back));
    prop.localToWorld(b.copy(front));
    right(
      a.add(offset.set(-0.083, 0.02, -0.045).applyQuaternion(root.quaternion)),
    );
    left(
      b.add(offset.set(0.046, -0.061, -0.035).applyQuaternion(root.quaternion)),
    );
  };
}
