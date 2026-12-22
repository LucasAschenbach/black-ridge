import assert from "node:assert/strict";
import test from "node:test";
import { finalStretch } from "../src/game/broadcast.js";
import { buttonCue, renderMenuCue } from "../src/audio/menu-sound.js";

test("elimination uses the last two opponents or the last thirty seconds", () => {
  assert.equal(finalStretch(90, null, 3, 0), false);
  assert.equal(finalStretch(6, null, 2, 0), true);
  assert.equal(finalStretch(89, null, 4, 120), false);
  assert.equal(finalStretch(90, null, 4, 120), true);
});
test("hardpoint uses either team's score and the match clock", () => {
  const g = { duration: 300, limit: 150, scores: [134, 134] };
  assert.equal(finalStretch(269, g), false);
  assert.equal(finalStretch(270, g), true);
  g.scores[1] = 135;
  assert.equal(finalStretch(200, g), true);
});
test("short team matches retain a final point cue", () => {
  const g = { tdm: true, duration: 300, limit: 5, scores: [3, 0] };
  assert.equal(finalStretch(100, g), false);
  g.scores[0] = 4;
  assert.equal(finalStretch(101, g), true);
});
test("menu feedback distinguishes actions and skips disabled controls", () => {
  const button = (id) => ({
    getAttribute: () => null,
    closest: (s) => s.includes(id),
    matches: (s) => s.includes(id),
  });
  for (const id of ["#operator", "#partyOperators"])
    assert.equal(buttonCue(button(id)), "operator");
  for (const id of ["#play", "#launch"])
    assert.equal(buttonCue(button(id)), "deploy");
  assert.equal(buttonCue(button("#return")), "back");
  assert.equal(buttonCue(button("#options")), "open");
  assert.equal(buttonCue(button("#mode")), "select");
  assert.equal(buttonCue({ disabled: true }), undefined);
});

test("menu transients retain headroom and the CTA carries a bass tail", () => {
  for (const sampleRate of [44100, 48000, 96000]) {
    const ctx = {
      sampleRate,
      createBuffer(_, n) {
        const samples = new Float32Array(n);
        return { getChannelData: () => samples };
      },
    };
    for (const name of [
      "hover",
      "tick",
      "select",
      "open",
      "back",
      "operator",
      "deploy",
    ]) {
      const y = renderMenuCue(ctx, name).getChannelData(0);
      assert(
        y.every((v) => Math.abs(v) < 0.91),
        name,
      );
      assert(
        y.some((v) => Math.abs(v) > 0.02),
        name,
      );
      if (name === "hover") assert(y.every((v) => Math.abs(v) < 0.06));
      if (name === "deploy") {
        const tail = y.slice(0.12 * sampleRate, 0.22 * sampleRate);
        const crossings = tail.filter(
          (v, i) => v > 0 && tail[i - 1] <= 0,
        ).length;
        assert(crossings >= 6 && crossings <= 8);
      }
    }
  }
});
