"""The Christmas reel's soundtrack: Jingle Bells, arranged and played by code.

"Jingle Bells" (James Lord Pierpont, 1857) is in the public domain. What is here
is our own arrangement, synthesized sample by sample: no recording, sample or
loop of anyone else's, so there is nothing to license and nothing for Content ID
to match. The grid is exact: 120 BPM at 30 fps makes one beat 15 frames, so every
scene cut in timeline.json lands on a beat.

Twelve bars: the chorus's first eight ("Jingle bells, jingle bells... one-horse
open sleigh, hey!") and its last four, so the tune resolves home as the closing
card says "Merry Christmas".

Effects read the same timeline and words.json the picture does, so a moment
pinned to a word moves when the voice does. The wheel's ticks come from the same
curve the wheel is drawn with, and the calendar's flaps from the same day-counter.

    .venv/Scripts/python.exe -I scripts/xmas/music.py

Writes public/xmas/{music,sfx,mix_raw,nomusic_raw}.wav. loudnorm comes after, in
build.mjs.
"""

import json
import math
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parents[2]
REEL = ROOT / "src/reels/xmas"
TIMELINE = json.loads((REEL / "timeline.json").read_text(encoding="utf8"))
WORDS = json.loads((REEL / "words.json").read_text(encoding="utf8"))
WHEEL = json.loads((ROOT / "src/data/xmas-wheel.json").read_text(encoding="utf8"))
OUT = ROOT / TIMELINE["audio"]

SR = 44100
FPS = TIMELINE["fps"]
BEAT = 60 / TIMELINE["bpm"]
BAR = BEAT * 4
STEP = BEAT / 4
TOTAL = TIMELINE["total"] / FPS
N = int(round(TOTAL * SR))
SCENE = {s["id"]: s for s in TIMELINE["scenes"]}

rng = np.random.default_rng(1225)


def cue(name):
    """A cue is a frame, or "the frame this word is spoken, plus offset" (kit.jsx)."""
    value = TIMELINE["cues"][name]
    if isinstance(value, (int, float)):
        return value
    # Math.round, as the picture does: Python's round() goes to even on .5.
    return math.floor(WORDS[value["line"]][value["word"]]["f"] + value.get("offset", 0) + 0.5)


def midi(note):
    return 440.0 * 2 ** ((note - 69) / 12)


def at(frame):
    return frame / FPS


def bus():
    return np.zeros((N, 2))


def stereo(clip, pan=0.0):
    if clip.ndim == 2:
        return clip
    left = np.cos((pan + 1) * np.pi / 4)
    right = np.sin((pan + 1) * np.pi / 4)
    return np.stack([clip * left, clip * right], axis=1) * np.sqrt(2)


def add(target, clip, t, gain=1.0, pan=0.0):
    begin = int(round(t * SR))
    if begin >= N or begin < -len(clip):
        return
    clip = stereo(clip, pan) * gain
    if begin < 0:
        clip = clip[-begin:]
        begin = 0
    end = min(N, begin + len(clip))
    target[begin:end] += clip[: end - begin]


def noise(n):
    return rng.standard_normal(n)


def hp(x, cut, order=2):
    return signal.sosfilt(signal.butter(order, cut, "highpass", fs=SR, output="sos"), x, axis=0)


def lp(x, cut, order=2):
    return signal.sosfilt(signal.butter(order, cut, "lowpass", fs=SR, output="sos"), x, axis=0)


def bp(x, low, high, order=2):
    return signal.sosfilt(signal.butter(order, [low, high], "bandpass", fs=SR, output="sos"), x, axis=0)


def times(seconds):
    return np.arange(int(seconds * SR)) / SR


def shelve_lows(x, cut, amount):
    return x - lp(x, cut) * amount


def fade_edges(x, ms=4):
    n = min(int(ms / 1000 * SR), len(x) // 2)
    if n:
        ramp = np.linspace(0, 1, n)
        if x.ndim == 2:
            ramp = ramp[:, None]
        x = x.copy()
        x[:n] *= ramp
        x[-n:] *= ramp[::-1]
    return x


# --- percussion --------------------------------------------------------------


def kick():
    t = times(0.34)
    freq = 52 + 118 * np.exp(-t * 34) + 50 * np.exp(-t * 160)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 10)
    click = bp(noise(len(t)), 1200, 5000) * np.exp(-t * 320) * 0.4
    knock = np.sin(2 * np.pi * 200 * t) * np.exp(-t * 40) * 0.45
    return fade_edges(np.tanh((body + click + knock) * 1.4))


