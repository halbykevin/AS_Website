"""The hosting reel's soundtrack: an original track and its effects, made by code.

No recording, sample or loop of anyone else's is in it, so there is nothing to
license and nothing for Content ID to match. 120 BPM at 30 fps, so a beat is
exactly 15 frames and every scene cut in timeline.json lands on one.

The arrangement follows the reel:

  hook      a muted bass pulse in A, a hit on each cut ("A concert." / "A gaming
            tournament." / "A big game."), a riser under "Anything you want."
  drop      on the cut to "Now, AS Company hosts your event": four to the floor,
            claps, hats, a pumping bass and pads over Am - F - C - G
  rest      "You bring the show." breaks down to a heartbeat and a crowd; "We
            handle the rest." builds back up
  cta       the groove returns for the ask and resolves on the last chord

Effects read the same timeline and words.json the picture does, so a moment
pinned to a word moves when the voice does: the hall's seats are one rising note
per row from the same cues the HyperFrames clip uses, and the door's count ticks
from the same curve Door.jsx draws.

    .venv/Scripts/python.exe -I scripts/host/music.py

Writes public/host/{music,sfx,mix_raw,nomusic_raw}.wav. loudnorm comes after, in
build.mjs.
"""

import json
import math
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parents[2]
REEL = ROOT / "src/reels/host"
TIMELINE = json.loads((REEL / "timeline.json").read_text(encoding="utf8"))
WORDS = json.loads((REEL / "words.json").read_text(encoding="utf8"))
HALL = json.loads((ROOT / "src/data/host.json").read_text(encoding="utf8"))["hall"]
OUT = ROOT / TIMELINE["audio"]

SR = 44100
FPS = TIMELINE["fps"]
BEAT = 60 / TIMELINE["bpm"]
BAR = BEAT * 4
STEP = BEAT / 4
TOTAL = TIMELINE["total"] / FPS
N = int(round(TOTAL * SR))
SCENE = {s["id"]: s for s in TIMELINE["scenes"]}

rng = np.random.default_rng(2027)


def cue(name):
    """A cue is a frame, or "the frame this word is spoken, plus offset" (kit.jsx)."""
    value = TIMELINE["cues"][name]
    if isinstance(value, (int, float)):
        return value
    # Math.round, as the picture does: Python's round() goes to even on .5.
    return math.floor(WORDS[value["line"]][value["word"]]["f"] + value.get("offset", 0) + 0.5)


def at(frame):
    return frame / FPS


def scene_at(name):
    return at(SCENE[name]["start"])


def midi(note):
    return 440.0 * 2 ** ((note - 69) / 12)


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


def saw(freq, t, phase=0.0):
    return 2 * ((freq * t + phase) % 1.0) - 1


# --- drums -------------------------------------------------------------------


def kick(punch=1.0):
    t = times(0.36)
    freq = 48 + 125 * np.exp(-t * 30) + 60 * np.exp(-t * 150)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 9)
    click = bp(noise(len(t)), 1500, 6000) * np.exp(-t * 300) * 0.45 * punch
    knock = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 38) * 0.4
    return fade_edges(np.tanh((body + click + knock) * 1.5))


def clap():
    t = times(0.22)
    source = bp(noise(len(t)), 900, 5200)
    env = np.exp(-t * 24)
    for delay in (0.010, 0.021, 0.031):
        env = env + 0.7 * np.exp(-np.maximum(t - delay, 0) * 90) * (t >= delay)
    return fade_edges(source * env * 0.45)


def hat(length=0.045, bright=8000):
    t = times(length)
    return fade_edges(hp(noise(len(t)), bright, 3) * np.exp(-t * (90 if length < 0.1 else 18)) * 0.35)


def snare():
    t = times(0.2)
    tone = np.sin(2 * np.pi * 210 * t) * np.exp(-t * 30) * 0.5
    rattle = bp(noise(len(t)), 1800, 7500) * np.exp(-t * 20) * 0.6
    return fade_edges(tone + rattle)


