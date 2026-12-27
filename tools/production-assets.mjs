import { createHash } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

// The glTF files have relative dependencies and the game chooses the asset
// pack at runtime. Keep those paths intact and fingerprint each file once.
export function productionAssets() {
  const revisions = {};
  for (const file of readdirSync("public", { recursive: true }).sort()) {
    if (!/\.(?:glb|gltf|bin|hdr|ktx2|webp|jpe?g|png|svg|wasm|js|mp3|wav|m4a|ogg|woff2|ttf)$/i.test(file)) continue;
    revisions["/" + file.replaceAll("\\", "/")] = createHash("sha256")
      .update(readFileSync(join("public", file)))
      .digest("hex").slice(0, 16);
  }
  return {
    name: "ridge-production-assets",
    config() {
      return {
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
      // sirv will select the compressed representation on the LAN. Other
      // static hosts can use the originals. Never compress range-based audio.
      writeFileSync(join(dir, ".revisions.json"), JSON.stringify(revisions));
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
