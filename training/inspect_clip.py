"""Return only policy features and labels from one prepared local shard."""

import json
import re
import sys
from pathlib import Path

import pyarrow.parquet as pq

root = Path(".bot-lab/datasets")
key = (root / "current").read_text().strip()
clip = sys.argv[1]
if not re.fullmatch(r"[a-f0-9]{16}", key) or not re.fullmatch(r"[a-f0-9]{64}", clip):
    raise ValueError("Invalid key")
table = pq.read_table(root / key / (clip + ".parquet"))
print(json.dumps(table.to_pylist(), allow_nan=False, separators=(",", ":")))
