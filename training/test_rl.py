import copy
import random
import unittest
from pathlib import Path

import torch as t
import yaml
from environment import Pool
from league import League
from rl import Actor, Critic, Policy, distributions, gae, logprob, optimize, sample


class TestLeague(unittest.TestCase):
    def setUp(self):
        t.set_num_threads(1)
        t.manual_seed(25)
        random.seed(25)
        self.bc = Policy(48, 16, 17)
        self.actor = Actor(
            {
                "hidden": 16,
                "weights": {k: w.tolist() for k, w in self.bc.state_dict().items()},
            }
        )

    def test_action_space(self):
        x = t.randn(8, 5, 65)
        t.testing.assert_close(self.actor(x), self.bc(x[..., :48]))
        ds = distributions(self.actor(x), t.tensor([0.3, 0.12]))
        a = sample(ds)
        self.assertTrue(t.isfinite(logprob(ds, a)).all())
        for i in [2, 4, 6, 13]:
            self.assertTrue((a[..., i] + a[..., i + 1] <= 1).all())

    def test_boundaries(self):
        # Terminal rewards stop at a life boundary. A live horizon bootstraps.
        y = gae(
            t.tensor([1.0, 2.0, 10.0]),
            t.zeros(3),
            t.tensor([True, False, True]),
            3.0,
            1.0,
            1.0,
        )
        t.testing.assert_close(y, t.tensor([3.0, 2.0, 13.0]))
        reset = t.tensor([[False, False], [False, True], [True, False]])
        x = t.randn(3, 2, 65)
        y = self.actor.recurrent(x, t.zeros(1, 2, 16), reset)
        t.testing.assert_close(y[1:, 1], self.actor(x[1:, 1].unsqueeze(0))[0])
        t.testing.assert_close(y[2, 0], self.actor(x[2:, 0].unsqueeze(0))[0, 0])

    def test_checkpoint_and_update(self):
        c = yaml.safe_load(Path("training/configs/selfplay.yaml").read_text())
        c.update(envs=2, hidden=16, horizon=16, sequence=8, duration=1)
        critic = Critic()
        with Pool(2) as pool:
            league = League(pool, self.actor, c)
            league.collect(critic)
            league.snapshot(1)
            state = copy.deepcopy(league.save())
            rng = random.getstate(), t.get_rng_state()
            expected, _, _ = league.collect(critic)
            league = League(pool, self.actor, c, state)
            random.setstate(rng[0])
            t.set_rng_state(rng[1])
            rows, bootstrap, stats = league.collect(critic)
            self.assertEqual(stats["league/games"], 2)
            for a, b in zip(rows, expected):
                t.testing.assert_close(a, b, rtol=0, atol=0)
            optimizers = [
                t.optim.Adam(m.parameters(), lr=1e-4) for m in [self.actor, critic]
            ]
            initial = copy.deepcopy(self.actor.state_dict())
            optimize(self.actor, critic, optimizers, rows, bootstrap, c)
            t.testing.assert_close(league.models[1].state_dict(), initial)
            self.assertFalse(t.equal(self.actor.head.weight, initial["head.weight"]))


if __name__ == "__main__":
    unittest.main()
