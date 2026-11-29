"""
Warrant — the score. Synthesised from scratch with numpy, so there is nothing to
license and nothing to attribute.

The brief was "more mysterious and cooler": a slow, unresolved A-minor/phrygian
bed, a recurring three-note bell motif that is deliberately slightly out of tune
with itself, a very quiet tape wobble on the pad so it never sounds like a held
chord sample, air made of filtered noise, and a relay tick that enters only once
the attack begins. Nothing resolves to a major chord: the film ends on a refusal,
so the music must not sound like a victory.

    python scripts/make-score.py
"""
import math
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
SR = 48_000
rng = np.random.default_rng(20261129)

# ---------------------------------------------------------------- primitives


def t_axis(seconds):
    return np.arange(int(round(seconds * SR)), dtype=np.float64) / SR


def adsr(n, attack, decay, sustain, release):
    a = max(1, int(attack * SR))
    d = max(1, int(decay * SR))
    r = max(1, int(release * SR))
    s = max(1, n - a - d - r)
    env = np.concatenate([
        np.linspace(0.0, 1.0, a, endpoint=False),
        np.linspace(1.0, sustain, d, endpoint=False),
        np.full(s, sustain),
        np.linspace(sustain, 0.0, r),
    ])
    if len(env) < n:
        env = np.pad(env, (0, n - len(env)))
    return env[:n]


