import { parkLift, liftFinish } from "./forklift.js";
import { flintFinish } from "./patina.js";
import { outfit } from "./outfitting.js";
import { scenery } from "./district.js";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
const loader = new GLTFLoader();
const names = [
  "wooden_crate_01",
  "concrete_road_barrier_02",
  "Barrel_01",
  "utility_box_01",
  "overhead_crane",
  "portable_generator",
  "exterior_aircon_unit",
  "grass_bermuda_01",
  "forklift",
  "kestrel",
  "onyx",
  "breach",
  "scarl",
  "mp5a5",
  "vss",
  "optics",
  "actor",
  "suit",
  ...Object.keys(scenery),
];
const models = new Map();
export async function loadAssets(renderer, onProgress) {
  let completed = 0;
  const liftBake = fetch("/lift.bin")
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .catch(() => null);
  const ktx = new KTX2Loader()
    .setTranscoderPath("/basis/")
    .detectSupport(renderer);
  loader.setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(
    names.map(async (name) => {
      const path =
        name in scenery || ["actor", "suit"].includes(name)
          ? "/ridge/" + name + ".glb"
          : [
                "breach",
                "scarl",
                "kestrel",
                "onyx",
                "mp5a5",
                "vss",
                "optics",
              ].includes(name)
            ? "/view/" + name + ".glb"
            : name === "forklift"
              ? name + ".glb"
              : name + "/" + name + ".gltf";
      const model = await loader.loadAsync(
        path.startsWith("/") ? path : "/assets/" + path,
      );
      if (name === "grass_bermuda_01") {
        const patches = model.scene.children.slice();
        patches.forEach((patch, i) => {
          if (i > 6) model.scene.remove(patch);
          else
            patch.position.set(
              0.04 * Math.sin(i * 2),
              0,
              0.04 * Math.cos(i * 2),
            );
        });
      }
      if (name === "suit") {
        // Rebind the rigid headset to the skull in local coordinates. Its
        // exported mesh has a vertical offset even in the original rest pose.
        const head = model.scene.getObjectByName("mixamorigHead_06");
        const original = model.scene.getObjectByName("Object_111");
        model.scene.updateMatrixWorld(true);
        const inv = head.matrixWorld.clone().invert(),
          v = new T.Vector3();
        const geom = original.geometry.clone(),
          attr = geom.attributes.position;
        for (let i = 0; i < attr.count; i++) {
          original
            .getVertexPosition(i, v)
            .applyMatrix4(original.matrixWorld)
            .applyMatrix4(inv);
          attr.setXYZ(i, v.x, v.y - 0.249, v.z);
        }
        geom.computeVertexNormals();
        geom.computeBoundingSphere();
        head.add(new T.Mesh(geom, original.material));
        original.removeFromParent();
      }
      if (name === "forklift")
        model.scene = parkLift(model.scene, await liftBake);
      models.set(name, model);
      onProgress(++completed / names.length);
    }),
  );
  // Reuse just the skinned gloves and their animation anchors. Keep the
  // imported scene intact so its PBR materials and moving nodes are shared.
  const scene = clone(models.get("scarl").scene);
  const prop = scene.getObjectByName("Gun_scarl");
  prop.name = "Gun_breach";
  const origin = prop.getObjectByName("MuzzleSocket"),
    port = prop.getObjectByName("EjectionPort");
  const art = models.get("breach").scene;
  flintFinish(art);
  art.rotation.y = Math.PI;
  art.scale.setScalar(1.84);
  art.position.set(0, 0.003, 0.321);
  prop.clear().add(art, origin, port);
  origin.position.set(0, 0.09, -0.949);
  port.position.set(0.035, 0.095, 0.008);
  scene.getObjectByName("GripL").position.set(0, 0.036, -0.36);
  art.getObjectByName("shell").visible = false;
  models.set("breach", { scene });
  ktx.dispose();
}

