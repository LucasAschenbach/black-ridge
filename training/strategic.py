"""LSTM MAPPO policy. Keep the existing observation and team-value layouts."""

import hashlib
import json
import random
from pathlib import Path

import torch as t
from aim import centers
from film import FilmActor, Strategy
from torch import nn
from train import Policy
from v3 import Entities

# Actor rows: 48 sensors, 17 previous actions, 72 perception, 56 kit/rules,
# 6 HUD feedback, 24 memory bins, 16 radar bins, 8 HUD cues, 6 pose/audio cues,
# 3 mechanics and 3 public match descriptors. Version 6 appends two mode
# flags and three six-value public point records.
MEMORY = 24 + 16 + 8 + 6 + 3 + 3
TAIL = 56 + 6 + MEMORY
WIDTH = 137 + TAIL
MODE_WIDTH = 20
MODES = ("hardpoint", "tdm", "elimination", "ffa", "domination")


def modes(c):
    return MODES if c.get("multimode") else MODES[:3]


def camera_prior(c):
    if not c.get("camera"):
        return None
    settings = c["camera"]
    path = Path(settings["path"])
    if hashlib.sha256(path.read_bytes()).hexdigest() != settings["sha256"]:
        raise ValueError("Camera prior changed")
    prior = t.load(path, weights_only=True, map_location="cpu")
    if prior["source"] != c["anchor_sha"] or not t.equal(prior["bins"], centers()):
        raise ValueError("Wrong camera prior or action support")
    settings.update(
        best_epoch=prior["epoch"],
        train_decisions=prior["train_decisions"],
        **{
            k: v
            for k, v in prior["history"][prior["epoch"] - 1].items()
            if k != "epoch"
        },
    )
    return prior


class StrategicActor(nn.Module):
    def __init__(self, base, camera=None, multimode=False):
        super().__init__()
        h = base["hidden"]
        core = Policy(54, h, 17, architecture="LSTM")
        core.load_state_dict({k: t.tensor(v) for k, v in base["weights"].items()})
        self.lstm = nn.LSTM(71, h, batch_first=True)
        weights = core.lstm.state_dict()
        weights["weight_ih_l0"] = nn.functional.pad(weights["weight_ih_l0"], (0, 17))
        self.lstm.load_state_dict(weights)
        self.head = core.head
        self.camera_bins = None
        if camera is not None:
            self.camera_bins = camera["bins"]
            ref = Policy(71, h, self.camera_bins.numel() + 15, architecture="LSTM")
            ref.load_state_dict(camera["state"])
            self.lstm, self.head = ref.lstm, ref.head
        self.entities = Entities(visible_enemies=True)
        self.strategy = Strategy(
            0, descriptors=6
        )  # FiLM on sensors, keeping fused LSTM kernels
        self.loadout = nn.Linear(16 + MEMORY + MODE_WIDTH * multimode, 48, bias=False)
        self.switch = nn.Linear(56, 2)
        for layer in (self.loadout, self.switch):
            for p in layer.parameters():
                nn.init.zeros_(p)

    def project(self, x):
        if self.camera_bins is not None:
            # Keep raw observations compatible with legacy opponents and diagnostics.
            # Rotate every angular cue in the same sense as positive yaw (left).
            x = x.clone()
            x[..., [34, 195, 245, 251]] *= -1
            memory = x[..., 199:223].unflatten(-1, (3, 8))
            memory[..., 1:] = memory[..., 1:].flip(-1)
        state = x[..., 137:193]
        scale, bias = self.strategy.condition(state, x[..., WIDTH - 6 : WIDTH]).chunk(
            2, -1
        )
        dynamic = t.cat([state[..., 2:16], state[..., 54:], x[..., 199:]], -1)
        z = self.entities(x)
        sensory = z[..., :48] * (1 + scale) + bias + self.loadout(dynamic)
        return t.cat([sensory, x[..., 193:199], z[..., 48:65]], -1)

    def output(self, states, x):
        y = self.head(states)
        return t.cat(
            [y[..., :-4], y[..., -4:-2] + self.switch(x[..., 137:193]), y[..., -2:]], -1
        )

    def step(self, x, h):
        # The rollout buffer stores both states as one row per seat.
        z = self.project(x.unsqueeze(0))[0]
        y, nxt = self.lstm(
            z[:, None], tuple(v.contiguous() for v in h[None].chunk(2, -1))
        )
        return self.output(y[:, 0], x), t.cat(nxt, -1)[0]

    def recurrent(self, x, h, reset, return_state=False):
        z = self.project(x)
        state = tuple(v.contiguous() for v in h.chunk(2, -1))
        ys = []
        start = 0
        for end in [*reset.any(1).nonzero().flatten().tolist(), len(x)]:
            if end > start:
                y, state = self.lstm(z[start:end].transpose(0, 1), state)
                ys.append(y.transpose(0, 1))
            if end < len(x):
                state = tuple(
                    v.masked_fill(reset[end][None, :, None], 0) for v in state
                )
            start = end
        states = t.cat(ys)
        logits = self.output(states, x)
        return (logits, states) if return_state else logits

    def forward(self, x):
        h = x.new_zeros(1, x.shape[0], 2 * self.lstm.hidden_size)
        return self.recurrent(
            x.transpose(0, 1), h, x.new_zeros(x.shape[1], x.shape[0], dtype=t.bool)
        ).transpose(0, 1)


