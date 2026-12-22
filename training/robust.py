"""Training-only starts and behavioral incentives. No opponent state enters the actor."""

import hashlib
import json
import math
import random
from pathlib import Path
import torch as t


def read_poses(c):
    if not c.get("pose_file"):
        return []
    raw = Path(c["pose_file"]).read_bytes()
    if hashlib.sha256(raw).hexdigest() != c["pose_sha"]:
        raise ValueError("Changed approach dataset")
    return json.loads(raw)["poses"]


def configure(spec, kind, c, poses):
    cfg = spec["config"]
    flags = c["robust"]
    cfg["robust"] = dict(memory=flags["memory"], style=flags["style"])
    rng = random.Random(cfg["seed"] ^ 0x7ACE)
    # Use an independent random stream so adding sensory features doesn't
    # change the match generator. Never place a scripted bot like a player.
    if kind != "league" or not flags.get("starts") or rng.random() >= 0.5:
        return "normal"
    side = spec["order"][0]
    ids = [rng.choice(spec["order"][:4]), rng.choice(spec["order"][4:])]
    cfg["duration"] = 20
    source = flags["starts"]
    if source == "short":
        return source
    if source == "both":
        source = rng.choice(["synthetic", "human"])
    if source == "human":
        pool = [p for p in poses if p["side"] == side and p["mode"] == cfg["mode"]]
        if not pool:
            pool = [p for p in poses if p["mode"] == cfg["mode"]]
            if pool:
                spec["order"] = spec["order"][4:] + spec["order"][:4]
                ids.reverse()
        if pool:
            cfg["openings"] = [
                dict(p, ids=ids) for p in rng.sample(pool, min(12, len(pool)))
            ]
            return source
    pairs = []
    for _ in range(24):
        x = rng.uniform(-17, 17)
        z = rng.uniform(8, 15) * (1 - 2 * side)
        yaw = side * math.pi + rng.uniform(-0.7, 0.7)
        direction = yaw + rng.choice([-1, 1]) * rng.uniform(0, 1.45)
        d = rng.uniform(3, 8)
        pairs.append(
            dict(
                ids=ids,
                defender=[x, z, yaw],
                attacker=[
                    x + d * math.sin(direction),
                    z + d * math.cos(direction),
                    direction + rng.uniform(-0.45, 0.45),
                ],
            )
        )
    cfg["openings"] = pairs
    return "synthetic"


def diverse(models, records):
    # Balance policy ages before prioritizing challenging opponents within a band.
    keys = list(models)
    bands = [[keys[0]], keys[1 : len(keys) // 2], keys[max(1, len(keys) // 2) :]]
    pool = random.choice([b for b in bands if b])
    return random.choices(
        pool,
        weights=[
            0.15 + (1 - (records[k][0] + 1) / (records[k][1] + 2)) ** 2 for k in pool
        ],
    )[0]


def incentive(frame, after, carry, x, c, sides):
    # Bounded position potentials. Death, redeploy and teleport resets pay nothing.
    p = frame[:, :440].view(-1, 8, 55)[:, :4]
    q = after[:, :440].view(-1, 8, 55)[:, :4]
    dz = (p[..., 1] - q[..., 1]) * sides
    dx = q[..., 0] - p[..., 0]
    edge = q[..., 0].abs() - p[..., 0].abs()
    role = c.get("raider")
    near = p[..., 1] * sides > 0.22
    if role == "flank":
        bonus = 0.9 * edge * near + 0.55 * dz
    elif role == "infiltrate":
        bonus = 1.4 * dz
    elif role == "rush":
        bonus = 0.9 * dz * near + 0.002 * p[..., 6].clamp(0, 1)
    elif role == "camp":
        bonus = 0.004 * (p[..., 5:7].norm(dim=-1) < 0.15) * (p[..., 1].abs() < 0.55)
    elif role == "holdout":
        bonus = 1.1 * dx * sides * near + dz
    elif c["robust"]["style"]:
        bonus = (0.55 * dx * x[..., 193 + 6] + 0.25 * dz * x[..., 193 + 7]) * near
    else:
        return 0.0
    return bonus * carry[:, :4]
