# /// script
# requires-python = ">=3.10"
# dependencies = ["pyarrow>=16"]
# ///
"""Convert BRG1 archives with 'uv run tools/recordings.py *.brg -o dataset'."""
import argparse
import gzip
import json
from pathlib import Path
import struct

import pyarrow as pa
import pyarrow.parquet as pq

TYPES = {"u8": "B", "i16": "h", "i32": "i", "f32": "f", "f64": "d"}


def header(data):
    size, = struct.unpack_from("<I", data)
    return json.loads(data[4:4 + size]), 4 + size


def decode(data):
    schema, pos = header(data)
    if schema["version"] != 1:
        raise ValueError("Unknown checkpoint version")
    for name, table in schema["tables"].items():
        rows = [{} for _ in range(table["count"])]
        count = len(rows)
        for field in table["columns"]:
            valid = None
            if field["nullable"]:
                valid = data[pos:pos + count]
                pos += count
            fmt = "<" + str(count) + TYPES[field["type"]]
            values = struct.unpack_from(fmt, data, pos)
            pos += struct.calcsize(fmt)
            for i, value in enumerate(values):
                if valid is not None and not valid[i]:
                    value = None
                elif "dictionary" in field:
                    value = field["dictionary"][value]
                rows[i][field["key"]] = value
        yield name, rows
    if pos != len(data):
        raise ValueError("Bad checkpoint length")


def convert(file, output):
    data = file.read_bytes()
    info, pos = header(data)
    if info["format"] != "BRG1":
        raise ValueError("Unsupported archive")
    meta = info["meta"]
    streams = {}
    for size in info["sizes"]:
        for name, rows in decode(gzip.decompress(data[pos:pos + size])):
            if not name.isidentifier():
                raise ValueError("Invalid stream name")
            streams.setdefault(name, []).extend(rows)
        pos += size
    if pos != len(data):
        raise ValueError("Unexpected trailing bytes")
    from uuid import UUID
    folder = output / str(UUID(meta["id"]))
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "manifest.json").write_text(json.dumps(info, indent=2))
    for name, rows in streams.items():
        # Field union preserves late additions and sparse events across chunks.
        columns = {k: [row.get(k) for row in rows] for k in sorted(set().union(*rows))}
        table = pa.table(columns).append_column("recording_id", pa.array([meta["id"]] * len(rows)))
        pq.write_table(table, folder / (name + ".parquet"), compression="zstd")
    print(folder, {name: len(rows) for name, rows in streams.items()})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, nargs="+")
    parser.add_argument("-o", "--output", type=Path, required=True)
    args = parser.parse_args()
    for archive in args.archives:
        convert(archive, args.output)
