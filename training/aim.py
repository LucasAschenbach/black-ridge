"""Fit an autoregressive categorical camera policy on the existing human split.

Run from the repository root with the same config as selfplay.py. No scenario
labels, turn thresholds or response bonuses enter the objective.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path

import torch as t
import yaml
from torch import nn
from torch.nn import functional as F
from train import ROOT, Policy, batches


def centers():
    # Physical rad/s. Symmetric, finer resolution around rest, up to engine caps.
    positive = [
        math.radians(x) for x in (0.12, 0.25, 0.5, 0.9, 1.5, 2.4, 3.8, 6, 9, 14, 22)
    ] + [0.6]
    yaw = t.tensor([-v for v in reversed(positive)] + [0.0] + positive) * 20
    return t.stack((yaw, yaw * (2 / 3)))


def nearest(values, bins):
    return (values.unsqueeze(-1) - bins).abs().argmin(-1)


def canonical(x):
    # Positive rotation is left in the game. Map audio pan and the HUD arrow
    # onto the same convention as visual bearings and camera actions.
    x = x.clone()
    x[..., 34] *= -1
    x[..., 50] *= -1
    return x


def prepare(manifest, split, length, bins):
    x, y, valid = batches(manifest, split, length)
    labels = nearest(y[..., :2] * 20, bins)
    previous = t.zeros_like(y)
    # Teacher force only the preceding quantized camera action. Never cross
    # a clip boundary or supply current keys as context.
    previous[:, 1:, :2] = bins[t.arange(2), labels[:, :-1]]
    return t.cat([canonical(x), previous], -1), labels, y[..., 2:], valid


def initialize(base, n):
    old = Policy(54, base["hidden"], 17, architecture="LSTM")
    old.load_state_dict({k: t.tensor(v) for k, v in base["weights"].items()})
    model = Policy(71, base["hidden"], 2 * n + 15, architecture="LSTM")
    w = old.lstm.state_dict()
    w["weight_ih_l0"][:, [34, 50]] *= -1
    w["weight_ih_l0"] = F.pad(w["weight_ih_l0"], (0, 17))
    model.lstm.load_state_dict(w)
    with t.no_grad():
        model.head.weight[-15:].copy_(old.head.weight[2:])
        model.head.bias[-15:].copy_(old.head.bias[2:])
    return model


def fit(c):
    settings = c["camera"]
    out = Path(settings["path"])
    if out.exists():
        raise FileExistsError("Choose a fresh path to preserve the pinned camera prior")
    raw = (ROOT / "runs" / c["init"] / "model.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != c["anchor_sha"]:
        raise ValueError("Unexpected imitation checkpoint")
    base = json.loads(raw)
    manifest = json.loads(
        (ROOT / "datasets" / base["dataset"] / "manifest.json").read_text()
    )
    if base["schema"] != manifest["spec"] or base["epoch"] != c["anchor_epoch"]:
        raise ValueError("Unexpected human dataset schema or epoch")
    t.set_num_threads(4)
    t.manual_seed(c["seed"])
    bins = centers()
    n = bins.shape[1]
    model = initialize(base, n)
    train, val = [
        prepare(manifest, s, settings["length"], bins) for s in ("train", "val")
    ]
    keys = train[2][train[3]].mean(0)
    weights = ((1 - keys) / keys.clamp_min(0.001)).sqrt().clamp(1, 4)
    opt = t.optim.AdamW(
        [
            dict(params=model.lstm.parameters(), lr=settings["core_lr"]),
            dict(params=model.head.parameters(), lr=settings["head_lr"]),
        ]
    )

    def loss(split, ids):
        x, labels, buttons, valid = (a[ids] for a in split)
        out = model(x)[valid]
        camera = F.cross_entropy(
            out[:, : 2 * n].reshape(-1, n), labels[valid].flatten()
        )
        keys = F.binary_cross_entropy_with_logits(
            out[:, -15:], buttons[valid], pos_weight=weights
        )
        return camera + keys, camera, keys

    best = math.inf
    history = []
    for epoch in range(1, settings["epochs"] + 1):
        model.train()
        for ids in t.randperm(len(train[0])).split(64):
            opt.zero_grad(set_to_none=True)
            loss(train, ids)[0].backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1, error_if_nonfinite=True)
            opt.step()
        model.eval()
        with t.no_grad():
            total = t.zeros(3)
            for ids in t.arange(len(val[0])).split(128):
                total += t.stack(loss(val, ids)) * val[3][ids].sum()
            score, camera, keys = (total / val[3].sum()).tolist()
        history.append(
            dict(epoch=epoch, validation=score, camera_nll=camera, key_bce=keys)
        )
        print(json.dumps(history[-1]), flush=True)
        if score < best:
            best = score
            chosen = dict(
                epoch=epoch, state={k: v.clone() for k, v in model.state_dict().items()}
            )
        elif epoch - chosen["epoch"] >= settings["patience"]:
            break
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("xb") as f:
        t.save(
            dict(
                **chosen,
                history=history,
                bins=bins,
                source=c["anchor_sha"],
                dataset=base["dataset"],
                train_decisions=int(train[3].sum()),
            ),
            f,
        )
    print(
        "Selected",
        chosen["epoch"],
        "sha256",
        hashlib.sha256(out.read_bytes()).hexdigest(),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True)
    fit(yaml.safe_load(Path(parser.parse_args().config).read_text()))
