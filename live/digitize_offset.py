"""Numeric extraction from Hoekstra et al., ICSV23, Fig. 3, right panels."""

import hashlib
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image

SOURCE = "https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf"
DIGEST = "7bba133a4579356c1135f86ff28f474e3bb191a1a4c1b436534ba3273c3345f3"


def locate(img, row, idx, cy):
    # Each panel has 8 rings of 12, then 6 of 22. Find the white disc
    # against its dark outline, independent of any model or colour reading.
    if row < 8:
        angle = [9.2, 27.7, 46.3, 65, 83, 100][abs(2 * idx - 11) // 2]
        radius = 192 + 42.25 * row
        sign = -1 if idx < 6 else 1
    else:
        angle = [4.6, 13.9, 23.5, 32.9, 42.3, 51.7, 61, 70.4, 79, 86.8, 94.8][
            abs(2 * idx - 21) // 2
        ]
        radius = 566 + 44.5 * (row - 8)
        sign = -1 if idx < 11 else 1
    a = np.radians(sign * angle)
    y, x = np.mgrid[-14:15, -14:15]
    y += round(cy - radius * np.cos(a))
    x += round(1013 + radius * np.sin(a))
    t = np.arange(24) * np.pi / 12

    def circle(r):
        xx = x[..., None] + np.rint(r * np.cos(t)).astype(int)
        yy = y[..., None] + np.rint(r * np.sin(t)).astype(int)
        return img[yy, xx].mean(axis=-1)

    score = circle(8) - circle(14)
    pos = np.unravel_index(score.argmax(), x.shape)
    assert score[pos] > 40 and min(pos) > 0 and max(pos) < 28, (row, idx, score[pos], pos)
    return int(x[pos]), int(y[pos])


def estimate(img, point, palette, bottom, top):
    x, y = point
    j, i = np.mgrid[-23:24, -23:24]
    pixels = img[y + j, x + i].astype(float)
    r = i * i + j * j
    ring = pixels[(r >= 18**2) & (r <= 22**2)]
    errors = ((ring[:, None, :] - palette[None, :, :]) ** 2).sum(axis=-1)
    matched = errors.min(axis=1) < 42**2
    if matched.sum() < 40:
        return None, None
    val = top - (top - bottom) * errors[matched].argmin(axis=1) / (len(palette) - 1)
    return round(float(np.median(val)), 2), round(
        float(np.percentile(val, 90) - np.percentile(val, 10)), 2
    )


def extract(source):
    assert hashlib.sha256(source.read_bytes()).hexdigest() == DIGEST
    with TemporaryDirectory() as folder:
        path = Path(folder) / "offset"
        subprocess.run(
            [
                "pdftoppm",
                "-png",
                "-f",
                "6",
                "-l",
                "6",
                "-singlefile",
                "-scale-to",
                "7880",
                "-x",
                "2696",
                "-y",
                "1540",
                "-W",
                "1900",
                "-H",
                "2200",
                str(source.resolve()),
                str(path),
            ],
            check=True,
        )
        rgb = np.array(Image.open(path.with_suffix(".png")).convert("RGB"))
    light = rgb.min(axis=2)
    pairs = json.loads(Path("docs/validation/eindhoven.json").read_text())["records"]
    records = []
    for k in range(14):
        for idx in range(12 if k < 8 else 22):
            p = pairs[len(records)]
            entry = dict(radius=p["radius"], degrees=p["degrees"])
            for key, cy, bottom, top, a, b in [
                ("t20", 873, 0.6, 2, 68, 978),
                ("c80", 1949, 2, 18, 1143, 2054),
            ]:
                mark = locate(light, k, idx, cy)
                palette = rgb[a:b:4, 86:93].mean(axis=1)
                value, spread = estimate(rgb, mark, palette, bottom, top)
                entry.update({key: value, key + "Spread": spread, key + "Pixel": mark})
            records.append(entry)
    for key in ("t20", "c80"):
        assert len(set(r[key + "Pixel"] for r in records)) == 228
    return dict(source=SOURCE, sha256=DIGEST, figure="3, S2, 500 and 1000 Hz", records=records)


if __name__ == "__main__":
    data = extract(Path(sys.argv[1]))
    dest = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("reports/offset.json")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    for k in ["t20", "c80"]:
        vals = [q[k] for q in data["records"] if q[k] is not None]
        print(k, len(vals), np.percentile(vals, [0, 25, 50, 75, 100]))
