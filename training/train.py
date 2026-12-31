"""Train a recurrent behavioral cloning policy. Run from the repository root."""

import argparse
import json
import subprocess
import time
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import torch as t
import yaml
from dataset import ROOT, digest
from torch import nn


class Policy(nn.Module):
    def __init__(self, d, h, a, dropout=0.0, architecture="GRU"):
        super().__init__()
        if architecture == "LSTM":
            self.lstm = nn.LSTM(d, h, batch_first=True)
        else:
            self.gru = nn.GRU(d, h, batch_first=True)
        self.dropout = nn.Dropout(dropout)
        self.head = nn.Linear(h, a)

    def forward(self, x):
        core = self.lstm if hasattr(self, "lstm") else self.gru
        return self.head(self.dropout(core(x)[0]))


def batches(manifest, part, length):
    xs, ys, ms = [], [], []
    for r in manifest["records"]:
        if not r["usable"] or r["split"] != part:
            continue
        data = pq.read_table(
            ROOT / "datasets" / manifest["id"] / (r["id"] + ".parquet")
        )

        def array(key, data=data):
            return data[key].combine_chunks().values.to_numpy().reshape(len(data), -1)

        x, y = array("x"), array("y")
        segments = data["segment"].to_numpy()
        for chunk in np.split(np.arange(len(data)), np.where(np.diff(segments))[0] + 1):
            for start in range(0, len(chunk), length):
                ids = chunk[start : start + length]
                pad = ((0, length - len(ids)), (0, 0))
                xs.append(np.pad(x[ids], pad))
                ys.append(np.pad(y[ids], pad))
                ms.append(np.arange(length) < len(ids))
    if not xs:
        raise ValueError("Empty " + part + " split")
    return tuple(t.from_numpy(np.stack(a)) for a in (xs, ys, ms))


def metrics(pred, y):
    aim = (pred[:, :2] / 20 - y[:, :2]).abs().mean(0) * 180 / np.pi
    b = pred[:, 2:] > 0
    actual = y[:, 2:] > 0

    def f1(p, q):
        return float(2 * (p & q).sum() / (p.sum() + q.sum()).clamp_min(1))

    return {
        "yaw_mae_deg": float(aim[0]),
        "pitch_mae_deg": float(aim[1]),
        "button_f1": f1(b, actual),
        "movement_f1": f1(b[:, :4], actual[:, :4]),
        "fire_f1": f1(b[:, -1], actual[:, -1]),
        "fire_rate": float(b[:, -1].float().mean()),
        "human_fire_rate": float(actual[:, -1].float().mean()),
        "human_yaw_deg": float(y[:, 0].abs().mean() * 180 / np.pi),
    }


