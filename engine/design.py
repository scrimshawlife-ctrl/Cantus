"""From a local recording to one plan, section and roof dataset. No playback."""

import json
import math
from itertools import pairwise
from pathlib import Path

import numpy as np

RATE = 16384
BANDS = 32
FRAMES = 120
SPAN = 36.0
HALF = 6.0


def analyze(path):
    import aud

    stream = aud.Sound.file(str(Path(path).resolve()))
    hz, channels = stream.specs
    if hz < 1 or channels < 1:
        raise ValueError("No decodable audio stream")
    duration = stream.length / hz
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("Could not read a duration. Export a PCM WAV and retry.")
    # Average spectral power across channels, not waves. Preserve antiphase signals.
    window = np.hanning(2048).astype(np.float32)
    weights = np.zeros((1025, BANDS), dtype=np.float32)
    for k in range(4, 1024):
        band = min(31, max(0, 4 * math.log2(k / 4) - 0.5))
        lo = int(band)
        weights[k, lo] = 1 - (band - lo)
        if lo < 31:
            weights[k, lo + 1] = band - lo
    energy = np.zeros((FRAMES, BANDS))
    counts = np.zeros(FRAMES)
    total = 0
    # Decode small pieces so the working set stays bounded for long recordings.
    block = 48.0
    for seg in range(math.ceil(duration / block)):
        start = seg * block
        end = min(duration, start + block)
        piece = (
            stream
            if duration <= block
            else stream.limit(max(0, start - 0.125), min(duration, end + 0.125))
        )
        buf = piece.resample(RATE, 2).data() if int(hz) != RATE else piece.data()
        if len(buf) == 0:
            continue
        if buf.ndim == 1:
            buf = buf[:, None]
        n = int(round((end - start) * RATE))
        hop = max(1, min(512, int(duration * RATE / FRAMES)))
        centers = np.arange(0, n, hop, dtype=np.int64)
        if not len(centers):
            continue
        buckets = np.minimum(FRAMES - 1, ((start + centers / RATE) * FRAMES / duration).astype(int))
        if start > 0:
            centers += int(0.125 * RATE)
        valid = centers < len(buf)
        centers, buckets = centers[valid], buckets[valid]
        pad = np.pad(np.asarray(buf, dtype=np.float32), ((1024, 1024), (0, 0)))
        for k in range(0, len(centers), 96):
            ix = centers[k : k + 96, None] + np.arange(2048)
            dest = buckets[k : k + 96]
            blockpow = np.zeros((len(ix), 1025))
            for ch in range(buf.shape[1]):
                spectrum = np.fft.rfft(pad[ix, ch] * window, axis=1)
                blockpow += spectrum.real**2 + spectrum.imag**2
            np.add.at(energy, dest, blockpow @ weights / buf.shape[1])
            np.add.at(counts, dest, 1)
        total += len(centers)
    if not total or not np.all(np.isfinite(energy)):
        raise ValueError("Invalid audio data")
    energy /= np.maximum(counts[:, None], 1)
    peak = max(float(np.percentile(energy, 99.7)), float(energy.max()) * 0.08)
    if peak < 1.0e-13:
        raise ValueError("Recording is silent or contains no measurable energy above 32 Hz.")
    db = 10 * np.log10(np.maximum(energy, peak * 1.0e-12) / peak)
    return {
        "seconds": round(float(duration), 5),
        "levels": np.rint(255 * np.clip(1 + db / 46, 0, 1)).astype(int).tolist(),
    }


def smooth(a):
    return np.convolve(np.pad(a, (1, 1), mode="edge"), [0.22, 0.56, 0.22], mode="valid")


