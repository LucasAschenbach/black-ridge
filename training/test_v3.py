import copy
import hashlib
import tempfile
from pathlib import Path
from unittest.mock import patch

import selfplay
import unittest

import torch as t
from experiments import plan
from rl import Actor
from train import Policy
from v3 import Entities, TeamValue, features, shape, targets


class V3(unittest.TestCase):
    def setUp(self):
        t.manual_seed(19)
        t.set_num_threads(1)
        orig = Policy(48, 16, 17)
        self.actor = Actor(
            {
                "hidden": 16,
                "weights": {k: v.tolist() for k, v in orig.state_dict().items()},
            }
        )

    def test_transfer(self):
        x = t.randn(4, 32, 137)
        expected = self.actor(x[..., :65])
        self.actor.entities = Entities()
        t.testing.assert_close(self.actor(x), expected, rtol=0, atol=0)
        self.actor(x).square().mean().backward()
        self.assertGreater(self.actor.entities.project.weight.grad.norm(), 0)
        with t.no_grad():
            self.actor.entities.project.weight.normal_()
        z = x.clone()
        z[..., 65:121] = x[..., 65:121].view(4, 32, 7, 8).flip(2).flatten(-2)
        t.testing.assert_close(self.actor(x), self.actor(z))
        z[..., 65:121] = 0
        self.assertTrue(t.isfinite(self.actor(z)).all())

    def test_entity_controls(self):
        x = t.zeros(1, 137)
        tracks = x[:, 65:121].view(7, 8)
        tracks[:3, :2] = t.tensor([[1, 1], [1, 0.9], [-1, 0.6]])
        mean = Entities(mean_pool=True)
        visible = Entities(visible_enemies=True)
        with t.no_grad():
            for module in (mean, visible):
                module.project.weight[:16, :16].copy_(t.eye(16))
        expected = mean.encode(tracks[:3]).tanh().mean(0)
        t.testing.assert_close(mean(x)[0, :16], expected)
        baseline = visible(x)
        tracks[1, 3] = 2
        t.testing.assert_close(visible(x), baseline)
        for i in [0, 2]:
            tracks[i, 3] = 2
            self.assertFalse(t.allclose(visible(x), baseline))
            tracks[i, 3] = 0
        for module in (mean, visible):
            self.assertTrue(t.equal(module(t.zeros_like(x)), x[:, :65]))

    def test_privilege(self):
        c = {"entities": True, "team_value": True}
        f = t.randn(3, 1088)
        obs = t.randn(3, 8, 48)
        h = t.randn(3, 8, 16)
        a, v = features(f, obs, h, c)
        other = f.clone()
        other[:, 448:].view(3, 8, 80)[:, :, 72:] += 10
        b, w = features(other, obs, h, c)
        self.assertTrue(t.equal(a, b))
        self.assertFalse(t.equal(v, w))
        critic = TeamValue(16)
        self.assertEqual(critic(v, t.randn(3, 3)).shape, (3, 4))

    def test_labels(self):
        data = {
            "obs": t.zeros(40, 1, 8, 48),
            "truth": t.zeros(40, 1, 8, 8),
            "carry": t.ones(40, 1, 4, dtype=t.bool),
            "valid": t.ones(40, 1, 4, dtype=t.bool),
            "game": t.ones(40, 1, 3),
        }
        data["obs"][..., 25] = 1
        data["truth"][..., 2] = 1
        data["carry"][12] = False
        _, ok = targets(data)
        self.assertTrue(ok[7, ..., :2].all())
        self.assertFalse(ok[8, ..., :2].any())
        self.assertFalse(ok[1, ..., 2:9].any())
        self.assertTrue(ok[13].all())
        self.assertFalse(ok[-1].any())
        later = copy.deepcopy(data)
        later["truth"][13:] = 999
        a, m = targets(data)
        b, _ = targets(later)
        self.assertTrue(t.equal((a * m)[:13], (b * m)[:13]))

    def test_fork_preserves_trainer_and_isolates_logging(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(
            selfplay, "ROOT", Path(tmp)
        ):
            parent = Path(tmp) / "parent"
            parent.mkdir()
            actor = parent / "actor-10.json"
            actor.write_bytes(b"{}")
            path = parent / "resume.pt"
            t.save(
                dict(
                    step=10,
                    wandb="original",
                    history=["old"],
                    config=dict(variant="winner", v3=True, output="old"),
                    modules=[1, 2, 3, 4],
                    league={"live": {"decisions": 105}},
                ),
                path,
            )
            spec = dict(
                fork_run="parent",
                fork_step=10,
                variant="extended",
                fork_sha=hashlib.sha256(path.read_bytes()).hexdigest(),
                baseline_sha=hashlib.sha256(actor.read_bytes()).hexdigest(),
                budget=200,
                updates=20,
            )
            child = selfplay.fork_state(spec)
            self.assertEqual(child["config"]["comparison_variant"], "winner")
            self.assertNotIn("output", child["config"])
            self.assertIsNone(child["wandb"])
            self.assertEqual(child["history"], [])
            self.assertEqual(child["modules"], [1, 2, 3, 4])
            self.assertEqual(child["league"]["live"]["decisions"], 105)
            self.assertEqual(t.load(path, weights_only=True)["wandb"], "original")
            for key, wrong in [
                ("budget", 105),
                ("fork_step", 9),
                ("baseline_sha", "bad"),
                ("fork_sha", "bad"),
            ]:
                with self.assertRaises(ValueError):
                    selfplay.fork_state({**spec, key: wrong})

    def test_controls(self):
        jobs = plan(11, False, 20000000)
        for i, j, changed in [
            ("legacy", "v30", "modern"),
            ("v30", "critic", "team_value"),
            ("v31", "v32", "entities"),
            ("v32", "v32_mean", "mean_pool"),
            ("v32", "v32_visible", "visible_enemies"),
            ("v32", "v33", "auxiliary"),
            ("mix", "anneal", "anneal"),
            ("mix", "exploit", "exploit"),
            ("exploit", "v34", "anneal"),
        ]:
            a, b = jobs[i], jobs[j]
            self.assertEqual(
                {k for k in a.keys() | b.keys() if a.get(k) != b.get(k)},
                {"variant", changed},
            )
        base = t.ones(1, 4, 6)
        r = shape(base.clone(), t.zeros(1, 4, 48), jobs["v34"], 1)
        self.assertGreater(r[0, 0, 4], base[0, 0, 4])
        self.assertLess(r[0, 0, 0], base[0, 0, 0])


if __name__ == "__main__":
    unittest.main()
