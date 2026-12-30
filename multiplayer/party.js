import { monitor } from "./telemetry.js";
import "./party.css";
import { roster } from "../src/game/loadouts.js";
import { modeCard, showLoadout } from "../src/ui/deployment.js";
import { choices, modes, difficulty, callsign, needsOpponent } from "./rules.js";

const $ = (id) => document.getElementById(id);

// Standings render names in HTML, so validate stored values just like room input.
export function savedCallsign() {
  try {
    return callsign(localStorage.getItem("ridge.name"));
  } catch {
    return null;
  }
}

function rememberCallsign(name) {
  if (!name) return;
  try {
    localStorage.setItem("ridge.name", name);
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

// Only the explicit action button commits. Escape, gamepad Back and server
// transitions close the dialog without carrying an action into a later round.
export function confirmExit(title, message, label, action) {
  const dialog = $("exitDialog");
  $("exitTitle").textContent = title;
  $("exitMessage").textContent = message;
  $("confirmExit").textContent = label;
  $("confirmExit").onclick = () => {
    dialog.close();
    action();
  };
  dialog.showModal();
}

export function operatorCards(target, onPick) {
  for (const [i, op] of roster.entries()) {
    const source = $("operator").children[i];
    const card = source.cloneNode(true);
    const canvas = card.querySelector("canvas");
    if (canvas) canvas.getContext("2d").drawImage(source.querySelector("canvas"), 0, 0);
    card.title = op.role + " · " + op.weapon;
    card.onclick = () => onPick(i);
    target.append(card);
  }
}

export function privateLobby(options, back, deploy, sectorReady) {
  const servedByGame = ["2567", "2568"].includes(location.port);
  const online = import.meta.env.VITE_MULTIPLAYER_URL;
  if (!online && !import.meta.env.DEV && !servedByGame) return;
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
    <h2 id="partyTitle">Multiplayer</h2>
    <form id="entry">
      <p>Create a room for up to eight players or join a friend’s room.</p>
      <label>Callsign<input id="partyName" maxlength="14" placeholder="Your name" autocomplete="off"></label>
      <div class="pair" id="entryMode"><button type="button" id="hostMode">Host room</button><button type="button" id="joinMode">Join with code</button></div>
      <label id="codeField">Room code<input id="roomCode" maxlength="12" autocomplete="off" placeholder="12-character code"></label>
      <button class="primary launchAction" id="joinRoom">Create room</button>
    </form>
    <div id="roomPanel" hidden>
      <aside id="teams">
      <div class="pair"><h3 id="roomNumber"></h3><output id="teamPing"></output></div>
      <div class="pair"><input readonly aria-label="Invite link" id="inviteLink" hidden><button id="copyLink">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 15l6-6m-5-1 4-4a4.25 4.25 0 016 6l-4 4m-2 2-4 4a4.25 4.25 0 01-6-6l4-4"/></svg>Copy invite</button></div>
      <p id="inviteScope"></p>
      <div id="teamStatus" role="status"></div>
      <div class="squads"><section id="alpha"></section><section id="bravo"></section></div>
      </aside>
      <h3>Operators</h3>
      <div id="partyOperators" role="group" aria-label="Your operator"></div>
      <div id="partyKit"></div>
      <div id="partyRules"></div>
      <button class="primary launchAction" id="launch"></button>
      <button id="endRound" class="endMatch" hidden>End match</button>
      <p id="startHint" hidden></p>
    </div>
    <div class="pair">
      <button id="leaveRoom">Back to solo</button>
      <p role="status" id="notice"></p>
    </div>`;
  operatorCards($("partyOperators"), (i) => request("operator", i));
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
    confirmReturn(action) {
      const lastPlayer = !state.members.some(
        (m) => m.id !== room.sessionId && m.deployed,
      );
      confirmExit(
        "Leave match?",
        lastPlayer
          ? "You’re the last player in the match. Leaving will end it and return everyone to the lobby."
          : "You’ll stay in the room but can’t rejoin this match. You can play again when the next match starts.",
        "Back to lobby",
        action,
      );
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
    $("codeField").hidden = !joining;
    $("hostMode").setAttribute("aria-pressed", String(!joining));
    $("joinMode").setAttribute("aria-pressed", String(joining));
    $("leaveRoom").textContent = "Back to solo";
    $("joinRoom").textContent = joining ? "Join room" : "Create room";
  }
  function address(id) {
    if (id) url.searchParams.set("room", id);
    else url.searchParams.delete("room");
    history.replaceState(null, "", url);
    $("inviteLink").value = url.href;
    $("inviteLink").hidden = true;
  }
  function request(action, value, key) {
    note("");
    room.send("lobby", { action, value, key, round: state.round });
  }
  $("endMatch").onclick = $("endRound").onclick = () =>
    confirmExit(
      "End match?",
      "This ends the match for everyone. All players will return to the lobby.",
      "End match",
      () => request("end"),
    );
  function render() {
    const { members, settings: s, host, phase } = state;
    const me = members.find((m) => m.id === room.sessionId);
    if (!me) return;
    const owner = host === me.id,
      live = phase === "playing";
    const guests = members.filter((m) => m.online && m.id !== host);
    const ready = guests.filter((m) => m.ready).length;
    const individual = s.mode === "ffa";
    const needsTeam = needsOpponent(s, members);
    $("entry").hidden = true;
    $("roomPanel").hidden = false;
    $("leaveRoom").textContent = "Leave room";
    $("partyTitle").textContent = modes[s.mode].label;
    $("roomNumber").textContent = "Room  /  " + room.roomId;
    party.selected = me.operator;
    showLoadout($("partyKit"), me.operator);
    Array.from($("partyOperators").children).forEach((b, i) => {
      b.setAttribute("aria-pressed", String(i === me.operator));
      b.disabled = live && !me.canChoose;
    });
    $("endRound").hidden = !owner || !live;
    $("endMatch").hidden = !owner || !live || !party.playing;
    $("teamStatus").textContent = live
      ? `In progress · ${members.filter((m) => m.deployed).length} deployed`
      : guests.length ? `Guests ready  ${ready}/${guests.length}` : "";
    $("inviteScope").textContent = live
      ? "Match in progress. Choose your operator" + (individual ? "" : " and team") + " for the next match."
      : online
        ? "Share this link privately. Ready up to start together."
        : ["localhost", "127.0.0.1"].includes(location.hostname)
          ? "This link works on this device only. For Wi-Fi play, run npm run lan and open the network address."
          : "Share this link with friends on your network.";
    $("bravo").hidden = individual;
    for (const [i, id] of (individual ? ["alpha"] : ["alpha", "bravo"]).entries()) {
      const team = individual ? members : members.filter((m) => m.team === i);
      const selected = me.team === i;
      const capacity = individual ? 8 : 4;
      const fill = individual ? s.fill * 2 : s.fill;
      const switchTeam = individual ? "" :
        `<button ${selected || me.deployed || team.length === 4 ? "disabled" : ""}>${selected ? "Your team" : "Switch"}</button>`;
      $(id).innerHTML =
        `<div class="pair"><b>${individual ? "Players" : id} &nbsp; ${team.length}/${capacity}</b>${switchTeam}</div>` +
        Array.from({ length: capacity }, (_, slot) => {
          const m = team[slot];
          return m
            ? `<div class="seat${m === me ? " self" : ""}"><strong>${m.name}</strong><small>${m.id === host ? "HOST" : m === me ? "YOU" : ""}</small><span>${!m.online ? "Reconnecting" : live ? (m.deployed ? "In game" : "In lobby") : roster[m.operator].name}</span>${!live && m.online && m.id !== host ? `<small class="${m.ready ? "ready" : "pending"}">${m.ready ? "Ready" : "Not ready"}</small>` : ""}</div>`
            : `<div class="seat empty">${slot < fill ? "Bot" : "Open"}</div>`;
        }).join("");
      if (!individual) $(id).querySelector("button").onclick = () => request("team", i);
    }
    const fields = [
      ["mode", "Game mode", Object.keys(modes), (k) => modes[k].label],
      ["duration", "Time limit", choices.duration, (n) => n / 60 + " min"],
      ["limit", "Score limit", modes[s.mode].limits, (n) => n],
      ["fill", individual ? "Fill to" : "Fill per team", choices.fill, (n) => (n ? String(individual ? 2*n : n) : "Off")],
      [
        "difficulty",
        "Bot skill",
        choices.difficulty,
        (n) => difficulty[n].label,
      ],
    ];
    $("partyRules").innerHTML = fields
      .map(([k, title, values, label]) => {
        const mode = k === "mode";
        const disabled = live || !owner || (k === "difficulty" && !s.fill);
        const buttons = values
          .map(
            (v) =>
              `<button data-key="${k}" data-value="${v}" aria-label="${label(v)}" aria-pressed="${v === s[k]}" ${disabled ? "disabled" : ""}>${mode ? modeCard(v, label(v)) : label(v)}</button>`,
          )
          .join("");
        // A preview only. Never include it in the server's allowed modes.
        const preview = mode
          ? `<button class="comingSoon" disabled title="Coming soon" aria-label="Battle Royale, coming soon">
              <small>Coming soon</small>${modeCard("royale", "Battle Royale")}
            </button>`
          : "";
        const group = `<div role="group" aria-label="${title}" id="rule-${k}">${buttons}${preview}</div>`;
        return mode
          ? `<div class="modePicker"><h3>${title}</h3>${group}</div><h3 class="rulesTitle">Match rules</h3>`
          : `<div class="rule"><span>${title}</span>${group}</div>`;
      })
      .join("");
    const launch = $("launch");
    launch.disabled = live || (owner && (needsTeam || ready !== guests.length));
    launch.hidden = live && owner;
    launch.textContent = live
      ? "Waiting for next match"
      : owner
        ? "Start match"
        : me.ready
          ? "Cancel ready"
          : "Ready";
    const hint = $("startHint");
    $("roomAction").textContent = launch.textContent;
    hint.hidden = live || !owner || !launch.disabled;
    hint.textContent = needsTeam
      ? individual ? "Add another player or turn on bot fill." : "Each team needs a player when bot fill is off."
      : "Waiting for all guests to ready up.";
    if (!live && !owner) launch.setAttribute("aria-pressed", String(me.ready));
    else launch.removeAttribute("aria-pressed");
    launch.onclick = () =>
      owner ? request("start") : request("ready", !me.ready);
  }
  function enterMatch(me) {
    playingRound = state.round;
    Object.assign(old, options);
    Object.assign(options, {
      mode: 2,
      operator: me.operator,
      difficulty: state.settings.difficulty,
    });
    party.playing = true;
    select(false);
    deploy();
  }
  $("partyRules").onclick = (e) => {
    const button = e.target.closest("button:enabled");
    if (!button) return;
    const { key, value } = button.dataset;
    if (key && button.getAttribute("aria-pressed") !== "true")
      request("configure", key === "mode" ? value : Number(value), key);
  };
  $("copyLink").onclick = async () => {
    const input = $("inviteLink");
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      input.hidden = false;
      input.select();
      if (!document.execCommand("copy"))
        return note("Select and copy the highlighted link.");
      input.hidden = true;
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
    note($("play").disabled ? "Loading sector…" : token ? "Reconnecting…" : "Connecting…");
    try {
      const { Client } = await import("colyseus.js");
      if (sectorReady && !(await sectorReady)) return;
      note(token ? "Reconnecting…" : "Connecting…");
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
        if (!id) next = await client.create("squad", data);
        else {
          try {
            next = await client.joinById(id, data);
          } catch (error) {
            // A full room also returns 4212. Only reopen a genuinely empty ID.
            if (error.code !== 4212 || !/not found/i.test(error.message))
              throw error;
            if (
              url.searchParams.get("room") !== id &&
              !confirm(`Room ${id} is inactive. Reopen it with default rules?`)
            )
              return note("Check the room code.");
            try {
              next = await client.create("squad", { ...data, reopen: id });
            } catch {
              // Another friend may have reopened the invite at the same time.
              next = await client.joinById(id, data);
            }
          }
        }
      }
      room = next;
      joining = true;
      monitor(next, (metrics) => {
        if (next !== room) return;
        party.metrics = metrics;
        $("teamPing").textContent =
          metrics.ping == null ? "Checking ping…" : metrics.ping + " ms ping";
      });
      if (!token) rememberCallsign(name);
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
        if (changed || s.phase !== state?.phase) {
          $("exitDialog").close();
          note(s.endReason || "");
        }
        if (changed) last = null;
        state = s;
        if (
          party.playing &&
          (changed || (s.phase === "results" && !last?.game.finished))
        )
          back();
        // A state update in the same round must never undo a voluntary return.
        const me = s.members.find((m) => m.id === next.sessionId);
        if (changed && s.phase === "playing" && me?.deployed) enterMatch(me);
        render();
      });
      room.onLeave((reason) => {
        if (room !== next) return;
        $("exitDialog").close();
        room = state = last = null;
        if (party.playing) back();
        entry();
        if (reason === 4000) {
          sessionStorage.removeItem(tokenKey(next.roomId));
          $("roomCode").value = "";
          address(null);
          joining = false;
          entry();
          return note("Room closed. Use the invite to reopen it.");
        }
        connect(next.reconnectionToken);
      });
      room.send("requestState");
    } catch {
      sessionStorage.removeItem(tokenKey(id));
      note(
        token
          ? "Could not recover your seat. Select Join room to rejoin this room."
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
  function leaveRoom(solo) {
    const leave = () => {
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
      if (solo || !prev) select(false);
    };
    if (!room) return leave();
    const handoff =
      state.host === room.sessionId &&
      state.members.some((m) => m.online && m.id !== room.sessionId);
    confirmExit(
      "Leave room?",
      (handoff ? "Another player will become host. " : "") +
        "You’ll need the room code or invite link to come back.",
      "Leave room",
      leave,
    );
  }
  $("leaveRoom").onclick = () => leaveRoom(false);
  $("soloTab").onclick = () => {
    if (!busy) leaveRoom(true);
  };
  $("partyName").onchange = () => rememberCallsign(callsign($("partyName").value.trim()));
  trigger.onclick = () => {
    if (!panel.hidden) return;
    $("partyName").value =
      savedCallsign() || roster[options.operator].name;
    note("");
    entry();
    select(true);
    // Let phone players keep the default callsign without opening the keyboard.
    if (!document.documentElement.classList.contains("phone"))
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
