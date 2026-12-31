import { finalStretch } from "../game/broadcast.js";
import { menuSound } from "./menu-sound.js";
import { assetURL } from "../asset-url.js";

// Menu and music share a context independent of gameplay, which freezes on pause.
export function soundtrack() {
  const $ = (id) => document.getElementById(id);
  let ctx,
    master,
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
    const el = new Audio(assetURL("/audio/" + name + ".mp3"));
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
    if (!ctx || ctx.state !== "running") unlock();
  }
  // Touch user activation can arrive on release, after pointerdown.
  for (const event of ["pointerdown", "pointerup", "keydown"])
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
  function setPhase(next) {
    phase = next;
    sync();
  }
  return {
    mix,
    lobby() {
      setPhase("lobby");
    },
    range() {
      // Entering the workshop can bypass play() entirely. Silence the
      // score even on restarts, while keeping the menu and effects buses.
      intense = false;
      setPhase("range");
    },
    play(fresh) {
      if (!ctx) unlock();
      if (fresh) {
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
