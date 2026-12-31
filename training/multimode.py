"""Start a new curriculum from one atomic snapshot of the categorical camera run."""

import hashlib
import io
from pathlib import Path

import torch as t
from strategic import MODE_WIDTH
from torch.nn.functional import pad


def source(spec):
    path = Path(".bot-lab/runs") / spec["stage_parent"] / "resume.pt"
    raw = path.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if spec.get("stage_parent_sha", digest) != digest:
        raise ValueError("Five-mode parent checkpoint changed")
    parent = t.load(io.BytesIO(raw), weights_only=True, map_location="cpu")
    c = parent["config"].copy()
    if not c.get("camera") or not c.get("strategic") or c.get("multimode"):
        raise ValueError("Expected the three-mode categorical LSTM trainer")
    c.pop("output", None)
    c.pop("comparison_sha", None)
    c.update(spec)
    c.update(
        multimode=True,
        parent_step=parent["step"],
        parent_sha=digest,
        parent_decisions=min(
            parent["config"]["budget"], parent["league"]["live"]["decisions"]
        ),
        comparison_run=spec["stage_parent"],
        comparison_variant=f"Parent #{parent['step']}",
    )
    return c, parent


def expand(state, key):
    return {**state, key: pad(state[key], (0, MODE_WIDTH))}


def transfer(parent, modules):
    """Preserve existing weights and Adam moments, including the imitation reference."""
    for i, key in enumerate(("loadout.weight", "configuration.weight")):
        weights = parent["modules"][i]
        module, optimizer = modules[i], modules[i + 2]
        new = expand(weights, key)
        module.load_state_dict(new)
        opt = parent["modules"][i + 2]
        names = [name for name, _ in module.named_parameters()]
        if list(weights) != names:
            raise ValueError("Unexpected parameter ordering")
        ids = opt["param_groups"][0]["params"]
        state = opt["state"][ids[names.index(key)]]
        for k, v in state.items():
            if v.ndim:
                if v.shape != weights[key].shape:
                    raise ValueError("Unexpected optimizer moment")
                state[k] = pad(v, (0, MODE_WIDTH))
        optimizer.load_state_dict(opt)
    # Rebase historical opponent IDs so they cannot collide with new updates.
    old = parent["league"]["params"]
    if 0 not in old:
        raise ValueError("Missing imitation anchor")
    params = {0: expand(old[0], "loadout.weight")}
    limit = parent["config"]["league_size"]
    history = [k for k in old if k > 0 and k != parent["step"]]
    for i, k in enumerate(history[-(limit - 2) :] if limit > 2 else []):
        params[1_000_000 + i] = expand(old[k], "loadout.weight")
    params[2_000_000] = modules[0].state_dict()
    return {"params": params, "fresh": True}


@t.no_grad()
def verify(parent, actor, critic, base, camera):
    from strategic import TAIL, WIDTH, StrategicActor
    from v3 import TeamValue

    h = base["hidden"]
    old = StrategicActor(base, camera)
    old.aux = t.nn.Linear(h, 13)
    old.load_state_dict(parent["modules"][0])
    value = TeamValue(h)
    value.configuration = t.nn.Linear(TAIL, 64, bias=False)
    value.load_state_dict(parent["modules"][1])
    x = t.randn(4, 64, WIDTH)
    error = (old(x) - actor(t.nn.functional.pad(x, (0, MODE_WIDTH)))).abs().max()
    obs = t.randn(4, 8, 56 + h + TAIL)
    game = t.randn(4, 3)
    game[:, 2] = t.tensor([0, 1, 1, 0])
    delta = (
        (value(obs, game) - critic(t.nn.functional.pad(obs, (0, MODE_WIDTH + 2)), game))
        .abs()
        .max()
    )
    if not (error < 1e-4 and delta < 1e-4):
        raise ValueError(f"Transfer mismatch {error} {delta}")
    print(
        f"Transferred update {parent['step']}. Max logit error {error:.3g}, value error {delta:.3g}."
    )
