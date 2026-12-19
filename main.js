import { paintLine, serviceMarkings } from "./floor-paint.js";
import { controller } from "./gamepad.js";
import { library } from "./recording/library.js";
import { body, decision } from "./recording/schema.js";
import { actorFlash } from "./flash.js";
import { interior } from "./interior.js";
import { litter } from "./litter.js";
import { tankFarm } from "./transfer.js";
import { closingView } from "./finale.js";
import { soundtrack } from "./soundtrack.js";
import { privateLobby } from "./multiplayer/party.js";
import { Connection } from "./multiplayer/client.js";
import {
  advanceFocus,
  profiles,
  spread,
  hitValue,
  pattern,
  danger,
} from "./combat.js";
import { cacheSun, createCulling } from "./rendering.js";
import { resetStats, damage, standings } from "./standings.js";
import { damageLens } from "./damage.js";
import { drawBearing } from "./field.js";
import { createVisor } from "./visor.js";
import { weaponProfile } from "./interface.js";
import { markings } from "./markings.js";
import { overgrowth } from "./overgrowth.js";
import { loadLighting, applyLighting } from "./irradiance.js";
import { captureHall, lightWeapon, loadHall } from "./hall-light.js";
import { serviceBay } from "./hall-detail.js";
import { roof, spillway, turbine } from "./powerhouse.js";
import {
  hardpoint,
  zones,
  orders,
  spawn,
  resetBot,
  runBot,
  footstep,
  gunshot,
  clearPath,
} from "./match.js";
import {
  lobby,
  showcase,
  roster,
  kits,
  difficulty,
  clockText,
} from "./lobby.js";
import { siteWorks, cargoDetail, cargoFinish, siteLabels } from "./site-works.js";
import { scenery, footprints, refinery } from "./district.js";
import { yardDetail } from "./yardDetail.js";
import { evening, skyYaw, sunlight, puddles } from "./daylight.js";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { Motion } from "./movement.js";
import { cinema } from "./cinema.js";
import { overview } from "./overview.js";
import { weatherRoad, atmosphere } from "./atmosphere.js";
import { makeField } from "./navigation.js";
import { foley } from "./foley.js";
import { createImpacts } from "./effects.js";
import { buildView } from "./viewmodel.js";
import { fitWarehouse } from "./warehouse.js";
import { loadAssets, placeModels, createActor, viewAssets } from "./assets.js";
import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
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
const options = lobby();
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
function readRecording() {
  const own = {
    hp,
    slot,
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
    point.set(f.p.x, f.p.eye ?? 1.43, f.p.z).applyMatrix4(projection);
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
          operator: options.operator,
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
let inLobby = true,
  portrait,
  operator = roster[0],
  rules = difficulty[1],
  models = [];
for (const id of [
  "sens",
  "ads",
  "fov",
  "vol",
  "music",
  "menuVolume",
  "quality",
  "blur",
  "bodycam",
]) {
  const el = $(id);
  const numeric = el.type === "range";
  try {
    el.value = localStorage.getItem("blackridge." + id) || el.value;
  } catch {}
  function displayRange() {
    $(id + "Value").textContent = el.value + (id === "fov" ? "°" : "%");
    const fill =
      (el.valueAsNumber - Number(el.min)) / (Number(el.max) - Number(el.min));
    el.style.setProperty("--fill", 100 * fill + "%");
  }
  function sync() {
    if (id === "quality") resize();
    else if (numeric) displayRange();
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
    const saved = localStorage.getItem(key);
    toggle.checked =
      saved === null
        ? localStorage.getItem("blackridge.visor") === "1"
        : saved === "1";
  } catch {}
  toggle.onchange = () => {
    try {
      localStorage.setItem(key, toggle.checked ? "1" : "0");
    } catch {}
  };
}
let master;
$("options").onclick = () => $("settings").showModal();
const renderer = new T.WebGLRenderer({ antialias: true });
document.body.append(renderer.domElement);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
renderer.autoClear = false;
const drawScene = cinema(renderer);
const drawVisor = createVisor(renderer);
const stainLens = damageLens($("damage"));
const world = new T.Scene(),
  camera = new T.PerspectiveCamera(66, 1, 0.025, 250),
  hands = new T.Scene(),
  view = new T.PerspectiveCamera(60, 1, 0.01, 5);
let pausedFrame = false;
function resize() {
  pausedFrame = false;
  renderer.setPixelRatio(Math.min(devicePixelRatio, +$("quality").value));
  renderer.setSize(innerWidth, innerHeight);
  for (const c of [camera, view]) {
    c.aspect = innerWidth / innerHeight;
    c.updateProjectionMatrix();
  }
}
onresize = resize;
resize();
const loadingAssets = loadAssets(renderer, (fraction) => {
  $("progress").firstElementChild.style.width = fraction * 95 + "%";
  $("status").textContent =
    fraction === 1
      ? "Preparing scene"
      : "Loading sector  /  " + Math.floor(fraction * 100) + "%";
});
// Include the surface textures in the one-time reflection capture.
const surfaces = new T.LoadingManager();
const surfacesReady = new Promise((resolve) => (surfaces.onLoad = resolve));
const loader = new T.TextureLoader(surfaces);
function texture(file, r = 1, normal = false) {
  const t = loader.load("/" + file + ".jpg");
  if (!normal) t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(r, r);
  t.anisotropy = 8;
  return t;
}
world.fog = new T.FogExp2(0xb0aba2, 0.0116);
const skyReady = evening(world, hands);
const sun = new T.DirectionalLight(0xffd394, 5.35);
sun.position.copy(sunlight).multiplyScalar(48);
sun.castShadow = true;
Object.assign(sun.shadow.camera, {
  left: -34,
  right: 34,
  top: 34,
  bottom: -34,
  near: 0.1,
  far: 100,
});
sun.shadow.mapSize.set(3072, 3072);
sun.shadow.bias = -0.00022;
sun.shadow.normalBias = 0.024;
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
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (!sets.has(o.material)) sets.set(o.material, []);
    sets.get(o.material).push(g);
  });
  p.clear();
  sets.forEach((gs, m) => mesh(p, mergeGeometries(gs), m, 0, 0, 0));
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
    normalMap: texture(prefix + "nor_gl", repeat, true),
    roughnessMap: texture(prefix + "rough", repeat, true),
  });
}
const paint = surface("rusty_metal_03", 0xffce87, 0.27),
  sheet = surface("rusty_metal_sheet", 0xb4c5d1, 0.42),
  cloth = surface("rough_linen", 0x797769, 0, 2);