def crash(seconds=1.8):
    t = times(seconds)
    shimmer = hp(noise(len(t)), 5000, 2) * np.exp(-t * 2.4)
    body = bp(noise(len(t)), 2500, 9000) * np.exp(-t * 5) * 0.6
    return fade_edges((shimmer + body) * 0.3, ms=2)


def boom(seconds=1.2):
    """A sub drop: the low end of an impact, felt more than heard."""
    t = times(seconds)
    freq = 38 + 70 * np.exp(-t * 6)
    return fade_edges(np.tanh(np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 3.2) * 1.6) * 0.8)


def impact(target, when, gain=1.0):
    add(target, boom(), when, 0.55 * gain)
    add(target, kick(), when, 0.6 * gain)
    add(target, crash(), when, 0.5 * gain, 0.15)
    add(target, crash(1.4), when + 0.01, 0.35 * gain, -0.15)


# --- tuned -------------------------------------------------------------------


def bass_note(note, seconds, cutoff=900):
    t = times(seconds)
    freq = midi(note)
    body = np.tanh((np.sin(2 * np.pi * freq * t) + 0.9 * saw(freq, t)) * 2.0)
    env = np.minimum(1, t / 0.004) * np.exp(-t * 5.5)
    return fade_edges(lp(body * env, cutoff), ms=6)


def supersaw(notes, seconds, spread=0.009, attack=0.05):
    t = times(seconds)
    left = np.zeros(len(t))
    right = np.zeros(len(t))
    for note in notes:
        freq = midi(note)
        for detune in (-1.0, -0.5, 0.0, 0.5, 1.0):
            voice = saw(freq * (1 + detune * spread), t, rng.random())
            pan = detune * 0.8
            left += voice * np.cos((pan + 1) * np.pi / 4)
            right += voice * np.sin((pan + 1) * np.pi / 4)
    env = (np.minimum(1, t / attack) * np.minimum(1, (seconds - t) / 0.08))[:, None]
    return np.stack([left, right], axis=1) / (5 * len(notes)) * env


def pluck(note, seconds=0.35, bright=1.0):
    t = times(seconds)
    freq = midi(note)
    tone = saw(freq, t) * 0.6 + np.sin(2 * np.pi * freq * t)
    env = np.minimum(1, t / 0.002) * np.exp(-t * 14)
    # A filter closing as the note dies is what makes a saw a pluck. Crossfading
    # a bright copy into a dark one does that without a time-varying filter.
    closing = np.exp(-t * 18)
    out = lp(tone, 1500 + 5000 * bright) * closing + lp(tone, 1100) * (1 - closing)
    return fade_edges(out * env * 0.5)


def bell(note, length=0.9, gain=1.0):
    t = times(length)
    freq = midi(note)
    tone = (
        np.sin(2 * np.pi * freq * t)
        + 0.45 * np.sin(2 * np.pi * freq * 2.76 * t) * np.exp(-t * 7)
        + 0.2 * np.sin(2 * np.pi * freq * 5.4 * t) * np.exp(-t * 15)
    )
    return fade_edges(tone * np.exp(-t * 5) * gain * 0.5)


# --- the song ----------------------------------------------------------------

# Am - F - C - G, one chord a bar from the drop: (pad notes, bass root).
CHORDS = [
    ([57, 60, 64, 69], 45),  # Am
    ([57, 60, 65, 69], 41),  # F
    ([55, 60, 64, 67], 48),  # C
    ([55, 59, 62, 67], 43),  # G
]
DROP = scene_at("host")
BREAK = scene_at("rest")
BUILD = at(cue("chips")) + 0.15
REDROP = scene_at("cta")
END = TOTAL - 1.0


