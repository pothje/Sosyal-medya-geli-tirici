# -*- coding: utf-8 -*-
"""Build ALL 11 V3 Production Studio References for `xmas_village_v3_vitrin`
(Personalized Christmas Village "THE JOHNSONS" — Blueprint 1149 VERTICAL!).

Includes every stability upgrade proven in custom_puzzle_v3_vitrin:
- Exact vertical Printify BP 1149 finished dimensions (strictly 2.0 mm cardboard):
  110 (20.3x25.4 cm, 10x11), 252 (26.9x34.3 cm, 14x18), 520 (40.6x50.8 cm, 20x26)
- Organic ribbon-cut 16-bit SDF Pillow normal + AO + semi-gloss roughness maps
- 3D piece-notched speckled cool blue-grey Eska greyboard + hair-thin white paper top sandwich
- True-metric 3-size lineup (`ref_xmas_3sizes.png`)
- V3 Open Box brimming with organic speckled cool blue-grey cardboard-backed pieces (`ref_xmas_openbox_252.png`)
- Zero-gap shared-curve 4x3 tabletop macro (`ref_xmas_macro_2mm.png`) with crisp 0.22mm seams,
  +10.5mm lifted matching piece over clean single-layer socket, and wide gap to flipped greyboard piece!
"""
import math
import os
import random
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
import test_greyboard_v3 as v3
import build_all_v3_greyboard_refs as prod
import render_v3_macro_fix as macro_fix

_BASE_WORK = Path(os.environ.get("PUZZLE_WORK_DIR", str(Path.cwd() / "_puzzle_work")))
ART_XMAS = Path(os.environ.get("PUZZLE_ART_XMAS", str(_BASE_WORK / "art" / "xmas_vertical.jpg")))
XMAS_TMP = Path(os.environ.get("PUZZLE_TMP_DIR", str(_BASE_WORK / "v3_tmp" / "xmas")))
MAP_CACHE = XMAS_TMP / "maps"
MAP_CACHE.mkdir(parents=True, exist_ok=True)

PROJ_DIR = Path(os.environ.get("PUZZLE_PROJ_DIR", str(_BASE_WORK / "xmas_village_v3_vitrin")))
OUT_REF = PROJ_DIR / "04_assets" / "references"
OUT_REF.mkdir(parents=True, exist_ok=True)

# Verified Printify BP 1149 VERTICAL finished sizes (meters, strictly 2.0 mm thickness!)
DIM_110_V = (0.203, 0.254, 0.0020)
DIM_252_V = (0.269, 0.343, 0.0020)
DIM_520_V = (0.406, 0.508, 0.0020)

# Real Printify BP 1149 rectangular 2-piece matte-white box oriented vertically (13.6 x 19.5 x 4.0 cm)
VBOX_W, VBOX_D, VBOX_H = 0.136, 0.195, 0.040
VLBL_W, VLBL_D = VBOX_W * 0.54, VBOX_D * 0.50  # generous crisp matte-white lid margins


