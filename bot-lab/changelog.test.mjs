import test from "node:test";
import assert from "node:assert/strict";
import { comparison, diff } from "./changelog.js";
const run = (id, variant, config = {}) => ({
  id,
  config: {
    variant,
    group: "g",
    seed: 601,
    v3: true,
    architecture: "MAPPO",
    ...config,
  },
});
test("historical comparisons stay within experiment and seed", () => {
  const a = run("a", "v32_visible"),
    b = run("b", "v32");
  const others = [
    run("c", "v32", { seed: 602 }),
    run("d", "v32", { group: "earlier" }),
  ];
  assert.equal(comparison(a, [b, ...others]).base, b);
  assert.equal(comparison(a, [b, run("e", "v32")]).base, null);
  assert.equal(
    comparison(run("x", "custom", { comparison_run: "d" }), others).base,
    others[1],
  );
});
test("initialization and recorded controls are distinct", () => {
  const b = run("b", "prior");
  assert.equal(
    comparison(run("a", "unknown", { warm_start: "b" }), [b]).reason,
    "Initialization only",
  );
  assert.equal(
    comparison(
      run("a", "unknown", { warm_start: "b", comparison_variant: "missing" }),
      [b],
    ).base,
    null,
  );
});
test("config diff includes unknown settings, missing keys and array order", () => {
  const d = diff(
    { variant: "a", x: [1, 2], z: { a: 1, b: 2 } },
    { x: [2, 1], z: { b: 2, a: 1 }, flag: false },
  );
  assert.deepEqual(
    d.map((r) => r.key),
    ["flag", "variant", "x"],
  );
  assert.equal(d[1].metadata, true);
});
