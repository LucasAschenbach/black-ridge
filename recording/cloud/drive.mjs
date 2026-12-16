import { createHash } from "node:crypto";
const api = "https://www.googleapis.com/drive/v3/files";
const scope = "https://www.googleapis.com/auth/drive.file";

// Exactly one server-configured destination. No path, file ID or Drive
// operation is accepted from an upload. Serialize retries on this instance.
export function driveWriter(load, request = fetch) {
  let credentials,
    access,
    expires = 0,
    queue = Promise.resolve(),
    day,
    used = 0;
  async function call(url, init = {}) {
    const reply = await request(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(25000),
      headers: { ...init.headers, Authorization: "Bearer " + access },
    });
    if (!reply.ok) {
      if (reply.status === 401) expires = 0;
      throw Error("Drive unavailable");
    }
    return reply;
  }
  async function write(id, bytes) {
    credentials ??= await load();
    const { client_id, client_secret, refresh_token, folder } = credentials;
    if (
      !/^[\w-]+$/.test(folder) ||
      !client_id ||
      !client_secret ||
      !refresh_token
    )
      throw Error("Drive credentials missing");
    if (Date.now() >= expires) {
      const r = await request("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
          client_id,
          client_secret,
          refresh_token,
          grant_type: "refresh_token",
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw Error("Drive authorization failed");
      const result = await r.json();
      if (!result.access_token || result.scope !== scope)
        throw Error("Unexpected OAuth grant");
      access = result.access_token;
      expires = Date.now() + (result.expires_in - 90) * 1000;
    }
    const name = id + ".brg";
    const checksum = createHash("md5").update(bytes).digest("hex");
    const parent = "'" + folder + "' in parents and trashed = false";
    async function list(filter) {
      const url = new URL(api);
      url.search = new URLSearchParams({
        q: parent + " and " + filter,
        fields: "nextPageToken,files(md5Checksum,size)",
        pageSize: "1000",
        spaces: "drive",
      });
      return (await call(url)).json();
    }
    const existing = await list("name = '" + name + "'");
    function verify(file) {
      if (file.md5Checksum !== checksum || Number(file.size) !== bytes.length)
        throw Error("Recording mismatch");
    }
    if (existing.files.length) return verify(existing.files[0]);
    const today = new Date().toISOString().slice(0, 10);
    if (day !== today) {
      const files = await list("createdTime >= '" + today + "T00:00:00Z'");
      if (files.nextPageToken) throw Error("Daily limit reached");
      used = files.files.reduce((n, f) => n + Number(f.size ?? 0), 0);
      day = today;
    }
    if (used + bytes.length > Number(process.env.DAILY_MIB || 512) * 1048576)
      throw Error("Daily limit reached");
    const session = await call(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=md5Checksum,size",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Upload-Content-Type": "application/octet-stream",
          "X-Upload-Content-Length": String(bytes.length),
        },
        body: JSON.stringify({
          name,
          parents: [folder],
          mimeType: "application/octet-stream",
        }),
      },
    );
    const location = new URL(session.headers.get("location"));
    if (location.origin !== "https://www.googleapis.com")
      throw Error("Unexpected upload origin");
    const uploaded = await call(location, {
      method: "PUT",
      headers: { "content-type": "application/octet-stream" },
      body: bytes,
    });
    used += bytes.length;
    verify(await uploaded.json());
  }
  return (id, bytes) => {
    const done = queue.then(() => write(id, bytes));
    queue = done.catch(() => {});
    return done;
  };
}
