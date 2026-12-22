// Fixed seeds outside the training range. Both sides see the same seat RNG streams.
import { readFileSync } from "node:fs";
import { Environment } from "./environment.js";
const [dir, base, pairs, duration, reference, shard = "0", shards = "1"] =
  process.argv.slice(2);
const load = (p) => JSON.parse(readFileSync(p + "/model.json"));
const challenger = load(dir),
  anchor = load(base);
if (reference === "initial") {
  anchor.selfplay = challenger.selfplay;
  anchor.weights["gru.weight_ih_l0"] = anchor.weights["gru.weight_ih_l0"].map(
    (row) => [...row, ...Array(17).fill(0)],
  );
}
const rows = [];
for (const mode of ["tdm", "hardpoint"])
  for (let i = Number(shard); i < Number(pairs); i += Number(shards))
    for (const side of [0, 1]) {
      const seed = 1600000000 + i * 104729;
      const e = new Environment(
        {
          seed,
          mode,
          duration: Number(duration),
          seats: [0, 1, 2, 3, 4, 5, 6, 7],
        },
        side ? [anchor, challenger] : [challenger, anchor],
      );
      while (!e.sim.game.finished) e.tick();
      const scores = e.sim.game.scores;
      rows.push({
        mode,
        seed,
        side,
        margin: scores[side] - scores[1 - side],
        scores: [...scores],
      });
    }
console.log(JSON.stringify(rows));
