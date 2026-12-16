"""Read the classic export using its real schedules and CAD drawings."""

import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import design
import drawings

from check_project import check

DEMO = json.loads((ROOT / "engine" / "example.json").read_text("utf-8"))


def write_project(folder, style="vault", scale=1.0, analysis=DEMO):
    model = design.model(analysis, style=style, scale=scale)
    design.write_data(folder, model, analysis)
    drawings.draw(folder, model, analysis)
    # The checker only requires a size for the two Blender outputs.
    for name in ("Cantus.blend", "Building.obj"):
        (folder / name).write_bytes(bytes(5000))
    return model


class ProjectCheckTests(unittest.TestCase):
    def test_short_recording_allows_repeated_rounded_times(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            write_project(folder, analysis={**DEMO, "seconds": 0.001})
            for name in ("bays.csv", "spectrum.csv"):
                with (folder / name).open(encoding="utf-8") as file:
                    self.assertTrue(any(r["from_s"] == r["to_s"] for r in csv.DictReader(file)))
            self.assertIn("pier locations checked", check(folder))

    def test_csv_coverage_checks_every_interval(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            write_project(folder)
            for name in ("bays.csv", "spectrum.csv"):
                path = folder / name
                original = path.read_text("utf-8")
                rows = list(csv.DictReader(original.splitlines()))
                boundary = float(rows[1]["from_s"])
                cases = {
                    "nonfinite end": [(-1, "to_s", "nan")],
                    "nonfinite start": [(1, "from_s", "inf")],
                    "blank": [(1, "to_s", "")],
                    "late start": [(0, "from_s", 0.01)],
                    "gap": [(1, "from_s", boundary + 0.01)],
                    "overlap": [(1, "from_s", boundary - 0.01)],
                    "backward": [(1, "to_s", 0), (2, "from_s", 0)],
                    "shifted boundary": [(0, "to_s", boundary / 2), (1, "from_s", boundary / 2)],
                }
                for case, changes in cases.items():
                    with self.subTest(name=name, case=case):
                        changed = [row.copy() for row in rows]
                        for index, field, value in changes:
                            changed[index][field] = value
                        with path.open("w", encoding="utf-8", newline="") as file:
                            writer = csv.DictWriter(file, fieldnames=rows[0].keys())
                            writer.writeheader()
                            writer.writerows(changed)
                        with self.assertRaisesRegex(ValueError, "CSV coverage mismatch"):
                            check(folder)
                lines = original.splitlines(keepends=True)
                for changed_lines in (lines[:-1], lines + [lines[-1]]):
                    with self.subTest(name=name, rows=len(changed_lines) - 1):
                        path.write_text("".join(changed_lines), "utf-8")
                        with self.assertRaisesRegex(ValueError, "CSV coverage mismatch"):
                            check(folder)
                path.write_text(original, "utf-8")

    def test_generated_dimensions_round_trip_at_half_millimetres(self):
        # At scale 0.500125 the 36 m hall rounds from 18004.5 mm to 18004 mm.
        scales = (0.5, 0.500125, 18011.5 / 36000, 18018.5 / 36000, 1.0, 1.5, 2.0)
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for style in ("vault", "terrace"):
                for scale in scales:
                    with self.subTest(style=style, scale=scale):
                        write_project(folder, style, scale)
                        self.assertIn("pier locations checked", check(folder))

    def test_embedded_digits_do_not_validate_principal_dimensions(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            model = write_project(folder)
            sheet = folder / "Blueprint.dxf"
            original = sheet.read_text("ascii")
            height = str(round(model["top"] * 1000))
            for label, wrong in (("TOTAL  36000", "TOTAL  136000"), (height, height + "0")):
                with self.subTest(label=label):
                    marker = f"\n1\n{label}\n"
                    self.assertEqual(original.count(marker), 1)
                    sheet.write_text(original.replace(marker, f"\n1\n{wrong}\n"), "ascii")
                    with self.assertRaisesRegex(ValueError, "Missing principal dimensions"):
                        check(folder)
