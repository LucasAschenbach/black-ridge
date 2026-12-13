"""Render the short stereo defeat cue with NumPy, SciPy and FFmpeg."""

from pathlib import Path
import subprocess
import numpy as np
from scipy import signal

root = Path(__file__).resolve().parents[1] / "public/audio"
sr = 48000
t = np.arange(int(2.35 * sr)) / sr
rng = np.random.default_rng(703)
out = np.zeros((len(t), 2))


def layer(at, x, level, pan=0):
    i = round(at * sr)
    x = x[: len(t) - i]
    out[i : i + len(x)] += x[:, None] * level * np.sqrt([1 - pan, 1 + pan])


def texture(name, rate, cut):
    data = subprocess.check_output(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-i",
            str(root / name),
            "-ac",
            "1",
            "-ar",
            str(sr),
            "-f",
            "f32le",
            "-",
        ]
    )
    x = np.frombuffer(data, dtype="<f4")
    x = x[np.flatnonzero(abs(x) > 0.025 * abs(x).max())[0] :]
    x = signal.resample(x, round(len(x) / rate))
    x = signal.sosfilt(signal.butter(2, cut, fs=sr, output="sos"), x)
    return x / max(abs(x))


# Close contact, the weight of the fall, then two quiet pieces of gear settling.
layer(0, texture("thud2.wav", 1.16, 3900), 0.54)
layer(0.215, texture("thud2.wav", 0.64, 980), 0.48, -0.19)
layer(0.244, texture("clink3.wav", 0.69, 3200), 0.135, 0.36)
layer(0.391, texture("clink2.wav", 0.54, 1700), 0.065, -0.32)
for at, freq, amp, decay in [
    (0, 57, 0.65, 10),
    (0.23, 44, 0.48, 6),
    (0.69, 51, 0.21, 13),
    (0.87, 46, 0.11, 16),
]:
    phase = 2 * np.pi * (freq * t + 0.84 * (1 - np.exp(-t * 55)))
    layer(
        at,
        np.tanh(1.5 * np.sin(phase) + 0.48 * np.sin(2 * phase))
        * np.exp(-decay * t)
        * (1 - np.exp(-900 * t)),
        amp,
    )

# A low dissonant tail opens out to the sides as the centre falls silent.
for side in [-1, 1]:
    air = signal.sosfilt(
        signal.butter(2, [115, 1250], btype="bandpass", fs=sr, output="sos"),
        rng.normal(size=len(t)),
    )
    layer(
        0.01,
        air * (np.exp(-t * 5) + 0.32 * np.exp(-(((t - 0.54) / 0.26) ** 2))),
        0.39,
        side,
    )
    for i, f in enumerate([110, 164.81, 174.61, 329.63]):
        wave = np.sin(2 * np.pi * (f + side * 0.43) * t + 0.32 * np.sin(6 * t + i))
        layer(
            0.035,
            wave * (1 - np.exp(-7 * t)) * np.exp(-(2 + i * 0.43) * t),
            0.086,
            side,
        )
out *= np.minimum(1, t[:, None] * 1300) * np.minimum(1, (t[-1] - t[:, None]) * 4)
out = np.tanh(out * 1.45) * 0.83
subprocess.run(
    [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-f",
        "f32le",
        "-ar",
        str(sr),
        "-ac",
        "2",
        "-i",
        "pipe:",
        "-q:a",
        "1",
        str(root / "last-pulse.mp3"),
    ],
    input=out.astype("<f4").tobytes(),
    check=True,
)
