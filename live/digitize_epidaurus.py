"""Read the measured panels of Fig. 8, ICSV23 part 3. No scan or audio is written to the release."""

import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image

SOURCE = "https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf"
SHA256 = "d97985d24ec0eaf791e1e4377bef27a5f8c6fa447c326f745aa23a3c80a3df0d"


def sample(pixels, center, bar, bottom, top, radius, angle):
    # Match colours to this panel's color bar. Exclude white dots, outlines and text.
    a = math.radians(angle)
    x = round(center[0] + radius * math.sin(a))
    y = round(center[1] - radius * math.cos(a))
    yy, xx = np.mgrid[-18:19, -18:19]
    radius2 = xx**2 + yy**2
    palette = pixels[129:706, bar - 3 : bar + 4].mean(axis=1)
    patch = pixels[y - 18 : y + 19, x - 18 : x + 19]
    marker = (radius2 <= 6**2) & (patch.min(axis=2) > 180)
    ring = patch[(radius2 >= 13**2) & (radius2 <= 18**2)]
    # Quantised RGB lookup, robust against small compression artefacts.
    bins = np.arange(len(palette), step=3)
    error = ((ring[:, None, :] - palette[None, bins, :]) ** 2).sum(axis=-1)
    good = error.min(axis=1) < 42**2
    indices = bins[error[good].argmin(axis=1)]
    assert marker.sum() > 20, (x, y, len(indices), marker.sum())
    if len(indices) < 40:
        return None, None
    values = top - (top - bottom) * indices / (len(palette) - 1)
    return float(np.median(values)), float(np.percentile(values, 90) - np.percentile(values, 10))


def extract(source):
    if hashlib.sha256(source.read_bytes()).hexdigest() != SHA256:
        raise ValueError("Get the original PDF identified by the recorded checksum.")
    with TemporaryDirectory() as folder:
        path = Path(folder) / "figure"
        subprocess.run(
            [
                "pdftoppm",
                "-png",
                "-f",
                "7",
                "-l",
                "7",
                "-singlefile",
                "-scale-to",
                "7560",
                "-x",
                "550",
                "-y",
                "3080",
                "-W",
                "4170",
                "-H",
                "840",
                str(source.resolve()),
                str(path),
            ],
            check=True,
        )
        pixels = np.array(Image.open(path.with_suffix(".png")).convert("RGB"), dtype=float)
    records = []
    # Fitted to plot marker locations, independent of their colours. Distances are
    # inferred from spacing and the plan scale. They are not survey coordinates.
    rings = [
        124.4,
        153.8,
        182.7,
        211.7,
        240.7,
        269.7,
        298.6,
        328,
        356.9,
        377.5,
        398.1,
        418.9,
        439.7,
        460.4,
    ]
    for k, radius in enumerate(rings):
        bearings = range(-99, 100, 18) if k < 8 else [i * 9 - 94.5 for i in range(22)]
        for az in bearings:
            t, dt = sample(pixels, (584, 626), 1250, 0.8, 1.8, radius, az)
            c, dc = sample(pixels, (3376, 623), 4042, 0, 15, radius, az)
            records.append(
                dict(
                    radius=15 + 3.5 * k if k < 8 else 43 + 2.5 * (k - 8),
                    degrees=az,
                    t20=None if t is None else round(t, 2),
                    c80=None if c is None else round(c, 1),
                    tSpread=None if dt is None else round(dt, 2),
                    cSpread=None if dc is None else round(dc, 1),
                )
            )
    assert len(records) == 228
    return dict(
        source=SOURCE,
        sha256=SHA256,
        figure="8, upper panels, S1, 500 and 1000 Hz",
        note="Colour estimates near marker centres. C80 saturates at 15 dB. Locations and contours are approximate. Spreads are local 90th minus 10th percentiles.",
        records=records,
    )


if __name__ == "__main__":
    data = extract(Path(sys.argv[1]))
    dest = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("reports/eindhoven.json")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    for k in ["t20", "c80", "tSpread", "cSpread"]:
        print(
            k,
            np.percentile(
                [q[k] for q in data["records"] if q[k] is not None], [0, 25, 50, 75, 100]
            ),
        )
