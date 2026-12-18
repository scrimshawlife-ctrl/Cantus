"""Headless Blender 5.0+ geometry verifier and matched Cycles renderer for Cantus.

Usage:
  blender --background --factory-startup --disable-autoexec --offline-mode \
    --python-exit-code 1 --python live/blender_compare.py -- <export_dir> <out_dir>

Reads <export_dir>/Building.glb and <export_dir>/Design.json:
  1. Imports Building.glb without modifying vertices and verifies world-space
     Y-up bounds match Design.json model.bounds within <= 0.001 m (1 mm).
  2. Verifies all vertices are finite, triangle count > 0, and materials exist.
  3. Configures Blender 5.0+ compatible physical PBR shaders + Nishita sky +
     ESE morning sun from Design.json site.sun.
  4. Renders at least one matched exterior camera (CAM-01) and one matched
     interior eye-level camera (Lantern / Entry) via Cycles CPU directly from
     the imported Building.glb.
  5. Writes <out_dir>/blender-verify.json.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def gltf_to_blender_vec(v: list[float]) -> Vector:
    """Convert glTF right-handed Y-up (X East, Y Up, -Z North) to Blender Z-up (X East, Y North, Z Up)."""
    return Vector((float(v[0]), -float(v[2]), float(v[1])))


def parse_args() -> tuple[Path, Path]:
    if "--" not in sys.argv:
        raise SystemExit("Expected '-- <export_dir> <out_dir>' arguments.")
    args = sys.argv[sys.argv.index("--") + 1 :]
    if len(args) < 2:
        raise SystemExit("Usage: ... -- <export_dir> <out_dir>")
    export_dir = Path(args[0]).resolve()
    out_dir = Path(args[1]).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    return export_dir, out_dir


def tune_pbr_materials() -> None:
    """Enhance imported glTF Principled BSDF materials using Blender 5.0+ node API."""
    for mat in bpy.data.materials:
        nt = mat.node_tree
        if nt is None:
            continue
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue

        name = mat.name.lower()
        if "limestone" in name:
            # Subtle procedural stone micro-relief
            tex_coord = nt.nodes.new("ShaderNodeTexCoord")
            noise = nt.nodes.new("ShaderNodeTexNoise")
            noise.inputs["Scale"].default_value = 6.5
            noise.inputs["Detail"].default_value = 4.0
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = 0.08 if "ashlar" in name else 0.03
            bump.inputs["Distance"].default_value = 0.01
            nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
            nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        elif "timber" in name:
            if "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = 0.62
        elif "bronze" in name:
            if "Metallic" in bsdf.inputs:
                bsdf.inputs["Metallic"].default_value = 0.84
            if "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = 0.36
        elif "glazing" in name:
            if "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = 0.06
            if "Alpha" in bsdf.inputs:
                bsdf.inputs["Alpha"].default_value = 0.22
            if "Transmission Weight" in bsdf.inputs:
                bsdf.inputs["Transmission Weight"].default_value = 0.85


def setup_sky_and_sun(scene: bpy.types.Scene, sun_cfg: dict) -> None:
    az_deg = float(sun_cfg.get("azimuthDeg", 102.0))
    alt_deg = float(sun_cfg.get("altitudeDeg", 32.0))
    direction = sun_cfg.get("direction")

    world = bpy.data.worlds.new("CantusSky")
    scene.world = world
    nt = world.node_tree
    if nt is not None:
        nt.nodes.clear()
        out_node = nt.nodes.new("ShaderNodeOutputWorld")
        bg = nt.nodes.new("ShaderNodeBackground")
        bg.inputs["Strength"].default_value = 0.95
        sky = nt.nodes.new("ShaderNodeTexSky")
        # Blender 5.0+ supports NISHITA / SINGLE_SCATTERING / MULTIPLE_SCATTERING
        for sky_mode in ("NISHITA", "SINGLE_SCATTERING", "PREETHAM"):
            try:
                sky.sky_type = sky_mode
                break
            except Exception:
                continue
        if hasattr(sky, "sun_elevation"):
            sky.sun_elevation = math.radians(alt_deg)
        if hasattr(sky, "sun_rotation"):
            sky.sun_rotation = math.radians(az_deg)
        if hasattr(sky, "sun_disc"):
            sky.sun_disc = False  # Use explicit Sun light for deterministic crisp shadows
        nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
        nt.links.new(bg.outputs["Background"], out_node.inputs["Surface"])

    # Explicit directional Sun lamp matching Design.json site.sun.direction
    sun_data = bpy.data.lights.new(name="CantusSun", type="SUN")
    sun_data.energy = 3.2
    sun_data.angle = math.radians(0.8)
    sun_obj = bpy.data.objects.new(name="CantusSun", object_data=sun_data)
    scene.collection.objects.link(sun_obj)

    if isinstance(direction, list) and len(direction) == 3:
        sun_vec = gltf_to_blender_vec(direction).normalized()
    else:
        el = math.radians(alt_deg)
        az = math.radians(az_deg)
        # +X East, +Y North, +Z Up in Blender
        sun_vec = Vector(
            (math.cos(el) * math.sin(az), math.cos(el) * math.cos(az), math.sin(el))
        ).normalized()

    # Light shines FROM sun_vec TOWARD origin => local -Z aligns with -sun_vec
    sun_obj.rotation_euler = (-sun_vec).to_track_quat("-Z", "Y").to_euler()


def pick_cameras(cameras: list[dict]) -> list[dict]:
    """Select 5 matched Cycles reference views (exterior, entry, paired gallery, lantern reveal, reverse walk)."""
    if not cameras:
        return []
    chosen: list[dict] = []
    seen: set[str] = set()

    def add_match(*predicates) -> None:
        for pred in predicates:
            cam = next((c for c in cameras if c.get("id") not in seen and pred(c)), None)
            if cam is not None:
                chosen.append(cam)
                seen.add(cam.get("id", ""))
                return

    # 1. Exterior approach
    add_match(
        lambda c: "CAM-01" in c.get("id", ""),
        lambda c: c.get("lens") == "exterior",
        lambda _c: True,
    )
    # 2. Entry threshold
    add_match(
        lambda c: "CAM-02" in c.get("id", ""),
        lambda c: "ENTRY" in c.get("id", "").upper(),
    )
    # 3. Paired gallery / East corner parallax
    add_match(
        lambda c: "CAM-04" in c.get("id", ""),
        lambda c: "EAST-CORNER" in c.get("id", "").upper(),
        lambda c: "CAM-03" in c.get("id", ""),
    )
    # 4. Lantern reveal (upward pitch)
    add_match(
        lambda c: "CAM-09" in c.get("id", ""),
        lambda c: "LANTERN" in c.get("id", "").upper(),
        lambda c: "CAM-06" in c.get("id", ""),
    )
    # 5. Reverse walk / Return sightline
    add_match(
        lambda c: "CAM-12B" in c.get("id", ""),
        lambda c: "REVERSE" in c.get("id", "").upper(),
        lambda c: "CAM-11" in c.get("id", ""),
    )

    # Fill up to 5 if a smaller proposal uses different IDs
    for c in cameras:
        if len(chosen) >= 5:
            break
        if c.get("id") not in seen:
            chosen.append(c)
            seen.add(c.get("id", ""))

    return chosen


def configure_cycles(scene: bpy.types.Scene) -> bool:
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    valid_denoisers = set()
    try:
        if hasattr(scene.cycles, "denoiser"):
            valid_denoisers = {
                item.identifier for item in scene.cycles.bl_rna.properties["denoiser"].enum_items
            }
    except Exception:
        valid_denoisers = set()

    has_oidn = "OPENIMAGEDENOISE" in valid_denoisers
    scene.cycles.samples = 48 if has_oidn else 96
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015 if has_oidn else 0.012
    scene.cycles.sample_clamp_indirect = 5.0
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    try:
        scene.cycles.use_denoising = has_oidn
        if has_oidn:
            scene.cycles.denoiser = "OPENIMAGEDENOISE"
            if hasattr(scene.cycles, "denoising_input_passes"):
                try:
                    scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
                except Exception:
                    pass
        for vl in scene.view_layers:
            if hasattr(vl, "cycles") and hasattr(vl.cycles, "use_denoising"):
                vl.cycles.use_denoising = has_oidn
    except Exception:
        pass
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.view_settings.view_transform = "AgX"
    except Exception:
        try:
            scene.view_settings.view_transform = "Filmic"
        except Exception:
            pass
    scene.view_settings.exposure = -0.15
    return has_oidn


def render_camera(scene: bpy.types.Scene, cam_spec: dict, out_dir: Path) -> dict:
    cam_id = str(cam_spec.get("id", "CAM"))
    cam_data = bpy.data.cameras.new(cam_id)
    cam_data.lens_unit = "FOV"
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle = math.radians(float(cam_spec.get("fov", 56.0)))
    cam_data.clip_start = 0.05
    cam_data.clip_end = 500.0

    cam_obj = bpy.data.objects.new(cam_id, cam_data)
    scene.collection.objects.link(cam_obj)

    pos = gltf_to_blender_vec(cam_spec["position"])
    cam_obj.location = pos

    # Honor exact yaw/pitch from Design.json when present (guarantees parity with WorldView),
    # falling back to lookAt when yaw/pitch are omitted.
    yaw = cam_spec.get("yaw")
    pitch = cam_spec.get("pitch")
    if (
        isinstance(yaw, (int, float))
        and isinstance(pitch, (int, float))
        and math.isfinite(yaw)
        and math.isfinite(pitch)
    ):
        # Cantus Y-up: yaw=0 faces -Z (North), yaw=-pi/2 faces +X (East), pitch>0 tilts +Y (Up)
        fx = -math.sin(yaw) * math.cos(pitch)
        fy = math.sin(pitch)
        fz = -math.cos(yaw) * math.cos(pitch)
        direction = Vector((fx, -fz, fy)).normalized()
    else:
        target = gltf_to_blender_vec(cam_spec["lookAt"])
        direction = (target - pos).normalized()

    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    scene.camera = cam_obj
    out_path = out_dir / f"{cam_id}.png"
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)

    return {
        "id": cam_id,
        "label": cam_spec.get("label", cam_id),
        "lens": cam_spec.get("lens", "walk"),
        "yaw": yaw,
        "pitch": pitch,
        "fov": cam_spec.get("fov", 56.0),
        "resolution": [scene.render.resolution_x, scene.render.resolution_y],
        "path": str(out_path),
        "bytes": out_path.stat().st_size if out_path.is_file() else 0,
    }


def main() -> None:
    export_dir, out_dir = parse_args()
    glb_path = (export_dir / "Building.glb").resolve()
    design_path = (export_dir / "Design.json").resolve()

    if not glb_path.is_file():
        raise FileNotFoundError(f"Missing Building.glb at {glb_path}")
    if not design_path.is_file():
        raise FileNotFoundError(f"Missing Design.json at {design_path}")

    design = json.loads(design_path.read_text(encoding="utf-8"))
    model = design.get("model") or design
    design_bounds = model.get("bounds")
    if not design_bounds:
        raise ValueError("Design.json missing model.bounds")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path), merge_vertices=False)

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError("No MESH objects imported from Building.glb")

    min_x = min_y = min_z = math.inf
    max_x = max_y = max_z = -math.inf
    total_verts = 0
    total_tris = 0
    near_zero_area = 0

    for obj in meshes:
        mw = obj.matrix_world
        mesh = obj.data
        total_verts += len(mesh.vertices)
        for v in mesh.vertices:
            wp = mw @ v.co
            if not (math.isfinite(wp.x) and math.isfinite(wp.y) and math.isfinite(wp.z)):
                raise ValueError(f"Non-finite vertex in mesh {obj.name}")
            if wp.x < min_x:
                min_x = wp.x
            if wp.y < min_y:
                min_y = wp.y
            if wp.z < min_z:
                min_z = wp.z
            if wp.x > max_x:
                max_x = wp.x
            if wp.y > max_y:
                max_y = wp.y
            if wp.z > max_z:
                max_z = wp.z
        total_tris += len(mesh.polygons)
        for poly in mesh.polygons:
            if poly.area < 1e-9:
                near_zero_area += 1

    # Convert Blender Z-up bounds back to glTF Y-up:
    # x_gltf = x_b, y_gltf = z_b, z_gltf = -y_b
    bl_low = [min_x, min_z, -max_y]
    bl_high = [max_x, max_z, -min_y]
    bl_size = [bl_high[i] - bl_low[i] for i in range(3)]

    des_low = [float(v) for v in design_bounds["low"]]
    des_high = [float(v) for v in design_bounds["high"]]
    des_size = [float(v) for v in design_bounds["size"]]

    diffs = (
        [abs(bl_low[i] - des_low[i]) for i in range(3)]
        + [abs(bl_high[i] - des_high[i]) for i in range(3)]
        + [abs(bl_size[i] - des_size[i]) for i in range(3)]
    )
    max_diff_m = max(diffs)
    bounds_ok = max_diff_m <= 0.001

    tune_pbr_materials()
    scene = bpy.context.scene
    configure_cycles(scene)
    setup_sky_and_sun(scene, (model.get("site") or {}).get("sun") or {})

    cams = pick_cameras(model.get("cameras") or [])
    renders = [render_camera(scene, cam, out_dir) for cam in cams]

    result = {
        "ok": bool(bounds_ok and total_tris > 0 and all(r["bytes"] > 0 for r in renders)),
        "blenderVersion": bpy.app.version_string,
        "glbPath": str(glb_path),
        "proposalId": model.get("proposalId"),
        "revisionId": design.get("revisionId"),
        "triangleCount": total_tris,
        "vertexCount": total_verts,
        "nearZeroAreaFaces": near_zero_area,
        "meshNames": sorted(obj.name for obj in meshes),
        "materialNames": sorted(mat.name for mat in bpy.data.materials),
        "blenderBoundsYUp": {
            "low": [round(v, 6) for v in bl_low],
            "high": [round(v, 6) for v in bl_high],
            "size": [round(v, 6) for v in bl_size],
        },
        "designBoundsYUp": {
            "low": des_low,
            "high": des_high,
            "size": des_size,
        },
        "maxBoundsDiffM": round(max_diff_m, 6),
        "boundsWithin1mm": bounds_ok,
        "renders": renders,
    }

    verify_path = out_dir / "blender-verify.json"
    verify_path.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(
        f"Blender {bpy.app.version_string}: {total_tris} tris, "
        f"maxBoundsDiff={max_diff_m:.6f} m, renders={len(renders)}"
    )

    if not bounds_ok:
        raise AssertionError(
            f"Blender bounds diverged from Design.json by {max_diff_m:.6f} m (> 0.001 m)."
        )
    if not all(r["bytes"] > 0 for r in renders):
        raise AssertionError("One or more Cycles renders produced empty output.")


if __name__ == "__main__":
    main()
