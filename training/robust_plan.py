"""Materialize configs by default. Launch only with an explicit --execute."""

from pathlib import Path
import argparse, hashlib, json, subprocess, sys
import yaml

ROOT = Path(".bot-lab/experiments/robust-film")
SOURCE = "20261220-084726-ed4445"
PARENT = Path(".bot-lab/runs") / SOURCE
ROLES = ["holdout", "flank", "infiltrate", "rush", "camp"]
ARMS = {
    "control": ("parent", {}, "Continue FiLM with a fresh optimizer and league."),
    "short": (
        "control",
        dict(starts="short"),
        "Control for 20-second rounds and extra respawns.",
    ),
    "synthetic": (
        "short",
        dict(starts="synthetic"),
        "Stage randomized attacks behind or beside base defenders.",
    ),
    "human": (
        "short",
        dict(starts="human"),
        "Recreate rear approaches mined only from training replays.",
    ),
    "memory": (
        "control",
        dict(memory=True),
        "Add damage change and short stereo shot and footstep traces.",
    ),
    "response": (
        "synthetic",
        dict(memory=True, starts="synthetic"),
        "Test memory with randomized rear approaches.",
    ),
    "style": (
        "control",
        dict(style=True),
        "Sample per-life lateral and advance preferences with a small movement incentive.",
    ),
    "diverse": (
        "control",
        dict(diverse=True),
        "Sample policy age bands before prioritizing difficult opponents.",
    ),
    "specialists": (
        "control",
        dict(specialists=True),
        "Replace a quarter of neural opponent draws with frozen FiLM exploiters.",
    ),
    "tracks": (
        "control",
        dict(tracks=True),
        "Restore four-second stale enemy tracks while retaining visible contact memory.",
    ),
    "combined": (
        "response",
        dict(memory=True, style=True, starts="both", diverse=True, specialists=True),
        "Combine mixed starting geometry, sensory memory, style, age diversity and specialists.",
    ),
}


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def plan(seed):
    folder = ROOT / str(seed)
    paths = {name: folder / name for name in ROLES}
    poses = ROOT / "poses.json"
    parent = PARENT / "actor-3134.json"
    assert sha(parent) == sha(PARENT / "model.json")
    base = yaml.safe_load(Path("training/configs/adaptive-film.yaml").read_text())
    base.update(
        group="robust-film",
        seed=seed,
        transfer_run=SOURCE,
        transfer_sha=sha(PARENT / "resume.pt"),
        baseline_sha=sha(parent),
        fork_step=3134,
        comparison_run=SOURCE,
        comparison_variant="adaptive_film",
        budget=8_000_000,
        eval_pairs=6,
        eval_every=8192,
        robust_trials=24,
    )
    jobs = {}
    for i, name in enumerate(ROLES):
        jobs[name] = dict(
            base,
            variant="raid_" + name,
            seed=seed + 100 + i,
            budget=2_000_000,
            eval_pairs=0,
            raider=name,
            fixed=str(parent),
            match_weights=[1, 0, 0],
            hardpoint_fraction=0.5,
            robust=dict(memory=False, style=False),
            output=str(paths[name]),
            change_note="Train a " + name + " specialist against frozen FiLM.",
        )
    for name, (control, patch, note) in ARMS.items():
        flags = dict(memory=False, style=False) | patch
        c = dict(
            base,
            variant="robust_" + name,
            robust=flags,
            contrast=control,
            change_note=note + " Compare with " + control + ".",
            holdout=str(paths["holdout"] / "model.json"),
        )
        if patch.get("starts") in ("human", "both"):
            c.update(
                pose_file=str(poses),
                pose_sha=sha(poses),
                pose_dataset=json.loads(poses.read_text())["dataset"],
            )
        if flags.get("specialists"):
            c["specialists"] = [str(paths[k] / "model.json") for k in ROLES[1:]]
        if flags.get("tracks"):
            c["visible_enemies"] = False
        jobs[name] = c
    return jobs


def focused(seed):
    jobs = plan(seed)
    a = dict(
        jobs["specialists"],
        contrast="parent",
        change_note="Train against four frozen specialists. Compare with frozen FiLM #3134.",
    )
    b = dict(
        a,
        variant="robust_specialists_tracks",
        contrast="specialists",
        visible_enemies=False,
        robust=dict(a["robust"], tracks=True),
        change_note="Same specialists and budget. Keep last observed enemy tracks for up to four seconds after losing sight.",
    )
    return {**{k: jobs[k] for k in ROLES}, "attack": a, "attack_tracks": b}


def reference(seed, name, folder):
    # Score frozen policies separately. Never edit their training histories.
    manifest = json.loads(
        Path(".bot-lab/experiments/round-robin-601/manifest.json").read_text()
    )["files"]
    run = PARENT if name == "parent" else Path(".bot-lab/runs") / manifest[name]["id"]
    model = run / "model.json"
    if name != "parent" and sha(model) != manifest[name]["sha"]:
        raise ValueError("Reference export changed: " + name)
    dest = folder / ("diagnostic-" + name + ".json")
    if not dest.exists():
        subprocess.run(
            [
                "node",
                "training/robust_eval.mjs",
                model,
                folder / "holdout/model.json",
                dest,
                "24",
            ],
            check=True,
        )
    stats = json.loads(dest.read_text())["stats"]
    (run / "diagnostic.json").write_text(
        json.dumps(dict(stats, bank="film-v1-" + str(seed)))
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--execute", action="store_true")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--retrospective", action="store_true")
    group.add_argument("--focused", action="store_true")
    parser.add_argument("--seeds", type=int, nargs="+", default=[601])
    parser.add_argument(
        "--mode", choices=["online", "offline", "disabled"], default="online"
    )
    args = parser.parse_args()
    for seed in args.seeds:
        folder = ROOT / str(seed)
        folder.mkdir(parents=True, exist_ok=True)
        jobs = focused(seed) if args.focused else plan(seed)
        for name, c in jobs.items():
            path = folder / (name + ".yaml")
            text = yaml.safe_dump(c)
            if path.exists() and path.read_text() != text:
                raise ValueError("Config drift: " + name)
            path.write_text(text)
            print(seed, name, c["budget"], c["change_note"], flush=True)
        if not args.execute:
            continue
        if args.retrospective:
            for name in (
                "mix",
                "exploit",
                "anneal",
                "v34",
                "v33",
                "v33_visible",
                "v32",
                "v32_visible",
            ):
                reference(seed, name, folder)
            continue
        # Exclusive log creation prevents accidentally retraining completed jobs.
        for name, c in jobs.items():
            if name in ("control", "attack"):
                reference(seed, "parent", folder)
            marker = folder / (name + ".done")
            if marker.exists():
                out = Path(marker.read_text())
                if not (out / "model.json").exists():
                    raise FileNotFoundError(out)
                continue
            log = folder / (name + ".log")
            with log.open("x") as f:
                subprocess.run(
                    [
                        sys.executable,
                        "training/selfplay.py",
                        "--config",
                        folder / (name + ".yaml"),
                        "--mode",
                        args.mode,
                    ],
                    stdout=f,
                    check=True,
                )
            out = Path(log.read_text().splitlines()[0])
            last = json.loads((out / "metrics.jsonl").read_text().splitlines()[-1])
            if last["train/budget_used"] != c["budget"]:
                raise RuntimeError("Incomplete decision budget")
            marker.write_text(str(out))


if __name__ == "__main__":
    main()
