// Switch contacts: delay (ms), centre frequency, decay length (ms), level.
// A bright latch after a muted knock gives selections an upward finish.
const cues = {
  hover: [[0, 1550, 16, 0.054]],
  tick: [[0, 2400, 12, 0.095]],
  select: [
    [0, 620, 32, 0.19],
    [4, 1200, 14, 0.08],
    [23, 2460, 19, 0.15],
  ],
  operator: [
    [0, 320, 57, 0.24],
    [6, 920, 24, 0.13],
    [29, 1390, 20, 0.08],
    [45, 2250, 28, 0.18],
  ],
  open: [
    [0, 430, 49, 0.2],
    [12, 1050, 36, 0.09],
    [34, 2080, 24, 0.14],
  ],
  back: [
    [0, 1800, 19, 0.13],
    [22, 490, 38, 0.17],
  ],
  deploy: [
    [0, 1700, 22, 0.21],
    [11, 610, 36, 0.19],
    [43, 330, 88, 0.35],
    [46, 2450, 35, 0.18],
    [64, 840, 65, 0.12],
  ],
};

export function renderMenuCue(ctx, name) {
  const sr = ctx.sampleRate,
    layers = cues[name];
  const duration =
    name === "deploy" ? 380 : Math.max(...layers.map(([at, , d]) => at + d));
  const buffer = ctx.createBuffer(1, Math.ceil((duration * sr) / 1000), sr);
  const y = buffer.getChannelData(0);
  // Excite broad, damped resonances with noise instead of playing pitched notes.
  let seed = 7919;
  for (const [at, hz, ms, level] of layers) {
    const start = Math.floor((at * sr) / 1000),
      count = Math.floor((ms * sr) / 1000);
    const w = (2 * Math.PI * hz) / sr,
      alpha = Math.sin(w) / 1.7;
    const a = (2 * Math.cos(w)) / (1 + alpha),
      b = (1 - alpha) / (1 + alpha);
    let x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0;
    for (let i = 0; i < count; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const x = seed / 2147483648 - 1;
      const v = (alpha / (1 + alpha)) * (x - x2) + a * y1 - b * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = v;
      const env = Math.min(1, (i * 4800) / sr) * (1 - i / count) ** 3;
      y[start + i] += level * env * Math.tanh((v / Math.sqrt(alpha)) * 1.7);
    }
  }
  if (name === "deploy") {
    // Sub impact, cabinet knock and a short upper harmonic for small speakers.
    for (let i = Math.round(0.043 * sr); i < y.length; i++) {
      const t = i / sr - 0.043;
      const phase = 2 * Math.PI * (67 * t + 0.78 * (1 - Math.exp(-64 * t)));
      const hit =
        0.53 * Math.sin(phase) +
        0.24 * Math.sin(2 * phase) * Math.exp(-9 * t) +
        0.14 * Math.sin(2 * Math.PI * 224 * t) * Math.exp(-36 * t);
      y[i] += Math.min(1, t * 620) * Math.exp(-17 * t) * hit;
      y[i] = 0.88 * Math.tanh(y[i]);
    }
  }
  return buffer;
}

export function buttonCue(button) {
  if (button.disabled || button.getAttribute("aria-disabled") === "true")
    return;
  if (button.closest("#operator, #partyOperators")) return "operator";
  if (
    button.matches("#return,#leaveRoom,#workClose") ||
    button.textContent === "Return to room"
  )
    return "back";
  if (button.matches("#play,#launch,#joinRoom")) return "deploy";
  if (
    button.matches(
      "#soloTab,#privateLobby,#editTab,#editAgain,#options,#hostMode,#joinMode",
    )
  )
    return "open";
  return "select";
}

export function menuSound(getContext) {
  const cache = new Map();
  let last = -Infinity;
  function play(name) {
    if (!name || document.hidden) return;
    const level = document.getElementById("menuVolume").valueAsNumber / 100;
    if (!level) return;
    const { ctx, master } = getContext();
    if (!ctx || ctx.currentTime - last < 0.018) return;
    // Hover must never suppress an immediate confirmation click.
    if (name !== "hover") last = ctx.currentTime;
    if (!cache.has(name)) cache.set(name, renderMenuCue(ctx, name));
    const source = ctx.createBufferSource(),
      gain = ctx.createGain();
    source.buffer = cache.get(name);
    source.playbackRate.value = 0.98 + 0.04 * Math.random();
    gain.gain.value = level;
    source.connect(gain).connect(master);
    source.start();
  }
  let lastHover = -Infinity;
  document.addEventListener("pointerover", (event) => {
    if (
      event.pointerType !== "mouse" ||
      event.buttons ||
      document.pointerLockElement
    )
      return;
    const control = event.target.closest?.(
      "button, select, input[type=checkbox], input[type=range]",
    );
    if (
      !control ||
      control.matches(':disabled,[aria-disabled="true"]') ||
      control.contains(event.relatedTarget) ||
      event.timeStamp - lastHover < 85
    )
      return;
    lastHover = event.timeStamp;
    play("hover");
  });
  document.addEventListener(
    "click",
    (event) => {
      const b = event.target.closest?.("button");
      if (b) play(buttonCue(b));
    },
    true,
  );
  document.addEventListener("change", (event) => {
    if (event.target.matches("select,input[type=checkbox]")) play("select");
  });
  let lastTick = -Infinity;
  document.addEventListener("input", (event) => {
    if (
      !event.target.matches("input[type=range]") ||
      performance.now() - lastTick < 70
    )
      return;
    lastTick = performance.now();
    play("tick");
  });
  document.addEventListener("cancel", () => play("back"), true);
}
