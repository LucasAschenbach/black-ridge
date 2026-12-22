// Local-only reader. Same drive.file app and fixed parent as the uploader.
// No tokens on disk or in command-line arguments. Only download BRG1 files.
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
const dir = ".bot-lab/raw";
await mkdir(dir, { recursive: true, mode: 0o700 });
const { client_id, client_secret, refresh_token, folder } = JSON.parse(
  execFileSync(
    "gcloud",
    [
      "secrets",
      "versions",
      "access",
      "latest",
      "--secret=ridge-drive-app",
      "--project=black-ridge-517614",
    ],
    { encoding: "utf8" },
  ),
);
if (!/^[\w-]+$/.test(folder)) throw Error("Invalid replay folder");
const auth = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  redirect: "error",
  body: new URLSearchParams({
    client_id,
    client_secret,
    refresh_token,
    grant_type: "refresh_token",
  }),
});
if (!auth.ok) throw Error("Drive authorization failed");
const { access_token } = await auth.json();
async function get(path) {
  for (let n = 0; n < 4; n++) {
    const r = await fetch("https://www.googleapis.com/drive/v3/files" + path, {
      headers: { Authorization: "Bearer " + access_token },
      redirect: "error",
      signal: AbortSignal.timeout(60000),
    });
    if (r.ok) return r;
    if (r.status !== 429 && r.status < 500)
      throw Error("Drive read failed " + r.status);
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** n));
  }
  throw Error("Drive temporarily unavailable");
}
let pageToken = "",
  files = [],
  downloaded = 0,
  skipped = 0;
do {
  const q = new URLSearchParams({
    q: "'" + folder + "' in parents and trashed=false",
    fields: "nextPageToken,files(id,name,size,md5Checksum)",
    pageSize: 500,
    pageToken,
  });
  const page = await (await get("?" + q)).json();
  files.push(...page.files);
  pageToken = page.nextPageToken;
} while (pageToken);
const md5 = (b) => createHash("md5").update(b).digest("hex");
async function worker() {
  while (files.length) {
    const f = files.pop();
    if (
      !/^[0-9a-f-]{36}\.brg$/.test(f.name) ||
      !(+f.size > 0 && +f.size <= 16777216)
    )
      continue;
    const path = dir + "/" + f.name;
    const existing = await readFile(path).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
    if (existing && md5(existing) === f.md5Checksum) {
      skipped++;
      continue;
    }
    const b = Buffer.from(
      await (
        await get("/" + encodeURIComponent(f.id) + "?alt=media")
      ).arrayBuffer(),
    );
    if (b.length !== +f.size || md5(b) !== f.md5Checksum)
      throw Error("Checksum mismatch");
    await writeFile(path + ".tmp", b, { mode: 0o600 });
    await rename(path + ".tmp", path);
    downloaded++;
  }
}
await Promise.all(Array.from({ length: 5 }, worker));
console.log({ downloaded, skipped });
