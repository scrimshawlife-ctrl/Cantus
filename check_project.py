"""Read back a finished Cantus project. Uses standard Python, no CAD plug-ins."""

import csv
import json
import math
import sys
from pathlib import Path
from xml.etree import ElementTree as ET


def entities(file):
    vals = file.read_text("ascii").splitlines()
    if len(vals) % 2:
        raise ValueError("DXF has an incomplete group pair")
    groups = [(int(vals[i]), vals[i + 1]) for i in range(0, len(vals), 2)]
    if groups[-1] != (0, "EOF"):
        raise ValueError("Missing DXF end marker")
    if groups[groups.index((9, "$INSUNITS")) + 1] != (70, "4"):
        raise ValueError("Expected millimetres")
    start = groups.index((2, "ENTITIES")) + 1
    layers = {groups[k + 1][1] for k, t in enumerate(groups[:start]) if t == (0, "LAYER")}
    while start < len(groups):
        tag, kind = groups[start]
        if tag != 0:
            raise ValueError("Malformed DXF entity")
        if kind == "ENDSEC":
            return
        start += 1
        items = {}
        while start < len(groups) and groups[start][0] != 0:
            code, val = groups[start]
            items[code] = val
            start += 1
        if items[8] not in layers:
            raise ValueError("Unknown drawing layer")
        if kind not in ("CIRCLE", "TEXT", "LINE"):
            raise ValueError("Unexpected drawing element")
        for key in (10, 20, 11, 21) if kind == "LINE" else (10, 20, 40):
            items[key] = float(items[key])
            if not math.isfinite(items[key]):
                raise ValueError("Non-finite coordinates")
        if kind == "CIRCLE" and items[40] <= 0:
            raise ValueError("Empty circle")
        if kind == "LINE" and (items[10], items[20]) == (items[11], items[21]):
            raise ValueError("Empty line")
        if kind == "TEXT" and not items[1]:
            raise ValueError("Empty annotation")
        yield kind, items
    raise ValueError("Missing DXF end section")


def _check_coverage(path, expected_ends):
    previous = 0.0
    count = 0
    with path.open("r", encoding="utf-8", newline="") as file:
        for count, row in enumerate(csv.DictReader(file), 1):
            error = f"CSV coverage mismatch in {path.name} at interval {count}"
            try:
                start, end = float(row["from_s"]), float(row["to_s"])
            except (KeyError, TypeError, ValueError) as exc:
                raise ValueError(error) from exc
            # Adjacent intervals share a rounded boundary, even on sub-millisecond clips.
            if start != previous or not math.isfinite(end) or end < start:
                raise ValueError(error)
            if count > len(expected_ends) or end != expected_ends[count - 1]:
                raise ValueError(error)
            previous = end
    if count != len(expected_ends):
        raise ValueError(
            f"CSV coverage mismatch in {path.name} (expected {len(expected_ends)} rows)"
        )


def check(folder):
    folder = Path(folder)
    d = json.loads((folder / "design.json").read_text("utf-8"))
    seconds = d["seconds"]
    bay_ends = [bay["to_s"] for bay in d["bays"]]
    if not math.isfinite(seconds) or seconds <= 0 or not bay_ends:
        raise ValueError("CSV coverage mismatch (invalid project duration or bay count)")
    if abs(bay_ends[-1] - seconds) > 0.002:
        raise ValueError("CSV coverage mismatch between bay schedule and project duration")
    _check_coverage(folder / "bays.csv", bay_ends)
    _check_coverage(folder / "spectrum.csv", [round(i * seconds / 120, 4) for i in range(1, 121)])
    plan = list(entities(folder / "Plan.dxf"))
    board = list(entities(folder / "Blueprint.dxf"))
    points = [(v[10], v[20]) for kind, v in plan if kind == "CIRCLE"]
    scale = d["scale"] * 1000
    for st in d["stations"]:
        for x in [-st["width"], -6, 6, st["width"]]:
            err = min(math.hypot(xx - scale * x, yy - scale * st["y"]) for xx, yy in points)
            if err > 0.01:
                raise ValueError(f"Plan differs at {x} m and {st['y']} m")
    labels = {v[1] for kind, v in board if kind == "TEXT" and v[8] == "A-DIMS"}
    # Match drawings.draw's operation order at half-millimetre rounding boundaries.
    height = str(round(d["top"] * d["scale"] * 1000))
    length = f"TOTAL  {round(36.0 * d['scale'] * 1000)}"
    if height not in labels or length not in labels:
        raise ValueError("Missing principal dimensions")
    root = ET.parse(folder / "Blueprint.svg").getroot()
    if not root.tag.endswith("svg"):
        raise ValueError("Invalid SVG")
    if (folder / "Cantus.blend").stat().st_size < 5000 or (
        folder / "Building.obj"
    ).stat().st_size < 5000:
        raise ValueError("Missing model")
    for jpg in folder.glob("*.jpg"):
        content = jpg.read_bytes()
        if (
            not content.startswith(b"\xff\xd8")
            or not content.endswith(b"\xff\xd9")
            or len(content) > 5000000
        ):
            raise ValueError(f"Check the JPEG encoding or size of {jpg.name}")
    return f"{len(plan)} plan entities, {len(board)} sheet entities, {len(d['stations']) * 4} pier locations checked"


if __name__ == "__main__":
    for folder in sys.argv[1:]:
        print(folder, check(folder))
