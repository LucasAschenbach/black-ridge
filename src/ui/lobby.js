import { roster } from "../game/loadouts.js";
export { roster, kits } from "../game/loadouts.js";
import * as T from "three";
import { prepareGraphics, finishCapture } from "../render/rendering.js";
import {
  createActor,
  lobbyOperatorMaps,
  operatorSuit,
  viewAssets,
  weaponProp,
} from "../assets.js";

import { difficulty } from "../../multiplayer/rules.js";
export { difficulty };
const $ = (id) => document.getElementById(id);
export const clockText = (t) =>
  [Math.floor(t / 60), Math.floor(t % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export function kitSummary(op) {
  return `<b>1 &nbsp;${op.weapon}</b> ${op.profile.pellets > 1 ? "Shotgun" : op.mode} <em></em> <b>2 &nbsp;${op.secondary.weapon}</b> ${op.secondary.mode} <em></em> ${op.hp} HP <em></em> ${Math.round(op.pace * 100)}% speed`;
}
export function lobby(labRun = null) {
  const options = { operator: 0, difficulty: 1, size: 8, limit: 0, mode: 0 };
  const multiplayer =
    import.meta.env.DEV &&
    ["127.0.0.1", "localhost"].includes(location.hostname);
  const fields = {
    mode: multiplayer ? [0, 1, 2] : [0, 1],
    operator: roster.map((_, i) => i),
    difficulty: [0, 1, 2],
    size: [4, 6, 8],
    limit: [0, 120, 300],
  };
  const rows = [
    [
      "mode",
      "Mode",
      ["Elimination", "Hardpoint", "Local 4v4"].slice(0, fields.mode.length),
    ],
    ["difficulty", "Difficulty", difficulty.map((d) => d.label)],
    ["size", "Hostiles", ["4", "6", "8"]],
    ["limit", "Time limit", ["None", "2 min", "5 min"]],
  ];
  for (const [id, label, values] of rows) {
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
    $("start").querySelector("h1").textContent = options.mode
      ? "Hardpoint"
      : "Elimination";
    $("kicker").textContent = options.mode
      ? "Sector 07 / 4v4 · 5 min · 150 points"
      : "Sector 07 / Solo operation";
    for (const id of ["size", "limit"])
      $(id).parentElement.style.display = options.mode ? "none" : "";
    $("difficulty").parentElement.style.display =
      options.mode === 2 ? "none" : "";
    $("objectiveHelp").hidden = !options.mode;
    $("objectiveHelp").textContent =
      options.mode === 2
        ? "Join the local Hardpoint server. Players take opposite sides and bots fill open seats. The match keeps running while you pause."
        : "Hold the marked zone to score every second. Both teams inside stops scoring. The zone moves every minute.";
    const op = roster[options.operator];
    document.documentElement.style.setProperty("--accent", op.accent);
    for (const [id, list] of Object.entries(fields))
      Array.from($(id).children).forEach((b, i) =>
        b.setAttribute("aria-pressed", String(list[i] === options[id])),
      );
    $("identity").textContent = op.name;
    $("specialty").textContent = op.specialty;
    $("spec").textContent = "0" + (options.operator + 1) + "   /   " + op.role;
    $("kit").innerHTML = kitSummary(op);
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
   void main(){vec3 c=textureLod(level,p,2.6).rgb;float l=dot(c,vec3(.24,.64,.12));
    c=mix(c,vec3(.39,.61,.75)*l,.72)*.68+vec3(.006,.013,.02);
    c+=vec3(.20,.28,.31)*exp(-6.*length(p-vec2(.72,.66)));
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
  stage.environmentIntensity = 0.42;
  stage.add(new T.HemisphereLight(0xe0f3ff, 0x6d5a4f, 1.05));
  const key = new T.DirectionalLight(0xffe6c8, 3.1),
    rim = new T.DirectionalLight(0xffce83, 6);
  key.target.position.set(0, 1.34, 0.08);
  key.position.set(-2.2, 3.73, 2.67);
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
    const prop = weaponProp(op.art);
    prop.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    body.add(prop);
    animate.equip(viewAssets(op.art).rig, prop);
    return { root, animate };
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
  key.intensity = 3.1;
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
      rim.color.set(roster[id].accent);
      actors.forEach(({ root }, i) => (root.visible = i === id));
    }
    turn *= Math.exp(-dt * 8);
    lookX = T.MathUtils.damp(lookX, px, 5, dt);
    lookY = T.MathUtils.damp(lookY, py, 5, dt);
    const { root, animate } = actors[id];
    root.rotation.y =
      [0.12, 0.23, 0.08, 0.16][id] +
      lookX * 0.18 +
      turn +
      0.036 * Math.sin(time * 0.72);
    animate(dt);
    lens.aspect = innerWidth / innerHeight;
    lens.position.set(lookX * 0.056, 1.357 - lookY * 0.025, 2.84);
    lens.updateProjectionMatrix();
    lens.projectionMatrix.elements[8] =
      centered && innerWidth >= 900 ? -0.13 : innerWidth < 980 ? -0.57 : -0.42;
    renderer.clear();
    renderer.render(stage, lens);
  };
}
