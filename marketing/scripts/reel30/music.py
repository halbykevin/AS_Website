"""The reel's soundtrack: an original track and its sound effects, from code.

Nothing here is sampled or licensed, so the reel can't catch a Content ID claim
and the audio belongs to AS outright. The grid is exact: 120 BPM at 30 fps makes
one beat 15 frames, so every scene cut in timeline.json lands on a beat.

Effects read the same timeline and words.json the picture does. The wheel's ticks
are computed from the same curve the wheel is drawn with, one per slice boundary
that passes the pointer.

    .venv/Scripts/python.exe -I scripts/reel30/music.py

Writes public/reel30/{music,sfx,mix_raw,nomusic_raw}.wav. loudnorm comes after,
in build.mjs.
"""

import json
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/reel30"
TIMELINE = json.loads((ROOT / "src/reels/app30/timeline.json").read_text(encoding="utf8"))
WORDS = json.loads((ROOT / "src/reels/app30/words.json").read_text(encoding="utf8"))
SPIN = json.loads((ROOT / "src/data/spin.json").read_text(encoding="utf8"))

SR = 44100
FPS = TIMELINE["fps"]
BEAT = 60 / TIMELINE["bpm"]
BAR = BEAT * 4
STEP = BEAT / 4
TOTAL = TIMELINE["total"] / FPS
N = int(round(TOTAL * SR))
CUES = TIMELINE["cues"]

rng = np.random.default_rng(2008)


def midi(note):
    return 440.0 * 2 ** ((note - 69) / 12)


def at(frame):
    return frame / FPS


def word(line, index):
    return WORDS[line][index]["f"]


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
    """Take `amount` of the signal below `cut` away, leaving everything above it."""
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


# --- drums -----------------------------------------------------------------


def kick():
    t = times(0.36)
    freq = 50 + 125 * np.exp(-t * 36) + 60 * np.exp(-t * 170)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 9)
    click = bp(noise(len(t)), 1200, 6000) * np.exp(-t * 300) * 0.55
    knock = np.sin(2 * np.pi * 210 * t) * np.exp(-t * 42) * 0.5
    return fade_edges(np.tanh((body + click + knock) * 1.5))


def clap():
    t = times(0.2)
    source = bp(noise(len(t)), 900, 4200)
    env = np.exp(-t * 26)
    for delay in (0.011, 0.022):
        env = env + 0.75 * np.exp(-np.maximum(t - delay, 0) * 95) * (t >= delay)
    return fade_edges(source * env * 0.55)


def hat(length=0.045):
    t = times(length + 0.02)
    return fade_edges(hp(noise(len(t)), 7500) * np.exp(-t / (length / 3.2)) * 0.5)


# --- synths ----------------------------------------------------------------


def saw(freq, t, phase=0.0):
    return 2 * ((freq * t + phase) % 1.0) - 1


def supersaw(note, seconds, spread=0.0065):
    t = times(seconds)
    freq = midi(note)
    left = np.zeros(len(t))
    right = np.zeros(len(t))
    for k, detune in enumerate((-1.0, -0.55, -0.2, 0.2, 0.55, 1.0)):
        voice = saw(freq * (1 + detune * spread), t, rng.random())
        pan = detune * 0.75
        left += voice * np.cos((pan + 1) * np.pi / 4)
        right += voice * np.sin((pan + 1) * np.pi / 4)
    return np.stack([left, right], axis=1) / 3.2


def pluck(note):
    t = times(0.62)
    freq = midi(note)
    tone = (
        np.sin(2 * np.pi * freq * t)
        + 0.5 * np.sin(2 * np.pi * freq * 2 * t) * np.exp(-t * 9)
        + 0.28 * saw(freq * 1.002, t) * np.exp(-t * 16)
    )
    return fade_edges(lp(tone * np.exp(-t * 6.5), 6500) * 0.5)


def bass(note, seconds):
    t = times(seconds)
    freq = midi(note)
    fundamental = np.sin(2 * np.pi * freq * t)
    # Phone speakers can't reproduce the fundamental. The harmonics are what
    # lets a viewer hear the bass line at all.
    body = np.tanh((fundamental + 0.9 * saw(freq, t)) * 2.4)
    env = np.minimum(1, t / 0.006) * np.exp(-t * 2.2)
    return fade_edges(lp(body * env, 1600), ms=7)


