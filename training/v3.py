"""Actor adapters and training-only modules for the v3 ablations."""

import json
import random
from pathlib import Path

import torch as t
from torch import nn
from torch.nn import functional as F


class Entities(nn.Module):
    """Masked, permutation invariant attention over seven causal tracks."""

    def __init__(self, mean_pool=False, visible_enemies=False):
        super().__init__()
        self.encode = nn.Linear(8, 16)
        self.score = nn.Linear(16, 1)
        # Keep identical initial weights for the shared layers in both controls.
        if mean_pool:
            self.score = None
        self.visible_enemies = visible_enemies
        self.project = nn.Linear(32, 48)
        nn.init.zeros_(self.project.weight)
        nn.init.zeros_(self.project.bias)

    def forward(self, x):
        tracks = x[..., 65:121].reshape(*x.shape[:-1], 7, 8)
        valid = tracks[..., 0] != 0
        z = self.encode(tracks).tanh()
        # Enemy = +1, teammate = -1. Freshness is exactly 1 on this frame.
        if self.visible_enemies:
            valid &= ~((tracks[..., 0] > 0) & (tracks[..., 1] < 1))
        if self.score is None:
            weights = valid.to(z.dtype) / valid.sum(-1, keepdim=True).clamp_min(1)
        else:
            score = self.score(z).squeeze(-1).masked_fill(~valid, -1e4)
            weights = score.softmax(-1) * valid
        pooled = (weights.unsqueeze(-1) * z).sum(-2)
        delta = self.project(t.cat([pooled, x[..., 121:137]], -1))
        return t.cat([x[..., :48] + delta, x[..., 48:65]], -1)


class TeamValue(nn.Module):
    """Training-only attention critic with the detached recurrent actor context."""

    def __init__(self, hidden):
        super().__init__()
        self.embed = nn.Sequential(nn.Linear(57, 64), nn.SiLU())
        self.attn = nn.MultiheadAttention(64, 4, batch_first=True)
        self.memory = nn.GRUCell(128, hidden)
        self.value = nn.Sequential(
            nn.Linear(hidden + 3, 256), nn.SiLU(), nn.Linear(256, 1)
        )

    def forward(self, obs, game):
        x = obs.reshape(-1, 8, obs.size(-1))
        side = x.new_zeros(len(x), 8, 1)
        side[:, 4:] = 1
        z = self.embed(t.cat([x[:, :, :56], side], -1))
        memory = x[:, :4, 56 : 56 + self.memory.hidden_size]
        if hasattr(self, "configuration"):
            z = z + self.configuration(x[:, :, 56 + self.memory.hidden_size :])
        context = self.attn(z[:, :4], z, z, need_weights=False)[0]
        u = t.cat([z[:, :4], context], -1).flatten(0, 1)
        h = self.memory(u, memory.flatten(0, 1)).view(*game.shape[:-1], 4, -1)
        return self.value(
            t.cat([h, game.unsqueeze(-2).expand(*h.shape[:-1], 3)], -1)
        ).squeeze(-1)


def features(frame, obs, h, c):
    ext = frame[:, 448:1088].reshape(-1, 8, 80)
    actor = ext[:, :, :72] if c.get("entities") else None
    if c.get("weapons"):
        actor = t.cat(
            [
                actor,
                frame[:, 1088:].reshape(
                    frame.shape[0],
                    8,
                    64 if c.get("robust") else 56 if c.get("adaptive") else 16,
                ),
            ],
            -1,
        )
    if c.get("team_value"):
        obs = t.cat([obs, ext[:, :, 72:], h], -1)
        if c.get("config_critic"):
            obs = t.cat([obs, actor[..., 72:128]], -1)
    return actor, obs


