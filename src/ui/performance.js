// Displayed intervals and submission time measure different things. A
// scheduled 30 FPS frame should read 33 ms even if it took 3 ms to submit.
const plotWindow = 3000;
const averageWindow = 1000;

export function performanceOverlay({ info, domElement }, panel, setting) {
  const field = (id) => panel.querySelector("#frame" + id);
  const rate = field("Rate"),
    times = field("Times");
  const submit = field("Submit"),
    device = field("GPU");
  const calls = field("Calls"),
    triangles = field("Triangles");
  const output = field("Output"),
    world = field("Scale");
  const graph = field("History");
  const intervals = new Float32Array(768);
  const recent = [];
  let override, last, refreshed, autoReset, started, plot;
  let next, count, elapsed, draws;
  function reset() {
    panel.hidden = true;
    last = undefined;
    next = count = elapsed = draws = 0;
  }
  function enabled(range) {
    return (
      override ?? (setting.value === "auto" ? range : setting.value === "on")
    );
  }
  function configure() {
    override = undefined;
    reset();
  }

  // Time runs right to left into the past. Keep fixed 16.7 and 33.3 ms
  // grid lines instead of rescaling the graph around every missed frame.
  function refresh(gpu, scale) {
    plot ??= graph.getContext("2d");
    const { width, height } = graph;
    plot.clearRect(0, 0, width, height);
    plot.fillStyle = "#79828c85";
    for (const y of [height / 3, (2 * height) / 3])
      plot.fillRect(0, y, width, 1);
    recent.length = 0;
    let age = 0,
      sum = 0,
      peak = 0;
    for (let i = 1; i <= count && age < plotWindow; i++) {
      const dt = intervals[(next - i + intervals.length) % intervals.length];
      if (age < averageWindow) {
        recent.push(dt);
        sum += dt;
      }
      peak = Math.max(peak, dt);
      const right = Math.round(width * (1 - age / plotWindow));
      age += dt;
      const left = Math.round(width * (1 - age / plotWindow));
      const h = Math.round(height * Math.min(dt / 50, 1));
      const w = Math.max(1, right - left);
      plot.fillStyle = dt > 41 ? "#ff81787a" : "#71cfff52";
      plot.fillRect(left, height - h, w, h);
      plot.fillStyle = dt > 41 ? "#ff8178" : "#71cfff";
      plot.fillRect(left, height - h, w, 2);
    }
    const ms = sum / recent.length;
    recent.sort((a, b) => a - b);
    const tail = recent[Math.ceil(recent.length * 0.95) - 1];
    rate.textContent = Math.round(1000 / ms) + " FPS";
    times.textContent = ms.toFixed(1) + " ms  P95 " + tail.toFixed(1) + " ms";
    submit.textContent = "Submit " + (elapsed / draws).toFixed(1) + " ms";
    device.textContent =
      gpu == null
        ? "Peak " + peak.toFixed(1) + " ms"
        : "GPU " + gpu.toFixed(1) + " ms";
    const n = info.render.triangles;
    calls.textContent = info.render.calls + " draws";
    triangles.textContent =
      (n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : Math.round(n / 1e3) + "K") +
      " tris";
    output.textContent = domElement.width + "×" + domElement.height;
    world.textContent =
      scale === 0.5
        ? "Periphery 50%"
        : "World " + Math.round(100 * scale) + "%";
    panel.hidden = false;
  }

  configure();
  setting.addEventListener("input", configure);
  document.addEventListener("visibilitychange", reset);
  return {
    configure,
    reset,
    toggle(range) {
      override = !enabled(range);
      reset();
    },
    begin(range) {
      if (!enabled(range) || document.hidden) return false;
      // Preserve counters across shadow, lens, reflection and post passes.
      autoReset = info.autoReset;
      info.autoReset = false;
      info.reset();
      started = performance.now();
      return true;
    },
    end(now, scale, gpu) {
      info.autoReset = autoReset;
      if (last == null) {
        refreshed = last = now;
        return;
      }
      if (now <= last) return;
      intervals[next] = now - last;
      next = (next + 1) % intervals.length;
      count = Math.min(count + 1, intervals.length);
      last = now;
      elapsed += performance.now() - started;
      draws++;
      if (now - refreshed < 250) return;
      refresh(gpu, scale);
      elapsed = draws = 0;
      refreshed = now;
    },
  };
}
