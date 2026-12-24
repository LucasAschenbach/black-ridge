import { roster } from "../game/loadouts.js";
import { lobbyKeys, lobbySlot, modeCard, showLoadout } from "./deployment.js";
export { roster, kits } from "../game/loadouts.js";
import * as T from "three";
import { scuffedPaint } from "../world/materials/patina.js";
import { prepareGraphics, finishCapture } from "../render/rendering.js";
import {
  createActor,
  lobbyOperatorMaps,
  operatorSuit,
  viewAssets,
  weaponProp,
} from "../assets.js";

import { difficulty, choices, modes } from "../../multiplayer/rules.js";
export { difficulty };
const $ = (id) => document.getElementById(id);
export const clockText = (t) =>
  [Math.floor(t / 60), Math.floor(t % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export function kitSummary(op) {
  return `<b>1 &nbsp;${op.weapon}</b> ${op.profile.pellets > 1 ? "Shotgun" : op.mode} <em></em> <b>2 &nbsp;${op.secondary.weapon}</b> ${op.secondary.mode} <em></em> ${op.hp} HP <em></em> ${Math.round(op.pace * 100)}% speed`;
}
// Mode 2 is reserved for saved local-server sessions in development.
const soloModes = ["elimination", "hardpoint", "local", "tdm", "ffa", "domination"];
export function soloSettings(options) {
  const mode = soloModes[options.mode];
  if (!modes[mode]) return null;
  return { mode, duration: options[mode + "Duration"], limit: options[mode + "Limit"] };
}
export function soloTitle(options) {
  const settings = soloSettings(options);
  $("start").querySelector("h1").textContent = settings
    ? modes[settings.mode].label
    : options.mode === 2 ? "Local 4v4" : "Elimination";
  $("kicker").textContent = "";
  $("rules").setAttribute(
    "aria-description",
    settings
      ? `Sector 07 / ${settings.mode === "ffa" ? "8 players" : "4v4"} · ${settings.duration / 60} min · First to ${settings.limit}`
      : options.mode === 2 ? "Sector 07 / Local server" : "Sector 07 / Solo operation",
  );
}

export function lobby(labRun = null) {
  lobbyKeys();
  $("playTogether").onclick = () => $("privateLobby").click();
  const options = {
    operator: 0,
    difficulty: 1,
    size: 8,
    limit: 0,
    mode: 0,
  };
  const multiplayer =
    import.meta.env.DEV &&
    ["127.0.0.1", "localhost"].includes(location.hostname);
  const fields = {
    mode: [0, ...Object.keys(modes).map((key) => soloModes.indexOf(key)), ...(multiplayer ? [2] : [])],
    operator: roster.map((_, i) => i),
    difficulty: [0, 1, 2],
    size: [4, 6, 8],
    limit: [0, 120, 300],
  };
  const rows = [
    ["mode", "Mode", fields.mode.map((id) =>
      modes[soloModes[id]]?.label ?? (id === 2 ? "Local 4v4" : "Elimination"))],
    ["difficulty", "Difficulty", difficulty.map((d) => d.label)],
    ["size", "Hostiles", ["4", "6", "8"]],
    ["limit", "Time limit", ["None", "2 min", "5 min"]],
  ];
  for (const [mode, config] of Object.entries(modes)) {
    const time = mode + "Duration", cap = mode + "Limit";
    options[time] = 300;
    options[cap] = config.limits[2];
    fields[time] = choices.duration;
    fields[cap] = config.limits;
    rows.push(
      [time, "Time limit", choices.duration.map((t) => t / 60 + " min")],
      [cap, "Score limit", config.limits],
    );
  }
  for (const [id, label, values] of rows) {
    if (id === "mode") {
      $("rules").innerHTML = `<div class="modePicker"><h3>Game mode</h3>
        <div role="group" aria-label="Game mode" id="mode">${values
          .map((v, i) => {
            const key = soloModes[fields.mode[i]];
            return `<button data-mode="${key}" aria-label="${v}">${modeCard(key, v)}</button>`;
          })
          .join("")}</div></div>
        <h3 class="rulesTitle">Match rules</h3>`;
      continue;
    }
    $("rules").insertAdjacentHTML(
      "beforeend",
      `<div class="rule"><span>${label}</span><div role="group" aria-label="${label}" id="${id}">${values.map((v) => `<button>${v}</button>`).join("")}</div></div>`,
    );
  }
  $("operator").innerHTML = roster
    .map(
      (op) =>
        `<button><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2"><path d="${op.path}"/></svg><span>${op.name}<small>${op.role}</small></span></button>`,
    )
    .join("");
  function refresh() {
    soloTitle(options);
    const mode = soloModes[options.mode];
    for (const key of Object.keys(modes))
      for (const suffix of ["Duration", "Limit"])
        $(key + suffix).parentElement.style.display = key === mode ? "" : "none";
    for (const id of ["size", "limit"])
      $(id).parentElement.style.display = options.mode ? "none" : "";
    $("difficulty").parentElement.style.display = mode === "local" ? "none" : "";
    const help = {
      hardpoint: "Hold the zone to score. It moves every minute.",
      domination: "Hold flags A, B and C to score every 3s.",
      ffa: "No teams. Get the most eliminations to win.",
      local: "Join the local Hardpoint server. The match keeps running while you pause.",
    }[mode];
    $("objectiveHelp").hidden = !help;
    $("objectiveHelp").textContent = help ?? "";
    const op = roster[options.operator];
    document.documentElement.style.setProperty("--accent", op.accent);
    for (const [id, list] of Object.entries(fields))
      Array.from($(id).children).forEach((b, i) =>
        b.setAttribute("aria-pressed", String(list[i] === options[id])),
      );
    showLoadout($("heroName"), options.operator);
    if (labRun) {
      $("start").querySelector("h1").textContent = "Bot Lab";
      $("kicker").textContent = "Local playtest · " + labRun;
      $("mode").parentElement.hidden = true;
      $("objectiveHelp").textContent =
        "Local simulation • Recording controls in Settings → Replays";
      return;
    }
    try {
      localStorage.setItem("blackridge.match", JSON.stringify(options));
    } catch {}
  }
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem("blackridge.match"));
  } catch {}
  for (const [id, list] of Object.entries(fields)) {
    if (list.includes(saved?.[id])) options[id] = saved[id];
    Array.from($(id).children).forEach(
      (button, i) =>
        (button.onclick = () => {
          options[id] = list[i];
          refresh();
        }),
    );
  }
  if (labRun) {
    options.mode = 2;
    if (new URLSearchParams(location.search).has("seat")) {
      options.operator = 0;
      for (const b of $("operator").children) b.disabled = true;
    }
  }
  refresh();
  return options;
}

