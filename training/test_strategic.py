"""Small synthetic fixtures. No training run, W&B, or writes to saved policies."""

import copy
import json
import random
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import strategic
import torch as t
import yaml
from aim import centers, initialize
from batch import Batch
from film import FilmActor
from league_v2 import Curriculum, infer
from rl import optimize
from selfplay import export
from train import Policy
from v3 import Entities, TeamValue


class StrategyTests(unittest.TestCase):
    def setUp(self):
        random.seed(9)
        t.manual_seed(9)
        t.set_num_threads(1)
        self.c = yaml.safe_load(
            Path("training/configs/strategic-lstm.yaml").read_text()
        )
        self.c.update(
            hidden=16,
            envs=4,
            workers=2,
            epochs=1,
            horizon=32,
            budget=100,
            unrestricted_fraction=0,
            sequence=16,
            durations=[1, 3],
            minibatch_sequences=16,
            film_fraction=0.5,
            switch_fraction=1,
            match_weights=[1, 0, 0],
        )
        spec = json.loads(
            subprocess.check_output(
                [
                    "node",
                    "--input-type=module",
                    "-e",
                    """
import {names,buttons} from "./training/interface.js";
import {feedbackNames,feedbackVersion} from "./training/feedback.js";
console.log(JSON.stringify({version:feedbackVersion,names:[...names,...feedbackNames],buttons}));
""",
                ]
            )
        )
        self.base = {
            "architecture": "LSTM",
            "schema": spec,
            "hidden": 16,
            "weights": {
                k: v.tolist()
                for k, v in Policy(54, 16, 17, architecture="LSTM").state_dict().items()
            },
        }
        self.actor = strategic.StrategicActor(self.base)
        self.actor.aux = t.nn.Linear(16, 13)
        self.critic = TeamValue(16)
        self.critic.configuration = t.nn.Linear(strategic.TAIL, 64, bias=False)
        self.foe = FilmActor(
            {
                "hidden": 16,
                "weights": {
                    k: v.tolist() for k, v in Policy(48, 16, 17).state_dict().items()
                },
            }
        )
        self.foe.entities = Entities(visible_enemies=True)
        self.foe.enable_weapons()

    def use_camera(self):
        bins = centers()
        state = initialize(self.base, bins.size(1)).state_dict()
        self.actor = strategic.StrategicActor(self.base, {"bins": bins, "state": state})
        self.actor.aux = t.nn.Linear(16, 13)

    def test_camera_export_and_recurrence(self):
        self.use_camera()
        self.test_nonzero_adapters_and_resets()

    def test_camera_replay_and_zero_rate_ppo(self):
        self.use_camera()
        self.test_replay_and_zero_rate_ppo()

    def test_five_mode_controls_do_not_compound_on_resume(self):
        baseline = copy.deepcopy(strategic.calibration(self.c))
        stage = yaml.safe_load(
            Path("training/configs/strategic-multimode.yaml").read_text()
        )
        cfg = {**self.c, **stage}
        expected = copy.deepcopy(baseline)
        expected["inertia"] = 0.0
        for profile in expected["profiles"]:
            profile["noise"] *= 0.5
        self.assertEqual(strategic.calibration(cfg), expected)
        self.assertEqual(strategic.calibration(cfg), expected)
        self.assertEqual(strategic.calibration(self.c), baseline)

    def test_multimode_transfer_preserves_adam_and_pool(self):
        import multimode

        self.use_camera()
        nets = [self.actor, self.critic]
        optimizers = [t.optim.Adam(m.parameters()) for m in nets]
        for net, opt in zip(nets, optimizers):
            for p in net.parameters():
                p.grad = t.ones_like(p)
            opt.step()
        weights = [m.state_dict() for m in nets + optimizers]
        parent = {
            "modules": weights,
            "step": 64,
            "config": self.c,
            "league": {"params": {k: weights[0] for k in [0, 32, 64]}},
        }
        self.actor.loadout = t.nn.Linear(
            self.actor.loadout.in_features + strategic.MODE_WIDTH, 48, bias=False
        )
        self.critic.configuration = t.nn.Linear(
            strategic.TAIL + strategic.MODE_WIDTH, 64, bias=False
        )
        next_opts = [t.optim.Adam(m.parameters()) for m in nets]
        pool = multimode.transfer(parent, nets + next_opts)
        self.assertEqual(len(pool["params"]), 3)
        for i, k in enumerate(["loadout", "configuration"]):
            w = getattr(nets[i], k).weight
            t.testing.assert_close(w[:, :-20], weights[i][k + ".weight"])
            self.assertEqual(w[:, -20:].count_nonzero(), 0)
            state = next_opts[i].state[w]
            self.assertEqual(state["step"], 1)
            for key in ["exp_avg", "exp_avg_sq"]:
                self.assertTrue(state[key][:, :-20].gt(0).all())
                self.assertEqual(state[key][:, -20:].count_nonzero(), 0)

    def test_multimode_replay_and_zero_rate_ppo(self):
        self.use_camera()
        self.c.update(multimode=True, mode_weights=[0, 0, 0, 0.5, 0.5])
        self.actor.loadout = t.nn.Linear(
            self.actor.loadout.in_features + strategic.MODE_WIDTH, 48, bias=False
        )
        self.critic.configuration = t.nn.Linear(
            strategic.TAIL + strategic.MODE_WIDTH, 64, bias=False
        )
        self.critic.multimode = True
        self.test_replay_and_zero_rate_ppo()
        self.assertGreater(self.actor.loadout.weight.grad[:, -20:].norm(), 0)
        self.assertGreater(self.critic.configuration.weight.grad[:, -20:].norm(), 0)

    def test_individual_placement_and_domination_scoring(self):
        from league_v2 import rewards

        frame = t.zeros(1, 448)
        p = frame[:, :440].view(-1, 8, 55)
        p[..., 54] = -1
        p[:, [0, 1, 4], 54] = 1
        p[:, [0, 1, 4], 8] = 1
        args = t.zeros(1, 4, 17), t.zeros(1, 8, 17), t.zeros(1, 8, dtype=t.bool)
        frame[:, 445] = -1
        after = frame.clone()
        after[:, 443] = 1
        after[:, 50] = 1
        r, _ = rewards(frame, after, *args)
        # Another learner is a rival. Tied runners-up split the loss.
        self.assertEqual(r[0, :, 4].tolist(), [2.5, -1.25, 0, 0])
        self.assertEqual(r[0, :, 2].tolist(), [0.5, -0.25, 0, 0])
        frame[:, 445] = 2
        frame[:, 19] = 1
        after = frame.clone()
        after[:, 19] = 0
        after[:, 52] = 1
        after[:, 440] = 1
        r, _ = rewards(frame, after, *args)
        self.assertAlmostEqual(r[0, 0, 2].item(), 0.18)
        self.assertEqual(r[0, 0, [1, 3]].tolist(), [0, 0])

    def test_camera_distribution(self):
        from rl import distributions, logprob, sample

        bins = centers()
        out = t.randn(32, 4, 65, requires_grad=True)
        ds = distributions(out, None, bins)
        actions = sample(ds)
        self.assertEqual(actions.shape, (32, 4, 17))
        matches = actions[..., :2, None] == bins
        self.assertTrue((matches.sum(-1) == 1).all())
        expected = out[..., :50].reshape(32, 4, 2, 25).log_softmax(-1)
        t.testing.assert_close(
            ds[0].log_prob(actions[..., :2]), (expected * matches).sum(-1)
        )
        logprob(ds, actions).mean().backward()
        self.assertGreater(out.grad[..., :50].norm(), 0)
        self.assertGreater(out.grad[..., 50:].norm(), 0)

    def test_nonzero_adapters_and_resets(self):
        a = self.actor
        x = t.randn(9, 4, strategic.WIDTH)
        h = t.randn(1, 4, 32)
        reset = t.zeros(9, 4, dtype=t.bool)
        reset[3, 1] = reset[6, 0] = True
        with t.no_grad():
            for p in (
                a.strategy.out.weight,
                a.lstm.weight_ih_l0,
                a.entities.project.weight,
                a.loadout.weight,
                a.switch.weight,
            ):
                p.normal_(0, 0.025)
            expected = []
            z = h
            for row, mask in zip(x, reset):
                y, z = infer(a, row[None], z.masked_fill(mask[None, :, None], 0))
                expected.append(y[0])
        replay = a.recurrent(x, h, reset)
        t.testing.assert_close(replay, t.stack(expected))
        with tempfile.TemporaryDirectory() as d:
            export(Path(d), a, self.base, self.c, 1)
            subprocess.run(
                ["node", "training/inference.mjs", Path(d) / "model.json"], check=True
            )

    def test_delayed_identity_is_training_only(self):
        from v3 import features, targets

        frame = t.randn(1, 1088 + 8 * strategic.TAIL + 4)
        inputs = (t.randn(1, 8, 48), t.randn(1, 8, 32), self.c)
        outputs = features(frame, *inputs)
        frame[:, -4:] += 1
        t.testing.assert_close(features(frame, *inputs), outputs, atol=0, rtol=0)
        data = {
            "obs": t.zeros(40, 1, 8, 48),
            "truth": t.zeros(40, 1, 8, 8),
            "carry": t.ones(40, 1, 4, dtype=t.bool),
            "valid": t.ones(40, 1, 4, dtype=t.bool),
            "game": t.ones(40, 1, 3),
            "delayed_target": t.zeros(40, 1, 4),
        }
        data["obs"][..., 25] = 1
        data["truth"][..., 2] = 1
        data["delayed_target"][0, 0, 0] = 2
        data["truth"][5, 0, 5, 0] = 0.25
        labels, mask = targets(data)
        self.assertTrue(mask[0, 0, 0, :4].all())
        self.assertFalse(mask[0, 0, 1, :4].any())
        self.assertEqual(labels[0, 0, 0, 0], 1)

        data["target_seat"] = data.pop("delayed_target")
        # A visible rival can now occupy the second learner slot.
        data["truth"][5, 0, 1, 0] = -0.25
        labels, mask = targets(data)
        self.assertTrue(mask[0, 0, 0, :4].all())
        self.assertEqual(labels[0, 0, 0, 0], -1)

    def test_mechanics_metrics_use_camera_time_and_skip_missing_events(self):
        from calibrate import evaluation

        trace = [[0.0] * 11 for _ in range(35)]
        for row in trace[10:]:
            row[0:3] = [1, 0.4, 1]
        trace[15][8:] = [1, 1, 1]
        rows = [{"traces": [trace]}]
        stats = evaluation(rows)
        self.assertEqual(stats["wide_trigger_ms"], 250)
        self.assertEqual(stats["wide_first_accuracy"], 1)
        self.assertNotIn("hit_turn_ms", stats)
        self.assertNotIn("traces", rows[0])

    def test_replay_and_zero_rate_ppo(self):
        with (
            patch("strategic.sparring", return_value=self.foe),
            Batch(
                4, 2, True, True, True, False, True, self.c.get("multimode", False)
            ) as p,
        ):
            trainer = Curriculum(p, self.actor, self.c)
            trainer.collect(self.critic)
            trainer.snapshot(1)
            state = copy.deepcopy(trainer.save())
            rng = random.getstate(), t.get_rng_state()
            expected = trainer.collect(self.critic)
            restored = Curriculum(p, self.actor, self.c, state)
            random.setstate(rng[0])
            t.set_rng_state(rng[1])
            actual = restored.collect(self.critic)
            t.testing.assert_close(actual, expected, rtol=0, atol=0)
            rows, bootstrap, stats = actual
            self.assertGreater(stats["starts/switched"], 0)
        opts = [t.optim.SGD(m.parameters(), lr=0) for m in (self.actor, self.critic)]
        stats = optimize(self.actor, self.critic, opts, rows, bootstrap, self.c)
        self.assertLess(abs(stats["ppo/kl"]), 1e-6)
        self.assertGreater(self.actor.lstm.weight_hh_l0.grad.norm(), 0)
        self.assertGreater(self.actor.loadout.weight.grad[:, 16:].norm(), 0)
        self.assertGreater(self.critic.configuration.weight.grad.norm(), 0)


if __name__ == "__main__":
    unittest.main()
