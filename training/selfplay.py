"""Local multi-agent self-play with periodic browser-compatible exports."""

import argparse
import hashlib
import json
import random
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import multimode
import strategic
import torch as t
import yaml
from batch import Batch
from environment import Pool
from league import League
from league_v2 import Curriculum
from rl import Actor, Critic, optimize
from v3 import Entities, TeamValue

ROOT = Path(".bot-lab/runs")


def write(path, obj):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, allow_nan=False))
    tmp.replace(path)


def export(out, actor, base, c, step):
    model = dict(
        base,
        weights={
            k: w.tolist()
            for k, w in actor.state_dict().items()
            if not k.startswith("aux.")
        },
        epoch=step,
        selfplay={"aim_std": c["aim_std"], "version": 1},
    )
    if c.get("v3"):
        model["selfplay"].update(
            modern=c["modern"],
            entities=c.get("entities", False),
            version=3,
            **({"robust": c["robust"]} if c.get("robust") else {}),
            **({"film": True} if c.get("film") else {}),
            **({"adaptive": True} if c.get("adaptive") else {}),
            **({"weapons": True} if c.get("weapons") else {}),
            mean_pool=c.get("mean_pool", False),
            visible_enemies=c.get("visible_enemies", False),
        )
    if c.get("strategic"):
        model["selfplay"].update(
            version=4, strategic=True, mechanics=strategic.calibration(c)
        )
        if actor.camera_bins is not None:
            del model["selfplay"]["aim_std"]
            model["selfplay"].update(version=5, camera_bins=actor.camera_bins.tolist())
    if c.get("multimode"):
        model["selfplay"].update(version=6, multimode=True)
    probe = t.randn(
        1,
        8,
        (
            strategic.WIDTH + strategic.MODE_WIDTH * c.get("multimode", False)
            if c.get("strategic")
            else (
                201
                if c.get("robust")
                else (
                    193
                    if c.get("adaptive")
                    else 153
                    if c.get("weapons")
                    else 137
                    if c.get("entities")
                    else 65
                )
            )
        ),
        generator=t.Generator().manual_seed(37),
    )
    if c.get("film"):
        # Cover cache hits and transitions with varying live state.
        probe[:, :, 137:139] = probe[:, :1, 137:139].clone()
        probe[:, :, 153:191] = probe[:, :1, 153:191].clone()
        if c.get("strategic"):
            probe[:, :, 253:259] = probe[:, :1, 253:259].clone()
            probe[:, 1, 253] += 0.4
        probe[:, 3:5, 170] += 1
        probe[:, 5:7, 187] += 0.5
    write(out / "model.json", model)
    write(out / "probe.json", [probe[0].tolist(), actor(probe)[0].detach().tolist()])
    subprocess.run(["node", "training/parity.mjs", out], check=True)


def source(c):
    return ROOT / c["warm_start"] / f"actor-{c['source_update']}.json"


def warm_start(actor, base, c):
    data = source(c).read_bytes()
    if hashlib.sha256(data).hexdigest() != c["source_sha"]:
        raise ValueError("Warm start digest mismatch")
    initial = json.loads(data)
    if (
        initial["epoch"] != c["source_update"]
        or initial["schema"] != base["schema"]
        or initial["selfplay"]["aim_std"] != c["aim_std"]
    ):
        raise ValueError("Incompatible warm start")
    actor.load_state_dict({k: t.tensor(v) for k, v in initial["weights"].items()})


def baseline(c):
    path = (
        ROOT / (c.get("transfer_run") or c["fork_run"]) / f"actor-{c['fork_step']}.json"
    )
    if hashlib.sha256(path.read_bytes()).hexdigest() != c["baseline_sha"]:
        raise ValueError("Frozen baseline changed")
    return path


def transfer(c, actor, critic):
    # Load the trained GRU, attention, auxiliary heads and team critic before
    # adding the new inputs. A new task distribution needs a fresh league.
    path = ROOT / c["transfer_run"] / "resume.pt"
    if hashlib.sha256(path.read_bytes()).hexdigest() != c["transfer_sha"]:
        raise ValueError("Parent trainer checkpoint changed")
    parent = t.load(path, weights_only=True, map_location="cpu")
    if parent["step"] != c["fork_step"] or any(
        parent["config"][key]
        != (
            True
            if key == "visible_enemies" and c.get("robust", {}).get("tracks")
            else c[key]
        )
        for key in (
            "modern",
            "hidden",
            "entities",
            "visible_enemies",
            "auxiliary",
            "team_value",
            "aim_std",
            "anchor_sha",
        )
    ):
        raise ValueError("Incompatible transfer")
    actor.load_state_dict(parent["modules"][0])
    critic.load_state_dict(parent["modules"][1])
    frozen = json.loads(baseline(c).read_bytes())
    for name, w in frozen["weights"].items():
        t.testing.assert_close(actor.state_dict()[name], t.tensor(w), rtol=0, atol=0)


