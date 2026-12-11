"""Blender (headless): graybox sahnesinden golgeli video + derinlik (kontrol) videosu uretir.

Bu dosya Blender'in kendi Python'unda calisir; `studio` paketini ICE AKTARMAZ.

  blender --background [sahne.blend] --python graybox_passes.py -- \
      --out-dir <klasor> --name <ad> --width 720 --height 1280 --fps 16 --frames 81 [--demo]

Cikti:  <ad>_graybox.mp4  (gri golgeli onizleme)
        <ad>_depth.mp4    (derinlik: yakin = beyaz, uzak = siyah; kontrol videosu olarak kullanilir)

--demo verilirse (ya da .blend verilmezse) ornek bir masa sahnesi kurulur. Kendi .blend
dosyanda aktif kamera ve animasyonu kullanilir; kare araligi sahnenin baslangic karesinden
itibaren --frames kadar alinir.
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out-dir", required=True)
    p.add_argument("--name", required=True)
    p.add_argument("--width", type=int, required=True)
    p.add_argument("--height", type=int, required=True)
    p.add_argument("--fps", type=int, required=True)
    p.add_argument("--frames", type=int, required=True)
    p.add_argument("--demo", action="store_true")
    return p.parse_args(argv)


# ---- ornek sahne ----------------------------------------------------------------
def gray_material():
    mat = bpy.data.materials.new("graybox")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.5, 0.5, 0.5, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.8
    return mat


def add(obj_op, mat, scale=None, **kw):
    obj_op(**kw)
    obj = bpy.context.active_object
    if scale:
        obj.scale = scale
    obj.data.materials.append(mat)
    return obj


def build_demo(frames):
    """Masa ustu: bulmaca kutusu, kupa, kitap yigini, kucuk saksi; kamera yavasca yaklasir."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = gray_material()
    ops = bpy.ops.mesh
    add(ops.primitive_plane_add, mat, size=16, location=(0, 0, 0))                                 # masa
    add(ops.primitive_cube_add, mat, scale=(1.3, 0.95, 0.16), size=1, location=(0, 0, 0.08))       # kutu
    add(ops.primitive_cylinder_add, mat, radius=0.24, depth=0.5, location=(1.35, 0.75, 0.25))      # kupa
    for i, (sx, sy) in enumerate([(0.95, 0.7), (0.85, 0.62), (0.9, 0.66)]):                        # kitaplar
        add(ops.primitive_cube_add, mat, scale=(sx, sy, 0.12), size=1, location=(-1.45, 0.85, 0.06 + i * 0.12))
    add(ops.primitive_cylinder_add, mat, radius=0.2, depth=0.3, location=(-0.9, -0.95, 0.15))      # saksi
    add(ops.primitive_cone_add, mat, radius1=0.26, depth=0.6, location=(-0.9, -0.95, 0.6))         # bitki
    add(ops.primitive_plane_add, mat, size=20, location=(0, 2.6, 8), rotation=(math.radians(90), 0, 0))  # arka duvar

    bpy.ops.object.light_add(type="SUN", location=(4, -4, 8), rotation=(math.radians(40), 0, math.radians(35)))
    bpy.context.active_object.data.energy = 3.0

    bpy.ops.object.empty_add(location=(0, 0.25, 0.35))
    target = bpy.context.active_object
    bpy.ops.object.camera_add(location=(1.9, -3.9, 3.0))
    cam = bpy.context.active_object
    cam.data.lens = 30
    con = cam.constraints.new("TRACK_TO")
    con.target = target
    con.track_axis = "TRACK_NEGATIVE_Z"
    con.up_axis = "UP_Y"
    scene = bpy.context.scene
    scene.camera = cam
    scene.frame_start = 1
    cam.keyframe_insert(data_path="location", frame=1)
    cam.location = (1.1, -2.7, 2.1)
    cam.keyframe_insert(data_path="location", frame=frames)


# ---- render ---------------------------------------------------------------------
def select_eevee(scene):
    available = scene.render.bl_rna.properties["engine"].enum_items.keys()
    for cand in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        if cand in available:
            return cand
    raise RuntimeError("EEVEE bulunamadi; mevcut: %s" % list(available))


