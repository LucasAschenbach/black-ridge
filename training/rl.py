"""Recurrent MAPPO. Only the actor and action sampler ship to the game."""

import torch as t
from torch import nn
from torch.distributions import Bernoulli, Categorical, Normal, kl_divergence
from train import Policy

PAIRS = [0, 2, 4, 11]
SINGLE = [6, 7, 8, 9, 10, 13, 14]


class Actor(Policy):
    def __init__(self, model):
        super().__init__(65, model["hidden"], 17)
        weights = {k: t.tensor(v) for k, v in model["weights"].items()}
        # Initially exactly the BC logits. Learn feedback from executed controls.
        weights["gru.weight_ih_l0"] = nn.functional.pad(
            weights["gru.weight_ih_l0"], (0, 17)
        )
        self.load_state_dict(weights)

    def encode(self, x):
        return self.entities(x) if hasattr(self, "entities") else x

    def forward(self, x):
        return super().forward(self.encode(x))

    def recurrent(self, x, h, reset, return_state=False):
        x = self.encode(x)
        # Fuse GRU spans between life boundaries, preserving BPTT within each life.
        ys = []
        start = 0
        for end in [*reset.any(1).nonzero().flatten().tolist(), len(x)]:
            if end > start:
                y, h = self.gru(x[start:end].transpose(0, 1), h)
                ys.append(y.transpose(0, 1))
            if end < len(x):
                h = h * (~reset[end])[None, :, None]
            start = end
        states = t.cat(ys)
        return (self.head(states), states) if return_state else self.head(states)


class Camera(Categorical):
    """Keep replay actions in rad/s while PPO scores discrete choices."""

    def __init__(self, logits, bins):
        self.bins = bins
        super().__init__(logits=logits.unflatten(-1, bins.shape))

    def sample(self, sample_shape=t.Size()):
        indices = super().sample(sample_shape)
        return self.bins[t.arange(2), indices]

    def log_prob(self, value):
        indices = (value.unsqueeze(-1) - self.bins).abs().argmin(-1)
        return super().log_prob(indices)


def distributions(logits, std, bins=None):
    b = logits[..., -15:]
    paired = b[..., PAIRS]
    # Conditional independent Bernoullis given that at most one key is down.
    cat = t.stack([t.zeros_like(paired), paired, b[..., [i + 1 for i in PAIRS]]], -1)
    return (
        Normal(logits[..., :2], std)
        if bins is None
        else Camera(logits[..., :-15], bins),
        Categorical(logits=cat),
        Bernoulli(logits=b[..., SINGLE]),
    )


def sample(ds):
    aim, cat, single = ds
    choice = cat.sample()
    keys = t.zeros(*choice.shape[:-1], 15)
    keys[..., PAIRS] = (choice == 1).float()
    keys[..., [i + 1 for i in PAIRS]] = (choice == 2).float()
    keys[..., SINGLE] = single.sample()
    return t.cat([aim.sample(), keys], -1)


def logprob(ds, action):
    b = action[..., 2:]
    values = [
        action[..., :2],
        b[..., PAIRS] + 2 * b[..., [i + 1 for i in PAIRS]],
        b[..., SINGLE],
    ]
    return sum(d.log_prob(v).sum(-1) for d, v in zip(ds, values))


class Critic(nn.Module):
    """Permutation invariant team context and an individual value per teammate."""

    def __init__(self):
        super().__init__()
        self.encode = nn.Sequential(
            nn.Linear(48, 64), nn.SiLU(), nn.Linear(64, 64), nn.SiLU()
        )
        self.value = nn.Sequential(
            nn.Linear(64 * 3 + 3, 128), nn.SiLU(), nn.Linear(128, 1)
        )

    def forward(self, x, game):
        z = self.encode(x) * x[..., 8:9].gt(0)
        own = z[..., :4, :]
        context = t.cat([own.mean(-2), z[..., 4:, :].mean(-2), game], -1)
        return self.value(
            t.cat([own, context.unsqueeze(-2).expand(*own.shape[:-1], -1)], -1)
        ).squeeze(-1)