def clap():
    t = times(0.2)
    source = bp(noise(len(t)), 900, 4200)
    env = np.exp(-t * 28)
    for delay in (0.011, 0.022):
        env = env + 0.75 * np.exp(-np.maximum(t - delay, 0) * 95) * (t >= delay)
    return fade_edges(source * env * 0.5)


def jingle(length=0.18, hits=9, spread=0.035):
    """One shake of sleigh bells: a cluster of tiny bells, each a few
    inharmonic partials that ring for a few milliseconds, striking at slightly
    different moments."""
    t = times(length)
    out = np.zeros(len(t))
    for _ in range(hits):
        start = int(rng.uniform(0, spread) * SR)
        tt = np.arange(len(t) - start) / SR
        tone = np.zeros(len(tt))
        for f in rng.uniform(4300, 9500, 3):
            tone += np.sin(2 * np.pi * f * tt + rng.random() * 6.28)
        out[start:] += tone * np.exp(-tt * rng.uniform(45, 95)) * rng.uniform(0.5, 1.0)
    out += hp(noise(len(t)), 7000) * np.exp(-t * 45) * 0.9
    return fade_edges(out / hits * 1.7)


SHAKES = [jingle() for _ in range(10)]


def shake():
    return SHAKES[int(rng.integers(len(SHAKES)))]


def jingle_roll(seconds=0.7):
    """Sleigh bells shaken continuously, swelling then dying away."""
    out = np.zeros(int(seconds * SR) + int(0.2 * SR))
    every = 0.028
    for k in range(int(seconds / every)):
        when = k * every + rng.uniform(-0.006, 0.006)
        begin = max(0, int(when * SR))
        clip = shake()
        swell = math.sin(math.pi * min(1.0, (k * every) / seconds)) ** 0.7
        end = min(len(out), begin + len(clip))
        out[begin:end] += clip[: end - begin] * (0.35 + 0.65 * swell)
    return fade_edges(out * 0.55)


# --- tuned -------------------------------------------------------------------


def celesta(note, length):
    """A celesta: a near-pure tone with a quick hammer and a fast-fading shimmer
    of upper partials. It carries the tune."""
    t = times(length)
    f = midi(note)
    tone = (
        np.sin(2 * np.pi * f * t)
        + 0.32 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 6)
        + 0.11 * np.sin(2 * np.pi * 3.98 * f * t) * np.exp(-t * 13)
        + 0.05 * np.sin(2 * np.pi * 6.9 * f * t) * np.exp(-t * 22)
    )
    env = np.minimum(1, t / 0.002) * np.exp(-t * 3.0)
    hammer = bp(noise(len(t)), 2500, 8000) * np.exp(-t * 420) * 0.06
    return fade_edges((tone * env + hammer) * 0.42)


def keys(note, length, decay=2.6):
    """Soft electric keys: the warm double under the tune, and the chord stabs."""
    t = times(length)
    f = midi(note)
    tone = (
        np.sin(2 * np.pi * f * t)
        + 0.5 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 5)
        + 0.22 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t * 9)
        + 0.08 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t * 15)
    )
    env = np.minimum(1, t / 0.004) * np.exp(-t * decay)
    return fade_edges(lp(tone * env, 5200) * 0.34, ms=8)


def saw(freq, t, phase=0.0):
    return 2 * ((freq * t + phase) % 1.0) - 1


def strings(note, seconds, spread=0.005):
    t = times(seconds)
    freq = midi(note)
    left = np.zeros(len(t))
    right = np.zeros(len(t))
    for detune in (-1.0, -0.4, 0.4, 1.0):
        voice = saw(freq * (1 + detune * spread), t, rng.random())
        pan = detune * 0.7
        left += voice * np.cos((pan + 1) * np.pi / 4)
        right += voice * np.sin((pan + 1) * np.pi / 4)
    env = np.minimum(1, t / 0.12)[:, None]
    return np.stack([left, right], axis=1) / 2.6 * env


