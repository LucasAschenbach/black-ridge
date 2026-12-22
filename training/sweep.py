"""Run the matched GRU regularization sweep in serial, with one W&B run per arm."""

import subprocess
import sys
import time
from pathlib import Path

import yaml
from dataset import ROOT

# Initial learning rate, dropout immediately before the linear head, AdamW decay.
ARMS = {
    "control": (0.001, 0.0, 0.01),
    "A": (0.003, 0.0, 0.01),
    "B": (0.001, 0.15, 0.01),
    "C": (0.001, 0.0, 0.05),
    "D": (0.003, 0.15, 0.05),
}


def main():
    dataset = (ROOT / "datasets/current").read_text().strip()
    base = yaml.safe_load(Path("training/configs/gru128.yaml").read_text())
    group = time.strftime("regularization-%Y%m%d-%H%M%S")
    directory = ROOT / "sweeps" / group
    directory.mkdir(parents=True)
    print(group, dataset, flush=True)
    for variant, (rate, dropout, decay) in ARMS.items():
        config = base | {
            "epochs": 300,
            "schedule": "cosine",
            "learning_rate": rate,
            "dropout": dropout,
            "weight_decay": decay,
            "group": group,
            "variant": variant,
            "simulation_interval": 100,
            "paired_eval": True,
        }
        if variant != "control":
            config["comparison_variant"] = "control"
        path = directory / f"{variant}.yaml"
        path.write_text(yaml.safe_dump(config))
        print("Starting", variant, flush=True)
        with (directory / f"{variant}.log").open("w") as log:
            subprocess.run(
                [
                    sys.executable,
                    "training/train.py",
                    "--dataset",
                    dataset,
                    "--config",
                    str(path),
                ],
                stdout=log,
                stderr=subprocess.STDOUT,
                check=True,
            )


if __name__ == "__main__":
    main()