def lowpass(x, cutoff_hz):
    """one-pole, cheap and smooth enough for pads"""
    a = math.exp(-2.0 * math.pi * cutoff_hz / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


def lowpass_fast(x, cutoff_hz):
    """vectorised single-pole via cumulative filter using lfilter-equivalent recursion"""
    a = math.exp(-2.0 * math.pi * cutoff_hz / SR)
    b = 1.0 - a
    # y[n] = b*x[n] + a*y[n-1]  ->  use scipy-free recursive doubling trick
    y = np.zeros_like(x)
    n = len(x)
    if n == 0:
        return y
    # block recursion (still O(n) but in numpy-sized chunks)
    chunk = 4096
    prev = 0.0
    for start in range(0, n, chunk):
        seg = x[start:start + chunk]
        m = len(seg)
        # impulse response of the one-pole over this chunk
        k = np.arange(m)
        h = b * (a ** k)
        conv = np.convolve(seg, h)[:m]
        y[start:start + m] = conv + prev * (a ** (k + 1))
        prev = y[start + m - 1] * a
    return y


def note_hz(name):
    names = {"C": -9, "C#": -8, "D": -7, "D#": -6, "E": -5, "F": -4,
             "F#": -3, "G": -2, "G#": -1, "A": 0, "A#": 1, "B": 2}
    pitch, octave = name[:-1], int(name[-1])
    semis = names[pitch] + (octave - 4) * 12
    return 440.0 * (2.0 ** (semis / 12.0))


def pad_voice(freqs, dur, level=1.0, spread=1.0):
    """detuned saw-ish stack; returns (left, right)"""
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    out_l = np.zeros(n)
    out_r = np.zeros(n)
    for f in freqs:
        for det in (-0.0021, 0.0, 0.0019):
            fr = f * (1 + det * spread)
            # sum of a few harmonics with a gentle rolloff: warmer than a raw saw
            ph = rng.uniform(0, 2 * np.pi)
            sig = np.zeros(n)
            for h, amp in ((1, 1.0), (2, 0.42), (3, 0.22), (4, 0.11), (5, 0.05)):
                sig += amp * np.sin(2 * np.pi * fr * h * t + ph * h)
            pan = 0.5 + det * 90.0
            pan = min(max(pan, 0.08), 0.92)
            out_l += sig * (1 - pan)
            out_r += sig * pan
    # slow filter movement: the pad "breathes"
    lfo = 0.5 + 0.5 * np.sin(2 * np.pi * 0.037 * t + 0.4)
    cutoff = 620 + 900 * lfo
    # apply a cheap one-pole per chunk using average cutoff (avoid 200k-iteration loops)
    cut = float(np.mean(cutoff))
    out_l = lowpass_fast(out_l, cut)
    out_r = lowpass_fast(out_r, cut)
    # tape wobble: a very slow pitch/level shimmer
    wow = 1.0 + 0.06 * np.sin(2 * np.pi * 0.19 * t + 1.1)
    out_l *= wow
    out_r *= wow
    peak = max(np.abs(out_l).max(), np.abs(out_r).max(), 1e-9)
    return out_l / peak * level, out_r / peak * level


def bell(freq, dur=3.2, level=0.5):
    """inharmonic plucked tone: the motif voice"""
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    sig = np.zeros(n)
    partials = ((1.0, 1.0, 2.6), (2.01, 0.42, 1.5), (3.07, 0.20, 0.95),
                (4.94, 0.09, 0.6), (6.9, 0.04, 0.36))
    for ratio, amp, decay in partials:
        sig += amp * np.sin(2 * np.pi * freq * ratio * t) * np.exp(-t / decay)
    # a hint of the "mallet" transient
    click = rng.normal(0, 1, n) * np.exp(-t / 0.006) * 0.15
    sig = sig + click
    sig *= adsr(n, 0.001, 0.02, 0.86, 0.5)
    peak = np.abs(sig).max() or 1.0
    return sig / peak * level


def sub_thump(dur=1.6, freq=42, level=0.8):
    """a low, fast-decaying body hit — used on section downbeats, not a cinematic boom"""
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    f = freq * (1 + 0.55 * np.exp(-t / 0.055))
    phase = 2 * np.pi * np.cumsum(f) / SR
    sig = np.sin(phase) * np.exp(-t / 0.42)
    sig *= adsr(n, 0.004, 0.03, 0.9, 0.25)
    return sig / (np.abs(sig).max() or 1.0) * level


def air_bed(dur, level=0.05):
    """band-limited noise, slowly swelling; the 'room' of the film"""
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    noise = rng.normal(0, 1, n)
    band = lowpass_fast(lowpass_fast(noise, 2600), 420)
    swell = 0.55 + 0.45 * np.sin(2 * np.pi * 0.021 * t - 1.2)
    sig = band * swell
    return sig / (np.abs(sig).max() or 1.0) * level


def tick(level=0.13):
    n = int(0.045 * SR)
    t = np.arange(n) / SR
    sig = rng.normal(0, 1, n) * np.exp(-t / 0.0035)
    sig += np.sin(2 * np.pi * 2100 * t) * np.exp(-t / 0.006) * 0.5
    return sig / (np.abs(sig).max() or 1.0) * level


def place(buf, start_s, mono):
    i = int(round(start_s * SR))
    if i >= len(buf):
        return
    j = min(len(buf), i + len(mono))
    buf[i:j] += mono[: j - i]


# ---------------------------------------------------------------- the piece

CHORDS = {
    # A minor with a phrygian B-flat, deliberately unresolved voicings
    "Am": ["A1", "A2", "E3", "C4"],
    "Fmaj7": ["F1", "F2", "C3", "A3"],
    "Dm6": ["D2", "A2", "F3", "B3"],
    "E7sus": ["E1", "E2", "B2", "A3"],
    "Bb6": ["A#1", "A#2", "F3", "G3"],
}


def build(total_seconds, sections, path):
    n = int(round(total_seconds * SR))
    L = np.zeros(n)
    R = np.zeros(n)

    # 1. air, everywhere, quiet
    a = air_bed(total_seconds, 0.055)
    L += a * 0.9
    R += np.roll(a, 311) * 0.9

    # 2. the pad: one long chord per section, crossfaded by overlap
    for sec in sections:
        dur = sec["b"] - sec["a"]
        if dur <= 0.1 or not sec.get("chord"):
            continue
        voicing = [note_hz(x) for x in CHORDS[sec["chord"]]]
        pl, pr = pad_voice(voicing, dur + 3.0, level=sec.get("pad", 0.5))
        fade = adsr(len(pl), min(2.6, dur * 0.25), 0.4, 0.92, min(3.0, dur * 0.3))
        place(L, sec["a"], pl * fade)
        place(R, sec["a"], pr * fade)

    # 3. sub on the structural downbeats
    for b in sections:
        for k in b.get("sub", []):
            place(L, k, sub_thump(level=0.55))
            place(R, k, sub_thump(level=0.55))

    # 4. the motif: three notes, never played identically
    MOTIF = [["E5", 0.0], ["C5", 0.62], ["B4", 1.34]]
    motifs = []
    for sec in sections:
        for m in sec.get("motif", []):
            motifs.append(m)
    for start, gain, oct_shift in motifs:
        for nm, off in MOTIF:
            hz = note_hz(nm) * (2.0 ** oct_shift)
            # a hair out of tune against itself, so it feels analogue
            hz *= 1.0 + rng.uniform(-0.0022, 0.0022)
            b = bell(hz, 3.6, level=gain)
            pan = 0.42 + 0.16 * math.sin(start + off)
            place(L, start + off, b * (1 - pan))
            place(R, start + off, b * pan)

    # 5. the relay tick: enters with the attack, leaves for the close
    for sec in sections:
        for tt in sec.get("ticks", []):
            k = tick(0.12)
            place(L, tt, k)
            place(R, tt, k * 0.92)

    # 6. a slow heartbeat under act IV
    for sec in sections:
        for hb in sec.get("heart", []):
            k = sub_thump(1.1, freq=48, level=0.30)
            place(L, hb, k)
            place(R, hb, k)

    # ---------------------------------------------------------------- master
    # gentle bus glue: soft-knee saturation, then a limiter-ish scale
    mix = np.stack([L, R])
    mix = np.tanh(mix * 1.25) / 1.25

    # fade in and a tapered tail
    fi = int(0.4 * SR)
    mix[:, :fi] *= np.linspace(0, 1, fi)
    tail = int(6.0 * SR)
    mix[:, -tail:] *= np.linspace(1, 0, tail) ** 1.6

    peak = np.abs(mix).max()
    target = 10 ** (-2.0 / 20)  # -2 dBFS ceiling
    if peak > 0:
        mix *= target / peak

    pcm = (np.clip(mix.T, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())

    rms = 20 * np.log10(np.sqrt(np.mean(mix ** 2)) + 1e-12)
    print(f"{path.name}: {total_seconds:.1f}s  rms {rms:.1f} dBFS  peak {20*math.log10(np.abs(mix).max()):.1f} dBFS")
    return mix


def sec(a, b, **kw):
    d = {"a": a, "b": b}
    d.update(kw)
    return d


def motif_times(start, end, every, gain, oct_shift=0.0):
    out = []
    t = start
    while t < end - 2.0:
        out.append((t, gain, oct_shift))
        t += every
    return out


# ---- MASTER: 165 s, mapped to the film's acts ----
master_sections = [
    sec(0, 8, chord=None, pad=0.0, motif=[(2.2, 0.16, 0.0)]),

    # ACT: opener / the key
    sec(7, 20, chord="Am", pad=0.44, sub=[7.2],
        motif=motif_times(11.0, 20, 9.0, 0.30)),
    sec(18, 31, chord="Fmaj7", pad=0.46, sub=[19.5],
        motif=motif_times(22.0, 31, 8.5, 0.26)),

    # ACT II: the attack — tension, ticks, unresolved
    sec(30, 43, chord="Dm6", pad=0.52, sub=[30.4, 39.6],
        ticks=[30.4 + 1.72 * i for i in range(8)],
        motif=[(33.0, 0.24, 0.0)]),
    sec(41, 55, chord="E7sus", pad=0.54, sub=[47.2],
        ticks=[41.6 + 1.72 * i for i in range(8)],
        motif=[(43.6, 0.22, 0.0), (50.4, 0.20, 0.0)]),
    sec(54, 66, chord="Bb6", pad=0.50, sub=[55.4],
        ticks=[54.6 + 1.72 * i for i in range(7)],
        motif=motif_times(58.0, 66, 7.5, 0.22)),
    sec(64, 76, chord="Am", pad=0.48, sub=[64.8],
        ticks=[64.9 + 1.72 * i for i in range(6)]),

    # ACT III: the mandate — mechanical, precise. Retimed when the wallet shot
    # (75.2-81.4) was added, so the harmonic changes land on the new shot cuts.
    sec(75, 82, chord="Fmaj7", pad=0.50, sub=[75.8],
        ticks=[76.6 + 1.72 * i for i in range(4)],
        motif=motif_times(78.0, 82, 8.0, 0.30, 0.0)),
    sec(81, 89, chord="Am", pad=0.52, sub=[81.6],
        ticks=[81.8 + 1.72 * i for i in range(4)],
        motif=motif_times(84.0, 89, 8.0, 0.32, 1.0)),
    sec(88, 95, chord="Dm6", pad=0.52, sub=[88.6],
        ticks=[89.0 + 1.72 * i for i in range(3)]),
    sec(94, 103, chord="E7sus", pad=0.54, sub=[94.8],
        ticks=[95.2 + 1.72 * i for i in range(4)],
        motif=[(98.0, 0.30, 1.0)]),
    sec(102, 111, chord="Bb6", pad=0.52, sub=[102.8],
        motif=[(105.0, 0.28, 1.0)]),

    # ACT IV: the record — widest
    sec(110, 122, chord="Am", pad=0.56, sub=[111.0],
        heart=[111.0 + 2.0 * i for i in range(5)],
        motif=motif_times(112.0, 122, 7.0, 0.32, 1.0)),
    sec(121, 131, chord="Fmaj7", pad=0.54, sub=[121.8],
        heart=[122.0 + 2.0 * i for i in range(4)],
        motif=motif_times(123.0, 131, 7.5, 0.30, 0.0)),
    sec(130, 139, chord="Dm6", pad=0.52, sub=[130.8],
        heart=[131.0 + 2.0 * i for i in range(4)]),
    sec(138, 147, chord="Bb6", pad=0.50, sub=[138.8],
        motif=[(141.4, 0.28, 0.0)]),

    # CLOSE — everything falls away to the pad and one clean statement
    sec(146, 158, chord="Am", pad=0.50, sub=[146.4],
        motif=[(150.0, 0.34, 0.0)]),
    sec(155, 165, chord=None, pad=0.30),
]

# ---- SHORT: 60 s — same palette compressed, ends on the same refusal ----
short_sections = [
    sec(0, 6, chord=None, pad=0.0, motif=[(1.8, 0.16, 0.0)]),
    sec(5, 14, chord="Am", pad=0.46, sub=[6.0],
        motif=[(9.0, 0.30, 0.0)]),
    sec(13, 23, chord="Dm6", pad=0.52, sub=[13.4, 20.0],
        ticks=[13.6 + 1.72 * i for i in range(5)]),
    sec(21, 31, chord="E7sus", pad=0.54, sub=[23.0],
        ticks=[21.4 + 1.72 * i for i in range(5)],
        motif=[(25.0, 0.28, 0.0)]),
    sec(30, 41, chord="Bb6", pad=0.50, sub=[31.0],
        ticks=[31.2 + 1.72 * i for i in range(5)]),
    sec(40, 50, chord="Fmaj7", pad=0.52, sub=[41.0],
        heart=[41.0 + 2.0 * i for i in range(4)],
        motif=[(44.0, 0.30, 1.0)]),
    sec(49, 56, chord="Am", pad=0.48, sub=[49.4]),
    sec(54, 60, chord=None, pad=0.28, motif=[(54.6, 0.30, 0.0)]),
]

if __name__ == "__main__":
    ASSETS.mkdir(exist_ok=True)
    build(165.0, master_sections, ASSETS / "score-master.wav")
    build(60.0, short_sections, ASSETS / "score-short.wav")
