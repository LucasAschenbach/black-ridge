// Optional local sink for development. Receives only from the loopback game.
import { createServer } from "node:http";
import { mkdir, writeFile, readFile, link, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { readHeader } from "../recording/codec.js";

export function collector(directory) {
  const origins = new Set(["http://127.0.0.1:5173", "http://localhost:5173"]);
  return createServer(receiveRecording(directory, origins));
}
export function receiveRecording(directory, origins, lab = false) {
  return async (req, res) => {
    function end(code, data = "") {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(data);
    }
    const origin = req.headers.origin;
    if (
      lab
        ? !(
            req.method === "PUT" &&
            /^127\.0\.0\.1:\d+$/.test(req.headers.host) &&
            origin === "http://" + req.headers.host &&
            req.headers["sec-fetch-site"] === "same-origin"
          )
        : !origins.has(origin)
    )
      return end(403);
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "PUT");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return end(204);
    const id = req.url.match(
      /^\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.brg$/,
    )?.[1];
    if (req.method !== "PUT" || !id) return end(400);
    const length = Number(req.headers["content-length"]);
    if (!(length > 4 && length <= (lab ? 16 : 64) * 1024 * 1024))
      return end(413);
    const file = join(directory, id + ".brg"),
      temp = file + "." + randomUUID() + ".tmp";
    try {
      const parts = [];
      for await (const piece of req) parts.push(piece);
      const data = Buffer.concat(parts);
      const [info, offset] = readHeader(data);
      if (
        info.format !== "BRG1" ||
        info.meta.id !== id ||
        (lab &&
          (!info.meta.checkpoint ||
            info.meta.online !== false ||
            info.meta.personal ||
            info.meta.endpoint !== "/api/lab/replays")) ||
        !info.meta.share ||
        !info.meta.end ||
        !info.sizes.every((n) => Number.isSafeInteger(n) && n > 0) ||
        info.sizes.reduce((a, b) => a + b, offset) !== length
      )
        return end(400);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await writeFile(temp, data, { flag: "wx", mode: 0o600, flush: true });
      try {
        await link(temp, file);
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        if (!data.equals(await readFile(file))) return end(409);
      } finally {
        await unlink(temp);
      }
      end(200, JSON.stringify({ id }));
    } catch {
      end(500);
    }
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (!process.argv[2])
    throw Error("Pass the destination directory as the first argument.");
  const dir = resolve(process.argv[2]);
  collector(dir).listen(2570, "127.0.0.1", () =>
    console.log(
      "Local recording receiver on http://127.0.0.1:2570 writing to",
      dir,
    ),
  );
}