export function progress(message, percent) {
  $("bootPercent").textContent = Math.floor(percent) + "%";
  $("status").textContent = message;
  $("progress").firstElementChild.style.width = percent + "%";
}

function operatorDetail(renderer, actors, start) {
  if (
    renderer.capabilities.maxTextureSize < 2560 ||
    navigator.connection?.saveData
  )
    return () => {};

  let detail;
  const discard = (maps) => {
    for (const m of maps.values()) {
      for (const tex of [m.map, m.normalMap]) {
        tex?.dispose();
        tex?.image?.close?.();
      }
      m.dispose();
    }
  };
  function release() {
    if (!detail) return;
    clearTimeout(detail.delay);
    detail.controller.abort();
    for (const [material, field, original] of detail.swaps)
      material[field] = original;
    if (detail.maps) discard(detail.maps);
    detail = undefined;
  }
  new MutationObserver(() => {
    if (!start.classList.contains("lobby")) release();
  }).observe(start, { attributes: true, attributeFilter: ["class"] });

  return (id) => {
    const suit = operatorSuit(id);
    if (detail?.suit !== suit) {
      release();
      const request = {
        suit,
        controller: new AbortController(),
        uploads: [],
        swaps: [],
      };
      detail = request;
      // Wait until the selection settles. The original actor is visible
      // immediately and remains usable if the optional maps fail to load.
      request.delay = setTimeout(async () => {
        try {
          const maps = await lobbyOperatorMaps(suit, request.controller.signal);
          if (detail !== request) {
            discard(maps);
            return;
          }
          request.maps = maps;
          request.uploads = [...maps.values()]
            .flatMap((m) => [m.map, m.normalMap])
            .filter(Boolean);
        } catch {
          // Keep the original textures if the pack is unavailable.
        }
      }, 240);
    }
    if (!detail.uploads.length) return;
    // Upload at most one map per lobby frame before swapping the set.
    const tex = detail.uploads.shift();
    tex.anisotropy = 4;
    renderer.initTexture(tex);
    if (detail.uploads.length) return;
    actors.forEach(({ root }, i) => {
      if (operatorSuit(i) !== suit) return;
      root.traverse(({ isSkinnedMesh, material }) => {
        if (!isSkinnedMesh) return;
        const name =
          material.name === "Balaclava" ? "HeadGear.001" : material.name;
        const maps = detail.maps.get(name);
        if (!maps) return;
        for (const field of ["map", "normalMap"]) {
          if (!maps[field]) continue;
          detail.swaps.push([material, field, material[field]]);
          material[field] = maps[field];
        }
      });
    });
  };
}

