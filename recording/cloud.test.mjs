import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { uploader } from "./cloud/uploader.mjs";
import { archive, compress } from "./codec.js";
import { Readable } from "node:stream";
test("cloud upload accepts only finished shareable BRG1, acknowledges identical retries and preserves failures", async () => {
  const id = randomUUID(),
    origin = "https://game.example",
    writes = [];
  let status = 200;
  const write = async (id, bytes) => {
    writes.push(id);
    if (status === 500) throw Error("Storage unavailable");
  };
  const server = uploader(origin, write);
  const chunk = await compress({ inputs: [{ dx: 1 }] });
  const send = async (meta = {}, source = origin, method = "PUT") => {
    const file = archive(
      { schema: 1, id, end: "leave", share: true, ...meta },
      { blocks: [] },
      [chunk],
    );
    const req = Readable.from([Buffer.from(await file.arrayBuffer())]);
    Object.assign(req, {
      url: "/recordings/" + id + ".brg",
      method,
      headers: {
        origin: source,
        "content-length": file.size,
        "content-type": "application/octet-stream",
      },
    });
    const res = {
      writeHead(code) {
        this.code = code;
      },
      setHeader() {},
      end(body) {
        this.body = body;
      },
    };
    await server.listeners("request")[0](req, res);
    return res;
  };
  assert.equal((await send({}, origin, "OPTIONS")).code, 204);
  assert.equal((await send({}, "https://other.example")).code, 403);
  for (const bad of [
    { share: false },
    { end: null },
    { personal: true },
    { id: randomUUID() },
  ])
    assert.equal((await send(bad)).code, 400);
  assert.equal(writes.length, 0);
  assert.equal(JSON.parse((await send()).body).id, id);
  status = 412;
  assert.equal((await send()).code, 200);
  assert.equal(writes[0], writes[1]);
  status = 500;
  assert.equal((await send()).code, 503);
});
import { driveWriter } from "./cloud/drive.mjs";
import { createHash } from "node:crypto";
test("Drive limits access to the app, pins its destination and checks receipts", async () => {
  const bytes = Buffer.from("test"),
    id = randomUUID();
  const file = {
    size: "4",
    md5Checksum: createHash("md5").update(bytes).digest("hex"),
  };
  let exists = false,
    puts = 0,
    scope = "https://www.googleapis.com/auth/drive.file";
  const load = async () => ({
    client_id: "test",
    client_secret: "test",
    refresh_token: "mock",
    folder: "private-folder",
  });
  const request = async (url, opts) => {
    if (String(url).includes("oauth2.googleapis.com"))
      return Response.json({ access_token: "mock", expires_in: 3600, scope });
    assert.equal(opts.headers.Authorization, "Bearer mock");
    if (opts.method === "POST") {
      const meta = JSON.parse(opts.body);
      assert.deepEqual(meta.parents, ["private-folder"]);
      assert.equal(meta.name, id + ".brg");
      return new Response(null, {
        headers: { location: "https://www.googleapis.com/upload/test" },
      });
    }
    if (opts.method === "PUT") {
      puts++;
      exists = true;
      return Response.json(file);
    }
    assert(url.searchParams.get("q").includes("'private-folder' in parents"));
    return Response.json({ files: exists ? [file] : [] });
  };
  const write = driveWriter(load, request);
  await Promise.all([write(id, bytes), write(id, bytes)]);
  assert.equal(puts, 1);
  await assert.rejects(write(id, Buffer.from("different")));
  scope = "https://www.googleapis.com/auth/drive";
  await assert.rejects(driveWriter(load, request)(id, bytes));
});
