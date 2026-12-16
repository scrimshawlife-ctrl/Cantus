"""Re-open only a Cantus Live surface export in a clean, offline Blender process.

Usage in Blender background mode: --python live/blender_session.py -- mesh.obj new_folder
"""

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

PALETTE = {
    "stone": ((0.57, 0.44, 0.31), 0.56, 0, 0),
    "trim": ((0.78, 0.46, 0.16), 0.31, 0.74, 0),
    "dark": ((0.04, 0.07, 0.1), 0.39, 0.17, 0),
    "glass": ((1.0, 0.83, 0.57), 0.35, 0.1, 3.5),
    "glow": ((1.0, 0.49, 0.13), 0.3, 0.0, 23),
    "floor": ((0.06, 0.086, 0.10), 0.22, 0.22, 0),
}


def material(name):
    color, rough, metallic, light = PALETTE[name]
    mat = bpy.data.materials.new("Cantus | " + name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    if light:
        bsdf.inputs["Emission Color"].default_value = (*color, 1)
        bsdf.inputs["Emission Strength"].default_value = light
    return mat


def verify(file):
    """Constrain the import to the actual nonindexed triangle subset."""
    count = faces = 0
    groups = {}
    if file.stat().st_size > 140 * 1024**2 or file.suffix.lower() != ".obj":
        raise ValueError("Use a Cantus Live OBJ export under 140 MiB.")
    with file.open(encoding="ascii") as stream:
        if not stream.readline(180).startswith("# Cantus Live | metres | Y up |"):
            raise ValueError("Missing Cantus Live header")
        for line in stream:
            row = line.split()
            if len(line) > 180 or not row:
                raise ValueError("Invalid row")
            if row[0] == "o" and len(row) == 2 and row[1] in PALETTE and row[1] != "floor":
                group = row[1]
                if group in groups or count != faces * 3:
                    raise ValueError("Invalid group boundary")
                groups[group] = 0
            elif groups and row[0] == "v" and len(row) == 4:
                if not all(math.isfinite(v) and abs(v) < 100 for v in map(float, row[1:])):
                    raise ValueError("Position out of range")
                count += 1
                if count > 1500000:
                    raise ValueError("Vertex budget exceeded")
            elif groups and row[0] == "f" and len(row) == 4:
                if list(map(int, row[1:])) != list(range(faces * 3 + 1, faces * 3 + 4)):
                    raise ValueError("Invalid triangle")
                faces += 1
                groups[group] += 1
                if faces * 3 > count:
                    raise ValueError("Missing vertex")
            else:
                raise ValueError("Unexpected OBJ record")
    if count != faces * 3 or not groups or not all(groups.values()):
        raise ValueError("Incomplete mesh")
    return groups


def main(file, target):
    groups = verify(file)
    target.mkdir(parents=True, exist_ok=False)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.obj_import(
        filepath=str(file), forward_axis="NEGATIVE_Z", up_axis="Y", use_split_objects=True
    )
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    result = {}
    for obj in scene.objects:
        key = obj.name
        mesh = obj.data
        if mesh.validate(verbose=False):
            raise ValueError("Blender corrected imported mesh data")
        smallest = min(face.area for face in mesh.polygons)
        if smallest <= 0:
            raise ValueError("Degenerate triangle")
        result[key] = len(mesh.polygons)
        mesh.materials.clear()
        mesh.materials.append(material(key))
        obj["minimum_triangle_area"] = smallest
    if result != groups:
        raise ValueError(f"Triangle group mismatch {result!r} {groups!r}")
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 24, -0.012))
    floor = bpy.context.object
    floor.name = "Stage | reflective floor"
    floor.scale = (28, 52, 1)
    floor.data.materials.append(material("floor"))
    bpy.ops.object.camera_add(location=(0, 1.6, 2.26))
    cam = scene.camera = bpy.context.object
    cam.data.lens = 19
    cam.rotation_euler = Vector((0, 1, 0.28)).to_track_quat("-Z", "Y").to_euler()
    world = scene.world = bpy.data.worlds.new("Evening vault")
    world.color = (0.14, 0.24, 0.4)
    for i in range(5):
        bpy.ops.object.light_add(type="AREA", location=(0, 4 + i * 9, 11.6))
        light = bpy.context.object.data
        light.energy = 1100
        light.size = 7
        light.color = (0.95, 0.79, 0.61)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x, scene.render.resolution_y = 1440, 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = "//Interior.png"
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
            area.spaces.active.shading.color_type = "MATERIAL"
    native = target / "Cantus Live.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(native), compress=True)
    bpy.ops.wm.open_mainfile(filepath=str(native), load_ui=False)
    restored = {o.name: len(o.data.polygons) for o in bpy.context.scene.objects if o.name in groups}
    if restored != groups:
        raise ValueError("Read-back mismatch")
    (target / "mesh.json").write_text(json.dumps(groups, indent=2), encoding="utf-8")
    print("Cantus Live | triangles after Blender reopen", restored)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    if not bpy.app.background or len(sys.argv[sys.argv.index("--") + 1 :]) != 2:
        raise ValueError("Run in a fresh background Blender with an OBJ file and a new directory.")
    main(*(Path(p).resolve() for p in sys.argv[sys.argv.index("--") + 1 :]))