def add_vertical_closed_box(prefix: str, label_path: Path, loc=(0, 0, 0), rot_z=0.0):
    mw = prod.mat_simple(f"{prefix}_BoxW", (0.965, 0.960, 0.948), rough=0.56)
    cx, cy, cz = loc
    prod.add_box(f"{prefix}_Tray", VBOX_W * 0.988, VBOX_D * 0.988, VBOX_H * 0.54,
                 loc=(cx, cy, cz + VBOX_H * 0.27), rot=(0, 0, rot_z), bevel=0.0014, mat=mw)
    prod.add_box(f"{prefix}_Lid", VBOX_W, VBOX_D, VBOX_H * 0.54,
                 loc=(cx, cy, cz + VBOX_H * 0.73), rot=(0, 0, rot_z), bevel=0.0018, mat=mw)
    me = bpy.data.meshes.new(f"{prefix}_Lbl")
    lbl = bpy.data.objects.new(f"{prefix}_Lbl", me)
    bpy.context.scene.collection.objects.link(lbl)
    bm = bmesh.new()
    bm.faces.new([
        bm.verts.new((-VLBL_W / 2, -VLBL_D / 2, 0.0)), bm.verts.new((VLBL_W / 2, -VLBL_D / 2, 0.0)),
        bm.verts.new((VLBL_W / 2, VLBL_D / 2, 0.0)), bm.verts.new((-VLBL_W / 2, VLBL_D / 2, 0.0)),
    ])
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for li, c in zip(me.polygons[0].loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv[li].uv = c
    me.materials.append(prod.mat_label_rgba(label_path))
    lbl.location = Vector((cx, cy, cz + VBOX_H + 0.00035))
    lbl.rotation_euler = Euler((0, 0, rot_z))


def render_v3_vertical_puzzle(out_name: str, dims, maps, cols: int, rows: int, seed: int):
    prod.reset_studio(res=1456, samples=56)
    prod.add_box("Floor", 4.0, 4.0, 0.02, loc=(0, 0, -0.01), bevel=0.0,
                 mat=prod.mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))
    norm_p, ao_p, rough_p = maps
    prod.make_v3_board_for_size(dims, ART_XMAS, norm_p, ao_p, rough_p, cols, rows, seed)

    h_m = dims[1]
    s = h_m / 0.343
    v2.add_light("RakingKey", (-0.68 * s, 0.28 * s, 0.42 * s), (0, 0, 0.002), energy=34 * s * s,
                 sx=0.45 * s, sy=0.30 * s, color=(1.0, 0.98, 0.95))
    v2.add_light("SkyFill", (0.35 * s, -0.25 * s, 0.95 * s), (0, 0, 0), energy=22 * s * s,
                 sx=1.15 * s, sy=1.15 * s, color=(0.95, 0.97, 1.0))
    prod.add_cam((0.0, -h_m * 0.50, h_m * 2.02), (0.0, -0.004 * s, 0.001), lens=65.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def render_v3_vertical_box(out_name: str, label_name: str):
    prod.reset_studio(res=1456, samples=48)
    prod.add_box("Floor", 2.0, 2.0, 0.02, loc=(0, 0, -0.01), bevel=0.0,
                 mat=prod.mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))
    add_vertical_closed_box("Box", XMAS_TMP / label_name, loc=(0, 0, 0), rot_z=math.radians(5))
    v2.add_light("Key", (-0.52, -0.40, 0.62), (0, 0, 0.02), energy=24, sx=0.65, sy=0.65)
    v2.add_light("Fill", (0.58, -0.25, 0.55), (0, 0, 0.02), energy=12, sx=0.70, sy=0.70)
    prod.add_cam((0.03, -0.32, 0.36), (0.0, 0.0, 0.018), lens=65.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def render_v3_vertical_pair(out_name: str, dims, maps, cols: int, rows: int, seed: int, label_name: str):
    prod.reset_studio(res=1456, samples=56)
    prod.add_box("Floor", 5.0, 5.0, 0.02, loc=(0, 0, -0.01), bevel=0.0,
                 mat=prod.mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))
    W, H, _ = dims
    gap = 0.042
    total_w = W + gap + VBOX_W
    bx_puz = -total_w / 2 + W / 2
    bx_box = total_w / 2 - VBOX_W / 2
    norm_p, ao_p, rough_p = maps
    prod.make_v3_board_for_size(dims, ART_XMAS, norm_p, ao_p, rough_p, cols, rows, seed, loc=(bx_puz, 0.0, 0.0))
    add_vertical_closed_box("Box", XMAS_TMP / label_name, loc=(bx_box, 0.02, 0.0), rot_z=math.radians(-6))

    span = max(total_w, H)
    s = span / 0.52
    v2.add_light("RakingKey", (-0.90 * s, 0.36 * s, 0.58 * s), (0, 0, 0.005), energy=48 * s * s,
                 sx=0.60 * s, sy=0.40 * s, color=(1.0, 0.98, 0.95))
    v2.add_light("SkyFill", (0.60 * s, -0.32 * s, 1.10 * s), (0, 0, 0), energy=26 * s * s,
                 sx=1.20 * s, sy=1.20 * s, color=(0.95, 0.97, 1.0))
    dist = span * 1.98
    prod.add_cam((0.0, -dist * 0.30, dist * 0.95), (0.0, 0.0, 0.008), lens=62.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def render_v3_3sizes_lineup(out_name: str, maps_110, maps_252, maps_520):
    """Exact metric 3-size vertical lineup: 110 (20.3x25.4) | 252 (26.9x34.3) | 520 (40.6x50.8) cm!"""
    prod.reset_studio(res=1456, samples=56)
    prod.add_box("Floor", 6.0, 6.0, 0.02, loc=(0, 0, -0.01), bevel=0.0,
                 mat=prod.mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))

    gap = 0.048
    w1, h1, _ = DIM_110_V
    w2, h2, _ = DIM_252_V
    w3, h3, _ = DIM_520_V
    tot_w = w1 + gap + w2 + gap + w3

    # Bottom-align all 3 boards cleanly along y = -h3 / 2 so relative height jumps out visually!
    y_bot = -h3 / 2.0
    x1 = -tot_w / 2.0 + w1 / 2.0
    x2 = x1 + w1 / 2.0 + gap + w2 / 2.0
    x3 = x2 + w2 / 2.0 + gap + w3 / 2.0

    prod.make_v3_board_for_size(DIM_110_V, ART_XMAS, *maps_110, 10, 11, 81101, loc=(x1, y_bot + h1 / 2.0, 0.0))
    prod.make_v3_board_for_size(DIM_252_V, ART_XMAS, *maps_252, 14, 18, 82521, loc=(x2, y_bot + h2 / 2.0, 0.0))
    prod.make_v3_board_for_size(DIM_520_V, ART_XMAS, *maps_520, 20, 26, 85201, loc=(x3, y_bot + h3 / 2.0, 0.0))

    s = tot_w / 0.55
    v2.add_light("RakingKey", (-0.95 * s, 0.42 * s, 0.65 * s), (0, 0, 0.002), energy=55 * s * s,
                 sx=0.75 * s, sy=0.45 * s, color=(1.0, 0.98, 0.95))
    v2.add_light("SkyFill", (0.55 * s, -0.35 * s, 1.25 * s), (0, 0, 0), energy=32 * s * s,
                 sx=1.35 * s, sy=1.35 * s, color=(0.95, 0.97, 1.0))
    dist = tot_w * 1.88
    prod.add_cam((0.0, -dist * 0.28, dist * 0.95), (0.0, -0.02, 0.001), lens=62.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def render_v3_open_box(out_name: str, label_name: str):
    """V3 Open Box reference: vertical matte-white Printify lid + open kraft-interior tray brimming with
    real organic 2.0mm pieces showing vibrant Christmas Village print & speckled cool blue-grey chipboard backs!"""
    prod.reset_studio(res=1456, samples=64)
    prod.add_box("Floor", 2.4, 2.4, 0.02, loc=(0, 0, -0.01), bevel=0.0,
                 mat=prod.mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))

    mw = prod.mat_simple("BoxW", (0.965, 0.960, 0.948), rough=0.56)
    mkraft = prod.mat_simple("KraftIn", (0.64, 0.52, 0.39), rough=0.86)
    mat_print = v3.mat_loose_piece_print(ART_XMAS)
    mat_side = v3.mat_real_greyboard_core(is_side_wall=True)
    mat_back = v3.mat_real_greyboard_core(is_side_wall=False)

    # 1. Vertical matte-white lid positioned upper-left with crisp black-framed "252 Piece Puzzle" sticker
    lx, ly, lh = -0.068, 0.062, 0.024
    prod.add_box("Lid", VBOX_W, VBOX_D, lh, (lx, ly, lh / 2), bevel=0.0018, mat=mw)
    me = bpy.data.meshes.new("Lbl")
    lbl = bpy.data.objects.new("Lbl", me)
    bpy.context.scene.collection.objects.link(lbl)
    bm = bmesh.new()
    bm.faces.new([
        bm.verts.new((-VLBL_W / 2, -VLBL_D / 2, 0)), bm.verts.new((VLBL_W / 2, -VLBL_D / 2, 0)),
        bm.verts.new((VLBL_W / 2, VLBL_D / 2, 0)), bm.verts.new((-VLBL_W / 2, VLBL_D / 2, 0)),
    ])
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for li, c in zip(me.polygons[0].loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv[li].uv = c
    me.materials.append(prod.mat_label_rgba(XMAS_TMP / label_name))
    lbl.location = Vector((lx, ly, lh + 0.0004))

    # 2. Open kraft-interior white-walled rectangular tray angled lower-right
    tx, ty, th, wall = 0.072, -0.048, 0.036, 0.0036
    parent = bpy.data.objects.new("TrayRoot", None)
    bpy.context.scene.collection.objects.link(parent)
    parent.location = Vector((tx, ty, 0.0))
    parent.rotation_euler = Euler((0, 0, math.radians(12)))

    def child_box(name, sx, sy, sz, loc, mat):
        o = prod.add_box(name, sx, sy, sz, loc=loc, bevel=0.0009, mat=mat)
        o.parent = parent
        return o

    tw, td = VBOX_W * 0.985, VBOX_D * 0.985
    child_box("T_Floor", tw - wall, td - wall, wall, (0, 0, wall / 2), mkraft)
    child_box("T_N_Out", tw, wall, th, (0, td / 2 - wall / 2, th / 2), mw)
    child_box("T_S_Out", tw, wall, th, (0, -td / 2 + wall / 2, th / 2), mw)
    child_box("T_E_Out", wall, td - 2 * wall, th, (tw / 2 - wall / 2, 0, th / 2), mw)
    child_box("T_W_Out", wall, td - 2 * wall, th, (-tw / 2 + wall / 2, 0, th / 2), mw)
    child_box("T_N_In", tw - 2 * wall, 0.001, th - wall, (0, td / 2 - wall - 0.0006, th / 2 + wall / 2), mkraft)
    child_box("T_S_In", tw - 2 * wall, 0.001, th - wall, (0, -td / 2 + wall + 0.0006, th / 2 + wall / 2), mkraft)
    child_box("T_E_In", 0.001, td - 2 * wall, th - wall, (tw / 2 - wall - 0.0006, 0, th / 2 + wall / 2), mkraft)
    child_box("T_W_In", 0.001, td - 2 * wall, th - wall, (-tw / 2 + wall + 0.0006, 0, th / 2 + wall / 2), mkraft)

    # Build 4 organic template shapes & scatter 115 real 2.0mm pieces inside tray (printed + speckled cool greyboard backs!)
    rng = random.Random(202612)
    flip_variants = [(1, -1, 1, -1), (1, 1, -1, -1), (-1, 1, 1, -1), (1, -1, -1, 1)]
    for idx in range(115):
        layer = idx // 30
        px = rng.uniform(-tw * 0.37, tw * 0.37)
        py = rng.uniform(-td * 0.39, td * 0.39)
        pz = wall + 0.003 + layer * 0.0052 + rng.uniform(0, 0.0022)
        p = v3.make_organic_loose_piece_3d(
            f"TP_{idx}", 0.0195, 0.0195, flip_variants[idx % 4], 3000 + idx,
            mat_print, mat_side, mat_back,
            uv_center=(rng.uniform(0.14, 0.86), rng.uniform(0.16, 0.86)),
            uv_scale=(1.0 / 0.269, 1.0 / 0.343),
        )
        p.parent = parent
        p.location = Vector((px, py, pz))
        flip = math.pi if idx % 3 == 0 else 0.0
        p.rotation_euler = Euler((flip + math.radians(rng.uniform(-18, 18)),
                                  math.radians(rng.uniform(-18, 18)),
                                  math.radians(rng.uniform(0, 360))))

    # 8 clean loose 2.0mm pieces resting flat lower-left (6 colorful printed + 2 flipped speckled cool blue-grey backs!)
    loose_spec = [
        (-0.115, -0.072, 14, False, (0.22, 0.56)),
        (-0.082, -0.068, -28, True, (0.45, 0.50)),
        (-0.128, -0.104, 46, False, (0.68, 0.42)),
        (-0.092, -0.108, -12, False, (0.48, 0.72)),
        (-0.056, -0.095, 62, False, (0.78, 0.38)),
        (-0.112, -0.138, -36, True, (0.35, 0.65)),
        (-0.070, -0.136, 22, False, (0.30, 0.80)),
        (-0.040, -0.128, -48, False, (0.58, 0.58)),
    ]
    for i, (px, py, deg, is_back, uvc) in enumerate(loose_spec):
        p = v3.make_organic_loose_piece_3d(
            f"LP_{i}", 0.0195, 0.0195, flip_variants[i % 4], 4100 + i,
            mat_print, mat_side, mat_back, uv_center=uvc, uv_scale=(1.0 / 0.269, 1.0 / 0.343),
        )
        p.location = Vector((px, py, 0.0020 if is_back else 0.0))
        p.rotation_euler = Euler((math.pi if is_back else 0.0, 0.0, math.radians(deg)))

    v2.add_light("Key", (-0.65, -0.35, 0.72), (0, 0, 0.02), energy=28, sx=0.75, sy=0.75)
    v2.add_light("Fill", (0.65, -0.20, 0.65), (0, 0, 0.02), energy=15, sx=0.80, sy=0.80)
    prod.add_cam((0.0, -0.22, 0.66), (0.0, -0.01, 0.015), lens=62.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def render_v3_xmas_macro(out_name: str):
    """Proven 10/10 V3 shared-curve zero-gap 4x3 tabletop macro for Christmas Village!
    Samples the glowing golden lantern + red holly bow + snow-dusted evergreen pine needles (`uv_origin=(0.24, 0.56)`),
    with crisp 0.22mm interlocking crevices, +10.5mm lifted matching piece, and cleanly spaced flipped greyboard piece!"""
    prod.reset_studio(res=1456, samples=64)
    prod.add_box("Floor", 2.0, 2.0, 0.02, loc=(0, 0, -0.01), bevel=0.0,
                 mat=prod.mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))

    mat_print = v3.mat_loose_piece_print(ART_XMAS)
    mat_side = v3.mat_real_greyboard_core(is_side_wall=True)
    mat_back = v3.mat_real_greyboard_core(is_side_wall=False)

    cols, rows = 4, 3
    pw, ph, T = 0.0195, 0.0195, 0.0020
    rng = np.random.default_rng(7059)

    verts = np.zeros((rows + 1, cols + 1, 2), dtype=np.float32)
    for r in range(rows + 1):
        for c in range(cols + 1):
            x = (c - cols / 2.0) * pw - 0.018
            y = (r - rows / 2.0) * ph
            if 0 < c < cols:
                x += float(rng.uniform(-0.0009, 0.0009))
            if 0 < r < rows:
                y += float(rng.uniform(-0.0009, 0.0009))
            verts[r, c] = (x, y)

    h_edges = {}
    for r in range(rows + 1):
        for c in range(cols):
            p0, p1 = verts[r, c], verts[r, c + 1]
            if r == 0:
                h_edges[(r, c)] = np.vstack((p0, p1))
            else:
                if r == 1 and c == 2:
                    fl = -1.0
                elif r == 2 and c == 2:
                    fl = 1.0
                else:
                    fl = 1.0 if rng.random() < 0.5 else -1.0
                h_edges[(r, c)] = v2.make_organic_edge_points(p0, p1, fl, rng, samples_per_seg=14)

    v_edges = {}
    for r in range(rows):
        for c in range(cols + 1):
            p0, p1 = verts[r, c], verts[r + 1, c]
            if c == cols:
                v_edges[(r, c)] = np.vstack((p0, p1))
            else:
                if r == 1 and c == 2:
                    fl = 1.0
                elif r == 1 and c == 3:
                    fl = -1.0
                else:
                    fl = 1.0 if rng.random() < 0.5 else -1.0
                v_edges[(r, c)] = v2.make_organic_edge_points(p0, p1, fl, rng, samples_per_seg=14)

    # High-contrast glowing golden street lantern + red holly ribbon + crisp snow-dusted pines!
    uv_origin = (0.24, 0.56)
    uv_scale = (1.0 / 0.269, 1.0 / 0.343)

    for r in range(rows):
        for c in range(cols):
            bot = h_edges[(r, c)][:-1]
            rgt = v_edges[(r, c + 1)][:-1]
            top = h_edges[(r + 1, c)][::-1][:-1]
            lft = v_edges[(r, c)][::-1][:-1]
            loop = np.vstack((bot, rgt, top, lft))
            ob = macro_fix.build_clean_macro_piece(
                f"XMacro_{r}_{c}", loop, T, mat_print, mat_side, mat_back,
                uv_origin, uv_scale, inset_m=0.00011, bevel_off=0.00040
            )
            cx, cy = float(loop[:, 0].mean()), float(loop[:, 1].mean())
            for v in ob.data.vertices:
                v.co.x -= cx
                v.co.y -= cy
            ob.data.update()
            if r == 1 and c == 2:
                ob.location = Vector((cx + 0.0010, cy + 0.0018, 0.0110))
                ob.rotation_euler = Euler((math.radians(10.0), math.radians(-8.0), math.radians(3.0)))
            else:
                ob.location = Vector((cx, cy, 0.0))
                ob.rotation_euler = Euler((
                    math.radians(float(rng.uniform(-0.55, 0.55))),
                    math.radians(float(rng.uniform(-0.55, 0.55))),
                    0.0,
                ))

    p_back = v3.make_organic_loose_piece_3d(
        "XMacro_FlippedBack", 0.020, 0.020, (1, -1, 1, -1), 7815,
        mat_print, mat_side, mat_back, uv_center=(0.24, 0.56), uv_scale=(1.0 / 0.269, 1.0 / 0.343)
    )
    p_back.location = Vector((0.043, -0.006, T))
    p_back.rotation_euler = Euler((math.pi, 0.0, math.radians(-18.0)))

    v2.add_light("RakingKey", (-0.22, 0.12, 0.17), (0.0, 0.0, 0.002), energy=6.5, sx=0.18, sy=0.14, color=(1.0, 0.98, 0.95))
    v2.add_light("TopFill", (0.14, -0.10, 0.34), (0.0, 0.0, 0.0), energy=4.2, sx=0.38, sy=0.38, color=(0.95, 0.97, 1.0))
    prod.add_cam((0.012, -0.180, 0.160), (0.006, -0.002, 0.003), lens=78.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def render_v3_xmas_greyboard_mat(out_name: str):
    prod.reset_studio(res=1456, samples=64)
    prod.add_box("Floor", 2.0, 2.0, 0.02, loc=(0, 0, -0.01), bevel=0.0,
                 mat=prod.mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))

    mat_print = v3.mat_loose_piece_print(ART_XMAS)
    mat_side = v3.mat_real_greyboard_core(is_side_wall=True)
    mat_back = v3.mat_real_greyboard_core(is_side_wall=False)
    T = 0.0020

    p1 = v3.make_organic_loose_piece_3d(
        "XRef_Front", 0.020, 0.020, (1, -1, 1, -1), 7901,
        mat_print, mat_side, mat_back, uv_center=(0.24, 0.56), uv_scale=(1.0 / 0.269, 1.0 / 0.343)
    )
    p1.location = Vector((-0.020, -0.004, 0.0))
    p1.rotation_euler = Euler((0.0, 0.0, math.radians(-16.0)))

    p2 = v3.make_organic_loose_piece_3d(
        "XRef_Back", 0.020, 0.020, (1, 1, -1, -1), 7902,
        mat_print, mat_side, mat_back, uv_center=(0.45, 0.45), uv_scale=(1.0 / 0.269, 1.0 / 0.343)
    )
    p2.location = Vector((0.019, 0.005, T))
    p2.rotation_euler = Euler((math.pi, 0.0, math.radians(18.0)))

    p3 = v3.make_organic_loose_piece_3d(
        "XRef_Tilt", 0.020, 0.020, (-1, 1, 1, -1), 7903,
        mat_print, mat_side, mat_back, uv_center=(0.62, 0.46), uv_scale=(1.0 / 0.269, 1.0 / 0.343)
    )
    p3.location = Vector((0.000, -0.019, 0.0014))
    p3.rotation_euler = Euler((math.radians(8.0), math.radians(-5.0), math.radians(12.0)))

    v2.add_light("SoftKey", (-0.14, 0.08, 0.22), (0.0, 0.0, 0.002), energy=4.8, sx=0.20, sy=0.16, color=(1.0, 0.98, 0.95))
    v2.add_light("TopFill", (0.14, -0.08, 0.30), (0.0, 0.0, 0.0), energy=3.8, sx=0.35, sy=0.35, color=(0.95, 0.97, 1.0))
    prod.add_cam((0.002, -0.122, 0.090), (0.000, -0.003, 0.002), lens=80.0)
    bpy.context.scene.render.filepath = str(OUT_REF / out_name)
    bpy.ops.render.render(write_still=True)
    print("SAVED", out_name)


def main():
    t0 = time.time()
    # Point prod.MAP_CACHE to our vertical xmas map cache cleanly
    prod.MAP_CACHE = MAP_CACHE

    maps_110 = prod.ensure_v3_maps("110v", 1920, 2400, 10, 11, DIM_110_V[0] * 1000.0, seed=81101)
    maps_252 = prod.ensure_v3_maps("252v", 2042, 2600, 14, 18, DIM_252_V[0] * 1000.0, seed=82521)
    maps_520 = prod.ensure_v3_maps("520v", 2560, 3200, 20, 26, DIM_520_V[0] * 1000.0, seed=85201)

    render_v3_vertical_puzzle("ref_xmas_puzzle_110.png", DIM_110_V, maps_110, 10, 11, 81101)
    render_v3_vertical_puzzle("ref_xmas_puzzle_252.png", DIM_252_V, maps_252, 14, 18, 82521)
    render_v3_vertical_puzzle("ref_xmas_puzzle_520.png", DIM_520_V, maps_520, 20, 26, 85201)

    render_v3_vertical_box("ref_xmas_box_252.png", "lbl_xmas_252.png")
    render_v3_vertical_box("ref_xmas_box_520.png", "lbl_xmas_520.png")

    render_v3_vertical_pair("ref_xmas_pair_252.png", DIM_252_V, maps_252, 14, 18, 82521, "lbl_xmas_252.png")
    render_v3_vertical_pair("ref_xmas_pair_520.png", DIM_520_V, maps_520, 20, 26, 85201, "lbl_xmas_520.png")

    render_v3_3sizes_lineup("ref_xmas_3sizes.png", maps_110, maps_252, maps_520)
    render_v3_open_box("ref_xmas_openbox_252.png", "lbl_xmas_252.png")
    render_v3_xmas_macro("ref_xmas_macro_2mm.png")
    render_v3_xmas_greyboard_mat("ref_xmas_greyboard_mat.png")

    print(f"=== ALL 11 XMAS V3 REFS DONE IN {time.time()-t0:.1f}s ===")


if __name__ == "__main__":
    main()
