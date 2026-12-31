import { modes } from "../multiplayer/rules.js";
import { mossLayer } from "./world/nature/moss.js";
import { forkliftCollision, vehicles } from "./world/props/forklift-collision.js";
import { switchgear } from "./world/props/switchgear.js";
import { dispatch } from "./world/dispatch.js";
import { structuralFinish } from "./world/materials/structural.js";
import { retainingWall } from "./world/retaining-wall.js";
import { makeFreight } from "./world/props/freight.js";
import { machineryFinish } from "./world/props/machinery.js";
import { propFinish } from "./world/materials/props-finish.js";
import { paintLine, serviceMarkings } from "./world/materials/floor-paint.js";
import { wallRaise, worldScale } from "./weapons/weapon-motion.js";
import { lobbySlot } from "./ui/deployment.js";
import { setupControls } from "./ui/controls.js";
import { controller } from "./ui/gamepad.js";
import { phoneInput, touchControls } from "./ui/touch.js";
import { sizeViewport, viewport } from "./ui/viewport.js";
import { fitKit, fittedSight, variants } from "./game/attachments.js";
import { playerBody, remoteKit } from "./characters/actor-gear.js";
import { fieldKit } from "./ui/field-kit.js";
import { library } from "../recording/library.js";
import { body, decision } from "../recording/schema.js";
import { actorFlash } from "./render/flash.js";
import { gunLight } from "./render/muzzle-light.js";
import { lightEquipment } from "./render/weapon-sun.js";
import { interior } from "./world/interior.js";
import { litter } from "./world/nature/litter.js";
import { tankFarm } from "./world/transfer.js";
import { closingView } from "./ui/finale.js";
import { soundtrack } from "./audio/soundtrack.js";
import { confirmExit, operatorCards, privateLobby, savedCallsign } from "../multiplayer/party.js";
import { Connection } from "../multiplayer/client.js";
import {
  advanceFocus,
  profiles,
  spread,
  hitValue,
  pattern,
  danger,
  reloadDuration,
  advanceReload,
} from "./game/combat.js";
import { cacheSun, createCulling, finishCapture } from "./render/rendering.js";
import { loadActorDetail, setActorDetail } from "./render/actor-detail.js";
import { loadLevels } from "./render/mesh-levels.js";
import { resetStats, damage, standings } from "./game/standings.js";
import { damageLens } from "./ui/damage.js";
import { drawBearing } from "./ui/field.js";
import { createVisor } from "./ui/visor.js";
import { weaponProfile } from "./ui/interface.js";
import { markings } from "./world/materials/markings.js";
import { margins } from "./world/nature/margins.js";
import { thaw } from "./world/nature/thaw.js";
import { overgrowth } from "./world/nature/overgrowth.js";
import { loadLighting, applyLighting } from "./render/irradiance.js";
import { captureHall, loadHall, projectNorthLight } from "./render/hall-light.js";
import { loadReflections } from "./render/probe-atlas.js";
import { serviceBay } from "./world/hall-detail.js";
import { wiredGlass } from "./render/glazing.js";
import { roof, spillway, turbine } from "./world/powerhouse.js";
import { transmissionTower } from "./world/props/pylon.js";
import {
  hardpoint,
  createMatch,
  defending,
  individualSpawn,
  rivalScore,
  dominationZones,
  inZone,
  captureSeconds,
  zones,
  orders,
  spawn,
  resetBot,
  runBot,
  footstep,
  gunshot,
  passingShot,
  clearPath,
  traversable,
  surfaceHeight,
  spawnShield,
  protectedAt,
} from "./game/match.js";
import {
  lobby,
  soloSettings,
  soloTitle,
  kitSummary,
  showcase,
  loadingLobby,
  progress,
  roster,
  kits,
  difficulty,
  clockText,
} from "./ui/lobby.js";
import {
  siteWorks,
  cargoSkin,
  cargoDetail,
  cargoFinish,
  siteLabels,
  serviceDrains,
} from "./world/site-works.js";
import { scenery, footprints, refinery } from "./world/district.js";
import { yardDetail } from "./world/props/yardDetail.js";
import { evening, skyYaw, sunlight, puddles } from "./render/daylight.js";
import { ridgeline } from "./world/nature/ridgeline.js";
import { installGantry } from "./world/gantry.js";
import { Motion } from "./game/movement.js";
import { cinema } from "./render/cinema.js";
import { framePacer } from "./render/pacing.js";
import { performanceOverlay } from "./ui/performance.js";
import { mobileRatio, resolutionBudget } from "./render/resolution.js";
import mobileAssets from "./render/mobile-assets.json";
import { assetURL } from "./asset-url.js";
import { groundContacts } from "./render/ground-contacts.js";
import { broadSun } from "./render/sun-filter.js";
import { fineRelief } from "./world/materials/ground-relief.js";
import { overview } from "./ui/overview.js";
import { weatherRoad, atmosphere } from "./render/atmosphere.js";
import { makeField } from "./game/navigation.js";
import { foley } from "./audio/foley.js";
import { shotReflections } from "./audio/weapon-audio.js";
import { prepareShots, traceVolley } from "./render/shot-trace.js";
import { createImpacts } from "./render/effects.js";
import { buildView } from "./weapons/viewmodel.js";
import { reloadCues } from "./weapons/weapon-motion.js";
import { fitWarehouse } from "./world/warehouse.js";
import {
  loadAssets,
  operatorSuit,
  placeModels as placeAsset,
  createActor,
  viewAssets,
  weaponProp,
} from "./assets.js";
import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { staticBatch } from "./render/static-batch.js";
const $ = (id) => document.getElementById(id),
  V = T.Vector3,
  pi = Math.PI;
// Carry existing local preferences and personal bests into the new namespace.
try {
  for (const oldKey of Object.keys(localStorage)) {
    if (!oldKey.startsWith("astra.")) continue;
    const next = "blackridge." + oldKey.slice(6);
    if (localStorage.getItem(next) === null)
      localStorage.setItem(next, localStorage.getItem(oldKey));
  }
} catch {}
const labRun =
  import.meta.env.DEV &&
  import.meta.env.MODE === "lab" &&
  new URLSearchParams(location.search).get("policy");
let labRoom;
const phone = phoneInput();
document.documentElement.classList.toggle("phone", phone);
sizeViewport(phone, innerWidth, innerHeight);
const options = lobby(labRun, phone);
// A checkpoint uses the room transport with the lobby's actual match rules.
const roomMatch = () => !trial && (options.mode === 2 || !!labRun);
const {
  rec,
  config: recordConfig,
  showNotice,
} = library(() => network?.consent());
function consent() {
  return {
    allow: recordConfig.enabled && recordConfig.online,
    share: !!recordConfig.uploadURL,
  };
}
function sceneMap() {
  return { blocks, zones };
}
// Replay samples continue through respawn, when only the world camera is visible.
function visibleViewModel() {
  return !respawn && hands.visible ? model : null;
}
function readRecording() {
  const own = {
    hp,
    slot,
    fittings: weapon.fittings ?? 0,
    ammo,
    reserve,
    loading,
    cool,
    zoom,
    swap: swapTime,
    respawn,
  };
  let visible = 0,
    spotted = 0;
  const visibleActors = [];
  const scope = visibleViewModel()?.scope;
  const projection = new T.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  const point = new V();
  for (const f of foes) {
    if (rec.personal) break;
    if (f.vacant || f.hp <= 0) continue;
    const bit = 1 << (network ? f.recordId : f.idx);
    if (f.spotted) spotted |= bit;
    point.set(f.p.x, f.p.eye ?? 1.43, f.p.z);
    if (scope?.bell.w) {
      if (!scope.projectMarker(point, camera)) continue;
    } else point.applyMatrix4(projection);
    if (
      Math.abs(point.x) <= 1 &&
      Math.abs(point.y) <= 1 &&
      Math.abs(point.z) <= 1 &&
      clearPath(f.p, pos, blocks)
    ) {
      visible |= bit;
      visibleActors.push({
        id: network ? f.recordId : f.idx,
        x: f.p.x,
        z: f.p.z,
        eye: f.p.eye,
        yaw: f.yaw,
        screenX: point.x,
        screenY: point.y,
      });
    }
  }
  const view = {
    x: pos.x,
    z: pos.z,
    eye: pos.y,
    yaw: camera.rotation.y,
    pitch: camera.rotation.x,
    roll: camera.rotation.z,
    fov: camera.fov,
    aspect: camera.aspect,
    visible,
    spotted,
    points,
    blood,
    ...(blood > 0 && !rec.personal && { incoming }),
    hitTime,
    viewTick: network?.displayTick,
    sensitivity: +$("sens").value,
    ads: +$("ads").value,
    team: network?.latest?.actors[network.latest.id]?.team ?? 0,
    scoreboard: +!!keys.Tab,
  };
  const rows = network
    ? []
    : [
        {
          id: -1,
          human: 1,
          team: 0,
          operator: currentOperator,
          life: recordLife,
          x: motion.body.x,
          z: motion.body.z,
          y: motion.height,
          eye: pos.y,
          yaw: yaw + pi,
          pitch,
          ...body(motion),
          ...own,
        },
        ...foes.map((f) => ({
          id: f.idx,
          human: 0,
          team: f.team,
          operator: f.arsenal.operator,
          slot: f.arsenal.slot,
          ammo: f.arsenal.ammo[f.arsenal.slot],
          loading: f.arsenal.loading,
          swap: f.arsenal.swap,
          life: f.lives,
          hp: f.hp,
          x: f.p.x,
          z: f.p.z,
          y: f.p.y,
          eye: f.p.eye,
          yaw: f.yaw,
          lean: f.lean,
          ...(f.hp > 0 ? f.recordPlan : null),
        })),
      ];
  return { actors: rows, game: match, view, motion, own, visibleActors };
}
const scoreAudio = soundtrack();
const reportBackdrop = new Image();
reportBackdrop.fetchPriority = "low";
if (phone) {
  $("quality").value = "mobile";
  $("frameLimit").value = "30";
}
let inLobby = true,
  portrait,
  currentOperator = 0,
  operator = roster[0],
  rules = difficulty[1],
  models = [];
const localTools =
  import.meta.env.DEV &&
  (import.meta.env.VITE_EDITOR ?? "true") === "true" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
// The public build has no workshop. Keep the two useful choices there.
if (!localTools) {
  const overlay = $("performanceOverlay");
  overlay.querySelector('[value="auto"]').remove();
  overlay.value = "off";
}
for (const id of [
  "sens",
  "ads",
  "stickSens",
  "stickAds",
  "touchSens",
  "touchAds",
  "touchOpacity",
  "fov",
  "vol",
  "music",
  "menuVolume",
  "quality",
  "resolution",
  "frameLimit",
  "performanceOverlay",
  "mobileLight",
  "blur",
  "bodycam",
]) {
  const el = $(id);
  const numeric = el.type === "range";
  try {
    const saved = localStorage.getItem("blackridge." + id);
    if (saved && (numeric || Array.from(el.options).some(o=>o.value===saved))) el.value = saved;
  } catch {}
  function displayRange() {
    if (id === "touchOpacity")
      document.documentElement.style.setProperty("--touch-opacity", el.valueAsNumber / 100);
    $(id + "Value").textContent = el.value + (id === "fov" ? "°" : "%");
    if (id === "fov") {
      // Approximate framing from a fixed image, relative to the widest angle.
      $("viewPreview").style.setProperty(
        "--zoom",
        Math.tan((+el.max * pi) / 360) / Math.tan((el.valueAsNumber * pi) / 360),
      );
    }
    const fill =
      (el.valueAsNumber - Number(el.min)) / (Number(el.max) - Number(el.min));
    el.style.setProperty("--fill", 100 * fill + "%");
  }
  function sync() {
    if (id === "quality" || id === "resolution") resize();
    else if (id === "mobileLight") {
      world.userData.mobileLight = world.userData.mobile && el.value === "on";
      pausedFrame = false;
    } else if (numeric) displayRange();
    if (["vol", "music"].includes(id)) scoreAudio.mix();
    if (id === "vol" && master) master.gain.value = +el.value / 100;
    try {
      localStorage.setItem("blackridge." + id, el.value);
    } catch {}
  }
  if (numeric) displayRange();
  el.oninput = sync;
}
// Migrate the former visor preset once. Each effect is now independent.
for (const id of ["hudCurve", "hudSway"]) {
  const toggle = $(id),
    key = "blackridge." + id;
  try {
    const saved = localStorage.getItem(key) ?? localStorage.getItem("blackridge.visor");
    if (saved !== null) toggle.checked = saved === "1";
  } catch {}
  toggle.onchange = () => {
    try {
      localStorage.setItem(key, toggle.checked ? "1" : "0");
    } catch {}
  };
}
let master;
setupControls(phone || navigator.maxTouchPoints > 0);
$("options").onclick = () => $("settings").showModal();
// Deciding before the first request avoids transient full-size decodes on
// phones. A preset switch during a match never unloads a live weapon or rig.
const compactAssets = $("quality").value === "mobile";
const mobilePaths = new Set(compactAssets ? mobileAssets : []);
function modelURL(url) {
  return assetURL(mobilePaths.has(url) ? "/mobile" + url.replace(/\.jpg$/, ".webp") : url);
}
T.DefaultLoadingManager.setURLModifier(modelURL);
function graphicsError(title, message, recover = false) {
  const dialog = $("graphicsIssue");
  if (dialog.open) return;
  $("graphicsTitle").textContent = title;
  $("graphicsMessage").textContent = message;
  $("graphicsRetry").onclick = () => location.reload();
  const light = $("graphicsLight");
  const recoveryHeight = $("resolution").value === "360" ? "360" : "540";
  light.textContent = "Use Mobile at " + recoveryHeight + "p without volumetric light";
  light.hidden = !recover || (compactAssets && $("quality").value === "mobile" &&
    $("mobileLight").value === "off" && $("resolution").value === recoveryHeight);
  light.onclick = () => {
    try {
      localStorage.setItem("blackridge.quality", "mobile");
      localStorage.setItem("blackridge.resolution", recoveryHeight);
      localStorage.setItem("blackridge.frameLimit", "30");
      localStorage.setItem("blackridge.mobileLight", "off");
      location.reload();
    } catch {
      light.hidden = true;
      $("graphicsMessage").textContent = "The browser cannot save graphics settings. Close other tabs and reload.";
    }
  };
  dialog.oncancel = (e) => e.preventDefault();
  dialog.showModal();
}
let renderer;
try {
  renderer = new T.WebGLRenderer({ antialias: !compactAssets });
} catch (error) {
  graphicsError("WebGL 2 unavailable",
    "Black Ridge needs WebGL 2. Try a current browser with hardware acceleration, or close other tabs and reload.");
  throw error;
}
renderer.domElement.addEventListener("webglcontextlost", () => {
  // Cached depth and reflection targets cannot be recreated from their
  // source textures alone. Stop inputs and offer a deliberate restart.
  if (active) pause();
  graphicsError("Graphics interrupted",
    "The browser released the graphics session. Reload to return to the lobby.", true);
});
document.body.append(renderer.domElement);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
renderer.autoClear = false;
const drawScene = cinema(renderer);
const worldBudget = resolutionBudget(renderer);
const frameStats = performanceOverlay(renderer, $("frameStats"), $("performanceOverlay"));
const drawVisor = createVisor(renderer);
const stainLens = damageLens($("damage"));
const world = new T.Scene(),
  camera = new T.PerspectiveCamera(66, 1, 0.025, 250),
  hands = new T.Scene(),
  view = new T.PerspectiveCamera(60, 1, 0.01, 5);
