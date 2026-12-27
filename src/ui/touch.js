import { setupWebApp } from "./web-app.js";
import { gamePoint, viewport } from "./viewport.js";

// A touchscreen laptop with a primary mouse should still start with desktop
// graphics. Deploying with a finger also enables the overlay on hybrids.
export function phoneInput() {
  return (
    matchMedia("(pointer: coarse)").matches ||
    (navigator.maxTouchPoints > 0 && !matchMedia("(any-pointer: fine)").matches)
  );
}

// Solo uses the analog axes. The network protocol and replays also need the
// eight-way movement buttons, just as on a controller.
export function stickInput(dx, dy, radius) {
  const x = dx / radius,
    z = -dy / radius;
  const length = Math.hypot(x, z);
  const gain = length < 0.12 ? 0 : Math.min(1, (length - 0.12) / 0.88) / length;
  const threshold = Math.max(Math.abs(x), Math.abs(z)) * Math.tan(Math.PI / 8);
  return {
    x: x * gain,
    z: z * gain,
    KeyW: !!gain && z > threshold,
    KeyS: !!gain && -z > threshold,
    KeyD: !!gain && x > threshold,
    KeyA: !!gain && -x > threshold,
    ShiftLeft: z > 1.16 && z > Math.abs(x),
  };
}

// The device axes stay in their natural orientation as the screen rotates.
// Convert degrees/second to the same radians as the sight's drag input.
export function gyroDelta({ beta, gamma }, angle, dt) {
  const a = (angle * Math.PI) / 180;
  const k = (Math.PI / 180) * Math.min(0.05, Math.max(0, dt));
  const stable = (v) => (Math.abs(v) > 0.35 && Number.isFinite(v) ? v * k : 0);
  return [
    -stable(beta * Math.sin(a) + gamma * Math.cos(a)),
    -stable(beta * Math.cos(a) - gamma * Math.sin(a)),
  ];
}

const icons = {
  pause: ["Pause", "M8 5v14m8-14v14"],
  kit: ["Field kit", "M3 8h18v12H3zM8 8V5h8v3M3 12h18M8 11v3m8-3v3"],
  aim: [
    "Aim",
    "M12 4a8 8 0 1 1 0 16 8 8 0 1 1 0-16M12 1v6m0 10v6M1 12h6m10 0h6M12 12h.01",
  ],
  fire: [
    "Fire",
    "m4 15 10-10 5 5L9 20zm10-10q3-3 7-2 1 4-2 7M3 18l3 3m1-9 5 5",
  ],
  reload: ["Reload", "M19.5 10A8 8 0 1 0 19 16M20 5v6h-6M12 9v6"],
  jump: [
    "Jump or vault",
    "M13 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M3 10l5-2 6 1 5-6M12 9l-2 5 6 1 3 4m-9-5-2 5-5 2",
  ],
  stance: [
    "Crouch, slide or hold for prone",
    "M17 5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0M13 9l-5 6h7l-2 5h4M8 15l-4 5h5m2-9 4 1 5-2",
  ],
  left: ["Lean left", "m10 6-6 6 6 6M4 12h11l5 8"],
  right: ["Lean right", "m14 6 6 6-6 6m6-6H9l-5 8"],
};