def model(analysis, style="vault", n=9, scale=1.0):
    if style not in ("vault", "terrace") or not 7 <= n <= 12 or not 0.5 <= scale <= 2:
        raise ValueError("Use vault or terrace, 7 to 12 bays and a scale between 0.5 and 2.")
    s = np.array(analysis["levels"], float) / 255
    if s.shape != (120, 32) or not np.isfinite(s).all() or s.min() < 0 or s.max() > 1:
        raise ValueError("Invalid frequency map.")
    seconds = float(analysis["seconds"])
    if not math.isfinite(seconds) or seconds <= 0:
        raise ValueError("Recording duration must be positive and finite.")
    # Even grid with permission to shift boundaries to nearby spectral changes.
    flux = np.linalg.norm(np.diff(s, axis=0, prepend=s[:1]), axis=1)
    cuts = [0]
    for k in range(1, n):
        near = k * FRAMES / n
        r = FRAMES / n * 0.225
        options = range(math.ceil(near - r), math.floor(near + r) + 1)
        cuts.append(max(options, key=lambda t: flux[t] - 0.32 * abs(t - near) / r))
    cuts.append(FRAMES)
    parts = [s[a:b] for a, b in pairwise(cuts)]
    powmap = 10 ** ((s - 1) * 4.6) * (s > 0)
    loud = np.log10(powmap.sum(axis=1) + 0.0001)
    # Bend bay lengths toward the musical boundaries but preserve a clear rhythm.
    y = np.round(0.54 * SPAN * np.arange(n + 1) / n + 0.46 * SPAN * np.array(cuts) / FRAMES, 3)

    def feature(values):
        v = np.asarray(values)
        bounds = np.percentile(v, [8, 92])
        return np.clip((v - bounds[0] + 0.028) / (bounds[1] - bounds[0] + 0.056), 0, 1)

    def nodes(v):
        v = smooth(v)
        return np.r_[v[0], (v[1:] + v[:-1]) * 0.5, v[-1]]

    bass = np.array([q[:, :10].mean() for q in parts])
    mid = np.array([q[:, 10:22].mean() for q in parts])
    treble = np.array([q[:, 22:].mean() for q in parts])
    amp = np.array([loud[a:b].mean() for a, b in pairwise(cuts)])
    # Absolute and relative levels both matter, including on sustained material.
    voice = feature(mid) * 0.66 + 0.34 * mid
    low = 0.54 * feature(bass) + 0.46 * bass
    high = 0.63 * feature(treble) + 0.37 * treble
    level = 0.68 * feature(amp) + 0.32 * np.clip((amp + 2) / 3, 0, 1)
    mix = 0.49 * level + 0.31 * low + 0.2 * voice
    crossing = int(np.argmax((mix[1:-2] + mix[2:-1]) / 2) + 2)
    widths = nodes(low) * 2.85 + 8.8
    edges = 5.25 + 1.45 * nodes(voice) + 0.9 * nodes(level)
    spring = 10.1 + 3.45 * nodes(voice) + 1.75 * nodes(level)
    crown = spring + 3.6 + 2.9 * nodes(level)
    if style == "terrace":
        crown = 9.9 + nodes(voice) * 2.55 + nodes(level) * 3.15
        spring = edges + 1.55
    stations = []
    for i in range(n + 1):
        stations.append(
            dict(
                y=float(y[i]),
                time=round(cuts[i] * seconds / FRAMES, 3),
                width=round(float(widths[i]), 3),
                edge=round(float(edges[i]), 3),
                spring=round(float(spring[i]), 3),
                peak=round(float(crown[i]), 3),
            )
        )
    bays = []
    for i in range(n):
        bays.append(
            dict(
                index=i + 1,
                from_s=stations[i]["time"],
                to_s=stations[i + 1]["time"],
                bass=round(float(bass[i]), 5),
                middle=round(float(mid[i]), 5),
                high=round(float(treble[i]), 5),
                strength=round(float(level[i]), 5),
                lights=int(round(2 + high[i] * 3)),
                start=cuts[i],
                end=cuts[i + 1],
            )
        )

    # Acoustic profiles are mirrored across the nave. One interpolated ring for each
    # spectral time sample, with the exact bay stations retained for all drawings.
    def station(key, t):
        return float(np.interp(t, y, [p[key] for p in stations]))

    blur = np.apply_along_axis(smooth, 0, s)
    blur = np.apply_along_axis(smooth, 1, blur)
    rows = []
    for k in range(FRAMES + 1):
        j = min(k, FRAMES - 1)
        t = round(float(np.interp(k, cuts, y)), 5)
        spr, top = station("spring", t), station("peak", t)
        profile = []
        for a in range(17):
            u = a / 16
            sound = float(np.interp(u * 31, np.arange(32), blur[j]))
            z = top - (top - spr) * u + math.sin(math.pi * u) * (0.72 * (sound - 0.55) - 0.55)
            profile.append(round(z, 4))
        rows.append([t] + profile)
    st = stations[crossing]
    tierheight = round(2.4 + 1.65 * float(high.mean()), 3)
    drum = round(max(stations[z]["peak"] for z in range(crossing - 1, crossing + 2)) + 0.35, 3)
    cap = round(5.9 + 2.55 * float(level[crossing]) + 2.3 * float(high[crossing]), 3)
    if style == "terrace":
        drum = round(max(v["peak"] for v in stations) + 0.55, 3)
    design = {
        "format": 1,
        "style": style,
        "scale": float(scale),
        "stations": stations,
        "bays": bays,
        "crossing": crossing,
        "lights": int(round(10 + 8 * high.mean())),
        "drum": drum,
        "tierheight": tierheight,
        "cap": cap,
        "top": round(drum + tierheight + cap + 1.42, 3),
        "roof": rows,
        "seconds": seconds,
    }
    assert all(t["y"] - p["y"] >= 2.25 for p, t in pairwise(stations))
    assert 4.7 < st["y"] < 31.3
    return design


