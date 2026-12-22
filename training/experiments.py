"""Predeclared v3 comparisons. Default command prints a plan without starting jobs."""

import argparse
import json
import random
import statistics
import subprocess
import sys
import time
from pathlib import Path

import yaml

BASE = Path("training/configs/selfplay-v3.yaml")
LONG = {
    "horizon": 256,
    "sequence": 64,
    "minibatch_sequences": 48,
    "gamma": 0.998,
    "gae_lambda": 0.985,
}
BOTH = dict(**LONG, team_value=True)
RICH = dict(**BOTH, entities=True)
AUX = dict(**RICH, auxiliary=True)
MIX = dict(**AUX, match_weights=[0.85, 0.10, 0.05])
ARMS = {
    "legacy": (None, {"modern": False}),
    "v30": ("legacy", {}),
    "critic": ("v30", {"team_value": True}),
    "horizon": ("v30", LONG),
    "v31": ("critic", BOTH),
    "v32": ("v31", RICH),
    "v32_mean": ("v32", dict(**RICH, mean_pool=True)),
    "v32_visible": ("v32", dict(**RICH, visible_enemies=True)),
    "v33": ("v32", AUX),
    "mix": ("v33", MIX),
    "anneal": ("mix", dict(**MIX, anneal=True)),
    "exploit": ("mix", dict(**MIX, exploit=True)),
    "v34": ("exploit", dict(**MIX, exploit=True, anneal=True)),
}
ROLES = ("defender", "rusher", "runner")