def configure(scene, a):
    scene.render.engine = select_eevee(scene)
    scene.render.resolution_x = a.width
    scene.render.resolution_y = a.height
    scene.render.resolution_percentage = 100
    scene.render.fps = a.fps
    scene.frame_end = scene.frame_start + a.frames - 1
    if hasattr(scene.render.image_settings, "media_type"):       # Blender 5.0+
        scene.render.image_settings.media_type = "VIDEO"
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "HIGH"


def depth_range(scene, nx=24, ny=40):
    """Kadrajda GORUNEN en yakin ve en uzak yuzey derinligi.

    Kameradan kadraja bir isin izgarasi atilir (baslangic, orta ve son karede). Kadraj disindaki
    geometri (orn. masanin kameraya yakin kosesi) araligi bozmaz; derinlik videosunun kontrasti
    gorunen sahneye yayilir.
    """
    near, far = float("inf"), 0.0
    cam = scene.camera
    for frame in sorted({scene.frame_start, (scene.frame_start + scene.frame_end) // 2, scene.frame_end}):
        scene.frame_set(frame)
        deps = bpy.context.evaluated_depsgraph_get()
        mw = cam.matrix_world.copy()
        inv, rot, origin = mw.inverted(), mw.to_3x3(), mw.translation
        tr, br, bl, tl = cam.data.view_frame(scene=scene)        # kamera uzayinda kadraj koseleri
        for i in range(nx + 1):
            for j in range(ny + 1):
                p = bl + (br - bl) * (i / nx) + (tl - bl) * (j / ny)
                hit, loc, *_ = scene.ray_cast(deps, origin, (rot @ p).normalized())
                if hit:
                    z = -(inv @ loc).z
                    if z > 0.01:
                        near, far = min(near, z), max(far, z)
    if not far or near == float("inf"):
        raise RuntimeError("kameranin onunde nesne bulunamadi")
    return near * 0.9, far * 1.05


def depth_material(near, far):
    """Yayici malzeme: normalize ters derinlik (yakin = 1, uzak = 0), derinlik on-isleyicilerinin ciktisina benzer."""
    mat = bpy.data.materials.new("studio_depth")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    cam = nt.nodes.new("ShaderNodeCameraData")
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "DIVIDE"
    inv.inputs[0].default_value = 1.0
    rng = nt.nodes.new("ShaderNodeMapRange")
    rng.clamp = True
    rng.inputs["From Min"].default_value = 1.0 / far
    rng.inputs["From Max"].default_value = 1.0 / near
    rng.inputs["To Min"].default_value = 0.0
    rng.inputs["To Max"].default_value = 1.0
    emit = nt.nodes.new("ShaderNodeEmission")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(cam.outputs["View Z Depth"], inv.inputs[1])
    nt.links.new(inv.outputs[0], rng.inputs["Value"])
    nt.links.new(rng.outputs[0], emit.inputs["Color"])
    nt.links.new(emit.outputs[0], out.inputs["Surface"])
    return mat


def render(scene, path):
    scene.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(animation=True)


def main():
    a = parse_args()
    if a.demo or not bpy.data.filepath:
        build_demo(a.frames)
    scene = bpy.context.scene
    if scene.camera is None:
        raise RuntimeError("sahnede aktif kamera yok")
    configure(scene, a)
    os.makedirs(a.out_dir, exist_ok=True)
    shaded = os.path.join(a.out_dir, a.name + "_graybox.mp4")
    depth = os.path.join(a.out_dir, a.name + "_depth.mp4")

    render(scene, shaded)

    near, far = depth_range(scene)
    layer = bpy.context.view_layer
    layer.material_override = depth_material(near, far)
    world = scene.world or bpy.data.worlds.new("studio_world")
    scene.world = world
    world.use_nodes = False
    world.color = (0.0, 0.0, 0.0)                                  # arka plan = en uzak
    transforms = scene.view_settings.bl_rna.properties["view_transform"].enum_items.keys()
    scene.view_settings.view_transform = "Raw" if "Raw" in transforms else "Standard"
    render(scene, depth)

    print("STUDIO_GRAYBOX_OK shaded=%s depth=%s near=%.3f far=%.3f frames=%d" % (shaded, depth, near, far, a.frames))


if __name__ == "__main__":
    main()
