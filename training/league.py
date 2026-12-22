"""One learning team per arena. A frozen opponent is assigned for the whole round."""

import copy
import math
import random
from collections import Counter

import torch as t
from rl import distributions, logprob, sample


def frozen(actor):
    return copy.deepcopy(actor).eval().requires_grad_(False)


def select(pool, records):
    ids = list(pool)
    u = random.random()
    if u < 0.45:
        return ids[-1]
    if u < 0.65:
        return 0

    # Smoothed win rates, with a floor so strong and weak opponents stay in play.
    def priority(k):
        points, games = records[k]
        return 0.1 + (1 - (points + 1) / (games + 2)) ** 2

    return random.choices(ids, weights=list(map(priority, ids)))[0]


def reward(a, b, margin, done, hp):
    x, y = a["observation"], b["observation"]
    if x is None:
        return [0.0] * 4

    def diff(k):
        return b["stats"][k] - a["stats"][k]

    combat = 0.004 * diff("damage") + 0.4 * diff("kills") - 0.6 * diff("deaths")
    progress = 0
    if hp and y and a["life"] == b["life"] and y[21] <= x[21]:
        progress = 0.6 * (math.hypot(*x[19:21]) - math.hypot(*y[19:21]))
    return [combat, progress, margin * (0.06 if hp else 0.35), done * 1.5]


