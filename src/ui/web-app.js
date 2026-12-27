import { viewport } from "./viewport.js";

// Some browsers position a slider correctly on the initial tap but reject
// the rest of the gesture as vertical scrolling after a 90° CSS turn.
function sidewaysSliders(settings) {
  settings.addEventListener("pointerdown", (e) => {
    const slider = e.target;
    if (!viewport.turned || e.pointerType !== "touch" ||
        !slider.matches("input[type=range]:enabled")) return;
    e.preventDefault();
    const { top, height } = slider.getBoundingClientRect();
    const initial = slider.value;
    const id = e.pointerId;
    function adjust(event) {
      if (event.pointerId !== id || !viewport.turned) return;
      const before = slider.value;
      const fraction = Math.max(0, Math.min(1, (event.clientY - top) / height));
      const min = Number(slider.min);
      slider.valueAsNumber = min + fraction * (Number(slider.max || 100) - min);
      if (before !== slider.value)
        slider.dispatchEvent(new Event("input", { bubbles: true }));
    }
    function end(event) {
      if (event.pointerId !== id) return;
      slider.removeEventListener("pointermove", adjust);
      slider.removeEventListener("lostpointercapture", end);
      if (initial !== slider.value)
        slider.dispatchEvent(new Event("change", { bubbles: true }));
    }
    slider.setPointerCapture(id);
    slider.addEventListener("pointermove", adjust);
    slider.addEventListener("lostpointercapture", end);
    adjust(e);
  });
}

// Use the first actual Deploy/Ready tap. A room can start from a server
// message later, when the browser's user activation has already expired.
export function setupWebApp() {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const full = $("fullScreen");
  const install = $("installGame");
  const start = $("start");
  sidewaysSliders($("settings"));
  const apple = "standalone" in navigator || /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = matchMedia("(display-mode: standalone)");
  const launched = () => navigator.standalone || standalone.matches ||
    (matchMedia("(display-mode: fullscreen)").matches && !element());
  const element = () => document.fullscreenElement || document.webkitFullscreenElement;
  const standard = document.fullscreenEnabled && root.requestFullscreen;
  const canEnter = standard || (document.webkitFullscreenEnabled && root.webkitRequestFullscreen);
  let automatic = true;
  let prompt;
  let installed = false;

  async function lockLandscape() {
    if ((!element() && !launched()) || !screen.orientation?.lock) return;
    try {
      await screen.orientation.lock("landscape");
    } catch {
      // Some browsers expose lock() but decline it even in an installed
      // app. The CSS landscape layout stays active without an OS lock.
    }
  }
  function displayChanged() {
    refresh();
    lockLandscape();
  }
  function refresh() {
    full.hidden = launched() || (!canEnter && installed);
    install.hidden = launched() || installed;
    if (canEnter) full.setAttribute("aria-pressed", String(!!element()));
    else {
      full.removeAttribute("aria-pressed");
      full.setAttribute("aria-haspopup", "dialog");
    }
  }
  async function add() {
    if (prompt) {
      const request = prompt;
      prompt = null;
      try {
        await request.prompt();
        return;
      } catch {
        // The browser can revoke installation eligibility between taps.
      }
    }
    $("appleSteps").hidden = !apple;
    $("otherSteps").hidden = apple;
    $("installGuide").showModal();
  }
  async function enter(manual) {
    automatic = false;
    try {
      if (standard) await root.requestFullscreen({ navigationUI: "hide" });
      else await root.webkitRequestFullscreen();
    } catch {
      // Deployment must never be blocked by browser policy or a prompt.
      if (manual) await add();
    }
  }
  full.onclick = async () => {
    automatic = false;
    if (!canEnter) return add();
    if (!element()) return enter(true);
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else await document.webkitExitFullscreen();
    } catch {
      refresh();
    }
  };
  install.onclick = add;
  // After a double tap on blank lobby space, Safari can swallow the
  // next button click. Only let controls generate compatibility clicks.
  // Leave taps outside an active text field free to dismiss the keyboard.
  start.addEventListener("touchend", (e) => {
    if (!e.cancelable || document.activeElement?.matches("input,textarea")) return;
    if (!e.target.closest("a,button,input,label,select,summary,textarea,[tabindex],[contenteditable]"))
      e.preventDefault();
  }, { passive: false });
  start.addEventListener("click", (e) => {
    if (!automatic || !canEnter || !e.isTrusted || launched() || element()) return;
    if (e.target.closest('#play, #queueDeploy, #launch:not([aria-pressed="true"])')) enter(false);
  });
  document.addEventListener("fullscreenchange", displayChanged);
  document.addEventListener("webkitfullscreenchange", displayChanged);
  standalone.addEventListener("change", displayChanged);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) lockLandscape();
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    prompt = e;
    install.textContent = "Install Black Ridge";
  });
  window.addEventListener("appinstalled", () => {
    prompt = null;
    installed = true;
    refresh();
  });
  displayChanged();
}
