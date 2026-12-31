// The game and its Sites checkout have independent Git histories. Compare
// file contents, including new assets, without touching either Git index.
import { execFileSync, spawnSync } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { siteAsset, staticSite } from "./production-assets.mjs";

const [checkout, ...paths] = process.argv.slice(2);
if (!checkout || !staticSite(checkout)) throw Error("Expected a Black Ridge static Sites checkout");
const target = realpathSync(checkout);
if (
  target === process.cwd() ||
  JSON.parse(readFileSync(join(target, "package.json"))).name !== "black-ridge"
)
  throw Error("Expected a separate Black Ridge checkout");

const roots = [
  "index.html",
  "src",
  "public",
  "tests",
  "multiplayer",
  "recording",
  "package.json",
  "package-lock.json",
  "vite.config.js",
  "docs/development.md",
  "tools/sector07.json",
  "tools/production-assets.mjs",
  "tools/check-site.mjs",
  "tools/release-check.mjs",
  "tools/site-patch.mjs",
];
const names = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...roots],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean);
const output = resolve("previews/site/changes.patch");
const temp = mkdtempSync(join(tmpdir(), "ridge-patch-"));
try {
  for (const side of ["a", "b"]) mkdirSync(join(temp, side));
  for (const file of names.sort()) {
    if (paths.length && !paths.some((p) => file === p || file.startsWith(p + "/"))) continue;
    if (!siteAsset(file.replace(/^public\//, ""))) continue;
    if (!existsSync(file)) continue; // A missing local file never implies a remote deletion.
    const old = join(target, file);
    for (const name of [file, old]) {
      if (existsSync(name) && (!lstatSync(name).isFile() || realpathSync(name) !== resolve(name)))
        throw Error("Unexpected link or special file: " + file);
    }
    const exists = existsSync(old);
    if (exists && readFileSync(file).equals(readFileSync(old))) continue;
    for (const side of exists ? ["a", "b"] : ["b"]) {
      const dest = join(temp, side, file);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(side === "a" ? old : file, dest);
    }
    console.log(exists ? "M" : "A", file);
  }
  mkdirSync(dirname(output), { recursive: true });
  // Stream binary diffs to disk, including when replacing a large model.
  const fd = openSync(output, "w");
  let result;
  try {
    result = spawnSync(
      "git",
      [
        "diff",
        "--no-index",
        "--binary",
        "--no-renames",
        "--no-prefix",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "a",
        "b",
      ],
      { cwd: temp, stdio: ["ignore", fd, "pipe"] },
    );
  } finally {
    closeSync(fd);
  }
  if (result.error) throw result.error;
  if (![0, 1].includes(result.status)) throw Error(result.stderr.toString());
  if (result.status === 1) {
    execFileSync("git", ["apply", "--check", output], { cwd: target });
    console.log("Review before applying:", output);
  } else console.log("No matching changes");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
