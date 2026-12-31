# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy"]
# ///
"""Build Vale's S–12 reports and short stereo reverb from the game's CC0 audio.

Run 'uv run tools/sniper-bank.py' at the repository root with Node and
FFmpeg on the path. See public/audio/weapons/credits.txt for sources.
"""
import json
import subprocess

import numpy as np
from scipy import signal

HZ = 44100
CUES = json.loads(subprocess.check_output([
    "node", "--input-type=module", "-e",
    'import {weaponCues} from "./src/audio/weapon-cues.js";'
    'console.log(JSON.stringify(weaponCues))',
]))


def decode(path):
    data = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", path,
        "-ar", str(HZ), "-ac", "1", "-f", "f32le", "-",
    ])
    return np.frombuffer(data, dtype="<f4").astype(float)


def recordings(bank, cue):
    pcm = decode(f"public/audio/weapons/{bank}.ogg")
    return [
        pcm[round(start * HZ):round((start + length) * HZ)]
        for start, length in CUES[bank][cue]
    ]


def sample(x, seconds):
    return np.interp(seconds * HZ, np.arange(len(x)), x, left=0, right=0)


def fade(t, length):
    f = np.clip(t / length, 0, 1)
    return f * f * (3 - 2 * f)


def layer(x, lo, hi, level):
    # Match the energy of each layer across the four takes.
    band = signal.butter(3, (lo, hi), btype="bandpass", fs=HZ, output="sos")
    y = signal.sosfilt(band, x)
    return y * (level / np.linalg.norm(y))


def close(i, shots, actions, attacks):
    t = np.arange(round(HZ * 0.30)) / HZ
    # Mix the suppressed pulse with the crack of the original S–12. The
    # midrange carries on small speakers while the low end rings out longer.
    a, b = i % 2, i // 2
    pressure = sample(shots[a], 0.006 + t * (0.82 + 0.06 * b))
    air = sample(shots[b], 0.006 + t * (0.92 + 0.07 * a))
    blast = sample(attacks[i], t * (0.84 + 0.021 * i))
    bass = layer(pressure * np.exp(-t / 0.058), 65, 210, 1.11)
    body = layer(pressure * np.exp(-t / 0.048), 175, 570, 0.95)
    pop = layer(air * np.exp(-t / 0.021), 525, 2550, 0.54)
    vent = layer(air * np.exp(-t / 0.019), 2400, 13800, 0.53)
    crack = layer(blast * np.exp(-t / 0.080), 415, 12900, 1.12)
    ground = layer(blast * np.exp(-t / 0.137), 57, 410, 1.12)

    # Align the rear stop with actionStroke at 27 ms. The forward click is a
    # separate, slightly right-panned cue played at the ear by weaponAudio.
    stop = sample(actions[a], 0.056 + (t - 0.027) * (0.87 + 0.075 * b))
    metal = layer(stop, 710, 11900, 0.34)
    mix = bass + body + pop + vent + crack + ground + metal
    # Allow headroom for peaks introduced by Vorbis and AAC.
    return 0.82 * np.tanh(mix * 7.7) * fade(t, 0.001) * fade(t[-1] - t, 0.065)


def yard(i, shot):
    # Independent sides of a short hall. The top end falls away first.
    # Nearby walls and the indoor response are still resolved in the game.
    t = np.arange(round(HZ * 0.70)) / HZ
    rng = np.random.default_rng(731 + i)
    impulse = rng.standard_normal(len(t)) * fade(t, 0.018) * np.exp(-t / 0.205)
    pulse = shot[:round(HZ * 0.065)]
    reflection = signal.fftconvolve(pulse, impulse)[:len(t)]
    body = layer(reflection, 89, 470, 0.99)
    room = layer(reflection * np.exp(-t / 0.90), 435, 1810, 0.90)
    air = layer(reflection * np.exp(-t / 0.258), 1730, 6700, 0.64)
    mix = (body + room + air) * fade(t[-1] - t, 0.12)
    return mix * (0.58 / np.max(np.abs(mix)))


def main():
    shots = recordings("reports", "vssShot")
    actions = recordings("mechanics", "vssChamber")
    # The first 280 ms of each original dry take, without the ridge echoes.
    attacks = decode("tools/audio/s12-attacks.flac").reshape(4, round(0.28 * HZ))
    dry = [close(i, shots, actions, attacks) for i in range(4)]
    tails = [yard(i, dry[i]) for i in range(2)]
    clips = []
    frame = 0
    pad = np.zeros(round(HZ * 0.05))
    for name, takes in (("sniperShot", dry), ("vssTail", tails)):
        for (start, duration), take in zip(CUES["sniper"][name], takes, strict=True):
            if round(start * HZ) != frame or round(duration * HZ) != len(take):
                raise ValueError(f"Check {name} timing in src/audio/weapon-cues.js")
            clips.extend((take, pad))
            frame += len(take) + len(pad)

    ogg = "public/audio/weapons/sniper.ogg"
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(HZ),
        "-ac", "1", "-i", "-", "-c:a", "libvorbis", "-q:a", "7",
        "-fflags", "+bitexact", ogg,
    ], input=np.concatenate(clips).astype("<f4").tobytes(), check=True)
    # Match tools/audio-fallback.mjs without re-encoding unrelated game sounds.
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-i", ogg, "-map_metadata", "-1",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        "public/audio/aac/weapons/sniper.m4a",
    ], check=True)


if __name__ == "__main__":
    main()
