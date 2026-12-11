# -*- coding: utf-8 -*-
"""Rebuild ONLY `ref_macro_tabletop_cardboard.png` (used solely by 05_kalite_makro_2mm_baski)
to fix all 3 macro geometry issues:
1. Visible crisp 0.22mm interlocking cut crevices & 0.40mm rolled lips between ALL 11 seated pieces!
2. Lifted matching piece elevated cleanly (+10.5mm) with clear daylight above its single-layer 2.0mm empty socket
   (eliminates the tab-over-tab double-step illusion!).
3. Wide clean 22mm separation between the board's right edge and the overturned speckled cool blue-grey piece
   (eliminates bottom-right corner flap merging!) + bright warm golden-fur/amber-leaf print across all pieces.
"""
import math
import time
from pathlib import Path
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Vector
import mathutils.geometry as mg

SCRATCH = Path(__file__).parent
sys.path.insert(0, str(SCRATCH))
import make_pillow_v2_organic as v2
import test_greyboard_v3 as v3
import build_all_v3_greyboard_refs as prod

OUT_PATH = prod.OUT_REF / "ref_macro_tabletop_cardboard.png"


def inset_ccw_loop(loop: np.ndarray, inset_m: float) -> np.ndarray:
    """Gently shrink a CCW 2D contour inward along vertex normals by inset_m (creates crisp 0.22mm physical die-cut slit)."""
    n = len(loop)
    out = np.empty_like(loop)
    for i in range(n):
        p_prev = loop[(i - 1) % n]
        p_cur = loop[i]
        p_next = loop[(i + 1) % n]
        e1 = p_cur - p_prev
        e2 = p_next - p_cur
        l1 = float(np.hypot(e1[0], e1[1])) + 1e-12
        l2 = float(np.hypot(e2[0], e2[1])) + 1e-12
        # Inward normal for CCW polygon is (-ey, +ex)
        n1 = np.array([-e1[1] / l1, e1[0] / l1], dtype=np.float32)
        n2 = np.array([-e2[1] / l2, e2[0] / l2], dtype=np.float32)
        avg = n1 + n2
        la = float(np.hypot(avg[0], avg[1]))
        if la < 1e-6:
            avg = n1
        else:
            avg /= la
        # Clamp miter factor at corners so sharp angles never overshoot
        miter = min(1.35, 1.0 / max(0.55, float(np.dot(avg, n1))))
        out[i] = p_cur + avg * (inset_m * miter)
    return out


def build_clean_macro_piece(name, loop, thick, mat_print, mat_side, mat_back, uv_origin, uv_scale,
                            inset_m=0.00011, bevel_off=0.00040):
    clean_arr = [loop[0]]
    for p in loop[1:]:
        if math.hypot(float(p[0] - clean_arr[-1][0]), float(p[1] - clean_arr[-1][1])) >= 0.00028:
            clean_arr.append(p)
    if math.hypot(float(clean_arr[0][0] - clean_arr[-1][0]), float(clean_arr[0][1] - clean_arr[-1][1])) < 0.00028:
        clean_arr.pop()
    arr = np.array(clean_arr, dtype=np.float32)
    if inset_m > 0:
        arr = inset_ccw_loop(arr, inset_m)
    clean = [(float(p[0]), float(p[1])) for p in arr]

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

    res = bmesh.ops.bevel(
        bm, geom=rim_edges_top, offset=bevel_off, offset_type="OFFSET",
        segments=4, profile=0.60, affect="EDGES", clamp_overlap=True,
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
                vy = max(0.0, min(1.0, co.z / (thick - bevel_off * 0.9)))
                lp[uv_layer].uv = (co.x * 12.0 + co.y * 12.0, vy)

    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_print)
    me.materials.append(mat_side)
    me.materials.append(mat_back)
    return ob