// Fit scanned objects to the same volumes used by movement and ray casting.
export function placeModels(parent, name, transforms, oxide) {
  const source = models.get(name).scene;
  const bounds = new T.Box3().setFromObject(source);
  const size = bounds.getSize(new T.Vector3()),
    center = bounds.getCenter(new T.Vector3());
  source.traverse((o) => {
    if (!o.isMesh) return;
    if (name === "forklift" && o.geometry.hasAttribute("exposurePair"))
      liftFinish(o.material, oxide, bounds);
    // A tiny beacon or dial with physical transmission forces Three to
    // render every opaque object again, even in the puddle reflection.
    // Keep the roughness and environment highlights on these glass inserts.
    if (
      o.material.transmission > 0 &&
      (name === "forklift" || name === "portable_generator")
    ) {
      o.material.transmission = 0;
      o.material.transparent = true;
      o.material.opacity = name === "forklift" ? 0.78 : 0.29;
      o.material.depthWrite = false;
      o.material.forceSinglePass = true;
    }
    const instances = new T.InstancedMesh(
      o.geometry,
      o.material,
      transforms.length,
    );
    instances.castShadow = instances.receiveShadow = true;
    for (const tex of [
      o.material.map,
      o.material.normalMap,
      o.material.roughnessMap,
    ])
      if (tex) tex.anisotropy = 4;
    transforms.forEach(([x, y, z, w, h, d, angle = 0], i) => {
      const matrix = new T.Matrix4()
        .makeTranslation(x, y, z)
        .multiply(new T.Matrix4().makeRotationY(angle))
        .multiply(new T.Matrix4().makeScale(w / size.x, h / size.y, d / size.z))
        .multiply(
          new T.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z),
        )
        .multiply(o.matrixWorld);
      instances.setMatrixAt(i, matrix);
    });
    parent.add(instances);
  });
}

// The two rigs share bone axes but have different bone lengths, bind scales
// and parent spaces. Keep the receiving rest offsets and convert root motion.
const suitClips = new Map();
function retarget(source, actor) {
  if (suitClips.has(source)) return suitClips.get(source);
  const tracks = [];
  const flip = new T.Quaternion().setFromAxisAngle(
    new T.Vector3(1, 0, 0),
    Math.PI,
  );
  const q = new T.Quaternion();
  for (const t of source.tracks) {
    const [node, field] = t.name.split(".");
    if (!actor.getObjectByName(node)) continue;
    if (field === "quaternion") {
      const track = t.clone();
      if (node === "mixamorigHips") {
        for (let i = 0; i < track.values.length; i += 4)
          q.fromArray(track.values, i)
            .premultiply(flip)
            .toArray(track.values, i);
      }
      tracks.push(track);
    } else if (t.name === "mixamorigHips.position") {
      const track = t.clone();
      for (let i = 0; i < track.values.length; i++)
        track.values[i] *= i % 3 === 0 ? 0.0097 : -0.0097;
      tracks.push(track);
    }
  }
  const result = new T.AnimationClip(source.name, source.duration, tracks);
  suitClips.set(source, result);
  return result;
}

