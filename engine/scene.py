"""Cantus studio. Geometry is independent of the render settings."""

import random
import time
from itertools import pairwise
from math import cos, pi, sin, tau

import bpy
from bpy_extras.object_utils import world_to_camera_view
from geometry import Mesh, architecture
from mathutils import Vector


def materials():
    def material(name, c, rough, metal=0, emission=0, grain=0):
        m = bpy.data.materials.new(name)
        m.diffuse_color = (*c, 1)
        m.use_nodes = True
        tree = m.node_tree
        bs = tree.nodes.get("Principled BSDF")
        pin = bs.inputs
        pin["Base Color"].default_value = (*c, 1)
        pin["Roughness"].default_value = rough
        pin["Metallic"].default_value = metal
        if emission:
            pin["Emission Color"].default_value = (*c, 1)
            pin["Emission Strength"].default_value = emission
        if grain:
            coord = tree.nodes.new("ShaderNodeTexCoord")
            tex = tree.nodes.new("ShaderNodeTexNoise")
            tex.inputs["Scale"].default_value = abs(grain)
            tex.inputs["Detail"].default_value = 4
            tree.links.new(coord.outputs["Object"], tex.inputs["Vector"])
            if grain > 0:
                ramp = tree.nodes.new("ShaderNodeValToRGB")
                for elem, k, pos in zip(
                    ramp.color_ramp.elements, [0.60, 1.21], [0.22, 0.75], strict=True
                ):
                    elem.position = pos
                    elem.color = tuple(t * k for t in c) + (1,)
                tree.links.new(tex.outputs["Fac"], ramp.inputs[0])
                tree.links.new(ramp.outputs["Color"], pin["Base Color"])
            bump = tree.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = 0.16 if grain > 0 else 0.45
            bump.inputs["Distance"].default_value = 0.055 if grain > 0 else 0.048
            tree.links.new(tex.outputs["Fac"], bump.inputs["Height"])
            tree.links.new(bump.outputs["Normal"], pin["Normal"])
        return m

    return {
        entry[0]: material(*entry)
        for entry in [
            ("Ashlar", (0.59, 0.46, 0.32), 0.81, 0, 0, 2.8),
            ("Travertine", (0.86, 0.74, 0.54), 0.64, 0, 0, 3.3),
            ("Paving", (0.31, 0.27, 0.24), 0.52, 0, 0, 2.2),
            ("Copper", (0.044, 0.191, 0.206), 0.37, 0.57, 0, 1.6),
            ("Brass", (0.80, 0.41, 0.108), 0.26, 0.73),
            ("Bronze", (0.106, 0.063, 0.036), 0.45, 0.61),
            ("Honey", (1, 0.48, 0.102), 0.3, 0.13, 2.7),
            ("Amber", (1, 0.21, 0.044), 0.32, 0.15, 2.45),
            ("Opal", (1, 0.745, 0.31), 0.4, 0.12, 2.65),
            ("Lapis", (0.11, 0.33, 0.63), 0.22, 0.24, 0.96),
            ("Pool", (0.022, 0.081, 0.099), 0.135, 0.72, 0, -1.21),
            ("Basalt", (0.071, 0.084, 0.094), 0.60, 0, 0, 1.0),
            ("Cypress", (0.031, 0.079, 0.053), 0.84, 0, 0, 3.8),
            ("Hills", (0.128, 0.194, 0.218), 0.98, 0, 0.24),
            ("Far", (0.285, 0.389, 0.486), 1, 0, 0.38),
            ("Distant", (0.48, 0.562, 0.618), 1, 0, 0.51),
            ("Shadow", (0.032, 0.038, 0.044), 0.74),
            ("Ochre", (0.63, 0.215, 0.049), 0.78),
        ]
    }


