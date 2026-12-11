# -*- coding: utf-8 -*-
"""Build ALL V3 Final Production Studio References for custom_puzzle_v3_vitrin.

Upgrades every puzzle & cardboard reference to our real-photo-calibrated V3 system:
1. Organic ribbon-cut die patterns (110 = 11x10, 252 = 18x14, 520 = 26x20) with exact piece-count assertions.
2. Tight 0.96mm steel-die rolled lip + smooth center + semi-gloss photo print + ±0.62° per-piece micro-tilt.
3. True 2.0mm 3D piece-notched outer edge: rolled printed top lip -> hair-thin crisp white art-paper layer ->
   speckled matte cool blue-grey recycled chipboard (Eska greyboard) core!
4. Shared-curve zero-gap V3 tabletop macro (`ref_macro_tabletop_cardboard.png`) + clean hand-free
   greyboard sandwich texture reference (`ref_gercek_gri_karton_v3.png`).
"""
import math
import os
import time
from pathlib import Path
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
import mathutils.geometry as mg

SCRATCH = Path(__file__).parent
sys.path.insert(0, str(SCRATCH))
import make_pillow_v2_organic as v2
import test_cardboard_edge as edge_mod
import test_greyboard_v3 as v3

_BASE_WORK = Path(os.environ.get("PUZZLE_WORK_DIR", str(Path.cwd() / "_puzzle_work")))
ART_DOG_4X = Path(os.environ.get("PUZZLE_ART_PRIMARY", str(_BASE_WORK / "art" / "dog_4x.png")))
ART_COUPLE = Path(os.environ.get("PUZZLE_ART_COUPLE", str(_BASE_WORK / "art" / "couple.png")))
ART_CAT = Path(os.environ.get("PUZZLE_ART_CAT", str(_BASE_WORK / "art" / "cat.png")))
TMP_DIR = Path(os.environ.get("PUZZLE_TMP_DIR", str(_BASE_WORK / "v3_tmp")))
MAP_CACHE = TMP_DIR / "v3_prod_maps"
MAP_CACHE.mkdir(parents=True, exist_ok=True)
OUT_REF = Path(os.environ.get("PUZZLE_OUT_REF", str(_BASE_WORK / "references")))
OUT_REF.mkdir(parents=True, exist_ok=True)

# Exact Printify BP 1149 physical dimensions (strictly 2.0 mm thickness!)
DIM_110 = (0.254, 0.203, 0.0020)
DIM_252 = (0.343, 0.269, 0.0020)
DIM_520 = (0.508, 0.406, 0.0020)
BOX_W, BOX_D, BOX_H = 0.195, 0.136, 0.040
LBL_W, LBL_D = BOX_W * 0.50, BOX_D * 0.54


# ---------------------------------------------------------------------------
# 1. Parameterized V3 Map Builder (works cleanly for 110, 252, and 520!)
# ---------------------------------------------------------------------------

