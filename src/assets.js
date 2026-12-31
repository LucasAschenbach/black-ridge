import { bearing, carry, legsFor, jointHelpers } from "./characters/pose.js";
import { assetURL } from "./asset-url.js";
import { parkLift, liftFinish } from "./world/props/forklift.js";
import { finishBarrier } from "./world/materials/barrier-surface.js";
import { fitFieldGear } from "./characters/field-gear.js";
import { finishHelmetGlass } from "./characters/helmet-glass.js";
import { finishOperatorSurface } from "./characters/operator-surface.js";
import {
  batchWeapon,
  openRearSight,
  detailVss,
  detailSidearm,
  detailPump,
} from "./weapons/weapon-detail.js";
import { scenery } from "./world/district.js";
import { registerCloseSurface } from "./render/site-detail.js";
import { cartonPrint } from "./world/props/freight-label.js";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

// In roster order. Flux wears the gray harness kit in matches and the lobby.
const suits = ["rook", "gray", "vale", "flint"];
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
  "actor-motion",
  ...suits,
  ...Object.keys(scenery),
];
const models = new Map();
const props = new Map();
export const operatorSuit = (index) => suits[index % suits.length];

export const operatorMapFields = [
  "map",
  "normalMap",
  "aoMap",
  "roughnessMap",
  "metalnessMap",
];

// Occlusion, roughness and metalness typically share a single ORM texture.
export function operatorTextures(maps) {
  const textures = new Set();
  for (const material of maps.values())
    for (const field of operatorMapFields)
      if (material[field]) textures.add(material[field]);
  return [...textures];
}

export function disposeOperatorMaps(maps) {
  for (const texture of operatorTextures(maps)) {
    texture.dispose();
    texture.image?.close?.();
  }
  for (const material of maps.values()) material.dispose();
}

// glTF tangent normals point out of the surface. WebGL can upload just
// their X and Y from the decoded image. Three reconstructs positive Z
// for RG textures after filtering. Keep RGB for skin, eyes and the
// first-person weapon, where the longest close-ups reveal small changes.
// Apply this before the first upload, including on streamed replacements.
function packTangentNormal(material) {
  const normal = material?.normalMap;
  if (
    !normal ||
    material.name === "Skin" ||
    material.name === "Eyes" ||
    material.normalMapType !== T.TangentSpaceNormalMap ||
    normal.isCompressedTexture ||
    normal.isDataTexture ||
    normal.type !== T.UnsignedByteType ||
    normal.format !== T.RGBAFormat ||
    normal.colorSpace !== T.NoColorSpace
  ) return;
  normal.format = T.RGFormat;
}

export async function lobbyOperatorMaps(suit, signal, base = "/ridge") {
  const response = await fetch(assetURL(`${base}/${suit}-lobby.glb`), { signal });
  if (!response.ok) return new Map();
  const bytes = await response.arrayBuffer();
  if (signal.aborted) return new Map();
  const { parser } = await new GLTFLoader().parseAsync(bytes, "");
  const materials = await parser.getDependencies("material");
  materials.forEach(packTangentNormal);
  return new Map(materials.map((m) => [m.name, m]));
}