def plan(seed, smoke, budget):
    base = yaml.safe_load(BASE.read_text())
    base.update(seed=seed, budget=budget, eval_pairs=12)
    if smoke:
        base.update(
            envs=4,
            workers=2,
            durations=[2],
            eval_pairs=1,
            eval_duration=2,
            eval_shards=1,
            budget=2300,
            save_every=2,
            snapshot_every=1,
        )
    jobs = {}
    for name, (_, patch) in ARMS.items():
        if name == "exploit":
            for j, role in enumerate(ROLES):
                jobs[role] = (
                    base
                    | AUX
                    | {
                        "variant": role,
                        "role": role,
                        "seed": seed + 100 + j,
                        "hardpoint_fraction": 0.95 if role == "runner" else 0.5,
                        "match_weights": [1, 0, 0],
                        "eval_pairs": 0,
                        "budget": max(1024, base["budget"] // 5),
                    }
                )
        c = base | patch | {"variant": name}
        if smoke:
            c.update(
                sequence=32,
                horizon=64 if name in ("legacy", "v30", "critic") else 128,
                minibatch_sequences=8,
            )
        jobs[name] = c
    return jobs


def duel(a, b, c):
    from concurrent.futures import ThreadPoolExecutor

    shards = min(c["eval_shards"], c["eval_pairs"])

    def play(i):
        raw = subprocess.check_output(
            [
                "node",
                "training/benchmark_v2.mjs",
                a,
                b / "model.json",
                str(c["eval_pairs"]),
                str(c["eval_duration"]),
                "parent",
                str(i),
                str(shards),
                "duel",
            ]
        )
        return json.loads(raw)

    with ThreadPoolExecutor(shards) as pool:
        return [r for part in pool.map(play, range(shards)) for r in part]


def score(rows, mode):
    pairs = {}
    for r in rows:
        if r["mode"] == mode:
            pairs.setdefault(r["seed"], []).append(
                (1 + (r["margin"] > 0) - (r["margin"] < 0)) / 2
            )
    if any(len(v) != 2 for v in pairs.values()):
        raise ValueError("Incomplete side pair")
    return [statistics.mean(v) for v in pairs.values()]


def interval(matrix):
    rng = random.Random(312)
    # Resample training runs and shared evaluation seed pairs, preserving sides.
    samples = []
    for _ in range(1000):
        cols = rng.choices(range(len(matrix[0])), k=len(matrix[0]))
        samples.append(
            statistics.mean(
                row[i] for row in rng.choices(matrix, k=len(matrix)) for i in cols
            )
        )
    samples.sort()
    return f"{statistics.mean(map(statistics.mean, matrix)):.1%} [{samples[25]:.1%}, {samples[974]:.1%}]"


def report(root):
    lines = [
        "# " + root.name,
        "",
        "Side-swapped score against the comparison arm, with a paired bootstrap interval. Draws count half.",
        "",
        "| Arm | Comparison | TDM | Hardpoint |",
        "|---|---|---|---|",
    ]
    for name, (parent, _) in ARMS.items():
        paths = sorted(root.glob(f"*/{name}-duel.json"))
        if not paths:
            continue
        samples = [json.loads(p.read_text()) for p in paths]
        vals = [
            interval([score(rows, m) for rows in samples]) for m in ["tdm", "hardpoint"]
        ]
        lines.append(f"| {name} | {parent} | {' | '.join(vals)} |")
    lines.extend(
        [
            "",
            "## Common opponents",
            "",
            "Scores are means across training seeds. Latency is local Node inference for seven players, excluding simulation.",
            "",
            "| Arm | Seeds | TDM vs v2 | HP vs v2 | TDM vs scripts | HP vs scripts | HP key changes/s vs v2 | Median ms | Parameters |",
            "|---|---|---|---|---|---|---|---|---|",
        ]
    )
    for name in ARMS:
        history = []
        for path in sorted(root.glob("*/runs.json")):
            directory = json.loads(path.read_text()).get(name)
            if directory:
                history.append(
                    json.loads(
                        (Path(directory) / "metrics.jsonl").read_text().splitlines()[-1]
                    )
                )
        if history:
            keys = [
                "initial/tdm_points",
                "initial/hardpoint_points",
                "eval/tdm_points",
                "eval/hardpoint_points",
                "initial/hardpoint_key_changes_sec",
                "cost/seven_p50_ms",
                "cost/actor_parameters",
            ]
            vals = [
                format(
                    statistics.mean(row[k] for row in history),
                    ".1%" if k.endswith("points") else ".2f",
                )
                for k in keys
            ]
            lines.append(f"| {name} | {len(history)} | {' | '.join(vals)} |")
    if root.name.startswith("smoke"):
        lines.insert(
            1,
            "\nPipeline check only. These short matches cannot measure playing strength.",
        )
    (root / "report.md").write_text("\n".join(lines) + "\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "action", choices=["plan", "smoke", "run"], default="plan", nargs="?"
    )
    parser.add_argument("--seeds", type=int, nargs="+", default=[601, 602, 603])
    parser.add_argument("--budget", type=int, default=20000000)
    parser.add_argument(
        "--mode", choices=["online", "offline", "disabled"], default="online"
    )
    parser.add_argument("--through", choices=list(ARMS), default="v34")
    args = parser.parse_args()
    smoke = args.action == "smoke"
    if args.budget <= 0 or len(set(args.seeds)) != len(args.seeds):
        parser.error("Use positive budget and distinct seeds")
    group = time.strftime(("smoke-" if smoke else "") + "v3-%Y%m%d-%H%M%S")
    root = Path(".bot-lab/experiments") / group
    if args.action == "plan":
        for name, c in plan(args.seeds[0], False, args.budget).items():
            print(
                name,
                c["budget"],
                ARMS[name][0] if name in ARMS else "specialist vs frozen v33",
            )
            if name == args.through:
                break
        print("Training seeds", args.seeds)
        return
    print(root, flush=True)
    for seed in args.seeds[:1] if smoke else args.seeds:
        allowed = root / "allowed-seeds.txt"
        if allowed.is_file() and str(seed) not in allowed.read_text().split():
            print(f"Sweep held before training {seed} by {allowed}", flush=True)
            return
        folder = root / str(seed)
        folder.mkdir(parents=True)
        outputs = {}
        for name, c in plan(seed, smoke, args.budget).items():
            c["group"] = group
            if name in ARMS and (control := ARMS[name][0]):
                c["comparison_run"] = outputs[control].name
            if smoke:
                c["output"] = str(folder / name)
            if name in ROLES:
                c["fixed"] = str(outputs["v33"] / "model.json")
            if c.get("exploit"):
                c["specialists"] = [str(outputs[k] / "model.json") for k in ROLES]
            path = folder / (name + ".yaml")
            path.write_text(yaml.safe_dump(c))
            print(seed, name, flush=True)
            log = folder / (name + ".log")
            with log.open("w") as fp:
                subprocess.run(
                    [
                        sys.executable,
                        "training/selfplay.py",
                        "--config",
                        path,
                        "--mode",
                        "disabled" if smoke else args.mode,
                    ],
                    stdout=fp,
                    check=True,
                )
            out = outputs[name] = Path(log.read_text().splitlines()[0])
            (folder / "runs.json").write_text(
                json.dumps({k: str(v) for k, v in outputs.items()}, indent=2)
            )
            last = json.loads((out / "metrics.jsonl").read_text().splitlines()[-1])
            if last["train/budget_used"] != c["budget"]:
                raise RuntimeError("Budget not met")
            if name in ARMS and (parent := ARMS[name][0]):
                rows = duel(out, outputs[parent], c)
                (folder / (name + "-duel.json")).write_text(json.dumps(rows))
            report(root)
            if name == args.through:
                break


if __name__ == "__main__":
    main()