mats.set(gold, paint);
const stripe = new T.MeshStandardMaterial({
  color: 0xf5ba49,
  map: roadPaint(),
});
function roadPaint() {
  return texture("concrete_wall_004diff", 2);
}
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
const wall = new T.MeshStandardMaterial({
  map: texture("concrete_wall_004diff"),
  normalMap: texture("concrete_wall_004nor_gl", 1, true),
});
// Rain streaks, grime at wall bases and dirt caught below overhangs.
wall.onBeforeCompile = (shader) => {
  shader.uniforms.oxide = { value: paint.map };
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
};
const road = new T.MeshStandardMaterial({
  map: texture("asphalt_02diff", 14),
  normalMap: texture("asphalt_02nor_gl", 14, true),
  color: 0xbec3c7,
  roughness: 0.7,
});
const reflections = weatherRoad(road, texture);
const animateAir = atmosphere(world);
function solid(c, x, y, z, w, h, d) {
  blocks.push({ x, z, w: w / 2, d: d / 2, h: y + h / 2 });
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
    if (side < 0 || i > 0 || i < -13)
      paintLine(side * 9, i, 10, 0.07, 0, true);
  }
  for (let j = 0; j < 4; j++)
    if (side < 0)
      box(yard, metal, side * 32.5, 4.4 + j * 0.24, 0, 0.024, 0.024, 48);
}
function building(x, z, w, h, d, num) {
  if (num === "01") solid(wall, x, h / 2, z, w, h, d);
  else {
    fitWarehouse(
      { yard, world, box, solid, wall, metal, sheet, stripe, rod, label },
      x,
      z,
      w,
      h,
      d,
      num,
    );
    roof(
      { yard, world, box, rod, metal, sheet, wall, gold, label },
      x,
      z,
      w,
      h,
      d,
    );
    return;
  }
  const front = z + d / 2;
  box(yard, metal, x, h, z, w + 0.4, 0.32, d + 0.4);
  box(yard, 0x54646a, x, h - 1.65, z, w + 0.05, 2.8, d + 0.05);
  for (let j = -w / 2 + 0.9; j < w / 2 - 0.4; j += 1.45) {
    box(yard, dark, x + j, h - 1.6, front + 0.06, 1.36, 1.65, 0.09);
    box(yard, 0x49616e, x + j, h - 1.55, front + 0.115, 1.24, 1.4, 0.04);
    box(yard, metal, x + j, h - 1.35, front + 0.15, 1.3, 0.05, 0.06);
  }
  for (let j = -d / 2 + 0.8; j < d / 2; j += 1.4)
    box(
      yard,
      dark,
      x - (Math.sign(x) * w) / 2,
      h - 1.6,
      z + j,
      0.12,
      1.55,
      1.3,
    );
  label(num, x - w / 2 + 1.85, 3.1, front + 0.04, 3, 2.8, "#303b40");
  box(yard, gold, x, 4.75, front + 0.05, w, 0.28, 0.08);
  for (let j = -w / 2 + 0.3; j < w / 2; j += 4)
    rod(yard, metal, [x + j, h, z + d / 2], [x + j, h + 1, z + d / 2], 0.045);
  for (let j of [0.5, 1]) box(yard, metal, x, h + j, front, w, 0.055, 0.055);
  for (let j of [-1, 1]) {
    box(
      yard,
      metal,
      x + j * (w / 2 - 0.25),
      2.6,
      front + 0.15,
      0.18,
      5.2,
      0.22,
    );
    box(yard, metal, x + j * 2, h + 0.7, z, 3, 1.4, 3);
  }
}
building(-13, 3, 12, 9, 13, "02");
spillway({ yard, box, solid, rod, metal, wall, gold, label, blocks, surface });
building(13, -7, 13, 10.8, 12, "04");
building(-6, -19, 16, 10, 8, "01");
function surfaceContainer(c) {
  const material = sheet.clone();
  material.color.set(c).multiplyScalar(2.35);
  material.metalness = 0.18;
  cargoFinish(material, paint.map);
  return material;
}
function container(x, z, c) {
  if (!mats.has(c)) mats.set(c, surfaceContainer(c));
  cargoDetail({ yard, box, rod, metal, dark, paint, sheet }, x, z, c);
  solid(c, x, 1.48, z, 6.2, 2.96, 2.65);
  for (let i = -3; i <= 3; i += 0.24)
    box(yard, c, x + i, 1.5, z, 0.105, 2.8, 2.76);
  for (let j of [0.09, 2.88]) box(yard, c, x, j, z, 6.34, 0.18, 2.86);
  for (let j of [-1, 1])
    for (let k of [-1, -0.3, 0.3, 1])
      box(yard, metal, x + j * 3.15, 1.5, z + k, 0.09, 2.8, 0.06);
  for (const end of [-1, 1]) {
    const edge = x + end * 3.19;
    for (const k of [-1, -0.3, 0.3, 1]) {
      for (const h of [0.35, 1.45, 2.54])
        box(yard, 0xb3ada0, edge, h, z + k, 0.075, 0.12, 0.145);
      box(yard, 0x978e77, edge, 0.85, z + k, 0.08, 0.045, 0.34);
    }
    for (const k of [-1.29, 1.29])
      box(yard, c, edge, 1.48, z + k, 0.085, 2.94, 0.105);
  }
  label("BRU  " + (400 + Math.abs(x * z)), x + 1.8, 2.15, z + 1.395, 1.8, 0.42);
}
container(9, 9, 0x9c4630);
container(-8, -9, 0x344f61);
container(13, -18, 0x965036);
container(-14, 17, 0x3c5558);
// West transfer yard. Keep both ends open to the original north and south routes.
container(-27, -14, 0x6c3930);
container(-24, 13, 0x385562);
container(-29, 20, 0x77634a);
container(-20, -6, 0x415763);
for (const z of [-9, 9]) {
  for (const x of [-31, -21]) {
    solid(metal, x, 3.2, z, 0.42, 6.4, 0.42);
    for (const side of [-1, 1])
      box(yard, gold, x + side * 0.225, 1, z, 0.04, 2, 0.46);
    box(yard, wall, x, 0.21, z, 0.84, 0.42, 0.84);
    blocks.push({ x, z, w: 0.42, d: 0.42, h: 0.42 });
  }
  box(yard, gold, -26, 6.1, z, 10.9, 0.72, 0.54);
  for (const side of [-1, 1])
    rod(yard, metal, [-26 + 5 * side, 4.2, z], [-26 + 3 * side, 5.85, z], 0.12);
}
for (const x of [-31, -21]) {
  box(yard, metal, x, 6.64, 0, 0.52, 0.48, 19);
  for (let z = -21; z < 23; z += 2)
    paintLine(x, z, 0.09, 1.55);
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
for (let z = -21; z < 22; z += 4) box(yard, metal, -32.46, 2, z, 0.12, 4, 0.18);
label("03", -32.42, 2.2, 0, 3.6, 2.8, "#2e363a", pi / 2);
const barriers = [],
  crates = [],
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
    for (let row = 0; row < 2; row++)
      for (let side of [-1, 1]) {
        const rot = (row * pi) / 2;
        crates.push([
          a + row * side * 0.335,
          y - 0.67 + row * 0.67,
          z + (1 - row) * side * 0.335,
          1.34,
          0.67,
          0.67,
          rot + 0.023 * Math.sin(a * row + side * z),
        ]);
      }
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
// Overhead travelling crane
for (let x of [-6, 6]) {
  const post = solid(gold, x, 4.8, -6, 0.52, 9.6, 0.62);
  post.geometry = cube.clone();
  const uv = post.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * 0.42, uv.getY(i) * 5);
  for (const k of [-1, 1]) {
    box(yard, metal, x + k * 0.255, 4.81, -6, 0.046, 9.62, 0.69);
    for (let j = 0; j < 9; j++) {
      const y = 0.5 + j;
      rod(
        yard,
        dark,
        [x + k * 0.184, y, -5.7],
        [x + k * 0.184, y, -5.64],
        0.041,
        6,
      );
    }
  }
  box(yard, metal, x, 0.21, -6, 0.68, 0.42, 0.75);
  box(yard, paint, x, 0.45, -6, 0.71, 0.07, 0.79);
  rod(yard, gold, [x, 6, -6], [x * 0.6, 9, -6], 0.2, 6);
  for (let j = 0; j < 9; j++)
    box(yard, dark, x, j + 0.5, -6, 0.56, 0.065, 0.66);
}
box(yard, dark, 0, 8.72, -4.1, 4.65, 0.85, 0.13);
label("SECTOR   07", 0, 8.72, -4.02, 4.23, 0.68);
label("02", -6.96, 3.32, 6.4, 3.2, 2.6, "#282a29", pi / 2);
label("LOADING BAY", -6.95, 1.94, 6.4, 2.64, 0.38, "#282a29", pi / 2);
for (let i = -3; i <= 3; i++) {
  const z = 2.45 + i * 1.78;
  rod(yard, metal, [-6.89, 5.42, z], [-6.89, 5.57, z], 0.04);
  box(yard, metal, -6.86, 5.48, z, 0.25, 0.15, 0.105);
}
for (const y of [5.45, 5.59])
  rod(yard, metal, [-6.82, y, -3], [-6.82, y, 9.38], 0.056);