def aisle_profile(station, style):
    """Seven (offset, height) samples from the nave to the outer copper lip."""
    terrace = style == "terrace"
    run = station["width"] + (1.08 if terrace else 0.30) - 5.84
    points = []
    for i in range(7):
        u = i / 6
        lift = 0.43 * u**6 if terrace else 0
        points.append((5.84 + run * u, station["edge"] + 1.6 * (1 - u) + lift))
    return points


def terrace_ledge(station, fraction):
    """Inner and outer endpoints of one projecting copper tier."""
    x = (1 - fraction) * 6.24
    z = station["peak"] - (station["peak"] - station["spring"]) * (1 - fraction)
    return (x, z + 0.42), (x + 1.21, z + 0.42 - 0.30)


def vault_curve(d, j):
    """Transverse section through the ribs, clipped below the roof skin."""
    v = d["stations"][j]
    b = d["bays"]
    row = d["roof"][b[j]["start"] if j < len(b) else -1]
    curve = []
    for k in range(-16, 17):
        u = abs(k / 16)
        h = v["spring"] - 2.20 + (v["peak"] - v["spring"]) * math.sqrt(max(0, 4 - (1 + u) ** 2) / 3)
        curve.append((6 * k / 16, min(row[abs(k) + 1] - 0.58, h)))
    return curve


def write_data(out, d, a):
    import csv

    (out / "design.json").write_text(json.dumps(d, indent=2), encoding="utf-8")
    with (out / "bays.csv").open("w", encoding="utf-8", newline="") as f:
        keys = [
            "index",
            "from_s",
            "to_s",
            "bass",
            "middle",
            "high",
            "strength",
            "lights",
            "start_m",
            "end_m",
            "width_m",
            "apex_m",
        ]
        writer = csv.DictWriter(f, fieldnames=keys, extrasaction="ignore")
        writer.writeheader()
        for i, b in enumerate(d["bays"]):
            x, y = d["stations"][i : i + 2]
            k = d["scale"]
            writer.writerow(
                dict(
                    b,
                    start_m=x["y"] * k,
                    end_m=y["y"] * k,
                    width_m=(x["width"] + y["width"]) * k,
                    apex_m=(x["peak"] + y["peak"]) * 0.5 * k,
                )
            )
    with (out / "spectrum.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            ["from_s", "to_s"] + [f"{32 * 2 ** ((j + 0.5) / 4):.1f}Hz" for j in range(32)]
        )
        for j, row in enumerate(a["levels"]):
            writer.writerow(
                [round(j * d["seconds"] / 120, 4), round((j + 1) * d["seconds"] / 120, 4)] + row
            )
