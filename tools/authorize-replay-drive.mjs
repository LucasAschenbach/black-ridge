// Owner-only setup. Run locally with the dedicated desktop client JSON outside
// the checkout. Tokens go directly from memory to Secret Manager via stdin.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const project = "black-ridge-517614";
const { installed } = JSON.parse(await readFile(process.argv[2], "utf8"));
if (
  !installed?.client_id ||
  !installed.client_secret ||
  installed.project_id !== project
)
  throw Error("Expected the Black Ridge desktop OAuth client.");
const { client_id, client_secret } = installed;
const scope = "https://www.googleapis.com/auth/drive.file";
const random = () => randomBytes(32).toString("base64url");
const state = random(),
  verifier = random();
let busy = false;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, redirect);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (
    req.method !== "GET" ||
    url.pathname !== "/" ||
    url.searchParams.get("state") !== state ||
    busy
  ) {
    res.writeHead(404).end();
    return;
  }
  busy = true;
  try {
    const code = url.searchParams.get("code");
    if (!code) throw Error("Authorization declined");
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id,
        client_secret,
        redirect_uri: redirect,
        code,
        code_verifier: verifier,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(15000),
    });
    const token = await response.json();
    if (!response.ok || !token.refresh_token || token.scope !== scope)
      throw Error("Missing or unexpected grant");
    const folderResponse = await fetch(
      "https://www.googleapis.com/drive/v3/files?fields=id,shared",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token.access_token,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Black Ridge Replays",
          mimeType: "application/vnd.google-apps.folder",
        }),
        signal: AbortSignal.timeout(15000),
      },
    );
    const folder = await folderResponse.json();
    if (!folderResponse.ok || !folder.id || folder.shared)
      throw Error("Private folder creation failed");
    const result = spawnSync(
      "gcloud",
      [
        "secrets",
        "versions",
        "add",
        "ridge-drive-app",
        "--project=" + project,
        "--data-file=-",
        "--format=none",
      ],
      {
        input: JSON.stringify({
          client_id,
          client_secret,
          refresh_token: token.refresh_token,
          folder: folder.id,
        }),
        timeout: 45000,
      },
    );
    if (result.status !== 0) throw Error("Secret Manager write failed");
    console.log(
      "Drive authorized. Folder https://drive.google.com/drive/folders/" +
        folder.id,
    );
    res
      .writeHead(200, { "Content-Type": "text/plain" })
      .end("Black Ridge Replay Archive authorized. You can close this tab.");
  } catch (error) {
    process.exitCode = 1;
    console.error("Authorization did not finish.", error.message);
    res
      .writeHead(500)
      .end("Could not finish authorization. Check the local setup process.");
  } finally {
    clearTimeout(expiry);
    server.close();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const redirect = "http://127.0.0.1:" + server.address().port + "/";
const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
url.search = new URLSearchParams({
  client_id,
  scope,
  response_type: "code",
  access_type: "offline",
  prompt: "consent",
  state,
  redirect_uri: redirect,
  code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
});
console.log(url.href);
const expiry = setTimeout(
  () => {
    process.exitCode = 1;
    server.close();
  },
  15 * 60 * 1000,
);