def chord_at(t):
    if t < DROP:
        return CHORDS[0]
    return CHORDS[int((t - DROP + 1e-6) // BAR) % len(CHORDS)]


def build_music():
    drums = bus()
    low = bus()
    pad = bus()
    keys = bus()
    fx = bus()
    the_kick, the_clap, the_snare = kick(), clap(), snare()
    kick_times = []

    beats = int(TOTAL / BEAT) + 1
    for b in range(beats):
        t = b * BEAT
        if t >= END:
            break
        notes, root = chord_at(t)
        in_break = BREAK <= t < REDROP
        hook = t < DROP

        # Kick: four to the floor once the drop lands; a heartbeat in the break.
        if not hook and not in_break:
            add(drums, the_kick, t, 0.9)
            kick_times.append(t)
        elif in_break and (b % 4 == 0 or t >= BUILD):
            add(drums, the_kick, t, 0.7 if t < BUILD else 0.8)
            kick_times.append(t)

        # Claps on 2 and 4.
        if not hook and not in_break and b % 2 == 1:
            add(drums, the_clap, t, 0.55, -0.05)

        # Hats: closed sixteenths, an open one on every off-beat.
        for s in range(4):
            ts = t + s * STEP
            if hook:
                if s % 2 == 0:
                    add(drums, hat(), ts, 0.22 if s else 0.3, 0.25)
            elif not in_break:
                add(drums, hat(), ts, (0.32 if s == 2 else 0.16) * (1 + 0.1 * rng.random()), 0.25)
        if not hook and not in_break:
            add(drums, hat(0.22, 6500), t + BEAT / 2, 0.22, -0.2)

        # Bass: driving eighths on the root, the filter opening through the hook.
        for e in range(2):
            te = t + e * BEAT / 2
            if in_break and te < BUILD:
                continue
            cutoff = 380 + 1400 * min(1, te / DROP) if hook else 1100
            octave = 12 if (not hook and e == 1) else 0
            add(low, bass_note(root + octave, BEAT * 0.48, cutoff), te, 0.55 if not hook else 0.45)

    # Pads hold the chord under everything after the drop, thinner in the break.
    bar = 0
    while DROP + bar * BAR < END:
        t0 = DROP + bar * BAR
        notes, _ = chord_at(t0 + 0.01)
        length = min(BAR, END - t0)
        quiet = BREAK <= t0 < REDROP
        add(pad, supersaw([n + 12 for n in notes], length + 0.1), t0, 0.32 if quiet else 0.42)
        bar += 1

    # Plucks: the chord arpeggiated in sixteenths, up two octaves. Sparkle, not tune.
    t = DROP
    k = 0
    while t < END:
        if not (BREAK <= t < BUILD):
            notes, _ = chord_at(t)
            pattern = [0, 2, 1, 3, 2, 1, 3, 2]
            note = notes[pattern[k % len(pattern)]] + 12
            add(keys, pluck(note, 0.3, 0.8 + 0.2 * (k % 4 == 0)), t, 0.22, -0.3 + 0.6 * ((k % 4) / 3))
        t += STEP
        k += 1

    # The hook's riser into the drop, and the build back out of the break.
    for start, end in ((at(cue("flashFrom")), DROP), (BUILD, REDROP)):
        length = end - start
        tt = times(length)
        rise = tt / length
        # Noise that brightens (a dark and a bright band, crossfaded) under a
        # tone gliding up two octaves.
        air = bp(noise(len(tt)), 300, 1500) * (1 - rise) + hp(noise(len(tt)), 4000) * rise
        glide = np.sin(2 * np.pi * np.cumsum(220 * 4**rise) / SR) * 0.12
        add(fx, fade_edges((air * 0.6 + glide) * rise**1.6), start, 0.5)
        # A snare roll that doubles its speed halfway.
        tr = start
        while tr < end - 0.02:
            pace = BEAT / 2 if tr < start + length / 2 else STEP
            add(drums, the_snare, tr, 0.12 + 0.3 * ((tr - start) / length), 0.05)
            tr += pace

    # The drop and the re-drop land on impacts.
    impact(fx, DROP, 1.0)
    impact(fx, REDROP, 0.75)

    # The last chord rings out over the closing card.
    notes, root = CHORDS[0]
    last = DROP + math.floor((END - DROP) / BAR) * BAR
    add(pad, supersaw([n + 12 for n in notes], TOTAL - last), last, 0.3)

    # Sidechain: everything melodic ducks under the kick, which is the pump.
    duck = np.ones(N)
    for when in kick_times:
        begin = int(when * SR)
        end = min(N, begin + int(BEAT * SR))
        curve = 1 - 0.55 * np.exp(-np.arange(end - begin) / SR * 11)
        duck[begin:end] = np.minimum(duck[begin:end], curve)
    pump = signal.sosfilt(signal.butter(1, 150, "lowpass", fs=SR, output="sos"), duck)[:, None]

    pad = hp(lp(pad, 5200), 220)
    keys = hp(keys, 300)

    tail = times(1.0)
    impulse = hp(noise(len(tail)), 600) * np.exp(-tail * 6.5)
    impulse /= np.sqrt(np.sum(impulse**2))
    wet = signal.fftconvolve(keys * 0.8 + pad * 0.2, impulse[:, None], axes=0)[:N]

    music = drums * 0.85 + low * pump * 0.7 + pad * pump * 0.55 + keys * pump * 0.9 + wet * 0.25 + fx * 0.8

    # Nothing may still be sounding at the cut back to frame 0, or the loop clicks.
    time_axis = np.arange(N) / SR
    music *= np.interp(time_axis, [0, TOTAL - 0.9, TOTAL - 0.04, TOTAL], [1, 1, 0, 0])[:, None]
    return music


# --- effects -----------------------------------------------------------------


def whoosh(seconds=0.32, low=500, high=7000):
    n = int(seconds * SR)
    t = np.arange(n) / n
    env = np.sin(np.pi * t) ** 1.6
    mix = bp(noise(n), low, high) * t + lp(noise(n), low * 1.6) * (1 - t)
    return fade_edges(mix * env * 0.55)


def thud(pitch=70, seconds=0.28):
    t = times(seconds)
    freq = pitch + 90 * np.exp(-t * 34)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 15)
    crack = bp(noise(len(t)), 500, 3400) * np.exp(-t * 95) * 0.5
    return fade_edges(np.tanh((body + crack) * 1.4))


def pop(pitch=880, seconds=0.09):
    t = times(seconds)
    freq = pitch * (1 + 1.3 * np.exp(-t * 90))
    return fade_edges(np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 46) * 0.6)