def ensure_v3_maps(tag: str, w: int, h: int, cols: int, rows: int, board_w_mm: float, seed: int):
    norm_p = MAP_CACHE / f"v3_norm_{tag}.png"
    ao_p = MAP_CACHE / f"v3_ao_{tag}.png"
    rough_p = MAP_CACHE / f"v3_rough_{tag}.png"
    vis_p = MAP_CACHE / f"v3_cutvis_{tag}.png"

    if norm_p.exists() and ao_p.exists() and rough_p.exists():
        print(f"[maps] Reusing cached V3 maps for {tag}")
        return norm_p, ao_p, rough_p

    t0 = time.time()
    px_per_mm = w / board_w_mm
    seam_1px = v2.generate_organic_centerline(w, h, cols, rows, seed=seed)

    d_px = v2.edt_2d_exact(seam_1px, max_r=int(math.ceil(6.0 * px_per_mm)))
    yy, xx = np.ogrid[:h, :w]
    border_px = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)).astype(np.float32)
    d_px = np.minimum(d_px, border_px)
    d_mm = d_px / px_per_mm

    vis = np.clip((d_mm - 0.14) / 0.18, 0.0, 1.0)
    v2.save_raw_png(np.stack((vis, vis, vis), axis=-1), vis_p, depth="8")

    barrier = v2.dilate_bool_3x3(seam_1px)
    labels, n_raw = v2.label_connected_pieces(~barrier)
    counts = np.bincount(labels.ravel())
    valid_ids = np.nonzero(counts[1:] >= 250)[0] + 1
    n_pieces = len(valid_ids)
    remap = np.zeros(n_raw + 1, dtype=np.int32)
    remap[valid_ids] = np.arange(1, n_pieces + 1, dtype=np.int32)
    labels = remap[labels]
    labels_full = v2.dilate_labels_voronoi(labels, steps=4)
    print(f"[maps] {tag} ({w}x{h}, {px_per_mm:.2f} px/mm): target={cols*rows}, found={n_pieces} (raw={n_raw}) in {time.time()-t0:.2f}s")
    assert n_pieces == cols * rows, f"Expected {cols*rows} pieces for {tag}, got {n_pieces}!"

    rng = np.random.default_rng(seed + 1001)
    tilt_x_lut = np.zeros(n_pieces + 1, dtype=np.float32)
    tilt_y_lut = np.zeros(n_pieces + 1, dtype=np.float32)
    rough_lut = np.full(n_pieces + 1, 0.305, dtype=np.float32)
    amp_lut = np.ones(n_pieces + 1, dtype=np.float32)

    tilt_x_lut[1:] = np.clip(rng.normal(0.0, 0.0110, n_pieces), -0.022, 0.022)
    tilt_y_lut[1:] = np.clip(rng.normal(0.0, 0.0110, n_pieces), -0.022, 0.022)
    rough_lut[1:] = np.clip(rng.normal(0.305, 0.022, n_pieces), 0.26, 0.36)
    amp_lut[1:] = np.clip(rng.normal(1.0, 0.07, n_pieces), 0.86, 1.14)

    ch, cw = max(8, h // 48), max(8, w // 48)
    cn = rng.normal(0.0, 1.0, (ch, cw)).astype(np.float32)
    low_n = np.repeat(np.repeat(cn, int(math.ceil(h / ch)), axis=0), int(math.ceil(w / cw)), axis=1)[:h, :w]
    low_n = v2.gaussian_blur_2d(low_n, sigma=11.0)
    low_n /= (np.std(low_n) + 1e-6)

    u_slit = np.clip(d_mm / 0.13, 0.0, 1.0)
    h_slit = -0.15 * ((1.0 - u_slit) ** 2.0)

    R_shoulder = 0.96
    A_shoulder = 0.255
    u_sh = np.clip((d_mm - 0.04) / R_shoulder, 0.0, 1.0)
    shoulder_mod = amp_lut[labels_full] * (1.0 + 0.05 * np.clip(low_n, -2.0, 2.0))
    h_shoulder = (A_shoulder * shoulder_mod) * (1.0 - (1.0 - u_sh) ** 2.65)

    u_dome = np.clip(d_mm / 5.5, 0.0, 1.0)
    h_dome = 0.028 * (1.0 - (1.0 - u_dome) ** 2.0)

    h_mm = h_slit + h_shoulder + h_dome
    h_smooth = v2.gaussian_blur_2d(h_mm, sigma=max(0.70, 0.11 * px_per_mm))

    p = np.pad(h_smooth, 1, mode="edge")
    dh_dx = (
        3.0 * (p[:-2, 2:] - p[:-2, :-2])
        + 10.0 * (p[1:-1, 2:] - p[1:-1, :-2])
        + 3.0 * (p[2:, 2:] - p[2:, :-2])
    ) * (px_per_mm / 32.0)
    dh_dy = (
        3.0 * (p[2:, :-2] - p[:-2, :-2])
        + 10.0 * (p[2:, 1:-1] - p[:-2, 1:-1])
        + 3.0 * (p[2:, 2:] - p[:-2, 2:])
    ) * (px_per_mm / 32.0)

    slit_fade = np.clip((d_mm - 0.05) / 0.14, 0.0, 1.0)
    tx = tilt_x_lut[labels_full] * slit_fade
    ty = tilt_y_lut[labels_full] * slit_fade

    raw_n = rng.normal(0.0, 1.0, (h, w)).astype(np.float32)
    fine_n = v2.gaussian_blur_2d(raw_n, sigma=0.75)
    med_n = v2.gaussian_blur_2d(raw_n, sigma=2.40)
    paper_h = fine_n * 0.0085 + med_n * 0.0075
    paper_p = np.pad(paper_h, 1, mode="edge")
    fn_x = (paper_p[1:-1, 2:] - paper_p[1:-1, :-2])
    fn_y = (paper_p[2:, 1:-1] - paper_p[:-2, 1:-1])

    nx = -dh_dx + tx + fn_x
    ny = -dh_dy + ty + fn_y
    nz = np.ones_like(nx, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    normal_rgb = np.stack((nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5), axis=-1)

    u_ao = np.clip(d_mm / 0.28, 0.0, 1.0)
    ao = 0.40 + 0.60 * (1.0 - (1.0 - u_ao) ** 2.4)
    ao = v2.gaussian_blur_2d(ao.astype(np.float32), sigma=0.50)
    ao_rgb = np.stack((ao, ao, ao), axis=-1)

    paper_r = rough_lut[labels_full] + 0.018 * np.clip(fine_n, -2.0, 2.0)
    slit_r = np.where(d_mm < 0.16, 0.78 - 0.48 * np.clip(d_mm / 0.16, 0.0, 1.0), 0.0)
    rough_map = np.clip(np.maximum(paper_r, slit_r), 0.24, 0.85)
    rough_rgb = np.stack((rough_map, rough_map, rough_map), axis=-1)

    v2.save_raw_png(normal_rgb, norm_p, depth="16")
    v2.save_raw_png(ao_rgb, ao_p, depth="8")
    v2.save_raw_png(rough_rgb, rough_p, depth="8")
    print(f"[maps] Saved V3 maps for {tag} in {time.time()-t0:.2f}s")
    return norm_p, ao_p, rough_p


# ---------------------------------------------------------------------------
# 2. Studio Helpers + Generalized V3 Greyboard Notched Board & Printify Box
# ---------------------------------------------------------------------------

def reset_studio(res=1456, samples=56):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.render.engine = "CYCLES"
    sc.cycles.use_denoising = True
    sc.cycles.samples = samples
    sc.cycles.max_bounces = 6
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_depth = "8"
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "AgX - Base Contrast"
    except Exception:
        pass
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == kind]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == kind
                sc.cycles.device = "GPU"
                try:
                    sc.cycles.denoiser = "OPENIMAGEDENOISE"
                    sc.cycles.denoising_use_gpu = True
                except Exception:
                    pass
                break
        except Exception:
            pass
    w = bpy.data.worlds.new("CleanStudio")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = v2.lin4((0.95, 0.94, 0.92))
        bg.inputs["Strength"].default_value = 0.34
    return sc


def mat_simple(name, srgb, rough=0.5, metallic=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    b = v2.bsdf_of(m)
    v2.set_in(b, "Base Color", v2.lin4(srgb))
    v2.set_in(b, "Roughness", rough)
    v2.set_in(b, "Metallic", metallic)
    v2.set_in(b, "Coat Weight", coat)
    return m


def add_box(name, sx, sy, sz, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.002, mat=None):
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sy, sz, 1.0)))
    bm.to_mesh(me)
    bm.free()
    ob.location = Vector(loc)
    ob.rotation_euler = Euler(rot)
    if bevel > 0:
        bv = ob.modifiers.new("Bevel", type="BEVEL")
        bv.width = bevel
        bv.segments = 3
    if mat:
        me.materials.append(mat)
    return ob


