"""Black Ridge / Undertow. Render the two looping stems with numpy, scipy and ffmpeg."""

import numpy as np
from scipy import signal
import subprocess

sr = 32000
rng = np.random.default_rng(712)
tau = 2 * np.pi


def hz(n):
    return 440 * 2 ** ((n - 69) / 12)


def timeline(seconds):
    return np.arange(round(sr * seconds)) / sr


def noise(t, low, high):
    x = signal.sosfilt(
        signal.butter(2, [low, high], fs=sr, btype="bandpass", output="sos"),
        rng.normal(size=len(t)),
    )
    return x / np.std(x)


def add(pos, x, volume, pan=0):
    i = round(pos * beat * sr) % len(track)
    a = x[:, None] * volume * np.sqrt([1 - pan, 1 + pan])
    k = min(len(x), len(track) - i)
    track[i : i + k] += a[:k]
    track[: len(x) - k] += a[k:]


def strike(pos, pitch, g, pan=0):
    t = timeline(1.7)
    x = np.sin(tau * (pitch * t + 1.14 * (1 - np.exp(-t * 49)))) * np.exp(-t * 4.9)
    x += 0.45 * np.sin(tau * 1.51 * pitch * t) * np.exp(-t * 9)
    x += 0.15 * noise(t, 220, 1450) * np.exp(-t * 21)
    add(pos, np.tanh(x * 1.55) * (1 - np.exp(-t * 900)), g, pan)


def swell(pos, n, beats, level, pan, width=0.0028):
    # The partials sharpen as the bow digs in, then drift apart on release.
    t = timeline(beat * beats)
    u = t / t[-1]
    env = np.sin(np.pi * u) ** 1.6
    for side in (-1, 1):
        drift = np.sin(t * 1.42 + rng.uniform(0, tau)) * 0.21 + np.sin(t * 3.2) * 0.055
        phase = tau * hz(n) * (t * (1 + side * width) + 0.0007 * drift) + drift
        x = np.zeros_like(t)
        for k in [1, 2, 3, 4, 5, 7, 9, 12]:
            x += (
                np.sin(phase * k * (1 + k * k * 0.000018) + rng.uniform(0, tau))
                * env ** (k * 0.32)
                / k**1.36
            )
        x += noise(t, 290, 2650) * 0.021
        add(pos, x * env, level, pan + side * 0.34)


def wake(pos, level):
    t = timeline(7)
    # Ringing steel with an asymmetric rise, then a long wash of air.
    x = noise(t, 200, 1700) * 0.22
    for k in [154, 232, 307, 465, 617, 927, 1391]:
        x += np.sin(tau * k * t + 0.55 * np.sin(t * 4)) * 154 / k
    add(
        pos - 2 / beat,
        x * np.exp(-abs(t - 2) * np.where(t < 2, 2.2, 0.85)) * np.sin(np.pi * t / 7),
        level,
        0.38,
    )


for fast in [False, True]:
    bars, bpm = (16, 120) if fast else (36, 72)
    beat = 60 / bpm
    track = np.zeros((round(sr * beat * bars * 4), 2))
    # A pedal tone beneath moving inner voices. Drop to bare strings before the return.
    harmony = [
        (27, 46, 53, 54),
        (27, 42, 49, 53),
        (23, 42, 46, 53),
        (23, 41, 46, 54),
        (27, 39, 46, 53),
        (27, 42, 49, 58),
        (30, 41, 49, 56),
        (28, 40, 47, 54),
        (23, 42, 49, 53),
        (23, 39, 46, 54),
        (26, 41, 46, 53),
        (26, 44, 50, 56),
        (27, 42, 46, 58),
        (27, 39, 46, 56),
        (23, 42, 49, 54),
        (23, 41, 46, 53),
        (27, 39, 46, 58),
        (27, 46, 53, 56),
    ]
    for j, (root, low, mid, high) in enumerate(harmony[: bars // 2]):
        b = j * 8
        power = (
            1
            if fast
            else [
                0.6,
                0.52,
                0.4,
                0.5,
                0.68,
                0.78,
                0.95,
                0.71,
                0.37,
                0.26,
                0.48,
                0.7,
                1,
                1,
                0.85,
                0.56,
                0.26,
                0.37,
            ][j]
        )
        swell(b - 4, root, 16, 0.108, 0, 0.0008)
        swell(b - 3, low, 14, 0.061, -0.27)
        swell(b - 5, mid, 15, 0.066, 0.2)
        swell(b - 2, high, 12, 0.046 * power, -0.1)
        if j in (0, 4, 6, 10, 12, 14):
            wake(b, 0.032)
            strike(b, 39, 0.38)
            swell(b - 1, root + 12, 7, 0.093, 0, 0.005)
        if j in (1, 5, 8, 12, 15):
            swell(b, high + 12, 13, 0.024, 0.4)
        if power > 0.33:
            offsets = [0, 1.5, 2, 3.5, 4, 5, 5.5, 6.5, 7.5] if fast else [0, 2, 4, 6]
            for k, off in enumerate(offsets):
                t = timeline(1.9)
                f = tau * hz(root + 12) * t
                x = np.sin(f) + 0.48 * np.sin(f * 2) + 0.2 * np.sin(f * 3)
                x *= np.exp(-t * 3.9) * (1 - np.exp(-t * 32))
                add(b + off, x, (0.19 if k % 2 == 0 else 0.125) * power)
                if power > 0.74:
                    strike(
                        b + off,
                        54 if k % 2 == 0 else 86,
                        power * (0.26 if fast else 0.155),
                    )
        if fast or j in (6, 7, 12, 13, 14):
            for off in [1, 3, 4.75, 6, 7.25] if fast else [3.5, 6.5]:
                t = timeline(1.3)
                x = noise(t, 150, 1800) * np.exp(-t * 12) + np.sin(
                    tau * 153 * t
                ) * np.exp(-t * 6)
                add(b + off, x * 0.094, rng.uniform(-0.53, 0.53))
    # Circular convolution keeps the room tail across the loop boundary.
    for side in range(2):
        t = timeline(6)
        ir = noise(t, 180, 4100) * np.exp(-t * 1.12)
        ir[:650] = 0
        ir /= np.linalg.norm(ir)
        wet = signal.oaconvolve(track[:, side], ir)
        wet[: len(ir) - 1] += wet[len(track) :]
        track[:, side] += 0.49 * wet[: len(track)]
    track = np.tanh(track * 1.2)
    assert np.isfinite(track).all()
    track *= 0.145 / np.sqrt(np.mean(track**2))
    pcm = (np.clip(track, -0.94, 0.94) * 32767).astype("<i2")
    dest = "public/audio/" + ("overtime" if fast else "cold-front") + ".mp3"
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "s16le",
            "-ar",
            str(sr),
            "-ac",
            "2",
            "-i",
            "pipe:",
            "-b:a",
            "144k",
            dest,
        ],
        input=pcm.tobytes(),
        check=True,
    )
