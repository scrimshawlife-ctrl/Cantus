"""Run inside Blender. Test distro builds with and without Open Image Denoise."""

import json
import sys
from pathlib import Path

import _cycles

root = Path(__file__).resolve().parents[1] / "engine"
sys.path.insert(0, str(root))
import design
import scene

sample = json.loads((root / "example.json").read_text(encoding="utf-8"))
building = design.model(sample, "vault", 9, 1)
available = _cycles.with_openimagedenoise
print("Cycles Open Image Denoise available", available)
try:
    for supported in (False, True):
        _cycles.with_openimagedenoise = supported
        view, *_ = scene.studio(building, "test")
        assert view.render.engine == "CYCLES"
        assert view.cycles.use_denoising == supported
        if supported:
            assert view.cycles.denoiser == "OPENIMAGEDENOISE"
finally:
    _cycles.with_openimagedenoise = available
print("Checked both Cycles configurations")
