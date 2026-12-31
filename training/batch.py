"""Fixed-size binary simulator transport. Overlap simulation with critic inference."""

import json
import struct
import subprocess
from pathlib import Path

import torch as t

WIDTH = 448


class Batch:
    def __init__(
        self,
        n,
        workers,
        extended=False,
        weapons=False,
        adaptive=False,
        robust=False,
        strategic=False,
        multimode=False,
    ):
        self.width = WIDTH + 8 * 80 if extended else WIDTH
        if weapons:
            self.width += 8 * (56 if adaptive else 16)
        if robust:
            self.width += 8 * 8
        if strategic:
            if not (extended and weapons and adaptive and not robust):
                raise ValueError("Invalid strategic frame layout")
            from strategic import MODE_WIDTH, TAIL

            self.width = (
                1088 + 8 * (TAIL + MODE_WIDTH * multimode) + 4
            )  # auxiliary labels only
        if n % workers:
            raise ValueError("Arena count must be divisible by workers")
        self.size = n // workers
        self.n = n
        self.processes = []
        self.tapes = [bytearray() for _ in range(n)]
        self.configs = [None] * n
        for _ in range(workers):
            p = subprocess.Popen(
                ["node", "training/batch.mjs", str(self.size), str(self.width)],
                cwd=Path(__file__).resolve().parents[1],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
            )
            self.processes.append(p)
            self.schema = json.loads(p.stdout.read(int(p.stdout.readline())))

    def receive(self, ids):
        result = t.empty(self.n, self.width)
        view = memoryview(result.numpy()).cast("B")
        size = self.size * self.width * 4
        for i in ids:
            if (
                self.processes[i].stdout.readinto(view[i * size : (i + 1) * size])
                != size
            ):
                raise EOFError("simulation worker exited")
        return result

    def reset(self, specs, tapes=None):
        groups = {}
        for i, spec in specs.items():
            self.configs[i] = spec
            tape = self.tapes[i] = bytearray(tapes[i]) if tapes else bytearray()
            groups.setdefault(i // self.size, []).append(
                {**spec, "i": i % self.size, "steps": len(tape) // 544}
            )
        for j, group in groups.items():
            msg = json.dumps(group).encode()
            pipe = self.processes[j].stdin
            pipe.write(struct.pack("<BI", 1, len(msg)) + msg)
            for g in group:
                pipe.write(self.tapes[j * self.size + g["i"]])
            pipe.flush()
        return self.receive(groups)

    def submit(self, controls):
        data = memoryview(controls.contiguous().numpy()).cast("B")
        size = self.size * 544
        for j, p in enumerate(self.processes):
            p.stdin.write(b"\x02\0\0\0\0")
            p.stdin.write(data[j * size : (j + 1) * size])
            p.stdin.flush()
        for i, tape in enumerate(self.tapes):
            tape.extend(data[i * 544 : (i + 1) * 544])

    def __enter__(self):
        return self

    def __exit__(self, *args):
        for p in self.processes:
            p.stdin.close()
            p.stdout.close()
            p.wait(timeout=15)
