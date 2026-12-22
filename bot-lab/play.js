export async function prepare(id) {
  const response = await fetch("/api/lab/" + encodeURIComponent(id));
  if (!response.ok) throw Error("Missing Bot Lab policy");
  const model = await response.json();
  const query = new URLSearchParams(location.search);
  const takeover = query.has("seat");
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
  return (operator) => {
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
      },
      leave() {
        worker.terminate();
      },
    };
  };
}