def bell(note, length=0.9, gain=1.0):
    t = times(length)
    freq = midi(note)
    tone = (
        np.sin(2 * np.pi * freq * t)
        + 0.45 * np.sin(2 * np.pi * freq * 2.76 * t) * np.exp(-t * 7)
        + 0.2 * np.sin(2 * np.pi * freq * 5.4 * t) * np.exp(-t * 15)
    )
    return fade_edges(tone * np.exp(-t * 5) * gain * 0.5)


# --- the track -------------------------------------------------------------

CHORDS = {
    "F#m": ([54, 57, 61, 66], 42),
    "D": ([54, 57, 62, 66], 38),
    "A": ([52, 57, 61, 64], 45),
    "E": ([52, 56, 59, 64], 40),
}
# Starts on A → E so the first F#m, at the drop, feels like a lift.
BARS = ["A", "E"] + ["F#m", "D", "A", "E"] * 3 + ["A"]

# Bar 0-1 builds under the wheel. Bar 2 is the drop, when the prize lands. The
# groove stops where the closing card cuts in, so the ask is heard over almost
# nothing, and the last chord lands as the voice finishes.
DROP = 2
LAST_GROOVE = next(s for s in TIMELINE["scenes"] if s["id"] == "cta")["start"] / FPS / BAR
FINAL = 14

STAB_STEPS = [0, 3, 6, 10, 12]
PHRASE = [
    (0, 73), (3, 76), (6, 78), (10, 76), (12, 73), (14, 69),
    (16, 78), (19, 76), (22, 74), (26, 73), (28, 69), (30, 71),
    (32, 73), (35, 76), (38, 81), (42, 80), (44, 76), (46, 73),
    (48, 80), (51, 76), (54, 83), (58, 80), (60, 76), (62, 71),
]