def sparring(c):
    """The frozen FiLM opponent reads only its own original 193 features."""
    raw = Path(c["sparring"]).read_bytes()
    if hashlib.sha256(raw).hexdigest() != c["sparring_sha"]:
        raise ValueError("Frozen FiLM opponent changed")
    m = json.loads(raw)
    if not m["selfplay"]["film"] or m["selfplay"]["aim_std"] != c["aim_std"]:
        raise ValueError("Unexpected opponent")
    with t.random.fork_rng():
        base = Policy(48, m["hidden"], 17)
        foe = FilmActor(
            {
                "hidden": m["hidden"],
                "weights": {k: v.tolist() for k, v in base.state_dict().items()},
            }
        )
        foe.entities = Entities(visible_enemies=m["selfplay"]["visible_enemies"])
        foe.enable_weapons()
        foe.load_state_dict({k: t.tensor(v) for k, v in m["weights"].items()})
    return foe.eval().requires_grad_(False)


def draw(c):
    """Mixture weights are per new game, not per decision."""
    mode = random.choices(modes(c), c["mode_weights"])[0]
    start = random.choices(["stock", "random", "contact", "flank"], c["start_weights"])[
        0
    ]
    side = random.randrange(2)
    order = list(range(side, 8, 2)) + list(range(1 - side, 8, 2))
    cfg = {
        "mode": mode,
        "seed": random.randrange(1, 2**30),
        "strategic": True,
        "start": start,
        "difficulty": random.choice([0, 1, 1, 2]),
        "duration": random.choice(c["durations"]),
    }
    if mode == "ffa":
        # Separate seats only for batching. Every other live player is a rival.
        random.shuffle(order)
        players = random.randint(3, 8)
        own = order[: (players + 1) // 2]
        other = order[4 : 4 + players // 2]
        kind = random.choices(["league", "mixed", "script"], c["match_weights"])[0]
        if kind == "mixed" and len(other) == 1:
            kind = "league"
        seats = own + (
            other if kind == "league" else other[:-1] if kind == "mixed" else []
        )
        cfg.update(
            active=sorted(own + other),
            seats=sorted(seats),
            start="stock",
            operators=[random.randrange(4) for _ in range(8)],
            limit=random.choice([10, 20, 30]),
        )
        if random.random() < 0.65:
            cfg["domain"] = "train"
        return {"order": order, "config": cfg}, kind
    if mode == "domination":
        cfg["limit"] = random.choice([50, 100, 150])
    if mode == "elimination":
        cfg["duration"] = min(90, cfg["duration"])
    size = (4, 4)
    if start != "stock":
        size = random.choice([(4, 4), (4, 4), (3, 3), (2, 2), (1, 1), (3, 4), (4, 3)])
        if mode == "elimination" and random.random() < 0.25:
            size = random.choice([(1, 3), (3, 1)])
        if random.random() < 0.65:
            cfg["domain"] = "train"
        if mode == "hardpoint":
            cfg["rotation"] = random.sample(range(5), 5)
            if random.random() < 0.7:
                cfg["rules"] = {
                    "period": random.choice([30, 45, 75]),
                    "radius": random.uniform(2.4, 4.6),
                    "kill": random.choice([0, 0, 1, 2]),
                    "inside": random.choice([0, 2, 4]),
                }
                cfg["limit"] = random.choice([100, 150, 200])
        if mode == "tdm":
            cfg["limit"] = random.choice([15, 25, 40])
    cfg["operators"] = [random.randrange(4) for _ in range(8)]
    own = random.sample(order[:4], size[0])
    other = random.sample(order[4:], size[1])
    cfg["active"] = sorted(own + other)
    kind = random.choices(["league", "mixed", "script"], c["match_weights"])[0]
    if start in ("contact", "flank"):
        kind = "league"
        cfg["pair"] = [own[0], other[0]]
        cfg["duration"] = min(30, cfg["duration"])
    if kind == "script":
        seats = own
    elif kind == "mixed":
        seats = own[: max(1, len(own) - 1)] + other[: max(1, len(other) // 2)]
    else:
        seats = own + other
    cfg["seats"] = sorted(seats)
    return {"order": order, "config": cfg}, kind


def balance(parts, frame):
    # The old HP policy gained too much from running past nearby contacts.
    # Preserve the team objective, pay for actual damage and survival.
    hp = frame[:, 445] > 0
    parts[hp, :, 0] *= 2.5
    parts[hp, :, 1] *= 0.4
    return parts


def calibration(c):
    if "calibration" not in c:
        c["calibration"] = json.loads(Path(c["calibration_file"]).read_text())
    # Keep the original human calibration intact across exports and resumes.
    mechanics = c["calibration"]["mechanics"]
    if "motor_noise_scale" not in c and "motor_inertia" not in c:
        return mechanics
    scale = c.get("motor_noise_scale", 1.0)
    inertia = c.get("motor_inertia", 0.5 * mechanics["persistence"])
    if not 0 <= inertia < 1 or not 0 <= scale < float("inf"):
        raise ValueError("Invalid motor settings")
    return {
        **mechanics,
        "inertia": inertia,
        "profiles": [
            {**p, "noise": p["noise"] * scale} for p in mechanics["profiles"]
        ],
    }


def validate(base, c):
    mechanics = calibration(c)
    if base["dataset"] != c["calibration"]["dataset"]:
        raise ValueError("Mechanics calibration and imitation dataset differ")
    profiles = mechanics["profiles"]
    if (
        abs(sum(p["weight"] for p in profiles) - 1) > 1e-6
        or not 0 < c["ramp_fraction"] <= 1
        or not 0 <= c["unrestricted_fraction"] <= c["film_fraction"]
        or not 0 <= mechanics["persistence"] < 1
        or min(mechanics["angularBinDeg"]) <= 0
        or any(
            not 0 < p["cue"] < p["vision"]
            or p["speed"] <= 0
            or p["acceleration"] <= 0
            or p["noise"] < 0
            or p["weight"] <= 0
            for p in profiles
        )
    ):
        raise ValueError("Invalid mechanics calibration")
    if (
        base["schema"]["version"] != "ridge-2"
        or base.get("architecture") != "LSTM"
        or base["epoch"] != c["anchor_epoch"]
        or base["hidden"] * 2 < 128
    ):
        raise ValueError("Expected the pinned feedback LSTM checkpoint")
    if not c.get("anchor_sha") or not c.get("sparring_sha"):
        raise ValueError("Both input policies must be pinned")
    if c["probe_every"] <= 0 or c["encounter_trials"] <= 0:
        raise ValueError("Invalid diagnostic intervals")
    if (
        not all(
            c.get(k)
            for k in (
                "v3",
                "modern",
                "entities",
                "adaptive",
                "weapons",
                "film",
                "team_value",
                "config_critic",
                "visible_enemies",
            )
        )
        or c.get("robust")
        or c.get("warm_start")
    ):
        raise ValueError("Invalid strategic policy configuration")
    for key, n in (
        ("mode_weights", len(modes(c))),
        ("start_weights", 4),
        ("match_weights", 3),
    ):
        v = c[key]
        if len(v) != n or min(v) < 0 or abs(sum(v) - 1) > 1e-6:
            raise ValueError("Invalid " + key)
    if not all(0 <= c[k] <= 1 for k in ("film_fraction", "switch_fraction")):
        raise ValueError("Invalid opponent mix")


@t.no_grad()
def check(base, c, actor, critic, export, fresh=None):
    """Dry validation. No W&B, learner updates or persistent run directory."""
    import subprocess
    from tempfile import TemporaryDirectory

    from batch import Batch
    from league_v2 import Curriculum, infer
    from v3 import features

    multi = c.get("multimode", False)
    x = t.randn(4, 64, WIDTH + MODE_WIDTH * multi)
    y = actor(x)
    inputs = t.cat([x[..., :48], x[..., 193:199]], -1)
    if actor.camera_bins is None:
        ref = Policy(54, base["hidden"], 17, architecture="LSTM")
        ref.load_state_dict({k: t.tensor(v) for k, v in base["weights"].items()})
    else:
        from aim import canonical

        ref = Policy(
            71, base["hidden"], actor.camera_bins.numel() + 15, architecture="LSTM"
        )
        ref.load_state_dict(camera_prior(c)["state"])
        inputs = t.cat([canonical(inputs), x[..., 48:65]], -1)
    if not multi:
        t.testing.assert_close(y, ref(inputs), atol=1e-5, rtol=1e-5)
    with TemporaryDirectory() as d:
        export(Path(d), actor, base, c, 0)
        print(
            subprocess.check_output(
                ["node", "training/inference.mjs", Path(d) / "model.json"], text=True
            )
        )
    with Batch(c["envs"], c["workers"], True, True, True, False, True, multi) as pool:
        if pool.schema != base["schema"]:
            raise ValueError("Simulator schema mismatch")
        league = Curriculum(pool, actor, c, fresh)
        obs = league.frame[:, :440].view(-1, 8, 55)[..., :48]
        extra, v = features(league.frame, obs, league.h, c)
        full = t.cat([obs, league.prev, extra], -1)
        logits, state = infer(actor, full, league.h)
        if not (
            t.isfinite(logits).all()
            and t.isfinite(state).all()
            and t.isfinite(critic(v, t.zeros(c["envs"], 3))).all()
        ):
            raise ValueError("Invalid inference")
        # Also stress the final curriculum so a zero-latency first game
        # cannot conceal a broken queue or a malformed auxiliary target.
        league.decisions = c["budget"]
        league.frame = league.start_games(range(c["envs"]))
        league.assign()
        rows, bootstrap, stats = league.collect(critic)
        if (
            stats["train/mechanics_ramp"] != 1
            or not t.isfinite(bootstrap).all()
            or not all(t.isfinite(x).all() for r in rows for x in r.values())
        ):
            raise ValueError("Invalid full-mechanics rollout")
        print(
            "Verified initial logits, simulator, critic and actor.",
            stats["train/active"],
            "full-mechanics decisions.",
            dict(league.results),
        )
