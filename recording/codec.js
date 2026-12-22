// BRG1: length-prefixed UTF-8 JSON followed by contiguous little-endian columns.
// A stream can add columns between checkpoints. Nulls never double as zeros.
const utf = new TextEncoder();
const types = {
  u8: Uint8Array,
  i16: Int16Array,
  i32: Int32Array,
  f32: Float32Array,
  f64: Float64Array,
};
export function header(data) {
  const bytes = utf.encode(JSON.stringify(data)),
    size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, bytes.length, true);
  return [size, bytes];
}
export function readHeader(bytes) {
  const end =
    4 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  return [JSON.parse(new TextDecoder().decode(bytes.subarray(4, end))), end];
}
export function encode(streams) {
  const tables = {},
    parts = [];
  for (const [name, rows] of Object.entries(streams)) {
    if (!rows.length) continue;
    const fields = new Set();
    for (const row of rows) for (const key of Object.keys(row)) fields.add(key);
    const columns = [];
    tables[name] = { count: rows.length, columns };
    for (const key of fields) {
      const values = rows.map((r) => r[key]);
      const valid = values.map(
        (v) => v != null && (typeof v === "string" || Number.isFinite(v)),
      );
      if (!valid.some(Boolean)) continue;
      const strings = values.some((v) => typeof v === "string");
      const dictionary = strings
        ? [...new Set(values.filter((v) => typeof v === "string"))]
        : undefined;
      const data = values.map((v, i) =>
        valid[i] ? (strings ? dictionary.indexOf(v) : v) : 0,
      );
      const type = data.every(Number.isInteger)
        ? data.every((v) => v >= 0 && v <= 255)
          ? "u8"
          : data.every((v) => v >= -32768 && v <= 32767)
            ? "i16"
            : data.every((v) => v >= -2147483648 && v <= 2147483647)
              ? "i32"
              : "f64"
        : "f32";
      const nullable = valid.includes(false);
      if (nullable) parts.push(Uint8Array.from(valid));
      parts.push(new types[type](data));
      columns.push({ key, type, nullable, dictionary });
    }
  }
  return new Blob([...header({ version: 1, tables }), ...parts]);
}
export async function compress(streams) {
  return new Response(
    encode(streams).stream().pipeThrough(new CompressionStream("gzip")),
  ).blob();
}
export async function decode(blob) {
  const bytes = new Uint8Array(
    await new Response(
      blob.stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
  return decodeBytes(bytes);
}
export function decodeBytes(bytes) {
  let [schema, pos] = readHeader(bytes);
  if (schema.version !== 1) throw Error("Unsupported checkpoint version");
  const result = {};
  for (const [name, { count, columns }] of Object.entries(schema.tables)) {
    if (
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count > 100000 ||
      !columns.length ||
      columns.length > 128 ||
      count * columns.length > bytes.length ||
      !/^[a-zA-Z]+$/.test(name)
    )
      throw Error("Invalid replay table");
    const rows = (result[name] = Array.from({ length: count }, () => ({})));
    for (const { key, type, nullable, dictionary } of columns) {
      if (!Object.hasOwn(types, type) || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key))
        throw Error("Invalid replay column");
      const valid = nullable ? bytes.subarray(pos, (pos += count)) : null;
      const T = types[type],
        col = new T(
          bytes.slice(pos, (pos += count * T.BYTES_PER_ELEMENT)).buffer,
        );
      for (let i = 0; i < count; i++)
        rows[i][key] =
          valid && !valid[i] ? null : dictionary ? dictionary[col[i]] : col[i];
    }
  }
  if (pos !== bytes.length) throw Error("Truncated checkpoint");
  return result;
}
export function archive(meta, map, chunks) {
  return new Blob(
    [
      ...header({
        format: "BRG1",
        meta,
        map,
        sizes: chunks.map((c) => c.size),
      }),
      ...chunks,
    ],
    { type: "application/octet-stream" },
  );
}
export async function unpack(blob) {
  const n = new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(
    0,
    true,
  );
  let pos = n + 4;
  const { meta, map, sizes, format } = JSON.parse(
    await blob.slice(4, pos).text(),
  );
  if (format !== "BRG1") throw Error("Unknown recording format");
  const streams = {};
  for (const size of sizes) {
    const part = await decode(blob.slice(pos, (pos += size)));
    for (const [name, rows] of Object.entries(part))
      (streams[name] ??= []).push(...rows);
  }
  if (pos !== blob.size) throw Error("Incorrect archive length");
  return { meta, map, streams };
}