for (let x of [-5.7, 5.7]) {
  box(yard, metal, x, 10.4, -5.3, 1.25, 0.65, 0.24);
  for (let i = -1; i <= 1; i++)
    box(
      yard,
      new T.MeshStandardMaterial({
        color: 0xf8efdb,
        emissive: 0xffdb96,
        emissiveIntensity: 3.4,
      }),
      x + 0.37 * i,
      10.4,
      -5.165,
      0.33,
      0.49,
      0.03,
    );
}
for (const sign of [-1, 1]) {
  box(yard, metal, sign * 6, 9.5, -6, 0.56, 0.41, 4.5);
  for (const k of [-1, 1])
    rod(yard, metal, [sign * 6, 7.8, -6], [sign * 6, 9.42, -6 + 2 * k], 0.08);
}
for (let i = 0; i < 4; i++) {
  let x = 5 + i * 3;
  rod(yard, wall, [x, 0, -30], [x, 17 + (i % 2) * 4, -30], 1);
  for (let y = 12; y < 17 + (i % 2) * 4; y += 3)
    rod(yard, 0xad4433, [x, y, -30], [x, y + 1.5, -30], 1.02);
}
for (let z of [15, -3, -21]) {
  const x = z === -3 ? -9 : 10;
  const base = z === -3 ? 9 : 0;
  rod(yard, metal, [x, base, z], [x, 12, z], 0.115);
  if (!base) blocks.push({ x, z, w: 0.115, d: 0.115, h: 12 });
  box(yard, metal, x, 11, z, 3, 0.14, 0.18);
  for (let k of [-1, 0, 1]) {
    const curve = new T.QuadraticBezierCurve3(
      new V(x + k, 11, z),
      new V(k, 6, z - 9),
      new V(-x + k, 11, z - 18),
    );
    mesh(yard, new T.TubeGeometry(curve, 28, 0.025, 5), dark, 0, 0, 0);
  }
}
for (let i = 0; i < 600; i++) {
  let x = Math.random() * 40 - 20,
    z = Math.random() * 45 - 22;
  if (Math.abs(x) < 3 && Math.random() < 0.8) continue;
  box(
    yard,
    i % 2 ? 0x676461 : 0x454543,
    x,
    0.009,
    z,
    0.02 + Math.random() * 0.1,
    0.025,
    0.085,
  ).rotation.y = i;
}
// Distant utility structures interrupt the roofline.
for (const [x, z, h] of [
  [-9.8, 2, 9.08],
  [7.35, -8, 10.88],
  [-10, -19, 10],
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
for (let k = 0; k < 12; k++) {
  const y = k * 1.85,
    r = 1.35 - k * 0.085,
    r2 = r - 0.085;
  for (let s of [-1, 1]) {
    rod(
      yard,
      metal,
      [-18 + s * r, y, -31],
      [-18 + s * r2, y + 1.85, -31],
      0.074,
    );
    rod(
      yard,
      k > 7 ? 0xac4a36 : metal,
      [-18 + s * r, y, -31],
      [-18 - s * r2, y + 1.85, -31],
      0.048,
    );
  }
  if (k === 10 || k === 8) box(yard, metal, -18, y, -31, 5, 0.2, 0.23);
}
for (const x of [-20, -16])
  mesh(
    yard,
    new T.TubeGeometry(
      new T.QuadraticBezierCurve3(
        new V(x, 18.5, -31),
        new V(x + 18, 10, -30),
        new V(x + 44, 20, -32),
      ),
      30,
      0.034,
      5,
    ),
    metal,
    0,
    0,
    0,
  );
for (const z of [3, -7])
  for (let i = -5; i <= 5; i++)
    paintLine(i * 0.62, z, 0.32, 2.18, 0, true);
for (const x of [-2.95, 2.95]) {
  for (const z of [-14, 0, 14]) {
    box(yard, metal, x, 0.014, z, 0.45, 0.02, 0.99);
    for (let i = 0; i < 14; i++)
      box(yard, 0x13171a, x, 0.027, z - 0.44 + i * 0.067, 0.39, 0.006, 0.039);
  }
}
for (const side of [-1, 1]) {
  for (let i = -3; i <= 3; i++) {
    const z = 18 + i * 0.42;
    paintLine(side * 3.28, z, 0.66, 0.14, side * 0.7);
  }
}
refinery({ yard, box, rod, metal, gold, dark });
turbine({ yard, box, solid, rod, surface, wall, metal, gold, label, blocks });
footprints(blocks);
tankFarm({ yard, box, rod, metal, dark, gold, surface, label });
overgrowth(yard);
markings(yard);
siteWorks({ yard, box, rod, metal, dark, gold, paint, sheet, wall, label, surface });
siteLabels(yard);
serviceMarkings();
serviceBay({ yard, box, rod, metal, gold, sheet, wall });
combine(yard);
litter(world);
interior(world);
for (const mesh of yard.children) {
  if (mesh.material.transparent) mesh.castShadow = false;
  // Opaque architectural shells occlude the detailed yard and interiors.
  if (mesh.material === wall) mesh.renderOrder = -2;
  if (mesh.material === road) mesh.renderOrder = -1;
}
const reflect = puddles(world, renderer, road, reflections);
const rubber = 0x12171b;
let model;
const props = group(world);
const vehicles = [
  [-29, 0, -19, 1.48, 2.52, 4.15, 0],
  [4.25, 0, 12.55, 1.48, 2.52, 4.15, Math.PI / 2],
  [-9.65, 0, 6.55, 1.42, 2.4, 4, 0],
  [22.4, 0, -15.9, 1.4, 2.4, 4, Math.PI / 2],
];
const generators = [
  [-5.45, 0, 8.6, 1.75, 1.21, 1.08, 0.01],
  [7.6, 0, 1, 1.74, 1.2, 1.07, 0],
  [-4.5, 0, -13, 1.76, 1.2, 1.05, 0],
  [10.4, 0, -5.1, 1.75, 1.2, 1.05, 0],
];
for (const [x, y, z, w, h, d, a] of [...vehicles, ...generators])
  blocks.push({ x, z, w: a > 1 ? d / 2 : w / 2, d: a > 1 ? w / 2 : d / 2, h });
const weeds = [];
for (let j = 0; j < 48; j++) {
  const z = -17 + j * 0.46,
    h = 0.11 + Math.random() * 0.32;
  weeds.push([25.74 + Math.random() * 0.22, -0.014, z, 0.5, h, 0.53, j * 1.7]);
}
for (const b of blocks) {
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
let refreshSun, cull;
const pool = [];
let foes = pool;
function soldier(x, z) {
  const root = group(cast, x, 0, z),
    body = group(root);
  const animate = createActor(root, foes.length, body);
  animate(0, false);
  // Share buffers and materials with the close-up model, but keep the
  // animated hands and the first-person sight out of the world scene.
  const prop = viewAssets().rig.getObjectByName("Gun_scarl").clone();
  prop.getObjectByName("MuzzleSocket").clear();
  prop.scale.setScalar(0.54);
  prop.rotation.y = pi;
  prop.position.set(0, 0, 0);
  prop.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = true;
    o.raycast = () => {};
  });
  body.add(prop);

  const spark = actorFlash(body, prop);
  foes.push({ root, body, animate, spark, prop, x, z, idx: foes.length });
}
function populate() {
  for (const [name, transforms] of Object.entries(scenery))
    placeModels(props, name, transforms);
  placeModels(props, "forklift", vehicles, paint.map);
  placeModels(props, "portable_generator", generators);
  placeModels(props, "overhead_crane", [[0, 5.7, -6, 13.8, 5, 4.3, 0]]);
  placeModels(props, "exterior_aircon_unit", [
    [-6.64, 3.52, 8.4, 1.84, 1, 0.52, Math.PI / 2],
    [6.2, 3.5, -3.14, 2, 1, 0.55, -Math.PI / 2],
    [-3, 4.5, -14.72, 2, 1, 0.55, 0],
  ]);
  const greenery = group(world);
  placeModels(greenery, "grass_bermuda_01", weeds);
  greenery.traverse((o) => {
    o.castShadow = false;
  });

  placeModels(props, "concrete_road_barrier_02", barriers);
  placeModels(props, "wooden_crate_01", crates);
  placeModels(props, "Barrel_01", drums);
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
    hallAt(x, z) ? 0.046 : 0.017,
    z,
  );
  o.rotation.x = -pi / 2;
  o.castShadow = false;
}
const floorShadows = group(world);
for (const b of blocks)
  contact(floorShadows, b.x, b.z, b.w * 2.7 + 1.5, b.d * 2.7 + 1.5);
