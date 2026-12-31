import { createHash } from "node:crypto";
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { gzipSync } from "node:zlib";

// The release checkout has a Sites manifest. A local rehearsal uses the
// same production-mode Vite configuration, including .env.production.
const manifest = ".openai/hosting.json";
export function staticSite(root = ".") {
  const file = join(root, manifest);
  return existsSync(file) && JSON.parse(readFileSync(file, "utf8")).static?.directory === "dist";
}

// These legacy sources and local model studies are outside the shipped
// asset packs. Exclude them from both the copy and the revision table.
const studies = new Set([
  "sky.jpg",
  "assets/soldier.glb",
  "ridge/nikto.glb",
  "ridge/vanguard.glb",
  "ridge/warden.glb",
  "view/awm.glb",
  "view/svd.glb",
]);

export function siteAsset(file) {
  return !studies.has(file) && !/(^|\/)\.|\.(gz|key|pem|crt|brg|brg\.tmp)$/i.test(file);
}

function filesIn(root, site) {
  const files = [];
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/");
    if (site && entry.isSymbolicLink()) throw Error("Unexpected link in static assets: " + file);
    if (entry.isFile()) files.push(file);
  }
  return files.sort();
}

export function checkSiteSize(dir) {
  // Sites counts expanded file contents, including the normalized manifest.
  const hosting = staticSite() ? JSON.parse(readFileSync(manifest, "utf8")) : {};
  let bytes = Buffer.byteLength(JSON.stringify(hosting, null, 2) + "\n");
  for (const file of filesIn(dir, true)) {
    if (file !== ".revisions.json" && !siteAsset(file))
      throw Error("Unexpected file in static build: " + file);
    bytes += statSync(join(dir, file)).size;
  }
  const mib = bytes / (1024 * 1024);
  if (mib > 256) throw Error(`Static build exceeds 256 MiB expanded (${mib.toFixed(2)} MiB)`);
  return mib;
}

// The glTF files have relative dependencies and the game chooses the asset
// pack at runtime. Keep those paths intact and fingerprint each file once.
export function productionAssets(site = staticSite() || process.env.RIDGE_SITE_BUILD === "1") {
  const revisions = {};
  const files = filesIn("public", site).filter((file) => !site || siteAsset(file));
  for (const file of files) {
    if (
      !/\.(?:glb|gltf|bin|hdr|ktx2|webp|jpe?g|png|svg|wasm|js|mp3|wav|m4a|ogg|woff2|ttf)$/i.test(
        file,
      )
    )
      continue;
    revisions["/" + file] = createHash("sha256")
      .update(readFileSync(join("public", file)))
      .digest("hex")
      .slice(0, 16);
  }
  return {
    name: "ridge-production-assets",
    config() {
      return {
        ...(site && { build: { copyPublicDir: false, reportCompressedSize: false } }),
        define: { __RIDGE_REVISIONS__: JSON.stringify(revisions) },
        experimental: {
          renderBuiltUrl(file, { type }) {
            const rev = revisions["/" + file];
            if (type === "public" && rev) return "/" + file + "?rev=" + rev;
          },
        },
      };
    },
    writeBundle({ dir }, bundle) {
      copyFileSync("LICENSE.txt", join(dir, "LICENSE.txt"));
      writeFileSync(join(dir, ".revisions.json"), JSON.stringify(revisions));
      if (site) {
        for (const file of files) {
          const target = join(dir, file);
          mkdirSync(dirname(target), { recursive: true });
          copyFileSync(join("public", file), target, constants.COPYFILE_FICLONE);
        }
        console.log(`Static site: ${checkSiteSize(dir).toFixed(2)} / 256 MiB expanded`);
        return;
      }
      // sirv selects these precompressed representations on the LAN.
      // Never compress range-based audio.
      for (const file of [...Object.keys(revisions), ...Object.keys(bundle)]) {
        if (!/\.(?:bin|glb|gltf|js|css|html|ttf|svg|wasm)$/i.test(file)) continue;
        const path = join(dir, file);
        const body = readFileSync(path);
        if (body.length < 1024) continue;
        const gzip = gzipSync(body, { level: 5 });
        if (gzip.length < body.length * 0.94) writeFileSync(path + ".gz", gzip);
      }
    },
  };
}