def main():
    t0 = time.time()
    prod.reset_studio(res=1456, samples=64)
    prod.add_box("Floor", 2.0, 2.0, 0.02, loc=(0, 0, -0.01), bevel=0.0,
                 mat=prod.mat_simple("WhiteBg", (0.95, 0.94, 0.92), rough=0.88))

    mat_print = v3.mat_loose_piece_print(prod.ART_DOG_4X)
    mat_side = v3.mat_real_greyboard_core(is_side_wall=True)
    mat_back = v3.mat_real_greyboard_core(is_side_wall=False)

    cols, rows = 4, 3
    pw, ph, T = 0.0195, 0.0195, 0.0020
    rng = np.random.default_rng(5059)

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

    # Deterministic clean alternating tabs around the lifted piece (r=1, c=2):
    # Top=OUT, Bottom=OUT, Left=IN, Right=IN -> crystal-clear unmistakable matching silhouette!
    h_edges = {}
    for r in range(rows + 1):
        for c in range(cols):
            p0, p1 = verts[r, c], verts[r, c + 1]
            if r == 0:
                h_edges[(r, c)] = np.vstack((p0, p1))
            else:
                if r == 1 and c == 2:
                    fl = -1.0  # bottom of lifted piece protrudes downward (+tab) -> socket goes down!
                elif r == 2 and c == 2:
                    fl = 1.0   # top of lifted piece protrudes upward (+tab) -> socket goes up!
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
                    fl = 1.0   # left of lifted piece curves INWARD (socket on lifted piece, tab on neighbor!)
                elif r == 1 and c == 3:
                    fl = -1.0  # right of lifted piece curves INWARD (socket on lifted piece, tab on right neighbor!)
                else:
                    fl = 1.0 if rng.random() < 0.5 else -1.0
                v_edges[(r, c)] = v2.make_organic_edge_points(p0, p1, fl, rng, samples_per_seg=14)

    # Warm bright golden fur + warm amber/orange maple leaves (ZERO black corner smudge!)
    uv_origin = (0.48, 0.36)
    uv_scale = (1.0 / 0.343, 1.0 / 0.269)

    for r in range(rows):
        for c in range(cols):
            bot = h_edges[(r, c)][:-1]
            rgt = v_edges[(r, c + 1)][:-1]
            top = h_edges[(r + 1, c)][::-1][:-1]
            lft = v_edges[(r, c)][::-1][:-1]
            loop = np.vstack((bot, rgt, top, lft))

            # Crisp 0.11mm inset per piece = 0.22mm authentic die-cut hairline crevice so FLUX sees EVERY seam!
            ob = build_clean_macro_piece(
                f"MacroP_{r}_{c}", loop, T, mat_print, mat_side, mat_back,
                uv_origin, uv_scale, inset_m=0.00011, bevel_off=0.00040
            )
            cx, cy = float(loop[:, 0].mean()), float(loop[:, 1].mean())
            for v in ob.data.vertices:
                v.co.x -= cx
                v.co.y -= cy
            ob.data.update()

            if r == 1 and c == 2:
                # Lifted cleanly +10.5mm with clear daylight over its exact empty socket (NO double-step overlap!)
                ob.location = Vector((cx + 0.0010, cy + 0.0018, 0.0110))
                ob.rotation_euler = Euler((math.radians(10.0), math.radians(-8.0), math.radians(3.0)))
            else:
                ob.location = Vector((cx, cy, 0.0))
                ob.rotation_euler = Euler((
                    math.radians(float(rng.uniform(-0.55, 0.55))),
                    math.radians(float(rng.uniform(-0.55, 0.55))),
                    0.0,
                ))

    # Overturned speckled cool blue-grey piece well separated (+22mm clean gap to the right of the board!)
    p_back = v3.make_organic_loose_piece_3d(
        "Macro_FlippedBack", 0.020, 0.020, (1, -1, 1, -1), 815,
        mat_print, mat_side, mat_back, uv_center=(0.45, 0.38)
    )
    p_back.location = Vector((0.043, -0.006, T))
    p_back.rotation_euler = Euler((math.pi, 0.0, math.radians(-18.0)))

    # Raking directional studio window light to make ALL 11 seated interlocking piece seams gleam clearly!
    v2.add_light("RakingKey", (-0.22, 0.12, 0.17), (0.0, 0.0, 0.002), energy=6.5, sx=0.18, sy=0.14, color=(1.0, 0.98, 0.95))
    v2.add_light("TopFill", (0.14, -0.10, 0.34), (0.0, 0.0, 0.0), energy=4.2, sx=0.38, sy=0.38, color=(0.95, 0.97, 1.0))
    prod.add_cam((0.012, -0.180, 0.160), (0.006, -0.002, 0.003), lens=78.0)
    bpy.context.scene.render.filepath = str(OUT_PATH)
    bpy.ops.render.render(write_still=True)
    print(f"SAVED {OUT_PATH} in {time.time()-t0:.2f}s")


if __name__ == "__main__":
    main()
