"""Check the drawing against roof dimensions and the actual Blender OBJ when available."""

import json
import math

from check_project import entities


def check_roof(project, *, compare_obj=False):
    design = json.loads((project / "design.json").read_text("utf-8"))
    stations = design["stations"]
    terrace = design["style"] == "terrace"
    scale = design["scale"] * 1000
    lines = [
        v for kind, v in entities(project / "Blueprint.dxf") if kind == "LINE" and v[8] == "A-ROOF"
    ]
    # Sheet baseline, elevation origin and A-A axis in the plotted millimetre system.
    baseline = 580 / 12.9 * scale
    origin = (425 / 12.9 - 18) * scale
    cut = 1090 / 12.9 * scale

    def require_segment(a, b):
        for v in lines:
            p, q = (v[10], v[20]), (v[11], v[21])
            if (
                min(max(math.dist(a, p), math.dist(b, q)), max(math.dist(a, q), math.dist(b, p)))
                < 0.01
            ):
                return
        raise ValueError(f"Missing roof line in Blueprint.dxf between {a} and {b} mm")

    samples = []
    station = stations[design["crossing"]]
    # Independently specify the stepped hall's upturned edge. A straight chord
    # between the right endpoints would still miss the intermediate folds.
    for sign in (-1, 1):
        prior = None
        for i in range(7) if terrace else (0, 6):
            u = i / 6
            outer = station["width"] + (1.08 if terrace else 0.30)
            x = sign * (5.84 * (1 - u) + outer * u)
            z = station["edge"] + 1.6 * (1 - u) + (0.43 * u**6 if terrace else 0)
            samples.append((x, station["y"], z))
            point = cut + x * scale, baseline + z * scale
            if prior:
                require_segment(prior, point)
            prior = point

    for tier in [None, 0.37, 0.68] if terrace else [None]:
        prior = None
        for st in stations:
            if tier is None:
                x = st["width"] + (1.08 if terrace else 0.30)
                z = st["edge"] + (0.43 if terrace else 0)
            else:
                x = 6.24 * (1 - tier) + 1.21
                z = st["spring"] + (st["peak"] - st["spring"]) * tier + 0.12
            samples.append((x, st["y"], z))
            point = origin + st["y"] * scale, baseline + z * scale
            if prior:
                require_segment(prior, point)
            prior = point

    if compare_obj:
        # OBJ uses Y up and -Z along the hall. Compare in millimetres.
        by_station = {round(y * scale): [] for _, y, _ in samples}
        with (project / "Building.obj").open(encoding="utf-8") as stream:
            for line in stream:
                if line.startswith("v "):
                    x, z, back = map(float, line.split()[1:4])
                    key = round(-back * 1000)
                    for candidate in (key, key - 1, key + 1):
                        if candidate in by_station:
                            by_station[candidate].append((x * 1000, -back * 1000, z * 1000))
                            break
        for x, y, z in samples:
            p = x * scale, y * scale, z * scale
            if not any(math.dist(p, q) < 0.01 for q in by_station[round(p[1])]):
                raise ValueError(f"Missing roof vertex in Building.obj at {p} mm")
    return samples
