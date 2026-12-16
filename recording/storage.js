import { archive } from "./codec.js";
let connection;
function db() {
  return (connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("black-ridge-recordings", 1);
    request.onupgradeneeded = () => {
      for (const name of ["matches", "chunks", "maps"])
        request.result.createObjectStore(name);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  }));
}
async function use(write, fn) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(
      ["matches", "chunks", "maps"],
      write ? "readwrite" : "readonly",
    );
    const stores = ["matches", "chunks", "maps"].map((k) => tx.objectStore(k));
    tx.onabort = () =>
      reject(tx.error ?? Error("Recording transaction aborted"));
    const done = fn(...stores);
    tx.oncomplete = () => resolve(done?.());
  });
}
const range = (id) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);
export const list = () =>
  use(false, (m) => {
    const r = m.getAll();
    return () => r.result.sort((a, b) => b.created - a.created);
  });
export function remove(id) {
  return use(true, (m, c, maps) => {
    const all = m.getAll();
    all.onsuccess = () => {
      const rows = all.result,
        row = rows.find((r) => r.id === id);
      if (row && !rows.some((r) => r.id !== id && r.mapHash === row.mapHash))
        maps.delete(row.mapHash);
      m.delete(id);
      c.delete(range(id));
    };
  });
}
// Compute the whole eviction plan before deleting anything. Never evict
// another live tab's checkpoint, or discard history for an impossible write.
export function evictionPlan(rows, id, additional, budget) {
  let excess = rows.reduce((sum, row) => sum + row.bytes, additional) - budget;
  const victims = new Set();
  if (excess <= 0) return victims;
  const candidates = rows
    .filter((r) => r.id !== id && r.end)
    .sort((a, b) => a.created - b.created || a.updated - b.updated);
  for (const row of candidates) {
    victims.add(row.id);
    excess -= row.bytes;
    if (excess <= 0) return victims;
  }
  return null;
}
function evict(rows, victims, m, c, maps, keepMap) {
  if (!victims.size) return;
  const retained = new Set(
    rows.filter((r) => !victims.has(r.id)).map((r) => r.mapHash),
  );
  if (keepMap) retained.add(keepMap);
  for (const row of rows)
    if (victims.has(row.id)) {
      m.delete(row.id);
      c.delete(range(row.id));
      if (row.mapHash && !retained.has(row.mapHash)) maps.delete(row.mapHash);
    }
}
export function trim(budget) {
  return use(true, (m, c, maps) => {
    const all = m.getAll();
    all.onsuccess = () => {
      const rows = all.result;
      const victims = evictionPlan(rows, null, 0, budget);
      if (victims) evict(rows, victims, m, c, maps);
    };
  });
}
export function finishInterrupted(id, count) {
  return use(true, (m) => {
    const row = m.get(id);
    row.onsuccess = () => {
      const meta = row.result;
      if (meta && !meta.end && meta.count === count)
        m.put({ ...meta, end: "interrupted" }, id);
    };
  });
}
export function save(meta, map, chunk, budget) {
  return use(true, (m, c, maps) => {
    const all = m.getAll();
    let ok = false;
    all.onsuccess = () => {
      const rows = all.result,
        old = rows.find((r) => r.id === meta.id);
      if ((old?.count ?? 0) !== meta.count) return;
      if (old?.end) return;
      const victims = evictionPlan(rows, meta.id, chunk.size, budget);
      if (!victims) return;
      evict(rows, victims, m, c, maps, meta.mapHash);
      const next = {
        ...meta,
        count: meta.count + 1,
        bytes: (old?.bytes ?? 0) + chunk.size,
        updated: Date.now(),
      };
      if (map) maps.put(map, meta.mapHash);
      c.add(chunk, [meta.id, meta.count]);
      m.put(next, meta.id);
      ok = true;
    };
    return () => ok;
  });
}
export function markUploaded(id, endpoint) {
  return use(true, (m) => {
    const request = m.get(id);
    request.onsuccess = () => {
      const row = request.result;
      if (row?.share && row.endpoint === endpoint)
        m.put({ ...row, share: false, copiedTo: endpoint }, id);
    };
  });
}
export function canCopy(row, endpoint) {
  return (
    row.online === false &&
    !row.personal &&
    !row.session &&
    !row.share &&
    !!row.end &&
    row.copiedTo !== endpoint
  );
}
export function queueSolo(ids, endpoint) {
  return use(true, (m) => {
    for (const id of ids) {
      const request = m.get(id);
      request.onsuccess = () => {
        const row = request.result;
        if (row && canCopy(row, endpoint))
          m.put({ ...row, share: true, endpoint }, id);
      };
    }
  });
}
export function download(id) {
  return use(false, (m, c, maps) => {
    const meta = m.get(id),
      chunks = c.getAll(range(id));
    let map;
    meta.onsuccess = () => {
      if (meta.result) map = maps.get(meta.result.mapHash);
    };
    return () => map?.result && archive(meta.result, map.result, chunks.result);
  });
}