def tick(pitch=1900):
    t = times(0.028)
    tone = np.sin(2 * np.pi * pitch * t) * np.exp(-t * 300)
    snap = bp(noise(len(t)), 1400, 6500) * np.exp(-t * 420) * 0.7
    return fade_edges(tone * 0.7 + snap, ms=1)


def zap():
    """A camera flash: a bright click and a short falling whine."""
    t = times(0.16)
    freq = 5200 * np.exp(-t * 18) + 900
    whine = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 26) * 0.35
    click = hp(noise(len(t)), 3000) * np.exp(-t * 260)
    return fade_edges(whine + click * 0.8)


def shimmer(seconds=1.4):
    t = times(seconds)
    out = np.zeros(len(t))
    for note in (81, 84, 88, 93, 96):
        out += np.sin(2 * np.pi * midi(note) * t + rng.random() * 6) * (0.7 + 0.3 * np.sin(2 * np.pi * rng.uniform(3, 7) * t))
    env = np.minimum(1, t / (seconds * 0.4)) ** 2 * np.exp(-np.maximum(t - seconds * 0.4, 0) * 3.6)
    return fade_edges(out * env * 0.09)


def paper(seconds=0.2):
    """A ticket leaving the printer: a dry, fast slide."""
    t = times(seconds)
    env = np.sin(np.pi * t / seconds) ** 0.8
    return fade_edges(bp(noise(len(t)), 2200, 9000) * env * 0.4)


def beep(freq, seconds=0.085):
    t = times(seconds)
    tone = np.sin(2 * np.pi * freq * t) + 0.25 * np.sin(2 * np.pi * 2 * freq * t)
    return fade_edges(tone * 0.45, ms=3)