const present = framePacer();
let renderTime = 0;
let pausedFrame = false;
function resize() {
  present(0, 0);
  pausedFrame = false;
  if (!innerWidth || !innerHeight) return;
  sizeViewport(phone, innerWidth, innerHeight);
  const { width: w, height: h } = viewport;
  // Auto follows the quality preset. Explicit heights keep the window's
  // aspect ratio and leave HUD layout and the camera field of view alone.
  const adaptive = $("resolution").querySelector('[value="adaptive"]');
  const mobile = world.userData.mobile = $("quality").value === "mobile";
  $("mobileLight").parentElement.hidden = !mobile;
  $("blur").parentElement.hidden = mobile;
  world.userData.mobileLight = mobile && $("mobileLight").value === "on";
  adaptive.disabled = !mobile && +$("quality").value <= 1;
  if (adaptive.disabled && $("resolution").value === "adaptive") {
    $("resolution").value = "auto";
    try {
      localStorage.setItem("blackridge.resolution", "auto");
    } catch {}
  }
  const mode = $("resolution").value;
  const scale = mode === "native" ? devicePixelRatio : Number(mode) / h;
  const auto = mobile ? mobileRatio(w, h, devicePixelRatio) :
    Math.min(devicePixelRatio, +$("quality").value);
  const variable = mode === "adaptive" || (mobile && mode === "auto");
  $("qualityNote").hidden = !mobile && !compactAssets;
  $("qualityNote").textContent = compactAssets !== mobile
    ? "Reload the page to switch texture packs and shadow resolution."
    : variable ? "Auto adapts the world to frame time. Weapons and sights stay sharp."
    : "Mobile uses lighter textures and shadows. Choose Auto for adaptive resolution.";
  broadSun.value = fineRelief.value = +$("quality").value > 1;
  // Bound memory use for the multisampled scene and postprocessing targets.
  const budget = Math.sqrt((3840 * 2160) / (w * h));
  const limit = Math.min(8192, renderer.capabilities.maxTextureSize);
  renderer.setPixelRatio(Math.min(scale || auto, budget, limit / Math.max(w, h)));
  // The stylesheet owns the canvas layout. A stale inline width here can
  // widen the layout viewport after rotation and shrink the entire HUD.
  renderer.setSize(w, h, false);
  const { width, height } = renderer.domElement;
  $("renderSize").textContent = width + " × " + height;
  $("renderSize").title = variable
    ? "World resolution varies with frame time. Weapons and sights stay at output resolution."
    : "The world renders at this resolution.";
  for (const c of [camera, view]) {
    c.aspect = w / h;
    c.updateProjectionMatrix();
  }
}
onresize = resize;
resize();
const loadingAssets = loadAssets(renderer, (fraction) => {
  progress(fraction === 1 ? "Preparing scene" : "Loading assets", fraction * 66);
}, {}, compactAssets);
const operatorLevels = loadActorDetail();
const siteLevels = loadLevels("site");
// Include the surface textures in the one-time reflection capture.
const surfaces = new T.LoadingManager();
surfaces.setURLModifier(modelURL);
const surfacesReady = new Promise((resolve) => (surfaces.onLoad = resolve));
// More texture requests arrive when the procedural landscape is built.
// Don't resolve the manager in a gap between those batches.
surfaces.itemStart("landscape");
const loader = new T.TextureLoader(surfaces);
const tiles = new Map();
function texture(file, r = 1, normal = false) {
  // UV transforms belong to the texture, while Three keys the image upload
  // on its shared Source and sampler state. Clone even for small variations
  // so changing a hall's tiling cannot change another building.
  const cached = tiles.get(file);
  const t = cached ? cached.clone() : loader.load("/" + file + ".jpg");
  if (!cached) tiles.set(file, t);
  t.colorSpace = normal ? T.NoColorSpace : T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(r, r);
  t.anisotropy = 8;
  return t;
}
// Standard roughness samples G, and tangent-space normals can derive Z.
// The custom floor and moss shaders still consume the original RGB.
function surfaceRG(file, repeat) {
  const map = texture(file, repeat, true);
  map.format = T.RGFormat;
  return map;
}
world.fog = new T.FogExp2(0x8995a0, 0.0092);
const skyReady = evening(world, hands, renderer);
const skyOrientation = new T.Quaternion().setFromAxisAngle(new V(0, 1, 0), skyYaw);
const eyeOrientation = new T.Quaternion();
const sun = new T.DirectionalLight(0xffd394, 5.35);
sun.position.copy(sunlight).multiplyScalar(48);
sun.castShadow = true;
Object.assign(sun.shadow.camera, {
  // Fit the station in light space. With a square crop the west and east
  // corners lost all shadows while half the texture covered empty sky.
  left: -41,
  right: 41,
  top: 30,
  bottom: -16,
  near: 0.1,
  far: 100,
});
const shadowWidth = Math.min(compactAssets ? 2048 : 4096, renderer.capabilities.maxTextureSize);
sun.shadow.mapSize.set(shadowWidth, Math.floor(shadowWidth * 9 / 16));
sun.shadow.bias = -0.00017;
sun.shadow.normalBias = 0.017;
sun.shadow.radius = 0.84;
world.add(sun, new T.HemisphereLight(0xc1ddff, 0xb69b82, 1.09));
hands.add(sun.clone(), new T.HemisphereLight(0xc6dfff, 0x928578, 1.1));
hands.children[0].castShadow = false;
const mats = new Map(),
  cube = new T.BoxGeometry(),
  sphere = new T.SphereGeometry(1, 16, 12);
function mat(c) {
  if (c.isMaterial) return c;
  if (!mats.has(c)) mats.set(c, new T.MeshStandardMaterial({ color: c }));
  return mats.get(c);
}
function mesh(p, g, c, x, y, z) {
  const o = new T.Mesh(g, mat(c));
  o.position.set(x, y, z);
  p.add(o);
  o.castShadow = o.receiveShadow = true;
  return o;
}
function box(p, c, x, y, z, w, h, d, r = 0) {
  const o = mesh(
    p,
    r ? new RoundedBoxGeometry(w, h, d, 2, r) : cube,
    c,
    x,
    y,
    z,
  );
  if (!r) o.scale.set(w, h, d);
  return o;
}
function oval(p, c, x, y, z, w, h, d) {
  const o = mesh(p, sphere, c, x, y, z);
  o.scale.set(w, h, d);
  return o;
}
function rod(p, c, a, b, r, n = 12) {
  const v = new V(...a),
    u = new V(...b).sub(v);
  const o = mesh(
    p,
    new T.CylinderGeometry(r, r, u.length(), n),
    c,
    ...v.addScaledVector(u, 0.5).toArray(),
  );
  if (c === gold && r > 0.25) {
    const uv = o.geometry.attributes.uv;
    for (let i = 0; i < 2 * (n + 1); i++)
      uv.setXY(i, uv.getX(i) * Math.PI * r, uv.getY(i) * u.length() * 0.5);
  }
  o.quaternion.setFromUnitVectors(new V(0, 1, 0), u.normalize());
  return o;
}
function group(p, x = 0, y = 0, z = 0) {
  const o = new T.Group();
  p.add(o);
  o.position.set(x, y, z);
  return o;
}
function combine(p) {
  const sets = new Map();
  p.updateWorldMatrix(true, true);
  const inv = p.matrixWorld.clone().invert();
  p.traverse((o) => {
    if (!o.isMesh) return;
    if (!sets.has(o.material)) sets.set(o.material, []);
    sets.get(o.material).push(o);
  });
  p.clear();
  sets.forEach((items, m) => mesh(p, staticBatch(items, inv), m, 0, 0, 0));
}
const yard = group(world),
  blocks = [],
  metal = 0x39444b,
  dark = 0x202932,
  gold = 0xe59a26;
function surface(name, color, metalness, repeat = 1) {
  const prefix = "assets/" + name + "_";
  return new T.MeshStandardMaterial({
    color,
    metalness,
    map: texture(prefix + "diff", repeat),
    normalMap: surfaceRG(prefix + "nor_gl", repeat),
    roughnessMap: surfaceRG(prefix + "rough", repeat),
  });
}
const oxideMap = texture("assets/rusty_metal_03_diff", 1),
  paint = new T.MeshStandardMaterial({ color: 0xe9a332, metalness: 0.26 }),
  sheet = surface("rusty_metal_sheet", 0xb4c5d1, 0.42),
  cloth = surface("rough_linen", 0x797769, 0, 2);
mats.set(gold, paint);
const stripe = new T.MeshStandardMaterial({
  color: 0xf5ba49,
  metalness: 0.22,
});

