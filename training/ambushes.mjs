// Offline geometry only. Never feed an archived player identity or controls to the policy.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { unpack } from "../recording/codec.js";
import { open, blocks } from "../multiplayer/simulation.js";
import { clearPath } from "../src/game/match.js";

const root = ".bot-lab/",
  dataset = readFileSync(root + "datasets/current", "utf8").trim();
const { records } = JSON.parse(
  readFileSync(root + "datasets/" + dataset + "/manifest.json"),
);
const train = new Set(
  records
    .filter((r) => r.usable && r.split === "train" && r.mode !== "elimination")
    .map((r) => r.id),
);
const poses = [];
for (const file of readdirSync(root + "raw").sort()) {
  if (!file.endsWith(".brg")) continue;
  const data = readFileSync(root + "raw/" + file);
  if (!train.has(createHash("sha256").update(data).digest("hex"))) continue;
  const { meta, streams } = await unpack(new Blob([data]));
  const frames = new Map();
  for (const a of streams.world) {
    if (!frames.has(a.us)) frames.set(a.us, []);
    frames.get(a.us).push(a);
  }
  let last = -Infinity;
  for (const [us, frame] of frames) {
    if (us - last < 3000000) continue;
    const a = frame.find((v) => v.id === meta.self);
    if (!a?.human || a.hp <= 0) continue;
    for (const b of frame) {
      if (b.team === a.team || b.hp <= 0 || b.vacant) continue;
      const dx = a.x - b.x,
        dz = a.z - b.z,
        d = Math.hypot(dx, dz);
      // Snapshot yaw uses +Z forward. Require an actual close rear approach
      // with the recorder facing the defender, on the ground, in clear space.
      if (
        d < 2 ||
        d > 10 ||
        dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw) > -0.55 * d ||
        dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw) > -0.7 * d ||
        ![a, b].every((v) => Math.abs(v.y ?? 0) < 0.1 && open(v.x, v.z, 0.4)) ||
        !clearPath(a, b, blocks)
      )
        continue;
      const pose = (v) => [v.x, v.z, v.yaw - Math.PI].map((x) => +x.toFixed(3));
      poses.push({
        mode: meta.mode,
        side: b.team,
        defender: pose(b),
        attacker: pose(a),
      });
      last = us;
      break;
    }
  }
}
if (!poses.length) throw Error("No eligible training approaches");
writeFileSync(process.argv[2], JSON.stringify({ dataset, poses }), {
  mode: 0o600,
  flag: "wx",
});
console.log(
  dataset,
  train.size,
  poses.length,
  poses.filter((p) => p.mode === "tdm").length,
  "TDM",
);