def crowd(seconds):
    """Applause and cheering: hundreds of claps at random, over a roar of voices."""
    n = int(seconds * SR)
    out = np.zeros(n)
    claps = [bp(noise(int(0.03 * SR)), f, f * 2.6) * np.exp(-np.arange(int(0.03 * SR)) / SR * 140) for f in (900, 1200, 1600, 2100)]
    count = int(seconds * 260)
    for when in np.sort(rng.uniform(0, seconds, count)):
        clip = claps[int(rng.integers(len(claps)))] * rng.uniform(0.3, 1.0)
        begin = int(when * SR)
        end = min(n, begin + len(clip))
        out[begin:end] += clip[: end - begin]
    roar = bp(noise(n), 280, 2600) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.7 * np.arange(n) / SR + 1.3))
    # "Whoo": a few voices sliding through a vowel formant.
    for _ in range(5):
        start = rng.uniform(0, seconds * 0.6)
        length = rng.uniform(0.5, 1.0)
        tt = times(length)
        f0 = rng.uniform(380, 620) * (1 + 0.35 * np.sin(np.pi * tt / length))
        voice = bp(np.sin(2 * np.pi * np.cumsum(f0) / SR) + 0.3 * noise(len(tt)), 300, 1400)
        voice *= np.sin(np.pi * tt / length) ** 1.5
        begin = int(start * SR)
        end = min(n, begin + len(voice))
        out[begin:end] += voice[: end - begin] * 0.25
    t = np.arange(n) / n
    env = np.minimum(1, t / 0.25) * np.minimum(1, (1 - t) / 0.35)
    return fade_edges((out * 0.5 + roar * 0.08) * env)


def seat_rows():
    """The frame each row of the hall rises, as hyperframes/hall/index.html times it."""
    rows = sorted({s["r"] for s in HALL["seats"]})
    start, end = cue("seatsFrom"), cue("seatsTo")
    return [start + i / max(1, len(rows) - 1) * (end - start) for i in range(len(rows))]


def door_count():
    """The frames the door's count goes up, as Door.jsx's admittedAt() draws it."""
    total = len(HALL["seats"])
    before = round(total * 0.71)
    admit, full = cue("admit"), cue("fullHouse")
    changes = [admit]
    last = before + 1
    for sub in range((full - admit - 36) * 8 + 1):
        frame = admit + 36 + sub / 8
        p = min(1.0, max(0.0, (frame - admit - 36) / (full - admit - 36)))
        eased = 4 * p**3 if p < 0.5 else 1 - (-2 * p + 2) ** 3 / 2
        n = round(before + 1 + eased * (total - before - 1))
        if n != last:
            changes.append(frame)
            last = n
    return changes