def bass(note, seconds):
    t = times(seconds)
    freq = midi(note)
    fundamental = np.sin(2 * np.pi * freq * t)
    # Phone speakers can't reproduce the fundamental. The harmonics are what lets
    # a viewer hear the bass line at all.
    body = np.tanh((fundamental + 0.8 * saw(freq, t)) * 2.2)
    env = np.minimum(1, t / 0.006) * np.exp(-t * 3.0)
    return fade_edges(lp(body * env, 1400), ms=7)


def bell(note, length=0.9, gain=1.0):
    """Glockenspiel: the inharmonic partials are what make it a bar, not a string."""
    t = times(length)
    freq = midi(note)
    tone = (
        np.sin(2 * np.pi * freq * t)
        + 0.45 * np.sin(2 * np.pi * freq * 2.76 * t) * np.exp(-t * 7)
        + 0.2 * np.sin(2 * np.pi * freq * 5.4 * t) * np.exp(-t * 15)
    )
    return fade_edges(tone * np.exp(-t * 5) * gain * 0.5)


# --- the song ----------------------------------------------------------------

# Chorus bars of Jingle Bells (G major): (step, length in sixteenths, MIDI note).
G4, A4, B4, C5, D5 = 67, 69, 71, 72, 74
MELODY = {
    1: [(0, 4, B4), (4, 4, B4), (8, 8, B4)],
    2: [(0, 4, B4), (4, 4, B4), (8, 8, B4)],
    3: [(0, 4, B4), (4, 4, D5), (8, 6, G4), (14, 2, A4)],
    4: [(0, 16, B4)],
    5: [(0, 4, C5), (4, 4, C5), (8, 6, C5), (14, 2, C5)],
    6: [(0, 4, C5), (4, 4, B4), (8, 4, B4), (12, 2, B4), (14, 2, B4)],
    7: [(0, 4, B4), (4, 4, A4), (8, 4, A4), (12, 4, B4)],
    8: [(0, 8, A4), (8, 8, D5)],
    13: [(0, 4, C5), (4, 4, C5), (8, 6, C5), (14, 2, C5)],
    14: [(0, 4, C5), (4, 4, B4), (8, 4, B4), (12, 2, B4), (14, 2, B4)],
    15: [(0, 4, D5), (4, 4, D5), (8, 4, C5), (12, 4, A4)],
    16: [(0, 16, G4)],
}
HARMONY = {1: "G", 2: "G", 3: "G", 4: "G", 5: "C", 6: "G", 7: "A7", 8: "D7", 13: "C", 14: "G", 15: "D7", 16: "G"}
# Chord tones for the keys and strings, and the bass's root and fifth (oom-pah).
CHORDS = {
    "G": ([55, 59, 62, 67], 43, 50),
    "C": ([55, 60, 64, 67], 48, 43),
    "A7": ([55, 57, 61, 64], 45, 52),
    "D7": ([54, 57, 60, 62], 50, 45),
}
SONG = [1, 2, 3, 4, 5, 6, 7, 8, 13, 14, 15, 16]
FINAL = len(SONG) - 1
# The groove steps back when the closing card cuts in, so the ask is heard over a
# lighter bed, and the last chord lands as "Merry Christmas" ends.
CALM = SCENE["cta"]["start"] / FPS


