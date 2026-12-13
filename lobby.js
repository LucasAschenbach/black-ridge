import { roster } from "./loadouts.js";
export { roster, kits } from "./loadouts.js";
import { fitPortrait } from "./pose.js";
import * as T from "three";
import { createActor, viewAssets } from "./assets.js";

import { difficulty } from "./multiplayer/rules.js";
export { difficulty };
const $ = (id) => document.getElementById(id);
export const clockText = (t) =>
  [Math.floor(t / 60), Math.floor(t % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export function lobby() {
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
    $("kit").innerHTML =
      `<b>1 &nbsp;${op.weapon}</b> ${op.profile.pellets > 1 ? "Shotgun" : op.mode} <em></em> <b>2 &nbsp;${op.secondary.weapon}</b> ${op.secondary.mode} <em></em> ${op.hp} HP <em></em> ${Math.round(op.pace * 100)}% speed`;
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
  refresh();
  return options;
}

// Capture the level once and use mip levels for an out-of-focus backdrop.
export function showcase(renderer, world, camera) {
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
  renderer.setRenderTarget(bg);
  renderer.clear();
  renderer.render(world, location);
  renderer.setRenderTarget(null);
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
  key.position.set(-3, 4, 2);
  rim.position.set(2, 1, -2);
  stage.add(key, rim);
  const actors = roster.map((op, i) => {
    const root = new T.Group(),
      body = new T.Group();
    stage.add(root);
    root.add(body);
    const animate = createActor(root, i, body, true);
    const prop = viewAssets(op.art)
      .rig.getObjectByName("Gun_" + op.art)
      .clone();
    prop.getObjectByName("MuzzleSocket").clear();
    const rig = viewAssets(op.art).rig;
    const align = fitPortrait(root, body, rig, prop, i);
    body.add(prop);
    return { root, animate, align };
  });
  // Portraits come from the same posed models and materials as the lobby.
  // Render them once before revealing the menu, with a narrow portrait lens.
  const photo = new T.PerspectiveCamera(19, 1, 0.05, 8);
  photo.position.set(0, 1.6, 1.62);
  actors.forEach(({ root, animate, align }, id) => {
    actors.forEach((item, i) => (item.root.visible = i === id));
    root.rotation.y = [0.34, -0.42, 0.22, -0.26][id];
    animate(0);
    align();
    rim.color.set(roster[id].accent);
    renderer.clear();
    renderer.render(stage, photo);
    const portrait = document.createElement("canvas");
    portrait.width = portrait.height = 192;
    portrait.setAttribute("aria-hidden", "true");
    portrait.getContext("2d").drawImage(renderer.domElement, 0, 0, 192, 192);
    $("operator").children[id].prepend(portrait);
  });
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
  return (id, dt, time, centered = false) => {
    if (id !== selected) {
      selected = id;
      turn = 0.26;
      rim.color.set(roster[id].accent);
      actors.forEach(({ root }, i) => (root.visible = i === id));
    }
    turn *= Math.exp(-dt * 8);
    lookX = T.MathUtils.damp(lookX, px, 5, dt);
    lookY = T.MathUtils.damp(lookY, py, 5, dt);
    const { root, animate, align } = actors[id];
    root.rotation.y =
      [0.12, 0.23, 0.08, 0.16][id] +
      lookX * 0.18 +
      turn +
      0.036 * Math.sin(time * 0.72);
    animate(dt);
    align();
    lens.aspect = innerWidth / innerHeight;
    lens.position.set(lookX * 0.056, 1.31 - lookY * 0.025, 2.74);
    lens.updateProjectionMatrix();
    lens.projectionMatrix.elements[8] =
      centered && innerWidth >= 900 ? -0.13 : innerWidth < 980 ? -0.57 : -0.42;
    renderer.clear();
    renderer.render(stage, lens);
  };
}
