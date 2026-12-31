import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { build } from "vite";
import { checkSiteSize, productionAssets, staticSite } from "../tools/production-assets.mjs";

test("Sites and LAN retain the same asset URLs but only LAN serves gzip sidecars", async (t) => {
  const cwd = process.cwd();
  const root = mkdtempSync(join(tmpdir(), "ridge-static-"));
  process.chdir(root);
  t.after(() => {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync("public/models", { recursive: true });
  writeFileSync("index.html", '<img src="/yard.webp">');
  writeFileSync("LICENSE.txt", "License");
  writeFileSync("public/models/body.bin", Buffer.alloc(4096, 12));
  writeFileSync("public/models/credit.txt", "Credit");
  writeFileSync("public/yard.webp", "yard");
  writeFileSync("public/sky.jpg", "retired sky");
  writeFileSync("public/.DS_Store", "local");
  const bundle = (plugin) => build({ configFile: false, plugins: [plugin], logLevel: "silent" });
  const revisions = () => JSON.parse(readFileSync("dist/.revisions.json", "utf8"));

  assert(!staticSite());
  await bundle(productionAssets(false));
  const lan = revisions();
  assert.deepEqual(
    gunzipSync(readFileSync("dist/models/body.bin.gz")),
    readFileSync("public/models/body.bin"),
  );
  assert.throws(() => checkSiteSize("dist"), /Unexpected file/);

  mkdirSync(".openai");
  writeFileSync(".openai/hosting.json", JSON.stringify({ static: { directory: "dist" } }));
  assert(staticSite());
  await bundle(productionAssets());
  assert(checkSiteSize("dist") > 0);
  assert.deepEqual(revisions(), {
    "/models/body.bin": lan["/models/body.bin"],
    "/yard.webp": lan["/yard.webp"],
  });
  assert(readFileSync("dist/index.html", "utf8").includes("/yard.webp?rev=" + lan["/yard.webp"]));
  assert.deepEqual(readFileSync("dist/models/body.bin"), readFileSync("public/models/body.bin"));
  assert.equal(readFileSync("dist/models/credit.txt", "utf8"), "Credit");
  assert.equal(readFileSync("dist/LICENSE.txt", "utf8"), "License");
  assert.throws(() => readFileSync("dist/sky.jpg"), { code: "ENOENT" });
  assert.equal(readFileSync("public/sky.jpg", "utf8"), "retired sky");
  // Sparse file so the limit can be exercised without a 256 MiB fixture.
  truncateSync("dist/models/body.bin", 256 * 1024 * 1024);
  assert.throws(() => checkSiteSize("dist"), /exceeds 256 MiB/);
});

test("the release patch checks new binary assets and limits changes to the selected game files", (t) => {
  const root = mkdtempSync(join(tmpdir(), "ridge-handoff-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const game = join(root, "game"),
    site = join(root, "site");
  execFileSync("git", ["init", "-q", game]);
  mkdirSync(join(site, ".openai"), { recursive: true });
  mkdirSync(join(game, "public"));
  writeFileSync(join(site, ".openai/hosting.json"), '{"static":{"directory":"dist"}}');
  writeFileSync(join(site, "package.json"), '{"name":"black-ridge"}');
  writeFileSync(join(site, "index.html"), "old\n");
  writeFileSync(join(game, "index.html"), "new\n");
  writeFileSync(join(game, ".env.production"), "private");
  writeFileSync(join(game, "public/private.key"), "private");
  writeFileSync(join(game, "public/sky.jpg"), "local study");
  const binary = Buffer.from([0, 1, 2, 245, 96, 0]);
  writeFileSync(join(game, "public/new.glb"), binary);
  const patch = join(game, "previews/site/changes.patch");
  const script = fileURLToPath(new URL("../tools/site-patch.mjs", import.meta.url));
  const plan = (...paths) =>
    execFileSync(process.execPath, [script, site, ...paths], { cwd: game });
  plan("index.html");
  assert(!readFileSync(patch, "utf8").includes("new.glb"));
  plan();
  assert(!/private|sky\.jpg|\.env|hosting\.json/.test(readFileSync(patch, "utf8")));
  assert.equal(readFileSync(join(site, "index.html"), "utf8"), "old\n");
  execFileSync("git", ["apply", patch], { cwd: site });
  assert.equal(readFileSync(join(site, "index.html"), "utf8"), "new\n");
  assert.deepEqual(readFileSync(join(site, "public/new.glb")), binary);
  plan();
  assert.equal(readFileSync(patch).length, 0);
});
