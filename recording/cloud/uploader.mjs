// This isolated service only creates immutable objects. It never serves recordings.
import { createServer } from "node:http";
import { driveWriter } from "./drive.mjs";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const maxBytes = 16 * 1024 * 1024;
const route =
  /^\/recordings\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.brg$/;
function valid(data, id) {
  if (data.length < 4) return false;
  const n = data.readUInt32LE(0);
  if (n > 128 * 1024 || n + 4 > data.length) return false;
  try {
    const { format, meta, map, sizes } = JSON.parse(
      data.toString("utf8", 4, n + 4),
    );
    if (
      format !== "BRG1" ||
      meta.id !== id ||
      meta.schema !== 1 ||
      meta.share !== true ||
      !meta.end ||
      meta.personal ||
      !Array.isArray(map.blocks) ||
      !Array.isArray(sizes) ||
      !sizes.length ||
      sizes.length > 1024
    )
      return false;
    let offset = n + 4;
    for (const size of sizes) {
      if (
        !Number.isSafeInteger(size) ||
        size < 18 ||
        data[offset] !== 31 ||
        data[offset + 1] !== 139
      )
        return false;
      offset += size;
    }
    return offset === data.length;
  } catch {
    return false;
  }
}

export function uploader(origin, write) {
  if (!origin || new URL(origin).origin !== origin)
    throw Error("Set GAME_ORIGIN to an exact origin");
  let credits = 32,
    last = Date.now();
  return createServer(async (req, res) => {
    const end = (code, data = "") => {
      res.writeHead(code, {
        "Cache-Control": "no-store",
        "Content-Type": "application/json",
      });
      res.end(data);
    };
    if (req.url === "/health" && req.method === "GET") return end(200, "{}");
    const id = route.exec(req.url)?.[1];
    if (!id || req.headers.origin !== origin) return end(403);
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "PUT");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return end(204);
    if (
      req.method !== "PUT" ||
      req.headers["content-type"] !== "application/octet-stream"
    )
      return end(415);
    const length = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(length) || length <= 4 || length > maxBytes)
      return end(413);
    const now = Date.now();
    credits = Math.min(32, credits + (now - last) / 1000);
    last = now;
    if (credits < 1) return end(429);
    credits--;
    try {
      const bytes = Buffer.alloc(length);
      let offset = 0;
      for await (const chunk of req) {
        if (offset + chunk.length > length) return end(413);
        offset += chunk.copy(bytes, offset);
      }
      if (offset !== length || !valid(bytes, id)) return end(400);
      await write(id, bytes);
      end(200, JSON.stringify({ id }));
    } catch {
      end(503);
    }
  });
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  uploader(
    process.env.GAME_ORIGIN,
    driveWriter(async () =>
      JSON.parse(await readFile("/secrets/drive.json", "utf8")),
    ),
  ).listen(Number(process.env.PORT || 8080), "0.0.0.0");
}
