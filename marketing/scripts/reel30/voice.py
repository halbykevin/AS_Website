"""The reel's voice-over, and when each word of it lands.

Reads the script from src/reels/<reel>/timeline.json, speaks each line with
Kokoro (open weights, Apache-2.0, runs locally), lays the lines on the timeline
and transcribes the result with Whisper. Whisper is here for two jobs:

  1. Word timings, so a headline word appears on the frame it is spoken.
  2. A check that the voice said what the script says. A mismatch is printed.

What appears on screen always comes from `show` in the timeline, never from
Whisper's transcript: it hears "as" where the brand is "AS".

To use a real recording instead, pass --recording narration.wav. The lines must
be in script order. Everything downstream re-times itself.

    .venv/Scripts/python.exe -I scripts/reel30/voice.py [--reel app30] [--voice af_heart] [--speed 1.06]

Every voiced reel in the studio uses this script: --reel names the folder under
src/reels/, and the timeline's optional "audio" key names where vo.wav goes
(public/reel30 when it has none, which is the 30-second reel).
"""

import argparse
import difflib
import json
import os
import re
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parents[2]
# Whisper's weights stay in the project's git-ignored tools folder.
os.environ.setdefault("HF_HOME", str(ROOT / ".tools/hf-cache"))
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

from faster_whisper import WhisperModel  # noqa: E402
from kokoro_onnx import Kokoro  # noqa: E402

MODELS = ROOT / ".tools/models"
SR = 44100


def tokens(text):
    return text.split()


_UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
_TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90}
_ORDINALS = {
    "first": 1, "second": 2, "third": 3, "fifth": 5, "eighth": 8, "ninth": 9, "twelfth": 12,
    "twentieth": 20, "thirtieth": 30,
}


def _number(word):
    """'thirtyone' -> 31, 'thirtyfirst' -> 31, '31st' -> 31. None if it isn't one."""
    digits = re.fullmatch(r"(\d+)(?:st|nd|rd|th)?", word)
    if digits:
        return int(digits.group(1))
    if word in _ORDINALS:
        return _ORDINALS[word]
    if word.endswith("th") and word[:-2] in _UNITS:
        return _UNITS.index(word[:-2])
    if word in _UNITS:
        return _UNITS.index(word)
    if word in _TENS:
        return _TENS[word]
    for tens, value in _TENS.items():
        if word.startswith(tens):
            rest = _number(word[len(tens):])
            if rest is not None and 0 < rest < 10:
                return value + rest
    return None


def norm(token):
    """Compare spoken words without case, punctuation or the dots in 'A.S.'.

    Numbers compare by value, because Whisper writes "Thirty-one" as "31" and
    "the thirty-first" as "the 31st": a mismatch there would leave the word to be
    guessed between its neighbours rather than timed.
    """
    word = re.sub(r"[^a-z0-9]", "", token.lower())
    value = _number(word)
    return str(value) if value is not None else word


def clean_voice(audio):
    """High-pass the rumble, lift presence a little, even out the level."""
    sos = signal.butter(2, 95, "highpass", fs=SR, output="sos")
    audio = signal.sosfilt(sos, audio)
    # A broad lift around 3 kHz is what keeps speech on top of a music bed.
    b, a = signal.iirpeak(3000, 0.7, fs=SR)
    audio = audio + 0.28 * signal.lfilter(b, a, audio)
    peak = np.max(np.abs(audio)) or 1.0
    audio = audio / peak
    # Gentle soft-knee compression: louder syllables come down towards the rest.
    return np.tanh(audio * 1.7) / np.tanh(1.7)


def trim(audio, floor=0.012):
    loud = np.where(np.abs(audio) > floor)[0]
    if not len(loud):
        return audio
    pad = int(0.012 * SR)
    return audio[max(0, loud[0] - pad) : min(len(audio), loud[-1] + pad)]


def speak(kokoro, line, voice, speed):
    audio, rate = kokoro.create(line["say"], voice=voice, speed=speed, lang="en-us")
    audio = signal.resample_poly(audio, SR, rate)
    return trim(clean_voice(audio))


def align(say, heard):
    """Give every word of the script a start time from what Whisper heard."""
    a = [norm(t) for t in tokens(say)]
    b = [norm(w.word) for w in heard]
    times = [None] * len(a)
    for block in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(block.size):
            times[block.a + k] = heard[block.b + k].start
    # A word Whisper merged or misheard takes its place between its neighbours.
    known = [i for i, t in enumerate(times) if t is not None]
    if not known:
        raise SystemExit(f"Whisper understood nothing of: {say!r}")
    for i, t in enumerate(times):
        if t is None:
            before = [k for k in known if k < i]
            after = [k for k in known if k > i]
            if before and after:
                lo, hi = before[-1], after[0]
                times[i] = times[lo] + (times[hi] - times[lo]) * (i - lo) / (hi - lo)
            elif before:
                times[i] = times[before[-1]] + 0.18 * (i - before[-1])
            else:
                times[i] = max(0.0, times[after[0]] - 0.18 * (after[0] - i))
    return times


