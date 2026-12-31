"""Objective-focused curriculum on the shared eight-seat simulation."""

import random
from collections import Counter

import robust
import strategic
import torch as t
from league import League, frozen
from rl import distributions, logprob, sample
from v3 import features, load_opponent, select_foe, shape


def draw(c):
    if c.get("strategic"):
        return strategic.draw(c)
    side = random.randrange(2)
    order = list(range(side, 8, 2)) + list(range(1 - side, 8, 2))
    mode = "hardpoint" if random.random() < c["hardpoint_fraction"] else "tdm"
    # Preserve some standard starts and some cyclic shifts, plus shuffled routes.
    rotation = list(range(5))
    u = random.random()
    if u < 0.5:
        random.shuffle(rotation)
    elif u < 0.8:
        j = random.randrange(5)
        rotation = rotation[j:] + rotation[:j]
    kind = random.choices(["league", "mixed", "script"], weights=c["match_weights"])[0]
    seats = order.copy()
    if kind == "mixed":
        seats = random.sample(order[:4], 3) + random.sample(order[4:], 2)
    elif kind == "script":
        seats = order[:4]
    config = {
        "seed": random.randrange(1, 2**30),
        "mode": mode,
        "rotation": rotation,
        "duration": random.choice(c["durations"]),
        "seats": sorted(seats),
        "difficulty": random.choice([1, 1, 2]),
    }
    if c.get("weapons"):
        # Balance each full team and randomize assignments independently.
        rng = random.Random(config["seed"])
        config["operators"] = [0] * 8
        for team in (0, 1):
            config["operators"][team::2] = rng.sample(range(4), 4)
        config["weapons"] = True
        if c.get("adaptive"):
            config["adaptive"] = True
            if rng.random() < 0.65:
                config["domain"] = "train"
            if mode == "hardpoint" and rng.random() < 0.7:
                # Vary rules independently of loadouts. Never train static zones.
                config["rules"] = {
                    "period": rng.choice([30, 45, 75]),
                    "radius": rng.uniform(2.4, 4.6),
                    "kill": rng.choice([0, 1, 2]),
                    "inside": rng.choice([0, 2, 4]),
                }
                config["limit"] = rng.choice([100, 150, 200])
    return {"order": order, "config": config}, kind


def unpack(frame):
    players = frame[:, :440].view(-1, 8, 55)
    return players[:, :, :48], players[:, :, 48:], frame[:, 440:448]


def context(g):
    return t.stack([(g[:, 0] - g[:, 1]) / 30, g[:, 6], g[:, 5]], -1)


def placement(players):
    """Mean pairwise result in [-1, 1], excluding self and empty slots."""
    active = players[..., 6] >= 0
    kills = players[..., 2]
    diff = kills[:, :4, None] - kills[:, None, :]
    return (diff.sign() * active[:, None, :]).sum(-1) / (
        active.sum(-1, keepdim=True) - 1
    ).clamp_min(1)


def rewards(a, b, action, previous, reset):
    x, p, g = unpack(a)
    y, q, h = unpack(b)
    hp = g[:, 5:6] > 0
    margin = h[:, 0:1] - h[:, 1:2]
    delta = margin - (g[:, 0:1] - g[:, 1:2])
    d = q[:, :4] - p[:, :4]
    live = x[:, :, 8] > 0
    carry = live & (y[:, :, 8] > 0) & (q[:, :, 0] == p[:, :, 0]) & ~h[:, 3:4].bool()
    combat = t.where(
        hp,
        0.0008 * d[:, :, 1] + 0.06 * d[:, :, 2] - 0.12 * d[:, :, 3],
        0.003 * d[:, :, 1] + 0.3 * d[:, :, 2] - 0.45 * d[:, :, 3],
    )
    # Never award progress on a rotation, respawn or death.
    progress = x[:, :4, 19:21].norm(dim=-1) - y[:, :4, 19:21].norm(dim=-1)
    stable = (g[:, 5:6] == 1) & (g[:, 4:5] == h[:, 4:5]) & carry[:, :4]
    progress = 1.5 * stable * progress
    score = t.where(hp, 0.18, 0.5) * delta
    hold = 0.12 * d[:, :, 4] + 0.003 * stable * q[:, :4, 5] * (h[:, 7:8] == 2)
    result = 2.5 * h[:, 3:4] * margin.sign()
    # Domination pays team scoring, not time spent camping a captured point.
    hold = hold * (g[:, 5:6] == 1)
    solo = g[:, 5:6] < 0
    if solo.any():
        active = p[..., 6] >= 0
        # An own kill earns one point. Rival kills cost 1/(N-1) each.
        change = (q[..., 2] - p[..., 2]) * active
        rivals = (change.sum(1, keepdim=True) - change[:, :4]) / (
            active.sum(1, keepdim=True) - 1
        ).clamp_min(1)
        score = t.where(solo, 0.5 * (change[:, :4] - rivals), score)
        result = t.where(solo, 2.5 * h[:, 3:4] * placement(q), result)
    switch = (action[:, :, 2:6] != previous[:, :4, 2:6]).any(-1)
    movement = -0.002 * switch * ~reset[:, :4]
    valid = live[:, :4]
    parts = t.stack(
        t.broadcast_tensors(combat, progress, score, hold, result, movement), -1
    )
    return parts * valid.unsqueeze(-1), carry