export async function loadAssets(renderer, onProgress, previews = {}, compact = false) {
  const assets = [...names, ...Object.keys(previews)];
  const loader = new GLTFLoader();
  // Each glTF has its own image cache. The six first-person rigs point at
  // the same external arm maps. Reuse their upload, but keep the sampler,
  // channel and UV transform attached to each material's own texture.
  const external = new Map();
  function shareImages({ parser }) {
    for (const [texture, ref] of parser.associations) {
      if (!texture.isTexture || texture.isCompressedTexture) continue;
      const def = parser.json.textures[ref.textures];
      const image = def?.extensions?.EXT_texture_webp?.source ?? def?.source;
      const uri = parser.json.images[image]?.uri;
      if (!uri || /^(data|blob):/.test(uri)) continue;
      const path = T.LoaderUtils.resolveURL(uri, parser.options.path);
      if (external.has(path)) texture.source = external.get(path);
      else external.set(path, texture.source);
    }
  }
  let completed = 0;
  const liftBake = fetch(assetURL("/lift.bin"))
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .catch(() => null);
  const ktx = new KTX2Loader()
    .setTranscoderPath("/basis/")
    .detectSupport(renderer);
  // On iOS WebKit a compressed sub-image upload of the forklift can
  // invalidate the entire GPU context. Use the transcoder's RGBA output
  // there, even when WebGL reports compressed-format support.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) {
    for (const flag of Object.keys(ktx.workerConfig)) ktx.workerConfig[flag] = false;
  }
  loader.setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder);
  // Limit peak image and buffer allocations while parsing the phone pack.
  // In particular, keep the six weapon rigs from decoding concurrently.
  if (compact) ktx.setWorkerLimit(1);
  let next = 0;
  const workers = compact ? Math.min(4, assets.length) : assets.length;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < assets.length) await load(assets[next++]);
    }),
  );
  async function load(name) {
    const path = previews[name] ?? (
      name in scenery || name === "actor-motion" || suits.includes(name)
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
            : name + "/" + name + ".gltf");
    const model = await loader.loadAsync(
      path.startsWith("/") ? path : "/assets/" + path,
    );
    shareImages(model);
    if (!path.startsWith("/view/"))
      model.scene.traverse((part) => {
        packTangentNormal(part.material);
        registerCloseSurface(part, model.parser);
      });
    if (suits.includes(name))
      model.scene.traverse((part) => {
        // glTF primitives sharing a face node also get its morph slots.
        // Avoid uploading three entirely empty expression maps per helmet.
        if (part.material?.name !== "HeadGear.001") return;
        const shapes = Object.values(part.geometry.morphAttributes).flat();
        if (shapes.length && shapes.every((a) => a.array.every((v) => v === 0))) {
          part.geometry.morphAttributes = {};
          delete part.morphTargetDictionary;
          delete part.morphTargetInfluences;
        }
      });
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
    // Lay the loose tyres on their side before fitting them to their low,
    // walkable volumes. The source model has its axle along Z.
    if (name === "old_tyre") model.scene.rotation.x = Math.PI / 2;
    if (name === "scarl") openRearSight(model.scene);
    if (name === "vss") detailVss(model.scene);
    if (name === "680") detailPump(model.scene);
    if (name === "kestrel") detailSidearm(model.scene);
    if (name === "vss" || name === "kestrel") batchWeapon(model.scene);
    // The sidearm rigs retain their source names. Use one identifier in
    // both views so a remote equip doesn't replace the prop every frame.
    if (name === "kestrel" || name === "onyx")
      model.scene.getObjectByName("MuzzleSocket").parent.name = "Gun_" + name;
    if (name === "forklift")
      model.scene = parkLift(model.scene, await liftBake);
    // The parser retains the raw glTF, decoded buffer views and all
    // source materials, even replaced ones. Keep just the runtime data.
    // A streamable prop owns its own accessor request in site-detail.
    models.set(
      name,
      name === "actor-motion"
        ? { animations: model.animations }
        : { scene: model.scene },
    );
    onProgress(++completed / assets.length);
  }
  // One file carries the painted head and helmet. The others name the same
  // materials without their maps, so the textures are fetched and kept once.
  // Uniform, skin and eyes belong to each operator.
  const own = new Set(["operator", "Skin", "Eyes"]);
  const shared = new Map();
  models.get(suits[0]).scene.traverse((o) => {
    if (o.isMesh && !own.has(o.material.name))
      shared.set(o.material.name, o.material);
  });
  for (const suit of [...suits.slice(1), ...Object.keys(previews)])
    models.get(suit).scene.traverse((o) => {
      if (o.isMesh && !own.has(o.material.name))
        o.material = shared.get(o.material.name) ?? o.material;
    });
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
      // On a nonmetallic prop, occlusion (R) and roughness (G) are the
      // only live channels of its ORM. Wait for prop finishes to decide
      // metalness, including the forklift's painted and exposed metal.
      const { metalness, roughnessMap } = o.material;
      if (
        metalness === 0 &&
        roughnessMap?.format === T.RGBAFormat &&
        roughnessMap.type === T.UnsignedByteType &&
        !roughnessMap.isCompressedTexture &&
        !roughnessMap.isDataTexture
      )
        roughnessMap.format = T.RGFormat;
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
      if (tex) tex.anisotropy = 8;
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

