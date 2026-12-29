#!/usr/bin/env python3
"""CITY DROP: OUTBREAK - procedural audio synthesis (Workstream A).

Synthesizes all 16 SFX/loops with NumPy DSP (oscillators, filtered noise,
RBJ biquads, envelopes, tanh saturation) and encodes stereo MP3 192 kbps
via ffmpeg into public/assets/audio/. Loops are crossfaded end-to-start so
they wrap seamlessly. Every file is peak-normalized to -3.3 dBFS (headroom
for MP3 inter-sample overshoot, so nothing clips on decode) and verified
with ffprobe (codec, bitrate, channels, duration).
"""
import json
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "assets" / "audio"
SR = 44100
RNG = np.random.default_rng(20261229)


# ---------- DSP helpers ----------
def t(dur):
    return np.arange(int(dur * SR)) / SR


def noise(dur):
    return RNG.standard_normal(int(dur * SR))


def biquad(x, kind, freq, q=0.707):
    """RBJ biquad, direct-form II transposed, vectorized over time via loop
    in blocks is unnecessary - sounds are short, plain loop is fine."""
    w = 2 * np.pi * freq / SR
    alpha = np.sin(w) / (2 * q)
    cw = np.cos(w)
    if kind == "lp":
        b = np.array([(1 - cw) / 2, 1 - cw, (1 - cw) / 2])
    elif kind == "hp":
        b = np.array([(1 + cw) / 2, -(1 + cw), (1 + cw) / 2])
    elif kind == "bp":  # constant 0 dB peak gain
        b = np.array([alpha, 0.0, -alpha])
    a0 = 1 + alpha
    b = b / a0
    a1, a2 = -2 * cw / a0, (1 - alpha) / a0
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, xn in enumerate(x):
        yn = b[0] * xn + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2
        y[i] = yn
        x2, x1, y2, y1 = x1, xn, y1, yn
    return y


def lp(x, f, q=0.707):
    return biquad(x, "lp", f, q)


def hp(x, f, q=0.707):
    return biquad(x, "hp", f, q)


def bp(x, f, q=1.0):
    return biquad(x, "bp", f, q)


def env(n, attack=0.002, decay=None):
    """Exponential decay envelope with short linear attack."""
    e = np.exp(-np.arange(n) / (SR * (decay if decay else n / SR / 3)))
    a = max(1, int(attack * SR))
    e[:a] *= np.linspace(0, 1, a)
    return e


def sweep_tone(dur, f0, f1, wave_kind="sine"):
    tt = t(dur)
    freq = f0 * (f1 / f0) ** (tt / dur)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    if wave_kind == "sine":
        return np.sin(phase)
    if wave_kind == "saw":
        return 2 * (phase / (2 * np.pi) % 1) - 1
    if wave_kind == "square":
        return np.sign(np.sin(phase))
    raise ValueError(wave_kind)


def place(buf, sig, at):
    i = int(at * SR)
    end = min(len(buf), i + len(sig))
    if end > i:
        buf[i:end] += sig[: end - i]
    return buf


def stereo(mono, width=0.0):
    """Mono -> stereo; width>0 adds a decorrelated Haas-delayed side."""
    if width <= 0:
        return np.stack([mono, mono], axis=1)
    delay = int(0.0004 * SR)
    side = np.concatenate([np.zeros(delay), mono[:-delay]]) * width
    return np.stack([mono + side, mono - side], axis=1)


def loopify(x, fade=0.5):
    """Crossfade tail into head (stereo array) for a seamless wrap."""
    n = int(fade * SR)
    ramp = np.linspace(0, 1, n)[:, None]
    head = x[:n] * ramp + x[-n:] * (1 - ramp)
    return np.vstack([head, x[n:-n]])


def normalize(x, peak=0.68):  # -3.3 dBFS: headroom for MP3 overshoot on transients
    m = np.max(np.abs(x))
    return x * (peak / m) if m > 0 else x


def metallic_click(dur=0.09, base=2400, gain=1.0):
    tt = t(dur)
    sig = hp(noise(dur), 1500) * env(len(tt), 0.0005, 0.008) * 0.8
    for mult, g, dec in [(1.0, 0.5, 0.03), (1.51, 0.32, 0.022), (2.09, 0.2, 0.015), (2.94, 0.12, 0.01)]:
        sig = sig + np.sin(2 * np.pi * base * mult * tt) * env(len(tt), 0.0005, dec) * g
    return sig * gain


