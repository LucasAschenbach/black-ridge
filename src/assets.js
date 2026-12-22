import { portraitCloth } from "./characters/portrait-cloth.js";
import { carry, legsFor } from "./characters/pose.js";
import { parkLift, liftFinish } from "./world/props/forklift.js";
import { finishBarrier } from "./world/materials/barrier-surface.js";
import { finishHelmetGlass } from "./characters/helmet-glass.js";
import { finishOperatorSurface } from "./characters/operator-surface.js";
import {
  batchWeapon,
  detailVss,
  detailSidearm,
  detailPump,
} from "./weapons/weapon-detail.js";
import { scenery } from "./world/district.js";
import { cartonPrint } from "./world/props/freight-label.js";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const suits = ["swat", "swat-remastered"];
const names = [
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
  "shotgun",
  "680",
  "scarl",
  "mp5a5",
  "vss",
  "optics",
  "actor",
  ...suits,
  ...Object.keys(scenery),
];
const models = new Map();
const props = new Map();
export const operatorSuit = (index) => suits[index % suits.length];

export async function lobbyOperatorMaps(suit, signal) {
  const response = await fetch(`/ridge/${suit}-lobby.glb`, { signal });
  if (!response.ok) return new Map();
  const bytes = await response.arrayBuffer();
  if (signal.aborted) return new Map();
  const { parser } = await new GLTFLoader().parseAsync(bytes, "");
  const materials = await parser.getDependencies("material");
  return new Map(materials.map((m) => [m.name, m]));
}

export async function loadAssets(renderer, onProgress) {
  const loader = new GLTFLoader();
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
        name in scenery || name === "actor" || suits.includes(name)
          ? "/ridge/" + name + ".glb"
          : [
                "shotgun",
                "680",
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
      if (name === "vss") detailVss(model.scene);
      if (name === "680") detailPump(model.scene);
      if (name === "kestrel") detailSidearm(model.scene);
      if (name === "vss" || name === "kestrel") batchWeapon(model.scene);
      if (name === "swat-remastered") model.scene.traverse(fitBelt);
      // The sidearm rigs retain their source names. Use one identifier in
      // both views so a remote equip doesn't replace the prop every frame.
      if (name === "kestrel" || name === "onyx")
        model.scene.getObjectByName("MuzzleSocket").parent.name = "Gun_" + name;
      if (name === "forklift")
        model.scene = parkLift(model.scene, await liftBake);
      models.set(name, model);
      onProgress(++completed / names.length);
    }),
  );
  // The new pump's vertical grip travels with its slide. Both character and
  // viewmodel poses consume these contacts, in the unscaled gun space.
  const shotgun = models.get("shotgun").scene;
  const gun = shotgun.getObjectByName("Gun_shotgun");
  const muzzle = gun.getObjectByName("MuzzleSocket");
  const port = gun.getObjectByName("EjectionPort");
  muzzle.position.set(0, 0.128, -1.011);
  port.position.set(0.036, 0.131, 0.183);
  shotgun.getObjectByName("GripL").position.set(0, -0.139, -0.349);
  shotgun.getObjectByName("GripR").position.set(0, -0.05, 0.569);
  gun.clear().add(models.get("680").scene, muzzle, port);
  // Freeze pristine action transforms before the first-person rig starts
  // moving. Remote equips must never inherit an in-progress reload.
  for (const name of ["scarl", "mp5a5", "vss", "shotgun", "kestrel", "onyx"]) {
    props.set(
      name,
      models
        .get(name)
        .scene.getObjectByName("Gun_" + name)
        .clone(),
    );
  }
  ktx.dispose();
}

