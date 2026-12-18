"""Read back each style's copper roof in section and elevation."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import design
import drawings
from roof_check import check_roof

DEMO = json.loads((ROOT / "engine" / "example.json").read_text("utf-8"))


class RoofDrawingTests(unittest.TestCase):
    def test_sheet_follows_the_copper_lip_and_both_terrace_tiers(self):
        for style in ("vault", "terrace"):
            for bays, scale in ((7, 0.5), (9, 1.0), (12, 2.0)):
                with (
                    self.subTest(style=style, bays=bays, scale=scale),
                    tempfile.TemporaryDirectory() as tmp,
                ):
                    model = design.model(DEMO, style, bays, scale)
                    project = Path(tmp)
                    design.write_data(project, model, DEMO)
                    drawings.draw(project, model, DEMO)
                    check_roof(project)