def fork_state(spec):
    path = ROOT / spec["fork_run"] / "resume.pt"
    if hashlib.sha256(path.read_bytes()).hexdigest() != spec["fork_sha"]:
        raise ValueError("Unexpected parent checkpoint")
    ck = t.load(path, weights_only=True, map_location="cpu")
    if ck["step"] != spec["fork_step"] or not ck["config"].get("v3"):
        raise ValueError("Expected the pinned v3 update")
    if (
        spec["budget"] <= ck["league"]["live"]["decisions"]
        or spec["updates"] <= ck["step"]
    ):
        raise ValueError("Continuation requires a larger budget")
    c = ck["config"]
    c.pop("output", None)
    c.update(spec, comparison_run=spec["fork_run"], comparison_variant=c["variant"])
    baseline(c)
    ck.update(history=[], wandb=None)
    return ck


def compare(out, c, step, reference):
    strategy = bool(c.get("strategic"))
    v2 = bool(c.get("warm_start")) or strategy
    challenge = reference in ("novel", "static", "joint")
    parent = reference == "baseline" or challenge
    if strategy:
        opponent = Path(c["sparring"]) if parent else ROOT / c["init"] / "model.json"
        if parent and c.get("multimode"):
            opponent = out / "actor-0.json"
        elif parent and c.get("comparison_sha"):
            opponent = ROOT / c["comparison_run"] / "model.json"
    else:
        opponent = baseline(c) if parent else source(c) if v2 else ROOT / c["init"]
    shards = min(c.get("eval_shards", 1), c["eval_pairs"])

    def simulate(index):
        return json.loads(
            subprocess.check_output(
                [
                    "node",
                    "training/benchmark_v2.mjs" if v2 else "training/league_eval.mjs",
                    out,
                    opponent,
                    str(c["eval_pairs"]),
                    str(c["eval_duration"]),
                    reference,
                    str(index),
                    str(shards),
                    (
                        ("strategic-novel" if challenge else "strategic")
                        if strategy
                        else (
                            reference
                            if challenge
                            else "duel"
                            if parent
                            else "v3"
                            if c.get("v3")
                            else "v2"
                        )
                    ),
                ]
            )
        )

    with ThreadPoolExecutor(shards) as workers:
        rows = [row for batch in workers.map(simulate, range(shards)) for row in batch]
    rows.sort(key=lambda r: (r["mode"] != "tdm", r["seed"], r["side"]))
    prefix = "eval" if reference == "league" else reference
    stats = {}
    if strategy:
        from calibrate import evaluation

        for key, value in evaluation(rows).items():
            stats[f"mechanics_{prefix}/{key}"] = value
    write(out / f"{reference}-{step}.json", rows)
    for mode in (
        strategic.modes(c)
        if strategy
        else (
            ("hardpoint",) if reference in ("static", "joint") else ("tdm", "hardpoint")
        )
    ):
        margins = [r["margin"] for r in rows if r["mode"] == mode]
        stats[f"{prefix}/{mode}_margin"] = sum(margins) / len(margins)
        stats[f"{prefix}/{mode}_points"] = sum(
            1 if x > 0 else 0.5 if x == 0 else 0 for x in margins
        ) / len(margins)
        if v2:
            games = [r for r in rows if r["mode"] == mode]
            if mode == "ffa":
                stats[f"{prefix}/ffa_points"] = sum(
                    r["placement"] for r in games
                ) / len(games)
            if c.get("weapons"):
                for metric in (
                    "draws_per_min",
                    "returns_per_min",
                    "secondary_shots",
                    "primary_shots",
                ):
                    stats[f"{prefix}/{mode}_{metric}"] = sum(
                        r[metric] for r in games
                    ) / len(games)
                for operator in range(4):
                    subset = [r for r in games if r["operator"] == operator]
                    if subset:
                        stats[f"{prefix}/{mode}_operator_{operator}_margin"] = sum(
                            r["margin"] for r in subset
                        ) / len(subset)
            for metric in (
                "kills",
                "deaths",
                "held",
                "key_changes_sec",
                "idle",
                "fire_rate",
                "fire_without_sight",
                "cells",
                "contact_to_fire",
            ):
                vals = [r[metric] for r in games if r[metric] is not None]
                if vals:
                    stats[f"{prefix}/{mode}_{metric}"] = sum(vals) / len(vals)
            if mode == "hardpoint":
                for i in range(5):
                    reached = [
                        r
                        for r in games
                        if len(r["points"]) > i and r["points"][i] is not None
                    ]
                    if not reached:
                        continue
                    segment = [r["points"][i] for r in reached]
                    for metric in ("score", "conceded", "seconds"):
                        stats[f"{prefix}/zone_{i}_{metric}"] = sum(
                            p[metric] for p in segment
                        ) / len(segment)
                    times = [
                        r["entered"][i]
                        for r in reached
                        if len(r["entered"]) > i and r["entered"][i] is not None
                    ]
                    stats[f"{prefix}/zone_{i}_entered"] = len(times) / len(reached)
                    if times:
                        stats[f"{prefix}/zone_{i}_arrival_s"] = sum(times) / len(times)
    return stats