// The scope uses a separate painted surface from the steel atlas.
// Keep the display finishes local to the prop, including on re-equip.
function scoutPreview(prop) {
  const finishes = new Map();
  prop.traverse((part) => {
    if (!part.isMesh) return;
    const source = part.material;
    const scope = part.name === "Body_6";
    const steel = source.name === "gun_atlas" && part.name !== "Body_3";
    if (!scope && !steel && part.name !== "MagazineGeometry") return;
    if (!finishes.has(source)) {
      const finish = source.clone();
      finish.color.multiply(new T.Color(0.54, 0.64, 0.76));
      if (scope) finish.roughness = 0.41;
      if (steel) finish.normalScale.multiplyScalar(1.25);
      scuffedPaint(finish);
      finishes.set(source, finish);
    }
    part.material = finishes.get(source);
  });
  // The original opaque end cap extends to -0.17472 in receiver space,
  // in front of the coated glass. Seat it just inside the retaining lip.
  const lens = prop.getObjectByName("Objective lens");
  lens.position.z = -0.175;
  const lip = new T.Mesh(
    new T.TorusGeometry(0.032, 0.0026, 8, 48),
    prop.getObjectByName("Machined edges").material,
  );
  lip.position.copy(lens.position);
  prop.add(lip);
}

// Capture the level once and use mip levels for an out-of-focus backdrop.
export async function showcase(renderer, world, camera, hands, view) {
  const stage = new T.Scene(),
    lens = new T.PerspectiveCamera(31, 1, 0.03, 22);
  const bg = new T.WebGLRenderTarget(1024, 576, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  const location = camera.clone();
  location.position.set(-1, 2.3, 17);
  location.rotation.set(0.12, -0.08, 0);
  location.aspect = 16 / 9;
  location.updateProjectionMatrix();
  const sky = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { level: { value: bg.texture } },
      vertexShader: `varying vec2 p;void main(){p=uv;gl_Position=vec4(position.xy,1.,1.);}`,
      fragmentShader: `uniform sampler2D level;varying vec2 p;
   void main(){vec3 c=textureLod(level,p,1.05).rgb;float l=dot(c,vec3(.24,.64,.12));
    c=mix(c,vec3(.53,.78,.9)*l,.46)*.51;
    c+=vec3(.099,.17,.205)*exp(-7.*length(p-vec2(.69,.61)));
    c+=vec3(.22,.19,.16)*exp(-29.*length(p-vec2(.568,.74)));
    float n=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb+=(n-.5)*.045;}`,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  stage.add(sky);
  stage.environment = world.environment;
  stage.environmentIntensity = 0.29;
  stage.add(new T.HemisphereLight(0xe0f3ff, 0x6d5a4f, 0.55));
  const key = new T.DirectionalLight(0xffe6c8, 3.1),
    rim = new T.DirectionalLight(0xffce83, 8);
  const edge = new T.DirectionalLight(0xffac60, 6);
  edge.position.set(-2, 1.8, -1.7);
  stage.add(edge);
  key.target.position.set(0, 1.34, 0.08);
  key.position.set(-2.2, 3.9, 2.1);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.intensity = 0.76;
  Object.assign(key.shadow.camera, {
    left: -0.93,
    right: 0.93,
    top: 0.92,
    bottom: -0.94,
    near: 1.75,
    far: 6.2,
  });
  key.shadow.normalBias = 0.0022;
  key.shadow.bias = -0.00013;
  key.shadow.radius = 2.5;
  stage.add(key.target);
  rim.position.set(2, 1, -2);
  stage.add(key, rim);
  const actors = roster.map((op, i) => {
    const root = new T.Group(),
      body = new T.Group();
    stage.add(root);
    root.add(body);
    const animate = createActor(root, i, body, true);
    let slot;
    const props = [];
    function equip(next) {
      if (next === slot) return;
      const art = next ? op.secondary.art : op.art;
      if (!props[next]) {
        const prop = weaponProp(art);
        if (art === "vss") scoutPreview(prop);
        prop.traverse((o) => {
          if (o.isMesh) o.castShadow = o.receiveShadow = true;
        });
        props[next] = prop;
      }
      const prop = props[next];
      props[slot]?.removeFromParent();
      body.add(prop);
      animate.equip(viewAssets(art).rig, prop);
      slot = next;
    }
    equip(0);
    return { root, animate, equip };
  });
  // Portraits come from the same posed models and materials as the lobby.
  // Render them once before revealing the menu, with a narrow portrait lens.
  const photo = new T.PerspectiveCamera(19, 1, 0.05, 8);
  photo.position.set(0, 1.641, 1.74);
  // Use the same linear and display targets as their respective draws.
  await prepareGraphics(
    renderer,
    [
      [world, location, bg],
      [stage, photo, null],
      [hands, view, bg],
    ],
    progress,
  );
  progress("Drawing sector", 93);
  renderer.setRenderTarget(bg);
  renderer.clear();
  renderer.render(world, location);
  renderer.setRenderTarget(null);
  await finishCapture(renderer);
  progress("Preparing operators", 95);
  actors.forEach(({ root, animate }, id) => {
    actors.forEach((item, i) => (item.root.visible = i === id));
    // Light and frame the eye opening separately from the animated full-body pose.
    root.rotation.y = [0.24, 0.1, 0.17, 0.14][id];
    photo.position.y = [1.61, 1.59, 1.61, 1.59][id];
    photo.position.z = 1.53;
    key.intensity = id === 1 || id === 3 ? 5.3 : 3.8;
    animate(0);
    rim.color.set(roster[id].accent);
    renderer.clear();
    renderer.render(stage, photo);
    const portrait = document.createElement("canvas");
    portrait.width = portrait.height = 192;
    portrait.setAttribute("aria-hidden", "true");
    portrait.getContext("2d").drawImage(renderer.domElement, 0, 0, 192, 192);
    $("operator").children[id].prepend(portrait);
  });
  key.intensity = 3.35;
  let lookX = 0,
    lookY = 0,
    px = 0,
    py = 0;
  $("start").addEventListener("pointermove", (e) => {
    px = e.clientX / innerWidth - 0.5;
    py = e.clientY / innerHeight - 0.5;
  });
  let selected = -1,
    turn = 0;
  const streamDetail = operatorDetail(renderer, actors, $("start"));
  return (id, dt, time, centered = false) => {
    streamDetail(id);
    if (id !== selected) {
      selected = id;
      turn = 0.26;
      rim.color.set(0xa6dbff);
      const scout = roster[id].art === "vss";
      edge.intensity = scout ? 3.2 : 6;
      stage.environmentIntensity = scout ? 0.4 : 0.29;
      actors.forEach(({ root }, i) => (root.visible = i === id));
    }
    turn *= Math.exp(-dt * 8);
    lookX = T.MathUtils.damp(lookX, px, 5, dt);
    lookY = T.MathUtils.damp(lookY, py, 5, dt);
    const { root, animate, equip } = actors[id];
    equip(lobbySlot(centered));
    root.rotation.y =
      [0.12, 0.23, 0.08, 0.16][id] +
      lookX * 0.18 +
      turn +
      0.036 * Math.sin(time * 0.72);
    animate(dt);
    lens.aspect = innerWidth / innerHeight;
    // Keep the muzzle inside the gap between the setup column and roster.
    const distance = Math.max(2.8, (centered ? 4.93 : 3.86) / lens.aspect);
    lens.position.set(lookX * 0.056, 1.374 - lookY * 0.025, distance);
    lens.updateProjectionMatrix();
    lens.projectionMatrix.elements[8] = centered
      ? innerWidth >= 900
        ? -0.065
        : 0
      : innerWidth < 980
        ? -0.52
        : -0.43;
    renderer.clear();
    renderer.render(stage, lens);
  };
}