def infer(model, x, h):
    if hasattr(model, "strategy"):
        # The rollout is [arena, seat, features].
        logits, nxt = model.step(x.flatten(0, 1), h.flatten(0, 1))
        return logits.view(*x.shape[:2], -1), nxt.view_as(h)
    y, nxt = model.gru(
        model.encode(x).flatten(0, 1).unsqueeze(1), h.flatten(0, 1).unsqueeze(0)
    )
    logits = model.head(y).view(*x.shape[:2], 17)
    if hasattr(model, "switch"):
        logits = model.preferences(logits, x)
    return logits, nxt.view_as(h)


class Curriculum(League):
    def __init__(self, pool, actor, c, state=None):
        self.pool, self.actor, self.c = pool, actor, c
        self.n = n = c["envs"]
        self.std = t.tensor(c["aim_std"])
        self.bins = getattr(actor, "camera_bins", None)
        self.poses = robust.read_poses(c)
        self.models = {0: frozen(actor)}
        if c.get("robust", {}).get("tracks"):
            # Keep the frozen anchor's observation mask unchanged.
            self.models[0].entities.visible_enemies = True
        self.specialists = {
            -i - 1: load_opponent(frozen(actor), path)
            for i, path in enumerate(c.get("specialists", []))
        }
        if c.get("strategic"):
            self.specialists[-1] = strategic.sparring(c)
        self.fixed = (
            load_opponent(frozen(actor), c["fixed"]) if c.get("fixed") else None
        )
        self.records = {0: [0.0, 0]}
        state_width = c["hidden"] * (2 if c.get("strategic") else 1)
        self.h = t.zeros(n, 8, state_width)
        self.prior = t.zeros(n, 4, state_width)
        self.prev = t.zeros(n, 8, 17)
        self.reset = t.ones(n, 8, dtype=t.bool)
        self.matches = [None] * n
        self.games = self.decisions = 0
        self.results = Counter()
        self.visits = t.zeros(5)
        if state:
            for k, w in state["params"].items():
                if k != 0:
                    self.models[k] = frozen(actor)
                self.models[k].load_state_dict(w)
            if state.get("fresh"):
                self.records = {k: [0.0, 0] for k in self.models}
                self.frame = self.start_games(range(n))
                self.assign()
                return
            vars(self).update(state["live"])
            self.results = Counter(self.results)
            self.frame = pool.reset(dict(enumerate(state["configs"])), state["tapes"])
        else:
            self.frame = self.start_games(range(n))
        self.assign()

    def assign(self):
        self.groups = {}
        self.switches = {}
        if self.c.get("robust"):
            self.sides = t.tensor([[1 - 2 * m["side"]] for m in self.matches])
        for i, m in enumerate(self.matches):
            if m["kind"] != "script":
                self.groups.setdefault(m["foe"], []).append(i)
                if m.get("switch_tick"):
                    self.switches[i] = m["switch_tick"]

    def start_games(self, ids):
        specs = {}
        for i in ids:
            spec, kind = draw(self.c)
            spec["config"]["modern"] = self.c.get("modern", False)
            specs[i] = spec
            if self.c.get("strategic"):
                cfg = spec["config"]
                self.results["starts/" + cfg["start"]] += 1
                self.results["starts/" + cfg["mode"]] += 1
                self.results["starts/players_" + str(len(cfg["active"]))] += 1
                foe = 0
                if kind != "script":
                    foe = (
                        -1
                        if random.random() < self.c["film_fraction"]
                        else robust.diverse(self.models, self.records)
                    )
                m = self.matches[i] = {"kind": kind, "foe": foe, "mode": cfg["mode"]}
                # Hold each seat's mechanics fixed for the entire match. Only a
                # small frozen FiLM control group is exempt, and never switches.
                ramp = min(
                    1.0, self.decisions / (self.c["budget"] * self.c["ramp_fraction"])
                )
                if self.c.get("multimode"):
                    ramp = 1.0
                exempt = (
                    foe == -1
                    and random.random() * self.c["film_fraction"]
                    < self.c["unrestricted_fraction"]
                )
                cfg["mechanics"] = dict(
                    strategic.calibration(self.c),
                    ramp=ramp,
                    unrestricted=spec["order"][4:] if exempt else [],
                )
                if exempt:
                    self.results["starts/unrestricted_film"] += 1
                elif kind != "script" and random.random() < self.c["switch_fraction"]:
                    m["switch_tick"] = 3 * max(
                        1, int(20 * cfg["duration"] * random.uniform(0.3, 0.65))
                    )
                continue
            if self.c.get("robust"):
                opening = robust.configure(spec, kind, self.c, self.poses)
                self.results["starts/" + opening] += 1
                foe = 0
                if kind != "script" and not self.fixed:
                    if self.specialists and spec["config"]["seed"] % 4 == 0:
                        foe = -1 - (
                            (spec["config"]["seed"] // 4) % len(self.specialists)
                        )
                    elif self.c["robust"].get("diverse"):
                        foe = robust.diverse(self.models, self.records)
                    else:
                        foe = select_foe(self.models, self.records, {})
                self.matches[i] = {
                    "side": spec["order"][0],
                    "kind": kind,
                    "foe": foe,
                    "mode": spec["config"]["mode"],
                }
                continue
            self.matches[i] = {
                "kind": kind,
                "foe": (
                    select_foe(self.models, self.records, self.specialists)
                    if kind != "script" and not self.fixed
                    else 0
                ),
                "mode": spec["config"]["mode"],
            }
        frame = self.pool.reset(specs)
        for i, spec in specs.items():
            pairs = spec["config"].get("openings")
            if pairs:
                slot = spec["order"].index(pairs[0]["ids"][0])
                pos = frame[i, 55 * slot : 55 * slot + 2].tolist()
                if not any(
                    abs(pos[0] * 32 - p["defender"][0]) < 0.001
                    and abs(pos[1] * 24 - p["defender"][1]) < 0.001
                    for p in pairs
                ):
                    self.results["starts/fallback"] += 1
        return frame

    def switch_opponents(self, ticks):
        # A match can switch once between a league actor and the frozen
        # FiLM actor. Preserve learner state. Never mix GRU and LSTM state.
        changed = False
        for i, threshold in self.switches.items():
            if ticks[i] < threshold:
                continue
            m = self.matches[i]
            m["foe"] = (
                -1 if m["foe"] >= 0 else robust.diverse(self.models, self.records)
            )
            del m["switch_tick"]
            m["switched"] = True
            self.reset[i, 4:] = True
            self.results["starts/switched"] += 1
            changed = True
        if changed:
            self.assign()

    def save(self):
        live = {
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
                "visits",
            )
        }
        live["results"] = dict(self.results)
        return {
            "params": {k: v.state_dict() for k, v in self.models.items()},
            "live": live,
            "configs": self.pool.configs,
            "tapes": [bytes(v) for v in self.pool.tapes],
        }

    @t.no_grad()
    def collect(self, critic):
        rows = []
        parts = t.zeros(6)
        count = 0
        progress = min(1.0, self.decisions / max(1, self.c.get("budget", 1)))
        for _ in range(self.c["horizon"]):
            obs, _, g = unpack(self.frame)
            if self.switches:
                self.switch_opponents(g[:, 2].tolist())
            self.visits += t.bincount(g[g[:, 5] == 1, 4].long(), minlength=5)
            game = context(g)
            self.prev[self.reset] = 0
            self.h[self.reset] = 0
            self.prior[self.reset[:, :4]] = 0
            x = t.cat([obs, self.prev], -1)
            value_obs = obs
            if self.c.get("v3"):
                extra, value_obs = features(self.frame, obs, self.h, self.c)
                if extra is not None:
                    x = t.cat([x, extra], -1)
            z = self.h[:, :4].clone()
            logits, self.h[:, :4] = infer(self.actor, x[:, :4], z)
            opp = t.zeros_like(logits)
            legacy = None
            for k, ids in self.groups.items():
                if k == -1 and self.c.get("strategic"):
                    model = self.specialists[k]
                    n = model.gru.hidden_size
                    film, self.h[ids, 4:, :n] = infer(
                        model, x[ids, 4:, :193], self.h[ids, 4:, :n]
                    )
                    if self.bins is None:
                        opp[ids] = film
                    else:
                        legacy = ids, film
                    continue
                opp[ids], self.h[ids, 4:] = infer(
                    self.fixed or (self.specialists[k] if k < 0 else self.models[k]),
                    x[ids, 4:],
                    self.h[ids, 4:],
                )
            ds = distributions(logits, self.std, self.bins)
            actions = sample(ds)
            other = sample(distributions(opp, self.std, self.bins))
            if legacy is not None:
                ids, film = legacy
                other[ids] = sample(distributions(film, self.std))
            prev = t.cat([actions, other], 1)
            controls = prev.clone()
            controls[:, :, :2] /= 20
            self.pool.submit(controls)
            ref, self.prior = infer(self.models[0], x[:, :4], self.prior)
            valid = obs[:, :4, 8] > 0
            row = {
                "obs": value_obs,
                "game": game,
                "input": x[:, :4],
                "hidden": z,
                "reset": self.reset[:, :4],
                "valid": valid,
                "action": actions,
                "lp": logprob(ds, actions),
                "prior": ref,
                "value": critic(value_obs, game),
            }
            after = self.pool.receive(range(len(self.pool.processes)))
            r, carry = rewards(self.frame, after, actions, self.prev, self.reset)
            if self.c.get("auxiliary"):
                row["truth"] = self.frame[:, 448:1088].reshape(-1, 8, 80)[:, :, 72:]
            if self.c.get("v3"):
                r = shape(r, obs, self.c, progress)
            if self.c.get("strategic"):
                r = strategic.balance(r, self.frame)
                if self.c.get("auxiliary"):
                    row[
                        "target_seat" if self.c.get("multimode") else "delayed_target"
                    ] = self.frame[:, -4:]
                for i, n in enumerate(valid.sum(1).tolist()):
                    self.results["decisions/" + self.matches[i]["mode"]] += n
                    self.results[
                        "decisions/" + self.pool.configs[i]["config"]["start"]
                    ] += n
            if self.c.get("robust"):
                r[:, :, 0] += robust.incentive(
                    self.frame, after, carry, x[:, :4], self.c, self.sides
                )
            parts += r.sum((0, 1))
            count += int(valid.sum())
            rows.append(dict(**row, reward=r.sum(-1), carry=carry[:, :4]))
            self.prev = prev
            self.reset = ~carry
            self.frame = after
            done = after[:, 443].nonzero().flatten().tolist()
            if done:
                for i in done:
                    m = self.matches[i]
                    pts = (1 + float((after[i, 440] - after[i, 441]).sign())) / 2
                    if m["mode"] == "ffa":
                        # Rate the opponent only on cross-policy matchups. The
                        # individual reward still compares every pair of players.
                        players = after[i, :440].reshape(8, 55)
                        learners = players[:4][players[:4, 54] > 0, 50]
                        rivals = players[4:][players[4:, 54] >= 0, 50]
                        pts = (
                            1 + float((learners[:, None] - rivals).sign().mean())
                        ) / 2
                    if (
                        m["kind"] == "league"
                        and m["foe"] >= 0
                        and not m.get("switched")
                    ):
                        self.records[m["foe"]][0] += pts
                        self.records[m["foe"]][1] += 1
                    if m["foe"] < 0 and not m.get("switched"):
                        self.results[f"games/specialist_{-m['foe']}"] += 1
                        self.results[f"points/specialist_{-m['foe']}"] += pts
                    self.games += 1
                    label = m["mode"] + "_" + m["kind"]
                    self.results["games/" + label] += 1
                    self.results["points/" + label] += pts
                self.frame[done] = self.start_games(done)[done]
                self.assign()
        self.decisions += count
        stats = {
            "league/games": self.games,
            "league/size": len(self.models),
            "train/decisions": self.decisions,
            "train/active": count,
        }
        if self.c.get("strategic"):
            stats["train/mechanics_ramp"] = (
                sum(spec["config"]["mechanics"]["ramp"] for spec in self.pool.configs)
                / self.n
            )
        if self.bins is not None and count:
            mask = t.stack([row["valid"] for row in rows])
            yaw = t.stack([row["action"][..., 0] for row in rows])[mask].abs().rad2deg()
            stats["train/requested_yaw_p95_deg_s"] = yaw.kthvalue(
                max(1, int(0.95 * count))
            ).values.item()
            stats["train/requested_yaw_over_90_deg_s"] = (
                (yaw > 90).float().mean().item()
            )
        for key, n in self.results.items():
            if key.startswith(("starts/", "decisions/")):
                stats[key] = n
            if key.startswith("games/"):
                label = key.split("/")[1]
                stats[key] = n
                stats["league/" + label] = self.results["points/" + label] / n
        for i, n in enumerate(self.visits.tolist()):
            stats[f"zones/{i}_seconds"] = n / 20
        for k, v in zip(
            ("combat", "progress", "score", "hold", "result", "movement"),
            parts.tolist(),
        ):
            stats["reward/" + k] = v
        obs, _, g = unpack(self.frame)
        if self.c.get("v3"):
            _, obs = features(
                self.frame, obs, self.h.masked_fill(self.reset.unsqueeze(-1), 0), self.c
            )
        return rows, critic(obs, context(g)), stats
