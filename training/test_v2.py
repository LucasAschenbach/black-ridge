import copy
import random
import unittest
from pathlib import Path

import torch as t
import yaml
from batch import Batch
from environment import Arena
from league_v2 import Curriculum, rewards, unpack
from rl import Actor, Critic, Policy


class V2(unittest.TestCase):
    def setUp(self):
        t.set_num_threads(1)
        random.seed(23)
        t.manual_seed(23)
        self.c = yaml.safe_load(Path("training/configs/selfplay-v2.yaml").read_text())
        self.c.update(envs=4, hidden=16, horizon=16, durations=[1])
        bc = Policy(48, 16, 17)
        self.actor = Actor(
            {
                "hidden": 16,
                "weights": {k: w.tolist() for k, w in bc.state_dict().items()},
            }
        )

    def test_transport(self):
        order = [1, 3, 5, 7, 0, 2, 4, 6]
        config = {"seats": [0, 1, 2, 3, 5], "rotation": [3, 1, 2, 0, 4], "seed": 532}
        with Batch(1, 1) as p, Arena() as old:
            frame = p.reset({0: {"config": config, "order": order}})
            ref = old.reset(**config)
            for _ in range(80):
                obs, stats, g = unpack(frame)
                self.assertEqual(g[0, 4], 3)
                for i, k in enumerate(order):
                    if k not in config["seats"]:
                        self.assertFalse(obs[0, i].any())
                        continue
                    a = ref["agents"][str(k)]
                    t.testing.assert_close(
                        obs[0, i],
                        t.tensor(a["observation"] or [0.0] * 48),
                        atol=0,
                        rtol=0,
                    )
                    self.assertEqual(stats[0, i, 0], a["life"])
                control = t.zeros(1, 8, 17)
                control[:, :, 0] = 0.01
                control[:, :, 2] = control[:, :, 16] = 1
                p.submit(control)
                frame = p.receive([0])
                ref = old.step(dict(zip(order, control[0].tolist())))

    def test_resume(self):
        critic = Critic()
        with Batch(4, 2) as p:
            env = Curriculum(p, self.actor, self.c)
            env.collect(critic)
            env.snapshot(1)
            state = copy.deepcopy(env.save())
            rng = random.getstate(), t.get_rng_state()
            expected = env.collect(critic)
            restored = Curriculum(p, self.actor, self.c, state)
            random.setstate(rng[0])
            t.set_rng_state(rng[1])
            actual = restored.collect(critic)
            t.testing.assert_close(actual, expected, rtol=0, atol=0)
            self.assertEqual(restored.games, 4)

    def test_objective(self):
        a = t.zeros(1, 448)
        x, _, g = unpack(a)
        x[:, :, 8] = 1
        x[:, :, 19] = 1
        g[:, 5] = 1
        b = a.clone()
        y, q, h = unpack(b)
        y[:, :, 19] = 0
        q[:, :, 4] = 0.05
        h[:, 0] = 0.05
        h[:, 4] = 1
        controls = t.zeros(1, 8, 17)
        parts, carry = rewards(
            a, b, controls[:, :4], controls, t.zeros(1, 8, dtype=t.bool)
        )
        self.assertTrue(carry.all())
        self.assertFalse(parts[:, :, 1].any())
        self.assertTrue((parts[:, :, 2:4] > 0).all())


if __name__ == "__main__":
    unittest.main()
