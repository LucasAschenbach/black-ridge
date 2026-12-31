import { policy } from "../training/policy.js";
import { buttons } from "../training/interface.js";
import { draw } from "./map.js";
// Replay just what the policy saw. Never send a raw archive to the browser.
export async function inspectClip(el, id, model) {
  el.hidden = false;
  el.textContent = "Reading clip…";
  el.dataset.selected = id;
  el.scrollIntoView({ block: "center" });
  const data = await (await fetch("/api/lab/clip/" + id)).json();
  if (el.dataset.selected !== id) return;
  if (!data.length) {
    el.textContent = "Clip unavailable. Refresh the dataset.";
    return;
  }
  el.innerHTML =
    '<div class="layout"><div><canvas class="trace"></canvas><input type="range" aria-label="Clip sample" value="0" min="0" max="' +
    (data.length - 1) +
    '"></div><div><div class="bar"><h2>Human demonstration</h2><button>Close</button></div><div class="details"></div></div></div>';
  const canvas = el.querySelector("canvas"),
    slider = el.querySelector("input");
  // Dataset clips lack the spatial history required by camera-bin policies.
  const recordedOnly = !!model?.selfplay?.camera_bins;
  let net, previous, feedback;
  const frames = data.map(({ x, y, segment }) => {
    if (previous !== segment) {
      net = model && !recordedOnly ? policy(model) : null;
      feedback = Array(17).fill(0);
      previous = segment;
    }
    const inputs = model?.schema.names.map((_, i) => x[i] ?? 0);
    const output = net?.logits(
      model?.selfplay ? [...inputs, ...feedback] : inputs,
    );
    if (output && model?.selfplay) {
      feedback = y.map((v, i) => (i < 2 ? v * 20 : v));
      for (const j of [2, 4, 6, 13]) {
        const a = output[j],
          b = output[j + 1];
        output[j] = a - Math.log1p(Math.exp(b));
        output[j + 1] = b - Math.log1p(Math.exp(a));
      }
    }
    const yaw = Math.atan2(x[2], x[3]);
    const a = {
      x: x[0] * 32,
      z: x[1] * 24,
      yaw: yaw + Math.PI,
      idx: 0,
      life: segment,
      hp: x[8] * 100,
      obs: { x, visible: [] },
    };
    const actors = [a];
    if (x[25]) {
      const angle = yaw + x[26];
      actors.push({
        x: a.x - Math.sin(angle) * x[28] * 32,
        z: a.z - Math.cos(angle) * x[28] * 32,
        hp: 1,
        idx: 1,
        team: 1,
        yaw: 0,
        life: segment,
      });
    }
    return { actors, game: { tdm: true }, output };
  });
  function update() {
    const i = +slider.value,
      f = frames[i],
      { x, y, segment } = data[i];
    draw(canvas, frames, i, 0, { rays: true, paths: false, select() {} });
    const held = (keys) =>
      buttons.filter((_, j) => keys[j + 2]).join(" · ") || "Idle";
    const turn = (a) =>
      a
        .slice(0, 2)
        .map((v) => ((v * 180) / Math.PI).toFixed(1) + "°")
        .join(" / ");
    const predicted = f.output?.map((v, j) => (j < 2 ? v / 20 : v > 0));
    el.querySelector(".details").innerHTML =
      "<p>Sample " +
      (i + 1) +
      " / " +
      frames.length +
      " · Sequence " +
      segment +
      "</p><small>Recorded controls</small><p>" +
      held(y) +
      "<br>Yaw / pitch &nbsp; " +
      turn(y) +
      "</p>" +
      (predicted
        ? "<small>Model at 50% threshold</small><p>" +
          held(predicted) +
          "<br>Yaw / pitch &nbsp; " +
          turn(predicted) +
          "</p>"
        : recordedOnly
          ? "<p>Model prediction unavailable. This clip lacks the required spatial history.</p>"
          : "") +
      "<small>Target</small><p>" +
      (x[25] ? "Visible at " + (x[28] * 32).toFixed(1) + " m" : "Out of view") +
      "</p>";
  }
  slider.oninput = update;
  el.querySelector("button").onclick = () => {
    el.hidden = true;
    canvas.onclick = null;
    el.replaceChildren();
  };
  update();
}
