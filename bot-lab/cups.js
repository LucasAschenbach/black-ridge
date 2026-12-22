import { matrix } from "./matrix.js";
const api = "/api/lab/";

const $ = (id) => document.getElementById(id);
async function get(path, opts) {
  const res = await fetch(api + path, opts);
  const data = await res.json();
  if (!res.ok)
    throw Error(data.error || "Could not load tournament. Refresh and retry.");
  return data;
}
const route = (key) => "#leaderboard/tournament/" + key;
const saved = "botlab.selectedTournament";
export async function selection(explicit) {
  const list = await get("tournament/fields");
  const current =
    list.find((f) => f.key === (explicit || sessionStorage.getItem(saved))) ??
    list[0];
  if (!current) return null;
  const data = await get("tournament/" + current.key);
  return { ...data, key: current.key, title: current.title, current, list };
}
export async function cups(el) {
  const selected = await selection(location.hash.split("/")[2]);
  const { current, list = [] } = selected ?? {};
  const picker = $("chooseCup");
  picker.replaceChildren(
    ...list.map(
      (f) =>
        new Option(
          f.title +
            " · " +
            f.models.length +
            " models" +
            (f.status.done < f.status.total ? " · live" : ""),
          f.key,
        ),
    ),
  );
  if (current) {
    sessionStorage.setItem(saved, current.key);
    picker.value = current.key;
  }
  picker.onchange = () => (location.hash = route(picker.value));
  $("newCup").onclick = () => builder(selected, "new");
  $("copyCup").disabled = !current;
  $("copyCup").onclick = () => builder(selected, "copy");
  $("extendCup").disabled =
    !current?.compatible ||
    current.status.done !== current.status.total ||
    current.models.length >= 32;
  $("extendCup").onclick = () => builder(selected, "extend");
  $("cupDetail").textContent =
    current?.models
      .map((m) => m.name + (m.epoch != null ? " #" + m.epoch : ""))
      .join("  ·  ") ?? "";
  matrix(el, selected);
}
export async function builder(selectedCup, mode, initialRun) {
  const current = selectedCup?.current,
    copy = mode !== "new",
    extend = mode === "extend";
  const dlg = $("cupBuilder");
  const heading = extend
    ? "Add checkpoints"
    : copy
      ? "New from this tournament"
      : "New tournament";
  dlg.setAttribute("aria-label", heading);
  dlg.innerHTML = `<div class="row"><h2>${heading}</h2><button id="closeCup">Cancel</button></div>
 <label>Tournament name<input id="cupTitle" maxlength="64" placeholder="e.g. FiLM vs linear"></label>
 <div class="row"><h3>Lineup</h3><button id="clearCup">Clear</button></div>
 <div id="lineup"></div>
 <div class="pickModel"><label>Run or tournament<select id="pickRun"></select></label><label>Checkpoint<select id="pickExport"></select></label><button id="pickAdd" disabled>Add</button></div>
 <p>Every pair plays 80 games across TDM and Hardpoint, swapping sides. Compatible results carry over automatically. ${extend ? "Existing entries stay pinned." : "Existing tournaments stay unchanged."}</p>
 <div id="price" role="status"></div><small id="reuseSources"></small><div class="row"><small id="cost"></small><button class="on" id="startCup" disabled>Review lineup</button></div>`;
  dlg.showModal();
  const title = $("cupTitle"),
    run = $("pickRun"),
    file = $("pickExport"),
    add = $("pickAdd"),
    box = $("lineup"),
    price = $("price"),
    cost = $("cost"),
    start = $("startCup");
  const selected = copy
    ? current.models.map((m) => ({
        ref: m.ref,
        text:
          m.name + " · " + m.id + (m.epoch ? " · #" + m.epoch : " · pinned"),
      }))
    : [];
  const pinned = extend ? selected.length : 0;
  if (extend) {
    title.value = current.title;
    title.readOnly = true;
    $("clearCup").textContent = "Reset additions";
  } else if (copy) title.value = (current.title + " copy").slice(0, 64);
  const close = $("closeCup");
  close.onclick = () => dlg.close();
  let revision = 0,
    quote,
    submitting = false;
  dlg.oncancel = (e) => {
    if (submitting) e.preventDefault();
  };
  const query = () =>
    new URLSearchParams({
      ...(extend && { target: current.key }),
      models: selected.map((m) => m.ref).join(","),
    });
  const validate = () =>
    (start.disabled =
      submitting ||
      !quote ||
      !title.value.trim() ||
      !!(quote.busy && quote.missing));
  title.oninput = validate;
  async function render() {
    const token = ++revision;
    quote = null;
    validate();
    start.textContent = "Review lineup";
    box.replaceChildren(
      ...selected.map(({ text }, i) => {
        const row = document.createElement("div"),
          name = document.createElement("span"),
          remove = document.createElement("button");
        name.textContent = text;
        remove.textContent = "Remove";
        remove.onclick = () => {
          selected.splice(i, 1);
          render();
        };
        if (i < pinned) {
          const tag = document.createElement("small");
          tag.textContent = "Pinned";
          row.append(name, tag);
        } else row.append(name, remove);
        return row;
      }),
    );
    box.scrollTop = box.scrollHeight;
    cost.textContent = "";
    $("reuseSources").textContent = "";
    if (extend && selected.length === pinned) {
      price.textContent =
        "Choose one or more checkpoints to add to " + current.title + ".";
      return;
    }
    if (selected.length < 2) {
      price.textContent = "Add at least two different checkpoints.";
      return;
    }
    price.textContent = "Checking saved matches…";
    try {
      const result = await get("tournament/plan?" + query());
      if (revision !== token) return;
      quote = result;
      const { missing, total, minutes, busy, entries } = result;
      entries.forEach(
        (m, i) =>
          (box.children[i].firstChild.textContent =
            m.name +
            " · #" +
            m.epoch +
            " · " +
            selected[i].text.split(" · ")[1]),
      );
      $("reuseSources").textContent = (result.sources ?? [])
        .map((s) => s.title + " · " + s.games.toLocaleString() + " games")
        .join("  /  ");
      const pairs = total / 80;
      price.textContent =
        pairs +
        " matchup" +
        (pairs === 1 ? "" : "s") +
        " · " +
        (total - missing).toLocaleString() +
        " games reused · " +
        missing.toLocaleString() +
        " new";
      cost.textContent = !missing
        ? "Ready instantly"
        : busy
          ? "Another tournament is running. Reopen when it finishes."
          : (minutes ? "About " + minutes + " min · " : "") + "8 local workers";
      start.textContent = missing
        ? "Run " + missing.toLocaleString() + " games"
        : "Save standings";
      validate();
    } catch (e) {
      if (token === revision) price.textContent = e.message;
    }
  }
  start.onclick = async () => {
    if (start.disabled) return;
    const q = query();
    q.set("token", quote.token);
    q.set("title", title.value.trim());
    submitting = true;
    for (const node of dlg.querySelectorAll("button,input,select"))
      node.disabled = true;
    price.textContent = "Saving pinned checkpoints…";
    try {
      const result = await get("tournament/create?" + q, {
        method: "POST",
        headers: { "X-Lab-Confirm": "add-to-tournament" },
      });
      dlg.close();
      sessionStorage.setItem(saved, result.key);
      if (location.hash === route(result.key)) await cups($("roundRobin"));
      else location.hash = route(result.key);
    } catch (e) {
      submitting = false;
      for (const node of dlg.querySelectorAll("button,input,select"))
        node.disabled = false;
      await render();
      price.textContent = e.message;
    }
  };
  $("clearCup").onclick = () => {
    selected.length = pinned;
    render();
  };
  add.onclick = () => {
    const ref = run.value + ":" + file.value;
    if (!file.value) return;
    if (selected.some((m) => m.ref === ref)) return;
    selected.push({
      ref,
      text: run.selectedOptions[0].text + " · " + file.selectedOptions[0].text,
    });
    render();
  };
  let version = 0;
  run.onchange = async () => {
    const token = ++version;
    add.disabled = true;
    file.replaceChildren();
    try {
      const source = selectedCup?.list.find((f) => f.key === run.value);
      if (source) {
        for (const [i, m] of source.models.entries())
          file.add(
            new Option(
              m.name + (m.epoch == null ? "" : " · #" + m.epoch),
              String(i),
            ),
          );
        add.disabled = !file.value || submitting;
        return;
      }
      const choices = await get("exports/" + run.value);
      if (token !== version) return;
      for (const f of choices)
        file.add(
          new Option(
            f.file === "model.json"
              ? "Latest · #" + f.step
              : f.file.replace(".json", "") + " · #" + f.step,
            f.file,
          ),
        );
      add.disabled = !file.value || submitting;
    } catch (e) {
      price.textContent = e.message;
    }
  };
  render();
  try {
    const index = await get("index");
    for (const r of index.runs.filter((r) => r.ready))
      run.add(
        new Option(
          (r.config.variant ?? r.config.architecture) + " · " + r.id,
          r.id,
        ),
      );
    for (const f of selectedCup?.list ?? [])
      run.add(new Option("Tournament · " + f.title, f.key));
    if (initialRun) run.value = initialRun;
    if (run.value) {
      await run.onchange();
      if (initialRun && !add.disabled) add.click();
    }
  } catch (e) {
    price.textContent = e.message;
  }
}