class League:
    def __init__(self, pool, actor, c, state=None):
        self.pool, self.actor, self.c = pool, actor, c
        self.n = n = c["envs"]
        self.std = t.tensor(c["aim_std"])
        self.models = {0: frozen(actor)}
        self.records = {0: [0.0, 0]}
        self.h = t.zeros(n, 8, c["hidden"])
        self.prior = t.zeros(n, 4, c["hidden"])
        self.prev = t.zeros(n, 8, 17)
        self.reset = t.ones(n, 8, dtype=t.bool)
        self.matches = [None] * n
        self.frames = [None] * n
        self.games = self.decisions = 0
        if state:
            for k, v in state["params"].items():
                self.models[k] = frozen(actor)
                self.models[k].load_state_dict(v)
            vars(self).update(state["live"])
            self.frames = pool.batch("restore", [{"state": s} for s in state["arenas"]])
        else:
            for i in range(n):
                self.start(i)

    def save(self):
        return {
            "params": {k: v.state_dict() for k, v in self.models.items()},
            "live": {
                k: vars(self)[k]
                for k in (
                    "records",
                    "h",
                    "prior",
                    "prev",
                    "reset",
                    "matches",
                    "games",
                    "decisions",
                )
            },
            "arenas": self.pool.batch("save", [{} for _ in self.matches]),
        }

    def snapshot(self, step):
        self.models[step] = frozen(self.actor)
        self.records[step] = [0.0, 0]
        protected = {0, step, *(m["foe"] for m in self.matches)}
        for k in list(self.models):
            if len(self.models) <= self.c["league_size"]:
                break
            if k not in protected:
                del self.models[k], self.records[k]

    def start(self, i):
        side = random.randrange(2)
        mode = random.choice(["hardpoint", "tdm"])
        order = list(range(side, 8, 2)) + list(range(1 - side, 8, 2))
        self.matches[i] = {
            "order": list(map(str, order)),
            "side": side,
            "mode": mode,
            "foe": select(self.models, self.records),
        }
        self.frames[i] = self.pool.arenas[i].reset(
            mode=mode,
            duration=self.c["duration"],
            seats=list(range(8)),
            seed=random.randrange(1, 2**30),
        )
        self.reset[i] = True

    def observe(self):
        xs, game = [], []
        for m, f in zip(self.matches, self.frames):
            xs.append([f["agents"][k]["observation"] or [0.0] * 48 for k in m["order"]])
            s = m["side"]
            game.append(
                [
                    (f["scores"][s] - f["scores"][1 - s]) / 30,
                    f["tick"] / (60 * self.c["duration"]),
                    int(m["mode"] == "hardpoint"),
                ]
            )
        return t.tensor(xs), t.tensor(game)

    @t.no_grad()
    def collect(self, critic):
        rows = []
        totals = Counter()
        parts = t.zeros(4)
        for _ in range(self.c["horizon"]):
            obs, game = self.observe()
            self.prev[self.reset] = 0
            self.h[self.reset] = 0
            self.prior[self.reset[:, :4]] = 0
            x = t.cat([obs, self.prev], -1)
            z = self.h[:, :4].clone()

            def run(model, x, h):
                y, nxt = model.gru(
                    x.reshape(-1, 1, 65), h.reshape(1, -1, self.c["hidden"])
                )
                return model.head(y).reshape(*x.shape[:2], 17), nxt.reshape_as(h)

            logits, self.h[:, :4] = run(self.actor, x[:, :4], z)
            ref, self.prior = run(self.models[0], x[:, :4], self.prior)
            opp = t.empty_like(logits)
            for k in sorted({m["foe"] for m in self.matches}):
                ids = [i for i, m in enumerate(self.matches) if m["foe"] == k]
                opp[ids], self.h[ids, 4:] = run(
                    self.models[k], x[ids, 4:], self.h[ids, 4:]
                )
            ds = distributions(logits, self.std)
            actions = sample(ds)
            self.prev = t.cat([actions, sample(distributions(opp, self.std))], 1)
            controls = self.prev.clone()
            controls[:, :, :2] /= 20
            after = self.pool.batch(
                "step",
                [
                    {"actions": dict(zip(m["order"], v))}
                    for m, v in zip(self.matches, controls.tolist())
                ],
            )
            valid = obs[:, :4, 8] > 0
            row = {
                "obs": obs,
                "game": game,
                "input": x[:, :4],
                "hidden": z,
                "reset": self.reset[:, :4].clone(),
                "valid": valid,
                "action": actions,
                "lp": logprob(ds, actions),
                "prior": ref,
                "value": critic(obs, game),
            }
            rewards = []
            for i, (m, a, b) in enumerate(zip(self.matches, self.frames, after)):
                s = m["side"]

                def score(f, s=s):
                    return f["scores"][s] - f["scores"][1 - s]

                margin = score(b)
                outcome = (margin > 0) - (margin < 0)
                players = [(a["agents"][k], b["agents"][k]) for k in m["order"]]
                rewards.append(
                    [
                        reward(
                            p,
                            q,
                            margin - score(a),
                            outcome if b["done"] else 0,
                            m["mode"] == "hardpoint",
                        )
                        for p, q in players[:4]
                    ]
                )
                self.reset[i] = t.tensor(
                    [
                        p["life"] != q["life"]
                        or not p["observation"]
                        or not q["observation"]
                        for p, q in players
                    ]
                )
                self.frames[i] = b
                if b["done"]:
                    points = (1 + outcome) / 2
                    self.records[m["foe"]][0] += points
                    self.records[m["foe"]][1] += 1
                    self.games += 1
                    totals["games/" + m["mode"]] += 1
                    totals["points/" + m["mode"]] += points
                    self.start(i)
            r = t.tensor(rewards)
            parts += r.sum((0, 1))
            rows.append(dict(**row, reward=r.sum(-1), carry=~self.reset[:, :4]))
        count = int(t.stack([r["valid"] for r in rows]).sum())
        self.decisions += count
        stats = {
            **totals,
            "league/games": self.games,
            "league/size": len(self.models),
            "train/decisions": self.decisions,
            "train/active": count,
        }
        for k, v in zip(("combat", "progress", "score", "result"), parts.tolist()):
            stats["reward/" + k] = v
        for k, (points, n) in self.records.items():
            if n:
                stats[f"league/vs_{k}"] = points / n
        return rows, critic(*self.observe()), stats