# ---------- sounds ----------
def wind_loop():
    dur = 8.0
    tt = t(dur)
    chans = []
    for phase in (0.0, 1.7):
        swell = 0.55 + 0.45 * np.sin(2 * np.pi * 2 * tt / dur + phase) ** 2
        gust = 0.75 + 0.25 * np.sin(2 * np.pi * 5 * tt / dur + phase * 2)
        n = lp(lp(noise(dur), 700), 500)
        n = n + 0.6 * bp(noise(dur), 900, 0.6) * swell
        chans.append(n * swell * gust)
    return loopify(np.stack(chans, axis=1), 0.75)


def ambience_loop():
    dur = 24.0
    tt = t(dur)
    drone = (0.5 * np.sin(2 * np.pi * 55 * tt)
             + 0.3 * np.sin(2 * np.pi * 82.41 * tt + 0.6 * np.sin(2 * np.pi * tt / dur))
             + 0.16 * np.sin(2 * np.pi * 110 * tt))
    bed = lp(noise(dur), 320) * (0.7 + 0.3 * np.sin(2 * np.pi * 3 * tt / dur))
    sig = drone * 0.55 + bed * 0.5
    # Light tense pulse every 4 s (6 per loop -> wraps cleanly).
    for k in range(6):
        pulse = sweep_tone(0.7, 68, 42) * env(int(0.7 * SR), 0.01, 0.22)
        sig = place(sig, pulse * 0.55, k * 4.0)
        sig = place(sig, pulse * 0.28, k * 4.0 + 0.55)
    # Two distant metallic creaks.
    for at, f in [(7.3, 620), (17.8, 480)]:
        creak = bp(sweep_tone(1.4, f, f * 0.72, "saw"), f, 6) * env(int(1.4 * SR), 0.25, 0.5)
        sig = place(sig, creak * 0.10, at)
    out = stereo(sig, width=0.25)
    out[:, 1] += lp(noise(dur), 260) * 0.12  # decorrelated air on the right
    return loopify(out, 1.0)


def landing_thud():
    dur = 0.6
    body = sweep_tone(dur, 95, 44) * env(int(dur * SR), 0.004, 0.14)
    dirt = lp(noise(dur), 420) * env(int(dur * SR), 0.002, 0.07)
    return stereo(body + dirt * 0.8, width=0.15)


def gunshot(dur, crack_hp, body_lp, bass_f, echoes):
    n = int(dur * SR)
    crack = hp(noise(dur), crack_hp) * env(n, 0.0003, 0.012)
    body = lp(noise(dur), body_lp) * env(n, 0.001, 0.09)
    bass = sweep_tone(dur, bass_f, bass_f * 0.42) * env(n, 0.002, 0.13)
    sig = crack * 1.0 + body * 1.15 + bass * 0.9
    sig = np.tanh(sig * 1.6)  # saturation glue
    out = stereo(sig, width=0.2)
    for delay, gain, cutoff in echoes:  # city echo tail, darker each repeat
        tail = lp(sig, cutoff) * gain
        for ch in range(2):
            out[:, ch] = place(out[:, ch], tail * (1.0 if ch == 0 else 0.85),
                               delay * (1.0 if ch == 0 else 1.06))
    return out


def rifle_fire():
    return gunshot(0.95, 1800, 900, 130, [(0.17, 0.32, 1400), (0.35, 0.18, 900), (0.55, 0.09, 600)])


def pistol_fire():
    return gunshot(0.55, 2600, 1400, 165, [(0.15, 0.22, 1600), (0.30, 0.10, 1000)])


def reload():
    dur = 1.45
    sig = np.zeros(int(dur * SR))
    sig = place(sig, metallic_click(0.08, 2100, 0.8), 0.00)          # mag release
    scrape = bp(noise(0.28), 1400, 1.2) * env(int(0.28 * SR), 0.03, 0.12)
    sig = place(sig, scrape * 0.35, 0.10)                            # mag out
    sig = place(sig, metallic_click(0.07, 1500, 0.7), 0.46)          # fresh mag tap
    sig = place(sig, metallic_click(0.10, 950, 1.0), 0.62)           # mag seats
    rack = bp(noise(0.16), 2200, 1.0) * env(int(0.16 * SR), 0.01, 0.06)
    sig = place(sig, rack * 0.5, 0.92)                               # bolt back
    sig = place(sig, metallic_click(0.12, 2800, 1.0), 1.10)          # bolt forward
    return stereo(sig, width=0.12)


