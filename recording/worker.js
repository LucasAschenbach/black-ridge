import { uploadReplay } from "./upload.js";
import { compress } from "./codec.js";
import {
  save,
  download,
  remove,
  markUploaded,
  shouldUpload,
  list,
  trim,
  finishInterrupted,
} from "./storage.js";
let queue = Promise.resolve(),
  uploadURL = "",
  deleteAfterUpload = false,
  sending = false,
  controller;
// The lock is released by the browser when the tab or worker exits.
// Recovery can then finalize the last committed checkpoint without racing a
// suspended game in another tab.
const leases = new Map();
const lockName = (id) => "ridge-replay:" + id;
async function protect(id) {
  if (!navigator.locks || leases.has(id)) return;
  await new Promise((resolve, reject) => {
    navigator.locks
      .request(
        lockName(id),
        () =>
          new Promise((release) => {
            leases.set(id, release);
            resolve();
          }),
      )
      .catch(reject);
  });
}
function release(id) {
  leases.get(id)?.();
  leases.delete(id);
}
async function recover() {
  for (const row of await list()) {
    if (row.end) continue;
    if (row.locked && navigator.locks)
      await navigator.locks.request(
        lockName(row.id),
        { ifAvailable: true },
        (lock) => lock && finishInterrupted(row.id, row.count),
      );
    else if (!row.locked && row.updated < Date.now() - 86400000)
      await finishInterrupted(row.id, row.count);
  }
}
let rerun = false;
async function upload() {
  if (!uploadURL) return;
  if (sending) {
    rerun = true;
    return;
  }
  sending = true;
  let failed = false;
  try {
    for (const row of (await list()).reverse()) {
      if (!shouldUpload(row, uploadURL)) continue;
      const destination = uploadURL;
      try {
        const body = await download(row.id, destination);
        if (!body || !uploadURL || destination !== uploadURL) continue;
        controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 60000);
        try {
          await uploadReplay(destination, row.id, body, controller.signal);
        } finally {
          clearTimeout(timer);
          controller = null;
        }
        if (deleteAfterUpload && destination === uploadURL)
          await remove(row.id);
        else await markUploaded(row.id, destination);
        postMessage({ updated: true });
      } catch {
        if (!uploadURL) break;
        failed = true;
        if (!navigator.onLine) break;
      }
    }
  } catch {
    failed = true;
  } finally {
    sending = false;
    if (failed)
      postMessage({ notice: "Upload pending. Saved locally for retry." });
    if (rerun) {
      rerun = false;
      void upload();
    }
  }
}
setInterval(upload, 60000);
let initialized = false;
onmessage = ({ data }) => {
  if ("uploadURL" in data) {
    if (uploadURL !== data.uploadURL) controller?.abort();
    uploadURL = data.uploadURL;
    deleteAfterUpload = data.deleteAfterUpload === true;
    queue = queue
      .then(async () => {
        if (!initialized) {
          await recover();
          initialized = true;
        }
        if (data.trimBudget) await trim(data.trimBudget);
        if (data.trimBudget) postMessage({ updated: true });
        void upload();
      })
      .catch(() => postMessage({ notice: "Local storage unavailable." }));
    return;
  }
  queue = queue
    .then(async () => {
      const { meta, map, streams, budget } = data;
      await protect(meta.id);
      meta.locked = leases.has(meta.id);
      if (map) {
        const digest = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(JSON.stringify(map)),
        );
        meta.mapHash = Array.from(new Uint8Array(digest), (v) =>
          v.toString(16).padStart(2, "0"),
        ).join("");
      }
      const chunk = await compress(streams);
      if (!(await save(meta, map, chunk, budget)))
        throw Error("Recording stopped. Check the storage limit.");
      postMessage({ updated: true, id: meta.id });
      if (meta.end) {
        release(meta.id);
        void upload();
      }
    })
    .catch(async (e) => {
      release(data.meta.id);
      try {
        await finishInterrupted(data.meta.id, data.meta.count);
      } catch {}
      postMessage({ failed: data.meta.id, notice: e.message });
      void upload();
    });
};
