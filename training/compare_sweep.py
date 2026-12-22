"""Make a local report for a completed matched GRU sweep."""

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(".bot-lab")


def read_run(folder):
    config = json.loads((folder / "config.json").read_text())
    history = [
        json.loads(line) for line in (folder / "metrics.jsonl").read_text().splitlines()
    ]
    epochs = [row for row in history if "epoch" in row]
    test = next(row for row in history if "best_epoch" in row)
    best = min(epochs, key=lambda row: row["val/loss"])
    if len(epochs) != config["epochs"] or best["epoch"] != test["best_epoch"]:
        raise ValueError(f"Incomplete run or inconsistent checkpoint in {folder}")
    matches = json.loads((folder / "model.json.matches.json").read_text())
    return {
        "config": config,
        "epochs": epochs,
        "test": test,
        "best": best,
        "link": json.loads((folder / "link.json").read_text()),
        "matches": matches,
    }


def report(group):
    runs = {}
    for file in sorted((ROOT / "runs").glob("*/config.json")):
        cfg = json.loads(file.read_text())
        if cfg.get("group") == group:
            runs[cfg["variant"]] = read_run(file.parent)
    if set(runs) != {"control", "A", "B", "C", "D"}:
        raise ValueError("Expected five completed sweep runs")
    ref = runs["control"]
    for k in [
        "code_hash",
        "seed",
        "hidden",
        "sequence_length",
        "batch_size",
        "schedule",
        "dataset",
        "epochs",
    ]:
        if len({run["config"][k] for run in runs.values()}) != 1:
            raise ValueError(f"Unmatched {k}")
    lines = [
        "# GRU regularization sweep",
        "",
        f"Dataset `{ref['config']['dataset']}` · training seed {ref['config']['seed']} · 300 epochs · cosine schedule",
        "",
        "## Validation-selected checkpoints",
        "",
        "| W&B run | Initial LR | Dropout | Decay | Best epoch | Best validation | Final validation | Test loss | Movement F1 | Fire F1 | Yaw MAE |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for label, r in runs.items():
        c, b, t = r["config"], r["best"], r["test"]
        lines.append(
            f"| [{label}]({r['link']}) | {c['learning_rate']} | {c['dropout']} | {c['weight_decay']} | {b['epoch']} | {b['val/loss']:.4f} | {r['epochs'][-1]['val/loss']:.4f} | {t['test/loss']:.4f} | {t['test/movement_f1']:.1%} | {t['test/fire_f1']:.1%} | {t['test/yaw_mae_deg']:.2f}° |"
        )
    lines += [
        "",
        "## Paired gameplay",
        "",
        "Each row averages 20 one-minute matches for the selected checkpoint. Intervals are 95% paired bootstrap intervals for the mean change in kills versus control across gameplay seeds. They exclude training-seed uncertainty and are exploratory.",
        "",
    ]
    for mode in ["hardpoint", "tdm"]:
        lines += [
            f"### {mode.upper()}",
            "",
            "| Run | Kills | Δ kills interval | Deaths | Damage | Accuracy | Held (s) | Team wins | Longest stall (s) | Yaw per step |",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
        for label, r in runs.items():
            rows = sorted(
                [v for v in r["matches"] if v["mode"] == mode], key=lambda v: v["seed"]
            )
            if [v["seed"] for v in rows] != list(range(100, 120)):
                raise ValueError("Missing paired seed")
            values = {
                k: np.mean([v[k] for v in rows])
                for k in [
                    "kills",
                    "deaths",
                    "damage",
                    "accuracy",
                    "held",
                    "win",
                    "maxStall",
                    "yawDegrees",
                ]
            }
            kills = np.array([v["kills"] for v in rows])
            if label == "control":
                baseline = kills
                interval = "—"
            else:
                draws = np.random.default_rng(17).choice(
                    kills - baseline, size=(10000, len(kills))
                )
                lo, hi = np.quantile(draws.mean(1), [0.025, 0.975])
                interval = f"[{lo:+.2f}, {hi:+.2f}]"
            lines.append(
                f"| {label} | {values['kills']:.2f} | {interval} | {values['deaths']:.2f} | {values['damage']:.1f} | {values['accuracy']:.1%} | {values['held']:.2f} | {values['win']:.0%} | {values['maxStall']:.2f} | {values['yawDegrees']:.2f}° |"
            )
        lines.append("")
    lines += [
        "## Learning curves",
        "",
        "Validation loss by epoch",
        "",
        "| Epoch | Control | A | B | C | D |",
        "|---:|---:|---:|---:|---:|---:|",
    ]
    for i in (1, 25, 50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300):
        lines.append(
            f"| {i} | "
            + " | ".join(
                f"{runs[k]['epochs'][i - 1]['val/loss']:.4f}"
                for k in ("control", "A", "B", "C", "D")
            )
            + " |"
        )
    output = ROOT / "sweeps" / group / "report.md"
    output.write_text("\n".join(lines) + "\n")
    print(output)


if __name__ == "__main__":
    report(sys.argv[1])
