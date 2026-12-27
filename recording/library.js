import { canRecord, createRecorder } from "./recorder.js";
import { list, remove, download, shouldUpload } from "./storage.js";
import { unpack } from "./codec.js";
import { modes } from "../multiplayer/rules.js";
import "./library.css";

export function library(onChange) {
  const $ = (id) => document.getElementById(id);
  const dialog = $("settings"),
    status = $("recStatus"),
    entries = $("recList");
  const endpoint = import.meta.env.VITE_RECORDING_URL?.replace(/\/$/, "");
  const allowed =
    endpoint &&
    /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(endpoint);
  const key = "ridge.recording.v1";
  const target = allowed ? endpoint : "local";
  const noticeKey = "ridge.replayNotice.v3." + target;
  let prefs = {},
    firstUse = false;
  try {
    const saved = localStorage.getItem(key);
    prefs = JSON.parse(saved) || {};
    // Earlier Keep local choices sometimes only wrote a dismissal flag.
    firstUse =
      saved === null &&
      !localStorage.getItem("ridge.replayNotice.v2." + target);
  } catch {}
  // The phone can join a plain HTTP room on Wi-Fi. Replay IDs and checksums
  // still require the secure browser APIs, even for local-only recordings.
  const supported = canRecord();
  const canUpload = () =>
    supported && allowed && !config.underage && !navigator.globalPrivacyControl;
  const config = {
    enabled: supported && (prefs.enabled ?? true),
    online: !prefs.underage && (prefs.online ?? true),
    underage: prefs.underage === true,
    uploadURL: "",
    ...(import.meta.env.DEV &&
      import.meta.env.MODE === "lab" && { labURL: "/api/lab/replays" }),
  };
  if (
    canUpload() &&
    (firstUse || (prefs.enabled && prefs.uploadURL === endpoint))
  )
    config.uploadURL = endpoint;
  const player = $("recPreview");
  let generation = 0;
  let note = "",
    timer,
    focused;
  const rec = createRecorder(config, (message) => {
    note = message ?? "";
    if (dialog.open) refresh();
  });
  $("recEnable").disabled = !supported;
  $("recEnable").checked = config.enabled;
  // Zero is the previous "Until upload" value. Remember the chosen capacity
  // separately so switching local saving back on restores it.
  function restoreRetention(saved) {
    $("recLocal").checked = saved.limit !== 0;
    const capacity = saved.limit === 0 ? saved.localLimit : saved.limit;
    $("recLimit").value = [64, 256, 1024].includes(capacity) ? capacity : 64;
  }
  restoreRetention(prefs);
  function apply(trimLimit = false) {
    config.enabled = $("recEnable").checked;
    if (config.underage) config.online = false;
    if (!config.enabled || !canUpload()) config.uploadURL = "";
    // A previous local-only choice survives upgrades and retention changes.
    const sharing = config.enabled ? !!config.uploadURL : canUpload();
    $("recDescription").textContent = !supported
      ? "Replays require a modern browser on HTTPS or localhost."
      : sharing
      ? "Record solo and multiplayer matches. Saved and new eligible replays upload automatically to help train bots."
      : "Save your solo and multiplayer replays in this browser.";
    if (config.labURL && !sharing)
      $("recDescription").textContent +=
        " Checkpoint matches also save to the local Bot Lab training folder.";
    if (!config.online)
      $("recDescription").textContent +=
        " Multiplayer saves just your perspective.";
    if (!sharing) $("recLocal").checked = true;
    $("recLocal").disabled = !config.enabled || !sharing;
    const keep = $("recLocal").checked;
    $("recLocalInfo").textContent = keep
      ? "Keep your latest matches here for playback."
      : "Local copies stay here until upload is confirmed.";
    $("recLimitRow").hidden = !keep;
    $("recLimit").disabled = !config.enabled || !keep;
    config.localLimit = +$("recLimit").value;
    config.limit = keep ? config.localLimit : 0;
    rec.update(trimLimit);
  }
  apply();
  $("recordings").onchange = (e) => {
    if (e.target.closest("#recPreview")) return;
    if (e.target === $("recEnable") && e.target.checked && canUpload())
      config.uploadURL = endpoint;
    savePreferences(e.target === $("recLimit"));
  };
  function savePreferences(trimLimit = false) {
    apply(trimLimit);
    onChange();
    try {
      localStorage.setItem(key, JSON.stringify(config));
    } catch {
      note = "Could not remember preferences";
    }
    refresh();
  }
  // An opt-out in one tab also stops the worker in other open games.
  window.addEventListener("storage", (e) => {
    if (e.key !== key && e.key !== null) return;
    let next;
    try {
      next = JSON.parse(e.newValue) || {};
    } catch {
      return;
    }
    config.underage = next.underage === true;
    $("recEnable").checked = supported && next.enabled === true;
    config.online = next.online === true;
    config.uploadURL =
      canUpload() && next.uploadURL === endpoint ? endpoint : "";
    restoreRetention(next);
    $("replayNotice").hidden = true;
    apply();
    onChange();
    if (dialog.open) refresh();
  });
  const tabs = dialog.querySelectorAll(".settingsTabs button");
  function section(active) {
    for (const tab of tabs) {
      $(tab.getAttribute("aria-controls")).hidden = tab !== active;
      tab.setAttribute("aria-pressed", String(tab === active));
    }
    if (active === $("recOpen")) refresh();
    else closePreview();
  }
  for (const tab of tabs) tab.onclick = () => section(tab);
  dialog.addEventListener("close", () => section($("generalTab")));
  const popup = $("replayNotice");
  function showNotice() {
    if (!config.enabled || !firstUse) return;
    try {
      if (localStorage.getItem(noticeKey)) return;
    } catch {}
    if (config.uploadURL) {
      $("replayMessage").textContent =
        "Eligible replays upload to our server to help train better bots. Manage replays in Settings\u00a0→\u00a0Replays.";
    }
    if (config.labURL && !config.uploadURL)
      $("replayMessage").textContent =
        "Checkpoint matches save to your browser and local Bot Lab training folder. Manage recording in Settings → Replays.";
    popup.hidden = false;
  }
  $("noticeDone").onclick = () => {
    popup.hidden = true;
    try {
      localStorage.setItem(noticeKey, "1");
    } catch {}
  };
  window.addEventListener("online", () => rec.update());
  $("options").addEventListener("click", () => {
    popup.hidden = true;
  });
  $("play").addEventListener("click", () => {
    popup.hidden = true;
  });
  function closePreview() {
    clearInterval(timer);
    focused = null;
    player.hidden = true;
    const toggle = entries.querySelector('[aria-expanded="true"]');
    if (toggle) {
      toggle.setAttribute("aria-expanded", "false");
      toggle.textContent = "Inspect";
    }
    $("recBody").insertBefore(player, entries);
    $("recPlay").onclick =
      $("recVisible").onchange =
      $("recSeek").oninput =
        null;
  }
  async function refresh() {
    const version = ++generation;
    try {
      const rows = await list();
      if (version !== generation) return;
      if (focused && !rows.some((r) => r.id === focused)) closePreview();
      const mb = rows.reduce((n, r) => n + r.bytes, 0) / 1048576;
      $("recEmpty").hidden = rows.length > 0;
      const usage = $("recUsage");
      usage.hidden = !config.limit;
      if (config.limit) {
        usage.max = config.limit;
        usage.value = mb;
        usage.setAttribute("aria-valuetext", `${mb.toFixed(2)} of ${config.limit} MiB`);
      }
      status.textContent =
        note ||
        [
          rows.length + (rows.length === 1 ? " replay" : " replays"),
          mb.toFixed(2) +
            (config.limit ? " / " + config.limit + " MiB" : " MiB local"),
          rec.active ? "Recording" : config.enabled ? "Ready" : "Off",
        ].join(" · ");
      entries.replaceChildren();
      for (const r of rows) {
        const line = document.createElement("div"),
          label = document.createElement("span");
        const title = document.createElement("strong");
        title.textContent =
          (modes[r.mode]?.label ?? r.mode) +
          (r.checkpoint
            ? " · Bot Lab #" + r.checkpoint.epoch
            : r.personal
              ? " · You only"
              : r.online
                ? " · Shared"
                : "");
        const detail = document.createElement("small");
        detail.textContent = [
          new Date(r.created).toLocaleString(),
          Math.ceil(r.bytes / 1024) + " KiB",
          r.end || "checkpoint",
          ...(allowed && r.copiedTo === endpoint
            ? ["Uploaded"]
            : shouldUpload(r, config.uploadURL)
              ? ["Upload queued"]
              : []),
        ].join(" · ");
        label.append(title, detail);
        line.append(label);
        for (const name of ["Inspect", "Export", "Delete"]) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "replay" + name;
          button.textContent = name;
          if (name === "Inspect") {
            button.setAttribute("aria-controls", "recPreview");
            button.setAttribute("aria-expanded", String(focused === r.id));
            if (focused === r.id) button.textContent = "Close";
          }
          button.disabled = name === "Delete" && !r.end && rec.active;
          button.onclick = async () => {
            try {
              if (name === "Delete") {
                if (!confirm("Delete this local recording permanently?"))
                  return;
                await remove(r.id);
                if (focused === r.id) closePreview();
                note = "";
                await refresh();
                return;
              }
              if (name === "Export") {
                const blob = await download(r.id);
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = r.id + ".brg";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 30000);
              } else {
                const collapse = focused === r.id;
                closePreview();
                if (collapse) return;
                focused = r.id;
                line.append(player);
                button.setAttribute("aria-expanded", "true");
                button.textContent = "Close";
                const data = await unpack(await download(r.id));
                if (focused === r.id) {
                  preview(data);
                  player.parentElement.scrollIntoView({ block: "nearest" });
                }
              }
            } catch {
              if (focused === r.id) closePreview();
              status.textContent = "Unable to open this recording.";
            }
          };
          line.append(button);
        }
        if (focused === r.id) line.append(player);
        entries.append(line);
      }
    } catch {
      $("recEmpty").hidden = $("recUsage").hidden = true;
      status.textContent = "Local storage unavailable.";
    }
  }
  function preview({ meta, map, streams }) {
    clearInterval(timer);
    const canvas = $("recMap"),
      ctx = canvas.getContext("2d"),
      seek = $("recSeek");
    const frames = new Map();
    for (const a of streams.world ?? []) {
      if (!frames.has(a.us)) frames.set(a.us, []);
      frames.get(a.us).push(a);
    }
    const poses = [...frames.values()];
    const seen = new Map();
    for (const actor of streams.visible ?? []) {
      if (!seen.has(actor.us)) seen.set(actor.us, []);
      seen.get(actor.us).push(actor);
    }
    if (!poses.length) {
      closePreview();
      status.textContent = "No world frames captured.";
      return;
    }
    $("recVisible").parentElement.hidden = !!meta.personal;
    $("recVisible").checked = false;
    $("recPreview").hidden = false;
    seek.max = poses.length - 1;
    seek.value = 0;
    function draw() {
      const actors = poses[+seek.value],
        time = actors[0];
      const obs = streams.observations?.findLast((o) => o.us <= time.us);
      const input = streams.inputs?.findLast((i) => i.us <= time.us);
      const game = streams.game?.findLast((g) => g.us <= time.us);
      ctx.setTransform(8, 0, 0, 8, 268, 196);
      ctx.fillStyle = "#0c151a";
      ctx.fillRect(-34, -25, 64, 50);
      ctx.fillStyle = "#334550";
      for (const b of map.blocks)
        ctx.fillRect(b.x - b.w, b.z - b.d, b.w * 2, b.d * 2);
      function circle(p, r, color) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(p.x, p.z, r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (meta.mode === "domination" && game) {
        [3, 0, 4].forEach((zone, i) => {
          if (map.zones[zone]) circle(map.zones[zone], 3.25,
            ["#ecb45344", "#64dafb66", "#ff716b66", "#ffc25c88"][game["flag" + i] + 1]);
        });
      } else if (map.zones[game?.zone] && !["tdm", "ffa"].includes(meta.mode))
        circle(map.zones[game.zone], 3.25, "#ecb45344");
      const limited = $("recVisible").checked;
      const shown = limited ? actors.filter((a) => a.id === meta.self) : actors;
      if (limited && obs) {
        for (const v of seen.get(obs.us) ?? []) {
          const source = actors.find((a) => a.id === v.id);
          if (source) shown.push({ ...source, ...v, hp: 1 });
        }
      }
      for (const a of shown) {
        if (!a.hp || a.vacant) continue;
        const color =
          a.id === meta.self ? "#ffbf54" : a.team || meta.mode === "ffa" ? "#ff716b" : "#64dafb";
        if (limited && obs && a.id === meta.self) {
          circle(obs, 0.58, color);
          ctx.fillStyle = "#ffbf5422";
          const heading = obs.yaw + Math.PI;
          const half = Math.atan(
            Math.tan((obs.fov * Math.PI) / 360) * obs.aspect,
          );
          ctx.beginPath();
          ctx.moveTo(obs.x, obs.z);
          ctx.arc(
            obs.x,
            obs.z,
            20,
            Math.PI / 2 - heading - half,
            Math.PI / 2 - heading + half,
          );
          ctx.closePath();
          ctx.fill();
          continue;
        }
        circle(a, 0.58, color);
        ctx.strokeStyle = color;
        ctx.lineWidth = 0.22;
        ctx.beginPath();
        ctx.moveTo(a.x, a.z);
        ctx.lineTo(a.x + Math.sin(a.yaw) * 1.7, a.z + Math.cos(a.yaw) * 1.7);
        ctx.stroke();
      }
      const buttons = meta.actions
        .filter((_, i) => input?.mask & (1 << i))
        .join(" ");
      $("recInfo").textContent = [
        (time.us / 1e6).toFixed(2) + " s",
        "Tick " + time.tick,
        "Visible mask " + (obs?.visible ?? "—"),
        buttons,
      ].join(" · ");
    }
    function stop() {
      clearInterval(timer);
      timer = null;
      $("recPlay").classList.remove("playing");
      $("recPlay").textContent = "Play";
    }
    stop();
    $("recVisible").onchange = draw;
    seek.oninput = () => {
      stop();
      draw();
    };
    $("recPlay").onclick = () => {
      if (timer) return stop();
      if (+seek.value === poses.length - 1) seek.value = 0;
      $("recPlay").classList.add("playing");
      $("recPlay").textContent = "Pause";
      timer = setInterval(() => {
        if (+seek.value >= poses.length - 1) return stop();
        seek.value++;
        draw();
      }, 50);
    };
    draw();
  }
  addEventListener("pagehide", (e) =>
    e.persisted ? rec.pause() : rec.stop("leave"),
  );
  return { rec, config, showNotice };
}