def build_music():
    drums = bus()
    low = bus()
    comp = bus()
    pad = bus()
    lead = bus()

    the_kick, the_clap = kick(), clap()
    kick_times = []

    for bar, chorus_bar in enumerate(SONG):
        t0 = bar * BAR
        notes, root, fifth = CHORDS[HARMONY[chorus_bar]]
        final = bar == FINAL

        # Strings hold the chord under everything.
        hold = BAR * (2.2 if final else 1.04)
        for note in notes:
            fade = np.linspace(1, 0.85, int(hold * SR))[:, None]
            add(pad, strings(note + 12, hold) * fade, t0, 0.3)

        if final:
            add(low, bass(root, BAR), t0, 0.5)
            for note in notes + [notes[-1] + 12]:
                add(comp, keys(note + 12, BAR * 1.6, decay=1.2), t0, 0.32)
            continue

        for beat in range(4):
            when = t0 + beat * BEAT
            calm = when >= CALM
            # Oom-pah: kick and root on 1 and 3, clap and chord on 2 and 4.
            if beat in (0, 2):
                if not calm or beat == 0:
                    add(drums, the_kick, when, 0.85 if not calm else 0.55)
                    kick_times.append(when)
                add(low, bass(root if beat == 0 else fifth, BEAT * 0.9), when, 0.5 if not calm else 0.38)
            elif not calm:
                add(drums, the_clap, when, 0.5, -0.04)
                for note in notes:
                    add(comp, keys(note + 12, STEP * 2.2, decay=9), when, 0.3)

        # Sleigh bells on every eighth, leaning on the off-beats; quarters once calm.
        for eighth in range(8):
            when = t0 + eighth * BEAT / 2
            calm = when >= CALM
            if calm and eighth % 2:
                continue
            gain = (0.3 if eighth % 2 else 0.2) * (0.7 if calm else 1.0)
            add(drums, shake(), when + rng.uniform(-0.004, 0.004), gain, 0.22)

    # The tune: celesta an octave up, keys doubling it where it was written.
    for bar, chorus_bar in enumerate(SONG):
        for step, length, note in MELODY[chorus_bar]:
            when = bar * BAR + step * STEP
            seconds = length * STEP
            calm = when >= CALM
            add(lead, celesta(note + 12, seconds + 0.7), when, 0.55 if not calm else 0.42, 0.1)
            add(lead, keys(note, seconds + 0.25, decay=3.4), when, 0.26 if not calm else 0.2, -0.12)

    # A short room, to put the instruments in one place.
    tail = times(1.2)
    impulse = hp(noise(len(tail)), 500) * np.exp(-tail * 5.5)
    impulse /= np.sqrt(np.sum(impulse**2))
    wet = signal.fftconvolve(hp(lead * 0.7 + comp * 0.5 + pad * 0.3, 300), impulse[:, None], axes=0)[:N]

    duck = np.ones(N)
    for when in kick_times:
        begin = int(when * SR)
        end = min(N, begin + int(BEAT * SR))
        curve = 1 - 0.4 * np.exp(-np.arange(end - begin) / SR * 14)
        duck[begin:end] = np.minimum(duck[begin:end], curve)
    pump = signal.sosfilt(signal.butter(1, 180, "lowpass", fs=SR, output="sos"), duck)[:, None]

    pad = hp(lp(pad, 2600), 180)
    comp = hp(comp, 160)
    drums = shelve_lows(drums, 110, 0.5)
    low = shelve_lows(low, 90, 0.35)

    music = drums * 0.9 + low * pump * 0.62 + comp * pump * 0.9 + pad * pump * 0.5 + lead * 1.2 + wet * 0.22

    # It opens on a shake, and the last chord rings out under a long one.
    add(music, jingle_roll(0.5), 0.0, 0.5)
    add(music, jingle_roll(1.4), FINAL * BAR, 0.45)

    # Nothing may still be sounding at the cut back to frame 0, or the loop clicks.
    time_axis = np.arange(N) / SR
    music *= np.interp(time_axis, [0, TOTAL - 1.1, TOTAL - 0.04, TOTAL], [1, 1, 0, 0])[:, None]
    return music


# --- effects -----------------------------------------------------------------


def whoosh(seconds=0.34, low=500, high=6500):
    n = int(seconds * SR)
    t = np.arange(n) / n
    env = np.sin(np.pi * t) ** 1.6
    mix = bp(noise(n), low, high) * t + lp(noise(n), low * 1.6) * (1 - t)
    return fade_edges(mix * env * 0.55)


def thud(pitch=70, seconds=0.28, gain=1.0):
    t = times(seconds)
    freq = pitch + 90 * np.exp(-t * 34)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 15)
    crack = bp(noise(len(t)), 500, 3400) * np.exp(-t * 95) * 0.5
    return fade_edges(np.tanh((body + crack) * 1.4) * gain)


def pop(pitch=880, seconds=0.09):
    t = times(seconds)
    freq = pitch * (1 + 1.3 * np.exp(-t * 90))
    return fade_edges(np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 46) * 0.6)


def tick(pitch=1900):
    t = times(0.028)
    tone = np.sin(2 * np.pi * pitch * t) * np.exp(-t * 300)
    snap = bp(noise(len(t)), 1400, 6500) * np.exp(-t * 420) * 0.7
    return fade_edges(tone * 0.7 + snap, ms=1)


def flap():
    t = times(0.022)
    return fade_edges(bp(noise(len(t)), 1800, 7000) * np.exp(-t * 340) * 0.7, ms=1)