mats.set(0x54646a, sheet);
mats.set(0x444539, cloth);
mats.set(0x58513f, cloth);
mats.set(0x454132, cloth);
const glass = new T.MeshStandardMaterial({
  color: 0x253744,
  metalness: 0.58,
  roughness: 0.19,
});
mats.set(0x49616e, glass);
const applyMoss = mossLayer(texture,detailMap("porosity"));
const wall = new T.MeshStandardMaterial({
  map: texture("concrete_wall_004diff"),
  normalMap: surfaceRG("concrete_wall_004nor_gl"),
});
// Rain streaks, grime at wall bases and dirt caught below overhangs.
wall.onBeforeCompile = (shader) => {
  shader.uniforms.oxide = { value: oxideMap };
  shader.vertexShader =
    "varying vec3 facade;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nfacade=position;",
    );
  shader.fragmentShader =
    "varying vec3 facade; uniform sampler2D oxide;\n" +
    shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
 #include <map_fragment>
 float height=facade.y;
 vec2 lane=vec2(facade.x+facade.z,height);
 // Reuse the red and green channels of the chipped gantry paint as
 // masks. They have far more variation than the plain concrete albedo.
 vec2 grime=texture2D(oxide,lane*vec2(.28,.115)).rg;
 float staining=grime.g*1.7;
 float runoff=texture2D(map,lane*vec2(.19,.092)).r;
 // A worn band of waterproof paint and irregular mineral deposits.
 float wash=texture2D(oxide,lane*vec2(.37,.53)).r;
 float tide=height+(wash-.32)*.105;
 float wear=smoothstep(.07,.33,staining*.38+wash*.62);
 float station=step(5.9,facade.x)*step(-18.5,facade.z)*step(facade.z,6.);
 float skirt=(1.-smoothstep(1.14,1.18,tide))*station;
 diffuseColor.rgb*=mix(vec3(1.),vec3(.21,.51,.56),skirt*wear);
 diffuseColor.rgb*=mix(vec3(1.),vec3(1.43,1.05,.38),station*wear*(1.-smoothstep(.022,.04,abs(tide-1.28))));
 diffuseColor.rgb+=vec3(.055,.052,.039)*exp(-abs(tide-.39)*21.)*wear*station;
 float baseZone=1.-smoothstep(0.,1.45,height+runoff*.55);
 float streaks=1.-smoothstep(.02,.52,staining);
 diffuseColor.rgb*=mix(vec3(.46,.42,.35),vec3(1.2),clamp(runoff*1.7+.19,0.,1.));
 float roofDrip=smoothstep(1.1,4.38,height+wash*.5);
 float flake=1.-smoothstep(.025,.21,grime.g);
 float damp=1.-smoothstep(.01,.58,height+.31*wash-.44*flake);
 diffuseColor.rgb*=mix(vec3(.57,.45,.32),vec3(1.14,1.12,1.08),smoothstep(.03,.37,wash));
 diffuseColor.rgb*=mix(vec3(1.),vec3(.48,.28,.16),roofDrip*flake*.83);
 diffuseColor.rgb*=mix(vec3(1.),vec3(.24,.31,.17),damp);
 diffuseColor.rgb*=1.-.29*baseZone-.18*streaks-.22*exp(-abs(height-4.36)*4.);
 `,
    );
  applyMoss(shader);
};
const road = new T.MeshStandardMaterial({
  map: texture("asphalt_02diff", 14),
  normalMap: surfaceRG("asphalt_02nor_gl", 14),
  color: 0xbec3c7,
  roughness: 0.7,
});
const reflections = weatherRoad(road, texture, detailMap("silt"), detailMap("setts"));
const animateAir = atmosphere(world);
const occluders = [];
function solid(c, x, y, z, w, h, d, top = y + h / 2) {
  blocks.push({ x, z, w: w / 2, d: d / 2, h: top });
  // Use the rendered dimensions. Some collision boxes extend over vents
  // or glass, which must stay open in the reflection and colour passes.
  if (h > 2 && Math.max(w,d)>2.5)
    occluders.push(new T.Box3().setFromCenterAndSize(new V(x,y,z),new V(w,h,d)));
  const o = box(yard, c, x, y, z, w, h, d);
  if (c === wall) {
    o.geometry = cube.clone();
    const uv = o.geometry.attributes.uv;
    for (let i = 0; i < 24; i++) {
      const face = i >> 3;
      uv.setXY(
        i,
        (uv.getX(i) * (face ? w : d)) / 4,
        (uv.getY(i) * (face === 1 ? d : h)) / 4,
      );
    }
  }
  return o;
}
box(yard, road, -3, -0.12, 0, 70, 0.24, 64);
function label(txt, x, y, z, w, h, color = "#f3eedb", rot = 0) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext("2d");
  c.fillStyle = color;
  c.font = "900 230px Arial";
  c.textAlign = "center";
  c.fillText(txt, 256, 210, 505);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  mesh(
    yard,
    new T.PlaneGeometry(w, h),
    new T.MeshStandardMaterial({ map, transparent: true, depthWrite: false }),
    x,
    y,
    z,
  ).rotation.y = rot;
}
for (const side of [-1, 1]) {
  if (side < 0) solid(wall, side * 33, 2, 0, 1, 4, 48);
  solid(wall, -6, 2, side * 24, 55, 4, 1);
  for (let i = -22; i < 24; i += 4) {
    if (side < 0) box(yard, metal, side * 32.5, 4.5, i, 0.08, 1.5, 0.08);
    paintLine(side * 3.65, i, 0.11, 3.94);
    if (side < 0 || i > 0 || i < -13) paintLine(side * 9, i, 10, 0.07, 0, true);
  }
  for (let j = 0; j < 4; j++)
    if (side < 0)
      box(yard, metal, side * 32.5, 4.4 + j * 0.24, 0, 0.024, 0.024, 48);
}
const windowFilm = detailMap("rain-glass");
const windows = wiredGlass(windowFilm);
function building(x, z, w, h, d, num) {
  fitWarehouse(
    { yard, world, box, solid, wall, metal, sheet, stripe, rod, label, road, paint },
    x, z, w, h, d, num,
  );
  roof(
    { yard, world, box, rod, metal, sheet, windows, gold, label },
    x, z, w, h, d,
  );
}
building(-13, 3, 12, 9, 13, "02");
spillway({ yard, box, solid, rod, metal, wall, gold, label, blocks, surface });
building(13, -7, 13, 10.8, 12, "04");
solid(wall, -6, 3.53, -19, 16, 7.06, 8, 10);
function detailMap(name) {
  const map = loader.load("/ridge/" + name + ".webp");
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}
const metalWear = detailMap("steel-wear"),
  metalRelief = detailMap("steel-normal");
metalRelief.format = T.RGFormat;
const galvanized = new T.MeshStandardMaterial({
  color: 0x758084,
  metalness: 0.47,
});
for (const c of [metal, dark, paint, stripe, galvanized])
  structuralFinish(mat(c), metalWear, metalRelief, oxideMap);
dispatch({ world, yard, box, rod, metal, dark, sheet, steel: galvanized, rain: windowFilm, label });
switchgear({ yard, box, rod, metal, dark, sheet, paint }, 5.35, 16.65);
function surfaceContainer(c, panelHeight) {
  const material = sheet.clone();
  material.color.set(c).multiplyScalar(2.35);
  material.metalness = 0.18;
  material.userData.cargo = true;
  cargoFinish(material, oxideMap, metalWear, metalRelief, panelHeight);
  return material;
}
const corrugation = cargoSkin(),
  freightEdges = [];
function container(x, z, c) {
  freightEdges.push([x, z]);
  if (!mats.has(c)) mats.set(c, surfaceContainer(c));
  cargoDetail({ yard, box, rod, metal, dark, paint, sheet }, x, z, c);
  solid(c, x, 1.48, z, 6.2, 2.96, 2.65);
  mesh(yard, corrugation, c, x, 0, z);
  for (let j of [0.09, 2.88]) box(yard, c, x, j, z, 6.34, 0.18, 2.86);
  for (let j of [-1, 1])
    for (let k of [-1, -0.3, 0.3, 1])
      box(yard, metal, x + j * 3.122, 1.5, z + k, 0.036, 2.8, 0.09);
  for (const end of [-1, 1]) {
    const edge = x + end * 3.19;
    for (const k of [-1, -0.3, 0.3, 1]) {
      for (const h of [0.35, 1.45, 2.54])
        box(yard, sheet, edge, h, z + k, 0.075, 0.082, 0.145);
      box(yard, metal, edge, 0.85, z + k, 0.08, 0.045, 0.34);
    }
    for (const k of [-1.29, 1.29])
      box(yard, c, edge, 1.48, z + k, 0.085, 2.94, 0.105);
  }
}
container(9, 9, 0x9c4630);
container(-8, -9, 0x426683);
container(13, -18, 0x965036);
container(-14, 17, 0x426683);
// West transfer yard. Keep both ends open to the original north and south routes.
container(-27, -14, 0x6c3930);
container(-24, 13, 0x436a87);
container(-29, 20, 0x77634a);
container(-20, -6, 0x415763);
for (const z of [-9, 9]) {
  for (const x of [-31, -21]) {
    solid(metal, x, 3.2, z, 0.42, 6.4, 0.42);
    box(yard, wall, x, 0.21, z, 0.84, 0.42, 0.84);
    blocks.push({ x, z, w: 0.42, d: 0.42, h: 0.42 });
  }
  // Rolled flanges, web stiffeners and paired bolted end connections.
  box(yard, metal, -26, 6.1, z, 10.9, 0.64, 0.19);
  for (const y of [5.76, 6.44]) box(yard, dark, -26, y, z, 10.96, 0.08, 0.56);
  for (let i = -5; i <= 5; i++)
    box(yard, metal, -26 + i, 6.1, z, 0.05, 0.63, 0.49);
  for (const x of [-31, -21]) {
    for (const k of [-1, 1]) {
      box(yard, metal, x, 6.09, z + k * 0.245, 0.59, 0.63, 0.056);
      for (const h of [5.89, 6.29])
        for (const a of [-0.19, 0.19])
          rod(
            yard,
            galvanized,
            [x + a, h, z + k * 0.254],
            [x + a, h, z + k * 0.294],
            0.038,
            6,
          );
    }
    box(yard, galvanized, x, 0.446, z, 0.68, 0.058, 0.68);
  }
  for (const side of [-1, 1])
    rod(yard, metal, [-26 + 5 * side, 4.2, z], [-26 + 3 * side, 5.85, z], 0.12);
}
for (const x of [-31, -21]) {
  box(yard, metal, x, 6.64, 0, 0.52, 0.48, 19);
  for (let z = -21; z < 23; z += 2) paintLine(x, z, 0.09, 1.55);
}
for (const x of [-28, -26, -24])
  rod(yard, metal, [x, 6.92, -9.6], [x, 6.92, 9.6], 0.28, 16);
for (const side of [-1, 1]) {
  label(
    "WEST TRANSFER   /   03",
    -26,
    6.1,
    side * 9.285,
    5.7,
    0.46,
    "#1c2324",
    side > 0 ? 0 : pi,
  );
}
retainingWall({yard,box,rod,dark,metal,galvanized,wall,wear:metalWear,relief:metalRelief,oxide:oxideMap});
label("03", -32.42, 2.2, 0, 3.6, 2.8, "#2e363a", pi / 2);
const barriers = [],
  freight = makeFreight({
    box,
    rod,
    combine,
    metal,
    dark,
    sheet,
    paint,
    metalWear,
    metalRelief,
    surfaceContainer,
  }),
  drums = [],
  cabinets = [];
for (const [x, z] of [
  [-29, 5],
  [-23, -3],
  [-23, -19],
  [-4, 12],
  [5, 3],
  [-3, -4],
  [5, -12],
  [13, 15],
  [-15, -12],
  [16, 5],
  [21.65, -3.4],
  [23.5, 2.5],
  [-17, -16],
]) {
  blocks.push({ x, z, w: 1.75, d: 0.415, h: 1.24 });
  for (const side of [-1, 1])
    barriers.push([
      x + side * 0.875,
      0,
      z,
      1.75,
      1.24,
      0.83,
      side < 0 ? 0 : pi,
    ]);
}
for (const [x, z] of [
  [-31, -5],
  [-24, 6],
  [-28, 16],
  [-7, 15],
  [8, 14],
  [-16, 1],
  [23.4, -12],
  [1, -11],
  [-17, -8],
  [16, 19],
  [7, -19],
]) {
  for (let j = 0; j < 3; j++) {
    let a = x + (j === 1 ? 1.39 : 0),
      y = 0.68 + (j === 2 ? 1.37 : 0);
    blocks.push({ x: a, z, w: 0.67, d: 0.67, h: y + 0.67 });
    freight.place(yard, a, j === 2 ? 1.35 : 0, z, j);
  }
}
for (const [x, z] of [
  [-30, -6.5],
  [-29.3, -6.6],
  [-24, 7.2],
  [-5.9, 11.6],
  [-6.15, 12.39],
  [5.46, 9.74],
  [5.15, 8.99],
  [5.95, 10.53],
  [-6.35, -2],
  [8, -3.5],
  [9, -3.5],
  [-10, 20],
  [13, 11],
  [12.25, 11.2],
]) {
  drums.push([x, 0, z, 0.71, 1.1, 0.71, x * 3]);
  blocks.push({ x, z, w: 0.35, d: 0.35, h: 1.1 });
}
for (const [x, z, rot] of [
  [-6.68, 7.8, pi / 2],
  [-6.68, 7.08, pi / 2],
  [7.4, -0.67, 0],
  [-10, -14.67, 0],
]) {
  cabinets.push([x, 0, z, 0.7, 1.51, 0.59, rot]);
  blocks.push({ x, z, w: 0.34, d: 0.34, h: 1.51 });
}
// Overhead travelling crane. Keep the columns clear of the turbine doorway.
const gateZ = -3.65;
for (let x of [-6, 6]) {
  solid(metal, x, 4.8, gateZ, 0.52, 9.6, 0.62);
  for (const side of [-1, 1]) {
    box(yard, dark, x, 1.37, gateZ + side * 0.314, 0.455, 1.72, 0.026);
    for (const h of [0.81,1.31,1.81])
      box(
        yard,
        paint,
        x,
        h,
        gateZ + side * 0.332,
        0.44,
        0.215,
        0.014,
      );
    for (const a of [-0.25, 0.25])
      rod(
        yard,
        galvanized,
        [x + a, 0.48, gateZ + side * 0.352],
        [x + a, 0.54, gateZ + side * 0.352],
        0.038,
        6,
      );
  }
  for (const k of [-1, 1]) {
    box(yard, metal, x + k * 0.255, 4.81, gateZ, 0.046, 9.62, 0.69);
    for (let j = 0; j < 9; j++) {
      const y = 0.5 + j;
      rod(
        yard,
        dark,
        [x + k * 0.184, y, gateZ + 0.3],
        [x + k * 0.184, y, gateZ + 0.36],
        0.041,
        6,
      );
    }
  }
  box(yard, metal, x, 0.21, gateZ, 0.68, 0.42, 0.75);
  box(yard, paint, x, 0.45, gateZ, 0.71, 0.07, 0.79);
  rod(yard, metal, [x, 6, gateZ], [x * 0.6, 8.92, gateZ], 0.2, 6);
  for (let j = 0; j < 9; j++)
    box(yard, dark, x, j + 0.5, gateZ, 0.57, 0.065, 0.66);
}
// Tie the two rail beds together. The scanned crane spans the beds, with
// a pair of steel saddles underneath each overhanging rail.
for (const x of [-6, 6]) {
  box(yard, metal, x, 8.35, gateZ, 0.45, 0.43, 4.36);
  for (const sign of [-1, 1]) {
    rod(
      yard,
      galvanized,
      [x, 6.53, gateZ],
      [x, 8.29, gateZ + sign * 1.83],
      0.092,
      10,
    );
    box(yard, paint, x, 8.57, gateZ + sign * 1.95, 0.63, 0.24, 0.34);
    box(yard, metal, x + sign * 0.243, 7.42, gateZ, 0.11, 0.73, 0.68);
    for (const dy of [-0.24, 0.24])
      for (const dz of [-0.23, 0.23])
        rod(
          yard,
          galvanized,
          [x + sign * 0.29, 7.42 + dy, gateZ + dz],
          [x + sign * 0.331, 7.42 + dy, gateZ + dz],
          0.044,
          6,
        );
  }
  for (const dx of [-0.19, 0.19])
    box(yard, metal, x + dx, 8.82, gateZ + 1.23, 0.082, 0.095, 2.4);
}
box(yard, metal, 0, 8.86, gateZ, 12.34, 0.31, 0.48);
const front = gateZ + 2.35;
for (const h of [8.52, 9.01])
  box(yard, galvanized, 0, h, front, 12.3, 0.085, 0.14);
for (let x = -6; x <= 6; x++) {
  box(yard, metal, x, 8.76, front, 0.065, 0.51, 0.115);
  if (x < 6) rod(yard, metal, [x, 8.52, front], [x + 1, 9.01, front], 0.034, 6);
}
for (const x of [-6, 6]) box(yard, metal, x, 8.76, front, 0.19, 0.59, 0.22);
box(yard, dark, 0, 8.77, front + 0.15, 4.89, 1.02, 0.16);
for (const s of [-1, 1]) {
  box(yard, paint, s * 2.39, 8.77, front + 0.24, 0.076, 1.01, 0.035);
  box(yard, galvanized, 0, 8.77 + s * 0.491, front + 0.24, 4.8, 0.044, 0.036);
  for (const y of [8.39, 9.15])
    rod(
      yard,
      galvanized,
      [s * 2.253, y, front + 0.22],
      [s * 2.253, y, front + 0.26],
      0.03,
      6,
    );
}
label("SECTOR   07", 0, 8.77, front + 0.234, 4.12, 0.66);
for (let i = -3; i <= 3; i++) {
  const z = 2.45 + i * 1.78;
  rod(yard, metal, [-6.89, 5.42, z], [-6.89, 5.57, z], 0.04);
  box(yard, metal, -6.86, 5.48, z, 0.25, 0.15, 0.105);
}
for (const y of [5.45, 5.59])
  rod(yard, metal, [-6.82, y, -3], [-6.82, y, 9.38], 0.056);
const gateLens = new T.MeshStandardMaterial({
  color: 0xf8efdb,
  emissive: 0xffdb96,
  emissiveIntensity: 3.4,
});
for (const sign of [-1, 1]) {
  const x = 6 * sign,
    z = gateZ + 1.86;
  box(yard, metal, x, 9.5, gateZ, 0.56, 0.41, 4.5);
  for (const k of [-1, 1])
    rod(yard, metal, [x, 7.8, gateZ], [x, 9.42, gateZ + 2 * k], 0.08);
  // Twin lamp yokes welded to the end of the crane rail.
  box(yard, galvanized, x, 9.72, z, 0.97, 0.08, 0.23);
  for (const k of [-1, 1]) {
    box(yard, metal, x + k * 0.444, 9.96, z, 0.073, 0.51, 0.141);
    rod(
      yard,
      galvanized,
      [x + k * 0.44, 10.22, z],
      [x + k * 0.44, 10.22, z + 0.19],
      0.047,
      8,
    );
  }
  box(yard, metal, x, 10.22, z + 0.17, 1.25, 0.65, 0.24);
  for (let i = -1; i <= 1; i++)
    box(yard, gateLens, x + 0.37 * i, 10.22, z + 0.3, 0.33, 0.49, 0.03);
}
for (let i = 0; i < 4; i++) {
  let x = 5 + i * 3;
  rod(yard, wall, [x, 0, -30], [x, 17 + (i % 2) * 4, -30], 1);
  for (let y = 12; y < 17 + (i % 2) * 4; y += 3)
    rod(yard, 0xad4433, [x, y, -30], [x, y + 1.5, -30], 1.02);
}
// Rough sheathing keeps backlit conductors legible. The generic painted
// steel bump map gave sub-pixel sections a series of bright specular dots.
const insulated = new T.MeshLambertMaterial({ color: 0x23252a });
for (const z of [15, -3, -21, -39]) {
  const x = z === -3 || z === -39 ? -9 : 10;
  const base = z === -3 ? 9 : 0;
  rod(yard, metal, [x, base, z], [x, 11.02, z], 0.115);
  if (!base && z > -39) blocks.push({ x, z, w: 0.115, d: 0.115, h: 12 });
  box(yard, metal, x, 11, z, 3, 0.14, 0.18);
  for (const sign of [-1, 1])
    rod(yard, metal, [x, 10.36, z], [x + sign * 0.91, 11, z], 0.034, 6);
  if(z===15){
    for(let i=0;i<5;i++){
      const y=5.24+i*1.14;
      rod(yard,dark,[x,y,z],[x,y+.068,z],.143,9);
      rod(yard,galvanized,[x,y+.025,z],[x,y+.047,z],.153,9);
    }
    for(const direction of [-1,1]){
      // Cable stay and flood head below each end of the crossarm.
      const u=x+direction*1.29;
      box(yard,metal,u,10.856,z,.12,.32,.11);
      const lamp=group(yard,u,10.67,z);
      lamp.rotation.x=-.57;
      lamp.rotation.y=-direction*.42;
      box(lamp,dark,0,0,0,.331,.29,.19);
      box(lamp,galvanized,0,0,-.099,.266,.197,.025);
      for(const k of [-1,0,1]) box(lamp,dark,.097*k,0,.103,.015,.24,.052);
      rod(yard,metal,[u,11,z],[x+direction,11.311,z],.023,6);
    }
  }
  for (const k of [-1, 0, 1]) {
    rod(yard, galvanized, [x + k, 11, z], [x + k, 11.38, z], 0.05, 8);
    for (const y of [11.145, 11.238, 11.328])
      rod(yard, insulated, [x + k, y, z], [x + k, y + 0.053, z], 0.097, 10);
    if (z === -39) continue;
    const curve = new T.QuadraticBezierCurve3(
      new V(x + k, 11.31, z),
      new V(0.5 + k, 6 + 0.175 * k, z - 9),
      new V(1 - x + k, 11.31, z - 18),
    );
    mesh(yard, new T.TubeGeometry(curve, 32, 0.035, 8), insulated, 0, 0, 0);
  }
}
// Distant utility structures interrupt the roofline.
for (const [x, z, h] of [
  [-9.8, 2, 9.08],
  [7.35, -8, 10.88],
  [-13.2, -19, 9.97],
]) {
  for (let i = 0; i < 3; i++) {
    const dx = x + i * 0.65;
    rod(yard, metal, [dx, h, z], [dx, h + 2.1 + i * 0.31, z], 0.075);
    rod(
      yard,
      metal,
      [dx, h + 2.1 + i * 0.31, z],
      [dx + 0.35, h + 2.1 + i * 0.31, z],
      0.12,
    );
  }
  box(yard, metal, x + 1, h + 0.35, z, 2.8, 0.72, 1.2);
}
transmissionTower({ yard, box, rod, mesh, steel: galvanized, metal, dark });
for (const z of [3, -7])
  for (let i = -5; i <= 5; i++) paintLine(i * 0.62, z, 0.32, 2.18, 0, true);
serviceDrains({ yard, box, rod, metal, dark, sheet });
for (const side of [-1, 1]) {
  for (let i = -3; i <= 3; i++) {
    const z = 18 + i * 0.42;
    paintLine(side * 3.28, z, 0.66, 0.14, side * 0.7);
  }
}
refinery({ yard, box, rod, metal, gold, dark });
turbine({ yard, box, solid, rod, surface, wall, metal, gold, blocks });
footprints(blocks);
tankFarm({ yard, box, rod, metal, dark, gold, galvanized, surface, label });
markings({ yard, box, rod, mesh, metal, dark, galvanized });
siteWorks({
  yard,
  box,
  rod,
  metal,
  dark,
  gold,
  paint,
  sheet,
  wall,
  label,
  gateZ,
  steel: galvanized,
});
siteLabels(yard,freightEdges);
serviceMarkings(freightEdges);
serviceBay({ yard, box, rod, metal, gold, sheet, wall });
// On phones allow the menu to paint, accept taps and start receiving the
// GLBs between construction steps. Use task boundaries, not animation
// frames, so switching tabs during a load doesn't stall room reconnection.
const yieldToMenu = () => globalThis.scheduler?.yield?.() ??
  new Promise((resolve) => setTimeout(resolve, 0));
let updateLeaves, updateVerge, reflect;
async function buildYard() {
  if (phone) await yieldToMenu();
  combine(yard);
  for (const mesh of yard.children) {
    if (mesh.material.transparent) mesh.castShadow = false;
    // Opaque architectural shells occlude the detailed yard and interiors.
    if (mesh.material === wall) mesh.renderOrder = -2;
    // The wet paving is expensive to shade. Let props and actors occlude it.
    if (mesh.material === road) mesh.renderOrder = 1;
  }
  reflect = puddles(world, renderer, road, reflections);
  if (phone) await yieldToMenu();
  updateLeaves = overgrowth(world, loader, detailMap("bark"));
  thaw(world, reflections);
  if (phone) await yieldToMenu();
  updateVerge = margins(world, freightEdges, loader, litter(world, reflections));
  interior(world, metalWear, metalRelief, oxideMap);
  surfaces.itemEnd("landscape");
}
const yardReady = buildYard();
const rubber = 0x12171b;
let model;
const props = group(world);
const generators = [
  [-5.45, 0, 8.6, 1.75, 1.21, 1.08, 0.01],
  [7.6, 0, 1, 1.74, 1.2, 1.07, 0],
  [-4.5, 0, -13, 1.76, 1.2, 1.05, 0],
  // Leave room to walk diagonally from Crane lane past the two drums.
  [10.75, 0, -5.58, 1.75, 1.2, 1.05, 0],
];
blocks.push(...forkliftCollision(vehicles));
for (const [x, , z, w, h, d, a] of generators)
  blocks.push({ x, z, w: a > 1 ? d / 2 : w / 2, d: a > 1 ? w / 2 : d / 2, h });
const weeds = [];
for (let j = 0; j < 48; j++) {
  const z = -17 + j * 0.46,
    h = 0.11 + Math.random() * 0.32;
  weeds.push([25.74 + Math.random() * 0.22, -0.014, z, 0.5, h, 0.53, j * 1.7]);
}
for (const b of blocks) {
  if (b.minY || b.walkable) continue;
  if (
    (Math.abs(b.x + 13) < 6 && Math.abs(b.z - 3) < 6.5) ||
    (Math.abs(b.x - 13) < 6.5 && Math.abs(b.z + 7) < 6)
  )
    continue;
  if (b.w < 0.6 || b.w > 10 || b.z > 23) continue;
  for (let j = 0; j < 3; j++) {
    const q = 0.13 + 0.21 * Math.random();
    weeds.push([
      b.x + b.w * (Math.random() * 2 - 1),
      -0.012,
      b.z + b.d + 0.03 + Math.random() * 0.13,
      q * 1.6,
      q,
      q * 1.5,
      Math.random() * 6,
    ]);
  }
}

const cast = new T.Scene();
world.add(cast);
const localCaster = playerBody(cast);
let refreshSun, cull;
const pool = [];
let foes = pool;
function soldier(x, z) {
  const root = group(cast, x, 0, z),
    rig = group(root),
    body = group(rig);
  const animate = createActor(rig, foes.length, body);
  const prop = weaponProp("scarl");
  body.add(prop);
  animate.equip(viewAssets().rig, prop);
  animate(0);
  const spark = actorFlash(body, prop, animate.spill, (muzzle, eye, art) =>
    gunLight.burst(muzzle, eye, art, blocks, camera.position),
  );
  foes.push({ root, rig, body, animate, spark, prop, x, z, idx: foes.length });
}
function populate() {
  const finish = (name, material) => {
    if (name === "concrete_road_barrier_02")
      propFinish(name, material, applyMoss);
    else if (name === "old_tyre") {
      // Keep the tread legible in the shadow of the containers. Let the
      // damp rubber catch the sky, with the scan driving local roughness.
      material.color.multiplyScalar(2.6);
      material.roughness = 0.72;
    } else if (
      [
        "overhead_crane",
        "portable_generator",
        "exterior_aircon_unit",
        "utility_box_01",
        "utility_box_02",
      ].includes(name)
    )
      machineryFinish(name, material, metalWear, metalRelief);
  };
  const placeModels = (parent, name, rows, oxide) =>
    placeAsset(parent, name, rows, oxide, finish);
  for (const [name, transforms] of Object.entries(scenery))
    placeModels(props, name, transforms);
  placeModels(props, "forklift", vehicles, oxideMap);
  placeModels(props, "portable_generator", generators);
  placeModels(props, "overhead_crane", [[0, 5.7, gateZ, 13.8, 5, 4.3, 0]]);
  placeModels(props, "exterior_aircon_unit", [
    [-6.64, 3.52, 8.4, 1.84, 1, 0.52, Math.PI / 2],
    [6.2, 3.5, -2.19, 2, 1, 0.55, -Math.PI / 2],
    [-3, 4.5, -14.72, 2, 1, 0.55, 0],
  ]);
  const greenery = group(world);
  placeModels(greenery, "grass_bermuda_01", weeds);
  greenery.traverse((o) => {
    o.castShadow = false;
  });

  placeModels(props, "concrete_road_barrier_02", barriers);

  placeModels(props, "Barrel_01", drums, oxideMap);
  placeModels(props, "utility_box_01", cabinets);
  [
    [-1.45, 4],
    [3, -2],
    [-9, 13],
    [23, -7],
    [-2, -11],
    [13, -6],
    [-12, 3],
    [-26, 1],
  ].forEach((a) => soldier(...a));
}
// Tileable surface wear for painted metal and fabric.
function grain(size, coarse) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d"),
    pixels = ctx.createImageData(size, size);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const value = 255 - Math.random() * coarse;
    pixels.data.set([value, value, value, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  for (let i = 0; i < 2100; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? "#29222224" : "#ffffff44";
    ctx.fillRect(
      Math.random() * size,
      Math.random() * size,
      Math.random() * 2,
      Math.random() ** 5 * 28 + 1,
    );
  }
  const map = new T.CanvasTexture(canvas);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}
const wear = grain(512, 97);
const aoCanvas = document.createElement("canvas");
aoCanvas.width = aoCanvas.height = 128;
const brush = aoCanvas.getContext("2d"),
  grad = brush.createRadialGradient(64, 64, 0, 64, 64, 64);
grad.addColorStop(0, "#000a");
grad.addColorStop(0.58, "#0005");
grad.addColorStop(1, "#0000");
brush.fillStyle = grad;
brush.fillRect(0, 0, 128, 128);
const shade = new T.MeshBasicMaterial({
  map: new T.CanvasTexture(aoCanvas),
  transparent: true,
  depthWrite: false,
  color: 0x10151a,
});
// The floating point origin used for hit tests stays on the simulation
// plane. Only the visual rig follows the raised slab through the thresholds.
function slabHeight(x, z) {
  const edge = Math.min(6 - Math.abs(x + 13), 6.5 - Math.abs(z - 3));
  return 0.0355 * T.MathUtils.smoothstep(edge, -0.15, 0.15);
}
function hallAt(x, z) {
  return (
    (Math.abs(x + 13) < 6 && Math.abs(z - 3) < 6.5) ||
    (Math.abs(x - 13) < 6.5 && Math.abs(z + 7) < 6)
  );
}
function contact(p, x, z, w, d) {
  const o = mesh(
    p,
    new T.PlaneGeometry(w, d),
    shade,
    x,
    slabHeight(x, z) + 0.017,
    z,
  );
  o.rotation.x = -pi / 2;
  o.castShadow = false;
}
const floorShadows = group(world);
for (const b of blocks)
  if (!b.minY && !b.walkable)
    contact(floorShadows, b.x, b.z, b.w * 2.7 + 1.5, b.d * 2.7 + 1.5);
combine(floorShadows);
floorShadows.children[0].castShadow = false;
let updateContacts;
function addShadows() {
  const players = [...pool, localCaster];
  for (const f of players) f.shadow = { position: new T.Vector3(), visible: false };
  updateContacts = groundContacts(world, players, slabHeight, blocks);
}
for (const m of mats.values()) {
  if (m.map || m === glass) continue;
  m.map = wear;
  m.bumpMap = wear;
  m.bumpScale = 0.004;
}
const updateMist = ridgeline(world, loader);
const updateGantry = installGantry(world, metalWear, metalRelief, oxideMap);

const routes = [
  [-26, 1],
  [-26, 10],
  [-26, -10],
  [-18, 18],
  [-12, 10],
  [-12, 3],
  [-12, -4],
  [-7, 3],
  [14, 0],
  [14, -7],
  [14, -14],
  [6.5, -7],
  [23, -7],
  [20, -7],
  [21, 4],
  [20, -14],
];
let drawOverview = overview($("overview"), blocks);
let field = makeField(open);
const impacts = createImpacts(world, [wall, road]);
let shots = 0,
  hits = 0,
  criticals = 0,
  incoming = 0,
  chain = 0,
  lastPoint = -9,
  points = 0;
open.surface = (x, z, r, ceiling) => surfaceHeight(blocks, x, z, r, ceiling);
const motion = new Motion(open);
let hitDuration = 0,
  hitTime = 0,
  sounds,
  room = false;
let queuedShot = 0,
  recovery = 0;
let network = null,
  party;
let active = false,
  ended = false,
  yaw,
  pitch,
  hp,
  ammo,
  reserve,
  score,
  aim,
  fire,
  cool,
  loading,
  loadingCount = 0,
  loadingTotal = 1.85,
  kick,
  zoom,
  elapsed,
  blood,
  lastHit,
  feedback,
  keys = {},
  audio;
const pos = camera.position,
  ray = new T.Raycaster();
let match = null,
  actors = [],
  respawn = 0;
pos.id = -1;
const human = {
    team: 0,
    idx: -1,
    p: pos,
    get yaw() {
      return yaw + pi;
    },
    get hp() {
      return hp;
    },
  },
  arena = { open, blocks };
const ring = new T.Mesh(
  new T.RingGeometry(3.17, 3.25, 72),
  new T.MeshBasicMaterial({
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
    side: T.DoubleSide,
  }),
);
ring.rotation.x = -pi / 2;
ring.visible = false;
const objectiveRings = [ring, ...[1, 2].map(() => {
  const mesh = ring.clone();
  mesh.material = ring.material.clone();
  return mesh;
})];
world.add(...objectiveRings);
function flashOrigin(f) {
  return f.prop
    .getObjectByName("MuzzleSocket")
    .getWorldPosition(new T.Vector3());
}
// Check the opponent's position against the viewport, using the existing
// sight line. A radar contact behind a wall must never give away a player.
const sightPoint = new V();
function visibleHostile(f) {
  if (!f.team || !f.clear || f.vacant || f.hp <= 0) return false;
  const { x, y, z } = sightPoint.set(f.p.x, f.p.eye, f.p.z).project(camera);
  return Math.abs(x) <= 1 && Math.abs(y) <= 1 && Math.abs(z) <= 1;
}
// Stagger entry into the one-life solo fight. Only the first patrol
// starts on the open lane. Keep the workshop's target positions intact.
const eliminationPosts = {
  1: { x: 10, z: 0 },
  2: { x: -13, z: 10 },
  4: { x: -8, z: -12 },
};
function deployBot(f) {
  f.protectedUntil = trial?.range ? 0 : elapsed + spawnShield;
  f.vacant = false;
  f.recordPlan = null;
  f.netLife = null;
  f.root.scale.setScalar(1);
  f.p = f.root.position;
  f.p.eye = 1.43;
  f.p.id = f.idx;
  f.spotted = false;
  f.clear = false;
  f.revealedUntil = 0;
  f.lean = 0;
  f.poseTime = 0;
  f.p.y = 0;
  f.team = match?.mode === "ffa" ? f.idx + 1 : match && f.idx >= 4 ? 0 : 1;
  f.slot = f.team ? f.idx : f.idx - 3;
  const start = match?.mode === "ffa"
    ? individualSpawn(f.team, f.lives, actors)
    : match ? spawn(f.team, f.slot, f.lives)
    : trial ? f : eliminationPosts[f.idx] ?? f;
  resetBot(f, start, open);
  // Preserve the stationary workshop dummies and their calibration health.
  if (trial?.range) {
    f.hp = 100;
    remoteKit(f, "scarl", 0, f.idx);
  } else remoteKit(f, f.arsenal.held.art, 0, f.arsenal.operator);
  f.reloadAt = 0;
  if (trial?.range) f.yaw = Math.atan2(-f.x, 19 - f.z);
  f.root.rotation.set(0, f.yaw, 0);
  f.root.visible = f.body.visible = true;
  f.spark.clear();
  f.weaponTime = 1;
  f.animate(0, false);
}
// The active counters stay in the simulation. Only the stowed slot needs a snapshot.
let scopeFocus = 0,
  burstCount = 0,
  lastShot = -Infinity;
let weapon,
  stowed,
  slot = 0,
  swapTime = 0;
const lowerDuration = 0.16,
  drawDuration = 0.32;
const fittings = fieldKit(applyFittings, closeKit);
const loadoutCode = () => fittings.get(operator) + variants * fittings.get(operator.secondary);
function localKit(index) {
  const stock = index ? operator.secondary : operator;
  return fitKit(stock, fittings.get(stock));
}
function applyFittings(code) {
  // Keep the action, ammunition, motion and shot clock intact when fitting
  // a part. The actual equipped gun stays in the player's hands.
  weapon = localKit(slot);
  model.fit(code);
  if (network) network.build = loadoutCode();
  else cool = Math.max(cool, 0.22);
  rec.event("fit", undefined, { slot, build: loadoutCode() });
  sounds.handling(weapon,"ready");
}
let lockAfterKit = false, recoverLock = false;
function openKit(pad = false) {
  if (!active || respawn || !hp || keys.Tab || motion.vault || loading || swapTime ||
      (network && network.latest?.state.build === undefined)) return;
  touch.hide();
  // Keep the walk input live while the other hand works on the weapon.
  keys = Object.fromEntries(Object.entries(keys).filter(([code]) => kitMovement(code)));
  fire = aim = false;
  zoom = scopeFocus = queuedShot = 0;
  motion.release();
  network?.release();
  lockAfterKit = !!document.pointerLockElement;
  fittings.open(weapon, pad);
  if (lockAfterKit && !pad) document.exitPointerLock();
  sounds.handling(weapon,"stow");
  rec.event("fieldKit");
}
function closeKit() {
  if (!fittings.active) return;
  fittings.hide(false);
  touch.restore();
  sounds.handling(weapon,"draw");
  rec.event("returnToPlay");
  if (lockAfterKit && !document.pointerLockElement) {
    recoverLock = true;
    document.body.requestPointerLock?.()?.catch(() => {});
  }
}
function equip(index) {
  scopeFocus = burstCount = 0;
  lastShot = -Infinity;
  slot = index;
  weapon = network ? network.player.kits[slot] : localKit(slot);
  const id = kits.findIndex((k) => k.art === weapon.art);
  model = models[id];
  model.wear(operatorSuit(currentOperator));
  models.forEach((m) => m.show(m === model));
  model.reset();
  model.fit(weapon.fittings);
  $("profile").innerHTML = weaponProfile(id);
  $("model").textContent =
    slot + 1 + "  /  " + weapon.weapon + "  ·  " + weapon.mode;
  $("rounds").style.setProperty("--mag-size", weapon.mag);
}
function resetLoadout(initialSlot = 0) {
  sounds?.cancelReload();
  swapTime = 0;
  equip(trial ? Number(!!trial.sidearm) : initialSlot);
  ammo = weapon.mag;
  reserve = weapon.mag * (slot ? 2 : 5);
  const backup = localKit(1 - slot);
  stowed = {
    item: backup,
    ammo: backup.mag,
    reserve: backup.mag * (slot ? 5 : 2),
  };
}
function switchSlot(next) {
  if (fittings.active) return;
  if (network) {
    if (!respawn && !keys.Tab) network.key(next ? "Digit2" : "Digit1");
    return;
  }
  if (
    !active ||
    respawn ||
    keys.Tab ||
    motion.vault ||
    swapTime ||
    slot === next
  )
    return;
  loading = queuedShot = 0;
  fire = false;
  swapTime = lowerDuration + drawDuration;
  sounds.cancelReload();
  sounds.handling(weapon, "stow");
}
function advanceSwap(dt) {
  if (!swapTime) return;
  const previous = swapTime;
  swapTime = Math.max(0, swapTime - dt);
  if (previous > drawDuration && swapTime <= drawDuration) {
    const old = { item: weapon, ammo, reserve };
    equip(1 - slot);
    ammo = stowed.ammo;
    reserve = stowed.reserve;
    stowed = old;
    zoom = kick = recovery = 0;
    model.deploy();
    sounds.handling(weapon, "draw");
  }
}
let recordLife = 0, nextSoloOperator, soloCallsign;
function redeploy() {
  const { x, z } = match.mode === "ffa"
    ? individualSpawn(0, human.stats.deaths, actors)
    : spawn(0, 0, human.stats.deaths);
  pos.set(x, 1.65, z);
  motion.reset(x, z);
  recordLife++;
  human.protectedUntil = elapsed + spawnShield;
  if (nextSoloOperator != null) {
    setOperator(nextSoloOperator);
    nextSoloOperator = undefined;
    human.stats.name = soloCallsign ?? operator.name;
  }
  hp = operator.hp;
  resetLoadout();
  yaw = lastYaw = Math.atan2(x, z);
  pitch = -0.025;
  cool =
    loading =
    kick =
    zoom =
    blood =
    recovery =
    hitTime =
    queuedShot =
    chain =
      0;
  lastHit = elapsed - 2;
  fire = aim = false;
  model.deploy();
  sounds.reset();
}
let editor,
  trial = null;
const trialProps = group(props);
const originalBlocks = blocks.length;
const baseFog = world.fog.density;
function addCover(parent, cover) {
  if (!cover.length) return;
  freight.preview(parent, cover);
  parent.updateMatrixWorld(true);
}
function setLayout(map) {
  const changed = blocks.length !== originalBlocks || map?.cover.length;
  world.fog.density = trial ? (baseFog * trial.camera.fog) / 100 : baseFog;
  if (!changed) return;
  blocks.length = originalBlocks;
  for (const child of trialProps.children) child.dispose();
  trialProps.clear();
  if (map?.cover.length) {
    blocks.push(...map.cover.map(editor.coverBox));
    addCover(trialProps, map.cover);
  }
  field = makeField(open, true);
  drawOverview = overview($("overview"), blocks);
}
// The side panel owns input while open. Draw the actual world and HUD, with
// simulation time stopped, so editing never moves the player or advances a round.
function editTrial() {
  if (active) pause();
  $("start").style.display = "none";
  pausedFrame = false;
  editor.show(kits.findIndex((k) => k.art === weapon.art));
}
function launchTrial(data, editing = false) {
  trial = data;
  if (trial.range) scoreAudio.range();
  setLayout(data.map);
  editor.flag.hidden = false;
  ended = true;
  if (editing) {
    reset();
    inLobby = false;
    $("start").classList.remove("lobby");
    $("inGame").hidden = false;
    editTrial();
  } else $("play").click();
}
function tuneTrial(data) {
  if (!trial) return;
  const change = trial.index !== data.index || slot !== Number(data.sidearm);
  trial.camera = data.camera;
  trial.weapons = data.weapons;
  trial.index = data.index;
  trial.sidearm = data.sidearm;
  world.fog.density = (baseFog * trial.camera.fog) / 100;
  const fraction = hp / operator.hp;
  setOperator();
  if (change) {
    hp = respawn ? 0 : Math.max(1, Math.round(fraction * operator.hp));
    loading = zoom = kick = cool = recovery = 0;
    resetLoadout();
    model.deploy();
  } else {
    weapon = localKit(slot);
    stowed.item = localKit(1 - slot);
  }
  pausedFrame = false;
}
let lastCountdown = 0;
function setOperator(index = trial?.index ?? options.operator) {
  currentOperator = index;
  operator = roster[index];
  if (trial) {
    const secondary = kits.indexOf(operator.secondary);
    operator = editor.tunedKit(index, trial.weapons[index]);
    operator.secondary = editor.tunedKit(secondary, trial.weapons[secondary]);
  }
  rules = difficulty[options.difficulty];

  motion.pace = operator.pace;
  $("badge").innerHTML =
    $("operator").children[index].querySelector("svg").outerHTML;
  $("callsign").innerHTML =
    operator.name + " <small>" + operator.role + "</small>";
}
function reset(boot = false) {
  // Warm the report assets during play so the first reveal is stable.
  if (!boot && !trial?.range && !reportBackdrop.src) {
    reportBackdrop.src = assetURL("/sector-report.webp");
    for (const weight of [500, 700])
      document.fonts.load(`${weight} 16px Rajdhani`).catch(() => {});
  }
  frameStats.configure();
  gunLight.clear();
  fittings.hide(true);
  recoverLock = false;
  lastCountdown = 0;
  nextSoloOperator = undefined;
  setOperator();
  const settings = !trial && soloSettings(options);
  if (settings) {
    match = createMatch(settings);
  } else if (trial?.mode ?? options.mode) {
    match = hardpoint(
      trial
        ? {
            rotation: trial.map.zones.map((p, i) => ({
              ...p,
              name:
                zones[i].x === p.x && zones[i].z === p.z
                  ? zones[i].name
                  : "Zone " + (i + 1),
            })),
            period: trial.map.period,
          }
        : undefined,
    );
  } else match = null;
  respawn = 0;
  for (const mesh of objectiveRings) mesh.visible = false;
  $("teamHud").hidden = !match;
  foes = pool.slice(0, trial?.range ? pool.length : match ? 7 : options.size);
  actors = [human, ...foes];
  $("progression").innerHTML = "<span></span>".repeat(foes.length);

  for (const f of pool.slice(foes.length))
    f.root.visible = f.shadow.visible = false;

  const start = trial?.map.start ?? { x: 0, z: 19 };
  pos.set(start.x, 1.65, start.z);
  shots = hits = criticals = points = chain = queuedShot = recovery = 0;
  lastPoint = -9;
  mapTime = -1;
  $("start").classList.remove("completed", "won");
  $("summary").textContent = "";
  $("score").textContent = "";
  lastYaw = bank = 0;
  motion.reset(start.x, start.z);
  sounds?.reset();
  hitTime = 0;
  impacts.reset();
  field.refresh(0, 19);
  for (const { x, z } of foes)
    if (!open(x, z, 0.38) || !field.reachable(x, z))
      throw Error("Blocked spawn " + x + "," + z);
  for (const [x, z] of routes)
    if (!field.reachable(x, z)) throw Error("Blocked route " + x + "," + z);
  room = false;
  yaw = (-(trial?.map.heading ?? 0) * pi) / 180;
  lastYaw = yaw;
  pitch = -0.025;
  hp = operator.hp;
  resetLoadout(!boot && !roomMatch() ? lobbySlot(false) : 0);
  ended = aim = fire = false;
  score = cool = loading = kick = zoom = elapsed = blood = feedback = 0;
  lastHit = -10;
  human.protectedUntil = trial?.range ? 0 : spawnShield;
  setLabel("zone", "South apron");
  for (const f of foes) {
    f.lives = 0;
    deployBot(f);
  }
  soloCallsign = trial || roomMatch() ? null : savedCallsign();
  resetStats(actors, soloCallsign ?? operator.name);
  recordLife = 0;
  if (!boot && !trial && !roomMatch())
    rec.start(
      {
        online: false,
        mode: match?.mode ?? "elimination",
        self: -1,
        hz: "variable",
        worldHz: 20,
        operator: options.operator,
        build: loadoutCode(),
        difficulty: options.difficulty,
        limit: match?.limit ?? options.limit,
        duration: match?.duration ?? options.limit,
        sensitivity: +$("sens").value,
        ads: +$("ads").value,
        profiles: foes.map((f) => ({ id: f.idx, ...f.brain.personality })),
      },
      sceneMap(),
    );
}
function tone(freq, duration, volume, noise = false) {
  if (!audio) return;
  let src;
  if (noise) {
    src = audio.createBufferSource();
    const b = audio.createBuffer(
        1,
        Math.ceil(audio.sampleRate * duration),
        audio.sampleRate,
      ),
      a = b.getChannelData(0);
    for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    src.buffer = b;
    const filter = audio.createBiquadFilter();
    filter.frequency.value = freq;
    src.connect(filter);
    src.start();
    src = filter;
  } else {
    src = audio.createOscillator();
    src.frequency.value = freq;
    src.frequency.exponentialRampToValueAtTime(
      freq * 0.3,
      audio.currentTime + duration,
    );
    src.start();
    src.stop(audio.currentTime + duration);
  }
  const g = audio.createGain();
  src.connect(g);
  g.connect(master);
  g.gain.value = volume;
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + duration);
}
function playerHitSound(fatal) {
  sounds.hurt(fatal);
  if (!fatal) tone(90, 0.3, 0.28);
}
let finale = null;
function endFinale() {
  if (!finale) return;
  finale.dispose();
  finale = null;
  $("finale").hidden = true;
  $("start").style.display = "block";
  pausedFrame = true;
}
$("skipFinale").onclick = endFinale;
function matchStandings(final, progress) {
  human.stats.points = points;
  return standings(actors, match, elapsed, shots, hits, criticals, final, {
    map: trial?.map?.name || "Sector 07",
    difficulty: rules.label,
    range: trial?.range,
    progress,
  });
}
function finish(won, shot = null) {
  frameStats.reset();
  $("exitDialog").close();
  if (rec.active && !rec.online) rec.sample(elapsed, readRecording, true);
  rec.stop(won ? "win" : "loss");
  ended = true;

  const result = match
    ? points
    : won
      ? points + Math.round(1000 * Math.max(0, 1 - elapsed / 180))
      : points;
  const bestKey =
    "blackridge.best." +
    (match
      ? [match.mode === "hardpoint" ? "hp" : match.mode, options.operator, options.difficulty]
      : Object.values(options).slice(0, 4)
    ).join(".");
  let best = 0,
    xp = result;
  if (!trial)
    try {
      xp += Number(localStorage.getItem("blackridge.xp")) || 0;
      localStorage.setItem("blackridge.xp", String(xp));
      best = Number(localStorage.getItem(bestKey)) || 0;
      if (won && result > best) localStorage.setItem(bestKey, String(result));
    } catch {}
  $("summary").innerHTML = matchStandings(
    true,
    trial ? null : { xp, earned: result, personalBest: won && result > best },
  );
  $("start").classList.add("completed");
  $("start").classList.toggle("won", won);
  pause();
  if (!trial?.range) scoreAudio.end(won);
  $("start").querySelector("h1").textContent = won ? "Victory" : "Defeat";
  $("kicker").textContent = "After action report";
  $("play").textContent = party?.playing ? "Return to lobby" : "Play again";
  if (party?.playing) $("return").hidden = true;
  if (
    !matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !document.hidden
  ) {
    finale = closingView(camera, world, open, shot);
    $("start").style.display = "none";
    $("inGame").hidden = true;
    $("finale").querySelector("strong").textContent = finale.shot
      ? "Final shot"
      : $("start").querySelector("h1").textContent;
    $("finale").style.setProperty("--progress", 0);
    $("finale").hidden = false;
  }
}
// The world view freezes under the menu, but server snapshots keep arriving.
function updateMatchMenu() {
  const snapshot = network?.latest;
  const game = snapshot?.game;
  if (game) {
    const solo = game.mode === "ffa";
    const self = solo ? snapshot.id : 0;
    setLabel("kicker", "Sector 07 / " + matchLabel(game));
    setLabel("alphaLabel", solo ? "You" : "Alpha");
    setLabel("bravoLabel", solo ? "Best rival" : "Bravo");
    setLabel("alphaScore", Math.floor(game.scores[self] + 1e-7));
    setLabel("bravoScore", rivalScore(game, self));
    setLabel("matchClock", clockText(Math.max(0, Math.ceil(game.duration - game.seconds))));
  }
  $("matchScore").hidden = !game;
  const canChange = !!match && !trial && (!network || !!game);
  $("respawnKit").hidden = !canChange;
  if (!canChange) return;
  const current = snapshot ? snapshot.actors[snapshot.id].operator : currentOperator;
  const selected = (snapshot ? snapshot.nextOperator : nextSoloOperator) ?? current;
  const cards = $("respawnOperators");
  const selection = current + "/" + selected;
  if (cards.dataset.selection === selection) return;
  cards.dataset.selection = selection;
  const op = roster[selected];
  if (!cards.childElementCount) {
    operatorCards(cards, (index) => {
      if (network) network.room.send("nextOperator", { operator: index });
      else {
        nextSoloOperator = index;
        updateMatchMenu();
      }
    });
  }
  for (const [i, button] of Array.from(cards.children).entries()) {
    button.setAttribute("aria-pressed", String(i === selected));
    button.classList.toggle("current", i === current && current !== selected);
    button.setAttribute("aria-current", String(i === current));
  }
  setLabel("operatorStatus", selected === current ? "Current operator" : "Rejoining as " + op.name);
  $("nextKit").innerHTML = kitSummary(op);
}
function matchLabel(game) {
  return modes[game?.mode]?.label ?? (game?.tdm ? "Team deathmatch" : game ? "Hardpoint" : "Elimination");
}
function pause() {
  frameStats.reset();
  touch.hide();
  fittings.hide(true);
  recoverLock = false;
  $("captureMouse").hidden = true;
  rec.pause();
  pausedFrame = false;
  if (document.pointerLockElement) document.exitPointerLock();
  audio?.suspend();
  scoreAudio.pause();
  active = fire = aim = false;
  queuedShot = 0;
  keys = {};
  motion.release();
  network?.release();
  if (network) network.events.length = 0;
  $("start").style.display = "block";
  $("play").textContent = "Resume";
  $("start").querySelector("h1").textContent = network ? "Match menu" : "Paused";
  const mode = trial?.range
    ? "Range"
    : matchLabel(match);
  $("kicker").textContent = (trial?.map?.name || "Sector 07") + " / " + mode;
  $("start").classList.toggle("liveMenu", !!network && !ended);
  if (!ended) updateMatchMenu();
  else $("matchScore").hidden = $("respawnKit").hidden = true;
  $("return").hidden = false;
}
$("return").onclick = () => {
  if (ended || trial) return returnToLobby();
  if (party?.playing) return party.confirmReturn(returnToLobby);
  confirmExit(
    "Leave match?",
    network ? "You’ll disconnect from this match and return to the lobby."
      : "You’ll lose your progress in this match and return to the lobby.",
    "Leave match",
    returnToLobby,
  );
};
function returnToLobby() {
  $("exitDialog").close();
  endFinale();
  rec.stop("leave");
  network?.close();
  network = null;
  $("connection").hidden = true;
  if (trial) {
    trial = null;
    setLayout(null);
    editor.flag.hidden = true;
    editor.inspector.setRange(false);
  }
  if (party?.playing) party.restore();
  $("return").textContent = "Back to lobby";
  inLobby = true;
  scoreAudio.lobby();
  $("start").classList.remove("liveMenu");
  $("matchScore").hidden = $("respawnKit").hidden = true;
  $("start").classList.add("lobby");
  $("inGame").hidden = true;
  soloTitle(options);
  $("start").classList.remove("completed", "won");
  $("summary").textContent = "";
  $("play").textContent = "Deploy";
  $("return").hidden = true;
}
// The server can deploy a guest long after the last user activation.
// Unlock the sound context on Ready, then retry after an OS interruption.
function resumeEffects() {
  audio ??= new AudioContext();
  if (audio.state !== "running") audio.resume().catch(() => {});
}
$("start").addEventListener("click", (e) => {
  if (e.isTrusted && e.target.closest("#launch, #roomAction")) resumeEffects();
}, true);
window.addEventListener("pointerup", (e) => {
  if (e.isTrusted && active && audio && audio.state !== "running") resumeEffects();
}, true);
$("play").onclick = () => {
  $("play").blur();
  if ($("play").disabled) return;
  if (ended && !inLobby && party?.playing) return returnToLobby();
  if (active) return;
  if (network) network.events.length = 0;
  if (trial?.range) scoreAudio.range();
  else scoreAudio.play(ended || inLobby);
  if (ended || inLobby) reset();
  else rec.event("resume");
  inLobby = false;
  $("start").classList.remove("lobby");
  $("inGame").hidden = false;
  resumeEffects();
  if (!master) {
    master = audio.createGain();
    master.gain.value = +$("vol").value / 100;
    master.connect(audio.destination);
    sounds = foley(
      audio,
      master,
      (kind, id, pan, gain) => {
        if (rec.active)
          rec.event(
            kind,
            id == null
              ? (network?.latest?.id ?? -1)
              : network
                ? foes[id]?.recordId
                : id,
            { pan, gain },
          );
      },
      () => shotReflections(pos, yaw, blocks),
    );
  }
  if (!elapsed) {
    sounds.reset();
    sounds.room(false);
    model.deploy();
    sounds.play(14, 0.45, 1.02);
  }
  if (roomMatch() && !network) {
    $("connection").hidden = false;
    setLabel("connection", "Connecting…");
    network = new Connection(
      options.operator,
      open,
      motion,
      () => {
        pause();
        returnToLobby();
        $("kicker").textContent =
          "Local server offline · Run npm run server and retry";
      },
      party?.playing ? party.bridge() : labRoom?.(options, soloSettings(options)),
      {
        consent,
        frame: (f, checkpoint) => rec.snapshot(f, sceneMap(), checkpoint),
        input: (i) =>
          rec.input(keys, i.yaw, i.pitch, aim, fire, slot, 1 / 60, i),
      },
    );
    network.build = loadoutCode();
  }
  active = true;
  $("start").style.display = "none";
  if (touch.deploy()) return;

  // A guest may have readied up long before the host started the match.
  document.body.requestPointerLock?.()?.catch(() => {
    if (active && party?.playing && !document.pointerLockElement) {
      recoverLock = true;
      $("captureMouse").hidden = false;
    }
  });
};
document.onpointerlockchange = () => {
  if (document.pointerLockElement) {
    recoverLock = false;
    $("captureMouse").hidden = true;
    if (fittings.active) document.exitPointerLock();
  } else if (active && !fittings.active && !recoverLock) pause();
};
onblur = () => {
  if (active) pause();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && active && touch.enabled) pause();
});
onmousemove = (e) => {
  if (active && !recoverLock && !fittings.active && !respawn && !keys.Tab) {
    if (touch.enabled && e instanceof MouseEvent) return;
    rec.mouse(e.movementX, e.movementY);
    model.look(e.movementX, e.movementY);
    const sensitivity = +$(e.touch ? "touchSens" : e.pad ? "stickSens" : "sens").value / 100;
    const ads = +$(e.touch ? "touchAds" : e.pad ? "stickAds" : "ads").value / 100;
    const gain = 0.0022 * sensitivity * T.MathUtils.lerp(1, ads, zoom);
    yaw -= e.movementX * gain;
    pitch = T.MathUtils.clamp(
      pitch - e.movementY * gain,
      -1.4,
      1.4,
    );
  }
};
oncontextmenu = (e) => e.preventDefault();
onmousedown = (e) => {
  if (fittings.active || (touch.enabled && e instanceof MouseEvent)) return;
  if (recoverLock && active && e.isTrusted && !document.pointerLockElement) {
    audio?.resume();
    document.body.requestPointerLock?.()?.catch(()=>{});
    return;
  }
  if (active && !respawn && !keys.Tab && [0, 2].includes(e.button))
    rec.edge(e.button ? "aim" : "fire", true);
  if (active && !respawn && !keys.Tab) {
    if (!e.button) {
      fire = true;
      // Remember a quick tap during the short lift back to the sight line.
      // Neither prediction nor solo play should fire across the screen.
      if (fittings.returning) queuedShot = 0.14;
      else if (network) network.tap = 1;
      else queuedShot = 0.14;
    }
    if (e.button === 2) {
      if (!aim && !network && loading && ammo) stopTopUp();
      aim = true;
    }
  }
};
onmouseup = (e) => {
  if (fittings.active || (touch.enabled && e instanceof MouseEvent)) return;
  if (active && [0, 2].includes(e.button))
    rec.edge(e.button ? "aim" : "fire", false);
  if (!e.button) fire = false;
  if (e.button === 2) aim = false;
};
window.addEventListener(
  "wheel",
  (e) => {
    if (e.defaultPrevented || !active || fittings.active || !e.deltaY) return;
    e.preventDefault();
    switchSlot(1 - slot);
  },
  { passive: false },
);
const kitMovement = (code) => /^(Key[WASD]|stick[XZ])$/.test(code);
// Keep the physical shortcut and accept the printed Z on QWERTZ layouts.
function gameplayCode(e) {
  return e.key?.toLowerCase() === "z" ? "KeyZ" : e.code;
}
onkeydown = (e) => {
  if (e.defaultPrevented) return;
  if ($("exitDialog").open) return;
  if (active && e.code === "F3" && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    if (!e.repeat) frameStats.toggle(!!trial?.range);
    return;
  }
  if (fittings.active && !kitMovement(e.code)) return fittings.key(e);
  if (trial?.range && (active || editor.open) && editor.inspector.key(e)) {
    if (!e.repeat) frameStats.reset();
    return;
  }
  if (active && e.code === "KeyB" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    if (!e.repeat) openKit();
    return;
  }
  if (
    localTools &&
    editor &&
    !network &&
    !party?.playing &&
    $("party").hidden &&
    !$("settings").open &&
    !finale &&
    e.code === "F2" &&
    (inLobby || trial)
  ) {
    e.preventDefault();
    if (e.repeat) return;
    if (editor.open) editor.resume();
    else if (inLobby || ended) editor.enter(options.operator);
    else editTrial();
    return;
  }
  if (finale && ["Escape", "Space", "Enter"].includes(e.code)) {
    e.preventDefault();
    if (!e.repeat) endFinale();
    return;
  }
  if (!active) return;
  if (e.code === "Tab") {
    e.preventDefault();
    fire = aim = false;
    queuedShot = 0;
  }
  if (!e.repeat && (e.code === "Digit1" || e.code === "Digit2"))
    switchSlot(e.code === "Digit1" ? 0 : 1);
  const code = gameplayCode(e);
  if (!e.repeat) rec.edge(code, true);
  keys[code] = true;
  if (!respawn && !e.repeat) {
    if (network) network.key(code);
    else motion.press(code);
  }
  if (e.code === "Space" || e.code === "ControlLeft") e.preventDefault();
  if (
    !respawn &&
    !e.repeat &&
    !swapTime &&
    !aim &&
    !loading &&
    e.code === "KeyI"
  )
    model.inspect();
  if (!network && !respawn && !e.repeat && e.code === "KeyR") {
    if (loading) stopTopUp();
    else reload();
  }
  if (active && e.code === "Escape") pause();
  if (
    !network &&
    e.code === "Enter" &&
    active &&
    !respawn &&
    !swapTime &&
    !reserve &&
    !ammo &&
    !stowed.ammo &&
    !stowed.reserve
  ) {
    if (match) {
      hp = 0;
      playerHitSound(true);
      human.stats.deaths++;
      human.stats.streak = 0;
      human.contributors.clear();
      respawn = 3;
    } else reset();
  }
};
onkeyup = (e) => {
  if (fittings.active && !kitMovement(e.code)) return;
  const code = gameplayCode(e);
  if (active) rec.edge(code, false);
  keys[code] = false;
};
function stopTopUp() {
  if (weapon.art !== "shotgun") return;
  ({ loading, queued: queuedShot, cool } =
    advanceReload(weapon, loadingCount, loading, 0, ammo, queuedShot, cool, true));
}
function reload() {
  if (
    !swapTime &&
    !keys.Tab &&
    ammo < weapon.mag &&
    reserve &&
    !loading &&
    !motion.vault
  ) {
    loadingCount = Math.min(reserve, weapon.mag - ammo);
    loadingTotal = reloadDuration(weapon, loadingCount);
    loading = loadingTotal;
  }
}
function open(x, z, r, above = 0) {
  return traversable(blocks, x, z, r, above);
}
const impactSurfaces = [yard, props];
function networkImpacts(rays) {
  // Use the original muzzle line even if the player has turned since firing.
  // Only confirmed misses reach this path, never client prediction/replay.
  ray.ray.origin.fromArray(rays).multiplyScalar(0.001);
  let secondary = false;
  for (let i = 3; i < rays.length; i += 3) {
    ray.ray.direction.fromArray(rays, i).normalize();
    const cover = ray.intersectObjects(impactSurfaces, true)[0];
    if (!cover) continue;
    impacts.hit(cover, secondary);
    secondary = true;
  }
}
function shoot() {
  if (!ammo) {
    reload();
    return;
  }
  human.protectedUntil = 0;
  rec.event("shot", -1);
  ammo--;
  shots++;
  gunshot(human, actors, blocks);
  cool = Math.max(-0.025, cool) + weapon.interval;
  queuedShot = 0;
  const profile = weapon.profile;
  const radius = spread(profile, zoom, motion, recovery, burstCount);
  const focus = scopeFocus;
  scopeFocus = 0;
  lastShot = elapsed;
  burstCount++;
  kick = Math.min(0.085, 0.032 + profile.kick * 1.5);
  model.fire(camera.rotation.x - pitch);
  recovery = Math.min(0.054, recovery + profile.kick * (1.35 - 0.45 * zoom));
  sounds.shot(weapon);
  const targets = foes.filter((f) => f.hp > 0 && f.team);
  const bodies = targets.map((f) => f.root);
  const struck = new Map();
  let surface,
    marks = 0;
  function pellet(x, y) {
    // Camera-local slopes make dispersion independent of FOV and aspect.
    ray.ray.origin.copy(camera.position);
    ray.ray.direction
      .set(x, y, -1)
      .normalize()
      .applyQuaternion(camera.quaternion);
    const hit = ray.intersectObjects(bodies, true)[0];
    // Limit expensive scene queries for a shotgun blast. Actor occlusion
    // remains authoritative for every pellet.
    if (!hit && marks >= 3) return;
    ray.far = hit?.distance ?? Infinity;
    const cover = ray.intersectObjects(impactSurfaces, true)[0];
    ray.far = Infinity;
    if (profile.pellets === 1) {
      const dir = ray.ray.direction;
      passingShot(human, actors, blocks, dir.x, dir.y, dir.z,
        cover?.distance ?? hit?.distance);
    }
    if (cover && marks < 3) {
      surface ??= cover;
      impacts.hit(cover, marks++ > 0);
    }
    if (!hit || cover) return;
    const f = targets.find((f) => f.root.getObjectById(hit.object.id));
    if (protectedAt(f, elapsed)) return;
    const critical = hit.point.y > f.root.position.y + 1.52;
    const tally = struck.get(f) ?? {
      amount: 0,
      critical: false,
      point: hit.point,
    };
    tally.amount += hitValue(weapon, hit.distance, critical, focus);
    tally.critical ||= critical;
    struck.set(f, tally);
  }
  traceVolley(ray, () => pattern(profile, radius, pellet));
  if (surface) {
    if (!struck.size)
      sounds.play(
        surface.object.material === wall ? 6 : 5,
        0.16,
        0.75 + Math.random() * 0.47,
        0,
        0.035,
      );
  }
  // One accuracy event per trigger, one damage event per actor.
  if (struck.size) hits++;
  for (const [f, result] of struck) {
    confirmHit(f, result.amount, result.critical, result.point);
    if (ended) break;
  }
}
function confirmHit(f, amount, critical, point) {
  f.hp -= damage(human, f, amount, elapsed, match);
  rec.event("hit", -1, { target: f.idx, critical: +critical, dead: +!f.hp });
  if (trial?.range) editor.report(amount, pos.distanceTo(point), f.hp);
  actorReaction(f, true);
  const kind = critical ? "critical" : f.hp <= 0 ? "kill" : "hit";
  // Preserve the stronger confirmation through the next rapid body hit.
  if (kind !== "hit" || hitTime <= 0.11 || $("hit").dataset.kind === "hit") {
    $("hit").dataset.kind = kind;
    hitTime = hitDuration = critical ? 0.32 : f.hp <= 0 ? 0.26 : 0.15;
  }
  tone(
    critical ? 1560 : f.hp <= 0 ? 1080 : 820,
    f.hp <= 0 ? 0.115 : 0.06,
    0.078,
  );
  if (f.hp <= 0) tone(critical ? 780 : 510, 0.13, 0.06);
  f.stagger = 0.17;
  if (f.hp <= 0) {
    if (!trial?.range) reserve += Math.ceil(weapon.mag / 2);
    score++;
    feedback = 1.05;
    if (critical) criticals++;
    chain = elapsed - lastPoint < 3 ? chain + 1 : 1;
    lastPoint = elapsed;
    const gained = 100 + (critical ? 50 : 0) + 25 * (chain - 1);
    points += gained;
    $("score").textContent = points + " PTS";
    setLabel("award", "+" + gained);
    setLabel("result", critical ? "Critical elimination" : "Elimination");
    setLabel(
      "streak",
      chain > 1
        ? chain + "× chain"
        : match?.inside(pos)
          ? "Point defense"
          : match?.inside(f.p)
            ? "Point breaker"
            : "",
    );
    if (match?.finished || (!trial?.range && !match && score === foes.length))
      finish(true, { start: pos.clone(), end: point.clone(), target: f });
  }
}
function actorReaction(actor, clear) {
  const x = actor.p.x - pos.x,
    z = actor.p.z - pos.z,
    d = Math.hypot(x, z);
  sounds.reaction(
    actor.idx,
    d,
    (x * Math.cos(yaw) - z * Math.sin(yaw)) / Math.max(0.1, d),
    clear,
    actor.hp <= 0,
  );
}
function onlineUpdate(dt) {
  const net = network;
  const frame = net.latest;
  if (!frame) return;
  const current = frame.actors[frame.id],
    side = current.team;
  const joining = !net.applied;
  const fresh = net.reconcile();
  if (fresh) {
    // Let the server handle the normal draw time, once on initial deployment.
    if (joining && !net.room?.checkpoint?.takeover && lobbySlot(!!party?.playing) && !net.player.slot)
      net.key("Digit2");
    if (roster[current.operator] && currentOperator !== current.operator) {
      fittings.hide(true);
      if (active) touch.restore();
      setOperator(current.operator);
      net.build = loadoutCode();
      equip(net.player.slot);
    }
    yaw = lastYaw = current.yaw - pi;
    pitch = current.pitch;
    fire = aim = false;
    blood = feedback = hitTime = 0;
    sounds.cancelReload();
    sounds.reset();
    model.deploy();
    for (const f of foes) f.spark.clear();
  }
  const player = net.player;
  elapsed = frame.game.seconds;
  const relativeTeam = (team) => team === 0 || team === 1 ? team ^ side : team;
  Object.assign(match, frame.game, {
    zone: zones[frame.game.index],
    scores: side ? frame.game.scores.map((_, i) => frame.game.scores[i ^ side]) : frame.game.scores,
    owner: relativeTeam(frame.game.owner),
    points: frame.game.points?.map((point, i) => ({
      ...dominationZones[i], ...point,
      owner: relativeTeam(point.owner), capturing: relativeTeam(point.capturing),
    })),
  });
  hp = current.hp;
  human.protectedUntil = frame.protectedUntil ?? 0;
  if (!hp) closeKit();
  respawn = hp ? 0 : Math.max(0.01, 3 - current.death);
  human.stats = { ...current.stats };
  score = human.stats.kills;
  points = human.stats.points;
  shots = frame.shots;
  hits = frame.hits;
  criticals = frame.criticals;
  setLabel("score", points + " PTS");
  const metrics = party?.playing ? party.metrics : net.metrics;
  if (net.lastMetrics !== metrics || !net.labelReady) {
    net.labelReady = true;
    net.lastMetrics = metrics;
    const { ping, loss } = metrics ?? {};
    setLabel(
      "connection",
      "Ping  " + (ping ?? "—") + " ms   /   Probe loss  " + (loss ?? "—") + "%",
    );
    $("connection").classList.toggle("slow", ping > 150 || loss > 0);
  }
  if (hp) {
    if (queuedShot && !fittings.returning) {
      net.tap = 1;
      queuedShot = 0;
    }
    net.advance(
      dt,
      keys,
      yaw,
      pitch,
      aim,
      fire && !fittings.returning,
      sounds,
      (shot) => {
        lastShot = elapsed;
        model.fire(shot.pitch - pitch);
        sounds.shot(shot.kit);
      },
      model.inspectionPhase,
    );
  } else {
    fire = aim = false;
    queuedShot = 0;
    net.release();
  }
  if (slot !== player.slot) {
    closeKit();
    equip(player.slot);
    model.deploy();
    sounds.handling(weapon, "draw");
  }
  if (!fittings.active && weapon !== player.kits[player.slot]) {
    weapon = player.kits[player.slot];
    model.fit(weapon.fittings);
  }
  ammo = player.ammo[slot];
  reserve = player.reserve[slot];
  stowed = {
    item: player.kits[1 - slot],
    ammo: player.ammo[1 - slot],
    reserve: player.reserve[1 - slot],
  };
  loading = player.loading;
  if (loading) {
    loadingCount = player.loadingCount;
    loadingTotal = player.loadingDuration;
  }
  swapTime = player.swap;
  zoom = hp ? player.zoom : 0;
  kick = player.kick;
  recovery = player.recovery;
  scopeFocus = player.focus;
  burstCount = player.burst;
  net.renderEye(pos, dt);
  pos.eye = pos.y;
  const interior = hallAt(pos.x, pos.z);
  if (room !== interior) {
    room = interior;
    sounds.room(room);
  }
  updateZone(interior);
  if (hp)
    sounds.update(
      dt,
      motion.run > 0.55 && motion.stride > 0.65,
      motion.body,
      yaw,
    );
  hitTime -= dt;
  feedback -= dt;
  blood = Math.max(0, blood - dt * 0.7);
  impacts.tick(dt);
  // Use the animation frame timestamp so variable update work cannot shake playback.
  const sample = net.sample(last);
  let j = 0,
    ally = 0;
  const lookup = [];
  for (const remote of frame.actors) {
    if (remote.idx === frame.id) continue;
    const f = foes[j++],
      v = sample[remote.idx],
      p = f.p;
    lookup[remote.idx] = f;
    f.recordId = remote.idx;
    f.vacant = remote.vacant;
    if (f.vacant) {
      f.spark.clear();
      f.hp = 0;
      f.team = 1;
      f.root.visible = f.shadow.visible = f.body.visible = f.spotted = false;
      continue;
    }
    const suit = v.botOperator ?? v.operator;
    const kit = roster[suit];
    const held = (v.slot ? kit?.secondary : kit) ?? roster[0];
    // Unassigned bots retain the pool's varied uniforms.
    const changedSuit = remoteKit(
      f, held.art, v.fittings, kit ? suit : f.idx,
    );
    const resetPose = changedSuit || f.netLife !== remote.life;
    if (resetPose) {
      f.spark.clear();
      f.netLife = remote.life;
      f.animate(0, false);
      f.stagger = 0;
      f.revealedUntil = 0;
    }
    f.team = remote.team ^ side;
    if (!f.team) f.slot = ++ally;
    f.stats = remote.stats;
    f.hp = remote.hp;
    f.death = remote.death;
    f.root.visible = remote.death < 2.9;
    f.body.visible = remote.hp > 0 || remote.death < 0.18;
    f.spark.tick(dt);
    f.weaponTime = Math.min(1, (f.weaponTime ?? 1) + dt);
    const dx = resetPose ? 0 : v.x - p.x,
      dz = resetPose ? 0 : v.z - p.z;
    p.set(v.x, v.y, v.z);
    p.eye = v.eye;
    const speed = Math.hypot(dx, dz) / Math.max(0.001, dt);
    const angle = v.yaw,
      c = Math.cos(angle),
      s = Math.sin(angle);
    f.yaw = angle;
    f.root.rotation.set(0, angle, 0);
    const reloadAt = v.loading
      ? 1 - v.loading / reloadDuration(held, v.reloadMotion?.shells ?? held.mag)
      : 0;
    f.stagger = Math.max(0, f.stagger - dt);
    f.animate(
      dt,
      speed,
      (dx * c - dz * s) / Math.max(0.001, dt),
      f.stagger,
      !remote.hp,
      (dx * s + dz * c) / Math.max(0.001, dt),
      0,
      false,
      -0.28 * v.lean,
      v.pitch,
      v.low,
      v.prone,
      reloadAt,
      f.weaponTime,
      v.reloadMotion,
      v.inspect,
      v.slideOpen,
    );
    const x = p.x - pos.x,
      z = p.z - pos.z,
      d = Math.hypot(x, z),
      seen = clearPath(p, pos, blocks);
    f.pan = (x * Math.cos(yaw) - z * Math.sin(yaw)) / Math.max(0.1, d);
    f.distance = d;
    f.clear = seen;
    f.spotted =
      !f.team ||
      elapsed < f.revealedUntil ||
      (seen && x * Math.sin(yaw) + z * Math.cos(yaw) < -d * 0.72);
    if (remote.hp && v.loading && !resetPose) {
      if (d < 13)
        reloadCues(
          held,
          f.reloadAt ?? 0,
          reloadAt,
          v.reloadMotion?.shells ?? held.mag,
          v.reloadMotion?.chamber ?? true,
          (event, gain) => sounds.nearbyHandling(held, event, f, gain),
        );
      f.reloadAt = Math.max(f.reloadAt ?? 0, reloadAt);
    } else f.reloadAt = reloadAt;
    if (remote.hp && speed > 0.15)
      sounds.enemyStep(f.idx, Math.hypot(dx, dz), d, f.pan, seen, p, speed);
  }
  if (party?.playing) actors = [human, ...foes.filter((f) => !f.vacant)];
  let closingHit = null;
  for (const event of net.events.splice(0)) {
    const from = lookup[event.from],
      target = lookup[event.to];
    if (
      match.finished &&
      (match.tdm || match.mode === "ffa") &&
      event.dead &&
      Math.max(...match.scores) >= match.limit
    ) {
      // The server sends actor IDs, not exact impact coordinates.
      const centre = (actor, height) =>
        actor ? actor.p.clone().add(new T.Vector3(0, height, 0)) : pos.clone();
      closingHit = {
        start: from ? flashOrigin(from) : pos.clone(),
        end: centre(target, event.critical ? 1.57 : 1.16),
        target,
        incoming: !target,
      };
    }
    if (event.kind === "shot") {
      if (event.rays) networkImpacts(event.rays);
      if (from) {
        from.weaponTime = 0;
        from.spark.trigger();
        from.revealedUntil = elapsed + 1.15;
        sounds.other(
          from.distance,
          from.clear,
          from.idx,
          from.pan,
          from.prop.name.slice(4),
        );
      }
    } else if (!target) {
      playerHitSound(event.dead);
      lastHit = elapsed;
      incoming = Math.atan2(from.p.x - pos.x, pos.z - from.p.z);
      if (blood < 0.36) stainLens(incoming + yaw);
      blood = 0.85;
    } else {
      target.stagger = 0.15;
      actorReaction(target, target.clear);
      if (!from) {
        $("hit").dataset.kind = event.critical
          ? "critical"
          : event.dead
            ? "kill"
            : "hit";
        hitTime = hitDuration = event.dead ? 0.26 : 0.15;
        tone(event.critical ? 1560 : event.dead ? 1080 : 820, 0.09, 0.078);
        if (event.dead) {
          feedback = 1.05;
          setLabel("award", "+100");
          setLabel(
            "result",
            event.critical ? "Critical elimination" : "Elimination",
          );
          setLabel("streak", target.stats.name);
        }
      }
    }
  }
  sounds.vitals(dt, danger(hp / operator.hp));
  if (match.finished) {
    net.close();
    network = null;
    $("connection").hidden = true;
    finish(match.score(0) > rivalScore(match), closingHit);
  }
}

function update(dt) {
  if (network) return onlineUpdate(dt);
  rec.input(keys, yaw, pitch, aim, fire, slot, dt);
  elapsed += dt;
  if (!trial?.range && !match && options.limit && elapsed >= options.limit) {
    finish(false);
    return;
  }
  if (match) {
    const owner = match.owner;
    match.tick(dt, actors);
    const before = Math.floor(human.stats.held);
    for (const a of actors)
      if (defending(match, a))
        a.stats.held += dt;
    if (defending(match, human)) {
      const held = Math.floor(human.stats.held);
      if (held > before) {
        points += 10;
        setLabel("score", points + " PTS");
        if (feedback <= 0 && held % 5 === 0) {
          feedback = 1.05;
          setLabel("award", "+50");
          setLabel("result", "Zone held");
          setLabel("streak", held + "s on point");
        }
      }
    }
    if (match.finished) {
      finish(match.score(0) > rivalScore(match));
      return;
    }
    if (match.changed || owner !== match.owner)
      tone(
        match.changed
          ? 1050
          : match.owner === 0
            ? 760
            : match.owner === 1
              ? 310
              : 490,
        0.16,
        0.04,
      );
    orders(match, actors, open);
    if (respawn > 0) {
      respawn = Math.max(0, respawn - dt);
      if (!respawn) redeploy();
    }
  }
  if (!respawn) {
    advanceSwap(dt);
    cool = Math.max(fire ? -0.024 : 0, cool - dt);
    if (elapsed - lastShot >= 0.225) burstCount = 0;
    recovery *= Math.exp(
      -dt *
        ((weapon.profile.base ?? weapon.profile) === profiles.assault
          ? 7
          : 4.8),
    );
    hitTime -= dt;
    impacts.tick(dt);

    kick = Math.max(0, kick - dt * 0.42);
    blood = Math.max(0, blood - dt * 0.7);
    feedback -= dt;
    if (elapsed - lastHit > 4) hp = Math.min(operator.hp, hp + 18 * dt);
    if (loading) {
      const step = advanceReload(weapon, loadingCount, loading, dt, ammo, queuedShot, cool);
      ({ loading, queued: queuedShot, cool } = step);
      if (!trial?.range) reserve -= step.put;
      ammo += step.put;
    }
    zoom = T.MathUtils.damp(
      zoom,
      aim && !swapTime && !loading && !motion.vault ? 1 : 0,
      aim ? weapon.profile.focus : 21,
      dt,
    );
    const lastProne = motion.proneWeight,
      wasGrounded = motion.grounded,
      lastLow = motion.crouch;
    const nextStep = motion.nextStep;
    motion.advance(dt, keys, yaw, aim, fire || queuedShot > 0, loading, pos, sounds, weapon.profile.aimMove);
    if (!trial?.range && !motion.prone && motion.nextStep !== nextStep)
      footstep(human, actors, blocks, motion.run, motion.crouch > 0.5);
    scopeFocus =
      weapon.scoped && aim && !loading && !swapTime
        ? advanceFocus(scopeFocus, dt, zoom, motion)
        : 0;
    sounds.update(
      dt,
      motion.run > 0.55 && motion.stride > 0.65,
      motion.body,
      yaw,
    );
    if (!wasGrounded && motion.grounded) sounds.foley("land", 0.85);
    if (wasGrounded && !motion.grounded)
      sounds.foley("gear", 0.75);
    if (lastProne < 0.5 !== motion.proneWeight < 0.5) sounds.foley("gear", 0.7);
    if (lastLow < 0.5 !== motion.crouch < 0.5) sounds.foley("cloth", 0.68);
    const interior = hallAt(pos.x, pos.z);
    if (room !== interior) {
      room = interior;
      sounds.room(room);
    }
    updateZone(interior);
    camera.rotation.set(
      pitch + recovery + kick * 0.19,
      yaw,
      motion.roll,
      "YXZ",
    );
    camera.updateMatrixWorld();
    if (
      ((fire && weapon.mode === "Auto") || queuedShot > 0) &&
      !fittings.returning &&
      !loading &&
      !swapTime &&
      !motion.vault &&
      !motion.run &&
      cool <= 0
    )
      shoot();
    if (!fittings.returning) queuedShot = Math.max(0, queuedShot - dt);
    if (!active) return;
  }
  pos.eye = pos.y;
  for (const f of foes) {
    const p = f.root.position;
    f.spark.tick(dt);
    f.weaponTime = Math.min(1, (f.weaponTime ?? 1) + dt);

    if (dt <= 0) continue;
    if (f.hp <= 0) {
      f.death += dt;
      f.body.visible = f.death < 0.18;
      if (f.death < 2.2) f.animate(dt, 0, 0, 0, true);
      f.root.visible = f.death < 6;
      if ((match && f.death >= 3) || (trial?.range && f.death >= 1.5)) {
        f.lives++;
        deployBot(f);
      }
      continue;
    }
    if (trial?.range) {
      f.stagger = Math.max(0, f.stagger - dt);
      f.animate(dt, 0, 0, f.stagger, false);
      continue;
    }
    const previousX = p.x,
      previousZ = p.z;
    const { plan, target, action, amount, gap } = runBot(
      f,
      actors,
      arena,
      dt,
      rules,
    );
    if (rec.active) f.recordPlan = decision(plan);
    const gun = f.arsenal;
    if (f.prop.name !== "Gun_" + gun.held.art)
      remoteKit(f, gun.held.art, 0, gun.operator);
    f.root.rotation.y = f.yaw;
    const lateral = plan.vx * Math.cos(f.yaw) - plan.vz * Math.sin(f.yaw);
    f.lean = T.MathUtils.damp(
      f.lean,
      T.MathUtils.clamp(-lateral * 0.042 - f.turnRate * 0.012, -0.14, 0.14),
      8,
      dt,
    );
    f.root.rotation.x = -0.105 * Math.sin((f.stagger / 0.17) * pi);
    const x = pos.x - p.x,
      z = pos.z - p.z,
      d = Math.hypot(x, z),
      seen = clearPath(p, pos, blocks);
    f.clear = seen;
    const facing = f.root.rotation.y;
    const reloadAt = gun.loading
      ? 1 - gun.loading / reloadDuration(gun.held, gun.reloadMotion.shells)
      : 0;
    f.pan = (-x * Math.cos(yaw) + z * Math.sin(yaw)) / Math.max(0.1, d);
    f.distance = d;
    if (gun.loading && d < 13)
      reloadCues(
        gun.held, f.reloadAt, reloadAt, gun.reloadMotion.shells, gun.reloadMotion.chamber,
        (event, gain) => sounds.nearbyHandling(gun.held, event, f, gain),
      );
    f.reloadAt = reloadAt;
    const vx = (p.x - previousX) / Math.max(0.001, dt),
      vz = (p.z - previousZ) / Math.max(0.001, dt);
    // Only defer skeletal sampling. Movement, contacts and sound stay at
    // simulation rate, and visible actors immediately consume any pending time.
    f.poseTime += dt;
    if (seen || d < 10 || action || f.stagger || f.poseTime >= 1 / 30) {
      f.animate(
        f.poseTime,
        Math.hypot(vx, vz),
        vx * Math.cos(facing) - vz * Math.sin(facing),
        f.stagger,
        false,
        vx * Math.sin(facing) + vz * Math.cos(facing),
        gap,
        plan.mode === "patrol",
        f.lean,
        0,
        0,
        0,
        reloadAt,
        action ? 0 : f.weaponTime,
        gun.reloadMotion,
        undefined,
        gun.slot && !gun.ammo[1],
      );
      f.poseTime = 0;
    }
    sounds.enemyStep(
      f.idx,
      Math.hypot(p.x - previousX, p.z - previousZ),
      d,
      f.pan,
      seen,
      p,
      Math.hypot(vx, vz),
    );
    if (action) rec.event("shot", f.idx, { target: target.idx, slot: gun.slot });
    if (action) f.revealedUntil = elapsed + 1.15;
    f.spotted =
      !f.team ||
      options.difficulty === 0 ||
      elapsed < f.revealedUntil ||
      (hp > 0 && seen && -x * Math.sin(yaw) - z * Math.cos(yaw) < -d * 0.72);
    if (action) {
      f.protectedUntil = 0;
      f.spark.trigger();
      f.weaponTime = 0;
      sounds.other(d, seen, f.idx, f.pan, gun.held.art);
      if (amount && target !== human && !protectedAt(target, elapsed)) {
        target.hp -= damage(f, target, amount, elapsed, match);
        rec.event("hit", f.idx, { target: target.idx, dead: +!target.hp });
        target.stagger = 0.12;
        actorReaction(target, clearPath(target.p, pos, blocks));
      }
      if (
        amount &&
        target === human &&
        !protectedAt(human, elapsed) &&
        elapsed - lastHit > (options.difficulty === 0 ? 0.21 : 0.125)
      ) {
        hp -= damage(f, human, amount, elapsed, match);
        rec.event("hit", f.idx, { target: -1, dead: +!hp });
        playerHitSound(hp <= 0);
        lastHit = elapsed;
        incoming = Math.atan2(-x, z);
        if (blood < 0.36) stainLens(incoming + yaw);
        blood = 0.85;
        if (hp <= 0) {
          hp = 0;
          closeKit();
          if (!match) {
            finish(false, {
              start: flashOrigin(f),
              end: pos.clone(),
              incoming: true,
            });
            break;
          }

          respawn = 3;
          fire = aim = false;
          feedback = zoom = 0;
        }
      }
      if (match?.finished) {
        finish(match.score(0) > rivalScore(match));
        return;
      }
    }
  }
  if (active) sounds.vitals(dt, danger(hp / operator.hp));
}
let mapTime = -1,
  tapeYaw,
  tapeZone;
function setLabel(id, value) {
  const node = $(id);
  if (node.textContent !== String(value)) node.textContent = value;
}
const markers = document.querySelectorAll(".ally"),
  projected = new T.Vector3();
const pointColors = ["#ffe4a0", "#5aebff", "#ff765e", "#ffc358"];
function objectiveDistance(zone) {
  const dx = zone.x - pos.x, dz = zone.z - pos.z;
  const bearing = Math.atan2(dx, -dz) + yaw;
  const arrow = Math.cos(bearing) > 0.94 ? "" : Math.sin(bearing) > 0 ? "  ››" : "  ‹‹";
  return Math.round(Math.hypot(dx, dz)) + " m" + arrow;
}
function flagHud(points) {
  const objective = $("objective");
  if (!objective.childElementCount) {
    objective.innerHTML = '<div class="flags"><span></span><span></span><span></span></div><div id="flagHint"></div>';
    objective.style.color = "#fff";
  }
  let nearest, distance = Infinity;
  for (const [i, point] of points.entries()) {
    const status = point.contested ? "Contested" : point.capturing >= 0
      ? (point.capturing ? "Losing" : "Taking") + " " + Math.floor(100 * point.progress / captureSeconds) + "%"
      : ["Neutral", "Held", "Enemy"][point.owner + 1];
    const label = objective.firstElementChild.children[i];
    const text = "ABC"[i] + " · " + status;
    if (label.textContent !== text) {
      label.textContent = text;
      label.style.color = pointColors[point.contested ? 3 : (point.capturing >= 0 ? point.capturing : point.owner) + 1];
    }
    const d = Math.hypot(pos.x - point.x, pos.z - point.z);
    if (d < distance && (point.owner !== 0 || point.contested || point.capturing >= 0)) {
      nearest = i;
      distance = d;
    }
  }
  const here = hp > 0 && points.find(p => inZone(pos, p, match.radius));
  const target = nearest == null ? "Defend all flags" :
    "ABC"[nearest] + " / " + points[nearest].name + "  " + objectiveDistance(points[nearest]);
  setLabel("flagHint", (here ? here.name : target) + "   ·   First to " + match.limit);
}
function teamHud(sceneCamera, scope) {
  const { zone, owner, index, remaining } = match;
  const individual = match.mode === "ffa";
  const points = match.points;
  const noZone = match.tdm || individual;
  for (const [i, mesh] of objectiveRings.entries()) {
    const point = points ? points[i] : i === 0 && !noZone ? zone : null;
    mesh.visible = !!point;
    if (!point) continue;
    mesh.position.set(point.x, 0.067, point.z);
    mesh.material.color.set(pointColors[point.contested ? 3 : (point.owner ?? owner) + 1]);
  }
  if (points) {
    flagHud(points);
  } else if (noZone) {
    $("objective").style.color = pointColors[0];
    setLabel("objective", matchLabel(match) + "  /  First to " + match.limit);
  } else {
    const status = ["Capture", match.inside(pos) && hp > 0 ? "Defending" : "Controlled",
      "Enemy control", "Contested"][owner + 1];
    $("objective").style.color = pointColors[owner + 1];
    setLabel("objective", String.fromCharCode(65 + index) + "  /  " + zone.name +
      "  ·  " + clockText(Math.ceil(remaining)) + "\n" + status + "   " +
      objectiveDistance(zone));
  }
  for (const label of markers) label.hidden = true;
  $("respawning").hidden = !respawn;
  if (respawn) setLabel("respawning", "Redeploying  /  " + Math.ceil(respawn));
  for (const f of foes)
    if (!f.team) {
      const label = markers[f.slot - 1];
      projected.copy(f.p);
      projected.y += 2.13;
      let visible = true;
      if (scope) visible = scope.projectMarker(projected, sceneCamera);
      else projected.project(sceneCamera);
      label.hidden =
        !visible ||
        f.hp <= 0 ||
        projected.z > 1 ||
        projected.z < -1 ||
        Math.abs(projected.x) > 1 ||
        Math.abs(projected.y) > 1;
      if (!label.hidden) {
        label.style.left = (projected.x + 1) * 50 + "%";
        label.style.top = (1 - projected.y) * 50 + "%";
        label.style.opacity = clearPath(f.p, pos, blocks) ? 1 : 0.45;
      }
    }
}
let lastBoard = -Infinity;
function hud(now, sceneCamera, scope) {
  if (match) teamHud(sceneCamera, scope);
  setLabel(
    "timer",
    match
      ? clockText(Math.ceil(Math.max(0, match.duration - match.seconds)))
      : !trial?.range && options.limit
        ? clockText(Math.max(0, Math.ceil(options.limit - elapsed)))
        : clockText(elapsed),
  );
  const showBoard = !!(active && keys.Tab);
  if (showBoard && ($("liveBoard").hidden || now - lastBoard > 200)) {
    lastBoard = now;
    $("liveStats").innerHTML = matchStandings(false);
  }
  $("liveBoard").hidden = !showBoard;
  drawOverview(showBoard, pos, yaw, foes, match);
  setLabel("mag", String(ammo).padStart(2, "0"));
  setLabel("reserve", reserve);
  $("rounds").style.clipPath =
    "inset(0 " + (100 - (100 * ammo) / weapon.mag) + "% 0 0)";
  $("ammo").classList.toggle("critical", ammo <= weapon.mag * 0.23);
  $("life").classList.toggle("critical", hp < operator.hp * 0.4);
  if (
    $("progression").dataset.current !== String(score) ||
    (score === 0 && $("progression").firstElementChild?.className)
  ) {
    $("progression").dataset.current = score;
    [...$("progression").children].forEach((el, i) =>
      el.classList.toggle("done", i < score),
    );
  }
  setLabel(
    "count",
    match
      ? match.score(0) + " / " + rivalScore(match)
      : trial?.range
        ? String(score)
        : score + " / " + foes.length,
  );
  setLabel("hp", Math.ceil(hp));
  $("bar").style.transform = "scaleX(" + hp / operator.hp + ")";
  $("damage").style.opacity = Math.max(
    blood * blood,
    hp <= 0
      ? 0.92
      : danger(hp / operator.hp) * (0.74 + 0.4 * (sounds?.pulse ?? 0)),
  );
  $("threat").style.opacity = Math.min(1, blood * 1.7);
  $("threat").style.transform =
    "translate(-50%,-50%) rotate(" + (incoming + yaw) + "rad)";
  $("bar").style.filter =
    hp < operator.hp * 0.4
      ? "brightness(.65) sepia(1) saturate(12) hue-rotate(320deg)"
      : "none";
  if (feedback > 0) {
    const age = 1.05 - feedback;
    $("feedback").style.opacity = Math.min(1, feedback * 4);
    $("feedback").style.translate =
      10 * Math.exp(-age * 22) + "px " + -10 * age + "px";
  } else $("feedback").style.opacity = 0;
  if (hitTime > 0) {
    const age = hitDuration - hitTime;
    const scale =
      1 +
      0.46 * Math.exp(-age * 27) -
      0.14 * Math.sin(Math.min(1, age / 0.12) * Math.PI);
    $("hit").style.transform = "translate(-50%,-50%) scale(" + scale + ")";
    $("hit").style.opacity = Math.min(1, hitTime / (hitDuration * 0.45));
  } else $("hit").style.opacity = 0;
  $("cross").style.opacity =
    (1 - model.inspecting) *
    (1 - motion.vaultWeight) *
    (1 - T.MathUtils.smoothstep(zoom, 0, 0.8)) *
    (1 - motion.run * 0.87) *
    (loading ? 0.2 : 1);
  $("cross").style.transform =
    "translate(-50%,-50%) scale(" +
    (0.55 +
      spread(weapon.profile, 0, motion, recovery, burstCount) * 14 +
      kick * 6) +
    ")";
  setLabel(
    "reload",
    swapTime
      ? "Switching"
      : loading
        ? "Reloading"
        : !ammo
          ? reserve
            ? touch.enabled ? "Reload" : "R   Reload"
            : stowed.ammo || stowed.reserve
              ? (touch.enabled ? "Tap ammo to swap to " : (slot ? "1" : "2") + "   Switch to ") + stowed.item.weapon
              : touch.enabled ? ""
              : match
                ? "Out of ammo — Enter to redeploy"
                : "Out of ammo — Enter to restart"
          : "",
  );
  const shield = hp > 0 && protectedAt(human, elapsed);
  $("protection").hidden = !shield;
  if (shield) setLabel("protection", "Spawn protection  ·  " + Math.ceil(human.protectedUntil - elapsed) + "s");
  setLabel(
    "action",
    motion.vault
      ? motion.vault.top ? "Climb" : "Vault"
      : motion.slide
        ? "Slide"
        : Math.abs(motion.lean) > 0.42
          ? motion.lean > 0
            ? "Lean right"
            : "Lean left"
          : motion.prone
            ? "Prone"
            : motion.crouch > 0.5
              ? "Crouched"
              : "",
  );
  $("reload").style.setProperty(
    "--progress",
    loading ? 100 * (1 - loading / loadingTotal) + "%" : "0%",
  );
  const zone = $("zone").textContent;
  if (tapeYaw !== yaw || tapeZone !== zone) {
    drawTape(zone);
    tapeYaw = yaw;
    tapeZone = zone;
  }
  // Cache the map between updates. Camera rotation and eliminations are immediate.
  if (
    mapTime < 0 ||
    now < mapTime ||
    now - mapTime >= 32 ||
    mapScore !== score ||
    Math.abs(yaw - mapYaw) > 0.015
  ) {
    mapTime = now;
    mapScore = score;
    mapYaw = yaw;
    drawMap();
  }
}
let mapScore, mapYaw;
function drawMap() {
  const c = $("map").getContext("2d", { willReadFrequently: true });
  c.clearRect(0, 0, 300, 300);
  c.save();
  c.translate(150, 150);
  c.beginPath();
  c.roundRect(-143, -143, 286, 286, 5);
  c.clip();
  c.fillStyle = "#091820c9";
  c.fillRect(-150, -150, 300, 300);
  c.lineWidth = 3;
  c.strokeStyle = "#cee6e69c";
  c.stroke();
  c.fillStyle = "#e1f1f518";
  for (let i = -100; i <= 100; i += 50) {
    c.fillRect(i, -150, 1, 300);
    c.fillRect(-150, i, 300, 1);
  }
  c.fillStyle = "#ffffff22";
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(-95, -145);
  c.lineTo(95, -145);
  c.fill();
  c.save();
  c.rotate(yaw);
  c.scale(6.1, 6.1);
  c.translate(-pos.x, -pos.z);
  // Scaled road paint, roof outlines and prop shadows give the map a
  // stable reference when the player changes direction.
  c.fillStyle = "#64737552";
  c.fillRect(-32.5, -23.5, 53, 47);
  c.fillStyle = "#18242788";
  c.fillRect(-3.6, -23.5, 7.2, 47);
  c.fillStyle = "#c1bba685";
  for (let j = -22; j < 23; j += 2)
    for (const side of [-1, 1]) c.fillRect(side * 3.6, j, 0.14, 1.26);
  for (const b of blocks) {
    c.fillStyle = "#000b1480";
    c.fillRect(b.x - b.w - 0.35, b.z - b.d + 0.51, 2 * b.w, 2 * b.d);
  }
  c.fillStyle = "#9ac7d537";
  c.fillRect(-19, -3.5, 12, 13);
  c.fillRect(6.5, -13, 13, 12);
  c.fillStyle = "#35849a4f";
  c.fillRect(19.5, -18, 7, 24);
  for (const b of blocks) {
    c.strokeStyle = b.h > 3 ? "#c4e2edcc" : "#aac3cc92";
    c.lineWidth = 0.26;
    c.strokeRect(b.x - b.w, b.z - b.d, 2 * b.w, 2 * b.d);
    c.fillStyle = b.h > 3 ? "#7a8b9899" : "#809aa552";
    c.fillRect(b.x - b.w, b.z - b.d, 2 * b.w, 2 * b.d);
  }
  if (match && !match.tdm && match.mode !== "ffa") {
    for (const [i, p] of (match.points ?? [match.zone]).entries()) {
      c.beginPath();
      c.arc(p.x, p.z, match.radius, 0, 2 * pi);
      c.strokeStyle = match.points ? pointColors[p.contested ? 3 : p.owner + 1] : "#ffe292";
      c.lineWidth = 0.48;
      c.stroke();
      if (match.points) {
        c.save();
        c.translate(p.x, p.z);
        c.rotate(-yaw);
        c.font = "bold 3px Arial";
        c.fillStyle = c.strokeStyle;
        c.textAlign = "center";
        c.fillText("ABC"[i], 0, 1);
        c.restore();
      }
    }
  }
  for (const f of foes)
    if (f.hp > 0 && f.spotted) {
      c.fillStyle = f.team ? "#ff6147" : "#57f4ff";
      let p = f.root.position;
      c.save();
      c.translate(p.x, p.z);
      c.rotate(pi / 4 - yaw);
      c.strokeStyle = "#38150d";
      c.lineWidth = 0.38;
      c.strokeRect(-0.89, -0.89, 1.78, 1.78);
      c.fillRect(-0.89, -0.89, 1.78, 1.78);
      c.restore();
    }
  c.restore();
  c.fillStyle = operator.accent;
  c.shadowBlur = 6;
  c.shadowColor = "#000";
  c.beginPath();
  c.moveTo(0, -15);
  c.lineTo(11, 10);
  c.lineTo(0, 6);
  c.lineTo(-11, 10);
  c.fill();
  c.restore();
}
function drawTape(zone) {
  const t = $("tape").getContext("2d", { willReadFrequently: true });
  t.clearRect(0, 0, 880, 104);
  drawBearing(t, yaw, zone);
}
let wallPose = 0,
  last = performance.now(),
  bank = 0,
  lastYaw = 0;
const input = {
  field: fittings,
  openKit,
  key(code, down) {
    const event = { code, repeat: false, preventDefault() {} };
    if (down) window.onkeydown(event);
    else window.onkeyup(event);
  },
  trigger(code, down) {
    const event = { button: code === "aim" ? 2 : 0 };
    if (down) window.onmousedown(event);
    else window.onmouseup(event);
  },
  look(movementX, movementY, source) {
    if (source === "touch")
      window.onmousemove({ movementX: movementX / .0022, movementY: movementY / .0022, touch: true });
    else window.onmousemove({ movementX, movementY, pad: true });
  },
  move(x, z) {
    keys.stickX = x;
    keys.stickZ = z;
  },
  swap: () => switchSlot(1 - slot),
  pause,
  skip: endFinale,
};
const touch = touchControls(input, phone);
const pollController = controller({
  ...input,
  move(x, z) {
    if (!touch.walking) input.move(x,z);
  },
});
function frame(now) {
  if ($("graphicsIssue").open) return;
  const wallDelta = (now - last) / 1000;
  const dt = Math.min(0.05, wallDelta);
  last = now;
  pollController(dt, now, active, finale);
  if (inLobby && !active) {
    // Animate the showcase independently of menu navigation and gamepad input.
    if (!document.hidden && present(now, 20)) {
      portrait(
        party?.preview ?? options.operator,
        Math.min(0.1, (now - renderTime) / 1000),
        now * 0.001,
        party?.preview != null,
      );
      renderTime = now;
    }
    requestAnimationFrame(frame);
    return;
  }
  if (!active && !ended && network && network.menuFrame !== network.latest) {
    network.menuFrame = network.latest;
    if (network.latest?.game.finished) onlineUpdate(0);
    else updateMatchMenu();
  }
  // Keep the last scene under the pause/report DOM. Resizing invalidates it.
  if (!active && pausedFrame && !finale) {
    present(now, 0);
    requestAnimationFrame(frame);
    return;
  }
  gunLight.tick(finale ? dt * .22 : dt);
  if (active) update(dt);
  if (touch.enabled)
    touch.update(!!respawn, !ammo && !reserve && !stowed.ammo && !stowed.reserve, !match && !network);
  const display = fittings.tick(dt);
  const limit = +$("frameLimit").value;
  const draw = present(now, active || finale ? limit : 0);
  if (finale) {
    localCaster.root.visible = localCaster.shadow.visible = false;
    const replayDelta = Math.min(0.16, Math.max(0.001, wallDelta));
    // The normal actor update is suspended in this camera.
    for (const f of foes) f.spark.tick(replayDelta * 0.22);
    const progress = finale.step(replayDelta);
    const lens = finale.lens;
    $("finale").style.setProperty("--progress", progress);
    if (!draw && progress < 1) {
      requestAnimationFrame(frame);
      return;
    }
    renderTime = now;
    world.updateMatrixWorld();
    updateContacts();
    refreshSun();
    cull.begin(lens, 0, renderer.domElement.height);
    try {
      drawScene(world, lens, now * 0.001, +$("quality").value > 1, 0, dt);
    } finally {
      cull.end();
    }
    if (progress >= 1) endFinale();
    requestAnimationFrame(frame);
    return;
  }
  if (active && match) {
    const count = Math.ceil(respawn);
    if (count !== lastCountdown) {
      if (count > 0 || hp > 0) sounds.countdown(count);
      lastCountdown = count;
    }
  }
  if (active && !trial?.range && (!network || network.latest))
    scoreAudio.tick(elapsed, match, foes.length - score, options.limit);
  pausedFrame = !active && $("start").style.display === "block";
  const tuning = trial?.camera;
  const bodycam = tuning ? tuning.body / 100 : +$("bodycam").value;
  const lens = bodycam * (1 - zoom);
  const strideRoll =
    Math.sin(motion.step) * motion.stride * (0.006 + 0.013 * motion.run);
  const angular = active ? (yaw - lastYaw) / Math.max(0.008, dt) : 0;
  lastYaw = yaw;
  bank = T.MathUtils.damp(
    bank,
    T.MathUtils.clamp(angular * 0.012, -0.048, 0.048),
    8,
    dt,
  );
  camera.rotation.set(
    pitch + (model.firingPitch ?? recovery + kick * 0.19),
    yaw,
    motion.roll + lens * (bank + strideRoll) * ((tuning?.sway ?? 100) / 100),
    "YXZ",
  );
  const aimedFov = tuning?.aimFov ?? weapon.fov;
  camera.fov =
    T.MathUtils.lerp(tuning?.fov ?? +$("fov").value, aimedFov, zoom) +
    motion.fov * (1 - zoom) +
    lens * 7;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const close = wallRaise(blocks, pos, yaw, pitch, weapon);
  wallPose = T.MathUtils.damp(wallPose, close, close > wallPose ? 18 : 12, dt);
  const raise = wallPose * (1 - zoom) * (1 - display) * (1 - motion.vaultWeight)
    * (1 - model.inspecting);
  model.update({
    raise,
    presented: draw,
    eyeRotation: camera.quaternion,
    display,
    overrun: fittings.overrun,
    aspect: view.aspect,
    dt: active ? dt : 0,
    danger: !!respawn || blood > 0.12 || keys.Tab || fire || aim || fittings.active,
    inSight: active && !trial?.range && foes.some(visibleHostile),
    zoom,
    kick,
    loading,
    ammo,
    reserve,
    loadingCount,
    lower: Math.max(0, (swapTime - drawDuration) / lowerDuration),
    stowing: swapTime > drawDuration,
    motion,
    time: network ? now * 0.001 : elapsed,
    yaw,
    pitch,
  });
  localCaster.shadow.visible = !!(hp > 0 && !respawn && !ended && cast.visible);
  if (localCaster.shadow.visible) {
    const { x, z } = motion.body;
    const floor = slabHeight(x, z);
    localCaster.update(
      dt, currentOperator, motion, yaw, pitch, angular,
      floor, weapon, Math.min(1, elapsed - lastShot), model.inspectionPhase, ammo, loadingCount,
      loading ? 1 - loading / loadingTotal : 0,
      raise,
    );
    localCaster.shadow.position.set(x, floor + motion.ground, z);
    localCaster.shadow.visible = motion.grounded;
  } else localCaster.root.visible = false;
  for (const f of foes) {
    f.shadow.position.copy(f.root.position);
    f.rig.position.y = slabHeight(f.root.position.x, f.root.position.z);
    const p=f.shadow.position;
    p.y = f.rig.position.y + (p.y > 0 ? surfaceHeight(blocks,p.x,p.z,.25,p.y+.01) : 0);
    f.shadow.visible = f.root.visible;
  }
  const shownModel = visibleViewModel();
  const showWeapon = !!shownModel;
  const scope = shownModel?.scope;
  scope?.prepare(camera, view, model.shouldered, fittedSight(weapon).magnification, aimedFov);
  // Input, simulation, view-model animation, audio and replay sampling stay
  // on the browser clock. Only skip the expensive rendering work.
  if (active && (!network || network.latest))
    rec.sample(elapsed, readRecording);
  if (!draw && active) {
    requestAnimationFrame(frame);
    return;
  }
  const renderDelta = Math.min(0.1, Math.max(0, (now - renderTime) / 1000));
  renderTime = now;
  const measuring = active && frameStats.begin(!!trial?.range);
  animateAir(now * 0.001);
  updateGantry(now * 0.001);
  updateMist(now * 0.001);
  updateLeaves(now * 0.001);
  updateVerge(now * 0.001);
  reflections.waterTime.value = now * 0.001;
  // Reuse one transform update across the depth, mirror and main passes.
  world.updateMatrixWorld();
  updateContacts();
  const high = +$("quality").value > 1;
  const inspection = trial?.range ? editor.inspector.current(high, display) : null;
  if (!inspection?.geometry) refreshSun();
  const scale = worldBudget.begin(
    (high && $("resolution").value === "adaptive") ||
      (world.userData.mobile && ["auto","adaptive"].includes($("resolution").value)),
    active && !inspection && showWeapon && !display && !(weapon.scoped && scope?.bell.w) && !document.hidden,
    renderDelta,
    limit,
    world.userData.mobile,
    measuring,
  );
  let radiance;
  try {
    const focused = weapon.scoped && !display && scope?.bell.w > .994 && model.shouldered > .96;
    if (!inspection?.geometry) reflect(camera, high, cull, focused);
    hands.environmentRotation.setFromQuaternion(
      eyeOrientation.copy(camera.quaternion).invert().multiply(skyOrientation),
    );
    hud(now, camera, scope);
    if (showWeapon && !inspection?.geometry && !inspection?.hideHands) {
      lightEquipment({
        camera, view, hands, shadow: sun.shadow, depth: refreshSun.staticDepth,
        scale: worldScale[weapon.art], proximity: wallPose, display, high,
      });
    }
    if (showWeapon && display) {
      hands.children[0].intensity = T.MathUtils.lerp(hands.children[0].intensity, 2.45, display * 0.45);
      hands.environmentIntensity += 0.19 * display;
    }
    radiance = drawScene(
      world,
      camera,
      now * 0.001,
      high,
      active
        ? (tuning ? tuning.blur / 100 : +$("blur").value) * (1 - 0.82 * zoom)
        : 0,
      renderDelta,
      lens,
      tuning,
      showWeapon && !inspection?.hideHands ? hands : null,
      view,
      inspection?.hideHands ? null : scope,
      display,
      showWeapon ? model.shouldered : 0,
      cull,
      scale,
      inspection,
    );
  } finally {
    const gpu = worldBudget.end();
    if (measuring) frameStats.end(now, drawScene.worldScale, gpu);
  }
  if (fittings.active) fittings.draw(model, view, display);
  const ring = $("scope");
  ring.hidden = !weapon.scoped || !scope || zoom < 0.745 || model.shouldered < 0.745;
  if (!ring.hidden) {
    ring.style.opacity = String(T.MathUtils.smoothstep(zoom, 0.745, 0.92));
    ring.style.left = scope.aim.x * 100 + "%";
    ring.style.top = (1 - scope.aim.y) * 100 + "%";
    $("focusArc").style.strokeDashoffset = String(1 - scopeFocus);
    $("scope").classList.toggle("ready", scopeFocus >= 1);
  }
  if (!touch.enabled && !inspection) drawVisor({
    display,
    radiance,
    mapTime,
    yaw,
    pitch,
    dt: renderDelta,
    motion,
    zoom,
    operator,
    weapon,
    slot,
    stowed,
    ammo,
    reserve,
    score,
    match,
    count: foes.length,
    range: trial?.range ? foes.filter((f) => f.hp > 0).length : null,
    hp,
    points,
    curved: $("hudCurve").checked,
    sway: $("hudSway").checked,
    elapsed,
    lastPoint,
  });
  requestAnimationFrame(frame);
}
$("play").disabled = true;
$("play").textContent = "Loading sector…";
const finishLobby = phone && loadingLobby(resumeEffects);
function openPrivateLobby(ready) {
  return privateLobby(options, () => {
    pause();
    returnToLobby();
  }, () => $("play").click(), ready);
}
const sectorReady = Promise.all([
  loadingAssets,
  skyReady,
  yardDetail(props, renderer, (m) =>
    machineryFinish("utility_box_02", m, metalWear, metalRelief),
  ),
  Promise.all([loadLighting(), loadHall(), surfacesReady, loadReflections()]),
  localTools ? import("./ui/workshop.js") : null,
  import.meta.env.DEV && labRun
    ? import("../bot-lab/play.js").then((m) => m.prepare(labRun))
    : null,
  // The static yard can be indexed during the download. Models and actors
  // have their own transforms and won't exist until the assets finish.
  yardReady.then(() => prepareShots(yard)),
])
  .then(async ([, , , [, depths, , reflections], devModule, room]) => {
    projectNorthLight(depths,windowFilm.image);
    labRoom = room;
    models = kits.map((op) =>
      buildView(hands, viewAssets(op.art), op,
        (event, gain) => sounds?.handling(op, event, 0, gain),
        (muzzle, extra) => gunLight.local(camera, view, muzzle, op.art, blocks, extra),
      ),
    );
    populate();
    addShadows();
    applyLighting(world);
    reset(true);
    cast.visible = false;
    // Equip detaches the other skeletons from the per-frame update. Include
    // them in the one-time shader batch so the first swap doesn't stall.
    // Compile with the same single muzzle light used during play. Six lights
    // produce unused shader variants and stall on the first flash and casing.
    models.forEach((rig) => rig.show(true, rig === model));
    [portrait] = await Promise.all([
      showcase(renderer, world, camera, hands, view,
        world.userData.mobile ? drawScene.mobilePasses(world.userData.mobileLight) :
          +$("quality").value > 1 ? drawScene.linearPasses : []),
      prepareShots(props, cast),
    ]);
    models.forEach((rig) => rig.show(rig === model));
    progress("Preparing reflections", 98);
    captureHall(renderer, world, reflections);
    await finishCapture(renderer);
    cast.visible = true;
    refreshSun = cacheSun(renderer, sun, cast, [...pool, localCaster]);
    world.userData.sunCached = !sun.shadow.autoUpdate;
    cull = createCulling(world, pool, yard, occluders);
    siteLevels.then(cull.install);
    operatorLevels.then((levels) => setActorDetail(world, cast, pool, localCaster, levels));
    world.matrixWorldAutoUpdate = cast.matrixWorldAutoUpdate = false;
    if (localTools)
      editor = devModule.workshop({
        blocks: blocks.slice(),
        routes,
        foes: pool,
        options,
        launch: launchTrial,
        tune: tuneTrial,
        resume: () => $("play").click(),
        leave: () => {
          pause();
          returnToLobby();
        },
      });
    $("boot").remove();
    showNotice();
    $("play").disabled = false;
    if (!phone) party = openPrivateLobby();
    $("play").textContent = "Deploy";
    if (phone) finishLobby();
    requestAnimationFrame(frame);
    return true;
  })
  .catch((error) => {
    console.error(error);
    if ($("status")) $("status").textContent = "Unable to load sector. Refresh to retry.";
    graphicsError("Unable to load Sector 07", "Check your connection, then reload to try again.");
  });
if (phone) party = openPrivateLobby(sectorReady);

function updateZone(interior) {
  setLabel(
    "zone",
    interior
      ? pos.x < 0
        ? "Freight hall"
        : "Turbine hall"
      : pos.x < -20
        ? "West transfer"
        : pos.x > 19.5 && pos.z < 6 && pos.z > -18
          ? "Spillway"
          : pos.z > 10
            ? "South apron"
            : pos.z < -10
              ? "North yard"
              : "Crane lane",
  );
}
