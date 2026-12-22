# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy"]
# ///
"""uv run tools/sniper-bank.py SOURCE_DIRECTORY

Run with FFmpeg at the repository root. See public/audio/weapons/credits.txt
for the CC0 source recordings. Save the three MP3s by their numeric IDs.
"""
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
from scipy import signal
from scipy.ndimage import uniform_filter1d

HZ = 44100
RECORDINGS = {
    "D_32P": [0.7057, 5.6493],
    "668071": [.0182],
    "427597": [.5988],
    "458015": [.7],
    "O_21P": [0.4328, 3.4672],
}


def load(stem):
    suffix = ".mp3" if stem.isdecimal() else ".wav"
    src = Path(sys.argv[1]) / (stem + suffix)
    audio = subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            src,
            "-ar",
            str(HZ),
            "-ac",
            "1",
            "-f",
            "f32le",
            "-",
        ]
    )
    return np.frombuffer(audio, dtype="<f4").astype(float)


raw = {k: load(k) for k in RECORDINGS}


def band(x, lo, hi, order=3):
    return signal.sosfilt(
        signal.butter(order, (lo, hi), btype="bandpass", fs=HZ, output="sos"), x
    )


def norm(x, rms, window=0.04):
    peak = np.sqrt(uniform_filter1d(x * x, round(window * HZ), mode="constant").max())
    return x * (rms / peak)


def take(key, which, seconds, rate, shift=0):
    t = RECORDINGS[key][which] + seconds * rate + shift
    return np.interp(t * HZ, np.arange(len(raw[key])), raw[key], left=0, right=0)


def ramp(t, duration):
    f = np.clip(t / duration, 0, 1)
    return f * f * (3 - 2 * f)


def layer(x, t, lo, hi, level, attack, decay):
    return norm(band(x, lo, hi) * ramp(t, attack) * np.exp(-t / decay), level)


def close(i):
    # The uncompressed front of a rifle report lasts only a few ms. Keep it
    # separate from the pressure wave and the reflected, much wider second hit.
    t = np.arange(round(HZ * 0.48)) / HZ
    k = i // 2
    rate = (1.03, .965, .924, 1.072)[i]
    blast = take("668071", 0, t - .004, rate)
    shot = take("D_32P", k, t - .002, .94 + .08 * (i % 2))
    field = take("427597", 0, t - .002, .883 + .039 * i)
    snap = layer(blast + .98 * shot, t, 2070, 16900, .177, .0013, .021)
    bark = layer(field, t, 236, 14200, .353, .0014, .103)
    body = layer(blast, t, 168, 1260, .138, .008, .07)
    # First pressure, then the bulk of the wave against the ground.
    wave = take("O_21P", i % 2, t - .006, .384 + .026 * k)
    pressure = layer(wave + .45 * shot, t, 42, 244, .415, .0042, .082)
    rumble = take("458015", 0, t - .004, 1.66 + .11 * i, .033)
    chest = layer(rumble, t, 43, 372, .293, .014, .155)
    # The strongest bounce arrives from low over the ground.
    lag = .063 + .005 * (i % 3)
    response = take("427597", 0, t - lag, .765 + .019 * i)
    bounce = layer(response, np.maximum(t-lag, 0), 81, 3460, .227, .0042, .077)
    thump = take("458015", 0, t - lag, .936 + .04 * i, .313)
    push = layer(thump, np.maximum(t-lag, 0), 38, 169, .195, .012, .106)
    # Wavefront preceding the main report. The release lobe adds weight even
    # if playback on a small speaker loses the octave below it.
    u = np.maximum(0,t-.005)*(365+11*i)
    front = norm(u*(1-.5*u)*np.exp(-u),.178,.014)
    core = pressure + chest + bark + snap + bounce + push + body + front
    dry = band(.93 * np.tanh(core * 1.26) + .29 * snap, 29, 17300, 2)
    return .937 * dry * ramp(t,.0013) * ramp(t[-1]-t,.091) / max(abs(dry))


def distant(i):
    # A different ridge on each side. Early, discrete arrivals broaden into
    # many weak, overlapping reflections. Bake the impulse responses into the
    # bank so a shot costs two ordinary mono voices at run time.
    t = np.arange(round(HZ*4.12))/HZ
    rng = np.random.default_rng(731+i)
    bank = take("427597",0,t,.733+.108*i,.054)
    distant = layer(bank,t,129,5810,.175,.057,.726)
    wave = bank * ramp(.144-t,.091)
    peak = take("D_32P",i,t,.61+.07*i) * ramp(.159-t,.071)
    wave = wave + .51 * peak
    impulse = np.zeros_like(t)
    for lag, length, gain in [
        (.019,.011,.79), (.081,.013,.96), (.176,.027,.93), (.336,.068,.59),
        (.489,.159,.35), (.677,.253,.34), (.983,.317,.26), (1.48,.382,.154),
        (2.12,.522,.092), (2.86,.607,.045)
    ]:
        center = lag * rng.uniform(.86,1.14)
        count = round(HZ * length)
        tap = rng.standard_normal(count) * np.hanning(count)
        start = round(center*HZ)
        impulse[start:start+count] += gain * tap / np.linalg.norm(tap)
    response = signal.fftconvolve(wave, impulse)[:len(t)]
    front = layer(response,t,167,6730,.168,.026,.784)
    # A diffuse return suspended between the clearer echoes. Keep air in
    # the distance, with the higher frequencies receding a little sooner.
    ridge = signal.fftconvolve(wave, rng.standard_normal(len(t)))[:len(t)]
    mid = layer(ridge,t,154,1890,.063,.264,.931)
    hiss = layer(ridge,t,1750,7320,.054,.23,.862)
    glass = layer(ridge,t,1050,1430,.021,.305,1.04)
    bass = take("458015",0,t,.812+i*.124,.029)
    low = layer(bass,t,42,232,.114,.098,.91)
    roll = layer(ridge,t,62,470,.096,.337,.876)
    mix = front + mid + hiss + glass + low + roll + distant
    return .92*np.tanh(mix*1.38)*ramp(t,.013)*ramp(t[-1]-t,.53)


samples = []
cues = {}
frame = 0
for name, fn, count in (("sniperShot", close, 4), ("ridgeTail", distant, 2)):
    paths = []
    for i in range(count):
        clip = fn(i)
        paths.append([round(frame / HZ, 6), len(clip) / HZ])
        pad = np.zeros(round(0.05 * HZ))
        samples.extend([clip, pad])
        frame += len(clip) + len(pad)
    cues[name] = paths
subprocess.run(
    [
        "ffmpeg",
        "-v",
        "error",
        "-y",
        "-f",
        "f32le",
        "-ar",
        str(HZ),
        "-ac",
        "1",
        "-i",
        "-",
        "-c:a",
        "libvorbis",
        "-q:a",
        "7",
        "public/audio/weapons/sniper.ogg",
    ],
    input=np.concatenate(samples).astype("<f4").tobytes(),
    check=True,
)
print(json.dumps(cues))
