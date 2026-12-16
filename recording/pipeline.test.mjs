import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  const origin = "http://127.0.0.1:5173";
  await p.goto(origin + "/credits.html");
  let uploads = 0;
  let rejectNext = true;
  await p.route("**/synthetic-uploads/*.brg", async (r) => {
    const id = r.request().url().split("/").pop().split(".")[0];
    uploads++;
    const fail = rejectNext;
    rejectNext = false;
    await r.fulfill({ json: { id: fail ? "no-receipt" : id } });
  });
  const result = await p.evaluate(async () => {
    const { list, download, remove, save } =
      await import("/recording/storage.js");
    const { unpack } = await import("/recording/codec.js");
    const worker = new Worker("/recording/worker.js", { type: "module" });
    const send = (msg) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("worker timeout")), 5000);
        worker.onmessage = (e) => {
          clearTimeout(timer);
          resolve(e.data);
        };
        worker.postMessage(msg);
      });
    const id = crypto.randomUUID(),
      endpoint = location.origin + "/synthetic-uploads";
    const message = {
      meta: { id, count: 0, share: true, endpoint },
      map: { blocks: [] },
      streams: { inputs: [{ us: 1, mask: 4 }] },
      budget: 50000,
    };
    await send(message);
    const partial = await unpack(await download(id));
    const full = await save(
      { ...message.meta, count: 1 },
      null,
      new Blob(["test"]),
      1,
    );
    message.meta.count = 1;
    message.meta.end = "leave";
    await send(message);
    await send({ uploadURL: endpoint, deleteAfterUpload: true });
    const retained = (await list()).length;
    await send({ uploadURL: endpoint, deleteAfterUpload: true });
    return [
      partial.streams.inputs[0].mask,
      full,
      retained,
      (await list()).length,
    ];
  });
  assert.deepEqual(result, [4, false, 1, 0]);
  assert.equal(uploads, 2);
  rejectNext = true;
  const checks = await p.evaluate(async () => {
    const { save, list, download, trim, queueSolo } =
      await import("/recording/storage.js");
    const { compress, unpack } = await import("/recording/codec.js");
    const chunk = await compress({ inputs: [{ us: 2, dx: 1 }] }),
      map = { blocks: [{}] };
    const put = (id, created, n) =>
      save(
        {
          id,
          created,
          count: 0,
          online: false,
          end: "win",
          mapHash: "sharedMap",
        },
        map,
        chunk,
        n * chunk.size,
      );
    await put("old", 1, 2);
    await put("middle", 2, 2);
    await put("new", 3, 2);
    const ids = async () => (await list()).map((r) => r.id);
    const first = await ids();
    const gone = !(await download("old"));
    const kept = (await unpack(await download("middle"))).streams.inputs[0].dx;
    const endpoint = location.origin + "/synthetic-uploads";
    await queueSolo(first, endpoint);
    const uploader = new Worker("/recording/worker.js", { type: "module" });
    const cycle = (key) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("queue timeout")), 5000);
        uploader.onmessage = ({ data }) => {
          if (data[key]) {
            clearTimeout(timer);
            resolve();
          }
        };
        uploader.postMessage({ uploadURL: endpoint, deleteAfterUpload: true });
      });
    await cycle("notice");
    const pending = await ids();
    await cycle("updated");
    const final = await ids();
    await put("a", 4, 2);
    await put("b", 5, 2);
    await trim(chunk.size);
    return { first, gone, kept, pending, final, trimmed: await ids() };
  });
  assert.deepEqual(checks, {
    first: ["new", "middle"],
    gone: true,
    kept: 1,
    pending: ["middle"],
    final: [],
    trimmed: ["b"],
  });
  assert.equal(uploads, 5);
  const recovered = await p.evaluate(async () => {
    const { list } = await import("/recording/storage.js");
    const start = () => new Worker("/recording/worker.js", { type: "module" });
    const send = (worker, data) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("recovery timeout")), 5000);
        worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          resolve(data);
        };
        worker.postMessage(data);
      });
    const owner = start(),
      id = crypto.randomUUID();
    await send(owner, {
      meta: { id, count: 0, created: Date.now() },
      map: { blocks: [] },
      streams: { inputs: [{ dx: 1 }] },
      budget: 4096,
    });
    const probe = async () => {
      const worker = start();
      await send(worker, { uploadURL: "", trimBudget: 4096 });
      worker.terminate();
      return (await list()).find((r) => r.id === id)?.end || "open";
    };
    const active = await probe();
    owner.terminate();
    await navigator.locks.request("ridge-replay:" + id, () => {});
    return [active, await probe()];
  });
  assert.deepEqual(recovered, ["open", "interrupted"]);
  console.log(
    "Rotation, shared map retention, manual queue, failure isolation and trimming passed.",
  );
  console.log(
    "Recovered partial checkpoint, refused over-budget write, retried failed receipt and removed acknowledged copy.",
  );
} finally {
  await browser.close();
}
