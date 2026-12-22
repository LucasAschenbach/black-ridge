"""Optional loadout-conditioned v3 actor. All switch preferences are trainable."""

import torch as t
from rl import Actor
from torch import nn


class WeaponActor(Actor):
    def enable_weapons(self, width=16):
        self.loadout = nn.Linear(width, 48, bias=False)
        self.switch = nn.Linear(width, 2)
        with t.no_grad():
            self.loadout.weight.zero_()
            # The inherited selection logits almost never sample a switch.
            # Reset only these rows. Encourage exploring a sidearm when dry
            # under pressure and returning to the primary after contact.
            self.head.weight[13:15].zero_()
            self.head.bias[13:15].zero_()
            self.switch.bias.fill_(-9)
            self.switch.weight.zero_()
            self.switch.weight[:, 8] = -12
            self.switch.weight[0, 12:16] = t.tensor([-1.0, 6.0, -4.0, 6.0])
            self.switch.weight[1, 12:16] = t.tensor([5.0, -8.0, 3.0, -8.0])

    def encode(self, x):
        encoded = super().encode(x)
        if not hasattr(self, "loadout"):
            return encoded
        return t.cat(
            [encoded[..., :48] + self.loadout(x[..., 137:]), encoded[..., 48:]], -1
        )

    def preferences(self, logits, x):
        if not hasattr(self, "switch"):
            return logits
        select = logits[..., 13:15] + self.switch(x[..., 137:])
        return t.cat([logits[..., :13], select, logits[..., 15:]], -1)

    def forward(self, x):
        return self.preferences(super().forward(x), x)

    def recurrent(self, x, h, reset, return_state=False):
        logits, states = super().recurrent(x, h, reset, True)
        out = self.preferences(logits, x)
        return (out, states) if return_state else out
