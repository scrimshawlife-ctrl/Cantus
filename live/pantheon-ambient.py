"""Measure uncalibrated fluctuations in the two specified CC0 crowd previews.
Supply local copies of the indicated public previews. No download or playback.
Requires Python with NumPy and FFmpeg on PATH.
"""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np

SOURCES = [
    (
        "bashrambali",
        350250,
        "2016",
        24000,
        2,
        "bf2c4580750158aa836de0b80b9888442eb7452cb4ac8707f0b68a53e3450f36",
        "https://cdn.freesound.org/previews/350/350250_1420533-lq.mp3",
    ),
    (
        "sambrewster",
        846900,
        "2026",
        48000,
        1,
        "d23d4ea7abf7b0ab384d42d1fe6d5ed3fd7877b7b112ddce5d3ebb39e92bac87",
        "https://cdn.freesound.org/previews/846/846900_1763922-lq.mp3",
    ),
]


def measure(path, ref):
    author, ident, year, rate, channels, digest, url = ref
    path = path.resolve(strict=True)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Expected the published preview for {ident}.")
    raw = subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            "-i",
            str(path),
            "-map",
            "0:a:0",
            "-ar",
            str(rate),
            "-ac",
            str(channels),
            "-f",
            "f32le",
            "-",
        ]
    )
    x = np.frombuffer(raw, dtype="<f4").reshape(-1, channels)
    # Trim 2 s on both sides. Average energy across channels, never waveforms.
    data = x[2 * rate : -2 * rate]
    n = rate // 8
    frames = data[: len(data) // n * n].reshape(-1, n, channels)
    window = np.hanning(n)
    freqs = np.fft.rfftfreq(n, 1 / rate)
    energy = np.mean(np.abs(np.fft.rfft(frames * window[None, :, None], axis=1)) ** 2, axis=2)
    rows = []
    for hz in [125, 250, 500, 1000, 2000, 4000]:
        band = (freqs >= hz / np.sqrt(2)) & (freqs < hz * np.sqrt(2))
        level = 10 * np.log10(np.maximum(1e-30, energy[:, band].sum(axis=1)))
        # Level of a candidate transient relative to BOTH the preceding
        # second and a full second starting 3 s later. Screening only.
        contrast = [
            level[j] - max(np.median(level[j - 8 : j]), np.median(level[j + 24 : j + 32]))
            for j in range(8, len(level) - 31)
        ]
        p10, p90 = np.percentile(level, [10, 90])
        rows.append(
            dict(
                hz=hz,
                spreadDb=round(float(p90 - p10), 2),
                maxContrastDb=round(float(max(contrast)), 2),
                above35=sum(int(v >= 35) for v in contrast),
            )
        )
    return dict(
        year=year,
        author=author,
        page=f"https://freesound.org/people/{author}/sounds/{ident}/",
        preview=url,
        sha256=digest,
        rate=rate,
        channels=channels,
        seconds=round(len(x) / rate, 3),
        frames=len(frames),
        bands=rows,
        impulseReference=False,
        t20=None,
        t30=None,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", nargs=2, type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    results = [measure(f, source) for f, source in zip(args.inputs, SOURCES, strict=True)]
    target = Path(__file__).resolve().parents[1] / "docs/validation/pantheon-ambient.json"
    if args.check:
        saved = json.loads(target.read_text(encoding="utf8"))
        for ref, doc in zip(saved, results, strict=True):
            for a, b in zip(ref.pop("bands"), doc.pop("bands"), strict=True):
                for name in ("spreadDb", "maxContrastDb"):
                    if abs(a.pop(name) - b.pop(name)) > 0.05:
                        raise ValueError(name)
                if a != b:
                    raise ValueError("Band or count mismatch")
            if ref != doc:
                raise ValueError("Reference mismatch")
        print("Matched two recordings and twelve band measurements")
    else:
        target.write_text(json.dumps(results, indent=2) + "\n", encoding="utf8", newline="\n")