def coin(pitch):
    t = times(0.5)
    tone = (
        np.sin(2 * np.pi * pitch * t)
        + 0.6 * np.sin(2 * np.pi * pitch * 1.5 * t + 0.4) * (t > 0.055)
        + 0.25 * np.sin(2 * np.pi * pitch * 3 * t) * np.exp(-t * 14)
    )
    return fade_edges(tone * np.exp(-t * 9) * 0.34)


def shimmer(seconds=1.6):
    t = times(seconds)
    out = np.zeros(len(t))
    for note in (79, 83, 86, 91, 95):
        out += np.sin(2 * np.pi * midi(note) * t + rng.random() * 6) * (0.7 + 0.3 * np.sin(2 * np.pi * rng.uniform(3, 7) * t))
    env = np.minimum(1, t / (seconds * 0.45)) ** 2 * np.exp(-np.maximum(t - seconds * 0.45, 0) * 3.4)
    return fade_edges(out * env * 0.09)


def bezier_ease(x1, y1, x2, y2):
    """Remotion's Easing.bezier, so the ticks match the drawn wheel exactly."""

    def curve(u, a, b):
        return 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u**2 * b + u**3

    def ease(x):
        lo, hi = 0.0, 1.0
        for _ in range(40):
            mid = (lo + hi) / 2
            if curve(mid, x1, x2) < x:
                lo = mid
            else:
                hi = mid
        return curve((lo + hi) / 2, y1, y2)

    return ease


def wheel_ticks():
    """One tick per slice boundary passing the pointer, from Spin.jsx's curve."""
    wheel = TIMELINE["wheel"]
    labels = [s["label"] for s in WHEEL["slices"]]
    index = labels.index(wheel["winner"]) if wheel["winner"] in labels else 0
    count = len(labels)
    turn_slices = wheel["turns"] * count - (index + 0.5 + wheel["offset"])
    ease = bezier_ease(*wheel["bezier"])
    start = SCENE["spin"]["start"]
    land = cue("wheelLand")
    crossings = []
    last = 0
    for sub in range(int((land - start) * 40) + 1):
        frame = start + sub / 40
        whole = int(turn_slices * ease((frame - start) / (land - start)))
        if whole != last:
            crossings.append(frame)
            last = whole
    return crossings


def day_changes():
    """The frames the hook's calendar turns a page, from Hook.jsx's dayAt()."""
    start, land = cue("flipFrom"), cue("flipLand")
    changes = []
    last = 1
    for sub in range(int((land - start) * 8) + 1):
        frame = start + sub / 8
        p = min(1.0, max(0.0, (frame - start) / (land - start)))
        day = 1 + math.floor(30 * (1 - (1 - p) ** 3) + 1e-9)
        if day != last:
            changes.append(frame)
            last = day
    return changes


def win_chime(sfx, when, gain=1.0):
    add(sfx, thud(62, 0.34), when, 0.5 * gain)
    for i, note in enumerate((79, 83, 86, 91)):
        add(sfx, bell(note, 1.0), when + i * STEP * 0.6, (0.18 + 0.03 * i) * gain, -0.2 + 0.13 * i)
    add(sfx, jingle_roll(0.8), when, 0.42 * gain)


