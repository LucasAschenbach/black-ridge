import unittest

from dataset import group
from environment import Pool


class TestPipeline(unittest.TestCase):
    def test_parallel(self):
        with Pool(2) as envs:
            initial = envs.batch(
                "reset", [{"config": {"seed": 42, "seats": [0, 1]}}] * 2
            )
            self.assertEqual(initial[0], initial[1])
            self.assertEqual(len(initial[0]["names"]), 48)
            step = [{"actions": {0: [0.0, 0.0, 1] + [0] * 14}}] * 2
            envs.batch("step", step)
            states = envs.batch("save", [{}, {}])
            expected = envs.batch("step", step)
            envs.batch("restore", [{"state": s} for s in states])
            self.assertEqual(expected, envs.batch("step", step))

    def test_match_groups(self):
        records = [
            {
                "id": str(i),
                "online": True,
                "created": i * 60000,
                "first": 0,
                "mode": "tdm",
                "session": i,
                "usable": True,
            }
            for i in range(5)
        ]
        records.extend(
            [
                dict(records[0], id="x", created=40000),
                dict(records[1], id="y", first=1190, created=80000, session=10),
            ]
        )
        group(records)
        self.assertEqual(records[0]["group"], records[-2]["group"])
        self.assertEqual(records[1]["group"], records[-1]["group"])
        self.assertEqual({r["split"] for r in records}, {"train", "val", "test"})


if __name__ == "__main__":
    unittest.main()
