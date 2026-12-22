import { monitor } from "./telemetry.js";
import "./party.css";
import { roster } from "../src/game/loadouts.js";
import { choices, modes, difficulty, callsign } from "./rules.js";

export function privateLobby(options, back, deploy) {
  const servedByGame = ["2567", "2568"].includes(location.port);
  const online = import.meta.env.VITE_MULTIPLAYER_URL;
  if (!online && !import.meta.env.DEV && !servedByGame) return;
  const $ = (id) => document.getElementById(id);
  const trigger = $("privateLobby");
  trigger.hidden = false;
  const panel = $("party");
  function select(multi) {
    panel.hidden = !multi;
    $("start").classList.toggle("multi", multi);
    $("soloTab").setAttribute("aria-pressed", String(!multi));
    trigger.setAttribute("aria-pressed", String(multi));
    $("start").scrollTop = 0;
  }
  panel.innerHTML = `
    <div class="partyTop"><small>Sector 07 &nbsp; / &nbsp; Private match</small></div>
    <h2 id="partyTitle">Multiplayer</h2>
    <form id="entry">
      <p>Host a match for up to eight players or join a friend’s room.</p>
      <label>Callsign<input id="partyName" maxlength="14" placeholder="Your name" autocomplete="off"></label>
      <div class="pair" id="entryMode"><button type="button" id="hostMode">Host match</button><button type="button" id="joinMode">Join with code</button></div>
      <label id="codeField">Room code<input id="roomCode" maxlength="12" autocomplete="off" placeholder="12-character code"></label>
      <button class="primary" id="joinRoom">Create lobby</button>
    </form>
    <div id="roomPanel" hidden>
      <aside id="teams">
      <div class="pair"><h3 id="roomNumber"></h3><output id="teamPing"></output></div>
      <div class="pair"><input readonly aria-label="Invite link" id="inviteLink"><button id="copyLink">Copy invite</button></div>
      <p id="inviteScope"></p>
      <div class="squads"><section id="alpha"></section><section id="bravo"></section></div>
      </aside>
      <h3>Operators</h3>
      <div id="partyOperators" role="group" aria-label="Your operator"></div>
      <div id="partyKit"></div>
      <h3>Match rules</h3>
      <div id="partyRules"></div>
      <button class="primary" id="launch"></button>
    </div>
    <div class="pair">
      <button id="leaveRoom">Back to solo</button>
      <p role="status" id="notice"></p>
      <button id="endRound" class="endMatch" hidden>End match</button>
    </div>`;
  for (const [i, op] of roster.entries()) {
    const source = $("operator").children[i];
    const card = source.cloneNode(true);
    card
      .querySelector("canvas")
      .getContext("2d")
      .drawImage(source.querySelector("canvas"), 0, 0);
    card.title = op.role + " · " + op.weapon;
    card.onclick = () => request("operator", i);
    $("partyOperators").append(card);
  }
  const url = new URL(location.href);
  const code = () => $("roomCode").value.trim().toUpperCase();
  const tokenKey = (id) => "ridge.room." + id;
  const note = (message) => ($("notice").textContent = message);
  const old = {};
  let room,
    state,
    last,
    receiver,
    playingRound,
    busy = false;
  const party = {
    playing: false,
    get preview() {
      return !panel.hidden && !$("roomPanel").hidden ? this.selected : null;
    },
    restore() {
      if (state?.phase === "playing" && state.round === playingRound)
        request("return");
      party.playing = false;
      last = null;
      $("endMatch").hidden = true;
      Object.assign(options, old);
      select(true);
    },
    bridge() {
      const round = state.round;
      return {
        onLeave() {}, // The lobby owns the socket across rounds.
        onMessage(_, handler) {
          receiver = handler;
          if (last) handler({ ...last, events: [] });
        },
        send(type, input) {
          room.send(type, { ...input, round });
        },
        leave() {
          receiver = null;
        },
      };
    },
  };
  let joining = !!url.searchParams.get("room");
  function entry() {
    $("endRound").hidden = $("endMatch").hidden = true;
    $("roomPanel").hidden = true;
    $("entry").hidden = false;
    $("partyTitle").textContent = "Multiplayer";
    $("teamPing").textContent = "";
    panel.querySelector(".partyTop small").textContent =
      "Sector 07  /  Private match";
    $("codeField").hidden = !joining;
    $("hostMode").setAttribute("aria-pressed", String(!joining));
    $("joinMode").setAttribute("aria-pressed", String(joining));
    $("leaveRoom").textContent = "Back to solo";
    $("joinRoom").textContent = joining ? "Join lobby" : "Create lobby";
  }
  function address(id) {
    if (id) url.searchParams.set("room", id);
    else url.searchParams.delete("room");
    history.replaceState(null, "", url);
    $("inviteLink").value = url.href;
  }
  function request(action, value, key) {
    note("");
    room.send("lobby", { action, value, key, round: state.round });
  }
  $("endMatch").onclick = $("endRound").onclick = () => {
    if (
      confirm("End the match for everyone? Players will return to this room.")
    )
      request("end");
  };
  function render() {
    const { members, settings: s, host, phase } = state;
    const me = members.find((m) => m.id === room.sessionId);
    if (!me) return;
    const owner = host === me.id,
      live = phase === "playing";
    $("entry").hidden = true;
    $("roomPanel").hidden = false;
    $("leaveRoom").textContent = "Leave room";
    $("partyTitle").textContent = modes[s.mode].label;
    $("roomNumber").textContent = "Room  /  " + room.roomId;
    party.selected = me.operator;
    const op = roster[me.operator];
    $("partyKit").textContent = [
      op.role,
      op.weapon,
      op.secondary.weapon,
      op.hp + " HP",
    ].join("   /   ");
    Array.from($("partyOperators").children).forEach((b, i) => {
      b.setAttribute("aria-pressed", String(i === me.operator));
      b.disabled = live && !me.canChoose;
    });
    $("endRound").hidden = !owner || !live;
    $("endMatch").hidden = !owner || !live || !party.playing;
    panel.querySelector(".partyTop small").textContent =
      "Sector 07  /  " +
      (live
        ? `In progress  /  ${members.filter((m) => m.deployed).length} deployed`
        : owner
          ? "Host controls"
          : "Private match");
    $("inviteScope").textContent = online
      ? "Share this link privately. Friends can join even during a match."
      : ["localhost", "127.0.0.1"].includes(location.hostname)
        ? "This link works on this device only. For Wi-Fi play, run npm run lan and open the network address."
        : "Friends on this network can join even during a match.";
    for (const [i, id] of ["alpha", "bravo"].entries()) {
      const team = members.filter((m) => m.team === i);
      const selected = me.team === i;
      $(id).innerHTML =
        `<div class="pair"><b>${id} &nbsp; ${team.length}/4</b><button ${selected || live || team.length === 4 ? "disabled" : ""}>${selected ? "Your team" : "Switch"}</button></div>` +
        Array.from({ length: 4 }, (_, slot) => {
          const m = team[slot];
          return m
            ? `<div class="seat"><strong>${m.name}</strong><small>${m.id === host ? "HOST " : ""}${m === me ? "YOU" : ""}</small><span>${!m.online ? "Reconnecting" : live && !m.deployed ? "In lobby" : roster[m.operator].name}</span></div>`
            : `<div class="seat empty">${slot < s.fill ? "Bot" : "Open"}</div>`;
        }).join("");
      $(id).querySelector("button").onclick = () => request("team", i);
    }
    const fields = [
      ["mode", "Game mode", Object.keys(modes), (k) => modes[k].label],
      ["duration", "Time limit", choices.duration, (n) => n / 60 + " min"],
      ["limit", "Score limit", modes[s.mode].limits, (n) => n],
      ["fill", "Fill per team", choices.fill, (n) => (n ? String(n) : "Off")],
      [
        "difficulty",
        "Bot skill",
        choices.difficulty,
        (n) => difficulty[n].label,
      ],
    ];
    $("partyRules").innerHTML = fields
      .map(
        ([k, title, values, label]) =>
          `<div class="rule"><span>${title}</span><div role="group" aria-label="${title}" id="rule-${k}">${values.map((v) => `<button data-key="${k}" data-value="${v}" aria-pressed="${v === s[k]}" ${live || !owner || (k === "difficulty" && !s.fill) ? "disabled" : ""}>${label(v)}</button>`).join("")}</div></div>`,
      )
      .join("");
    $("launch").disabled = !owner && !live;
    $("launch").textContent = live
      ? "Deploy"
      : !owner
        ? "Waiting for host"
        : phase === "results"
          ? "Rematch"
          : "Start match";
    $("launch").onclick = () => {
      if (!live) return request("start");
      playingRound = state.round;
      last = null;
      request("deploy");
      $("endMatch").hidden = !owner;
      Object.assign(old, options);
      Object.assign(options, {
        mode: 2,
        operator: me.operator,
        difficulty: s.difficulty,
      });
      party.playing = true;
      select(false);
      deploy();
    };
  }
  $("partyRules").onclick = (e) => {
    const { key, value } = e.target.dataset;
    if (key && e.target.getAttribute("aria-pressed") !== "true")
      request("configure", key === "mode" ? value : Number(value), key);
  };
  $("copyLink").onclick = async () => {
    const input = $("inviteLink");
    input.select();
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      if (!document.execCommand("copy"))
        return note("Select and copy the highlighted link.");
    }
    note("Invite copied.");
  };
  async function connect(token) {
    const name = callsign($("partyName").value.trim()),
      id = joining ? code() : "";
    if (!token && !name)
      return note("Use letters, numbers, underscores or hyphens.");
    if (joining && !/^[A-F0-9]{12}$/.test(id))
      return note("Check the 12-character room code.");
    busy = true;
    $("joinRoom").disabled = $("leaveRoom").disabled = true;
    note(token ? "Reconnecting…" : "Connecting…");
    try {
      const { Client } = await import("colyseus.js");
      const client = new Client(
        online || "ws://" + (servedByGame ? location.host : "127.0.0.1:2567"),
      );
      const data = { name, operator: options.operator };
      let next;
      if (token) {
        // A refresh can beat the old socket closing. Keep the reservation
        // through transient failures instead of immediately losing the seat.
        for (const delay of [0, 500, 1000, 2000, 4000, 6000, 8000]) {
          if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
          try {
            next = await client.reconnect(token);
            break;
          } catch (e) {
            if (e.code === 4212 || (e.code === 4214 && delay >= 1000)) break;
          }
        }
        if (!next) throw Error("Reconnect expired");
      } else {
        next = id
          ? await client.joinById(id, data)
          : await client.create("squad", data);
      }
      room = next;
      joining = true;
      monitor(next, (metrics) => {
        if (next !== room) return;
        party.metrics = metrics;
        $("teamPing").textContent =
          metrics.ping == null ? "Checking ping…" : metrics.ping + " ms ping";
      });
      if (!token) localStorage.setItem("ridge.name", name);
      sessionStorage.setItem(tokenKey(room.roomId), room.reconnectionToken);
      address(room.roomId);
      $("roomCode").value = room.roomId;
      note("");
      room.onMessage("notice", note);
      room.onMessage("frame", (f) => {
        if (room !== next || !party.playing || state?.round !== f.round) return;
        last = f;
        receiver?.(f);
      });
      room.onMessage("lobby", (s) => {
        if (next !== room) return;
        const changed = s.round !== state?.round;
        if (changed || s.phase !== state?.phase) note(s.endReason || "");
        if (changed) last = null;
        state = s;
        render();
        if (
          party.playing &&
          (changed || (s.phase === "results" && !last?.game.finished))
        )
          back();
      });
      room.onLeave((reason) => {
        if (room !== next) return;
        room = state = last = null;
        if (party.playing) back();
        entry();
        if (reason === 4000) {
          sessionStorage.removeItem(tokenKey(next.roomId));
          $("roomCode").value = "";
          address(null);
          joining = false;
          entry();
          return note("Room closed. Inactive lobbies expire after 10 minutes.");
        }
        connect(next.reconnectionToken);
      });
      room.send("requestState");
    } catch {
      sessionStorage.removeItem(tokenKey(id));
      note(
        token
          ? "Could not recover your seat. Select Join lobby to rejoin this room."
          : id
            ? "Room full or unavailable. Check the code or try again."
            : online
              ? "Server unavailable. Try again in a moment."
              : "Server unavailable. Run npm run server.",
      );
    } finally {
      busy = false;
      $("joinRoom").disabled = $("leaveRoom").disabled = false;
    }
  }
  $("entry").onsubmit = (e) => {
    e.preventDefault();
    if (!busy) connect();
  };
  for (const [i, id] of ["hostMode", "joinMode"].entries())
    $(id).onclick = () => {
      if (busy) return;
      joining = !!i;
      if (!joining) address(null);
      note("");
      entry();
      if (joining) $("roomCode").focus();
    };
  $("leaveRoom").onclick = () => {
    const prev = room;
    room = state = last = null;
    if (prev) {
      sessionStorage.removeItem(tokenKey(prev.roomId));
      prev.leave();
    }
    address(null);
    $("roomCode").value = "";
    joining = false;
    note("");
    entry();
    if (!prev) select(false);
  };
  $("soloTab").onclick = () => {
    if (busy) return;
    if (room && !confirm("Leave this room to switch to solo?")) return;
    $("leaveRoom").click();
    select(false);
  };
  trigger.onclick = () => {
    if (!panel.hidden) return;
    $("partyName").value =
      localStorage.getItem("ridge.name") || roster[options.operator].name;
    note("");
    entry();
    select(true);
    $("partyName").select();
  };
  if (url.searchParams.has("room")) {
    $("roomCode").value = url.searchParams.get("room");
    trigger.click();
    const token = sessionStorage.getItem(tokenKey(code()));
    if (token) connect(token);
  }
  return party;
}
