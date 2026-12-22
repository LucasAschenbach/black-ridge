export async function uploadReplay(uploadURL, id, body, signal) {
  const reply = await fetch(uploadURL + "/" + id + ".brg", {
    method: "PUT",
    body,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: uploadURL === "/api/lab/replays" ? "origin" : "no-referrer",
    signal,
  });
  if (!reply.ok || (await reply.json()).id !== id) throw Error("No receipt");
}
