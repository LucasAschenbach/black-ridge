"""Convert private BRG1 data to immutable, match-split training shards."""

import sys
import collections
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

ROOT = Path(".bot-lab")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def group(records):
    # Joining clients can change the session id mid-match. Keep fragments
    # with the same inferred round start together, even across session changes.
    sessions, starts = {}, {}
    for r in sorted(records, key=lambda a: a["created"]):
        key = r["id"]
        if r["online"]:
            start = r["created"] - r["first"] * 1000 / 60
            mode = r["mode"]
            recent = starts.get(mode)
            if recent and abs(recent[0] - start) < 12000:
                key = recent[1]
            key = sessions.setdefault(r["session"], key)
            starts[mode] = start, key
        r["group"] = key
    # Stratify at the group level so rare modes also get a held-out round.
    splits = {}
    for mode in sorted({r["mode"] for r in records}):
        keys = sorted(
            {r["group"] for r in records if r["mode"] == mode and r["usable"]}
        )
        n = len(keys)
        test = max(1, round(n * 0.10)) if n >= 3 else 0
        val = max(1, round(n * 0.15)) if n >= 3 else 0
        for i, key in enumerate(keys):
            splits[key] = "test" if i < test else "val" if i < test + val else "train"
    for r in records:
        r["split"] = splits.get(r["group"], "excluded")


def column(a):
    data = np.asarray(a, np.float32)
    return pa.FixedSizeListArray.from_arrays(data.ravel(), data.shape[-1])


def build(dest, out):
    errors, records, seen = collections.Counter(), [], set()
    with subprocess.Popen(
        ["node", "training/convert.mjs"]
        + (["--feedback"] if "--feedback" in sys.argv else []),
        stdout=subprocess.PIPE,
    ) as proc:
        spec = json.loads(next(proc.stdout))
        for line in proc.stdout:
            r = json.loads(line)
            if "error" in r:
                errors[r["error"]] += 1
                continue
            if r["id"] in seen:
                errors["duplicate"] += 1
                continue
            seen.add(r["id"])
            rows = r.pop("rows")
            r["samples"] = len(rows)
            r["late"] = r["first"] > 120
            r["partial"] = r["end"] not in ("finished", "loss", "win")
            r["usable"] = len(rows) >= 20
            if r["usable"]:
                segment, x, y = zip(*rows)
                table = pa.table({"segment": segment, "x": column(x), "y": column(y)})
                pq.write_table(table, out / (r["id"] + ".parquet"), compression="zstd")
            records.append(r)
        if proc.wait():
            raise RuntimeError("Decoder failed")
    if not records:
        raise ValueError(f"No usable replays: {errors}")
    group(records)
    key = digest(
        b"".join(
            Path(p).read_bytes()
            for p in [
                "training/dataset.py",
                "training/convert.mjs",
                "training/feedback.js",
                "training/interface.js",
                "recording/codec.js",
                "tools/sector07.json",
                "src/game/match.js",
            ]
        )
        + spec["version"].encode()
        + ",".join(sorted(seen)).encode()
    )[:16]
    counts = collections.Counter()
    for r in records:
        r.pop("session", None)
        if r["usable"]:
            counts[r["split"]] += r["samples"]
    summary = records
    report = {
        "id": key,
        "spec": spec,
        "counts": counts,
        "rejected": errors,
        "records": summary,
        "seconds": sum(r["secs"] for r in summary),
        "late": sum(r["late"] for r in summary),
    }
    (out / "manifest.json").write_text(json.dumps(report))
    if not (dest / key).exists():
        out.rename(dest / key)
    (dest / "current.tmp").write_text(key)
    (dest / "current.tmp").replace(dest / "current")
    print(
        key,
        len(summary),
        "replays",
        counts,
        errors,
        round(report["seconds"]),
        "input seconds",
    )


def main():
    dest = ROOT / "datasets"
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest) as folder:
        build(dest, Path(folder))


if __name__ == "__main__":
    main()
