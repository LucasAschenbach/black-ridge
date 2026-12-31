// Local release rehearsal, or a single check/build step in the Sites
// checkout. No credentials, Git writes or network publishing here.
import { spawn } from "node:child_process";
import { loadEnv } from "vite";
import { staticSite } from "./production-assets.mjs";

const started = performance.now();
const managed = staticSite();
const out = managed ? "dist" : "previews/site/dist";
const [builder, ...extra] = process.argv.slice(2);
if (extra.length || (builder && !managed))
  throw Error("Pass the Sites builder only in a static Sites checkout.");
if (managed) {
  const env = loadEnv("production", process.cwd());
  for (const [key, protocol] of [
    ["VITE_MULTIPLAYER_URL", "wss:"],
    ["VITE_RECORDING_URL", "https:"],
  ]) {
    if (!URL.canParse(env[key]) || new URL(env[key]).protocol !== protocol)
      throw Error(`Check ${key} in the Sites production environment`);
  }
}

function run(label, args, env = process.env) {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: "inherit", env });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code !== 0) return reject(Error(`${label} failed (${signal ?? code})`));
      console.log(`${label} passed in ${seconds(start)}s`);
      resolve();
    });
  });
}

function seconds(start) {
  return ((performance.now() - start) / 1000).toFixed(1);
}

const npm = process.env.npm_execpath;
if (!npm) throw Error("Start with npm run release:check");
async function buildAndLaunch() {
  if (builder) await run("Sites build", [builder]);
  else
    await run("Static build", [npm, "run", "build", "--", "--outDir", out], {
      ...process.env,
      RIDGE_SITE_BUILD: "1",
    });
  await run("Game launch", ["tools/release-check.mjs", out]);
}

// Start Chrome as soon as the bundle exists. Wait for both branches even
// on failure so no child keeps writing after exit.
const results = await Promise.allSettled([
  run("Unit tests", [npm, "run", "test:unit"]),
  buildAndLaunch(),
]);
for (const result of results) if (result.status === "rejected") throw result.reason;
console.log(`Release checks passed in ${seconds(started)}s · ${out} · no upload`);