def mat_label_rgba(label_path: Path):
    m = bpy.data.materials.new("LblMat")
    b = v2.bsdf_of(m)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(str(label_path), check_existing=False)
    tex.extension = "CLIP"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], b.inputs["Alpha"])
    v2.set_in(b, "Roughness", 0.42)
    v2.set_in(b, "Specular IOR Level", 0.25)
    return m


def add_rect_closed_box(prefix: str, label_path: Path, loc=(0, 0, 0), rot_z=0.0):
    mw = mat_simple(f"{prefix}_BoxW", (0.965, 0.960, 0.948), rough=0.56)
    cx, cy, cz = loc
    add_box(f"{prefix}_Tray", BOX_W * 0.988, BOX_D * 0.988, BOX_H * 0.54,
            loc=(cx, cy, cz + BOX_H * 0.27), rot=(0, 0, rot_z), bevel=0.0014, mat=mw)
    add_box(f"{prefix}_Lid", BOX_W, BOX_D, BOX_H * 0.54,
            loc=(cx, cy, cz + BOX_H * 0.73), rot=(0, 0, rot_z), bevel=0.0018, mat=mw)
    me = bpy.data.meshes.new(f"{prefix}_Lbl")
    lbl = bpy.data.objects.new(f"{prefix}_Lbl", me)
    bpy.context.scene.collection.objects.link(lbl)
    bm = bmesh.new()
    bm.faces.new([
        bm.verts.new((-LBL_W/2, -LBL_D/2, 0.0)), bm.verts.new((LBL_W/2, -LBL_D/2, 0.0)),
        bm.verts.new((LBL_W/2, LBL_D/2, 0.0)), bm.verts.new((-LBL_W/2, LBL_D/2, 0.0)),
    ])
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for li, c in zip(me.polygons[0].loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv[li].uv = c
    me.materials.append(mat_label_rgba(label_path))
    lbl.location = Vector((cx, cy, cz + BOX_H + 0.00035))
    lbl.rotation_euler = Euler((0, 0, rot_z))


def make_v3_board_for_size(dims, art_path: Path, norm_p: Path, ao_p: Path, rough_p: Path,
                           cols: int, rows: int, seed: int, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Build generalized V3 2.0mm board with exact piece-notched speckled greyboard edge for 110/252/520."""
    orig_dim = v3.DIM_252
    v3.DIM_252 = dims
    mat_top = v2.mat_v2_real_cardboard(art_path, norm_p, ao_p, rough_p)
    mat_side = v3.mat_real_greyboard_core(is_side_wall=True)
    ob = v3.make_greyboard_notched_board(mat_top, mat_side, cols=cols, rows=rows, seed=seed)
    v3.DIM_252 = orig_dim
    ob.location = Vector(loc)
    ob.rotation_euler = Euler(rot)
    return ob


def add_cam(loc, target, lens=65.0):
    cd = bpy.data.cameras.new("KAM")
    cd.lens = lens
    cd.clip_start = 0.005
    cam = bpy.data.objects.new("KAM", cd)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector(loc)
    d = Vector(target) - Vector(loc)
    cam.rotation_euler = (0.0, 0.0, 0.0) if (abs(d.x) < 1e-6 and abs(d.y) < 1e-6) else d.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam
    return cam


# ---------------------------------------------------------------------------
# 3. Render All Full-Board & Scale-Pair V3 Studio Refs
# ---------------------------------------------------------------------------

def render_v3_puzzle_ref(out_name: str, art_path: Path, dims, maps, cols: int, rows: int, seed: int):
    reset_studio(res=1456, samples=56)
    add_box("Floor", 4.0, 4.0, 0.02, loc=(0, 0, -0.01), bevel=0.0, mat=mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))
    norm_p, ao_p, rough_p = maps
    make_v3_board_for_size(dims, art_path, norm_p, ao_p, rough_p, cols, rows, seed)

    # Natural raking window key light so the tight 0.96mm die-pressed semi-gloss lips & per-piece micro-tilt read clearly!
    s = dims[0] / 0.343
    v2.add_light("RakingKey", (-0.68 * s, 0.28 * s, 0.42 * s), (0, 0, 0.002), energy=34 * s * s, sx=0.45 * s, sy=0.30 * s, color=(1.0, 0.98, 0.95))
    v2.add_light("SkyFill", (0.35 * s, -0.25 * s, 0.95 * s), (0, 0, 0), energy=22 * s * s, sx=1.15 * s, sy=1.15 * s, color=(0.95, 0.97, 1.0))
    # Slight 15° editorial tilt shows ALL organic pieces + 2.0mm notched speckled greyboard front edge cleanly!
    add_cam((0.0, -dims[0] * 0.56, dims[0] * 2.02), (0.0, -0.004 * s, 0.001), lens=65.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def render_v3_scale_pair_ref(out_name: str, art_path: Path, dims, maps, cols: int, rows: int, seed: int, label_file: str):
    reset_studio(res=1456, samples=56)
    add_box("Floor", 5.0, 5.0, 0.02, loc=(0, 0, -0.01), bevel=0.0, mat=mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))
    W, H, _ = dims
    gap = 0.045
    total_w = W + gap + BOX_W
    bx_puz = -total_w / 2 + W / 2
    bx_box = total_w / 2 - BOX_W / 2
    norm_p, ao_p, rough_p = maps
    make_v3_board_for_size(dims, art_path, norm_p, ao_p, rough_p, cols, rows, seed, loc=(bx_puz, 0.0, 0.0))
    add_rect_closed_box("Box", TMP_DIR / label_file, loc=(bx_box, 0.02, 0.0), rot_z=math.radians(-6))

    s = total_w / 0.58
    v2.add_light("RakingKey", (-0.95 * s, 0.38 * s, 0.62 * s), (0, 0, 0.005), energy=52 * s * s, sx=0.65 * s, sy=0.42 * s, color=(1.0, 0.98, 0.95))
    v2.add_light("SkyFill", (0.65 * s, -0.35 * s, 1.15 * s), (0, 0, 0), energy=28 * s * s, sx=1.25 * s, sy=1.25 * s, color=(0.95, 0.97, 1.0))
    dist = total_w * 1.92
    add_cam((0.0, -dist * 0.34, dist * 0.94), (0.0, 0.0, 0.01), lens=62.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


# ---------------------------------------------------------------------------
# 4. Shared-Curve Zero-Gap V3 Tabletop Macro (`ref_macro_tabletop_cardboard.png`)
#    + Clean Hand-Free V3 Greyboard Sandwich Ref (`ref_gercek_gri_karton_v3.png`)
# ---------------------------------------------------------------------------

def build_piece_from_shared_loop(name, loop, thick, mat_print, mat_side, mat_back, uv_origin, uv_scale):
    """Build one clean 2.0mm cardboard piece from an exact shared-curve CCW contour."""
    clean = [tuple(map(float, loop[0]))]
    for p in loop[1:]:
        if math.hypot(float(p[0]) - clean[-1][0], float(p[1]) - clean[-1][1]) >= 0.00024:
            clean.append((float(p[0]), float(p[1])))
    if math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) < 0.00024:
        clean.pop()

    tris = mg.tessellate_polygon([clean])
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    top_v = [bm.verts.new((x, y, thick)) for x, y in clean]
    bot_v = [bm.verts.new((x, y, 0.0)) for x, y in clean]

    for a, b_i, c_i in tris:
        ft = bm.faces.new((top_v[a], top_v[b_i], top_v[c_i]))
        ft.material_index = 0
        ft.smooth = False
        fb = bm.faces.new((bot_v[c_i], bot_v[b_i], bot_v[a]))
        fb.material_index = 2
        fb.smooth = False

    n = len(clean)
    rim_edges_top = []
    for k in range(n):
        kn = (k + 1) % n
        f_side = bm.faces.new((bot_v[k], bot_v[kn], top_v[kn], top_v[k]))
        f_side.material_index = 1
        f_side.smooth = True
        e = bm.edges.get((top_v[k], top_v[kn]))
        if e is not None:
            rim_edges_top.append(e)

    # Tight 0.34mm die-pressed rolled top shoulder -> crisp rolled highlight & snug zero-gap interlocking fit!
    res = bmesh.ops.bevel(
        bm, geom=rim_edges_top, offset=0.00034, offset_type="OFFSET",
        segments=4, profile=0.62, affect="EDGES", clamp_overlap=True,
    )
    for f in res.get("faces", []):
        f.material_index = 0
        f.smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    u0, v0 = uv_origin
    su, sv = uv_scale
    for f in bm.faces:
        if f.material_index == 0:
            for lp in f.loops:
                co = lp.vert.co
                lp[uv_layer].uv = (u0 + co.x * su, v0 + co.y * sv)
        elif f.material_index == 1:
            for lp in f.loops:
                co = lp.vert.co
                vy = max(0.0, min(1.0, co.z / (thick - 0.00026)))
                lp[uv_layer].uv = (co.x * 12.0 + co.y * 12.0, vy)

    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_print)
    me.materials.append(mat_side)
    me.materials.append(mat_back)
    return ob


def render_v3_tabletop_macro_ref(out_name: str):
    """Render ZERO-GAP V3 tabletop macro for 05_kalite_makro_2mm_baski:
    - 4x3 = 12 organic interlocking 2.0mm pieces sharing EXACT matching Bezier curves (zero gaps!)
    - Continuous tack-sharp Golden Retriever golden fur & autumn leaf print (ex_a_4x.png)
    - Center piece (r=1, c=2) lifted +5.5mm slightly tilted above its exact empty socket!
    - 1 overturned loose 2.0mm organic piece resting flush on the right revealing the
      authentic speckled cool blue-grey recycled chipboard back + white-paper top sandwich!
    """
    reset_studio(res=1456, samples=64)
    add_box("Floor", 2.0, 2.0, 0.02, loc=(0, 0, -0.01), bevel=0.0, mat=mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))

    mat_print = v3.mat_loose_piece_print(ART_DOG_4X)
    mat_side = v3.mat_real_greyboard_core(is_side_wall=True)
    mat_back = v3.mat_real_greyboard_core(is_side_wall=False)

    cols, rows = 4, 3
    pw, ph, T = 0.0195, 0.0195, 0.0020
    rng = np.random.default_rng(5051)

    # Shared organic grid vertices (rows+1, cols+1, 2)
    verts = np.zeros((rows + 1, cols + 1, 2), dtype=np.float32)
    for r in range(rows + 1):
        for c in range(cols + 1):
            x = (c - cols / 2.0) * pw - 0.014
            y = (r - rows / 2.0) * ph
            if 0 < c < cols:
                x += float(rng.uniform(-0.0010, 0.0010))
            if 0 < r < rows:
                y += float(rng.uniform(-0.0010, 0.0010))
            verts[r, c] = (x, y)

    # Generate every horizontal & vertical edge ONCE -> 100% zero-gap shared interlocking curves!
    h_edges = {}
    for r in range(rows + 1):
        for c in range(cols):
            p0, p1 = verts[r, c], verts[r, c + 1]
            if r == 0:
                # Clean straight outer front border (2 endpoints only -> zero 90° bevel corner pinch!)
                h_edges[(r, c)] = np.vstack((p0, p1))
            else:
                fl = 1.0 if rng.random() < 0.5 else -1.0
                h_edges[(r, c)] = v2.make_organic_edge_points(p0, p1, fl, rng, samples_per_seg=14)

    v_edges = {}
    for r in range(rows):
        for c in range(cols + 1):
            p0, p1 = verts[r, c], verts[r + 1, c]
            if c == cols:
                # Clean straight right outer border edge (zero corner bevel pinch!)
                v_edges[(r, c)] = np.vstack((p0, p1))
            else:
                fl = 1.0 if rng.random() < 0.5 else -1.0
                v_edges[(r, c)] = v2.make_organic_edge_points(p0, p1, fl, rng, samples_per_seg=14)

    # Map rich golden paws/fur + colorful autumn maple leaves & grass (high contrast foreground of ex_a_4x.png!)
    uv_origin = (0.45, 0.24)
    uv_scale = (1.0 / 0.343, 1.0 / 0.269)

    for r in range(rows):
        for c in range(cols):
            # CCW loop: bottom (L->R) + right (B->T) + top (R->L) + left (T->B)
            bot = h_edges[(r, c)][:-1]
            rgt = v_edges[(r, c + 1)][:-1]
            top = h_edges[(r + 1, c)][::-1][:-1]
            lft = v_edges[(r, c)][::-1][:-1]
            loop = np.vstack((bot, rgt, top, lft))

            ob = build_piece_from_shared_loop(
                f"MacroP_{r}_{c}", loop, T, mat_print, mat_side, mat_back, uv_origin, uv_scale
            )
            if r == 1 and c == 2:
                # Pivot cleanly around this piece's own centroid so it hovers +5.5mm straight above its exact socket!
                cx, cy = float(loop[:, 0].mean()), float(loop[:, 1].mean())
                for v in ob.data.vertices:
                    v.co.x -= cx
                    v.co.y -= cy
                ob.data.update()
                ob.location = Vector((cx + 0.0006, cy - 0.0004, 0.0058))
                ob.rotation_euler = Euler((math.radians(8.0), math.radians(-10.0), math.radians(4.0)))
            else:
                # Subtle real-world ±0.35° cardboard micro-tilt per tile around its own centroid!
                cx, cy = float(loop[:, 0].mean()), float(loop[:, 1].mean())
                for v in ob.data.vertices:
                    v.co.x -= cx
                    v.co.y -= cy
                ob.data.update()
                ob.location = Vector((cx, cy, 0.0))
                ob.rotation_euler = Euler((
                    math.radians(float(rng.uniform(-0.35, 0.35))),
                    math.radians(float(rng.uniform(-0.35, 0.35))),
                    0.0,
                ))

    # Overturned loose 2.0mm organic piece resting flush on the right -> fully in-frame with breathing room!
    p_back = v3.make_organic_loose_piece_3d(
        "Macro_FlippedBack", 0.020, 0.020, (1, -1, 1, -1), 809,
        mat_print, mat_side, mat_back, uv_center=(0.45, 0.38)
    )
    p_back.location = Vector((0.044, -0.005, T))
    p_back.rotation_euler = Euler((math.pi, 0.0, math.radians(-22.0)))

    # Higher-angle diffused studio window daylight -> crisp 1-2mm hairline contact shadows!
    v2.add_light("SoftKey", (-0.16, 0.08, 0.24), (0.0, 0.0, 0.002), energy=5.2, sx=0.22, sy=0.18, color=(1.0, 0.98, 0.95))
    v2.add_light("TopFill", (0.12, -0.10, 0.34), (0.0, 0.0, 0.0), energy=4.5, sx=0.38, sy=0.38, color=(0.95, 0.97, 1.0))
    add_cam((0.014, -0.165, 0.150), (0.008, -0.003, 0.002), lens=82.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def render_v3_greyboard_material_ref(out_name: str):
    """Clean, hand-free V3 greyboard material close-up (`ref_gercek_gri_karton_v3.png`):
    3 neatly spaced 2.0mm organic pieces showing rolled semi-gloss print front,
    speckled cool blue-grey recycled chipboard back, and crisp white-paper-over-greyboard edge sandwich!
    """
    reset_studio(res=1456, samples=64)
    add_box("Floor", 2.0, 2.0, 0.02, loc=(0, 0, -0.01), bevel=0.0, mat=mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))

    mat_print = v3.mat_loose_piece_print(ART_DOG_4X)
    mat_side = v3.mat_real_greyboard_core(is_side_wall=True)
    mat_back = v3.mat_real_greyboard_core(is_side_wall=False)
    T = 0.0020

    # Left: printed face up showing rolled 0.3mm pressed lip & 2.0mm white-over-greyboard side
    p1 = v3.make_organic_loose_piece_3d(
        "Ref_Front", 0.020, 0.020, (1, -1, 1, -1), 901,
        mat_print, mat_side, mat_back, uv_center=(0.48, 0.24)
    )
    p1.location = Vector((-0.020, -0.004, 0.0))
    p1.rotation_euler = Euler((0.0, 0.0, math.radians(-16.0)))

    # Right: flipped face down showing authentic speckled cool blue-grey recycled chipboard back!
    p2 = v3.make_organic_loose_piece_3d(
        "Ref_Back", 0.020, 0.020, (1, 1, -1, -1), 902,
        mat_print, mat_side, mat_back, uv_center=(0.45, 0.45)
    )
    p2.location = Vector((0.019, 0.005, T))
    p2.rotation_euler = Euler((math.pi, 0.0, math.radians(18.0)))

    # Front-center: resting gently tilted (cleanly spaced, ZERO overlap!) to display the 2.0mm white+greyboard sandwich edge
    p3 = v3.make_organic_loose_piece_3d(
        "Ref_Tilt", 0.020, 0.020, (-1, 1, 1, -1), 903,
        mat_print, mat_side, mat_back, uv_center=(0.50, 0.56)
    )
    p3.location = Vector((0.000, -0.019, 0.0014))
    p3.rotation_euler = Euler((math.radians(8.0), math.radians(-5.0), math.radians(12.0)))

    v2.add_light("SoftKey", (-0.14, 0.08, 0.22), (0.0, 0.0, 0.002), energy=4.8, sx=0.20, sy=0.16, color=(1.0, 0.98, 0.95))
    v2.add_light("TopFill", (0.14, -0.08, 0.30), (0.0, 0.0, 0.0), energy=3.8, sx=0.35, sy=0.35, color=(0.95, 0.97, 1.0))
    add_cam((0.002, -0.122, 0.090), (0.000, -0.003, 0.002), lens=80.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def main():
    t0 = time.time()
    maps_110 = ensure_v3_maps("110", 2400, 1920, 11, 10, DIM_110[0] * 1000.0, seed=11007)
    maps_252 = ensure_v3_maps("252", 2600, 2042, 18, 14, DIM_252[0] * 1000.0, seed=25207)
    maps_520 = ensure_v3_maps("520", 3200, 2560, 26, 20, DIM_520[0] * 1000.0, seed=52007)

    render_v3_puzzle_ref("ref_puzzle_dog_252.png", ART_DOG_4X, DIM_252, maps_252, 18, 14, 25207)
    render_v3_puzzle_ref("ref_puzzle_couple_520.png", ART_COUPLE, DIM_520, maps_520, 26, 20, 52007)
    render_v3_puzzle_ref("ref_puzzle_cat_110.png", ART_CAT, DIM_110, maps_110, 11, 10, 11007)
    render_v3_puzzle_ref("ref_puzzle_cat_252.png", ART_CAT, DIM_252, maps_252, 18, 14, 25207)

    render_v3_scale_pair_ref("ref_pair_252_dog.png", ART_DOG_4X, DIM_252, maps_252, 18, 14, 25207, "lbl_dog_252.png")
    render_v3_scale_pair_ref("ref_pair_520_couple.png", ART_COUPLE, DIM_520, maps_520, 26, 20, 52007, "lbl_couple_520.png")

    render_v3_tabletop_macro_ref("ref_macro_tabletop_cardboard.png")
    render_v3_greyboard_material_ref("ref_gercek_gri_karton_v3.png")

    print(f"=== ALL 8 V3 PRODUCTION GREYBOARD REFS DONE IN {time.time()-t0:.1f}s ===")


if __name__ == "__main__":
    main()