def build_music():
    drums = bus()
    low = bus()
    stabs = bus()
    pad = bus()
    lead = bus()

    the_kick, the_clap = kick(), clap()
    kick_times = []

    for bar in range(len(BARS)):
        t0 = bar * BAR
        for beat in range(4):
            position = bar + beat / 4
            when = t0 + beat * BEAT
            if bar == 1:
                # Half-time pulse under the second half of the spin.
                if beat in (0, 2):
                    add(drums, the_kick, when, 0.55)
                    kick_times.append(when)
            elif DROP <= position < LAST_GROOVE:
                add(drums, the_kick, when, 0.95)
                kick_times.append(when)
                if beat in (1, 3):
                    add(drums, the_clap, when, 0.72, -0.04)
            elif LAST_GROOVE <= position < FINAL and beat in (0, 2) and bar >= 13:
                add(drums, the_kick, when, 0.55)
                kick_times.append(when)

        for step in range(16):
            position = bar + step / 16
            when = t0 + step * STEP
            if DROP <= position < LAST_GROOVE:
                if step % 4 == 2:
                    add(drums, hat(0.13), when, 0.4, 0.18)
                elif step % 2 == 1 and bar >= 4:
                    add(drums, hat(0.035), when, 0.22, -0.2)
                elif step % 4 == 0:
                    add(drums, hat(0.035), when, 0.18, 0.1)
            elif bar == 0 and step % 2 == 0:
                add(drums, hat(0.03), when, 0.05 + 0.05 * step / 16, 0.15)

    # Clap roll into the drop: eighths, then sixteenths, then thirty-seconds.
    roll =[(BAR + i * BEAT / 2, 0.14 + 0.012 * i) for i in range(4)]
    roll += [(BAR + BEAT * 2 + i * STEP, 0.2 + 0.03 * i) for i in range(4)]
    roll += [(BAR + BEAT * 3 + i * STEP / 2, 0.3 + 0.03 * i) for i in range(8)]
    for when, gain in roll:
        add(drums, the_clap, when, gain)

    for bar, name in enumerate(BARS):
        notes, root = CHORDS[name]
        t0 = bar * BAR
        hold = BAR * (2.4 if bar == FINAL else 1.04)

        for note in notes:
            add(pad, supersaw(note + 12, hold) * np.linspace(1, 0.82, int(hold * SR))[:, None], t0, 0.42)

        if DROP <= bar < 13:
            # Off-beat bass.
            for step in range(2, 16, 4):
                if t0 + step * STEP < LAST_GROOVE * BAR:
                    add(low, bass(root - 12 if root > 40 else root, STEP * 2.6), t0 + step * STEP, 0.55)
            for step in (0, 7, 10):
                if t0 + step * STEP < LAST_GROOVE * BAR:
                    add(low, bass(root - 12 if root > 40 else root, STEP * 1.2), t0 + step * STEP, 0.34)
            for step in STAB_STEPS:
                when = t0 + step * STEP
                if when >= LAST_GROOVE * BAR:
                    continue
                length = STEP * 1.8
                env = np.exp(-times(length) * 9)[:, None]
                for note in notes:
                    add(stabs, fade_edges(supersaw(note, length) * env), when, 0.34)
        elif bar == 13:
            add(low, bass(root - 12, BAR * 0.9), t0, 0.32)
        elif bar == FINAL:
            add(low, bass(root - 12, BAR), t0, 0.5)
            for note in notes + [notes[0] + 12, notes[1] + 12]:
                add(stabs, fade_edges(supersaw(note, BAR * 1.2) * np.exp(-times(BAR * 1.2) * 2.2)[:, None]), t0, 0.36)

    # The melody joins halfway through and comes back softer under the ask.
    for start_bar, repeats, gain in ((4, 2, 0.5), (8, 2, 0.62), (13, 1, 0.3)):
        for repeat in range(repeats):
            for step, note in PHRASE:
                if repeats == 1 and step >= 16:
                    continue
                when = (start_bar + repeat * 4) * BAR + step * STEP
                if start_bar != 13 and when >= LAST_GROOVE * BAR:
                    continue
                add(lead, pluck(note), when, gain, 0.18 if step % 2 else -0.18)

    # A dotted-eighth echo moves the melody across the beat.
    echo = np.zeros_like(lead)
    delay = int(STEP * 3 * SR)
    for k, gain in enumerate((0.42, 0.24, 0.13), start=1):
        echo[delay * k :] += np.flip(lead[: -delay * k], axis=1) * gain
    lead = lead + echo

    # Pad filter: closed through the build, opening into the drop.
    time_axis = np.arange(N) / SR
    opening = np.interp(time_axis, [0, BAR * 2, BAR * 2 + 0.2, TOTAL], [0.0, 0.85, 0.5, 0.6])
    pad = lp(pad, 650) * (1 - opening[:, None]) + lp(pad, 5200) * opening[:, None]
    pad = hp(pad, 170)

    stabs = hp(lp(stabs, 7000), 170)

    # Sidechain: everything but the drums breathes with the kick.
    duck = np.ones(N)
    for when in kick_times:
        begin = int(when * SR)
        length = int(BEAT * SR)
        end = min(N, begin + length)
        curve = 1 - 0.62 * np.exp(-np.arange(end - begin) / SR * 13)
        duck[begin:end] = np.minimum(duck[begin:end], curve)
    pump = signal.sosfilt(signal.butter(1, 180, "lowpass", fs=SR, output="sos"), duck)[:, None]

    # Balanced for a phone speaker, which is where a reel is heard. It rolls off below
    # about 200 Hz, so the weight has to sit in the mids. The bass is carried by its
    # harmonics and the low end is kept down so loudnorm doesn't spend the level on it.
    drums = shelve_lows(drums, 110, 0.55)
    low = shelve_lows(low, 90, 0.35)
    music = (
        drums * 0.92
        + low * pump * 0.62
        + stabs * pump * 1.15
        + pad * pump * 0.62
        + lead * 1.25
    )

    # Short room reverb on everything above the bass, to glue it together.
    tail = times(1.1)
    impulse = hp(noise(len(tail)), 600) * np.exp(-tail * 6.5)
    impulse /= np.sqrt(np.sum(impulse**2))
    wet = signal.fftconvolve(hp(stabs * 0.5 + pad * 0.3 + lead * 0.6, 300), impulse[:, None], axes=0)[: N]
    music = music + wet * 0.2

    # Riser into the drop, crash on it.
    rise_t = np.arange(int(BAR * SR)) / SR
    ramp = (rise_t / rise_t[-1]) ** 2.6
    sweep = bp(noise(len(rise_t)), 900, 9000)
    add(music, sweep * ramp, BAR, 0.16, 0.0)

    for when, gain in ((DROP * BAR, 0.3), (LAST_GROOVE * BAR, 0.13), (FINAL * BAR, 0.2)):
        length = times(2.0)
        crash = hp(noise(len(length)), 3500) * np.exp(-length * 2.6)
        add(music, fade_edges(crash), when, gain)

    # The last chord rings out. Nothing may still be sounding at the cut back
    # to frame 0, or the loop clicks.
    music *= np.interp(time_axis, [0, TOTAL - 1.0, TOTAL - 0.04, TOTAL], [1, 1, 0, 0])[:, None]
    return music


