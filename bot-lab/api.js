import { receiveRecording } from "../tools/collect-recordings.mjs";
import { activeDir, fields, plan, createField } from "./fields.js";
import { results, lastMetric, tournament } from "./results.js";
import { execFile, fork } from "node:child_process";
import {
  openSync,
  closeSync,
  existsSync,
  readFileSync,
  readdirSync,
} from "node:fs";
const root = ".bot-lab/";
const read = (p) => readFileSync(root + p, "utf8");
const data = (p) => JSON.parse(read(p));
const optional = (p, none) => (existsSync(root + p) ? data(p) : none);
const valid = /^\d{8}-\d{6}-[a-f0-9]{6}$/;
let starting = false;
function launch(args, res, key) {
  const fd = openSync(args[1] + "/extensions.log", "a");
  try {
    const child = fork("training/tournament.mjs", args, {
      detached: true,
      execArgv: [],
      stdio: ["ignore", fd, fd, "ipc"],
    });
    starting = true;
    let answered = false;
    function reply(ok) {
      if (answered) return;
      answered = true;
      starting = false;
      if (res.writableEnded) return;
      res.statusCode = ok ? 202 : 409;
      res.end(JSON.stringify({ started: ok, key }));
    }
    child.once("error", () => reply(false));
    child.once("exit", () => reply(false));
    child.once("message", (m) => reply(m.started === true));
    child.unref();
  } finally {
    closeSync(fd);
  }
}
export function api(server) {
  server.middlewares.use(
    "/api/lab/replays",
    receiveRecording(root + "raw", null, true),
  );
  server.middlewares.use("/api/lab", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    if (
      !/^127\.0\.0\.1:\d+$/.test(req.headers.host) ||
      (req.method !== "GET" &&
        !(
          req.method === "POST" &&
          req.headers.origin === "http://" + req.headers.host &&
          req.headers["sec-fetch-site"] === "same-origin" &&
          req.headers["x-lab-confirm"] === "add-to-tournament"
        )) ||
      (req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host) ||
      (req.headers["sec-fetch-site"] &&
        !["same-origin", "none"].includes(req.headers["sec-fetch-site"]))
    ) {
      res.statusCode = 403;
      return res.end("{}");
    }
    try {
      if (req.method === "POST" && starting) {
        res.statusCode = 409;
        return res.end(JSON.stringify({ error: "A tournament is starting." }));
      }
      const path = req.url.slice(1);
      const [, action, id] = path.split("/");
      if (
        (path.startsWith("tournament/plan?") && req.method === "GET") ||
        (path.startsWith("tournament/create?") && req.method === "POST")
      ) {
        const query = new URLSearchParams(path.split("?")[1]);
        const target = query.get("target") || "";
        const refs = (query.get("models") || "").split(",");
        try {
          if (req.method === "GET")
            return res.end(
              JSON.stringify(plan(refs, undefined, target).preview),
            );
          const { key, out, missing } = createField(
            refs,
            query.get("title"),
            query.get("token"),
            undefined,
            target,
          );
          if (!missing) return res.end(JSON.stringify({ key, started: false }));
          return launch(["-", out, "8", "--resume"], res, key);
        } catch (e) {
          res.statusCode = 409;
          return res.end(
            JSON.stringify({
              error: e.code
                ? "Unable to read a checkpoint. Refresh the selection."
                : e.message,
            }),
          );
        }
      }
      if (req.method === "GET" && path === "tournament/fields")
        return res.end(JSON.stringify(fields()));
      if (req.method !== "GET") {
        res.statusCode = 403;
        return res.end("{}");
      }
      if (
        path === "tournament" ||
        /^tournament\/(round-robin-601|field-[0-9a-f]{16})$/.test(path)
      ) {
        const key = action || fields()[0]?.key;
        return res.end(
          JSON.stringify(
            key ? tournament(activeDir(".bot-lab", key) + "/") : null,
          ),
        );
      }
      if (path === "results") return res.end(JSON.stringify(results()));
      if (path.startsWith("exports/") && valid.test(path.slice(8))) {
        const dir = "runs/" + path.slice(8) + "/";
        const files = readdirSync(root + dir).filter((f) =>
          /^(model|best|last|actor-\d+|epoch-\d+)\.json$/.test(f),
        );
        const snapshots = files
          .map((file) => {
            const number = file.match(/-(\d+)\.json$/);
            const step = number ? Number(number[1]) : data(dir + file).epoch;
            return { file, step };
          })
          .sort(
            (a, b) =>
              Number(b.file === "model.json") -
                Number(a.file === "model.json") || b.step - a.step,
          );
        return res.end(JSON.stringify(snapshots));
      }
      if (path.startsWith("history/") && valid.test(path.slice(8))) {
        const file = "runs/" + path.slice(8) + "/metrics.jsonl";
        const lines = existsSync(root + file)
          ? read(file).split("\n").slice(0, -1)
          : [];
        // Preserve the actual seed blocks so charts can compare the same games
        // across checkpoints without treating side swaps as independent trials.
        const history = lines.map((line) => {
          if (!line.includes('"eval/tdm_points"')) return line;
          const row = JSON.parse(line);
          if (!Number.isInteger(row.update)) return line;
          row.matches = {};
          for (const [key, prefix] of [
            ["baseline", "baseline"],
            ["novel", "novel"],
            ["static", "static"],
            ["joint", "joint"],
            ["initial", "initial"],
            ["eval", "league"],
          ]) {
            if (row[key + "/hardpoint_points"] == null) continue;
            const games = optional(
              "runs/" +
                path.slice(8) +
                "/" +
                prefix +
                "-" +
                row.update +
                ".json",
              [],
            );
            row.matches[key] = games.map(
              ({ seed, mode, side, margin, placement }) => ({
                placement,
                seed,
                mode,
                side,
                margin,
              }),
            );
          }
          return JSON.stringify(row);
        });
        return res.end("[" + history.join(",") + "]");
      }
      if (path === "index") {
        const current = existsSync(root + "datasets/current")
          ? read("datasets/current").trim()
          : null;
        const dataset = current
          ? data("datasets/" + current + "/manifest.json")
          : null;
        const runs = (
          existsSync(root + "runs") ? readdirSync(root + "runs") : []
        )
          .filter(
            (id) =>
              valid.test(id) &&
              existsSync(root + "runs/" + id + "/config.json"),
          )
          .sort()
          .reverse()
          .map((id) => {
            const p = "runs/" + id + "/";
            const last = existsSync(root + p + "metrics.jsonl")
              ? lastMetric(root + p + "metrics.jsonl")
              : {};
            const probe = optional(p + "encounters.json", null);
            return {
              id,
              encounters: probe && { epoch: probe.epoch, stats: probe.stats },
              ready:
                existsSync(root + p + "model.json") &&
                existsSync(root + p + "probe.json"),
              last,
              config: data(p + "config.json"),
              diagnostic: optional(p + "diagnostic.json", null),
              evaluation: optional(p + "evaluation.json", []),
              link: optional(p + "link.json", null),
            };
          });
        return res.end(JSON.stringify({ runs, dataset }));
      }
      if (/^clip\/[a-f0-9]{64}$/.test(path)) {
        return execFile(
          "training/.venv/bin/python",
          ["training/inspect_clip.py", path.slice(5)],
          { timeout: 15000, maxBuffer: 32 * 1024 * 1024 },
          (err, data) => {
            if (err) {
              res.statusCode = 404;
              res.end("[]");
            } else res.end(data);
          },
        );
      }
      if (valid.test(path))
        return res.end(read("runs/" + path + "/model.json"));
    } catch {
      res.statusCode = 500;
      return res.end("{}");
    }
    res.statusCode = 404;
    res.end("{}");
  });
}