def site(M, W):
    rnd = random.Random(724)
    box = M.box
    rod = M.rod
    tap = M.taper
    M.group = "90 Plaza"
    box("Pool", 0, 0, -1.54, 860, 860, 0.44)
    box("Basalt", 0, 18, -1.83, 2 * W + 10, 47, 0.81)
    for j in range(10):
        for i in range(4):
            box("Paving", (i - 1.5) * 2.29, -6.29 - 1.9 * j, -1.42, 2.27, 1.88, 0.45)
    for i in (-1, 1):
        box("Basalt", i * 4.68, -14.83, -1.38, 0.32, 19, 0.52)
        box("Brass", i * 4.68, -14.83, -0.857, 0.035, 19, 0.04)
        for j in range(9):
            x, y = i * 4.68, -6.33 - 2 * j
            box("Bronze", x, y, -0.86, 0.26, 0.28, 0.32)
            box("Honey", x, y, -0.54, 0.16, 0.19, 0.21)
            box("Brass", x, y, -0.33, 0.23, 0.26, 0.046)
        for k in range(23):
            box("Paving", i * (W + 3.55), -3.87 + 2 * k, -1.16, 2.68, 1.98, 0.18)
        for k in range(8):
            x = i * (W + 4.52)
            y = 1 + k * 5
            box("Bronze", x, y, -1, 0.35, 0.35, 0.36)
            box("Honey", x, y, -0.64, 0.23, 0.23, 0.48)
            box("Brass", x, y, -0.16, 0.38, 0.38, 0.065)
    M.group = "91 Grove"

    def tree(x, y, h):
        tap("Bronze", x, y, -1.15, 0.17, 0.11, h * 0.43, 7)
        rings = 17
        nn = 13
        prev = None
        for j in range(rings + 1):
            u = j / rings
            z = -1 + h * (0.13 + 0.87 * u)
            r = h * 0.115 * (0.025 + sin(pi * u**0.69) ** 0.74) * (1 - 0.29 * u)
            pts = []
            for k in range(nn):
                a = tau * (k + 0.19 * j) / nn
                t = r * rnd.uniform(0.82, 1.18)
                pts.append((x + t * cos(a), y + t * sin(a), z + rnd.uniform(-0.16, 0.16)))
            if prev:
                for k in range(nn):
                    M.face("Cypress", prev[k - 1], pts[k - 1], pts[k], prev[k])
            prev = pts

    for j in range(19):
        tree(-W - 4 - rnd.uniform(0.2, 1.2), -2 + j * 2.5, rnd.uniform(5.8, 10.3))
    for j in range(14):
        tree(-W - 5 + j * 2.31, 40.4 + rnd.uniform(-1, 1), rnd.uniform(4.5, 10.5))
    for j in range(5):
        tree(W + 4, 22 + j * 4.4, rnd.uniform(3.4, 6.2))
    # A distant, layered silhouette leaves the skyline readable.
    M.group = "92 Landscape"
    for band in range(3):
        length = 130 + 78 * band
        points = []
        for j in range(650):
            a = tau * j / 649
            mag = 4.1 + band * 3.25
            h = mag * (
                1
                + 0.63 * sin(11 * a + band * 3)
                + 0.28 * cos(23 * a + band)
                + 0.14 * sin(57 * a)
                + rnd.uniform(-0.09, 0.09)
            )
            points.append((length * cos(a), length * sin(a), h))
        for p, q in pairwise(points):
            M.face(["Hills", "Far", "Distant"][band], p, q, (q[0], q[1], -2), (p[0], p[1], -2))
    M.group = "93 Figures"
    for j, (x, y, z) in enumerate(
        [
            (-1, -2.12, -0.23),
            (-0.38, -2.43, -0.32),
            (1.6, -8.16, -0.97),
            (W + 2.89, 8.24, -0.98),
            (W + 3.23, 8.85, -0.98),
            (-2.36, -14.15, -0.97),
        ]
    ):
        h = rnd.uniform(0.92, 1.05)
        cloth = "Ochre" if j in [1, 3] else "Shadow"
        for s in [-1, 1]:
            rod(
                "Shadow",
                (x + s * 0.09, y + s * 0.1, z + 0.07),
                (x + s * 0.07, y, z + h * 0.84),
                0.072,
            )
            rod(
                cloth,
                (x + s * 0.19, y, z + h * 1.35),
                (x + s * 0.23, y + s * 0.1, z + h * 0.84),
                0.063,
            )
        tap(cloth, x, y, z + 0.55 * h, 0.22, 0.155, 0.47 * h, 10)
        tap(cloth, x, y, z + h, 0.153, 0.21, 0.33 * h, 10)
        tap(cloth, x, y, z + h * 1.33, 0.21, 0.084, 0.12 * h, 10)
        tap("Bronze", x, y, z + 1.44 * h, 0.093, 0.137, 0.17 * h, 10)
        tap("Shadow", x, y, z + 1.6 * h, 0.14, 0.08, 0.121 * h, 10)