# --- effects ---------------------------------------------------------------


def whoosh(seconds=0.34, low=500, high=6500):
    n = int(seconds * SR)
    t = np.arange(n) / n
    env = np.sin(np.pi * t) ** 1.6
    wide = bp(noise(n), low, high)
    dark = lp(noise(n), low * 1.6)
    mix = wide * t + dark * (1 - t)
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


def key():
    t = times(0.03)
    return fade_edges(bp(noise(len(t)), 1500, 5200) * np.exp(-t * 320) * 0.5, ms=1)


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
    for note in (81, 85, 88, 93, 97):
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
    wheel = TIMELINE["wheel"]
    labels = [s["label"] for s in SPIN["slices"]]
    index = labels.index(wheel["winner"])
    count = len(labels)
    turn_slices = wheel["turns"] * count - (index + 0.5 + wheel["offset"])
    ease = bezier_ease(*wheel["bezier"])
    land = wheel["land"]

    crossings = []
    last = 0
    for sub in range(land * 40 + 1):
        frame = sub / 40
        slices = turn_slices * ease(frame / land)
        whole = int(slices)
        if whole != last:
            crossings.append(frame)
            last = whole
    return crossings


def build_sfx():
    sfx = bus()

    # Every wipe gets a whoosh that peaks on the cut.
    for scene in TIMELINE["scenes"][1:]:
        add(sfx, whoosh(0.3), at(scene["start"]) - 0.17, 0.3)

    # The wheel. Ticks closer together than 30 ms are dropped, since a buzz
    # reads as a fault rather than as speed.
    last = -1.0
    for frame in wheel_ticks():
        when = at(frame)
        if when - last < 0.03:
            continue
        gap = when - last if last >= 0 else 0.03
        last = when
        slow = float(np.clip((gap - 0.03) / 0.3, 0, 1))
        add(sfx, tick(1750 + 500 * rng.random()), when, 0.2 + 0.32 * slow, 0.05)

    land = TIMELINE["wheel"]["land"]
    add(sfx, thud(62, 0.34), at(land), 0.5)
    for i, note in enumerate((69, 73, 76, 81, 85)):
        add(sfx, bell(note, 1.0), at(land) + i * STEP * 0.7, 0.2 + 0.03 * i, -0.2 + 0.1 * i)

    # On the spot: the ticket lands, the stamp hits.
    add(sfx, thud(58, 0.3), at(CUES["spotTicket"]), 0.52)
    add(sfx, thud(92, 0.16), at(CUES["spotStamp"]), 0.45)
    add(sfx, pop(1320), at(CUES["spotStamp"]) + 0.03, 0.34)

    # Dealer: a slide and a price-tag hit per product.
    for i, frame in enumerate(CUES["dealerCards"]):
        add(sfx, whoosh(0.18, 900, 7000), at(frame) - 0.08, 0.2, 0.2)
        add(sfx, thud(84, 0.14), at(frame + 9), 0.28)
        add(sfx, bell(81 + i * 2, 0.5), at(frame + 9), 0.14)

    # Daily: the departure-board flaps run down and lock.
    begin, end = CUES["dailyRoll"]
    for k, frame in enumerate(np.arange(begin, end, 1.5)):
        density = 1 - (frame - begin) / (end - begin)
        if rng.random() < 0.3 + 0.7 * density:
            add(sfx, flap(), at(frame), 0.3, rng.uniform(-0.3, 0.3))
    add(sfx, pop(1100), at(end), 0.3)

    # Wallet: coins climb a scale as the balance fills.
    for i, frame in enumerate(CUES["walletCoins"]):
        add(sfx, coin(midi(84 + (0, 2, 4, 7, 9, 12)[i % 6])), at(frame), 0.3, -0.25 + 0.1 * i)

    # Retail: the long pull back to the phone.
    begin, end = CUES["retailZoom"]
    add(sfx, whoosh(at(end - begin), 300, 3800), at(begin), 0.3)
    add(sfx, thud(70, 0.2), at(end), 0.3)
    add(sfx, pop(990), at(CUES["retailChip"]), 0.3)

    # Agent: typing, send, answer.
    begin, end = CUES["agentTyping"]
    for frame in np.arange(begin, end, 2.5):
        add(sfx, key(), at(frame + rng.uniform(-0.6, 0.6)), 0.34, 0.1)
    add(sfx, whoosh(0.16, 1400, 7000), at(CUES["agentSend"]) - 0.04, 0.2)
    add(sfx, pop(780), at(CUES["agentReply"]), 0.34)
    for frame in CUES["agentTiles"]:
        add(sfx, pop(1040), at(frame), 0.3, 0.15)

    # Delivery: a pin per city, rising, then a settle under the headline.
    for i, frame in enumerate(CUES["deliveryPins"]):
        add(sfx, pop(620 + 62 * i, 0.11), at(frame), 0.3, -0.25 + 0.5 * i / max(1, len(CUES["deliveryPins"]) - 1))

    # Events: tickets slap down.
    for frame in CUES["eventCards"]:
        add(sfx, thud(96, 0.14), at(frame), 0.4)
        add(sfx, whoosh(0.12, 1200, 7000), at(frame) - 0.08, 0.14)

    # The ask.
    # Kept low: the brand name is spoken over these.
    add(sfx, shimmer(1.5), at(CUES["ctaIcon"]) - 0.3, 0.5)
    add(sfx, bell(81, 1.4), at(CUES["ctaIcon"]), 0.13)
    add(sfx, bell(88, 1.2), at(CUES["ctaIcon"]) + 0.09, 0.08)
    add(sfx, bell(85, 0.9), at(word("cta", 7)), 0.16)
    add(sfx, bell(88, 0.9), at(word("cta", 10)), 0.16)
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
    # About -10 dB. At -7 dB, Whisper reading the full mix lost "at" and "-ed".
    ducked = 1 - 0.68 * gate

    music_bus = music * ducked[:, None] * 0.52
    voice_bus = stereo(voice) * 0.9
    sfx_bus = sfx * 0.85

    def finish(x):
        # A soft ceiling so loudnorm has headroom to work with.
        return np.tanh(x * 1.05) * 0.94

    sf.write(OUT / "music.wav", finish(music * 0.52), SR, subtype="PCM_16")
    sf.write(OUT / "sfx.wav", finish(sfx_bus), SR, subtype="PCM_16")
    sf.write(OUT / "mix_raw.wav", finish(music_bus + voice_bus + sfx_bus), SR, subtype="PCM_24")
    sf.write(OUT / "nomusic_raw.wav", finish(voice_bus + sfx_bus), SR, subtype="PCM_24")

    print(f"ticks: {len(wheel_ticks())}")
    for name, signal_ in (("music", music_bus), ("voice", voice_bus), ("sfx", sfx_bus)):
        rms = np.sqrt(np.mean(signal_**2)) + 1e-9
        print(f"{name:6s} peak {np.max(np.abs(signal_)):.2f}  rms {20 * np.log10(rms):6.1f} dBFS")


if __name__ == "__main__":
    main()