def train():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", default="training/default.yaml")
    parser.add_argument(
        "--mode", choices=["offline", "online", "disabled"], default="online"
    )
    parser.add_argument("--epochs", type=int)
    parser.add_argument("--dataset")
    parser.add_argument(
        "--continue-from", help="Start a new run from a feedback run's best checkpoint"
    )
    parser.add_argument(
        "--patience",
        type=int,
        help="Stop after this many epochs without lower validation loss",
    )
    args = parser.parse_args()
    if args.patience is not None and args.patience < 1:
        parser.error("Patience must be positive")
    initial = None
    start_epoch = 0
    if args.continue_from:
        if args.dataset or args.config != "training/default.yaml":
            parser.error("A continuation inherits the parent dataset and config")
        parent = ROOT / "runs" / args.continue_from / "best.pt"
        initial = t.load(parent, weights_only=True, map_location="cpu")
        cfg = initial["config"].copy()
        start_epoch = initial["epoch"]
        if not cfg.get("feedback") or cfg["schedule"] != "constant":
            parser.error("Continuation requires a constant-rate feedback checkpoint")
        if not args.epochs or args.epochs <= start_epoch:
            parser.error("--epochs must exceed the parent checkpoint epoch")
        cfg.update(
            comparison_run=args.continue_from,
            start_epoch=start_epoch,
            source_digest=digest(parent.read_bytes()),
            change_note=f"Continue from epoch {start_epoch} with the same model, optimizer and data. Select by validation loss.",
        )
    else:
        cfg = yaml.safe_load(Path(args.config).read_text())
    if args.epochs is not None:
        cfg["epochs"] = args.epochs
    cfg["patience"] = args.patience
    if (
        cfg["architecture"] not in ("GRU", "LSTM")
        or cfg["epochs"] < 1
        or not 0 < cfg["hidden"] <= 512
    ):
        parser.error("Expected GRU or LSTM, positive epochs, and 1–512 hidden units")
    cfg.setdefault("dropout", 0.0)
    cfg.setdefault("weight_decay", 0.01)
    if not 0 <= cfg["dropout"] < 1 or cfg["weight_decay"] < 0:
        parser.error("Invalid dropout or weight decay")
    t.manual_seed(cfg["seed"])
    t.set_num_threads(4)
    data = ROOT / "datasets"
    key = (
        cfg["dataset"]
        if initial
        else args.dataset or (data / "current").read_text().strip()
    )
    manifest = json.loads((data / key / "manifest.json").read_text())
    spec = manifest["spec"]
    if cfg.get("feedback") and spec["version"] != "ridge-2":
        parser.error("Build a feedback dataset with training/dataset.py --feedback")
    if spec["version"] == "ridge-2" and not cfg.get("feedback"):
        parser.error("Select a feedback config or pin a ridge-1 dataset with --dataset")
    cfg.update(
        dataset=key,
        git=subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
        code_hash=digest(
            b"".join(
                Path(p).read_bytes()
                for p in [
                    __file__,
                    "training/interface.js",
                    "training/feedback.js",
                    "training/environment.js",
                    "training/policy.js",
                    "training/evaluate.js",
                    "training/perception.js",
                    "training/robust_eval.mjs",
                    "training/encounters.mjs",
                    "training/inference.mjs",
                    "multiplayer/simulation.js",
                    "multiplayer/player.js",
                    "multiplayer/rules.js",
                    "src/game/match.js",
                    "src/game/bots.js",
                    "src/game/bot-plans.js",
                    "src/game/bot-posts.js",
                    "src/game/bot-weapons.js",
                    "src/game/loadouts.js",
                    "src/game/tactics.js",
                    "src/game/standings.js",
                    "src/game/navigation.js",
                    "src/game/movement.js",
                    "src/game/combat.js",
                ]
            )
        ),
        schema=spec["version"],
        hz=20,
    )
    run_id = time.strftime("%Y%m%d-%H%M%S") + "-" + key[:6]
    out = ROOT / "runs" / run_id
    out.mkdir(parents=True)
    (out / "config.json").write_text(json.dumps(cfg, indent=2))
    import wandb

    run = wandb.init(
        entity=cfg["entity"],
        project=cfg["project"],
        name=cfg.get("variant", "") + ("-" if cfg.get("variant") else "") + run_id,
        group=cfg.get("group"),
        dir=str(out),
        mode=args.mode,
        config=cfg,
        job_type="behavioral-cloning",
        save_code=False,
        settings=wandb.Settings(disable_git=True),
    )
    if args.mode == "online":
        (out / "link.json").write_text(json.dumps(run.url))
    # Log aggregate data statistics, metrics and checkpoints only.
    stats = {k: manifest[k] for k in ("id", "counts", "seconds", "late", "spec")}
    (out / "dataset.json").write_text(json.dumps(stats))
    if args.mode == "online":
        art = wandb.Artifact("ridge-dataset-summary", type="dataset")
        art.add_file(str(out / "dataset.json"))
        run.log_artifact(art).wait()
        run.use_artifact(art)
    train, val, test = [
        batches(manifest, s, cfg["sequence_length"]) for s in ("train", "val", "test")
    ]
    model = Policy(
        len(spec["names"]),
        cfg["hidden"],
        len(spec["buttons"]) + 2,
        cfg["dropout"],
        cfg["architecture"],
    )
    opt = t.optim.AdamW(
        model.parameters(), lr=cfg["learning_rate"], weight_decay=cfg["weight_decay"]
    )
    # Dropout draws must not change the shuffle order across arms.
    shuffle = (
        t.Generator().manual_seed(cfg["seed"])
        if cfg.get("feedback")
        else t.Generator().set_state(t.get_rng_state())
    )
    schedule = cfg.get("schedule", "constant")
    if schedule not in ("constant", "cosine"):
        raise ValueError("Invalid learning rate schedule")
    scheduler = (
        t.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=cfg["epochs"])
        if schedule == "cosine"
        else None
    )
    truth = train[1][train[2]][:, 2:]
    weights = ((1 - truth.mean(0)) / truth.mean(0).clamp_min(0.001)).sqrt().clamp(1, 4)

    def loss(p, y, x=None):
        if x is not None and cfg.get("feedback"):
            # Give post-hit recovery windows extra weight. No future inputs.
            w = 1 + 2 * x[:, 49]
            aim = nn.functional.smooth_l1_loss(
                p[:, :2], 20 * y[:, :2], reduction="none"
            ).mean(-1)
            keys = nn.functional.binary_cross_entropy_with_logits(
                p[:, 2:], y[:, 2:], pos_weight=weights, reduction="none"
            ).mean(-1)
            return ((aim + keys) * w).sum() / w.sum()
        aim = nn.functional.smooth_l1_loss(p[:, :2], 20 * y[:, :2])
        keys = nn.functional.binary_cross_entropy_with_logits(
            p[:, 2:], y[:, 2:], pos_weight=weights
        )
        return aim + keys

    @t.no_grad()
    def evaluate(split):
        model.eval()
        x, y, valid = split
        p = t.cat([model(xb) for xb in x.split(128)])[valid]
        report = dict(loss=float(loss(p, y[valid])), **metrics(p, y[valid]))
        if cfg.get("feedback"):
            obs = x[valid]
            for label, mask in [
                ("under_fire", obs[:, 49] > 0),
                ("rear", obs[:, 51] < -0.3),
            ]:
                report[label + "_samples"] = int(mask.sum())
                if mask.any():
                    report[label + "_yaw_mae_deg"] = metrics(p[mask], y[valid][mask])[
                        "yaw_mae_deg"
                    ]
        return report

    def export(path, epoch):
        payload = {
            "schema": spec,
            "architecture": cfg["architecture"],
            "hidden": cfg["hidden"],
            "weights": {k: v.tolist() for k, v in model.state_dict().items()},
            "dataset": key,
            "epoch": epoch,
        }
        path.write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False))

    best = float("inf")
    best_epoch = start_epoch
    if initial:
        model.load_state_dict(initial["model"])
        opt.load_state_dict(initial["optimizer"])
        if "shuffle_state" in initial:
            shuffle.set_state(initial["shuffle_state"])
            t.set_rng_state(initial["rng_state"])
        else:
            # First feedback run used its own seeded shuffle generator, no dropout.
            if cfg["dropout"]:
                raise ValueError("Missing RNG state for dropout")
            for _ in range(start_epoch):
                t.randperm(len(train[0]), generator=shuffle)
        best = evaluate(val)["loss"]
        t.save(initial, out / "best.pt")

    def log(m):
        print(json.dumps(m), flush=True)
        with (out / "metrics.jsonl").open("a") as f:
            f.write(json.dumps(m) + "\n")
        run.log(m)

    for epoch in range(start_epoch + 1, cfg["epochs"] + 1):
        model.train()
        start = time.perf_counter()
        total = count = grad = 0
        x, y, mask = train
        for idx in t.randperm(len(x), generator=shuffle).split(cfg["batch_size"]):
            valid = mask[idx]
            opt.zero_grad()
            err = loss(
                model(x[idx])[valid],
                y[idx][valid],
                x[idx][valid] if cfg.get("feedback") else None,
            )
            err.backward()
            grad += float(
                nn.utils.clip_grad_norm_(model.parameters(), 1, error_if_nonfinite=True)
            )
            opt.step()
            total += err.item() * int(valid.sum())
            count += int(valid.sum())
        speed = count / (time.perf_counter() - start)
        v = evaluate(val)
        gameplay = {}
        interval = cfg.get("simulation_interval", 0)
        if interval and epoch % interval == 0:
            path = out / f"epoch-{epoch}.json"
            export(path, epoch)
            gameplay = json.loads(
                subprocess.check_output(
                    ["node", "training/checkpoint.mjs", str(path)], text=True
                )
            )
        log(
            {
                "epoch": epoch,
                **gameplay,
                "train/learning_rate": opt.param_groups[0]["lr"],
                "train/loss": total / count,
                "train/grad_norm": grad / int(np.ceil(len(x) / cfg["batch_size"])),
                "train/samples_per_sec": speed,
                **{"val/" + k: n for k, n in v.items()},
            }
        )
        if scheduler:
            scheduler.step()
        improved = v["loss"] < best
        if improved:
            best, best_epoch = v["loss"], epoch
        stop = epoch == cfg["epochs"] or (
            args.patience is not None and epoch - best_epoch >= args.patience
        )
        if improved or stop:
            state = {
                "model": model.state_dict(),
                "epoch": epoch,
                "optimizer": opt.state_dict(),
                "scheduler": scheduler.state_dict() if scheduler else None,
                "shuffle_state": shuffle.get_state(),
                "rng_state": t.get_rng_state(),
                "config": cfg,
            }
            if improved:
                t.save(state, out / "best.pt")
            if stop:
                t.save(state, out / "last.pt")
                break
    log({"final_test/" + k: n for k, n in evaluate(test).items()})
    ck = t.load(out / "best.pt", weights_only=True)
    model.load_state_dict(ck["model"])
    log(
        {
            "best_epoch": ck["epoch"],
            **{"test/" + k: n for k, n in evaluate(test).items()},
        }
    )
    export(out / "model.json", ck["epoch"])
    probe = t.randn(1, 8, len(spec["names"]))
    (out / "probe.json").write_text(
        json.dumps([probe[0].tolist(), model(probe)[0].detach().tolist()])
    )
    subprocess.run(["node", "training/parity.mjs", str(out)], check=True)
    subprocess.run(["node", "training/evaluate.mjs", run_id], check=True)
    results = json.loads((out / "evaluation.json").read_text())
    summary = {}
    for mode in ["tdm", "hardpoint"]:
        for kind in [cfg["architecture"], "Scripted"]:
            rows = [
                r
                for r in results
                if r["scenario"] == "match" and r["mode"] == mode and r["kind"] == kind
            ]
            for metric in [
                "kills",
                "deaths",
                "damage",
                "held",
                "accuracy",
                "maxStall",
                "distance",
                "yawDegrees",
                "win",
                "cells",
            ]:
                summary[f"eval/{mode}/{kind}/{metric}"] = sum(
                    r[metric] for r in rows
                ) / len(rows)
    for metric in ("moveRate", "visibleRate", "fireRate", "yawDegrees"):
        values = [
            r[metric]
            for r in results
            if r["scenario"] == "match" and r["kind"] == cfg["architecture"]
        ]
        summary["behavior/" + metric] = sum(values) / len(values)
    if cfg.get("paired_eval"):
        paired = json.loads(
            subprocess.check_output(
                [
                    "node",
                    "training/checkpoint.mjs",
                    str(out / "model.json"),
                    "--paired",
                ],
                text=True,
            )
        )
        summary.update({k.replace("rollout/", "paired/"): v for k, v in paired.items()})
    if cfg.get("feedback"):
        for probe_args in [
            [
                "training/robust_eval.mjs",
                out / "model.json",
                "--drills",
                out / "drills.json",
            ],
            ["training/encounters.mjs", out / "model.json", out / "encounters.json"],
            ["training/inference.mjs", out / "model.json"],
        ]:
            summary.update(json.loads(subprocess.check_output(["node", *probe_args])))
    log(summary)
    if args.mode == "online":
        art = wandb.Artifact("ridge-policy", type="model", metadata={"dataset": key})
        for name in ["model.json", "config.json", "best.pt", "evaluation.json"]:
            art.add_file(str(out / name))
        run.log_artifact(art)
    run.finish()
    print("Saved", out)


if __name__ == "__main__":
    train()
