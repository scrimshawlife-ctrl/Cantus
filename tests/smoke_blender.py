"""Run the full local worker with the precomputed spectrum in temporary folders."""

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import cantus
import check_project


def main():
    with tempfile.TemporaryDirectory(prefix="cantus smoke #{literal} ") as tmp:
        for style in ("vault", "terrace"):
            project = cantus.generate(output=tmp, style=style, quality="draft", views=1)
            print(style, check_project.check(project))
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


if __name__ == "__main__":
    main()