def dry_fire():
    return stereo(metallic_click(0.14, 3200, 1.0), width=0.05)


def hitmarker():
    dur = 0.12
    tt = t(dur)
    sig = np.sin(2 * np.pi * 2100 * tt) * env(len(tt), 0.0005, 0.018)
    sig += hp(noise(dur), 4000) * env(len(tt), 0.0003, 0.006) * 0.5
    return stereo(sig)


def headshot():
    dur = 0.55
    tt = t(dur)
    sig = hp(noise(dur), 5000) * env(len(tt), 0.0003, 0.008) * 0.6
    for f, g, dec in [(2093, 0.7, 0.16), (2960, 0.45, 0.12), (4186, 0.3, 0.08), (5274, 0.18, 0.05)]:
        sig = sig + np.sin(2 * np.pi * f * tt) * env(len(tt), 0.0005, dec) * g
    return stereo(sig, width=0.1)


def voiced(dur, f0, f1, growl_hz, formants, breath=0.25, drive=2.2):
    tt = t(dur)
    wobble = 1 + 0.06 * np.sin(2 * np.pi * 7 * tt)
    freq = f0 * (f1 / f0) ** (tt / dur) * wobble
    phase = 2 * np.pi * np.cumsum(freq) / SR
    src = 2 * (phase / (2 * np.pi) % 1) - 1  # sawtooth glottis
    sig = np.zeros_like(src)
    for f, q, g in formants:
        sig += bp(src, f, q) * g
    sig += src * 0.25
    am = 0.72 + 0.28 * np.sin(2 * np.pi * growl_hz * tt)  # growl roughness
    sig = np.tanh(sig * am * drive)
    sig += bp(noise(dur), 900, 0.7) * breath
    swell = np.sin(np.pi * np.clip(tt / dur, 0, 1)) ** 0.7
    return sig * swell


def creature_snarl():
    sig = voiced(1.25, 105, 72, 27, [(420, 2.5, 1.0), (900, 3, 0.55), (2100, 4, 0.25)], breath=0.4)
    return stereo(sig, width=0.3)


def runner_scream():
    dur = 1.05
    tt = t(dur)
    # Rise then fall pitch contour.
    contour = np.where(tt < 0.35, 780 + (1650 - 780) * tt / 0.35,
                       1650 * (620 / 1650) ** ((tt - 0.35) / (dur - 0.35)))
    contour *= 1 + 0.05 * np.sin(2 * np.pi * 11 * tt)
    phase = 2 * np.pi * np.cumsum(contour) / SR
    src = (2 * (phase / (2 * np.pi) % 1) - 1) + 0.5 * np.sign(np.sin(phase))
    sig = bp(src, 1250, 1.6) * 1.1 + bp(src, 2600, 2.5) * 0.5 + src * 0.2
    sig = np.tanh(sig * 1.8) + bp(noise(dur), 3000, 0.8) * 0.18
    sig *= np.sin(np.pi * np.clip(tt / dur, 0, 1)) ** 0.6
    return stereo(sig, width=0.2)


def brute_thump():
    dur = 0.85
    sig = np.zeros(int(dur * SR))
    for at, gain in [(0.0, 1.0), (0.34, 0.75)]:
        thump = sweep_tone(0.5, 64, 34) * env(int(0.5 * SR), 0.006, 0.16)
        thump += lp(noise(0.5), 240) * env(int(0.5 * SR), 0.003, 0.09) * 0.8
        sig = place(sig, thump * gain, at)
    return stereo(np.tanh(sig * 1.4), width=0.18)


