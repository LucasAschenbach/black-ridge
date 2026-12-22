import random
import copy
import unittest
from pathlib import Path

import torch as t
import yaml
from film import FilmActor
from batch import Batch
from rl import optimize
from league_v2 import infer, Curriculum
from train import Policy
from v3 import Entities, TeamValue, features
from weapons import WeaponActor


class Conditioning(unittest.TestCase):
    def setUp(self):
        t.set_num_threads(1)
        t.manual_seed(12)
        self.base = dict(
            hidden=16,
            weights={k: v.tolist() for k, v in Policy(48, 16, 17).state_dict().items()},
        )
        self.actor = FilmActor(self.base)
        self.actor.entities = Entities(visible_enemies=True)
        self.actor.enable_weapons()
        self.x = t.randn(7, 3, 193)
        self.x[..., 137:139] = 1
        self.x[..., 153:191] = self.x[0, :, 153:191].clone()
        self.h = t.randn(1, 3, 16)
        self.reset = t.zeros(7, 3, dtype=t.bool)
        self.reset[3, 1] = True

    def test_control(self):
        linear, film = [
            yaml.safe_load(Path("training/configs/" + name + ".yaml").read_text())
            for name in ("adaptive", "adaptive-film")
        ]
        self.assertEqual(
            {k for k in linear.keys() | film.keys() if linear.get(k) != film.get(k)},
            {"variant", "film", "change_note"},
        )
        a = WeaponActor(self.base)
        a.entities = copy.deepcopy(self.actor.entities)
        a.enable_weapons(56)
        t.testing.assert_close(
            a.recurrent(self.x, self.h, self.reset),
            self.actor.recurrent(self.x, self.h, self.reset),
        )

    def test_replay_and_gradients(self):
        a = self.actor
        with t.no_grad():
            a.strategy.out.weight.normal_(0, 0.02)
            self.x[4:, 1, 170] += 1
            self.x[5:, 2, 187] += 0.5
            seq = []
            h = self.h
            for x, reset in zip(self.x, self.reset):
                h = h.masked_fill(reset[None, :, None], 0)
                logits, h = infer(a, x[None], h)
                seq.append(logits[0])
        replay, states = a.recurrent(self.x, self.h, self.reset, True)
        t.testing.assert_close(replay, t.stack(seq))
        t.testing.assert_close(states[-1], h[0])
        replay.sum().backward()
        for mod in (
            a.strategy.weapon,
            a.strategy.rules,
            a.strategy.combine,
            a.loadout,
            a.gru,
        ):
            self.assertGreater(next(mod.parameters()).grad.norm().item(), 0)

    @t.no_grad()
    def test_invalidation(self):
        a = self.actor
        counts = []
        a.strategy.register_forward_hook(lambda m, x, y: counts.append(len(y)))
        x = self.x[0:1].clone()
        infer(a, x, self.h)
        x[..., 139:153] += 1
        x[..., 191:] += 1
        before, _ = infer(a, x, self.h)
        self.assertEqual(counts, [3])
        x[0, 0, 170] += 1
        infer(a, x, self.h)
        self.assertEqual(counts, [3, 1])
        a.strategy.out.bias.add_(0.1)
        after, _ = infer(a, x, self.h)
        self.assertEqual(counts, [3, 1, 3])
        self.assertFalse(t.allclose(before, after))

    def test_rollout_to_ppo(self):
        # Tiny random weights and zero learning rates. No run, export or logging.
        random.seed(23)
        c = yaml.safe_load(Path("training/configs/adaptive-film.yaml").read_text())
        c.update(envs=2, hidden=16, horizon=64, durations=[2], epochs=1)
        actor = self.actor
        actor.aux = t.nn.Linear(16, 13)
        vf = TeamValue(16)
        vf.configuration = t.nn.Linear(56, 64, bias=False)
        with t.no_grad():
            actor.strategy.out.weight.normal_(0, 0.02)
        with Batch(2, 1, True, True, True) as pool:
            env = Curriculum(pool, actor, c)
            rows, bootstrap, _ = env.collect(vf)
        opts = [t.optim.SGD(m.parameters(), lr=0) for m in (actor, vf)]
        stats = optimize(actor, vf, opts, rows, bootstrap, c)
        self.assertLess(abs(stats["ppo/kl"]), 1e-6)
        self.assertGreater(actor.strategy.out.weight.grad.norm(), 0)
        self.assertGreater(vf.configuration.weight.grad.norm(), 0)

    def test_critic(self):
        vf = TeamValue(16)
        f = t.randn(2, 1536)
        c = dict(weapons=True, entities=True, team_value=True, adaptive=True)
        obs = t.randn(2, 8, 48)
        h = t.randn(2, 8, 16)
        g = t.randn(2, 3)
        _, plain = features(f, obs, h, c)
        expected = vf(plain, g)
        vf.configuration = t.nn.Linear(56, 64, bias=False)
        t.nn.init.zeros_(vf.configuration.weight)
        _, enriched = features(f, obs, h, dict(c, config_critic=True))
        actual = vf(enriched, g)
        t.testing.assert_close(actual, expected)
        actual.sum().backward()
        self.assertGreater(vf.configuration.weight.grad.norm(), 0)


if __name__ == "__main__":
    unittest.main()