def build_sfx():
    sfx = bus()

    for scene in TIMELINE["scenes"][2:]:
        add(sfx, whoosh(0.3), at(scene["start"]) - 0.17, 0.26)
    add(sfx, whoosh(0.34, 300, 5000), DROP - 0.2, 0.2)

    # The hook: a hit on each cut, a flash on each of "anything"'s cuts.
    for frame in (0, cue("cutTournament"), cue("cutGame")):
        impact(sfx, at(frame), 0.55)
    flash_from = cue("flashFrom")
    step = (SCENE["hook"]["dur"] - flash_from) / 4
    for i in range(4):
        add(sfx, zap(), at(flash_from + i * step), 0.32, -0.3 + 0.2 * i)

    # The stamp.
    mark = at(cue("hostMark"))
    add(sfx, thud(58, 0.4), mark, 0.6)
    add(sfx, pop(520, 0.14), mark, 0.25)
    add(sfx, shimmer(1.5), mark, 0.5)

    # The hall: the stage lands, the rows are lettered, the seats rise a note a row.
    stage = at(cue("stageDrop"))
    add(sfx, thud(64, 0.36), stage + 0.06, 0.55)
    add(sfx, shimmer(1.2), stage + 0.1, 0.4)
    labels = at(cue("labelsFrom"))
    for i in range(len(HALL["rowLabels"])):
        add(sfx, tick(2400 + 40 * i), labels + i * 0.025, 0.12, -0.4 + 0.05 * i)
    scale = [69, 72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103]
    for i, frame in enumerate(seat_rows()):
        add(sfx, pluck(scale[min(i, len(scale) - 1)], 0.28, 1.0), at(frame), 0.2, -0.35 + 0.05 * i)
        add(sfx, tick(1500 + 60 * i), at(frame), 0.08)
    add(sfx, bell(88, 0.9), at(cue("entrance")), 0.12)

    # The hub: two taps, the button, two tickets, the codes drawing in.
    for name in ("tapOne", "tapTwo"):
        add(sfx, pop(1250, 0.07), at(cue(name)), 0.3)
    add(sfx, pop(780, 0.1), at(cue("book")), 0.32)
    add(sfx, tick(1800), at(cue("book")), 0.2)
    out = at(cue("ticketOut"))
    add(sfx, whoosh(0.28, 900, 8000), out - 0.08, 0.3)
    add(sfx, paper(), out, 0.3, -0.1)
    add(sfx, paper(), out + 4 / FPS, 0.24, 0.15)
    qr = at(cue("qrDraw"))
    for i in range(12):
        add(sfx, tick(2600 + 160 * i), qr + i * 0.045, 0.1, -0.3 + 0.05 * i)
    add(sfx, shimmer(1.0), qr + 0.45, 0.4)

    # The door: the scanner's beep on ADMIT, then the count running to a full house.
    admit = at(cue("admit"))
    add(sfx, beep(1320), admit, 0.4)
    add(sfx, beep(1760), admit + 0.09, 0.4)
    add(sfx, thud(90, 0.2), admit, 0.3)
    last = -1.0
    for frame in door_count()[1:]:
        when = at(frame)
        if when - last < 0.035:
            continue
        last = when
        add(sfx, beep(1760, 0.03), when, 0.12)
    full = at(cue("fullHouse"))
    for i, note in enumerate((76, 81, 84, 88)):
        add(sfx, bell(note, 1.1), full + i * 0.06, 0.14, -0.2 + 0.13 * i)

    # The show: a crowd, under the voice. The rest: a tick per item ticked off.
    add(sfx, crowd(at(cue("chips")) - scene_at("rest") + 0.5), scene_at("rest"), 0.55)
    for i in range(4):
        add(sfx, pop(700 * 2 ** (i / 5), 0.1), at(cue("chips") + i * 4), 0.3, -0.2 + 0.13 * i)

    # The ask.
    add(sfx, shimmer(1.4), at(cue("ctaMark")) - 0.2, 0.4)
    wa = at(cue("whatsapp"))
    add(sfx, pop(980, 0.12), wa, 0.34)
    add(sfx, bell(93, 1.0), wa, 0.12)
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
    ducked = 1 - 0.62 * gate

    music_bus = music * ducked[:, None] * 0.5
    voice_bus = stereo(voice) * 0.9
    sfx_bus = sfx * 0.8

    def finish(x):
        return np.tanh(x * 1.05) * 0.94

    sf.write(OUT / "music.wav", finish(music * 0.5), SR, subtype="PCM_16")
    sf.write(OUT / "sfx.wav", finish(sfx_bus), SR, subtype="PCM_16")
    sf.write(OUT / "mix_raw.wav", finish(music_bus + voice_bus + sfx_bus), SR, subtype="PCM_24")
    sf.write(OUT / "nomusic_raw.wav", finish(voice_bus + sfx_bus), SR, subtype="PCM_24")

    print(f"seat rows: {len(seat_rows())}, door count changes: {len(door_count())}")
    for name, signal_ in (("music", music_bus), ("voice", voice_bus), ("sfx", sfx_bus)):
        rms = np.sqrt(np.mean(signal_**2)) + 1e-9
        print(f"{name:6s} peak {np.max(np.abs(signal_)):.2f}  rms {20 * np.log10(rms):6.1f} dBFS")


if __name__ == "__main__":
    main()