def build_sfx():
    sfx = bus()

    for scene in TIMELINE["scenes"][1:]:
        add(sfx, whoosh(0.3), at(scene["start"]) - 0.17, 0.28)

    # The hook: a flap per page, fewer when they come too fast to be pages.
    last = -1.0
    for frame in day_changes():
        when = at(frame)
        if when - last < 0.03:
            continue
        last = when
        add(sfx, flap(), when, 0.34, rng.uniform(-0.15, 0.15))
    win_chime(sfx, at(cue("flipLand")), 0.9)
    for i in range(6):
        add(sfx, pop(660 * 2 ** (i / 7)), at(cue("gifts") + i * 3), 0.24, -0.5 + 0.2 * i)

    # The calendar: a soft card-flick per door, across the grid left to right.
    first, last_door = cue("doorsFrom"), cue("doorsTo")
    for day in range(1, 32):
        frame = first + (day - 1) / 30 * (last_door - first)
        column = (day + 0) % 7
        add(sfx, flap(), at(frame), 0.2, -0.45 + 0.15 * column)
    add(sfx, shimmer(1.3), at(cue("everyDay")) - 0.15, 0.55)

    # The reveal: the lid blows off, the handle lands.
    lid = at(cue("lidPop"))
    add(sfx, thud(84, 0.22), lid, 0.4)
    add(sfx, pop(720, 0.12), lid, 0.32)
    add(sfx, shimmer(1.4), lid, 0.6)
    add(sfx, jingle_roll(0.6), lid, 0.3)
    add(sfx, pop(1180), at(cue("handle")), 0.3)
    add(sfx, bell(91, 0.8), at(cue("handle")), 0.12)

    # The wheel. Ticks closer than 30 ms are dropped: a buzz reads as a fault.
    last = -1.0
    for frame in wheel_ticks():
        when = at(frame)
        if when - last < 0.03:
            continue
        gap = when - last if last >= 0 else 0.03
        last = when
        slow = float(np.clip((gap - 0.03) / 0.3, 0, 1))
        add(sfx, tick(1750 + 500 * rng.random()), when, 0.2 + 0.32 * slow, 0.05)
    win_chime(sfx, at(cue("wheelLand")))

    # The discount: the tag drops in and swings; the till answers.
    tag = at(cue("tagSwing"))
    add(sfx, whoosh(0.24, 700, 6000), tag - 0.06, 0.26)
    add(sfx, coin(midi(88)), tag + 0.2, 0.3, -0.1)
    add(sfx, coin(midi(93)), tag + 0.27, 0.26, 0.1)

    # The ask. Kept low: the brand name and the stores are spoken over these.
    icon = at(cue("ctaIcon"))
    add(sfx, shimmer(1.5), icon - 0.3, 0.45)
    add(sfx, bell(91, 1.3), icon, 0.12)
    add(sfx, bell(86, 0.9), at(cue("badgeApple")), 0.13)
    add(sfx, bell(91, 0.9), at(cue("badgeGoogle")), 0.13)
    merry = at(cue("merry"))
    for i, note in enumerate((79, 83, 86, 91)):
        add(sfx, bell(note, 1.4), merry + i * 0.05, 0.11, -0.3 + 0.2 * i)
    return sfx


def main():
    music = build_music()
    sfx = build_sfx()
    voice, rate = sf.read(OUT / "vo.wav", always_2d=True)
    if rate != SR:
        raise SystemExit(f"vo.wav is {rate} Hz, expected {SR}")
    voice = voice[:N, 0]
    if len(voice) < N:
        voice = np.pad(voice, (0, N - len(voice)))

    # Music ducks under the voice with a fast attack and a slow recovery, so it
    # comes back between lines rather than pumping inside them.
    level = signal.fftconvolve(np.abs(voice), np.ones(int(0.04 * SR)) / int(0.04 * SR), mode="same")
    speaking = (level > 0.015).astype(float)
    attack = np.exp(-1 / (0.025 * SR))
    release = np.exp(-1 / (0.28 * SR))
    gate = np.zeros(N)
    state = 0.0
    for i in range(N):
        coef = attack if speaking[i] > state else release
        state = coef * state + (1 - coef) * speaking[i]
        gate[i] = state
    ducked = 1 - 0.66 * gate

    music_bus = music * ducked[:, None] * 0.52
    voice_bus = stereo(voice) * 0.9
    sfx_bus = sfx * 0.85

    def finish(x):
        return np.tanh(x * 1.05) * 0.94

    sf.write(OUT / "music.wav", finish(music * 0.52), SR, subtype="PCM_16")
    sf.write(OUT / "sfx.wav", finish(sfx_bus), SR, subtype="PCM_16")
    sf.write(OUT / "mix_raw.wav", finish(music_bus + voice_bus + sfx_bus), SR, subtype="PCM_24")
    sf.write(OUT / "nomusic_raw.wav", finish(voice_bus + sfx_bus), SR, subtype="PCM_24")

    print(f"wheel ticks: {len(wheel_ticks())}, calendar pages: {len(day_changes())}")
    for name, signal_ in (("music", music_bus), ("voice", voice_bus), ("sfx", sfx_bus)):
        rms = np.sqrt(np.mean(signal_**2)) + 1e-9
        print(f"{name:6s} peak {np.max(np.abs(signal_)):.2f}  rms {20 * np.log10(rms):6.1f} dBFS")


if __name__ == "__main__":
    main()
