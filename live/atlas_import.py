"""Verify reference GLBs in an isolated Blender background process."""

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

folder = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
if "--native" in sys.argv:
    catalog = json.loads((folder / "checks.json").read_text(encoding="utf-8"))
    assert [entry["id"] for entry in catalog] == ["pdf", "png", "musicxml", "mxl", "wav"]
elif "--creator" in sys.argv:
    catalog = json.loads((folder / "checks.json").read_text(encoding="utf-8"))["checks"]
    assert len({entry["id"] for entry in catalog}) == len(catalog) == 13
    assert any(entry["id"] == "hall" for entry in catalog)
else:
    catalog = json.loads((folder / "catalog.json").read_text(encoding="utf-8"))
    assert len(catalog) == 15
    assert {entry["id"] for entry in catalog if entry["building"] == "epidaurus"} == {
        "epidaurus",
        "epidaurus-three-centres",
    }
    assert (
        next(entry for entry in catalog if entry["id"] == "epidaurus-three-centres")["sampling"]
        == "ensemble"
    )
    assert len({entry["building"] for entry in catalog}) == 12
    assert {item["id"] for item in catalog if item["mode"] == "survey"} == {
        "hampi-survey",
        "cordoba-survey",
    }
checked = []
for entry in catalog:
    source = (folder / (entry["id"] + ".glb")).resolve()
    assert source.parent == folder
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source), merge_vertices=False)
    meshes = [item for item in bpy.context.scene.objects if item.type == "MESH"]
    assert meshes
    bounds = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
    extents = [max(p[i] for p in bounds) - min(p[i] for p in bounds) for i in (0, 2, 1)]
    assert all(
        math.isclose(x, y, abs_tol=0.0002) for x, y in zip(extents, entry["extents"], strict=True)
    )
    faces = sum(len(m.data.polygons) for m in meshes)
    assert faces == entry["tris"], entry["id"]
    assert all(m.data.materials and m.data.materials[0].use_nodes for m in meshes)
    area = sum(face.area for obj in meshes for face in obj.data.polygons)
    bad = sum(face.area < 1e-9 for obj in meshes for face in obj.data.polygons)
    assert math.isfinite(area) and area > 0
    checked.append(
        dict(
            id=entry["id"],
            extentsMetresYUp=extents,
            triangles=faces,
            materials=len(bpy.data.materials),
            nearZeroArea=bad,
        )
    )
result = dict(version=bpy.app.version_string, count=len(checked), surfaces=checked)
(folder / "blender-check.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
print("Checked", len(checked), "Cantus model imports")
assert not any(row["nearZeroArea"] for row in checked)
