import { roster } from "../src/game/loadouts.js";
import "./play.css";

// Keep the launcher's exact randomized lineup until the player changes it.
function playtestControls(query, takeover) {
  const setup = document.getElementById("setup");
  setup.classList.add("labSetup");
  if (takeover) {
    const help = document.getElementById("objectiveHelp");
    const fresh = new URL(location.href);
    for (const key of ["seat", "at", "count"]) fresh.searchParams.delete(key);
    const link = document.createElement("a");
    link.href = fresh.href;
    link.textContent = "Set up a new match";
    help.hidden = false;
    help.replaceChildren("Taking over a simulation in progress. ", link);
    return;
  }
  document.getElementById("rules").insertAdjacentHTML(
    "beforeend",
    `<label class="rule">Bot loadout
       <select id="labLoadout">
         <option value="mirror">Match starting operator</option>
         <option value="random">Random per bot</option>
       </select>
     </label>
     <label class="rule">Match seed
       <input id="labSeed" type="number" min="1" max="999999" required>
     </label>`,
  );
  const seed = document.getElementById("labSeed");
  const loadout = document.getElementById("labLoadout");
  for (const [i, op] of roster.entries())
    loadout.add(new Option(op.name + " · " + op.weapon, i));
  seed.value = query.get("seed") || "7";
  if (!seed.validity.valid) seed.value = "7";
  seed.onchange = () => {
    if (!seed.validity.valid) seed.value = "7";
  };
  let kits = query.get("loadout") || "mirror";
  const randomize = () =>
    Array.from({ length: 7 }, () =>
      Math.floor(Math.random() * roster.length),
    ).join(",");
  const values = kits.split(",");
  if (
    values.length === 7 &&
    values.every((v) => /^\d+$/.test(v) && roster[Number(v)])
  )
    loadout.value = "random";
  else {
    loadout.value = kits;
    if (!loadout.value) loadout.value = "mirror";
    kits = loadout.value === "random" ? randomize() : loadout.value;
  }
  loadout.onchange = () => {
    kits = loadout.value === "random" ? randomize() : loadout.value;
  };
  return () => ({ seed: seed.validity.valid ? seed.value : 7, loadout: kits });
}

export async function prepare(id) {
  const response = await fetch("/api/lab/" + encodeURIComponent(id));
  if (!response.ok) throw Error("Missing Bot Lab policy");
  const model = await response.json();
  const query = new URLSearchParams(location.search);
  const takeover = query.has("seat");
  const controls = playtestControls(query, takeover);
  const full = query.get("count") === "8";
  let opponent = model,
    opponentId = id;
  if (full && takeover && model.selfplay) {
    const { runs } = await (await fetch("/api/lab/index")).json();
    const base = runs.find((r) => r.id === id)?.config.init;
    if (runs.some((r) => r.id === base && r.ready)) {
      opponentId = base;
      opponent = await (await fetch("/api/lab/" + base)).json();
    }
  }
  return ({ operator, neuralSeats: count, difficulty }, rules) => {
    if (!takeover) {
      const settings = { ...rules, count, difficulty, ...controls() };
      for (const [key, value] of Object.entries(settings))
        query.set(key, value);
      const url = new URL(location.href);
      url.search = query.toString();
      history.replaceState(history.state, "", url);
    }
    const worker = new Worker(new URL("./play-worker.js", import.meta.url), {
      type: "module",
    });
    return {
      localSimulation: true,
      checkpoint: {
        run: id,
        epoch: model.epoch,
        seed: +query.get("seed") || 7,
        difficulty: +query.get("difficulty") || 0,
        takeover,
        ...(full &&
          takeover && { bravo: { run: opponentId, epoch: opponent.epoch } }),
      },
      onLeave(handler) {
        worker.onerror = handler;
      },
      onMessage(_, handler) {
        worker.onmessage = ({ data }) => handler(data);
        worker.postMessage({
          operator,
          model,
          opponent,
          settings: query.toString(),
        });
      },
      send(type, data) {
        if (type === "input") worker.postMessage(data);
        if (type === "nextOperator")
          worker.postMessage({ type, operator: data.operator });
      },
      leave() {
        worker.terminate();
      },
    };
  };
}
