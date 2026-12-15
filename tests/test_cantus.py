"""No audio files, Blender installation, display or credentials required."""

import csv
import json
import math
import sys
import tempfile
import unittest
from itertools import pairwise
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from xml.etree import ElementTree

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import design
import drawings

import cantus
from check_project import entities

DEMO = json.loads((ROOT / "engine" / "example.json").read_text("utf-8"))


class SpectralTests(unittest.TestCase):
    """Stub just the audio decoder. Exercise the actual FFT and time binning."""

    def measure(self, signal):
        hz = design.RATE

        def stream(samples):
            return SimpleNamespace(
                specs=(hz, samples.shape[1]),
                length=len(samples),
                data=lambda: samples,
                limit=lambda a, b: stream(samples[round(hz * a) : round(hz * b)]),
            )

        aud = SimpleNamespace(Sound=SimpleNamespace(file=lambda _: stream(signal)))
        with patch.dict(sys.modules, {"aud": aud}):
            return design.analyze("test.wav")

    def test_antiphase_stereo_keeps_the_expected_band(self):
        t = np.arange(design.RATE * 2) / design.RATE
        for hz in (60, 537, 6500):
            with self.subTest(hz=hz):
                wave = np.sin(2 * np.pi * t * hz)
                result = self.measure(np.column_stack([wave, -wave]))
                levels = np.array(result["levels"])
                self.assertEqual(levels.shape, (120, 32))
                self.assertAlmostEqual(
                    levels[2:-2].mean(0).argmax(), 4 * math.log2(hz / 32) - 0.5, delta=0.7
                )
                self.assertEqual(result["seconds"], 2)

    def test_silent_input_rejected(self):
        with self.assertRaisesRegex(ValueError, "silent"):
            self.measure(np.zeros((design.RATE, 1)))

    def test_last_partial_block_keeps_its_signal(self):
        hz = design.RATE
        x = np.zeros((49 * hz, 1))
        x[-hz:, 0] = np.sin(2 * np.pi * 440 * np.arange(hz) / hz)
        a = np.array(self.measure(x)["levels"])
        self.assertGreater(a[-1].max(), 220)
        self.assertEqual(a[:110].max(), 0)


class DesignTests(unittest.TestCase):
    def test_example_contract(self):
        v = design.model(DEMO, "vault")
        t = design.model(DEMO, "terrace")
        self.assertEqual(v["crossing"], 7)
        self.assertAlmostEqual(v["stations"][7]["y"], 27.954, places=3)
        self.assertAlmostEqual(v["stations"][7]["time"], 90.83, places=2)
        self.assertGreater(v["top"], t["top"])
        self.assertEqual(v["bays"], t["bays"])
        self.assertEqual(v, design.model(DEMO))

    def test_design_bounds_across_map_styles_and_scales(self):
        rng = np.random.default_rng(67)
        maps = [
            np.zeros((120, 32)),
            np.full((120, 32), 255),
            rng.integers(0, 256, (120, 32)),
            DEMO["levels"],
        ]
        for index, levels in enumerate(maps):
            for scale in (0.5, 1, 2):
                for style in ("vault", "terrace"):
                    for n in range(7, 13):
                        with self.subTest(source=index, style=style, bays=n, scale=scale):
                            d = design.model(dict(levels=levels, seconds=120), style, n, scale)
                            self.assertEqual(len(d["stations"]), n + 1)
                            self.assertEqual(len(d["bays"]), n)
                            self.assertEqual(len(d["roof"]), 121)
                            self.assertTrue(np.isfinite(d["roof"]).all())
                            self.assertEqual(d["scale"], scale)
                            self.assertEqual(d["stations"][0]["y"], 0)
                            self.assertEqual(d["stations"][-1]["y"], 36)
                            self.assertEqual(d["stations"][-1]["time"], 120)
                            for a, b in pairwise(d["stations"]):
                                self.assertGreaterEqual(b["y"] - a["y"], 2.25)
                                self.assertGreater(b["time"], a["time"])
                            for i, st in enumerate(d["stations"]):
                                self.assertGreater(st["peak"], st["spring"])
                                self.assertGreater(st["spring"], st["edge"])
                                self.assertLessEqual(
                                    max(z for _, z in design.vault_curve(d, i)), st["peak"]
                                )

    def test_invalid_parameters_rejected(self):
        for kwargs in ({"n": 6}, {"n": 13}, {"scale": 0}, {"style": "missing"}):
            with self.assertRaises(ValueError):
                design.model(DEMO, **kwargs)
        for seconds in (0, -1, math.nan, math.inf):
            with self.assertRaises(ValueError):
                design.model({**DEMO, "seconds": seconds})
        for invalid in (np.ones((4, 32)), np.full((120, 32), np.nan), np.full((120, 32), 256)):
            with self.assertRaises(ValueError):
                design.model({**DEMO, "levels": invalid})


class DrawingTests(unittest.TestCase):
    def test_exchange_geometry_matches_schedule(self):
        for style, n, scale in [("vault", 9, 1), ("terrace", 7, 2), ("vault", 12, 0.5)]:
            with (
                self.subTest(style=style, bays=n, scale=scale),
                tempfile.TemporaryDirectory() as tmp,
            ):
                out = Path(tmp)
                d = design.model(DEMO, style, n, scale)
                design.write_data(out, d, DEMO)
                drawings.draw(out, d, DEMO)
                plan = list(entities(out / "Plan.dxf"))
                circles = {(v[10], v[20]) for tag, v in plan if tag == "CIRCLE"}
                required = {
                    (round(1000 * x * scale, 4), round(1000 * s["y"] * scale, 4))
                    for s in d["stations"]
                    for x in (-s["width"], -6, 6, s["width"])
                }
                self.assertEqual(required, circles)
                sheet = list(entities(out / "Blueprint.dxf"))
                self.assertGreater(len(sheet), len(plan))
                self.assertIn("A-DIMS", {v[8] for _, v in sheet})
                svg = ElementTree.parse(out / "Blueprint.svg")
                self.assertTrue(svg.getroot().tag.endswith("svg"))
                with (out / "bays.csv").open(encoding="utf-8", newline="") as f:
                    bays = list(csv.DictReader(f))
                self.assertEqual(len(bays), n)
                self.assertEqual(float(bays[-1]["end_m"]), 36 * scale)
                self.assertAlmostEqual(float(bays[-1]["to_s"]), d["seconds"], delta=0.001)
                with (out / "spectrum.csv").open(encoding="utf-8", newline="") as f:
                    spectrum = list(csv.reader(f))
                self.assertEqual(len(spectrum), 121)
                self.assertEqual(len(spectrum[0]), 34)
                self.assertEqual([int(x) for x in spectrum[1][2:]], DEMO["levels"][0])

    def test_damaged_drawing_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            broken = Path(tmp) / "broken.dxf"
            broken.write_text("0\nSECTION\n", encoding="ascii")
            with self.assertRaisesRegex(ValueError, "end marker"):
                list(entities(broken))

    def test_missing_recording_does_not_create_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "export"
            with self.assertRaises(FileNotFoundError):
                cantus.generate(Path(tmp) / "missing.flac", output=dest, blender=sys.executable)
            self.assertFalse(dest.exists())
