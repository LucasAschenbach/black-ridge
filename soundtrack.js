import { finalStretch } from "./broadcast.js";
import { menuSound } from "./menu-sound.js";

// Menu and music share a context independent of gameplay, which freezes on pause.
export function soundtrack() {
  const $ = (id) => document.getElementById(id);
  let ctx,
    master,
    pulse,
    deathVoice,
    deathToken = 0,
    finishSting = true,
    music,
    phase = "lobby",
    intense = false;
  const tracks = [];
  menuSound(() => ({ ctx, master }));
  function ramp(node, target, seconds = 0.06) {
    const gain = node.gain;
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setTargetAtTime(target, ctx.currentTime, seconds);
  }
  const toggle = $("musicSwitch");
  let lobbyMuted = false;
  function mix() {
    if (!ctx) return;
    ramp(master, Number($("vol").value) / 100);
    ramp(music, Number($("music").value) / 100);

    sync();
  }
  function track(name, loop = true) {
    const el = new Audio("/audio/" + name + ".mp3?v=2");
    el.loop = loop;
    el.preload = "none";
    const node = ctx.createGain();
    node.gain.value = 0;
    ctx.createMediaElementSource(el).connect(node).connect(music);
    return { el, node, playing: false };
  }
  function sync() {
    if (!ctx) return;
    const audible = !lobbyMuted && +$("music").value > 0 && +$("vol").value > 0;
    toggle.setAttribute("aria-pressed", String(audible));
    toggle.title = audible ? "Mute lobby music" : "Play lobby music";
    for (const [i, t] of tracks.entries()) {
      const wanted =
        !document.hidden &&
        (i === 0
          ? phase === "lobby" && audible
          : i === 1
            ? phase === "match" && intense
            : phase === "results" && finishSting);
      if (wanted !== t.playing) {
        t.playing = wanted;
        clearTimeout(t.timer);
        if (wanted && !(i === 2 && t.el.ended && !t.restart)) {
          if (t.restart) {
            t.el.currentTime = 0;
            t.restart = false;
          }
          t.el.play().catch(() => {
            t.playing = false;
          });
        } else t.timer = setTimeout(() => t.el.pause(), 480);
      }
      ramp(
        t.node,
        wanted ? [0.85, 0.64, 0.94][i] : 0,
        wanted ? (i ? 0.015 : 0.22) : 0.055,
      );
    }
  }
  function unlock() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = Number($("vol").value) / 100;
      master.connect(ctx.destination);
      music = ctx.createGain();
      music.gain.value = Number($("music").value) / 100;
      music.connect(master);
      pulse = fetch("/audio/last-pulse.mp3")
        .then((r) => r.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => null);
      tracks.push(
        track("held-under-restraint"),
        track("countdown-to-impact"),
        track("impact-finale", false),
      );
      mix();
    }
    ctx.resume().catch(() => {});
    sync();
  }
  function gesture(event) {
    if (event.target.closest?.("#musicSwitch") && !ctx) lobbyMuted = true;
    if (!ctx) unlock();
  }
  for (const event of ["pointerdown", "keydown"])
    window.addEventListener(event, gesture, { capture: true });
  toggle.onclick = () => {
    if (!ctx) unlock();
    else lobbyMuted = !lobbyMuted;
    if (!+$("music").value || !+$("vol").value) $("settings").showModal();
    sync();
  };
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume().catch(() => {});
    sync();
  });
  // Gameplay audio is suspended immediately on a solo defeat. Keep this
  // single cue on the persistent master so its tail survives the results cut.
  function clearDeath() {
    deathToken++;
    if (deathVoice) {
      ramp(deathVoice.gain, 0, 0.012);
      deathVoice.source.stop(ctx.currentTime + 0.07);
      deathVoice = null;
    }
  }
  async function death() {
    if (!ctx || phase !== "match") return;
    clearDeath();
    const token = deathToken,
      at = ctx.currentTime;
    const buffer = await pulse;
    if (!buffer || token !== deathToken || ctx.currentTime - at > 0.4) return;
    const gain = ctx.createGain(),
      source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 0.97 + Math.random() * 0.06;
    gain.gain.value = 0.68;
    source.connect(gain).connect(master);
    deathVoice = { source, gain };
    source.onended = () => {
      if (deathVoice?.source === source) deathVoice = null;
    };
    source.start();
  }
  function setPhase(next) {
    phase = next;
    sync();
  }
  return {
    mix,
    death,
    lobby() {
      clearDeath();
      setPhase("lobby");
    },
    play(fresh) {
      if (!ctx) unlock();
      if (fresh) {
        clearDeath();
        intense = false;
        tracks[1].restart = true;
        // Fetch during play so the first downbeat can land on the match event.
        if (+$("music").value)
          for (const t of tracks.slice(1)) t.el.preload = "auto";
      }
      setPhase("match");
    },
    pause: () => setPhase("pause"),
    end(playSting = true) {
      if (!ctx) return;
      finishSting = playSting;
      tracks[2].restart = true;
      setPhase("results");
    },
    tick(seconds, game, remaining, limit) {
      if (phase !== "match" || !seconds || intense) return;
      if (finalStretch(seconds, game, remaining, limit)) {
        intense = true;
        sync();
      }
    },
  };
}