export const relaxedBlink = 0.075;

// A saccade precedes the corresponding head turn by a fraction of a
// second. Keep the two eyes coupled. The lash strip is a separate skin.
function eyeMotion(parts, index, portrait) {
  const { smoothstep: ease } = T.MathUtils;
  const blink = (t) => ease(t, 0, 0.066) - ease(t, 0.091, 0.203);
  return (phase, time, calm, relaxed, reload, shot, dead, age, attention, aim) => {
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
    const sight = aim?.weight ?? 0;
    const dip =
      0.86 * down * (1 - sight) +
      0.5 * (ease(reload, 0.041, 0.14) - ease(reload, 0.59, 0.79));
    const lid = Math.max(
      blink(beat - 2.37),
      blink(beat - 5.39),
      blink(beat - 10.72),
      0.71 * blink(beat - 11.074),
      0.23 * dip,
      0.24 * (1 - ease(shot, 0.018, 0.112)),
      // Narrow the lids as the stock seats and the gaze settles.
      relaxedBlink + 0.083 * sight,
    );
    // With the cheek on the comb the head is tipped down and off axis.
    // The pupils turn back towards the lens, moving under the lids while
    // both eyes follow the same point. Keep the blink independent.
    const horizontal = gaze + (sight ? sight * (aim.x - gaze) : 0);
    const vertical = (portrait ? 0.25 : 0.17) - dip + 0.095 * sideways;
    const elevation = vertical + (sight ? sight * (aim.y - vertical) : 0);
    const closure = Math.max(lid, dead ? ease(age, 0, 0.16) : 0);
    // Upper and lower lids travel different distances with GazeUp.
    // Fade their offset together before the two edges meet.
    const open = 1 - ease(closure, 0.14, 0.945);
    for (const [weights, eye] of parts) {
      weights[eye.Blink] = closure;
      if (eye.GazeRight !== undefined)
        weights[eye.GazeRight] = horizontal * open;
      if (eye.GazeUp !== undefined) weights[eye.GazeUp] = elevation * open;
    }
  };
}

// Both draw ranges share every GPU buffer. Switching a single actor must
// never hide the pistol of another operator wearing the same uniform.
const emptyHolsters = new WeakMap();
function emptyHolster(source) {
  if (emptyHolsters.has(source)) return emptyHolsters.get(source);
  const empty = new T.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes))
    empty.setAttribute(name, attribute);
  empty.setIndex(source.index);
  empty.userData = source.userData;
  empty.setDrawRange(0, source.index.count - source.userData.stowedIndices);
  emptyHolsters.set(source, empty);
  return empty;
}