// Fit scanned objects to the same volumes used by movement and ray casting.
export function placeModels(parent, name, transforms, oxide, finish) {
  const source = models.get(name).scene;
  // The galvanized bin is exported sideways with a non-axis-aligned local
  // frame. Its rotated *box* reaches 16 cm below the physical metal. Fit
  // this pair to the actual vertices so both rolled rims rest on the ground.
  const bounds = new T.Box3().setFromObject(source, name === "metal_trash_can");
  const size = bounds.getSize(new T.Vector3()),
    center = bounds.getCenter(new T.Vector3());
  const finished = new Set();
  source.traverse((o) => {
    if (!o.isMesh) return;
    if (name === "forklift" && o.geometry.hasAttribute("exposurePair"))
      liftFinish(o.material, oxide, bounds);
    if (name === "Barrel_01") drumFinish(o.material, oxide);
    if (name === "cardboard_box_01")
      cartonPrint(o.material, size, center, o.matrixWorld);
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
    if (!finished.has(o.material)) {
      finish?.(name, o.material);
      if (name === "concrete_road_barrier_02" && o.material.userData.stone)
        finishBarrier(o.material);
      finished.add(o.material);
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

// The remastered belt has a soft utility pouch well in front of the plate.
// A single shared shape key compresses its fabric when lying on it. Work
// in fractions of bind height so the source armature scale cancels out.
function fitBelt(mesh) {
  if (!mesh.isSkinnedMesh || mesh.material.name !== "Body.001") return;
  const geometry = mesh.geometry;
  const { position, skinIndex } = geometry.attributes;
  const torso = mesh.skeleton.bones.map((b) => /Hips|Spine/.test(b.name));
  const delta = new T.BufferAttribute(new Float32Array(position.count * 3), 3);
  const height = geometry.boundingBox.max.y;
  for (let i = 0; i < position.count; i++) {
    if (!torso[skinIndex.getX(i)]) continue;
    const z = position.getZ(i),
      y = position.getY(i) / height;
    if (z < height * 0.087 || y < 0.56 || y > 0.85) continue;
    const mask =
      T.MathUtils.smoothstep(y, 0.56, 0.63) -
      T.MathUtils.smoothstep(y, 0.792, 0.85);
    delta.setZ(i, -(z - 0.087 * height) * 0.524 * mask);
  }
  delta.name = "Pressure";
  geometry.morphAttributes.position = [delta];
  geometry.morphTargetsRelative = true;
  mesh.updateMorphTargets();
}

// A saccade precedes the corresponding head turn by a fraction of a
// second. Keep the two eyes coupled. The lash strip is a separate skin.
function eyeMotion(parts, index, portrait) {
  const { smoothstep: ease } = T.MathUtils;
  const blink = (t) => ease(t, 0, 0.066) - ease(t, 0.091, 0.203);
  return (phase, time, calm, relaxed, reload, shot, dead, age, attention) => {
    const beat = (phase + 2.63 * index) % (14.28 + 0.36 * (index % 5));
    const down = Math.max(
      attention,
      (ease(time, 3.669, 3.76) - ease(time, 4.76, 4.872)) * calm,
    );
    const check =
      (ease(time, 7.09, 7.2) - ease(time, 8.34, 8.44)) * calm * relaxed;
    const scan = (portrait ? 1 : relaxed) * calm;
    const sideways =
      (ease(beat, 1.3, 1.37) -
        ease(beat, 2.38, 2.46) -
        0.86 * (ease(beat, 5.51, 5.59) - ease(beat, 7.16, 7.22))) *
      scan;
    const gaze =
      0.48 * sideways +
      0.57 * down -
      0.89 * check +
      0.064 * Math.sin(phase * 2.35);
    const dip =
      0.86 * down +
      0.5 * (ease(reload, 0.041, 0.14) - ease(reload, 0.59, 0.79));
    const lid = Math.max(
      blink(beat - 2.37),
      blink(beat - 5.39),
      blink(beat - 10.72),
      0.71 * blink(beat - 11.074),
      0.23 * dip,
      0.24 * (1 - ease(shot, 0.018, 0.112)),
    );
    const close = dead ? ease(age, 0, 0.16) : 0;
    for (const [weights, eye] of parts) {
      weights[eye.Blink] = Math.max(close, lid);
      if (eye.GazeRight !== undefined) {
        weights[eye.GazeRight] = gaze * (1 - close);
        weights[eye.GazeUp] = (-dip + 0.095 * sideways) * (1 - close);
      }
    }
  };
}

// Linear reflectance multipliers applied to the two artists' very different
// albedos. Each row addresses hardware, fatigues, plates and webbing. Keep the
// original occlusion and wear and share one program between all four kits.
const fabrics = [
  [0.46, 0.51, 0.54, 0.81, 1.05, 1.29, 0.54, 0.59, 0.68, 0.86, 0.87, 0.78],
  [1.32, 1.38, 1.44, 2.08, 2.52, 2.68, 1.21, 1.38, 1.47, 2.66, 2.63, 2.14],
  [0.42, 0.45, 0.41, 1.02, 1.13, 0.72, 0.57, 0.64, 0.43, 1.39, 1.14, 0.72],
  [1.44, 1.32, 1.19, 3.26, 2.57, 1.7, 1.38, 1.21, 0.92, 3.96, 2.87, 1.65],
].map((row) => new Float32Array(row));
function fieldFinish(mesh, index) {
  const m = mesh.material;
  if (mesh.geometry.attributes._garment) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.fabricDye = { value: fabrics[index % 4] };
      shader.vertexShader =
        "attribute float _garment; uniform vec3 fabricDye[4];\n" +
        shader.vertexShader.replace(
          "#include <color_vertex>",
          `#include <color_vertex>
          vColor.rgb *= fabricDye[int(_garment)];`,
        );
    };
  } else if (m.name === "pouch") {
    m.color.setRGB(...fabrics[index % 4].subarray(9));
  } else if (m.name === "helmet" || m.name === "gloves") {
    m.color.multiplyScalar(1.46);
  }
}

export function createActor(root, index, body, portrait = false) {
  const data = models.get("actor");
  const suit = operatorSuit(index);
  const actor = clone(models.get(suit).scene);
  const spill = portrait ? null : { value: new T.Vector4(0, 0, 0, 0) };
  let pouch;
  const face = [];
  actor.scale.multiplyScalar(1.035);
  actor.traverse((o) => {
    if (o.name.startsWith("mixamorig"))
      o.name = o.name.replace(/_0[0-9]+$/, "");
    if (!o.isMesh) return;
    if (o.morphTargetDictionary?.Pressure === 0)
      pouch = o.morphTargetInfluences;
    if (o.morphTargetDictionary?.Blink !== undefined)
      face.push([o.morphTargetInfluences, o.morphTargetDictionary]);
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    o.material = o.material.clone();
    if (portrait)
      o.geometry = portraitCloth(
        o.geometry,
        suit === "swat" ? o.skeleton : null,
      );
    fieldFinish(o, index);
    finishOperatorSurface(o, spill);
    finishHelmetGlass(o.material);
    if (o.material.map) o.material.map.anisotropy = 4;
  });

  root.add(actor);
  const mixer = new T.AnimationMixer(actor);
  const look = eyeMotion(face, index, portrait);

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
  const bone = (part) => actor.getObjectByName("mixamorig" + part);
  const chest = bone("Spine2"),
    spine = bone("Spine"),
    head = bone("Head"),
    hips = bone("Hips");
  const legs = legsFor(root, actor, suit === "swat-remastered");
  let hold,
    inspection = 0,
    release = 0;
  const v = new T.Vector3(),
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
  const basePose = [];
  actor.traverse((joint) => {
    if (joint.isBone) basePose.push([joint, joint.quaternion.clone()]);
  });
  let lastCrawl = 0,
    lastLow = 0,
    hurry = 0;
  const animate = (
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
    reload = 0,
    shot = 1,
    reloadMotion,
    inspect = 0,
    slideOpen = false,
  ) => {
    if (dt === 0) {
      relaxed = reverse = turnLead = stride = fast = side = age = 0;
      motionTime = (index * 1.71) % (Math.PI * 2);
      fallen = false;
      death.stop();
      lastCrawl = lastLow = hurry = 0;
      inspection = release = 0;
      actor.position.set(0, 0, 0);
    }
    if (dead && !fallen) {
      fallen = true;
      death.reset().play();
      death.timeScale = 1.32;
    }
    if (dead) age += dt;
    if (!dead) motionTime += dt;
    // A downed prone player slumps in place. Blending straight to the
    // standing death clip would lever the entire torso back onto its feet.
    const slump =
      dead && lastCrawl > 0.54 ? T.MathUtils.smoothstep(age, 0, 0.37) : 0;
    const fall = slump ? 0 : T.MathUtils.smoothstep(age, 0, 0.19);
    const damp = T.MathUtils.damp;
    stride = damp(stride, Math.min(speed / 1.15, 1), 13, dt);
    fast = damp(
      fast,
      T.MathUtils.smoothstep(speed, 1.5, 3.2) * (1 - 0.9 * low),
      10,
      dt,
    );
    hurry = damp(hurry, T.MathUtils.smoothstep(speed, 3.35, 5.3), 9, dt);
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
    mixer.update(slump ? 0 : dt);
    for (const [bone, base] of basePose) base.copy(bone.quaternion);
    // Subtle secondary motion breaks up the perfectly looped animation poses.
    // Restore the sampled pose on the next frame, even for unkeyed bones.
    const idleAmount = (1 - stride) * (1 - fall);
    const walkAmount = stride * (1 - fall);
    const phase = motionTime;
    // Let the eyes lead a small weight shift. Start each actor on a
    // different beat. Firing, moving or going prone suppresses the gesture.
    const time = (phase + index * 2.311) % (10.86 + 0.44 * (index % 4));
    // The local view can interrupt an inspection between two snapshots.
    // Release the last pose in place instead of unwinding it backwards.
    if (inspect) {
      inspection = inspect / 127;
      release = 1;
    } else release = Math.max(0, release - dt * 10);
    if (dead || reload || shot < 0.2) release = 0;
    const attention = release * (1 - prone) * idleAmount;
    const progress = Math.abs(inspection);
    const examine =
      attention *
      (T.MathUtils.smoothstep(progress, 0.025, 0.17) -
        T.MathUtils.smoothstep(progress, 0.825, 0.99));
    const calm =
      idleAmount *
      (1 - examine) *
      (1 - prone) *
      T.MathUtils.smoothstep(shot, 0.52, 0.97) *
      (reload ? 0 : 1);
    const glance =
      calm *
      (T.MathUtils.smoothstep(time, 3.8, 4.21) -
        T.MathUtils.smoothstep(time, 4.86, 5.32));
    const adjust =
      calm *
      (portrait ? 1 : 0.27 + 0.65 * relaxed) *
      (T.MathUtils.smoothstep(time, 4.12, 4.52) -
        T.MathUtils.smoothstep(time, 4.97, 5.58));
    const watch =
      relaxed *
      idleAmount *
      (T.MathUtils.smoothstep(time, 7.23, 7.61) -
        T.MathUtils.smoothstep(time, 8.48, 9.02));
    look(phase, time, calm, relaxed, reload, shot, dead, age, examine);
    if (!dead) {
      lastCrawl = prone;
      lastLow = low;
    }
    const crawl = lastCrawl * (1 - fall);
    const bend = lastLow * (1 - lastCrawl) * (1 - fall);
    actor.rotation.set(crawl * 1.521 + slump * 0.084, 0, -0.21 * slump, "XYZ");
    actor.position.set(0, 0, 0);
    if (spine) {
      spine.rotateX(
        (-0.32 + 0.22 * slump) * crawl +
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
          0.49 * crawl +
          0.009 * Math.sin(phase * 1.7 + 0.5) * idleAmount -
          0.014 * Math.sin(phase * 8.5) * walkAmount,
      );
      chest.rotateY(
        turnLead * 0.26 * (1 - fall) + 0.051 * adjust - 0.08 * watch,
      );
      chest.rotateZ(
        0.012 * Math.sin(phase * 0.7 + index * 2) * idleAmount -
          0.018 * side * walkAmount,
      );
    }
    if (head) {
      head.rotateX(
        (portrait ? 0.23 : 0.063) * glance +
          0.33 * examine +
          0.32 * slump -
          0.731 * crawl -
          0.19 * bend -
          (portrait ? 0 : 0.25 * (1 - crawl) * (1 - fall)),
      );
      head.rotateY(
        (portrait ? 0.126 * Math.sin(phase * 0.84 + index) : 0) +
          (0.154 + 0.182 * relaxed) * glance +
          0.12 * examine -
          0.41 * watch +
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
    // Pivot about the pelvis, rather than swinging the legs up from the
    // toes. Keep the vertical component of the original stride and breathing.
    hips.updateWorldMatrix(true, false);
    inverse.copy(root.matrixWorld).invert();
    v.setFromMatrixPosition(hips.matrixWorld).applyMatrix4(inverse);
    actor.position.y =
      (-0.027 - 0.519 * bend) * (1 - fall) + crawl * (0.231 - v.y + 0.027);
    if (pouch) pouch[0] = T.MathUtils.smoothstep(crawl, 0.456, 0.717);
    if (crawl > 0) {
      // The remastered vest has deeper front pouches. Rock over the
      // kneepads before settling on the plate and elbows.
      const rollover =
        T.MathUtils.smoothstep(crawl, 0.49, 0.785) -
        T.MathUtils.smoothstep(crawl, 0.827, 1);
      actor.position.y +=
        0.019 * rollover - 0.021 * T.MathUtils.smoothstep(crawl, 0.913, 1);
    }
    actor.position.z = -0.106 * bend + (-0.305 - v.z) * crawl;
    actor.updateMatrixWorld(true);
    if (!dead || slump) {
      if (legs(bend, crawl, stride, dt, lateral, forward))
        actor.updateMatrixWorld(true);
      if (body.visible)
        hold?.(
          phase,
          relaxed,
          hurry,
          lookPitch,
          crawl,
          reload,
          shot,
          adjust,
          reloadMotion,
          inspection,
          attention,
          slideOpen,
        );
    }
  };
  animate.spill = spill;
  animate.equip = (rig, prop) => {
    inspection = release = 0;
    hold = carry(root, body, rig, prop, index, portrait);
  };
  return animate;
}

export function weaponProp(art) {
  const prop = props.get(art).clone();
  prop.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = true;
      o.castShadow = !o.material.transparent;
      o.raycast = () => {};
    }
  });
  return prop;
}

export function viewAssets(art = "scarl") {
  return {
    rig: models.get(art).scene,
    optics: models.get("optics").scene.clone(),
  };
}

// Break up identical red drums with chipped enamel and oxidized seams.
// Stable across the instance compaction used for the reflection camera.
function drumFinish(material, oxide) {
  material.side = T.FrontSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.drumOxide = { value: oxide };
    shader.vertexShader =
      "varying float drumID;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n drumID=sin(dot(instanceMatrix[3].xz,vec2(1.91,.45)));",
      );
    shader.fragmentShader =
      "varying float drumID; uniform sampler2D drumOxide;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
 #include <map_fragment>
 vec2 cyl=vec2(dot(lightPosition.xz,vec2(.84,1.)),lightPosition.y);
 vec3 flake=texture2D(drumOxide,cyl*1.23).rgb;
 float spot=texture2D(drumOxide,cyl*4.29).r;
 float rim=exp(-abs(fract(cyl.y*2.75)-.5)*15.);
 float corrosion=smoothstep(.22,.41,.42*flake.r+.59*spot+.126*rim+.18*exp(-cyl.y*6.));
 float redPaint=smoothstep(.04,.18,diffuseColor.r-diffuseColor.g);
 vec3 faded=mix(diffuseColor.rgb,vec3(.39,.69,.66)*diffuseColor.r,step(.32,drumID)*redPaint);
 diffuseColor.rgb=mix(faded*(.58+flake.g*.8),vec3(.198,.062,.025)*(.39+1.6*flake.r),corrosion);
 diffuseColor.rgb*=.4+.6*smoothstep(0.,.31,cyl.y);
 `,
      );
  };
}
