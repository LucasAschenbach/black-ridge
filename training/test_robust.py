"""Offline preflight only. No optimizer, rollouts, benchmark or W&B run."""

import hashlib
import json, tempfile, unittest, random
from pathlib import Path
import torch as t
from film import FilmActor
from selfplay import transfer, export, ROOT
from robust_plan import plan
from v3 import TeamValue, Entities, features, load_opponent
from robust import configure, read_poses, incentive
from league_v2 import draw
from batch import Batch
from copy import deepcopy


class Robust(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        t.set_num_threads(1)
        cls.jobs = plan(601)

    def test_transfer(self):
        c = self.jobs["control"]
        base = json.loads((ROOT / c["init"] / "model.json").read_text())
        c.update(
            hidden=base["hidden"],
            anchor_sha=hashlib.sha256(
                (ROOT / c["init"] / "model.json").read_bytes()
            ).hexdigest(),
        )
        actor = FilmActor(base)
        actor.entities = Entities(visible_enemies=True)
        actor.aux = t.nn.Linear(c["hidden"], 13)
        actor.enable_weapons(56)
        critic = TeamValue(c["hidden"])
        critic.configuration = t.nn.Linear(56, 64, bias=False)
        transfer(c, actor, critic)
        x = t.randn(2, 5, 201)
        original = actor(x[..., :193]).detach()
        actor.enable_robust()
        t.testing.assert_close(actor(x), original, atol=1e-6, rtol=1e-6)
        foe = load_opponent(deepcopy(actor), self.jobs["rush"]["fixed"])
        t.testing.assert_close(foe(x), original, atol=1e-6, rtol=1e-6)
        with t.no_grad():
            actor.loadout.weight[:, 16:].normal_(0, 0.1)
        with tempfile.TemporaryDirectory() as folder:
            export(Path(folder), actor, base, c, 0)
        actor(x).square().mean().backward()
        self.assertTrue((actor.loadout.weight.grad[:, 16:].norm(dim=0) > 0).all())

    def test_starts(self):
        random.seed(3)
        specs = {}
        for i, name in enumerate(
            [
                "control",
                "short",
                "human",
                "synthetic",
                "combined",
                "style",
                "memory",
                "tracks",
            ]
        ):
            c = self.jobs[name]
            poses = read_poses(c)
            while True:
                spec, kind = draw(c)
                if kind != "league":
                    continue
                spec["config"]["modern"] = True
                start = configure(spec, kind, c, poses)
                if start != "normal" or not c["robust"].get("starts"):
                    break
            if name in ("human", "synthetic"):
                self.assertEqual(start, name)
            specs[i] = spec
        with Batch(8, 1, True, True, True, True) as pool:
            frame = pool.reset(specs)
        a, v = features(
            frame, frame[:, :440].view(-1, 8, 55)[..., :48], t.zeros(8, 8, 128), c
        )
        self.assertEqual(a.shape, (8, 8, 136))
        self.assertEqual(v.shape, (8, 8, 240))
        self.assertTrue((a[5, :, -2:].abs() == 1).all())
        self.assertTrue((a[0, :, -8:] == 0).all())
        for i, spec in specs.items():
            pairs = spec["config"].get("openings")
            if not pairs:
                continue
            slot = spec["order"].index(pairs[0]["ids"][0])
            pos = frame[i, 55 * slot : 55 * slot + 2] * t.tensor([32, 24])
            self.assertTrue(
                any(
                    t.allclose(pos, t.tensor(p["defender"][:2]), atol=1.0e-4)
                    for p in pairs
                )
            )
        for cfg in self.jobs.values():
            r = incentive(
                frame,
                frame,
                t.zeros(8, 8, dtype=t.bool),
                t.zeros(8, 4, 201),
                cfg,
                t.ones(8, 1),
            )
            self.assertTrue(t.as_tensor(r).eq(0).all())
        self.assertNotIn(
            self.jobs["combined"]["holdout"], self.jobs["combined"]["specialists"]
        )
