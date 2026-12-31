import { feedbackNames, feedbackVersion } from "./feedback.js";
import { names, buttons, version } from "./interface.js";
import { strategyWidth, modeWidth } from "./strategy.js";
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
function sampleCamera(logits, bins, offset, random) {
  let max = -Infinity;
  for (let i = 0; i < bins.length; i++) max = Math.max(max, logits[offset + i]);
  const weights = bins.map((_, i) => Math.exp(logits[offset + i] - max));
  let r = random() * weights.reduce((sum, p) => sum + p, 0);
  for (let i = 0; i < bins.length; i++) {
    r -= weights[i];
    if (r < 0) return bins[i];
  }
  return bins.at(-1);
}
function linear(w, b, x) {
  return w.map((row, i) => {
    let v = b[i];
    for (let j = 0; j < x.length; j++) v += row[j] * x[j];
    return v;
  });
}
// Only the immutable model and public configuration are shared. Each
// controller retains its own recurrent state, action history and sampler.
const strategies = new WeakMap();
function matching(a, b) {
  if (a[0] !== b[0] || a[1] !== b[1]) return false;
  for (let i = 16; i < 54; i++) if (a[i] !== b[i]) return false;
  for (let i = 56; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function strategy(model, state) {
  let cache = strategies.get(model);
  if (!cache) strategies.set(model, (cache = new Map()));
  const key = [
    state[0],
    state[1],
    ...state.slice(16, 54),
    ...state.slice(56),
  ].join(",");
  if (cache.has(key)) return cache.get(key);
  const w = model.weights;
  function layer(name, x) {
    const prefix = "strategy." + name;
    return linear(w[prefix + ".weight"], w[prefix + ".bias"], x).map(Math.tanh);
  }
  const encode = (name, x) => layer(name + ".2", layer(name + ".0", x));
  const embedding = encode("combine", [
    state[0],
    state[1],
    ...encode("weapon", state.slice(16, 32)),
    ...encode("weapon", state.slice(32, 48)),
    ...encode("rules", [...state.slice(48, 54), ...state.slice(56)]),
  ]);
  const values = layer("out", embedding);
  const half = values.length / 2;
  const result = {
    scale: values.slice(0, half).map((v) => 1 + v),
    bias: values.slice(half),
  };
  if (cache.size >= 128) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}
// PyTorch packs the reset/update/new gates in this order. One hidden state per life.
export function policy(model, random = Math.random) {
  const { schema, hidden: n, weights: w } = model;
  const hud = schema.version === feedbackVersion;
  const lstm = model.architecture === "LSTM";
  const strategic = !!model.selfplay?.strategic;
  const extension = model.selfplay?.multimode ? modeWidth : 0;
  const bins = model.selfplay?.camera_bins;
  if (
    bins &&
    (!strategic ||
      bins.length !== 2 ||
      bins[0].length !== bins[1].length ||
      bins[0].length * 2 + 15 !== w["head.bias"].length)
  )
    throw Error("Incompatible camera distribution");
  if (
    (!hud && schema.version !== version) ||
    (lstm && model.selfplay && !strategic) ||
    (strategic && (!lstm || !hud || !model.selfplay.film)) ||
    schema.names.join() !==
      (hud ? [...names, ...feedbackNames] : names).join() ||
    schema.buttons.join() !== buttons.join() ||
    !Number.isInteger(n) ||
    n < 1 ||
    n > 512
  )
    throw Error("Incompatible policy");
  const cell = lstm ? Array(n).fill(0) : null;
  const h = Array(n).fill(0);
  let phase = 0,
    thresholds;
  let lastConfig, film;
  let previous = Array(17).fill(0);
  function adapt(x, extra) {
    const pooled = Array(16).fill(0);
    let sum = 0;
    for (let i = 0; i < 56; i += 8) {
      if (!extra[i]) continue;
      if (model.selfplay.visible_enemies && extra[i] > 0 && extra[i + 1] < 1)
        continue;
      const z = linear(
        w["entities.encode.weight"],
        w["entities.encode.bias"],
        extra.slice(i, i + 8),
      ).map(Math.tanh);
      const weight = model.selfplay.mean_pool
        ? 1
        : Math.exp(
            linear(w["entities.score.weight"], w["entities.score.bias"], z)[0],
          );
      sum += weight;
      for (let j = 0; j < 16; j++) pooled[j] += weight * z[j];
    }
    const delta = linear(
      w["entities.project.weight"],
      w["entities.project.bias"],
      [...pooled.map((v) => v / (sum || 1)), ...extra.slice(56, 72)],
    );
    return x.slice(0, 65).map((v, i) => v + (delta[i] ?? 0));
  }
  function logits(x, extra) {
    let feedback;
    if (strategic) {
      if (x.length === 199 + strategyWidth + extension) {
        // Packed Python parity probe.
        extra = [...x.slice(65, 193), ...x.slice(199)];
        feedback = x.slice(193, 199);
        x = x.slice(0, 65);
      } else {
        if (x.length !== 54 && x.length !== 71)
          throw Error("Missing LSTM sensor inputs");
        feedback = x.slice(48, 54);
        x = [...x.slice(0, 48), ...(x.length === 71 ? x.slice(54) : previous)];
      }
    } else if (model.selfplay && x.length === names.length)
      x = [...x, ...previous];
    if (bins) {
      // Canonical yaw is positive left. Keep the simulator and old exports unchanged.
      x[34] *= -1;
      feedback[2] *= -1;
      extra = extra.slice();
      for (const start of [128, 136, 144]) {
        for (let i = 1; i < 4; i++) {
          const a = start + i,
            b = start + 8 - i;
          [extra[a], extra[b]] = [extra[b], extra[a]];
        }
      }
      extra[174] *= -1;
      extra[180] *= -1;
    }
    let weapons;
    if (model.selfplay?.weapons) {
      const width = strategic
        ? 56 + strategyWidth + extension
        : model.selfplay.robust
          ? 64
          : model.selfplay.adaptive
            ? 56
            : 16;
      extra ??=
        x.length === 137 + width ? x.slice(65) : Array(72 + width).fill(0);
      weapons = extra.slice(72, 128);
      if (extra.length !== 72 + width) throw Error("Missing weapon state");
    }
    if (model.selfplay?.entities)
      x = adapt(
        x,
        extra ?? (x.length === 137 ? x.slice(65) : Array(72).fill(0)),
      );
    if (weapons) {
      if (model.selfplay.film) {
        const config = strategic
          ? [
              ...weapons,
              ...extra.slice(128 + strategyWidth - 6, 128 + strategyWidth),
            ]
          : weapons;
        if (!lastConfig || !matching(lastConfig, config)) {
          film = strategy(model, config);
          lastConfig = config;
        }
        const dynamic = [...weapons.slice(2, 16), weapons[54], weapons[55]];
        if (model.selfplay.robust || strategic)
          dynamic.push(...extra.slice(128));
        const delta = linear(w["loadout.weight"], Array(48).fill(0), dynamic);
        for (let i = 0; i < 48; i++)
          x[i] = x[i] * film.scale[i] + film.bias[i] + delta[i];
      } else {
        const delta = linear(w["loadout.weight"], Array(48).fill(0), weapons);
        for (let i = 0; i < 48; i++) x[i] += delta[i];
      }
    }
    if (lstm) {
      if (strategic) x = [...x.slice(0, 48), ...feedback, ...x.slice(48)];
      const u = linear(w["lstm.weight_ih_l0"], w["lstm.bias_ih_l0"], x);
      const v = linear(w["lstm.weight_hh_l0"], w["lstm.bias_hh_l0"], h);
      // PyTorch gate order is input, forget, candidate, output.
      for (let i = 0; i < n; i++) {
        cell[i] =
          sigmoid(u[n + i] + v[n + i]) * cell[i] +
          sigmoid(u[i] + v[i]) * Math.tanh(u[2 * n + i] + v[2 * n + i]);
        h[i] = sigmoid(u[3 * n + i] + v[3 * n + i]) * Math.tanh(cell[i]);
      }
      const out = linear(w["head.weight"], w["head.bias"], h);
      if (strategic) {
        const bias = linear(w["switch.weight"], w["switch.bias"], weapons);
        out[out.length - 4] += bias[0];
        out[out.length - 3] += bias[1];
      }
      return out;
    }
    const a = linear(w["gru.weight_ih_l0"], w["gru.bias_ih_l0"], x);
    if (film)
      for (let i = 0; i < a.length; i++)
        a[i] = a[i] * film.scale[48 + i] + film.bias[48 + i];
    const b = linear(w["gru.weight_hh_l0"], w["gru.bias_hh_l0"], h);
    for (let i = 0; i < n; i++) {
      const reset = sigmoid(a[i] + b[i]);
      const update = sigmoid(a[n + i] + b[n + i]);
      h[i] =
        h[i] * update +
        (1 - update) * Math.tanh(a[2 * n + i] + reset * b[2 * n + i]);
    }
    const out = linear(w["head.weight"], w["head.bias"], h);
    if (weapons) {
      const bias = linear(w["switch.weight"], w["switch.bias"], weapons);
      out[13] += bias[0];
      out[14] += bias[1];
    }
    return out;
  }
  return {
    logits,
    act(x, extra) {
      const out = logits(x, extra);
      const buttons = out.slice(-15);
      const probabilities = buttons.map(sigmoid);
      if (model.selfplay) {
        const keys = Array(15).fill(0);
        for (const i of [0, 2, 4, 11]) {
          const max = Math.max(0, buttons[i], buttons[i + 1]);
          const a = Math.exp(buttons[i] - max),
            b = Math.exp(buttons[i + 1] - max);
          const sum = Math.exp(-max) + a + b;
          probabilities[i] = a / sum;
          probabilities[i + 1] = b / sum;
          const r = random() * sum;
          if (r < a) keys[i] = 1;
          else if (r < a + b) keys[i + 1] = 1;
        }
        for (const i of [6, 7, 8, 9, 10, 13, 14])
          keys[i] = +(random() < probabilities[i]);
        if (bins) {
          const yaw = sampleCamera(out, bins[0], 0, random);
          const pitch = sampleCamera(out, bins[1], bins[0].length, random);
          previous = [yaw, pitch, ...keys];
          return { probabilities, values: [yaw / 20, pitch / 20, ...keys] };
        }
        const radius = Math.sqrt(-2 * Math.log(1 - random())),
          angle = 2 * Math.PI * random();
        const [yaw, pitch] = model.selfplay.aim_std;
        previous = [
          out[0] + yaw * radius * Math.cos(angle),
          out[1] + pitch * radius * Math.sin(angle),
          ...keys,
        ];
        return {
          probabilities,
          values: [previous[0] / 20, previous[1] / 20, ...keys],
        };
      }
      // Hold a random threshold for 200ms. This samples coherent key holds
      // instead of averaging competing directions to a permanent standstill.
      if (phase++ % 4 === 0) thresholds = probabilities.map(() => random());
      const keys = probabilities.map(
        (v, i) => +(v >= (i < 4 || i === 7 || i >= 13 ? thresholds[i] : 0.5)),
      );
      for (const [a, b] of [
        [0, 1],
        [2, 3],
        [4, 5],
        [11, 12],
      ])
        if (keys[a] && keys[b])
          keys[probabilities[a] > probabilities[b] ? b : a] = 0;
      return { probabilities, values: [out[0] / 20, out[1] / 20, ...keys] };
    },
  };
}