export function createActor(root, index, body, portrait = false, suit = operatorSuit(index)) {
  const data = models.get("actor-motion");
  const actor = clone(models.get(suit).scene);
  const spill = portrait ? null : { value: new T.Vector4(0, 0, 0, 0) };
  const face = [];
  let uniform, skeleton;
  actor.scale.multiplyScalar(1.035);
  actor.traverse((o) => {
    if (o.name.startsWith("mixamorig"))
      o.name = o.name.replace(/_0[0-9]+$/, "");
    if (!o.isMesh) return;
    // SkeletonUtils clones the skin for each primitive. A single actor's
    // meshes can upload the same bone palette once per pass. Keep bind
    // transforms per mesh and never share animated bones across actors.
    if (o.isSkinnedMesh) {
      skeleton ??= o.skeleton;
      if (
        o.skeleton.boneInverses === skeleton.boneInverses &&
        o.skeleton.bones.length === skeleton.bones.length &&
        o.skeleton.bones.every((b, i) => b === skeleton.bones[i])
      )
        o.skeleton = skeleton;
    }
    if (o.material.name === "operator") uniform = o;
    if (o.morphTargetDictionary?.Blink !== undefined)
      face.push([o.morphTargetInfluences, o.morphTargetDictionary]);
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    o.material = o.material.clone();
    finishOperatorSurface(o, spill, index);
    finishHelmetGlass(o.material);
    for (const tex of [o.material.map, o.material.normalMap])
      if (tex) tex.anisotropy = 8;
  });

  // Earlier suits supply the wrist seal as separate geometry.
  if (uniform && !uniform.geometry.attributes._tailor) fitFieldGear(uniform);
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
  const legs = legsFor(root, actor);
  const easeJoints = jointHelpers(actor);
  const straighten = bearing(actor);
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
    hurry = 0,
    drive = 0,
    bank = 0,
    lastForward = 0,
    lastLateral = 0;
  // Upright hip height above the soles, in the actor's own scale.
  const standing = 1.1;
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
      lastCrawl = lastLow = hurry = drive = bank = 0;
      lastForward = forward;
      lastLateral = lateral;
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
    // Lean into a start, sit back into a stop and bank across a change of
    // direction. Acceleration is in units of a full sprint start.
    if (dt > 0) {
      const push = T.MathUtils.clamp((forward - lastForward) / dt / 14, -1, 1);
      const cut = T.MathUtils.clamp((lateral - lastLateral) / dt / 14, -1, 1);
      drive = damp(drive, push, Math.abs(push) > Math.abs(drive) ? 11 : 5, dt);
      bank = damp(bank, cut, Math.abs(cut) > Math.abs(bank) ? 11 : 5, dt);
      lastForward = forward;
      lastLateral = lateral;
    }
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
    straighten(
      (1 - fall) *
        (1 - slump) *
        (1 - prone) *
        (portrait ? 0.94 : 0.62 - 0.2 * fast),
    );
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
    let aim;
    if (!dead) {
      lastCrawl = prone;
      lastLow = low;
    }
    const crawl = lastCrawl * (1 - fall);
    const bend = lastLow * (1 - lastCrawl) * (1 - fall);
    const gait = legs.advance(
      dt,
      stride * (1 - fall),
      bend,
      crawl,
      lateral,
      forward,
    );
    const { bob, sway, twist, run: pace, air, land } = gait;
    const upright = (1 - crawl) * (1 - fall);
    // The pelvis turns with the leading leg and tips towards the free one.
    // The rib cage counters it to keep the sights level.
    const swivel = twist * upright * (0.075 + 0.1 * pace);
    const tip = sway * upright * (0.035 + 0.02 * pace);
    hips.rotateY(swivel);
    hips.rotateZ(tip);
    const stepLean = body.userData.strideStudy?.lean ?? 0;
    hips.rotateX(upright * (0.05 * pace + 0.1 * drive + stepLean));
    // Turn the kneeling hips under the weapon, then unwind through the
    // trunk to keep the shoulders square to the sight line.
    const kneelTurn = animate.stance === "kneel" ? 0.61 : 0;
    actor.rotation.set(crawl * 1.521 + slump * 0.084, -kneelTurn, -0.21 * slump, "XYZ");
    actor.position.set(0, 0, 0);
    if (spine) {
      spine.rotateX(
        (-0.32 + 0.22 * slump) * crawl +
          0.012 * Math.sin(phase * 1.7) * idleAmount +
          upright *
            (0.045 * stride * Math.max(0, forward / 5) +
              0.13 * pace +
              0.1 * drive +
              0.16 * land +
              0.1 * air),
      );
      spine.rotateY(-0.5 * swivel + 0.16 * kneelTurn);
      spine.rotateZ(
        lean * (1 - fall) +
          0.009 * Math.sin(phase * 0.83 + index) * idleAmount +
          0.012 * side * walkAmount -
          0.6 * tip -
          0.09 * bank * upright,
      );
    }
    if (chest) {
      chest.rotateX(
        -0.62 * lookPitch * (1 - fall) +
          0.28 * bend -
          0.49 * crawl +
          0.009 * Math.sin(phase * 1.7 + 0.5) * idleAmount +
          0.06 * pace * upright,
      );
      chest.rotateY(
        turnLead * 0.26 * (1 - fall) +
          0.84 * kneelTurn +
          0.051 * adjust -
          0.08 * watch -
          0.75 * swivel,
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
          0.71 * stepLean -
          (portrait ? 0 : 0.12 * (1 - crawl) * (1 - fall)) -
          upright * (0.17 * pace + 0.12 * drive + 0.12 * land),
      );
      head.rotateY(
        (portrait ? 0.113 * Math.sin(phase * 0.84 + index) - 0.08 : 0) +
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
    // A moving pelvis follows the feet instead of the captured loop.
    const level = standing - 0.05 - 0.045 * pace + bob - v.y;
    actor.position.y =
      (T.MathUtils.lerp(-0.027, level, stride * upright) -
        0.519 * bend -
        0.13 * land * upright) *
        (1 - fall) +
      crawl * (0.249 + 0.018 * stride - v.y + 0.027);
    if (crawl > 0) {
      // The front row of magazine pouches is deep. Rock over the
      // kneepads before settling on the plate and elbows.
      const rollover =
        T.MathUtils.smoothstep(crawl, 0.49, 0.785) -
        T.MathUtils.smoothstep(crawl, 0.827, 1);
      actor.position.y +=
        0.019 * rollover - 0.021 * T.MathUtils.smoothstep(crawl, 0.913, 1);
    }
    // Carry the hips over the supporting boots, further forward at a run.
    const centred = upright * (0.55 + 0.45 * stride);
    actor.position.z =
      -0.106 * bend +
      (-0.305 - v.z) * crawl +
      (0.005 + 0.05 * pace - 0.02 * bend - v.z) * centred;
    actor.position.x = (0.016 + 0.012 * bend) * sway * upright;
    if (animate.stance === "neutral" || animate.stance === "hold") {
      // Upright studio stances. The combat stance leaves both knees
      // flexed even when the boots are side by side on the turntable.
      actor.position.y += animate.stance === "neutral" ? .065 : .043;
    } else if (animate.stance === "kneel" || animate.stance === "kneelLeft") {
      actor.position.y = (kneelTurn ? 0.522 : 0.545) - v.y;
      actor.position.z = -.087 - v.z;
      actor.position.x = -v.x;
    }
    const footing = animate.footing;
    if (footing) actor.position.y += footing.rise;
    actor.updateMatrixWorld(true);
    if (!dead || slump) {
      if (legs.place(bend, crawl, stride, dt, lateral, forward, animate.stance, footing))
        actor.updateMatrixWorld(true);
      if (body.visible)
        aim = hold?.(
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
    look(phase, time, calm, relaxed, reload, shot, dead, age, examine, aim);
    easeJoints();
  };
  animate.actor = actor;
  animate.uniform = uniform;
  animate.suit = suit;
  animate.spill = spill;
  const kit = uniform?.geometry;
  animate.equip = (rig, prop) => {
    if (kit?.userData.stowedIndices) {
      const drawn = prop.name === "Gun_kestrel" || prop.name === "Gun_onyx";
      uniform.geometry = drawn ? emptyHolster(kit) : kit;
    }
    inspection = release = 0;
    hold = carry(root, body, rig, prop, index, portrait, legs.gait);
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
    optic: models.get("optics").scene.getObjectByName("HoloOptic"),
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
