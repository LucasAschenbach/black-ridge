// Cap both axes so rotating a phone never turns the device's long edge into
// a 2K canvas. HUD controls are independent of this backing-store ratio.
export function mobileRatio(width, height, dpr) {
  return Math.min(dpr, 1280 / Math.max(width, height), 600 / Math.min(width, height));
}

// Only the light integral runs at this size. Explicitly choosing a large
// output must not turn a phone's ray march into a full desktop pass.
export function mobileAirScale(width, height, worldScale, scope = false) {
  const budget = scope ? 128 * 128 : 320 * 160;
  return Math.min(worldScale / 4, Math.sqrt(budget / (width * height)));
}

// Adaptive changes the world and atmosphere only. The output, the first-person
// model, scope and UI retain their resolution.
export function worldScale(width, height, adaptive) {
  const area = width * height;
  if (!adaptive || area <= 2600000) return 1;
  return Math.max(0.625, Math.sqrt(1760000 / area));
}

// A short GPU query occasionally measures both the reflection and the main
// pass. Only read an available result. Some drivers include queuing here,
// so only *displayed* missed frames can trigger a reduction.
export function resolutionBudget(renderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  let gpuTime, profileFrames = 0;
  let query,
    recording = false,
    frames = 0,
    previous = 0;
  let scale = 1,
    floor = 1,
    failedAt = Infinity,
    cooldown = 0;
  let elapsed = 0,
    budget = 0,
    slow = 0,
    samples = [];
  let enabled = false, portable = false,
    warmup = 0;

  function clear() {
    elapsed = budget = slow = 0;
    samples.length = 0;
    if (query) gl.deleteQuery(query);
    query = null;
    gpuTime = undefined;
    profileFrames = 0;
  }

  function readTimer(adjusting) {
    if (!query || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
    gpuTime = !gl.getParameter(ext.GPU_DISJOINT_EXT) && ms > 0 ? ms : undefined;
    if (adjusting && gpuTime < 100) samples.push(gpuTime);
    gl.deleteQuery(query);
    query = null;
  }

  function startTimer() {
    if (query || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return;
    query = gl.createQuery();
    if (query) {
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      recording = true;
    }
  }

  function consider(dt, limit) {
    elapsed += dt;
    cooldown -= dt;
    budget++;
    // A scheduled 30 FPS frame is on time at 33 ms.
    if (dt > (limit === 30 ? 0.041 : 0.0205)) slow++;
    if (++frames % 13 === 0 && ext) readTimer(true);
    if (elapsed < 1.5) return;
    const gpu =
      samples.length >= 3
        ? samples.sort((a, b) => a - b)[samples.length >> 1]
        : null;
    // A few isolated long frames (asset upload, shotgun, browser GC) do
    // not constitute sustained pressure. Leave a stable quality ceiling
    // for the next half minute if a higher setting did not work.
    if (
      slow >= Math.max(5, budget * 0.09) &&
      (gpu === null || gpu > 12.5) &&
      scale > floor
    ) {
      failedAt = scale;
      scale = Math.max(floor, scale * 0.9);
      cooldown = 6;
      clear();
    } else if (elapsed >= (gpu === null ? 7.5 : 3.5)) {
      if (
        cooldown <= 0 &&
        slow <= budget * 0.012 &&
        (gpu === null || gpu < 11.8) &&
        scale < 1
      ) {
        const next = scale > 0.87 ? 1 : scale / 0.9;
        if (next < failedAt - 0.002 || cooldown <= -24) {
          scale = next;
          cooldown = 3;
          failedAt = Infinity;
        }
      }
      clear();
    }
  }

  return {
    begin(adaptive, playing, dt, limit = 0, mobile = false, profile = false) {
      const { width, height } = renderer.domElement;
      const area = width * height;
      if (previous !== area || enabled !== adaptive || portable !== mobile) {
        clear();
        scale = worldScale(width, height, adaptive);
        floor = Math.min(1, Math.max(0.625,
          mobile ? 360 / Math.min(width, height) : Math.sqrt(1480000 / area)));
        portable = mobile;
        enabled = adaptive;
        // Let the first-use pipelines and HUD finish before measuring.
        warmup = 1.5;
        previous = area;
        failedAt = Infinity;
        cooldown = 0;
        frames = 0;
      }
      // Menus, respawns and the optical pass have different costs. Avoid
      // changing levels while the lens or workbench is moving into place.
      if (!enabled || !playing || floor === 1 || !(dt > 0 && dt <= 0.25)) {
        // Fixed resolution and scopes can use the same GPU timer for
        // diagnostics. Never feed their samples to the adaptive controller.
        if (elapsed || (query && !profileFrames) || (!profile && profileFrames)) clear();
        if (profile && ext && profileFrames++ % 13 === 0) {
          readTimer(false);
          startTimer();
        }
        return scale;
      }
      if (profileFrames) clear();
      // Repeated 65–100 ms frames need the most help. Count each miss
      // once, but cap the time credited to a single browser stall.
      dt = Math.min(dt, 0.05);
      if (warmup > 0) {
        warmup -= dt;
        return scale;
      }
      consider(dt, limit);
      if (ext && frames % 13 === 0) startTimer();
      return scale;
    },
    end() {
      if (recording) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        recording = false;
      }
      return gpuTime;
    },
  };
}
