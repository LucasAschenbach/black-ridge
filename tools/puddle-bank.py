"""Build the mono wet footstep bank from three CC0 recordings.

Run from the repository root with FFmpeg on the path:
    python3 tools/puddle-bank.py boots.mp3 shallow.mp3 rock.mp3
See public/audio/puddle-credits.txt for the source recordings.
"""

from array import array
import math
import subprocess
import sys

RATE = 44100
SLOT = round(0.40 * RATE)
GRAVEL = (
    (0.684, 0.295), (1.775, 0.206), (2.231, 0.266), (3.071, 0.223),
    (3.735, 0.231), (4.539, 0.229), (5.064, 0.250), (7.744, 0.246),
)
SPRAY = (
    (2.360, 0.303), (2.935, 0.315), (3.558, 0.320), (4.090, 0.276),
    (4.761, 0.222), (5.260, 0.232), (5.800, 0.276), (6.960, 0.262),
)
WALK = (0.466, 1.556, 2.665, 3.166, 3.741, 4.286, 4.841, 5.936)
RUN = (15.571, 16.456, 17.261, 17.686, 18.066, 18.871, 19.296, 20.941)


def decode(path, highpass=105):
    data = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(RATE),
         "-af", f"highpass=f={highpass},lowpass=f=13500", "-f", "f32le", "-"]
    )
    samples = array("f")
    samples.frombytes(data)
    if sys.byteorder != "little":
        samples.byteswap()
    return samples


def cut(samples, start, duration):
    offset = round(start * RATE)
    length = round(duration * RATE)
    take = samples[offset : offset + length]
    if len(take) != length:
        raise ValueError(f"Recording ends before the cut at {start:.3f}s")
    for i, sample in enumerate(take):
        attack = min(1, i / (0.008 * RATE))
        tail = min(1, (length - 1 - i) / (0.060 * RATE))
        take[i] = sample * attack * (0.5 - 0.5 * math.cos(math.pi * tail))
    window = round(0.012 * RATE)
    activity = sorted(
        math.sqrt(sum(x * x for x in take[i : i + window]) / window)
        for i in range(0, length, window)
    )
    level = sum(activity[-3:]) / 3
    scale = min(0.094 / level, 0.67 / max(map(abs, take)))
    slot = array("f", (sample * scale for sample in take))
    slot.extend([0] * (SLOT - length))
    return slot


def main():
    if len(sys.argv) != 4:
        sys.exit("Usage: python3 tools/puddle-bank.py BOOTS_AUDIO SHALLOW_AUDIO ROCK_AUDIO")
    bank = array("f")
    gravel, water, rock = sys.argv[1:]
    grit = decode(gravel)
    for start, duration in GRAVEL:
        bank.extend(cut(grit, start, duration))
    # Keep the heel strike and the smaller displacement of water underneath
    # it. The deep gurgle of the source recording doesn't fit a thin film.
    heel, spray = decode(rock, 68), decode(water, 760)
    for sprint, steps in enumerate((WALK, RUN)):
        for i, contact in enumerate(steps):
            boot = cut(heel, contact, 0.277 if sprint else 0.295)
            splash = cut(spray, *SPRAY[(i + 3*sprint) % len(SPRAY)])
            lag = round((0.022 + 0.003*(i % 5)) * RATE)
            for j in range(len(boot)):
                boot[j] = 0.91 * boot[j] + ((0.54 + 0.15*sprint) * splash[j-lag] if j >= lag else 0)
            bank.extend(boot)
    if sys.byteorder != "little":
        bank.byteswap()
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
         "-i", "-", "-c:a", "libvorbis", "-q:a", "5", "public/audio/puddle-steps.ogg"],
        input=bank.tobytes(),
        check=True,
    )


if __name__ == "__main__":
    main()