def gae(rewards, values, carry, bootstrap, gamma, lam):
    adv = t.empty_like(rewards)
    acc = 0
    for i in reversed(range(len(rewards))):
        acc = rewards[i] - values[i] + gamma * carry[i] * (bootstrap + lam * acc)
        adv[i] = acc
        bootstrap = values[i]
    return adv


def optimize(actor, critic, optimizers, rows, bootstrap, c):
    data = {k: t.stack([r[k] for r in rows]) for k in rows[0]}
    valid = data["valid"]
    if not valid.any():
        return {}
    adv = gae(
        data["reward"],
        data["value"],
        data["carry"],
        bootstrap,
        c["gamma"],
        c["gae_lambda"],
    )
    target = adv + data["value"]
    scale = adv[valid].std(unbiased=False).clamp_min(1e-6)
    data["adv"] = (adv - adv[valid].mean()) / scale
    pi, vf = optimizers
    std = t.tensor(c["aim_std"])
    bins = getattr(actor, "camera_bins", None)
    metrics = []
    # Critic batches contain whole games. Actor batches contain intact sequences.
    length = c["sequence"]

    def chunks(x):
        return x.reshape(-1, length, *x.shape[1:]).transpose(0, 1).flatten(1, 3)

    seq = {
        k: chunks(data[k])
        for k in ("input", "hidden", "valid", "prior", "action", "lp", "adv", "reset")
    }
    if c.get("auxiliary"):
        from v3 import auxiliary_loss, targets

        y, w = targets(data)
        seq.update(labels=chunks(y), weights=chunks(w))
    active = seq["valid"].any(0).nonzero().flatten()
    stopped = False
    for _ in range(c["epochs"]):
        value = critic(data["obs"], data["game"])
        loss = nn.functional.smooth_l1_loss(value[valid], target[valid])
        vf.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(critic.parameters(), 1, error_if_nonfinite=True)
        vf.step()
        if stopped:
            continue
        for ids in active[t.randperm(len(active))].split(c["minibatch_sequences"]):
            mask = seq["valid"][:, ids]

            def take(k, ids=ids, mask=mask):
                return seq[k][:, ids][mask]

            out, states = actor.recurrent(
                seq["input"][:, ids], seq["hidden"][:1, ids], seq["reset"][:, ids], True
            )
            out = out[mask]
            ds = distributions(out, std, bins)
            delta = logprob(ds, take("action")) - take("lp")
            ratio = delta.exp()
            kl = (ratio - 1 - delta).mean()
            if kl.item() > c["target_kl"]:
                stopped = True
                break
            bounded = ratio.clamp(1 - c["clip"], 1 + c["clip"])
            policy = -t.minimum(ratio * take("adv"), bounded * take("adv")).mean()
            anchor = sum(
                kl_divergence(p, q).sum(-1).mean()
                for p, q in zip(ds, distributions(take("prior"), std, bins))
            )
            entropy = sum(d.entropy().sum(-1).mean() for d in ds[1:])
            objective = policy + c["anchor_kl"] * anchor - c["entropy"] * entropy
            aux = objective.new_zeros(())
            if c.get("auxiliary"):
                aux = auxiliary_loss(
                    actor.aux(states[mask]), take("labels"), take("weights")
                )
                objective = objective + c["aux_weight"] * aux
            pi.zero_grad()
            objective.backward()
            norm = nn.utils.clip_grad_norm_(
                actor.parameters(), 0.5, error_if_nonfinite=True
            )
            pi.step()
            metrics.append(
                [
                    f.item()
                    for f in (
                        policy,
                        kl,
                        anchor,
                        entropy,
                        (ratio != bounded).float().mean(),
                        norm,
                        aux,
                    )
                ]
            )
    if not metrics:
        raise RuntimeError("Rollout policy could not be reproduced")
    return dict(
        zip(
            [
                "ppo/loss",
                "ppo/kl",
                "ppo/anchor_kl",
                "ppo/key_entropy",
                "ppo/clip_fraction",
                "ppo/grad_norm",
                "ppo/aux_loss",
            ],
            t.tensor(metrics).mean(0).tolist(),
        ),
        **{
            "ppo/early_stop": int(stopped),
            "critic/loss": loss.item(),
            "ppo/steps": len(metrics),
        },
    )