def refine(times, clip, fps):
    """Move word starts onto the sound itself.

    Whisper often starts a word at the end of the one before it, which puts the
    start inside any pause between them, so a word after a comma would appear
    before it is heard. It also gives two words the same start now and then.
    """
    hop = int(SR / fps / 2)
    voiced = np.array([np.abs(clip[i : i + hop]).max() > 0.06 for i in range(0, len(clip), hop)])
    step = hop / SR
    gaps = []
    i = 0
    while i < len(voiced):
        if not voiced[i]:
            j = i
            while j < len(voiced) and not voiced[j]:
                j += 1
            if j - i >= 2 and j < len(voiced):
                gaps.append((i * step, j * step))
            i = j
        else:
            i += 1

    spacing = 2 / fps
    out = list(times)
    for k in range(1, len(out)):
        upcoming = times[k + 1] if k + 1 < len(times) else len(clip) / SR
        ahead = [end for start, end in gaps if out[k] <= end <= upcoming and start - out[k] < 0.35]
        if ahead:
            # A pause starts at or just after this word: the word is what follows it.
            out[k] = ahead[-1]
        elif upcoming - times[k] < spacing:
            # Sharing a start with the next word. A pause since the last word, if
            # there is one, is the real boundary.
            behind = [end for _, end in gaps if out[k - 1] < end <= out[k]]
            if behind:
                out[k] = behind[-1]
        out[k] = max(out[k], out[k - 1] + spacing)
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--reel", default="app30", help="a folder under src/reels/")
    parser.add_argument("--voice", default="af_heart")
    parser.add_argument("--speed", type=float, default=1.06)
    parser.add_argument("--model", default="base.en")
    parser.add_argument("--recording", help="a real narration to use instead of Kokoro")
    parser.add_argument("--measure", action="store_true", help="print line lengths and stop")
    args = parser.parse_args()

    reel = ROOT / "src/reels" / args.reel
    timeline = json.loads((reel / "timeline.json").read_text(encoding="utf8"))
    WORDS = reel / "words.json"
    OUT = ROOT / timeline.get("audio", "public/reel30")
    fps = timeline["fps"]
    total = timeline["total"] / fps
    lines = timeline["lines"]
    OUT.mkdir(parents=True, exist_ok=True)

    whisper = WhisperModel(args.model, device="cpu", compute_type="int8")

    def hear(audio):
        # Raw 16 kHz samples, which is what Whisper works in. Padded with silence
        # because it clips the first word of a clip that starts dead on the sound.
        pad = 0.25
        samples = signal.resample_poly(audio, 16000, SR).astype(np.float32)
        silence = np.zeros(int(pad * 16000), dtype=np.float32)
        segments, _ = whisper.transcribe(
            np.concatenate([silence, samples, silence]),
            language="en",
            word_timestamps=True,
            beam_size=5,
            condition_on_previous_text=False,
            vad_filter=False,
        )
        words = [word for segment in segments for word in (segment.words or [])]
        length = len(audio) / SR
        kept = []
        for word in words:
            word.start = max(0.0, word.start - pad)
            # Whisper invents words in trailing silence. Nothing starts past the end.
            if word.start >= length:
                continue
            # It hears the spelled-out brand as two words, "A" and ".S.".
            if kept and norm(kept[-1].word) == "a" and norm(word.word) == "s":
                kept[-1].word = "AS"
                continue
            kept.append(word)
        return kept

    if args.recording:
        recorded, rate = sf.read(args.recording, always_2d=True)
        recorded = signal.resample_poly(recorded.mean(axis=1), SR, rate)
        clips = _split_recording(recorded, len(lines))
    else:
        kokoro = Kokoro(str(MODELS / "kokoro-v1.0.fp16.onnx"), str(MODELS / "voices-v1.0.bin"))
        clips = [speak(kokoro, line, args.voice, args.speed) for line in lines]

    if args.measure:
        for line, clip in zip(lines, clips):
            print(f"{line['id']:9s} {len(clip) / SR:5.2f}s  {len(clip) / SR * fps:5.1f}f  {line['say']}")
        print(f"spoken total {sum(len(c) for c in clips) / SR:.2f}s of {total:.1f}s")
        return

    bed = np.zeros(int(total * SR))
    result = {}
    worst = 1.0
    for line, clip in zip(lines, clips):
        start = line["at"] / fps
        begin = int(start * SR)
        end = min(len(bed), begin + len(clip))
        bed[begin:end] += clip[: end - begin]

        heard = hear(clip)
        said = " ".join(w.word.strip() for w in heard)
        match = difflib.SequenceMatcher(
            None, [norm(t) for t in tokens(line["say"])], [norm(w.word) for w in heard], autojunk=False
        ).ratio()
        worst = min(worst, match)
        flag = "" if match > 0.8 else "   <-- CHECK"
        print(f"{line['id']:9s} {match:4.0%}  heard: {said}{flag}")

        times = refine(align(line["say"], heard), clip, fps)
        shown = tokens(line["show"])
        if len(shown) != len(times):
            raise SystemExit(f"{line['id']}: `say` and `show` need the same word count")
        result[line["id"]] = [
            {"w": word, "f": round((start + t) * fps, 1)} for word, t in zip(shown, times)
        ]
        ends = start + len(clip) / SR
        print(f"          {line['at']}f -> {ends * fps:.0f}f")

    sf.write(OUT / "vo.wav", np.clip(bed, -1, 1), SR, subtype="PCM_16")
    WORDS.write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n", encoding="utf8")
    print(f"vo.wav + words.json written. worst line match {worst:.0%}")


def _split_recording(audio, count):
    """Cut a narration into `count` clips at its longest silences."""
    envelope = np.convolve(np.abs(audio), np.ones(2048) / 2048, mode="same")
    quiet = envelope < max(0.004, 0.04 * envelope.max())
    gaps = []
    i = 0
    while i < len(quiet):
        if quiet[i]:
            j = i
            while j < len(quiet) and quiet[j]:
                j += 1
            if i > 0 and j < len(quiet):
                gaps.append((j - i, (i + j) // 2))
            i = j
        else:
            i += 1
    cuts = sorted(position for _, position in sorted(gaps, reverse=True)[: count - 1])
    if len(cuts) != count - 1:
        raise SystemExit(f"found {len(cuts) + 1} phrases in the recording, need {count}")
    return [trim(part) for part in np.split(audio, cuts)]


if __name__ == "__main__":
    main()
