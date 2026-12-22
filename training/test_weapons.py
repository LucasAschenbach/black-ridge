import unittest
from pathlib import Path
import yaml
import random

import torch as t
from experiments import plan
from league_v2 import draw, infer
from train import Policy
from v3 import Entities, features
from weapons import WeaponActor


class Weapons(unittest.TestCase):
    def test_mix(self):
        c = plan(601, False, 20000000)["v32"]
        self.assertNotIn("operators", draw(c)[0]["config"])
        for _ in range(10):
            ops = draw(dict(c, weapons=True))[0]["config"]["operators"]
            for team in [0, 1]:
                self.assertEqual(sorted(ops[team::2]), list(range(4)))

    def test_held_out_tasks(self):
        c = yaml.safe_load(Path("training/configs/adaptive.yaml").read_text())
        random.seed(41)
        tasks = [draw(c)[0]["config"] for _ in range(256)]
        self.assertEqual({q.get("domain") for q in tasks}, {None, "train"})
        self.assertTrue(any("rules" in q for q in tasks))
        for q in tasks:
            self.assertTrue(q["adaptive"])
            if "rules" in q:
                self.assertEqual(q["mode"], "hardpoint")
                self.assertLess(q["rules"]["period"], q["duration"])
                self.assertNotEqual(q["rules"]["inside"], 3)
        frame = t.randn(4, 1536)
        extra, _ = features(frame, None, None, dict(c, team_value=False))
        self.assertEqual(extra.shape, (4, 8, 128))
        t.testing.assert_close(extra[:, :, 72:], frame[:, 1088:].view(4, 8, 56))

    def test_transfer_preserves_non_switch_logits(self):
        base = Policy(48, 16, 17)
        actor = WeaponActor(
            dict(
                hidden=16, weights={k: v.tolist() for k, v in base.state_dict().items()}
            )
        )
        actor.entities = Entities(visible_enemies=True)
        x = t.randn(2, 3, 193)
        original = actor(x[:, :, :137])
        actor.enable_weapons(56)
        actual = actor(x)
        t.testing.assert_close(actual[..., :13], original[..., :13])
        t.testing.assert_close(actual[..., 15:], original[..., 15:])
        actual.sum().backward()
        self.assertGreater(actor.loadout.weight.grad[:, 16:48].norm(), 0)
        self.assertGreater(actor.loadout.weight.grad[:, 48:].norm(), 0)

    def test_rollout_matches_ppo(self):
        t.manual_seed(7)
        base = Policy(48, 16, 17)
        actor = WeaponActor(
            {
                "hidden": 16,
                "weights": {k: v.tolist() for k, v in base.state_dict().items()},
            }
        )
        actor.entities = Entities()
        x = t.randn(1, 2, 153)
        x[..., 137:] = 0
        x[0, 1, 149] = 1
        x[..., 151] = 1
        original = actor(x)
        actor.enable_weapons()
        y = actor(x)
        t.testing.assert_close(y[..., :13], original[..., :13])
        t.testing.assert_close(y[..., 15:], original[..., 15:])
        self.assertGreater(y[0, 1, 14], y[0, 0, 14])
        live, _ = infer(actor, x, t.zeros(1, 2, 16))
        replay = actor.recurrent(x, t.zeros(1, 2, 16), t.zeros(1, 2, dtype=t.bool))
        t.testing.assert_close(live, replay)
        replay.sum().backward()
        for layer in [actor.switch, actor.loadout]:
            self.assertGreater(layer.weight.grad.norm(), 0)
        frame = t.randn(1, 1216)
        extra, _ = features(frame, None, None, {"entities": True, "weapons": True})
        t.testing.assert_close(extra[:, :, 72:], frame[:, 1088:].view(1, 8, 16))


if __name__ == "__main__":
    unittest.main()