export function touchControls(input, primary) {
  const $ = (id) => document.getElementById(id);
  const root = document.createElement("div");
  root.id = "touchPad";
  root.hidden = true;
  root.innerHTML = `
    <div id="moveRing"><svg viewBox="0 0 24 24"><path d="m5 17 7-6 7 6M5 10l7-6 7 6"/></svg><i></i></div>
    ${Object.entries(icons)
      .map(
        ([id, [label, path]]) =>
          `<button data-action="${id}" type="button" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`,
      )
      .join("")}
    <button data-action="map" aria-label="Map and scores"></button>
    <button data-action="swap" aria-label="Swap weapon or hold to inspect"></button>
    <button data-action="restart">Redeploy</button>`;
  $("inGame").append(root);
  const ring = $("moveRing");
  const button = (id) => root.querySelector('[data-action="' + id + '"]');
  const held = new Set(),
    pointers = new Map();
  let active = false,
    enabled = primary,
    tapped = false,
    dead = false,
    board = false;
  let walking = false;
  let previousMotion = 0;
  const gyro = $("gyroAim");
  function motion(e) {
    const dt = (e.timeStamp - previousMotion) / 1000;
    previousMotion = e.timeStamp;
    if (!active || !held.has("aim") || !e.rotationRate || dt <= 0 || dt > 0.25)
      return;
    const [dx, dy] = gyroDelta(
      e.rotationRate,
      (screen.orientation?.angle ?? window.orientation ?? 0) + (viewport.turned ? 90 : 0),
      dt,
    );
    if (dx || dy) input.look(dx, dy, "touch");
  }
  if (!isSecureContext || !window.DeviceMotionEvent) {
    gyro.disabled = true;
    $("gyroInfo").textContent = isSecureContext
      ? "Motion input unavailable"
      : "Gyro requires HTTPS";
  }
  gyro.onchange = async () => {
    $("gyroInfo").textContent = "";
    if (!gyro.checked)
      return window.removeEventListener("devicemotion", motion);
    try {
      if (
        DeviceMotionEvent.requestPermission &&
        (await DeviceMotionEvent.requestPermission()) !== "granted"
      )
        throw Error();
      if (gyro.checked) window.addEventListener("devicemotion", motion);
    } catch {
      gyro.checked = false;
      $("gyroInfo").textContent = "Motion access denied. Drag to aim.";
    }
  };

  if (primary) setupWebApp();
  // A hybrid can resume with a mouse after a touch deployment, or join
  // from the private-room panel without ever pressing the solo button.
  $("start").addEventListener("pointerdown", (e) => {
    tapped = e.pointerType === "touch";
  });
  function press(key, down) {
    if (held.has(key) === down) return;
    if (down) held.add(key);
    else held.delete(key);
    if (key === "aim" || key === "fire") input.trigger(key, down);
    else input.key(key, down);
  }
  function tap(code) {
    press(code, true);
    press(code, false);
  }
  function clearLean() {
    press("KeyQ", false);
    press("KeyE", false);
  }
  function mark() {
    for (const [id, code] of [
      ["aim", "aim"],
      ["left", "KeyQ"],
      ["right", "KeyE"],
      ["stance", "KeyC"],
    ])
      button(id).setAttribute("aria-pressed", String(held.has(code)));
    root.classList.toggle("aiming", held.has("aim"));
  }
  function walk(x, z, radius) {
    const stick = stickInput(x, z, radius);
    for (const code of ["KeyA", "KeyD", "KeyS", "KeyW", "ShiftLeft"])
      press(code, stick[code]);
    input.move(stick.x, stick.z);
    ring.lastElementChild.style.transform =
      "translate(" + stick.x * radius + "px," + -stick.z * radius + "px)";
    ring.classList.toggle("sprinting", stick.ShiftLeft);
  }
  function reset() {
    for (const p of pointers.values()) clearTimeout(p.timer);
    pointers.clear();
    walking = false;
    for (const code of held) press(code, false);
    input.move(0, 0);
    for (const b of root.querySelectorAll(".down")) b.classList.remove("down");
    ring.removeAttribute("style");
    ring.lastElementChild.removeAttribute("style");
    ring.classList.remove("sprinting");
    root.classList.remove("board");
    board = false;
    mark();
  }
  function show(value) {
    if (active === value) return;
    if (!value) reset();
    active = value;
    document.documentElement.classList.toggle("touchMatch", active);
    root.hidden = !value;
    $("inGame").classList.toggle("touchHUD", value);
  }
  function down(e) {
    if (!active || e.button !== 0) return;
    let role = e.target.closest("button")?.dataset.action;
    e.preventDefault();
    if (board) {
      reset();
      return;
    }
    if (dead && role !== "pause" && role !== "map") return;
    if (role === "restart") return tap("Enter");
    // A second finger can always turn, even over the left thumb's zone
    // or a button that is already held. Capture on the whole surface so a
    // sweep stays continuous across controls, including ones that hide.
    const { x, y } = gamePoint(e);
    role ??= !walking && x < viewport.width * 0.42 ? "move" : "look";
    for (const p of pointers.values()) if (p.role === role) role = "look";
    root.setPointerCapture(e.pointerId);
    const p = { role, x, y, button: button(role) };
    pointers.set(e.pointerId, p);
    p.button?.classList.add("down");
    if (role === "move") {
      walking = true;
      ring.style.left = p.x + "px";
      ring.style.top = p.y + "px";
      ring.style.bottom = "auto";
      p.radius = ring.offsetWidth * 0.39;
      walk(0, 0, p.radius);
    } else if (role === "fire") press("fire", true);
    else if (role === "aim") {
      press("aim", !held.has("aim"));
      clearLean();
    } else if (role === "swap" || role === "stance") {
      p.timer = setTimeout(() => {
        p.long = true;
        if (role === "stance") {
          press("KeyC", false);
          tap("KeyZ");
          mark();
        } else tap("KeyI");
      }, 420);
    }
    mark();
  }
  function move(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const { x, y } = gamePoint(e);
    const dx = x - p.x, dy = y - p.y;
    if (p.role === "move") return walk(dx, dy, p.radius);
    if (p.role !== "look" && p.role !== "fire" && p.role !== "aim") {
      // Discriminate a tap from a pan by total travel from pointerdown.
      // Keep every pixel of the initial drag and never fire its tap on up.
      if (dx * dx + dy * dy < 36) return;
      clearTimeout(p.timer);
      p.button?.classList.remove("down");
      p.role = "look";
    }
    // Pointer coordinates are CSS pixels regardless of screen density.
    const k = 2.6 / Math.max(300, Math.min(viewport.width, viewport.height));
    input.look(dx * k, dy * k, "touch");
    p.x = x;
    p.y = y;
  }
  function activate(role) {
    if (role === "pause") input.pause();
    else if (role === "kit") input.openKit();
    else if (role === "map") {
      reset();
      board = true;
      root.classList.add("board");
      press("Tab", true);
    } else if (role === "left" || role === "right") {
      const code = role === "left" ? "KeyQ" : "KeyE";
      const next = !held.has(code);
      clearLean();
      press(code, next);
    } else if (role === "reload") tap("KeyR");
    else if (role === "jump") {
      press("KeyC", false);
      tap("Space");
    } else if (role === "swap") {
      press("fire", false);
      input.swap();
    } else if (role === "stance") press("KeyC", !held.has("KeyC"));
  }
  function release(e) {
    const p = pointers.get(e.pointerId);
    if (!p || (e.type === "lostpointercapture" && e.target !== root)) return;
    // Fast flicks can end between two sampled moves.
    if (e.type === "pointerup" && p.role !== "move") move(e);
    pointers.delete(e.pointerId);
    clearTimeout(p.timer);
    p.button?.classList.remove("down");
    if (p.role === "move") {
      walking = false;
      walk(0, 0, 1);
      ring.removeAttribute("style");
    } else if (p.role === "fire") press("fire", false);
    else if (e.type === "pointerup" && !p.long) activate(p.role);
    mark();
  }
  root.addEventListener("pointerdown", down);
  root.addEventListener("pointermove", move);
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
    root.addEventListener(event, release);
  // Use pointerup for taps, even if a different thumb is still touching.
  // Suppress Safari's compatibility click through a newly opened menu.
  const cancel = (e) => { if (e.cancelable) e.preventDefault(); };
  root.addEventListener("touchmove", cancel, { passive: false });
  root.addEventListener("touchend", cancel, { passive: false });
  window.addEventListener("resize", () => {
    if (active) reset();
  });
  return {
    deploy() {
      enabled = primary || tapped;
      show(enabled);
      return enabled;
    },
    hide: () => show(false),
    restore: () => show(enabled),
    get enabled() {
      return enabled;
    },
    get walking() {
      return walking;
    },
    update(respawn, empty, restart) {
      if (!active) return;
      if (dead !== respawn) {
        dead = respawn;
        reset();
        root.classList.toggle("dead", dead);
      }
      if (empty && !root.classList.contains("empty"))
        button("restart").textContent = restart ? "Restart" : "Redeploy";
      root.classList.toggle("empty", empty);
    },
  };
}