def encounters(out, c, step):
    stats = {}
    path = out / f"encounters-{step}.json"
    stats.update(
        json.loads(
            subprocess.check_output(
                [
                    "node",
                    "training/encounters.mjs",
                    out / "model.json",
                    path,
                    str(c["encounter_trials"]),
                ]
            )
        )
    )
    write(out / "encounters.json", json.loads(path.read_text()))
    return stats


def evaluate(out, c, step):
    with ThreadPoolExecutor(2) as pool:
        a, b = pool.map(lambda ref: compare(out, c, step, ref), ["league", "initial"])
    stats = {**a, **b}
    if c.get("strategic"):
        for ref in ("baseline", "novel"):
            stats.update(compare(out, c, step, ref))
        for ref in ("baseline", "novel"):
            stats[ref + "/score"] = sum(
                stats[ref + "/" + m + "_points"] for m in strategic.modes(c)
            ) / len(strategic.modes(c))
        stats.update(encounters(out, c, step))
        stats.update(
            {
                "human/" + k: v
                for k, v in c["calibration"]["human"].items()
                if v is not None
            }
        )
        return stats
    if c.get("fork_run") or c.get("transfer_run"):
        stats.update(compare(out, c, step, "baseline"))
        stats["baseline/score"] = (
            stats["baseline/tdm_points"] + stats["baseline/hardpoint_points"]
        ) / 2
    if c.get("adaptive"):
        for challenge in ("novel", "static", "joint"):
            stats.update(compare(out, c, step, challenge))
        stats["transfer/weapons"] = (
            stats["novel/tdm_points"] + stats["novel/hardpoint_points"]
        ) / 2
        stats["transfer/rules"] = stats["static/hardpoint_points"]
        stats["transfer/joint"] = stats["joint/hardpoint_points"]
    if c.get("holdout"):
        stats["bank"] = "film-v1-" + str(c["seed"])
        stats.update(
            json.loads(
                subprocess.check_output(
                    [
                        "node",
                        "training/robust_eval.mjs",
                        out / "model.json",
                        c["holdout"],
                        out / f"robust-{step}.json",
                        str(c["robust_trials"]),
                    ]
                )
            )
        )
    return stats


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", default="training/configs/selfplay.yaml")
    parser.add_argument(
        "--mode", choices=["online", "offline", "disabled"], default="online"
    )
    parser.add_argument("--resume")
    parser.add_argument("--init")
    parser.add_argument(
        "--check",
        action="store_true",
        default=None,  # Fork validation treats any non-None option as an override.
        help="Validate a strategic setup without starting a run or taking optimizer steps",
    )
    for key in (
        "updates",
        "envs",
        "duration",
        "horizon",
        "eval_pairs",
        "eval_duration",
    ):
        parser.add_argument("--" + key.replace("_", "-"), type=int)
    args = parser.parse_args()
    t.set_num_threads(1)
    ck = None
    parent = None
    if args.resume:
        out = ROOT / args.resume
        ck = t.load(out / "resume.pt", weights_only=True, map_location="cpu")
        c = ck["config"]
        if any(
            getattr(args, k) is not None
            for k in (
                "init",
                "envs",
                "duration",
                "horizon",
                "eval_duration",
                "eval_pairs",
            )
        ):
            parser.error(
                "Resume only accepts an updated total update count and logging mode"
            )
        if args.updates is not None:
            c["updates"] = args.updates
        if c.get("budget") and ck["league"]["live"]["decisions"] >= c["budget"]:
            parser.error("Decision budget completed")
        if c["updates"] <= ck["step"]:
            parser.error("Increase --updates to continue")
    else:
        config_path = Path(args.config)
        c = yaml.safe_load(config_path.read_text())
        if c.get("stage_parent"):
            c, parent = multimode.source(c)
        if c.get("fork_run"):
            if any(
                v is not None
                for k, v in vars(args).items()
                if k not in ("config", "mode")
            ):
                parser.error("Use the fork config for continuation settings")
            ck = fork_state(c)
            c = ck["config"]
        # Each sweep job reads its config afresh, even in a long-lived runner.
        # Use the enclosing seed directory because specialists offset c["seed"].
        sweep = config_path.parent.parent
        allowed = sweep / "allowed-seeds.txt"
        if (
            c.get("group") == sweep.name
            and allowed.is_file()
            and config_path.parent.name not in allowed.read_text().split()
        ):
            raise SystemExit(
                f"Sweep held before training {config_path.parent.name} by {allowed}"
            )
        c.update({k: v for k, v in vars(args).items() if k in c and v is not None})
        out = ROOT / (
            time.strftime("%Y%m%d-%H%M%S-")
            + hashlib.sha256(json.dumps(c).encode()).hexdigest()[:6]
        )
    if (
        any(
            c[k] <= 0
            for k in (
                "envs",
                "duration",
                "updates",
                "horizon",
                "sequence",
                "minibatch_sequences",
                "epochs",
                "save_every",
                "snapshot_every",
                "eval_every",
                "eval_duration",
            )
        )
        or c["horizon"] % c["sequence"]
        or c["league_size"] < 2
        or c.get("eval_shards", 1) < 1
        or c["eval_pairs"] < 0
    ):
        parser.error(
            "Check positive intervals, league capacity and horizon divisibility"
        )
    basepath = ROOT / c["init"] / "model.json"
    base = json.loads(basepath.read_text())
    strategy = bool(c.get("strategic"))
    if args.check and (not strategy or ck):
        parser.error("--check requires a new strategic config")
    if strategy:
        strategic.validate(base, c)
        if c.get("comparison_sha"):
            path = ROOT / c["comparison_run"] / "model.json"
            if hashlib.sha256(path.read_bytes()).hexdigest() != c["comparison_sha"]:
                raise ValueError("Frozen comparison checkpoint changed")
    elif (
        base["schema"]["version"] != "ridge-1"
        or base.get("architecture", "GRU") != "GRU"
    ):
        raise ValueError("This self-play trainer requires a ridge-1 GRU anchor")
    sha = hashlib.sha256(basepath.read_bytes()).hexdigest()
    if "selfplay" in base or sha != c.get("anchor_sha", sha):
        raise ValueError("Expected unchanged BC anchor")
    c.update(
        architecture="MAPPO",
        hidden=base["hidden"],
        dataset=base["dataset"],
        anchor_sha=sha,
        bc_epoch=base["epoch"],
    )
    random.seed(c["seed"])
    t.manual_seed(c["seed"])
    v2 = bool(c.get("warm_start")) or strategy
    t.set_num_threads(c.get("threads", 1))
    if strategy:
        camera = strategic.camera_prior(c)
        actor = strategic.StrategicActor(base, camera, c.get("multimode", False))
        c.update(
            prior="LSTM imitation",
            benchmark="Scripts, imitation, FiLM and unseen scenarios",
        )
        if c.get("camera"):
            c.update(
                prior="Categorical camera imitation",
                benchmark="Scripts, imitation, LSTM 100M and unseen scenarios",
            )
        if c.get("multimode"):
            c.update(
                benchmark="Five modes vs frozen stage parent, scripts and imitation"
            )
    elif c.get("weapons"):
        from weapons import WeaponActor

        if not (v2 and c.get("v3") and c.get("modern") and c.get("entities")):
            parser.error("Weapon conditioning requires the v3 entity actor")
        if c.get("film"):
            from film import FilmActor

            actor = FilmActor(base)
        else:
            actor = WeaponActor(base)
    else:
        actor = Actor(base)
    if v2:
        if args.duration is not None:
            c["durations"] = [args.duration]
        if not c["durations"] or any(not 0 < x <= 600 for x in c["durations"]):
            parser.error("Invalid round durations")
        if args.envs:
            c["workers"] = next(
                k
                for k in range(min(c["workers"], c["envs"]), 0, -1)
                if c["envs"] % k == 0
            )
        if c["envs"] % c["workers"]:
            parser.error("workers must divide envs")
        if not strategy:
            warm_start(actor, base, c)
            c.update(
                benchmark="Regular scripts and frozen source",
                prior="v2" if c.get("v3") else "v1",
                architecture="MAPPO",
            )

    if c.get("v3"):
        if c.get("auxiliary") and c["horizon"] < 32:
            parser.error("Auxiliary targets require at least 32 steps")
        # Keep initialization and rollout sampling independent across ablations.
        with t.random.fork_rng():
            if c.get("entities") and not strategy:
                probe = t.randn(4, 64, 137)
                expected = actor(probe[..., :65]).detach()
                actor.entities = Entities(
                    mean_pool=c.get("mean_pool", False),
                    visible_enemies=c.get("visible_enemies", False),
                )
                t.testing.assert_close(actor(probe), expected, rtol=0, atol=0)
            if c.get("weapons") and not c.get("adaptive"):
                actor.enable_weapons()
            if c.get("auxiliary"):
                actor.aux = t.nn.Linear(c["hidden"], 13)
    critic = TeamValue(c["hidden"]) if c.get("team_value") else Critic()
    if strategy:
        critic.multimode = c.get("multimode", False)
        critic.configuration = t.nn.Linear(
            strategic.TAIL + strategic.MODE_WIDTH * critic.multimode, 64, bias=False
        )
        t.nn.init.zeros_(critic.configuration.weight)
    elif c.get("adaptive"):
        if not (
            c.get("transfer_run")
            and c.get("weapons")
            and (c.get("visible_enemies") or c.get("robust", {}).get("tracks"))
        ):
            parser.error(
                "Adaptive training requires a visible weapon policy and parent"
            )
        if not ck and not c.get("robust"):
            transfer(c, actor, critic)
        if c.get("config_critic"):
            critic.configuration = t.nn.Linear(56, 64, bias=False)
            t.nn.init.zeros_(critic.configuration.weight)
        actor.enable_weapons(56)
        c.update(
            prior="adapted 200M parent",
            benchmark="200M parent, v2, scripts and transfer tests",
        )
        if c.get("robust"):
            if not (c.get("film") and c.get("config_critic")):
                raise ValueError("Robust experiments require the FiLM parent")
            if not ck:
                transfer(c, actor, critic)
            actor.enable_robust()
            c.update(prior="FiLM 3134", benchmark="FiLM, transfer and robustness")
    if c.get("v3"):
        t.manual_seed(c["seed"] + 100)
    optimizers = [
        t.optim.Adam(m.parameters(), lr=c[key], eps=1e-5)
        for m, key in [(actor, "learning_rate"), (critic, "critic_lr")]
    ]
    modules = [actor, critic, *optimizers]
    fresh = None
    if parent:
        fresh = multimode.transfer(parent, modules)
        multimode.verify(parent, actor, critic, base, camera)
    if args.check:
        strategic.check(base, c, actor, critic, export, fresh)
        return
    start = 0
    if ck:
        start = ck["step"]
        for m, w in zip(modules, ck["modules"]):
            m.load_state_dict(w)
    if c.get("output"):
        out = Path(c["output"])
    out.mkdir(exist_ok=bool(args.resume))
    print(out, flush=True)
    write(out / "config.json", c)
    if c.get("fork_run") and not args.resume:
        export(out, actor, base, c, start)
        if (out / "model.json").read_bytes() != baseline(c).read_bytes():
            raise ValueError("Restored actor differs from baseline")
    elif strategy and camera and not ck:
        # Preserve the fitted policy for direct comparisons before any PPO steps.
        export(out, actor, base, c, 0)
        (out / "actor-0.json").write_bytes((out / "model.json").read_bytes())
        write(out / "camera-fit.json", camera["history"])
    history = out / "metrics.jsonl"
    if ck:
        history.write_text("".join(ck["history"]))
    run = None
    if args.mode != "disabled":
        import wandb

        run = wandb.init(
            entity=c["entity"],
            project=c["project"],
            name=(
                c["variant"] + "-" if c.get("v3") else "mappo-v2-" if v2 else "mappo-"
            )
            + out.name,
            group=c.get("group", "selfplay-v2" if v2 else "selfplay"),
            config=c,
            dir=str(out.resolve()),
            mode=args.mode,
            save_code=False,
            settings=wandb.Settings(disable_git=True),
            id=ck.get("wandb") if ck and args.mode == "online" else None,
            resume="allow" if args.resume and args.mode == "online" else None,
        )
        if args.mode == "online":
            write(out / "link.json", run.url)
    with (
        Batch(
            c["envs"],
            c["workers"],
            c.get("v3", False),
            c.get("weapons", False),
            c.get("adaptive", False),
            bool(c.get("robust")),
            strategy,
            c.get("multimode", False),
        )
        if v2
        else Pool(c["envs"])
    ) as pool:
        league = (Curriculum if v2 else League)(
            pool, actor, c, ck["league"] if ck else fresh
        )
        if not ck:
            f = pool.schema if v2 else league.frames[0]
            if any(f[k] != base["schema"][k] for k in ("names", "buttons", "version")):
                raise ValueError("Incompatible BC schema")
        else:
            random.setstate(ck["rng"])
            t.set_rng_state(ck["torch"])
        for step in range(start + 1, c["updates"] + 1):
            before = time.perf_counter()
            rows, bootstrap, stats = league.collect(critic)
            collected = time.perf_counter()
            training = c
            reached = False
            if c.get("budget"):
                excess = max(0, league.decisions - c["budget"])
                reached = league.decisions >= c["budget"]
                if reached:
                    # Exclude overshoot from gradients, most recent samples first.
                    for row in reversed(rows):
                        if not excess:
                            break
                        mask = row["valid"]
                        idx = mask.flatten().nonzero().flatten()[-excess:]
                        row["valid"] = (
                            mask.flatten().index_fill(0, idx, False).view_as(mask)
                        )
                        row["carry"] = row["carry"] & row["valid"]
                        excess -= len(idx)
                stats["train/budget_used"] = min(c["budget"], league.decisions)
                if c.get("anneal"):
                    training = dict(
                        c,
                        anchor_kl=c["anchor_kl"]
                        * (1 - 0.8 * stats["train/budget_used"] / c["budget"]),
                    )
                    stats["ppo/anchor_weight"] = training["anchor_kl"]
            stats.update(optimize(actor, critic, optimizers, rows, bootstrap, training))
            stats.update(
                update=step,
                **{
                    "train/collect_sec": collected - before,
                    "train/optimize_sec": time.perf_counter() - collected,
                },
                **{
                    "train/decisions_sec": stats["train/active"]
                    / (time.perf_counter() - before)
                },
            )
            if step % c["snapshot_every"] == 0:
                league.snapshot(step)
            final = reached or step == c["updates"]
            test = c["eval_pairs"] and (final or step % c["eval_every"] == 0)
            probe = strategy and (step == 4 or step % c["probe_every"] == 0)
            save = (
                final
                or test
                or probe
                or step % c["save_every"] == 0
                or (v2 and step == 4)
            )
            if save:
                export(out, actor, base, c, step)
            if test:
                stats.update(evaluate(out, c, step))
                if c.get("v3"):
                    stats.update(
                        json.loads(
                            subprocess.check_output(
                                ["node", "training/inference.mjs", out / "model.json"]
                            )
                        )
                    )
            elif probe:
                stats.update(encounters(out, c, step))
            # Preserve each evaluated actor in case later training regresses.
            if (test or probe) and c.get("keep_evaluated"):
                (out / f"actor-{step}.json").write_bytes(
                    (out / "model.json").read_bytes()
                )
            line = json.dumps(stats, allow_nan=False)
            print(line, flush=True)
            with history.open("a") as fp:
                print(line, file=fp)
            if save:
                t.save(
                    {
                        "step": step,
                        "config": c,
                        "modules": [m.state_dict() for m in modules],
                        "league": league.save(),
                        "rng": random.getstate(),
                        "torch": t.get_rng_state(),
                        "history": history.read_text().splitlines(True),
                        "wandb": run.id if run and args.mode == "online" else None,
                    },
                    out / "resume.tmp",
                )
                (out / "resume.tmp").replace(out / "resume.pt")
            if run:
                run.log(stats, step=step)
            if reached:
                break
    if run:
        if args.mode == "online":
            art = wandb.Artifact("ridge-selfplay", type="model")
            for name in (
                "model.json",
                "config.json",
                "camera-fit.json",
                f"league-{step}.json",
                f"initial-{step}.json",
                f"baseline-{step}.json",
                f"novel-{step}.json",
                f"static-{step}.json",
                f"joint-{step}.json",
                f"robust-{step}.json",
                "encounters.json",
            ):
                if (out / name).exists():
                    art.add_file(str(out / name))
            run.log_artifact(art)
        run.finish()


if __name__ == "__main__":
    main()
