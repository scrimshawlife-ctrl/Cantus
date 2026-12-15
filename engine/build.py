"""The worker runs only inside Blender in background mode."""

import json
import sys
import time
import traceback
from pathlib import Path

import bpy

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import design
import drawings
import scene

from check_project import check


def run(job):
    tic = time.monotonic()
    out = Path(job["folder"])
    if not out.is_dir():
        raise ValueError("Destination folder was not created")
    if job["audio"]:
        print("CANTUS | Measuring the local recording", flush=True)
        try:
            a = design.analyze(job["audio"])
        except Exception as e:
            raise ValueError(
                f"Cannot analyze this recording. Try a local WAV, FLAC or MP3. {e}"
            ) from e
    else:
        print("CANTUS | Loading the example spectrum", flush=True)
        a = json.loads((HERE / "example.json").read_text("utf-8"))
    print("CANTUS | Resolving bay spacing and heights", flush=True)
    d = design.model(a, job["style"], job["bays"], job["scale"])
    design.write_data(out, d, a)
    drawings.draw(out, d, a)
    print("CANTUS | CAD drawings finished. Building the mesh", flush=True)
    scene.export(d, out, job["quality"], job["views"])
    print("CANTUS | Checking the exported files", flush=True)
    for name in ["Exterior", "Aerial", "Entrance"][: job["views"]]:
        image = bpy.data.images.load(str(out / (name + ".jpg")), check_existing=False)
        if image.size[:] != tuple(
            [bpy.context.scene.render.resolution_x, bpy.context.scene.render.resolution_y]
        ):
            raise RuntimeError("Unexpected image dimensions.")
        if name == "Exterior":
            image.scale(576, 324)
            image.filepath_raw = str(out / "Preview.png")
            image.file_format = "PNG"
            image.save()
        bpy.data.images.remove(image)
    for f in [
        "Blueprint.dxf",
        "Plan.dxf",
        "Cantus.blend",
        "Building.obj",
        "Building.mtl",
        "Blueprint.svg",
        "Preview.png",
    ]:
        if (out / f).stat().st_size < 200:
            raise RuntimeError(f"Incomplete export {f}")
    article = "Vaulted" if job["style"] == "vault" else "Terraced"
    title = (
        "a local recording"
        if job["audio"]
        else "a synthesized adaptation of Bach's Prelude in C major, BWV 846 (Franz Kroll, 1866 edition)"
    )
    notes = f"""CANTUS    /    {article} hall
This concept was generated from {title}.
The recording lasts {d["seconds"]:.2f} seconds. No audio is stored in this project.

The plan follows recording time along +Y. The entrance is at (0,0) and finished floor is at Z=0.
The CAD drawings use millimetres and the Blender model uses metres. Multiply the base dimensions in design.json by {d["scale"]:.3f}.
The central hall spans {36 * d["scale"]:.2f} m in length. The finial reaches {d["top"] * d["scale"]:.2f} m.
The tower stands at station {d["crossing"] + 1}, corresponding to {d["stations"][d["crossing"]]["time"]:.2f} seconds.
The drawings are a concept study. Engineering, construction details, accessibility, egress and code review remain open.

Exterior.jpg is the public image. The images include no recording, local paths or track names.
Open Blueprint.svg in a browser for the illustrated sheet, or edit Blueprint.dxf and Plan.dxf in CAD.
Open Cantus.blend in Blender for the staged scene. Keep Building.obj and Building.mtl together.
See bays.csv for a direct link from audio times to the generated dimensions.
spectrum.csv contains the 120 by 32 normalized spectral map. Values range from 0 to 255.

Suggested image description
A {article.lower()} hall on a stone platform in water. A lit walkway leads to the entrance.
{len(d["bays"])} bays carry an undulating teal roof toward a tower with a glowing lantern.
"""
    (out / "Project.txt").write_text(notes, encoding="utf-8")
    print(check(out), flush=True)
    (out / "complete.json").write_text(
        json.dumps(
            dict(
                blender=bpy.app.version_string,
                seconds=round(time.monotonic() - tic, 2),
                style=job["style"],
                quality=job["quality"],
                views=job["views"],
                example=not bool(job["audio"]),
            ),
            indent=2,
        ),
        encoding="utf-8",
    )
    print("CANTUS | Done", flush=True)


if __name__ == "__main__":
    params = json.loads(Path(sys.argv[sys.argv.index("--") + 1]).read_text("utf-8"))
    try:
        run(params)
    except Exception as e:
        (Path(params["folder"]) / "error.txt").write_text(str(e), encoding="utf-8")
        traceback.print_exc()
        raise
