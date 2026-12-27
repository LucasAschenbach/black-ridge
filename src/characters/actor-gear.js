import * as T from "three";
import { createActor, operatorSuit, viewAssets, weaponProp } from "../assets.js";
import { mountParts } from "../weapons/field-parts.js";
import { applyLighting } from "../render/irradiance.js";
import { indexShots } from "../render/shot-trace.js";
import { kits } from "../game/loadouts.js";

// Layer 0 is the eye, 2 the moving sun casters, 3 the water-only view.
// Apply these at equip time too. Weapons and fittings can change after
// the static depth atlas has already been saved.
function actorLayers(root, local) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (local) o.layers.set(3);
    if (o.castShadow) o.layers.enable(2);
  });
}

// A network seat can change operators on respawn. Keep its transform, gun
// and flash emitter, but only attach the selected skeleton to the scene.
function selectSuit(f, index) {
  const suit = operatorSuit(index);
  const previous = f.animate;
  if (previous.suit === suit) return false;
  f.suits ??= new Map();
  f.suits.set(previous.suit, previous);
  previous.actor.removeFromParent();
  const cached = f.suits.get(suit);
  if (cached) {
    f.rig.add(cached.actor);
    f.animate = cached;
  } else {
    const next = createActor(f.rig, index, f.body);
    next.spill.value = previous.spill.value;
    actorLayers(next.actor, false);
    applyLighting(next.actor);
    indexShots(next.actor);
    f.animate = next;
  }
  return true;
}

export function remoteKit(f, art, fittings = 0, index) {
  const changedSuit = index !== undefined && selectSuit(f, index);
  // Two operators can share a sidearm. Start the new pose from the
  // pristine gun even if the previous owner was midway through a reload.
  if (changedSuit || f.prop?.name !== "Gun_" + art) {
    const mesh = weaponProp(art);
    f.animate.equip(viewAssets(art).rig, mesh);
    f.weaponTime = 1;
    f.prop?.removeFromParent();
    f.prop = mesh;
    f.parts = null;
    f.fitted = undefined;
    f.spark?.attach(mesh);
    f.body.add(mesh);
  }
  if (f.parts && f.fitted === fittings) return changedSuit;
  // Pooled bots already hold a rifle on first deployment, while local
  // actors start empty. Both need the factory window even at code zero.
  f.parts ??= mountParts(
    kits.find((k) => k.art === art),
    f.prop,
    viewAssets(art).optic,
  );
  f.parts.set(fittings);
  f.fitted = fittings;
  f.prop.userData.sightAxis = f.parts.axis;
  actorLayers(f.prop, f.local);
  return changedSuit;
}

// Use the same articulated suit as seen by another client. This actor never
// enters the opponent pool, raycast lists, radar, or the first-person view.
export function playerBody(cast) {
  const root = new T.Group();
  root.name = "Local operator";
  root.visible = false;
  cast.add(root);
  const suits = [];
  let current;
  function select(index) {
    if (!suits[index]) {
      const rig = new T.Group(),
        body = new T.Group();
      rig.add(body);
      const animate = createActor(rig, index, body);
      actorLayers(rig, true);
      applyLighting(rig);
      suits[index] = { rig, body, animate, local: true };
    }
    const suit = suits[index];
    if (current !== suit) {
      current?.rig.removeFromParent();
      root.add(suit.rig);
      current = suit;
    }
  }
  function update(
    dt,
    index,
    motion,
    yaw,
    pitch,
    angular,
    floor,
    weapon,
    shot,
    inspect,
    ammo,
    loadingCount,
    reload,
    raise = 0,
  ) {
    const reset = !root.visible || current !== suits[index] || !current;
    select(index);
    root.visible = true;
    const { x, z } = motion.body,
      angle = yaw + Math.PI;
    root.position.set(x, floor + motion.height, z);
    // Clear the near wall in the sun shadow and water reflection as well.
    root.position.x -= Math.sin(angle) * raise * 0.1;
    root.position.z -= Math.cos(angle) * raise * 0.1;
    root.rotation.y = angle;
    root.updateWorldMatrix(true, false);
    remoteKit(current, weapon.art, weapon.fittings);
    const { x: vx, z: vz } = motion.velocity;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const action = reload
      ? { shells: loadingCount, chamber: !ammo }
      : undefined;
    current.animate(
      reset ? 0 : dt,
      Math.hypot(vx, vz),
      vx * c - vz * s,
      0,
      false,
      vx * s + vz * c,
      angular * 0.09,
      false,
      -0.28 * motion.lean,
      Math.min(1.4, pitch + raise * 0.72),
      motion.crouch,
      motion.proneWeight,
      reload,
      shot,
      action,
      inspect,
      weapon.sidearm && !ammo,
    );
  }
  return {
    root,
    update,
    get animate() { return current?.animate; },
  };
}