def boss_roar():
    dur = 2.3
    low = voiced(dur, 82, 48, 19, [(300, 2.2, 1.1), (650, 3, 0.6), (1500, 4, 0.3)],
                 breath=0.5, drive=2.6)
    high = voiced(dur, 164, 96, 23, [(800, 2.5, 0.7), (1900, 3.5, 0.4)], breath=0.2, drive=2.0)
    rumble = sweep_tone(dur, 52, 36) * np.sin(np.pi * t(dur) / dur) ** 0.8
    return stereo(low + high * 0.55 + rumble * 0.7, width=0.4)


def hurt_grunt():
    sig = voiced(0.42, 150, 88, 16, [(500, 2.5, 1.0), (1050, 3, 0.5)], breath=0.35, drive=1.7)
    return stereo(sig, width=0.1)


def heal_chime():
    dur = 1.1
    sig = np.zeros(int(dur * SR))
    for at, f in [(0.0, 880), (0.16, 1318.5), (0.34, 1760)]:
        tt = t(0.75)
        note = (np.sin(2 * np.pi * f * tt) + 0.35 * np.sin(2 * np.pi * 2 * f * tt)
                + 0.12 * np.sin(2 * np.pi * 3 * f * tt)) * env(len(tt), 0.004, 0.28)
        sig = place(sig, note * 0.6, at)
    return stereo(sig, width=0.25)


def pickup():
    dur = 0.38
    sig = np.zeros(int(dur * SR))
    for at, f in [(0.0, 659.3), (0.09, 987.8)]:
        tt = t(0.26)
        note = (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * 2 * f * tt)) \
            * env(len(tt), 0.003, 0.09)
        sig = place(sig, note * 0.7, at)
    sig = place(sig, metallic_click(0.05, 2600, 0.35), 0.0)
    return stereo(sig, width=0.1)


SOUNDS = {
    "wind_loop": wind_loop,
    "landing_thud": landing_thud,
    "rifle_fire": rifle_fire,
    "pistol_fire": pistol_fire,
    "reload": reload,
    "dry_fire": dry_fire,
    "hitmarker": hitmarker,
    "headshot": headshot,
    "creature_snarl": creature_snarl,
    "runner_scream": runner_scream,
    "brute_thump": brute_thump,
    "boss_roar": boss_roar,
    "hurt_grunt": hurt_grunt,
    "heal_chime": heal_chime,
    "pickup": pickup,
    "ambience_loop": ambience_loop,
}


def encode(name, stereo_sig):
    sig = normalize(np.asarray(stereo_sig, dtype=np.float64))
    pcm = (sig.clip(-1, 1) * 32767).astype(np.int16)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        wav_path = tmp.name
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    mp3 = OUT / f"{name}.mp3"
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", wav_path,
         "-codec:a", "libmp3lame", "-b:a", "192k", "-ac", "2", "-ar", str(SR),
         str(mp3)],
        check=True)
    Path(wav_path).unlink()
    return mp3


def verify(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0",
         "-show_entries", "stream=codec_name,channels,bit_rate",
         "-show_entries", "format=duration,bit_rate", "-of", "json", str(path)],
        capture_output=True, text=True, check=True)
    info = json.loads(out.stdout)
    stream, fmt = info["streams"][0], info["format"]
    bitrate = int(stream.get("bit_rate") or fmt.get("bit_rate") or 0)
    ok = (stream["codec_name"] == "mp3" and stream["channels"] == 2
          and bitrate >= 192000)
    return ok, stream["codec_name"], bitrate, stream["channels"], float(fmt["duration"])


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    failures = []
    print(f"{'file':22s} {'codec':6s} {'bitrate':>8s} {'ch':>3s} {'dur(s)':>7s} {'bytes':>9s}  status")
    total = 0
    for name, fn in SOUNDS.items():
        path = encode(name, fn())
        ok, codec, bitrate, channels, duration = verify(path)
        size = path.stat().st_size
        total += size
        if not ok:
            failures.append(name)
        print(f"{path.name:22s} {codec:6s} {bitrate:>8,d} {channels:>3d} "
              f"{duration:>7.2f} {size:>9,d}  {'OK' if ok else 'FAIL'}")
    print(f"{'TOTAL':22s} {'':6s} {'':>8s} {'':>3s} {'':>7s} {total:>9,d}  "
          f"({len(SOUNDS)} files, {total / 1024:.0f} KB)")
    if failures:
        raise SystemExit(f"FAILED verification: {failures}")


if __name__ == "__main__":
    main()
