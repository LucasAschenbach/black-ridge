"""Measure mechanics on the imitation TRAIN split only. All time bins are 50 ms."""

import argparse
import json
from pathlib import Path
import numpy as np
import pyarrow.parquet as pq


def segments(root, records):
    for record in records:
        table = pq.read_table(root / (record["id"] + ".parquet"))
        ids = table["segment"].to_numpy()
        x, y = [
            table[k].combine_chunks().values.to_numpy().reshape(len(ids), -1)
            for k in ("x", "y")
        ]
        for segment in np.split(np.c_[x, y], np.flatnonzero(ids[1:] != ids[:-1]) + 1):
            if len(segment) > 2:
                yield segment


def summarize(segments, fit=False):
    broad, tracking = [], []
    yaw_windows = []
    first = {"near": [], "wide": []}
    motion, contacts, turns, responses, firing = [], [], [], [], []
    for s in segments:
        visible, fire = s[:, 25] > 0, s[:, 70] > 0
        aim = np.degrees(s[:, 54:56])
        if len(aim) >= 10:
            yaw_windows.append(
                np.abs(np.lib.stride_tricks.sliding_window_view(aim[:, 0], 10).sum(-1))
            )
        motion.append(np.c_[aim[:-2], aim[1:-1], aim[2:]])
        firing.extend(abs(np.degrees(s[visible & fire, 26:28])))
        # Framewise tracking proxy after 250 ms of uninterrupted visibility.
        if len(s) >= 6:
            held = np.lib.stride_tricks.sliding_window_view(visible, 6).all(axis=1)
            tracking.extend(abs(np.degrees(s[5:, 26][held])))
        for i in np.flatnonzero(visible & ~np.roll(visible, 1)):
            if (
                i < 10
                or i + 20 > len(s)
                or visible[i - 10 : i].any()
                or fire[i - 10 : i].any()
                or not visible[i : i + 5].all()
                or s[i, 9] <= 0
                or s[i, 12] > 0
            ):
                continue
            angle = np.degrees(s[i, 26])
            shots = np.flatnonzero(fire[i : i + 20])
            contacts.append((abs(angle), shots[0] if shots.size else 20))
            if not fit:
                fired = np.flatnonzero(s[i : i + 20, 71])
                if fired.size:
                    first["near" if abs(angle) < 10 else "wide"].append(
                        s[i + fired[0], 72]
                    )
            if 10 < abs(angle) < 40:
                correction = aim[i : i + 20, 0].cumsum() * np.sign(angle)
                aligned = np.flatnonzero(correction >= abs(angle) / 2)
                broad.append(aligned[0] + 1 if aligned.size else 21)
            # Suppress pans already in progress. This measures a control response,
            # including recognition and choice, not pure visual processing.
            if 10 < abs(angle) < 40 and abs(aim[i - 3 : i, 0]).max() < 0.3:
                toward = aim[i : i + 12, 0] * np.sign(angle) > 1.5
                onset = np.flatnonzero(toward[1:] & toward[:-1])
                turns.append(onset[0] if onset.size else 12)
        for i in np.flatnonzero(s[:, 48] > 0):
            if (
                i < 10
                or i + 20 > len(s)
                or s[i - 10 : i, 48].any()
                or visible[i]
                or abs(s[i, 50]) < 0.2
            ):
                continue
            toward = -np.sign(s[i, 50]) * aim[i : i + 20, 0]
            moved = np.flatnonzero(toward.cumsum() > 15)
            responses.append(moved[0] + 1 if moved.size else 21)

    if not motion:
        return {}
    prev, now, nxt = np.split(np.concatenate(motion), 3, axis=1)
    speed = np.linalg.norm(now, axis=1)
    active = speed > 0.1
    acceleration = np.linalg.norm(now - prev, axis=1)
    turns = np.asarray(turns)
    detected = turns[turns < 12]
    angles, trigger = np.array(contacts).reshape(-1, 2).T
    responses = np.asarray(responses)

    def median(series, scale=1):
        return round(float(np.median(series)) * scale, 3) if len(series) else None

    def ms(series):
        return median(series, 50)

    broad = np.asarray(broad)
    stats = dict(
        half_turn_trials=len(broad),
        half_turns=int((broad <= 20).sum()),
        half_turn_ms=ms(broad[broad <= 20]),
        tracking_yaw_deg=median(tracking),
        contacts=len(angles),
        trigger_count=int((trigger < 20).sum()),
        trigger_ms=ms(trigger[trigger < 20]),
        near_trigger_ms=ms(trigger[(angles < 10) & (trigger < 20)]),
        wide_trigger_ms=ms(trigger[(angles >= 10) & (trigger < 20)]),
        preaim_deg=median(angles),
        turn_trials=len(turns),
        turn_responses=len(detected),
        turn_ms=ms(detected),
        hit_trials=len(responses),
        hit_turns=int((responses <= 20).sum()),
        hit_turn_ms=ms(responses[responses <= 20]),
        firing_yaw_deg=median(np.asarray(firing).reshape(-1, 2)[:, 0]),
    )
    if yaw_windows:
        yaw = np.concatenate(yaw_windows)
        stats.update(yaw_45_in_500ms=float((yaw >= 45).mean()), yaw_windows=len(yaw))
    if active.any():
        stats.update(
            active_speed_p95=round(float(np.percentile(speed[active], 95) * 20), 1),
            active_accel_p95=round(
                float(np.percentile(acceleration[active], 95) * 400), 1
            ),
        )
    if not fit:
        for key, hits in first.items():
            stats[key + "_first_shots"] = len(hits)
            if hits:
                stats[key + "_first_accuracy"] = float(np.mean(hits))
        return {k: v for k, v in stats.items() if v is not None}
    corr = np.corrcoef(now[active, 0], prev[active, 0])[0, 1]
    # Local nonlinearity includes intended corrections. Reserve only a fraction
    # for correlated motor noise since the PPO sampler already adds exploration.
    residual = abs(now[:, 0] - (prev[:, 0] + nxt[:, 0]) / 2)
    bins = [(0.5, 2), (2, 5), (5, 10), (10, 20)]
    samples = [(speed > lo) & (speed <= hi) for lo, hi in bins]
    slope = np.median([np.median(residual[m]) / np.median(speed[m]) for m in samples])
    error = np.percentile(firing, 25, axis=0)
    profiles = []
    for name, weight, delay_q, speed_q, accel_q, fraction in [
        ("exceptional", 0.15, 25, 99, 98, 0.125),
        ("skilled", 0.55, 50, 98, 95, 0.25),
        ("average", 0.30, 60, 95, 90, 0.375),
    ]:
        steps = int(np.clip(np.rint(np.percentile(detected, delay_q)), 2, 5))
        profiles.append(
            dict(
                name=name,
                weight=weight,
                vision=steps,
                cue=max(1, steps // 2),
                speed=round(float(np.percentile(speed[active], speed_q)), 3),
                acceleration=round(
                    float(np.percentile(acceleration[active], accel_q)), 3
                ),
                noise=round(float(slope * fraction), 4),
            )
        )
    stats["residual_ratio"] = round(float(slope), 4)
    return dict(
        human=stats,
        mechanics=dict(
            profiles=profiles,
            persistence=round(float(corr), 3),
            angularBinDeg=[round(float(v), 3) for v in error],
        ),
    )


def measure(root):
    manifest = json.loads((root / "manifest.json").read_text())
    if manifest["spec"]["version"] != "ridge-2":
        raise ValueError("Expected HUD dataset")
    records = [r for r in manifest["records"] if r["usable"] and r["split"] == "train"]
    return dict(
        dataset=manifest["id"],
        recordings=len(records),
        decisions=manifest["counts"]["train"],
        **summarize(segments(root, records), fit=True),
    )


def evaluation(rows):
    def traces():
        for row in rows:
            for trace in row.pop("traces"):
                if len(trace) <= 2:
                    continue
                s = np.zeros((len(trace), 73), np.float32)
                s[:, [25, 26, 9, 12, 48, 50, 54, 55, 70, 71, 72]] = trace
                yield s

    return summarize(traces())


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", default="e974c2ad2ed70c83")
    args = parser.parse_args()
    print(
        json.dumps(
            measure(Path(".bot-lab/datasets") / args.dataset), indent=2, allow_nan=False
        )
    )
