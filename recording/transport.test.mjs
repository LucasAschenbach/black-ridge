import { Client } from "colyseus.js";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const client = new Client("ws://127.0.0.1:2567");
const a = await client.create("hardpoint", { operator: 1 });
let b;
try {
  let first, second;
  a.onMessage("frame", (f) => (first = f));
  b = await client.joinById(a.roomId, { operator: 2 });
  b.onMessage("frame", (f) => (second = f));
  async function until(test) {
    for (let i = 0; i < 200 && !test(); i++) await sleep(20);
    assert(test());
  }
  a.send("record", { allow: true });
  await until(() => first?.tick > 12 && second?.tick > 12);
  assert(!first.capture && !second.capture);
  b.send("record", { allow: true });
  await until(() => first.capture && second.capture);
  assert.equal(first.capture.id, second.capture.id);
  b.send("record", { allow: false });
  await until(() => !first.capture && !second.capture);
  console.log("Unanimous consent and revocation passed on both sockets.");
} finally {
  await b?.leave();
  await a.leave();
}

import { collector } from "../tools/collect-recordings.mjs";
import { archive, compress } from "./codec.js";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
const dir = await mkdtemp(join(tmpdir(), "brg-receiver-"));
const server = collector(dir);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
  const id = randomUUID();
  const make = async (mask) =>
    archive({ id, end: "leave", share: true }, {}, [
      await compress({ inputs: [{ mask }] }),
    ]);
  const data = await make(1);
  const put = (body, origin = "http://127.0.0.1:5173") =>
    fetch("http://127.0.0.1:" + server.address().port + "/" + id + ".brg", {
      method: "PUT",
      headers: { Origin: origin },
      body,
    });
  assert.equal((await put(data, "http://example.invalid")).status, 403);
  assert.equal((await (await put(data)).json()).id, id);
  assert.equal((await put(data)).status, 200);
  assert.equal((await put(await make(2))).status, 409);
  assert.deepEqual(
    await readFile(join(dir, id + ".brg")),
    Buffer.from(await data.arrayBuffer()),
  );
  console.log("Local collector deduplication and receipt passed.");
} finally {
  server.close();
}
