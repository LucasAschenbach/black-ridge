import assert from "node:assert/strict";

import { makeField } from "../src/game/navigation.js";

export function checkSpillway(blocks) {
  const open = (x, z, radius = 0.4) =>
    !blocks.some(
      (b) =>
        b.h > 0 &&
        Math.abs(x - b.x) < radius + b.w &&
        Math.abs(z - b.z) < radius + b.d,
    );

  const field = makeField(open);
  field.refresh(0, 19);
  for (const [x, z] of [
    [-26, 1],
    [-26, 10],
    [-26, -10],
    [-18, 18],
    [20, -7],
    [21, 4],
    [20, -14],
    [23, -7],
  ])
    assert(field.reachable(x, z), `yard route blocked at ${x},${z}`);

  assert.equal(
    open(27, -6, 0.4),
    false,
    "long spillway wall omitted from collision blocks",
  );
  assert.equal(
    open(24, -18, 0.4),
    false,
    "north spillway cap omitted from collision blocks",
  );
  assert.equal(
    open(24, 6, 0.4),
    false,
    "south spillway cap omitted from collision blocks",
  );
  assert(open(23, -7, 0.4), "walkable spillway lane unexpectedly obstructed");
}
