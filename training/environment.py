"""One persistent headless Node simulation per environment, using JSONL."""

import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


class Arena:
    def __init__(self):
        self.worker = subprocess.Popen(
            ["node", "training/worker.mjs"],
            cwd=Path(__file__).resolve().parents[1],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        )

    def call(self, op, **data):
        print(
            json.dumps(dict(op=op, **data), allow_nan=False),
            file=self.worker.stdin,
            flush=True,
        )
        response = json.loads(self.worker.stdout.readline())
        if "error" in response:
            raise ValueError(response["error"])
        return response

    def reset(self, **config):
        return self.call("reset", config=config)

    def step(self, actions):
        return self.call("step", actions=actions)

    def save(self):
        return self.call("save")

    def restore(self, state):
        return self.call("restore", state=state)

    def close(self):
        self.worker.stdin.close()
        self.worker.wait(timeout=10)
        self.worker.stdout.close()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()


class Pool:
    def __init__(self, n):
        self.executor = ThreadPoolExecutor(n)
        self.arenas = [Arena() for _ in range(n)]

    def batch(self, op, batch):
        if len(batch) != len(self.arenas):
            raise ValueError("One request per arena")
        return list(self.executor.map(lambda a, k: a.call(op, **k), self.arenas, batch))

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.executor.shutdown()
        for a in self.arenas:
            a.close()
