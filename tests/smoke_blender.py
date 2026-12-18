"""Exercise the full worker with the built-in spectrum and a calibration WAV."""

import json
import math
import struct
import sys
import tempfile
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from roof_check import check_roof

import cantus
import check_project


def build(folder, **options):
    try:
        return cantus.generate(output=folder, quality="draft", views=1, **options)
    except RuntimeError:
        for log in Path(folder).glob("*/diagnostics.txt"):
            print("\n".join(log.read_text("utf-8", errors="replace").splitlines()[-24:]))
        raise


def main():
    with tempfile.TemporaryDirectory(prefix="cantus smoke #{literal} ") as tmp:
        for style in ("vault", "terrace"):
            project = build(tmp, style=style)
            print(style, check_project.check(project))
            samples = check_roof(project, compare_obj=True)
            print(style, len(samples), "roof points matched between OBJ and sheet")
            for filename in (
                "Exterior.jpg",
                "Cantus.blend",
                "Building.obj",
                "Building.mtl",
                "Preview.png",
                "complete.json",
            ):
                if not (project / filename).is_file():
                    raise RuntimeError(f"Missing {filename}")
        source = Path(tmp) / "calibration #1.wav"
        rate = 24000
        with wave.open(str(source), "wb") as sound:
            sound.setparams((1, 2, rate, 0, "NONE", ""))
            samples = (round(12000 * math.sin(2 * math.pi * 347 * i / rate)) for i in range(rate))
            sound.writeframes(struct.pack(f"<{rate}h", *samples))
        project = build(tmp, style="vault", audio=source)
        data = json.loads((project / "design.json").read_text("utf-8"))
        assert math.isclose(data["seconds"], 1, abs_tol=0.001)
        assert not json.loads((project / "complete.json").read_text("utf-8"))["example"]
        print("Decoded PCM and verified exported project", check_project.check(project))


if __name__ == "__main__":
    main()