def object_in_scene(name, data):
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    return o


def studio(d, quality):
    import _cycles

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    M = Mesh(materials())
    W = architecture(d, M)
    site(M, W)
    scale = d["scale"]
    verts = M.build(scale)
    scene["Cantus geometry"] = d["style"]
    scene["Audio seconds"] = d["seconds"]
    scene["Drawing units"] = "metres"
    print("GEOMETRY", verts, "vertices", len(M.parts), "mesh batches", flush=True)
    render = scene.render
    render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    render.threads_mode = "FIXED"
    render.threads = max(1, min(28, (__import__("os").cpu_count() or 4) - 2))
    render.resolution_percentage = 100
    size, samples = {"test": (800, 3), "draft": (1280, 6), "share": (1920, 16), "fine": (2560, 40)}[
        quality
    ]
    render.resolution_x = size
    render.resolution_y = round(size * 9 / 16)
    render.image_settings.file_format = "JPEG"
    render.image_settings.quality = 94
    render.image_settings.color_mode = "RGB"
    render.film_transparent = False
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    # Some distribution builds include CPU Cycles without the OIDN library.
    scene.cycles.use_denoising = _cycles.with_openimagedenoise
    if scene.cycles.use_denoising:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    else:
        print("CANTUS | Open Image Denoise unavailable. Rendering without denoising.", flush=True)
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.046
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 0.16
    world = scene.world = bpy.data.worlds.new("High valley | late light")
    world.use_nodes = True
    tr = world.node_tree
    nodes = tr.nodes
    links = tr.links
    bg = nodes.get("Background")
    bg.inputs[1].default_value = 0.58
    coord = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    mult = nodes.new("ShaderNodeMath")
    mult.operation = "MULTIPLY"
    mult.inputs[1].default_value = -2.95
    ramp = nodes.new("ShaderNodeValToRGB")
    sky = ramp.color_ramp
    sky.elements[0].color = (1.18, 1.22, 1.40, 1)
    sky.elements[1].color = (0.116, 0.278, 0.58, 1)
    sky.elements.new(0.38).color = (0.42, 0.72, 1.05, 1)
    links.new(coord.outputs["Normal"], sep.inputs[0])
    links.new(sep.outputs[2], mult.inputs[0])
    links.new(mult.outputs[0], ramp.inputs[0])
    links.new(ramp.outputs[0], bg.inputs[0])

    def sun(loc, color, power, angle):
        light = bpy.data.lights.new("Raking light", type="SUN")
        light.energy = power
        light.color = color
        light.angle = angle
        lamp = object_in_scene("Raking light", light)
        lamp.location = Vector(loc) * scale
        lamp.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    sun((8, -14, 10), (1, 0.75, 0.51), 3.5, 0.085)
    sun((-9, 11, 15), (0.65, 0.82, 1), 1.36, 0.25)

    # Two-point perspective. Fit the known architectural envelope in camera space.
    def camera(name, at, focus, ortho=False):
        cam = object_in_scene(name, bpy.data.cameras.new(name))
        scene.camera = cam
        cam.location = Vector(at) * scale
        cam.rotation_euler = (Vector(focus) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = 47
        cam.data.clip_end = 1500
        if ortho:
            cam.data.type = "ORTHO"
            cam.data.ortho_scale = 65 * scale
        pts = []
        for v in d["stations"]:
            for x, z in [
                (v["width"] + 1.5, -1),
                (v["width"] + 0.5, v["edge"] + 2.95),
                (6.5, v["spring"] + 3.65),
                (0.01, v["peak"] + 1.53),
            ]:
                pts.extend(Vector((i * x, v["y"], z)) * scale for i in [-1, 1])
        pts.append(Vector((0, d["stations"][d["crossing"]]["y"], d["top"])) * scale)

        def bounds():
            bpy.context.view_layer.update()
            coord = [world_to_camera_view(scene, cam, p) for p in pts]
            return (
                min(p.x for p in coord),
                max(p.x for p in coord),
                min(p.y for p in coord),
                max(p.y for p in coord),
            )

        x, X, y, Y = bounds()
        fit = min(0.84 / (X - x), 0.83 / (Y - y))
        if ortho:
            cam.data.ortho_scale /= fit
        else:
            cam.data.lens *= fit
        x, X, y, Y = bounds()
        cam.data.shift_x = (x + X) / 2 - 0.5
        cam.data.shift_y = ((y + Y) / 2 - 0.503) * render.resolution_y / render.resolution_x
        x, X, y, Y = bounds()
        if x < 0.038 or y < 0.038 or X > 0.962 or Y > 0.962:
            raise RuntimeError("Framing failed")
        print("FRAMING", name, [round(v, 3) for v in (x, X, y, Y)], flush=True)
        return cam

    aerial = camera("02 | Aerial plate", (49, -20, 53), (0, 18, 6), True)
    front = camera("03 | Entrance", (-19, -47, 8), (0, 14, 8))
    hero = camera("01 | Procession", (58, -37, 14), (0, 15, 14))
    return scene, hero, aerial, front


def export(d, out, quality, views):
    scene, hero, aerial, front = studio(d, quality)
    scene.camera = hero
    scene.render.filepath = "//Exterior.jpg"
    bpy.context.preferences.filepaths.file_preview_type = "NONE"
    if hasattr(bpy.context.preferences.filepaths, "save_version"):
        bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(
        filepath=str(out / "Cantus.blend"), compress=True, relative_remap=False
    )
    print("CANTUS | Saved the editable scene", flush=True)
    for obj in scene.objects:
        obj.select_set(obj.type == "MESH" and obj.name[:1] == "0")
    bpy.ops.wm.obj_export(
        filepath=str(out / "Building.obj"),
        export_selected_objects=True,
        export_materials=True,
        export_uv=False,
        export_normals=True,
        apply_modifiers=False,
        forward_axis="NEGATIVE_Z",
        up_axis="Y",
    )
    for name, cam in [("Exterior", hero), ("Aerial", aerial), ("Entrance", front)][:views]:
        tic = time.perf_counter()
        scene.camera = cam
        # Blender treats braces and # in an output template as special syntax.
        # Resolve the trusted file name relative to the scene we just saved.
        image_path = out / (name + ".jpg")
        scene.render.filepath = "//" + image_path.name
        print("CANTUS | Rendering " + name, flush=True)
        bpy.ops.render.render(write_still=True)
        while image_path.stat().st_size > 4_800_000 and scene.render.image_settings.quality > 65:
            scene.render.image_settings.quality -= 6
            bpy.data.images["Render Result"].save_render(str(image_path), scene=scene)
        print(f"CANTUS | {name} rendered in {time.perf_counter() - tic:.1f}s", flush=True)
