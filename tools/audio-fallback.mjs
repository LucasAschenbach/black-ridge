// Regenerate the Web Audio fallback clips from the existing game sounds.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

for (const dir of ["", "weapons"]) {
  const from = join("public/audio", dir);
  const to = join("public/audio/aac", dir);
  mkdirSync(to, { recursive: true });
  for (const clip of readdirSync(from).filter((name) =>
    name.endsWith(".ogg"),
  )) {
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-i",
      join(from, clip),
      "-map_metadata",
      "-1",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      join(to, clip.replace(/\.ogg$/, ".m4a")),
    ]);
  }
}
