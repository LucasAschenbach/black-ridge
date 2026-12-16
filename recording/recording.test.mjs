import test from "node:test";
import assert from "node:assert/strict";
import { archive, compress, unpack } from "./codec.js";
import { shouldUpload, evictionPlan } from "./storage.js";
import { MatchCapture } from "./server.js";
import { Simulation } from "../multiplayer/simulation.js";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
test("column archives preserve missing data, signed input, IDs, sparse events and future fields", async () => {
  const rows = [
    { id: -1, us: 3e9, dx: -40000, mask: 65536, a: 0, event: "x" },
    { id: 0, us: 2, a: null, event: "y", later: 0.125 },
  ];
  const raw = archive({ id: 1 }, {}, [
    await compress({ inputs: rows }),
    await compress({ inputs: [{ id: 3, added: 4 }] }),
  ]);
  const { streams } = await unpack(raw);
  assert.deepEqual(streams.inputs, [
    { ...rows[0], later: null },
    { ...rows[1], dx: null, mask: null },
    { id: 3, added: 4 },
  ]);
  await assert.rejects(unpack(raw.slice(0, raw.size - 5)));
});
test("server capture requires every human, stops on revocation and excludes private fields", async () => {
  const dir = await mkdtemp(join(tmpdir(), "brg-"));
  const c = new MatchCapture(dir),
    s = new Simulation();
  const seats = new Map([
    [1, s.join(0)],
    [2, s.join(1)],
  ]);
  seats.get(1).stats.name = "PrivateIdentifier";
  const tick = () => {
    s.advance();
    s.advance();
    s.advance();
    const f = s.snapshot();
    c.frame(seats, s, f);
    return f.capture;
  };
  c.vote(1, { allow: true, share: true });
  assert(!tick());
  c.vote(2, { allow: true });
  const session = tick();
  assert.equal(session.share, false);
  assert.equal(tick().id, session.id);
  c.vote(2, { allow: false });
  assert(!tick());
  for (let i = 0; i < 100 && c.pending; i++) await wait(10);
  const files = await readdir(dir);
  assert.equal(files.length, 1);
  const data = await unpack(new Blob([await readFile(join(dir, files[0]))]));
  assert.equal(data.streams.world.length, 16);
  assert(!JSON.stringify(data).includes("PrivateIdentifier"));
  assert(data.streams.world.some((a) => a.intent));
  c.vote(2, { allow: true, share: true });
  assert(tick().share);
  seats.delete(1);
  assert(!tick());
});

test("automatic uploads respect receipts, destination and multiplayer consent", () => {
  const endpoint = "https://game.example/recordings";
  const solo = { online: false, end: "leave", share: false };
  assert(shouldUpload(solo, endpoint));
  assert(!shouldUpload(solo, ""));
  assert(
    shouldUpload(
      { ...solo, online: true, session: "team", share: true, endpoint },
      endpoint,
    ),
  );
  for (const change of [
    { online: true },
    { online: undefined },
    { personal: true },
    { session: "multiplayer" },
    { share: true },
    { end: undefined },
    { copiedTo: endpoint },
    { copiedTo: "another-archive" },
    { endpoint: "another-archive" },
    { personal: true, share: true, endpoint },
  ])
    assert.equal(shouldUpload({ ...solo, ...change }, endpoint), false);
});

test("eviction is oldest-first, atomic and protects all active sessions", () => {
  const rows = [
    { id: "new", created: 3, bytes: 15, end: "win" },
    { id: "other tab", created: 0, bytes: 5 },
    { id: "old", created: 1, bytes: 5, end: "leave" },
    { id: "current", created: 2, bytes: 5 },
  ];
  assert.deepEqual([...evictionPlan(rows, "current", 0, 30)], []);
  assert.deepEqual([...evictionPlan(rows, "current", 5, 30)], ["old"]);
  assert.deepEqual([...evictionPlan(rows, "current", 6, 30)], ["old", "new"]);
  assert.equal(evictionPlan(rows, "current", 21, 30), null);
});
