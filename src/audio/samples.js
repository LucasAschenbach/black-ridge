import { assetURL } from "../asset-url.js";

// Some browsers can play Ogg in a media element but cannot decode it
// through Web Audio. Probe one of the requested clips, once per context.
const decoders = new WeakMap();

async function decode(ctx, path) {
  const res = await fetch(assetURL("/audio/" + path));
  if (!res.ok) throw Error(`HTTP ${res.status} for ${path}`);
  return ctx.decodeAudioData(await res.arrayBuffer());
}

export async function loadSample(ctx, path) {
  if (!path.endsWith(".ogg")) return decode(ctx, path);
  const aac = "aac/" + path.replace(/\.ogg$/, ".m4a");
  if (!decoders.has(ctx)) {
    const first = decode(ctx, path);
    decoders.set(
      ctx,
      first.then(
        () => true,
        () => false,
      ),
    );
    if (await decoders.get(ctx)) return first;
  } else if (await decoders.get(ctx)) {
    return decode(ctx, path);
  }
  return decode(ctx, aac);
}
