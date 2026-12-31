import { readHeader, decodeBytes } from "../recording/codec.js";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { observe, label, version, names, buttons } from "./interface.js";
import { actions } from "../multiplayer/player.js";
import {
  feedbackNames,
  feedbackVersion,
  recordedFeedback,
} from "./feedback.js";
import { once } from "node:events";
const dir = ".bot-lab/raw/";
export function extract(bytes, hud = false) {
  const [{ meta: m, format, sizes }, offset] = readHeader(bytes);
  if (
    format !== "BRG1" ||
    m.schema !== 1 ||
    m.observation !== 1 ||
    m.action !== 1 ||
    m.map !== "sector07" ||
    typeof m.end !== "string" ||
    !m.end ||
    typeof m.online !== "boolean" ||
    (m.online && typeof m.session !== "string") ||
    m.personal ||
    m.share !== true ||
    m.actions?.slice(0, 16).join() !== [...actions, "aim", "fire"].join() ||
    !["tdm", "hardpoint", "elimination"].includes(m.mode) ||
    !Number.isFinite(m.created)
  )
    throw Error("unsupported");
  if (!Array.isArray(sizes) || sizes.length > 500 || offset > 131072)
    throw Error("bad archive");
  const streams = {};
  let pos = offset,
    budget = 96 * 1024 * 1024;
  for (const size of sizes) {
    if (!Number.isInteger(size) || size < 1 || pos + size > bytes.length)
      throw Error("bad size");
    const data = gunzipSync(bytes.subarray(pos, (pos += size)), {
      maxOutputLength: Math.min(budget, 8388608),
    });
    budget -= data.length;
    for (const [name, rows] of Object.entries(
      decodeBytes(new Uint8Array(data)),
    ))
      for (const row of rows) (streams[name] ??= []).push(row);
  }
  if (pos !== bytes.length) throw Error("truncated");
  const {
    inputs,
    observations: obs,
    visible = [],
    game = [],
    world,
    events = [],
  } = streams;
  if (!inputs?.length || !obs?.length || !world?.length)
    throw Error("missing streams");
  const teams = new Map(world.map((a) => [a.id, a.team]));
  const sights = new Map();
  for (const v of visible) {
    if (!sights.has(v.us)) sights.set(v.us, []);
    if (teams.has(v.id)) sights.get(v.us).push({ ...v, team: teams.get(v.id) });
  }
  const feedback = hud ? recordedFeedback(world, events, m.self) : null;
  const sounds = events.filter(
    (v) =>
      (!hud || ["footfall", "audibleShot"].includes(v.kind)) &&
      Number.isFinite(v.pan) &&
      Number.isFinite(v.gain),
  );
  let k = 0,
    g = 0,
    e = 0,
    segment = 0,
    state = {},
    rows = [],
    cut = true;
  for (let i = 0; i < obs.length - 1; i++) {
    const p = obs[i],
      q = obs[i + 1];
    while (k < inputs.length && inputs[k].us <= p.us) k++;
    const start = k;
    let taps = 0;
    while (k < inputs.length && inputs[k].us <= q.us) {
      taps |= inputs[k].pressed;
      k++;
    }
    if (
      !start ||
      start === k ||
      p.hp <= 0 ||
      q.hp <= 0 ||
      p.scoreboard ||
      q.us - p.us > 140000 ||
      q.us <= p.us ||
      q.seconds - p.seconds > 0.15
    ) {
      cut = true;
      continue;
    }
    const previous = cut ? null : obs[i - 1];
    if (cut) {
      state = {};
      segment++;
      cut = false;
    }
    while (game[g + 1]?.us <= p.us) g++;
    while (sounds[e + 1]?.us <= p.us) e++;
    const snd = sounds[e];
    let audio =
      snd && p.us >= snd.us && p.us - snd.us < (hud ? 50000 : 100000)
        ? snd
        : null;
    // The live policy gets the loudest external cue per decision.
    if (hud && audio) {
      for (let j = e - 1; j >= 0 && sounds[j].us > p.us - 50000; j--)
        if (sounds[j].gain > audio.gain) audio = sounds[j];
    }
    const point =
      m.mode === "hardpoint" && game[g]?.us <= p.us ? game[g] : null;
    const x = observe(
      p,
      sights.get(p.us) ?? [],
      point,
      state,
      p.seconds,
      audio,
    );
    if (hud)
      x.push(
        ...feedback(
          p,
          previous,
          audio && { shot: audio.kind === "audibleShot" },
        ),
      );
    const y = label(
      inputs[start - 1],
      inputs[k - 1],
      inputs[k - 1].mask | taps,
    );
    if (!y.every(Number.isFinite)) throw Error("bad controls");
    rows.push([segment, x, y]);
  }
  const first = m.online || m.checkpoint ? (game[0]?.tick ?? 0) : 0;
  if (
    !Number.isSafeInteger(first) ||
    first < 0 ||
    !inputs.every((i) => Number.isFinite(i.dt) && i.dt >= 0 && i.dt < 1)
  )
    throw Error("invalid timing");
  return {
    session: m.session,
    ...(m.checkpoint && { checkpoint: m.checkpoint, self: m.self }),
    online: m.online,
    mode: m.mode,
    created: m.created,
    first,
    end: m.end,
    secs: inputs.reduce((n, v) => n + v.dt, 0),
    rows,
  };
}
async function main() {
  const hud = process.argv.includes("--feedback");
  console.log(
    JSON.stringify(
      hud
        ? {
            version: feedbackVersion,
            names: [...names, ...feedbackNames],
            buttons,
          }
        : { version, names, buttons },
    ),
  );
  for (const file of readdirSync(dir)
    .sort()
    .filter((f) => /^[\w-]+\.brg$/.test(f))) {
    let r;
    try {
      if (statSync(dir + file).size > 16777216) throw Error("too large");
      const data = readFileSync(dir + file);
      r = {
        id: createHash("sha256").update(data).digest("hex"),
        ...extract(data, hud),
      };
    } catch (err) {
      r = { error: err.message.slice(0, 80) };
    }
    if (!process.stdout.write(JSON.stringify(r) + "\n"))
      await once(process.stdout, "drain");
  }
}
if (import.meta.main || process.argv[1]?.endsWith("/convert.mjs")) await main();
