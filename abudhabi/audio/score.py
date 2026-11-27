# /// script
# requires-python = ">=3.10"
# dependencies = ["librosa>=0.10", "numpy", "scipy", "soundfile"]
# ///
"""Abu Dhabi reel score: dreamy ambient bed in D Hijaz (D Eb F# G A Bb C), 64 BPM, 16 beats = 15 s.
Warm detuned pads, an oud-like Karplus-Strong pluck melody, a soft lofi kick + hat, vinyl hiss,
long reverb. Writes audio/music.wav and beats.json (grid measured on the drum stem).

    MOTION_REEL_SKILL=<skill> uv run abudhabi/audio/score.py
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

SKILL = Path(os.environ["MOTION_REEL_SKILL"])
sys.path.insert(0, str(SKILL / "scripts"))
from dsp import *  # noqa: E402,F403

HERE = Path(__file__).resolve().parent
FILM = HERE.parent
BPM = 64
BEAT = 60 / BPM
DUR = 15.0
N = int(SR * DUR)
seed(971)


def T(b):
    return b * BEAT


def oud(note, length=1.4):
    x = ks_pluck(hz(note), length, bright=0.45, buzz=0.12)
    return filt(x, "lowpass", 3800)


def main():
    pads, mel, drums, fx, kb = (Bus(DUR, BPM) for _ in range(5))

    # harmony: D (Hijaz) -> Gm -> Cm -> D, each 4 beats, last D held through the fade
    chords = [(0, ["D3", "A3", "D4", "F#4"]), (4, ["G2", "D3", "Bb3", "D4"]),
              (8, ["C3", "G3", "Eb4", "G4"]), (12, ["D3", "A3", "D4", "F#4", "A4"])]
    for b, notes in chords:
        length = T(4.6) if b < 12 else T(4.2)
        pads.add(pad_chord(notes, length, (700, 1700) if b < 12 else (1500, 500), attack=0.6, release=0.9, voices=5, detune=0.1), b, 0.55)
        pads.add(bass_note({0: "D2", 4: "G1", 8: "C2", 12: "D2"}[b], T(3.8), 350), b, 0.35)

    # oud melody: Hijaz phrase, lands notes on the cut beats
    phrase = [(0.0, "D4"), (0.5, "Eb4"), (1.0, "F#4"), (1.5, "G4"), (2.0, "A4"), (3.0, "G4"), (3.5, "F#4"),
              (4.0, "G4"), (4.5, "A4"), (5.0, "Bb4"), (5.5, "A4"), (6.0, "G4"), (7.0, "F#4"),
              (8.5, "G4"), (9.0, "Eb4"), (9.5, "F#4"), (10.5, "A4"), (11.0, "G4"), (11.5, "F#4"),
              (12.0, "Eb4"), (12.5, "D4"), (13.0, "D5")]
    for b, nt in phrase:
        mel.add(oud(nt, 1.8 if b >= 12.5 else 1.2), b, 0.42, pan=0.2)
        mel.add(oud(nt, 0.9) * 0.4, b + 0.75, 0.25, pan=-0.35)   # soft echo answer

    # drums: soft kick on 1 & 2.5 per two beats from beat 2, hats on offbeats; stops at beat 13
    kicks = []
    for b in np.arange(2, 13, 1.0):
        drums.add(kick(soft=True), b, 0.9)
        kb.add(kick(), b, 1.0)
        kicks.append(T(b))
        drums.add(hat(), b + 0.5, 0.18, pan=0.2)
    for b in (4, 8):
        drums.add(clap(tight=True), b + 1, 0.22)
    # whoosh into the final shot + swell
    fx.add(swell_like(T(1.5)), 12 - 1.5, 0.3)

    # vinyl hiss + crackle for the retro feel
    hiss = filt(rng.standard_normal(N), "bandpass", [1500, 7000]) * 0.012
    crack = np.zeros(N)
    pos = rng.integers(0, N, 140)
    crack[pos] = rng.uniform(-0.6, 0.6, 140)
    crack = filt(crack, "highpass", 1200) * 0.25
    noise = np.stack([hiss + crack, hiss + np.roll(crack, 997)])

    pump = sidechain(kicks, pads.x.shape[1], 0.25, 0.18)
    ir = reverb_ir(3.2, 1.1)
    wet_src = pads.x * 0.5 + mel.x * 0.7 + drums.x * 0.05
    wet = np.stack([signal.fftconvolve(wet_src[c], ir[c])[: wet_src.shape[1]] for c in range(2)])
    bed = pads.x * pump * 0.8 + mel.x * 0.75 + drums.x * 0.7 + fx.x + wet * 0.6
    bed = bed[:, :N] + noise
    bed = np.stack([filt(ch, "highpass", 30) for ch in bed])
    bed /= np.abs(bed).max() + 1e-9
    bed *= 0.5
    fade = int(2.2 * SR)
    bed[:, -fade:] *= np.linspace(1, 0, fade) ** 1.5
    sf.write(HERE / "music.wav", bed.T, SR, subtype="PCM_24")

    grid_src = kb.x[:, :N].mean(axis=0)
    grid = measure_beats(grid_src, SR, BPM, n_beats=17)
    grid.update({"designed_bpm": BPM, "downbeats": grid["beats"][::4], "duration": DUR,
                 "sections": [{"name": "intro", "beat": 0}, {"name": "main", "beat": 2}, {"name": "end", "beat": 12}],
                 "source": "abudhabi/audio/score.py drum stem, linear fit"})
    (FILM / "beats.json").write_text(json.dumps(grid, indent=1))
    print(f"beats: {grid['bpm']} bpm, offset {grid['offset'] * 1000:.1f} ms, fit rms {grid['fit_residual_ms']} ms")


def swell_like(length):
    n = int(length * SR)
    p = np.linspace(0, 1, n)
    x = sweep_filter(rng.standard_normal(n), 400 * (20 ** p), "bandpass", 0.9)
    return x * p ** 2.5


if __name__ == "__main__":
    main()
