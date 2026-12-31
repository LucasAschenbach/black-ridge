"""FiLM on the 48 sensed features and input contributions to all three GRU gates."""

from weakref import WeakKeyDictionary

import torch as t
from torch import nn
from torch.nn import functional as F
from weapons import WeaponActor

# Keep transient inference state out of snapshots, deepcopy and state_dict.
_cache = WeakKeyDictionary()


class Strategy(nn.Module):
    def __init__(self, hidden, descriptors=0):
        super().__init__()
        self.descriptors = descriptors
        self.weapon = nn.Sequential(
            nn.Linear(16, 64), nn.Tanh(), nn.Linear(64, 64), nn.Tanh()
        )
        self.rules = nn.Sequential(
            nn.Linear(6 + descriptors, 64), nn.Tanh(), nn.Linear(64, 64), nn.Tanh()
        )
        self.combine = nn.Sequential(
            nn.Linear(194, 256), nn.Tanh(), nn.Linear(256, 256), nn.Tanh()
        )
        self.out = nn.Linear(256, 2 * (48 + 3 * hidden))
        nn.init.zeros_(self.out.weight)
        nn.init.zeros_(self.out.bias)

    def forward(self, static):
        inputs = t.cat(
            [
                static[..., :2],
                self.weapon(static[..., 2:18]),
                self.weapon(static[..., 18:34]),
                self.rules(static[..., 34:]),
            ],
            -1,
        )
        return self.out(self.combine(inputs)).tanh()

    def condition(self, state, descriptors=None):
        pieces = [state[..., :2], state[..., 16:54]]
        if descriptors is not None:
            pieces.append(descriptors)
        static = t.cat(pieces, -1)
        if t.is_grad_enabled():
            # Time-major PPO sequences can cross respawns and match boundaries.
            # Encode every constant span once with a fresh differentiable graph.
            changed = (static[1:] != static[:-1]).any(-1)
            starts = t.cat([t.ones_like(static[:1, :, 0], dtype=t.bool), changed])
            flat = starts.T.reshape(-1)
            unique = static.transpose(0, 1).reshape(-1, 40 + self.descriptors)[flat]
            ids = flat.long().cumsum(0) - 1
            return self(unique)[ids].view(*starts.T.shape, -1).transpose(0, 1)
        # CPU rollout workers reuse weights until the next optimizer step.
        versions = tuple(p._version for p in self.parameters())
        version, table = _cache.get(self, (None, {}))
        if versions != version or len(table) > 256:
            table = {}
            _cache[self] = (versions, table)
        rows = static.reshape(-1, 40 + self.descriptors)
        keys = [v.tobytes() for v in rows.numpy()]
        missing = {key: i for i, key in enumerate(keys) if key not in table}
        if missing:
            table.update(zip(missing, self(rows[list(missing.values())]).unbind()))
        return t.stack([table[k] for k in keys]).reshape(*state.shape[:-1], -1)


class FilmActor(WeaponActor):
    def enable_weapons(self, width=56):
        super().enable_weapons(width)
        self.loadout = nn.Linear(16, 48, bias=False)
        nn.init.zeros_(self.loadout.weight)
        self.strategy = Strategy(self.gru.hidden_size)

    def enable_robust(self):
        old = self.loadout
        self.loadout = nn.Linear(24, 48, bias=False)
        with t.no_grad():
            self.loadout.weight.zero_()
            self.loadout.weight[:, :16].copy_(old.weight)

    def preferences(self, logits, x):
        return super().preferences(logits, x[..., :193])

    def project(self, x):
        state = x[..., 137:]
        dynamic = t.cat([state[..., 2:16], state[..., 54:]], -1)
        scale, bias = self.strategy.condition(state).chunk(2, -1)
        z = self.entities(x)
        sensory = (
            z[..., :48] * (1 + scale[..., :48]) + bias[..., :48] + self.loadout(dynamic)
        )
        u = t.cat([sensory, z[..., 48:]], -1)
        gates = F.linear(u, self.gru.weight_ih_l0, self.gru.bias_ih_l0)
        return gates * (1 + scale[..., 48:]) + bias[..., 48:]

    def cell(self, gates, h):
        ir, iz, inn = gates.chunk(3, -1)
        hr, hz, hn = F.linear(h, self.gru.weight_hh_l0, self.gru.bias_hh_l0).chunk(
            3, -1
        )
        r = (ir + hr).sigmoid()
        z = (iz + hz).sigmoid()
        return z * h + (1 - z) * (inn + r * hn).tanh()

    def step(self, x, h):
        nxt = self.cell(self.project(x.unsqueeze(0))[0], h)
        return self.preferences(self.head(nxt), x), nxt

    def recurrent(self, x, h, reset, return_state=False):
        states = []
        prev = h[0]
        for gates, mask in zip(self.project(x).unbind(), reset.unbind()):
            prev = self.cell(gates, prev.masked_fill(mask.unsqueeze(-1), 0))
            states.append(prev)
        states = t.stack(states)
        logits = self.preferences(self.head(states), x)
        return (logits, states) if return_state else logits

    def forward(self, x):
        if not hasattr(self, "strategy"):
            return super().forward(x)
        h = x.new_zeros(1, x.shape[0], self.gru.hidden_size)
        return self.recurrent(
            x.transpose(0, 1), h, x.new_zeros(x.shape[1], x.shape[0], dtype=t.bool)
        ).transpose(0, 1)