export function createActor(root, index, body, portrait = false) {
  const data = models.get("actor");
  const actor = clone(models.get("suit").scene);
  actor.scale.multiplyScalar(1.035);
  actor.traverse((o) => {
    if (o.name.startsWith("mixamorig"))
      o.name = o.name.replace(/_0[0-9]+$/, "");
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    o.material = o.material.clone();
    if (o.material.map) o.material.map.anisotropy = 4;
  });
  outfit(actor, index, portrait);
  root.add(actor);
  const mixer = new T.AnimationMixer(actor);

  function load(name, legOnly = false) {
    const source = data.animations.find((c) => c.name.split("@")[0] === name);
    let clip = retarget(source, actor);
    if (legOnly)
      clip = new T.AnimationClip(
        name,
        clip.duration,
        clip.tracks.filter((t) =>
          /(Leg|Foot|ToeBase)\.quaternion/.test(t.name),
        ),
      );
    const a = mixer.clipAction(clip);
    a.setEffectiveWeight(0).play();
    a.time = clip.duration * ((index * 0.283) % 1);

    return a;
  }
  const idle = load(portrait ? "ready_idle" : "aim_idle"),
    walk = load("aim_walk"),
    run = load("aim_run");
  const patrolIdle = load("ready_idle"),
    patrolWalk = load("ready_walk"),
    backward = load("mocap_walk_B", true);
  const left = load("mocap_walk_L", true),
    right = load("mocap_walk_R", true);
  const death = load("death");
  death.setLoop(T.LoopOnce, 1);
  death.clampWhenFinished = true;
  death.stop();
  const hand = actor.getObjectByName("mixamorigRightHand");
  const support = actor.getObjectByName("mixamorigLeftHand");
  const rightFoot = actor.getObjectByName("mixamorigRightToeBase"),
    leftFoot = actor.getObjectByName("mixamorigLeftToeBase");
  const chest = actor.getObjectByName("mixamorigSpine2");
  const spine = actor.getObjectByName("mixamorigSpine");
  const head = actor.getObjectByName("mixamorigHead");
  const tmp = new T.Vector3(),
    v = new T.Vector3(),
    inverse = new T.Matrix4();
  let relaxed = 0,
    reverse = 0,
    turnLead = 0,
    stride = 0,
    fast = 0,
    side = 0,
    fallen = false,
    age = 0,
    motionTime = (index * 1.71) % (Math.PI * 2);
  const legs = ["Left", "Right"].map((side) =>
    ["UpLeg", "Leg", "Foot"].map((part) =>
      actor.getObjectByName("mixamorig" + side + part),
    ),
  );
  const basePose = [
    ...legs.flat(),
    spine,
    chest,
    head,
    ...(portrait
      ? ["Right", "Left"].flatMap((side) =>
          ["Arm", "ForeArm", "Hand"].map((part) =>
            actor.getObjectByName("mixamorig" + side + part),
          ),
        )
      : []),
  ]
    .filter(Boolean)
    .map((bone) => [bone, bone.quaternion.clone()]);
  function local(bone, out) {
    return out.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inverse);
  }
  return (
    dt,
    speed = 0,
    lateral = 0,
    stagger = 0,
    dead = false,
    forward = speed,
    turn = 0,
    patrol = false,
    lean = 0,
    lookPitch = 0,
    low = 0,
    prone = 0,
  ) => {
    if (dt === 0) {
      relaxed = reverse = turnLead = stride = fast = side = age = 0;
      motionTime = (index * 1.71) % (Math.PI * 2);
      fallen = false;
      death.stop();
      actor.position.y = 0;
    }
    if (dead && !fallen) {
      fallen = true;
      death.reset().play();
      death.timeScale = 1.32;
    }
    if (dead) age += dt;
    if (!dead) motionTime += dt;
    const fall = T.MathUtils.smoothstep(age, 0, 0.19);
    const damp = T.MathUtils.damp;
    stride = damp(stride, Math.min(speed / 1.15, 1), 13, dt);
    fast = damp(fast, T.MathUtils.smoothstep(speed, 1.38, 1.85), 10, dt);
    side = damp(side, T.MathUtils.clamp(lateral / 0.78, -1, 1), 14, dt);
    relaxed = damp(relaxed, patrol ? 1 : 0, patrol ? 3 : 8, dt);
    reverse = damp(
      reverse,
      T.MathUtils.smoothstep(-forward, 0.12, 0.98),
      10,
      dt,
    );
    turnLead = damp(turnLead, T.MathUtils.clamp(turn, -0.48, 0.48), 12, dt);
    const mobile = (1 - fall) * stride;
    if (!portrait) {
      patrolIdle.setEffectiveWeight((1 - fall) * (1 - stride) * relaxed);
      patrolWalk.setEffectiveWeight(mobile * (1 - fast) * relaxed);
    }
    idle.setEffectiveWeight((1 - fall) * (1 - stride) * (1 - relaxed));
    walk.setEffectiveWeight(mobile * (1 - fast) * (1 - relaxed));
    backward.setEffectiveWeight(mobile * reverse * 2.4);
    backward.timeScale = T.MathUtils.clamp(speed / 1.35, 0.5, 1.4);
    run.setEffectiveWeight(mobile * fast);
    walk.timeScale = T.MathUtils.clamp(speed / 1.3, 0.55, 1.25);
    patrolWalk.timeScale = walk.timeScale;
    run.timeScale = T.MathUtils.clamp(speed / 2.65, 0.61, 1.18);
    left.timeScale = right.timeScale = T.MathUtils.clamp(
      speed / 1.43,
      0.49,
      1.2,
    );
    left.setEffectiveWeight((1 - fall) * Math.max(side, 0) * 1.9);
    right.setEffectiveWeight((1 - fall) * Math.max(-side, 0) * 1.9);
    death.setEffectiveWeight(fall);
    for (const [bone, base] of basePose) bone.quaternion.copy(base);
    mixer.update(dt);
    for (const [bone, base] of basePose) base.copy(bone.quaternion);
    // Subtle secondary motion breaks up the perfectly looped animation poses.
    // Restore the sampled pose on the next frame, even for unkeyed bones.
    const idleAmount = (1 - stride) * (1 - fall);
    const walkAmount = stride * (1 - fall);
    const phase = motionTime;
    // Remote players share the walking clips. Bend both knees for a low
    // stance and rotate the whole skeleton around the torso for crawling.
    const crawl = dead ? 0 : prone;
    const bend = dead ? 0 : low * (1 - crawl);
    if (bend > 0)
      for (const [thigh, knee, foot] of legs) {
        thigh.rotateX(-1.12 * bend);
        knee.rotateX(2.18 * bend);
        foot.rotateX(-1.06 * bend);
      }
    actor.rotation.x = crawl * 1.47;
    actor.position.z = -1.23 * crawl;
    if (spine) {
      spine.rotateX(
        0.012 * Math.sin(phase * 1.7) * idleAmount +
          0.018 * Math.sin(phase * 8.5) * walkAmount,
      );
      spine.rotateZ(
        lean * (1 - fall) +
          0.009 * Math.sin(phase * 0.83 + index) * idleAmount +
          0.012 * side * walkAmount,
      );
    }
    if (chest) {
      chest.rotateX(
        -0.62 * lookPitch * (1 - fall) +
          0.28 * bend -
          0.29 * crawl +
          0.009 * Math.sin(phase * 1.7 + 0.5) * idleAmount -
          0.014 * Math.sin(phase * 8.5) * walkAmount,
      );
      chest.rotateY(turnLead * 0.26 * (1 - fall));
      chest.rotateZ(
        0.012 * Math.sin(phase * 0.7 + index * 2) * idleAmount -
          0.018 * side * walkAmount,
      );
    }
    if (head) {
      head.rotateX(-0.72 * crawl - 0.19 * bend);
      head.rotateY(
        turnLead * 0.69 * (1 - fall) +
          0.025 * Math.sin(phase * 0.53 + index) * idleAmount,
      );
      head.rotateZ(
        -lean * 0.6 * (1 - fall) +
          0.012 * Math.sin(phase * 0.91 + index * 0.7) * idleAmount,
      );
    }
    if (stagger > 0 && !dead) {
      const flinch = Math.sin((Math.PI * stagger) / 0.17);
      chest.rotateX(-0.15 * flinch);
      chest.rotateZ((index % 2 ? 1 : -1) * 0.09 * flinch);
    }
    root.updateWorldMatrix(true, false);
    actor.updateMatrixWorld(true);
    inverse.copy(root.matrixWorld).invert();
    const floor =
      Math.min(local(rightFoot, v).y, local(leftFoot, tmp).y) -
      actor.position.y;
    const target =
      (1 - fall) *
      T.MathUtils.lerp(
        T.MathUtils.clamp(0.045 - floor, -0.105 - 0.58 * bend, 0.115),
        0.22,
        crawl,
      );
    const previousY = actor.position.y;
    actor.position.y = dt ? damp(actor.position.y, target, 24, dt) : target;
    if (!dead) {
      local(hand, v);
      local(support, tmp);
      body.position.copy(v);
      body.position.y += 0.025 + actor.position.y - previousY;
      body.position.z += 0.055;
      body.rotation.y = T.MathUtils.clamp((tmp.x - v.x) * 1.5, -0.24, 0.24);
      body.rotation.x = T.MathUtils.clamp(
        (v.y - tmp.y - 0.105) * 1.5,
        -0.16,
        0.18,
      );
    }
  };
}

export function viewAssets(art = "scarl") {
  return {
    rig: models.get(art).scene,
    optics: models.get("optics").scene.clone(),
  };
}