combine(floorShadows);
floorShadows.children[0].castShadow = false;
function addShadows() {
  for (const f of foes) {
    f.shadow = group(world);
    contact(f.shadow, 0, 0, 1.55, 0.97);
  }
}
for (const m of mats.values()) {
  if (m.map || m === glass) continue;
  m.map = wear;
  m.bumpMap = wear;
  m.bumpScale = 0.004;
}
// Layer coherent rock folds over the ridgeline. Keep the base behind
// the boundary and carry the same strata from the foot to the crest.
const rock = new ImprovedNoise();
const peaks = new T.PlaneGeometry(190, 35, 390, 80),
  verts = peaks.attributes.position;
for (let i = 0; i < verts.count; i++) {
  const x = verts.getX(i),
    e = (verts.getY(i) + 17.5) / 35;
  const h = 20 + 7 * Math.sin(x * 0.093) + 6 * rock.noise(x * 0.12, 3, 0.5);
  const y = h * e;
  const fold = x + y * 0.28;
  const ridge =
    5 * rock.noise(fold * 0.13, y * 0.08, 2.4) +
    1.6 * rock.noise(fold * 0.37, y * 0.21, 0.8) +
    0.52 * rock.noise(x * 1.3, y * 0.74, 4.3);
  verts.setXYZ(i, x, y + ridge * 0.42 - 3, -37 - 19 * e + ridge);
}
peaks.computeVertexNormals();
const granite = texture("ridge/rock");
const relief = texture("ridge/relief", 1, true);
relief.repeat.set(16, 3);
granite.repeat.set(16, 3);
mesh(
  world,
  peaks,
  new T.MeshStandardMaterial({
    color: 0x8896ac,
    normalMap: relief,
    map: granite,
    roughness: 1,
  }),
  0,
  0,
  0,
);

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
const impacts = createImpacts(world);
let shots = 0,
  hits = 0,
  criticals = 0,
  incoming = 0,
  chain = 0,
  lastPoint = -9,
  points = 0;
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
world.add(ring);
function flashOrigin(f) {
  return f.prop
    .getObjectByName("MuzzleSocket")
    .getWorldPosition(new T.Vector3());
}
function remoteKit(f, art) {
  if (f.prop.name === "Gun_" + art) return;
  const rig = viewAssets(art).rig;
  const source = rig.getObjectByName("MuzzleSocket").parent;
  const mesh = source.clone();
  mesh.name = "Gun_" + art;
  mesh.getObjectByName("MuzzleSocket").clear();
  mesh.scale.setScalar(0.54);
  mesh.rotation.y = pi;
  mesh.traverse((o) => {
    if (o.isMesh) o.raycast = () => {};
  });
  f.prop.removeFromParent();
  f.prop = mesh;
  f.spark.attach(mesh);
  f.body.add(mesh);
}
function deployBot(f) {
  f.vacant = false;
  f.recordPlan = null;
  remoteKit(f, "scarl");
  f.netLife = null;
  f.root.scale.setScalar(1);
  f.p = f.root.position;
  f.p.eye = 1.43;
  f.p.id = f.idx;
  f.spotted = false;
  f.revealedUntil = 0;
  f.lean = 0;
  f.poseTime = 0;
  f.p.y = 0;
  f.team = match && f.idx >= 4 ? 0 : 1;
  f.slot = f.team ? f.idx : f.idx - 3;
  resetBot(f, match ? spawn(f.team, f.slot, f.lives) : f, open);
  if (!match) f.yaw = Math.atan2(-f.x, 19 - f.z);
  f.root.rotation.set(0, f.yaw, 0);
  f.root.visible = f.body.visible = true;
  f.spark.clear();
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
function equip(index) {
  scopeFocus = burstCount = 0;
  lastShot = -Infinity;
  slot = index;
  weapon = slot ? operator.secondary : operator;
  const id = kits.findIndex((k) => k.art === weapon.art);
  model = models[id];
  models.forEach((m) => m.show(m === model));
  model.reset();
  $("profile").innerHTML = weaponProfile(id);
  $("model").textContent =
    slot + 1 + "  /  " + weapon.weapon + "  ·  " + weapon.mode;
  $("rounds").style.setProperty("--mag-size", weapon.mag);
}
function resetLoadout() {
  sounds?.cancelReload();
  swapTime = 0;
  equip(trial?.sidearm ? 1 : 0);
  ammo = weapon.mag;
  reserve = weapon.mag * (slot ? 2 : 5);
  const backup = slot ? operator : operator.secondary;
  stowed = {
    item: backup,
    ammo: backup.mag,
    reserve: backup.mag * (slot ? 5 : 2),
  };
}
function switchSlot(next) {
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
  sounds.foley("cloth", 0.65);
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
    sounds.play(14, 0.36, 1.12);
  }
}
let recordLife = 0;
function redeploy() {
  const { x, z } = spawn(0, 0, human.stats.deaths);
  pos.set(x, 1.65, z);
  motion.reset(x, z);
  recordLife++;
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
const localTools =
  import.meta.env.DEV &&
  (import.meta.env.VITE_EDITOR ?? "true") === "true" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
let editor,
  trial = null;
const trialProps = group(props);
const originalBlocks = blocks.length;
const baseFog = world.fog.density;
function addCover(parent, cover) {
  if (!cover.length) return;
  const boxes = cover.flatMap(({ x, z }) =>
    [0, 0.67].flatMap((y) =>
      [-1, 1].map((side) => [x, y, z + side * 0.335, 1.34, 0.67, 0.67, 0]),
    ),
  );
  placeModels(parent, "wooden_crate_01", boxes);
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
    weapon = slot ? operator.secondary : operator;
    stowed.item = slot ? operator : operator.secondary;
  }
  pausedFrame = false;
}
let lastCountdown = 0;
function setOperator() {
  const index = trial?.index ?? options.operator;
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
  lastCountdown = 0;
  setOperator();
  match =
    (trial?.mode ?? options.mode)
      ? hardpoint(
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
        )
      : null;
  respawn = 0;
  ring.visible = !!match;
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
  $("start").classList.remove("completed");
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
  resetLoadout();
  ended = aim = fire = false;
  score = cool = loading = kick = zoom = elapsed = blood = feedback = 0;
  lastHit = -10;
  setLabel("zone", "South apron");
  for (const f of foes) {
    f.lives = 0;
    deployBot(f);
  }
  resetStats(actors, operator.name);
  recordLife = 0;
  if (!boot && !trial && options.mode !== 2)
    rec.start(
      {
        online: false,
        mode: match ? "hardpoint" : "elimination",
        self: -1,
        hz: "variable",
        worldHz: 20,
        operator: options.operator,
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
function finish(won, shot = null) {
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
      ? ["hp", options.operator, options.difficulty]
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
  human.stats.points = points;
  $("summary").innerHTML =
    standings(actors, match, elapsed, shots, hits, criticals, true) +
    (trial
      ? `<div class="xp">Playtest · No XP or records</div>`
      : `<div class="xp"><b>Rank ${1 + Math.floor(xp / 2000)}</b><progress value="${xp % 2000}" max="2000"></progress><span>${xp % 2000} / 2000 XP</span><strong>+${result} XP ${won && result > best ? " · Personal best" : ""}</strong></div>`);
  $("start").classList.add("completed");
  pause();
  scoreAudio.end(won || hp > 0);
  $("start").querySelector("h1").textContent = match
    ? won
      ? "Victory"
      : match.score(0) === match.score(1)
        ? "Draw"
        : "Defeat"
    : won
      ? "Sector clear"
      : "Mission failed";
  $("kicker").textContent =
    "Sector 07 / " + rules.label + " / After action report";
  $("play").textContent = party?.playing ? "Return to room" : "Play again";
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
function pause() {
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
  $("start").querySelector("h1").textContent = "Paused";
  $("kicker").textContent =
    "Black Ridge   /   " + operator.name + "   /   " + rules.label;
  if (network)
    $("kicker").textContent = "Local multiplayer / Match in progress";
  $("return").hidden = false;
}
$("return").onclick = () => {
  endFinale();
  rec.stop("leave");
  network?.close();
  network = null;
  $("connection").hidden = true;
  if (trial) {
    trial = null;
    setLayout(null);
    editor.flag.hidden = true;
  }
  if (party?.playing) party.restore();
  $("return").textContent = "Back to lobby";
  inLobby = true;
  scoreAudio.lobby();
  $("start").classList.add("lobby");
  $("inGame").hidden = true;
  $("start").querySelector("h1").textContent = options.mode
    ? "Hardpoint"
    : "Elimination";
  $("start").classList.remove("completed");
  $("summary").textContent = "";
  $("kicker").textContent = options.mode
    ? "Sector 07 / 4v4 · 5 min · 150 points"
    : "Sector 07   /   Solo operation";
  $("play").textContent = "Deploy";
  $("return").hidden = true;
};
$("play").onclick = () => {
  $("play").blur();
  if ($("play").disabled) return;
  if (ended && !inLobby && party?.playing) return $("return").click();
  if (active) return;
  if (network) network.events.length = 0;
  scoreAudio.play(ended || inLobby);
  if (ended || inLobby) reset();
  else rec.event("resume");
  inLobby = false;
  $("start").classList.remove("lobby");
  $("inGame").hidden = false;
  audio ??= new AudioContext();
  audio.resume();
  if (!master) {
    master = audio.createGain();
    master.gain.value = +$("vol").value / 100;
    master.connect(audio.destination);
    sounds = foley(audio, master, (kind, id, pan, gain) => {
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
    });
  }
  if (!elapsed) {
    sounds.reset();
    sounds.room(false);
    model.deploy();
    sounds.play(14, 0.45, 1.02);
  }
  if (!trial && options.mode === 2 && !network) {
    $("connection").hidden = false;
    setLabel("connection", "Connecting…");
    network = new Connection(
      options.operator,
      open,
      motion,
      () => {
        pause();
        $("return").click();
        $("kicker").textContent =
          "Local server offline · Run npm run server and retry";
      },
      party?.playing ? party.bridge() : null,
      {
        consent,
        frame: (f) => rec.snapshot(f, sceneMap()),
        input: (i) =>
          rec.input(keys, i.yaw, i.pitch, aim, fire, slot, 1 / 60, i),
      },
    );
  }
  active = true;
  $("start").style.display = "none";

  document.body.requestPointerLock()?.catch(() => {});
};
document.onpointerlockchange = () => {
  if (!document.pointerLockElement && active) pause();
};
onblur = () => {
  if (active) pause();
};
onmousemove = (e) => {
  if (active && !respawn && !keys.Tab) {
    rec.mouse(e.movementX, e.movementY);
    model.look(e.movementX, e.movementY);
    yaw -=
      e.movementX *
      0.0022 *
      (+$("sens").value / 100) *
      T.MathUtils.lerp(1, +$("ads").value / 100, zoom);
    pitch = T.MathUtils.clamp(
      pitch -
        e.movementY *
          0.0022 *
          (+$("sens").value / 100) *
          T.MathUtils.lerp(1, +$("ads").value / 100, zoom),
      -1.4,
      1.4,
    );
  }
};
oncontextmenu = (e) => e.preventDefault();
onmousedown = (e) => {
  if (active && !respawn && !keys.Tab && [0, 2].includes(e.button))
    rec.edge(e.button ? "aim" : "fire", true);
  if (active && !respawn && !keys.Tab) {
    if (!e.button) {
      fire = true;
      if (network) network.tap = 1;
      else queuedShot = 0.14;
    }
    if (e.button === 2) aim = true;
  }
};
onmouseup = (e) => {
  if (active && [0, 2].includes(e.button))
    rec.edge(e.button ? "aim" : "fire", false);
  if (!e.button) fire = false;
  if (e.button === 2) aim = false;
};
window.addEventListener(
  "wheel",
  (e) => {
    if (!active || !e.deltaY) return;
    e.preventDefault();
    switchSlot(1 - slot);
  },
  { passive: false },
);
onkeydown = (e) => {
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
  if (!e.repeat) rec.edge(e.code, true);
  keys[e.code] = true;
  if (!respawn && !e.repeat) {
    if (network) network.key(e.code);
    else motion.press(e.code);
  }
  if (e.code === "Space" || e.code === "ControlLeft") e.preventDefault();
  if (active && !respawn && e.code === "KeyR") reload();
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
  if (active) rec.edge(e.code, false);
  keys[e.code] = false;
};
function reload() {
  if (
    !swapTime &&
    !keys.Tab &&
    ammo < weapon.mag &&
    reserve &&
    !loading &&
    !motion.vault
  ) {
    loading = 1.85;
    sounds.reload();
  }
}
function open(x, z, r, above = 0) {
  return !blocks.some(
    (b) =>
      b.h > above && Math.abs(x - b.x) < r + b.w && Math.abs(z - b.z) < r + b.d,
  );
}
function shoot() {
  if (!ammo) {
    reload();
    return;
  }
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
  model.fire();
  recovery = Math.min(0.054, recovery + profile.kick * (1.35 - 0.45 * zoom));
  sounds.shot(weapon.sample, profile.pellets > 1);
  tone(131, 0.16, 0.105);
  const targets = foes.filter((f) => f.hp > 0 && f.team);
  const bodies = targets.map((f) => f.root);
  const scenery = [yard, props];
  const struck = new Map();
  let surface;
  pattern(profile, radius, (x, y) => {
    // Camera-local slopes make dispersion independent of FOV and aspect.
    ray.ray.origin.copy(camera.position);
    ray.ray.direction
      .set(x, y, -1)
      .normalize()
      .applyQuaternion(camera.quaternion);
    const hit = ray.intersectObjects(bodies, true)[0];
    // Resolve just one environment decal per shot. For the other samples
    // only test cover up to the nearest actor, skipping empty rays entirely.
    if (!hit && surface) return;
    ray.far = hit?.distance ?? Infinity;
    const cover = ray.intersectObjects(scenery, true)[0];
    ray.far = Infinity;
    if (cover) surface ??= cover;
    if (!hit || cover) return;
    const f = targets.find((f) => f.root.getObjectById(hit.object.id));
    const critical = hit.point.y > f.root.position.y + 1.52;
    const tally = struck.get(f) ?? {
      amount: 0,
      critical: false,
      point: hit.point,
    };
    tally.amount += hitValue(weapon, hit.distance, critical, focus);
    tally.critical ||= critical;
    struck.set(f, tally);
  });
  if (surface) {
    impacts.hit(surface);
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
  for (const [f, result] of struck)
    confirmHit(f, result.amount, result.critical, result.point);
}
function confirmHit(f, amount, critical, point) {
  f.hp -= damage(human, f, amount, elapsed);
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
    if (!trial?.range && !match && score === foes.length)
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
  const fresh = net.reconcile();
  if (fresh) {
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
  Object.assign(match, frame.game, {
    zone: zones[frame.game.index],
    scores: side ? [...frame.game.scores].reverse() : frame.game.scores,
    owner: [0, 1].includes(frame.game.owner)
      ? frame.game.owner ^ side
      : frame.game.owner,
  });
  hp = current.hp;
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
    net.advance(dt, keys, yaw, pitch, aim, fire, sounds, (shot) => {
      model.fire();
      sounds.shot(shot.kit.sample, shot.kit.profile.pellets > 1);
      tone(131, 0.16, 0.105);
    });
  } else {
    fire = aim = false;
    net.release();
  }
  if (slot !== player.slot) {
    equip(player.slot);
    model.deploy();
    sounds.play(14, 0.36, 1.12);
  }
  ammo = player.ammo[slot];
  reserve = player.reserve[slot];
  stowed = {
    item: player.kits[1 - slot],
    ammo: player.ammo[1 - slot],
    reserve: player.reserve[1 - slot],
  };
  loading = player.loading;
  swapTime = player.swap;
  zoom = hp ? player.zoom : 0;
  kick = player.kick;
  recovery = player.recovery;
  scopeFocus = player.focus;
  burstCount = player.burst;
  pos.copy(player.eye);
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
  const sample = net.sample(performance.now());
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
    const resetPose = f.netLife !== remote.life;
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
    const kit = roster[remote.operator];
    remoteKit(f, kit ? (remote.slot ? kit.secondary : kit).art : "scarl");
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
    );
    if (remote.loading)
      f.body.rotation.x += 0.55 * Math.sin((Math.PI * remote.loading) / 1.85);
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
      match.tdm &&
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
      if (from) {
        from.spark.trigger();
        from.revealedUntil = elapsed + 1.15;
        sounds.other(from.distance, from.clear, from.idx, from.pan);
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
    finish(match.score(0) > match.score(1), closingHit);
  }
}

function update(dt) {
  if (network) return onlineUpdate(dt);
  rec.input(keys, yaw, pitch, aim, fire, slot, dt);
  elapsed += dt;
  if (!trial?.range && !match && options.limit && elapsed >= options.limit) {
    finish(false);
    $("start").querySelector("h1").textContent = "Time expired";
    if (finale)
      $("finale").querySelector("strong").textContent = "Time expired";
    return;
  }
  if (match) {
    const owner = match.owner;
    match.tick(dt, actors);
    const before = Math.floor(human.stats.held);
    for (const a of actors)
      if (a.hp > 0 && a.team === match.owner && match.inside(a.p))
        a.stats.held += dt;
    if (match.owner === 0 && hp > 0 && match.inside(pos)) {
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
      finish(match.score(0) > match.score(1));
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
    if (loading && (loading -= dt) <= 0) {
      let q = Math.min(reserve, weapon.mag - ammo);
      if (!trial?.range) reserve -= q;
      ammo += q;
      loading = 0;
      tone(2400, 0.13, 0.25, true);
    }
    zoom = T.MathUtils.damp(
      zoom,
      aim && !swapTime && !loading && !motion.vault ? 1 : 0,
      aim ? weapon.profile.focus : 21,
      dt,
    );
    const lastProne = motion.proneWeight,
      lastHeight = motion.height,
      lastLow = motion.crouch,
      lastVault = motion.vault;
    const nextStep = motion.nextStep;
    motion.advance(dt, keys, yaw, aim, fire, loading, pos, sounds);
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
    if (lastHeight > 0 && !motion.height) sounds.foley("land", 0.85);
    if ((!lastHeight && motion.height > 0) || (!lastVault && motion.vault))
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
      !loading &&
      !swapTime &&
      !motion.vault &&
      cool <= 0
    )
      shoot();
    queuedShot = Math.max(0, queuedShot - dt);
    if (!active) return;
  }
  pos.eye = pos.y;
  for (const f of foes) {
    const p = f.root.position;
    f.spark.tick(dt);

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
    const { plan, target, action, hit, gap } = runBot(
      f,
      actors,
      arena,
      dt,
      rules,
    );
    if (rec.active) f.recordPlan = decision(plan);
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
    const facing = f.root.rotation.y;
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
      );
      f.poseTime = 0;
    }
    sounds.enemyStep(
      f.idx,
      Math.hypot(p.x - previousX, p.z - previousZ),
      d,
      (-x * Math.cos(yaw) + z * Math.sin(yaw)) / Math.max(0.1, d),
      seen,
      p,
      Math.hypot(vx, vz),
    );
    if (action) rec.event("shot", f.idx);
    if (action) f.revealedUntil = elapsed + 1.15;
    f.spotted =
      !f.team ||
      options.difficulty === 0 ||
      elapsed < f.revealedUntil ||
      (hp > 0 && seen && -x * Math.sin(yaw) - z * Math.cos(yaw) < -d * 0.72);
    if (action) {
      f.spark.trigger();
      f.body.position.z -= 0.045;
      sounds.other(
        d,
        seen,
        f.idx,
        (-x * Math.cos(yaw) + z * Math.sin(yaw)) / Math.max(0.1, d),
      );
      if (hit && target !== human) {
        target.hp -= damage(f, target, 22, elapsed);
        target.stagger = 0.12;
        actorReaction(target, clearPath(target.p, pos, blocks));
      }
      if (
        hit &&
        target === human &&
        elapsed - lastHit > (options.difficulty === 0 ? 0.21 : 0.125)
      ) {
        hp -= damage(f, human, rules.impact, elapsed);
        playerHitSound(hp <= 0);
        lastHit = elapsed;
        incoming = Math.atan2(-x, z);
        if (blood < 0.36) stainLens(incoming + yaw);
        blood = 0.85;
        if (hp <= 0) {
          hp = 0;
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
function teamHud() {
  const { zone, owner, index, remaining } = match;
  const color = ["#ffe4a0", "#5aebff", "#ff765e", "#ffc358"][owner + 1];
  const status = [
    "Capture",
    match.inside(pos) && hp > 0 ? "Defending" : "Controlled",
    "Enemy control",
    "Contested",
  ][owner + 1];
  ring.visible = !match.tdm;
  ring.position.set(zone.x, 0.067, zone.z);
  ring.material.color.set(color);
  const dx = zone.x - pos.x,
    dz = zone.z - pos.z;
  const bearing = Math.atan2(dx, -dz) + yaw;
  const arrow =
    Math.cos(bearing) > 0.94 ? "" : Math.sin(bearing) > 0 ? "  ››" : "  ‹‹";
  $("objective").style.color = color;
  setLabel(
    "objective",
    match.tdm
      ? "Team deathmatch  /  First to " + match.limit
      : String.fromCharCode(65 + index) +
          "  /  " +
          zone.name +
          "  ·  " +
          clockText(Math.ceil(remaining)) +
          "\n" +
          status +
          "   " +
          Math.round(Math.hypot(dx, dz)) +
          " m" +
          arrow,
  );
  for (const label of markers) label.hidden = true;
  $("respawning").hidden = !respawn;
  if (respawn) setLabel("respawning", "Redeploying  /  " + Math.ceil(respawn));
  for (const f of foes)
    if (!f.team) {
      const label = markers[f.slot - 1];
      projected.copy(f.p);
      projected.y = 2.13;
      projected.project(camera);
      label.hidden =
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
function hud(now) {
  if (match) teamHud();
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
    human.stats.points = points;
    $("liveStats").innerHTML = standings(
      actors,
      match,
      elapsed,
      shots,
      hits,
      criticals,
      false,
    );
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
      ? match.scores.map((_, i) => match.score(i)).join(" / ")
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
  $("focusDot").hidden = !(
    (weapon.sidearm || weapon.profile.pellets > 1) &&
    zoom > 0.81 &&
    !loading &&
    !swapTime &&
    !respawn
  );
  $("cross").style.opacity =
    (1 - motion.vaultWeight) *
    (weapon.scoped && zoom > 0.84 ? 0 : 1 - zoom) *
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
            ? "R   Reload"
            : stowed.ammo || stowed.reserve
              ? (slot ? "1" : "2") + "   Switch to " + stowed.item.weapon
              : match
                ? "Out of ammo — Enter to redeploy"
                : "Out of ammo — Enter to restart"
          : "",
  );
  setLabel(
    "action",
    motion.vault
      ? "Vault"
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
    loading ? 100 * (1 - loading / 1.85) + "%" : "0%",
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
  if (match && !match.tdm) {
    c.beginPath();
    c.arc(match.zone.x, match.zone.z, match.radius, 0, 2 * pi);
    c.strokeStyle = "#ffe292";
    c.lineWidth = 0.48;
    c.stroke();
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
let last = performance.now(),
  bank = 0,
  lastYaw = 0;
const pollController = controller({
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
  look(movementX, movementY) {
    window.onmousemove({ movementX, movementY });
  },
  move(x, z) {
    keys.stickX = x;
    keys.stickZ = z;
  },
  swap: () => switchSlot(1 - slot),
  pause,
  skip: endFinale,
});
function frame(now) {
  const wallDelta = (now - last) / 1000;
  const dt = Math.min(0.05, wallDelta);
  last = now;
  pollController(dt, now, active, finale);
  if (inLobby && !active) {
    portrait(
      party?.preview ?? options.operator,
      dt,
      now * 0.001,
      party?.preview != null,
    );
    requestAnimationFrame(frame);
    return;
  }
  // Keep the last scene under the pause/report DOM. Resizing invalidates it.
  if (!active && pausedFrame && !finale) {
    requestAnimationFrame(frame);
    return;
  }
  if (active) update(dt);
  if (finale) {
    const replayDelta = Math.min(0.16, Math.max(0.001, wallDelta));
    // The normal actor update is suspended in this camera.
    for (const f of foes) f.spark.tick(replayDelta * 0.22);
    const progress = finale.step(replayDelta);
    const lens = finale.lens;
    $("finale").style.setProperty("--progress", progress);
    world.updateMatrixWorld();
    refreshSun();
    cull.begin(lens);
    drawScene(
      world,
      lens,
      now * 0.001,
      +$("quality").value > 1,
      !!hallAt(lens.position.x, lens.position.z),
      0,
      dt,
    );
    cull.end();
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
    pitch + recovery + kick * 0.19,
    yaw,
    motion.roll + lens * (bank + strideRoll) * ((tuning?.sway ?? 100) / 100),
    "YXZ",
  );
  camera.fov =
    T.MathUtils.lerp(tuning?.fov ?? +$("fov").value, weapon.fov, zoom) +
    motion.fov * (1 - zoom) +
    lens * 7;
  camera.updateProjectionMatrix();
  model.update({
    dt: active ? dt : 0,
    zoom,
    kick,
    loading,
    lower: Math.max(0, (swapTime - drawDuration) / lowerDuration),
    stowing: swapTime > drawDuration,
    motion,
    time: elapsed,
    room,
    yaw,
    pitch,
  });
  for (const f of foes) {
    f.shadow.position.copy(f.root.position);
    f.shadow.position.y = hallAt(f.root.position.x, f.root.position.z)
      ? 0.031
      : 0;
    f.shadow.visible = f.root.visible;
  }
  animateAir(now * 0.001);
  reflections.waterTime.value = now * 0.001;
  // Reuse one transform update across the depth, mirror and main passes.
  world.updateMatrixWorld();
  refreshSun();
  reflect(camera, +$("quality").value > 1 && (!room || pos.x > 0), cull);
  hands.environmentRotation.y = skyYaw - yaw;
  hud(now);
  cull.begin(camera);
  const radiance = drawScene(
    world,
    camera,
    now * 0.001,
    +$("quality").value > 1,
    room,
    active
      ? (tuning ? tuning.blur / 100 : +$("blur").value) * (1 - 0.82 * zoom)
      : 0,
    dt,
    lens,
    tuning,
  );
  cull.end();
  renderer.clearDepth();
  const scoped = weapon.scoped && zoom > 0.84;
  $("scope").hidden = !scoped;
  if (scoped) {
    $("focusArc").style.strokeDashoffset = String(1 - scopeFocus);
    $("scope").classList.toggle("ready", scopeFocus >= 1);
  }
  if (!scoped && !respawn) {
    lightWeapon(hands, camera.position);
    renderer.render(hands, view);
  }
  if (active && (!network || network.latest))
    rec.sample(elapsed, readRecording);
  drawVisor({
    radiance,
    mapTime,
    yaw,
    pitch,
    dt,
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
Promise.all([
  loadingAssets,
  skyReady,
  yardDetail(props, renderer),
  Promise.all([loadLighting(), loadHall(), surfacesReady]),
  localTools ? import("./workshop.js") : null,
])
  .then(([, , , , devModule]) => {
    models = kits.map((op) => buildView(hands, viewAssets(op.art), op.sidearm));
    populate();
    addShadows();
    applyLighting(world);
    reset(true);
    cast.visible = false;
    portrait = showcase(renderer, world, camera);
    captureHall(renderer, world);
    cast.visible = true;
    refreshSun = cacheSun(renderer, sun, cast, pool);
    cull = createCulling(world, pool);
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
          $("return").click();
        },
      });
    $("boot").remove();
    showNotice();
    $("play").disabled = false;
    party = privateLobby(
      options,
      () => {
        pause();
        $("return").click();
      },
      () => {
        $("return").textContent = "Back to room";
        $("play").click();
      },
    );
    $("play").textContent = "Deploy";
    requestAnimationFrame(frame);
  })
  .catch((error) => {
    console.error(error);
    $("status").textContent = "Unable to load sector. Refresh to retry.";
  });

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