def targets(data):
    """Predict motion of the current visible target in world axes, without
    giving its future or true ID to the actor. Exclude life and round cuts."""
    x = data["obs"][:, :, :4, :48]
    truth = data["truth"]
    # Recover the selected enemy using the visible bearing and range.
    angle = t.atan2(x[..., 2], x[..., 3]) + x[..., 26]
    location = (
        x[..., :2] - t.stack([angle.sin(), angle.cos() * 32 / 24], -1) * x[..., 28:29]
    )
    d = (location.unsqueeze(-2) - truth[:, :, None, 4:, :2]).square().sum(-1)
    idx = d.argmin(-1)

    def tracked(v):
        return v[:, :, 4:].gather(2, idx[..., None].expand(-1, -1, -1, 8))

    current = tracked(truth)
    carry = data["carry"]
    crosses = (~carry).long().cumsum(0) - (~carry).long()

    def valid(k):
        ok = (crosses == crosses.roll(-k, 0)) & data["valid"]
        ok[-k:] = False
        return ok

    labels = []
    masks = []

    def add(y, mask):
        labels.append(y)
        masks.append(mask.unsqueeze(-1).expand_as(y))

    for k in (5, 20):
        future = tracked(truth.roll(-k, 0))
        ok = (
            valid(k)
            & (x[..., 25] > 0)
            & (d.amin(-1) < 1e-6)
            & (future[..., 5] == current[..., 5])
            & (future[..., 2] > 0)
        )
        add((future[..., :2] - current[..., :2]) * 4, ok)
    # Any health loss or sighting within the next second.
    hp = truth[:, :, :4, 2]
    loss = (hp.roll(-1, 0) < hp).float()

    def upcoming(v):
        return t.cat([v.unfold(0, 20, 1).amax(-1), v[:19]], 0).unsqueeze(-1)

    add(upcoming(loss), valid(20))
    add(upcoming(x[..., 25].roll(-1, 0)), valid(20))
    add(x[..., 22:25].roll(-20, 0), valid(20) & (data["game"][..., 2:3] > 0))
    add(x[..., 5:9].roll(-1, 0), valid(1))
    return t.cat(labels, -1), t.cat(masks, -1)


def auxiliary_loss(pred, y, mask):
    err = t.cat(
        [
            F.smooth_l1_loss(pred[:, :4], y[:, :4], reduction="none"),
            F.binary_cross_entropy_with_logits(
                pred[:, 4:9], y[:, 4:9], reduction="none"
            ),
            F.smooth_l1_loss(pred[:, 9:], y[:, 9:], reduction="none"),
        ],
        1,
    )
    return (err * mask).sum() / mask.sum().clamp_min(1)


def load_opponent(model, path):
    exported = json.loads(Path(path).read_text())
    weights = exported["weights"]
    if hasattr(model, "entities") and "visible_enemies" in exported.get("selfplay", {}):
        # The opponent retains its own perception mask across learner ablations.
        model.entities.visible_enemies = exported["selfplay"]["visible_enemies"]
    if hasattr(model, "strategy") and model.loadout.in_features == 24:
        # A frozen original FiLM opponent ignores the new eight inputs.
        if len(weights["loadout.weight"][0]) == 16:
            weights["loadout.weight"] = [
                row + [0.0] * 8 for row in weights["loadout.weight"]
            ]
    missing, extra = model.load_state_dict(
        {k: t.tensor(v) for k, v in weights.items()}, strict=False
    )
    if extra or any(not k.startswith("aux.") for k in missing):
        raise ValueError("Incompatible specialist")
    return model


def select_foe(models, records, specialists):
    from league import select

    if not specialists:
        return select(models, records)
    if random.random() < 20 / 85:
        return random.choice(list(specialists))
    if random.random() < 40 / 65:
        return next(reversed(models))
    return random.choices(
        list(models),
        weights=[0.05 + (1 - (s + 1) / (n + 2)) ** 2 for s, n in records.values()],
    )[0]


def shape(r, obs, c, progress):
    if c.get("anneal"):
        r *= r.new_tensor(
            [
                1 - 0.85 * progress,
                1 - 0.95 * progress,
                1,
                1 - 0.85 * progress,
                1 + progress,
                1,
            ]
        )
    role = c.get("role")
    if role == "defender":
        r[:, :, 3] *= 3
        r[:, :, 0] *= 1.5
    elif role == "rusher":
        r[:, :, 0] *= 3
        r[:, :, 5] = 0.001 * obs[:, :4, 6].clamp(0, 1)
    elif role == "runner":
        r[:, :, 1] *= 2
        r[:, :, 3] *= 3
        r[:, :, 0] *= 0.25
    return r
