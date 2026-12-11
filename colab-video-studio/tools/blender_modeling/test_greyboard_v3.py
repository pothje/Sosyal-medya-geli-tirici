# -*- coding: utf-8 -*-
"""V3 Greyboard Calibration — matched directly to the user's real hand-held puzzle piece photo!

Upgrades over previous side-edge test:
1. True cool blue-grey recycled puzzle chipboard (Eska / greyboard: sRGB ~0.54/0.56/0.57
   with fine isotropic salt-and-pepper cellulose pulp fibers — ZERO beige wood/stone stripes!).
2. Authentic 2-layer die-cut sandwich on the 2.0mm edge:
   - Top ~0.26mm: printed photo paper rolled softly downward by the steel rule die!
   - Under lip (~0.15mm): hair-thin crisp white art-paper backing layer
   - Core (~1.60mm): matte speckled cool blue-grey fibrous chipboard
3. Renders BOTH:
   - Assembled puzzle 2.0mm edge macro + hero 3/4 view
   - Loose 3D organic pieces (printed front + speckled blue-grey back + 2.0mm sandwich rim)
     so the user can directly compare front/back/side against their real hand photo!
"""
import math
import time
from pathlib import Path
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
import mathutils.geometry as mg

sys.path.insert(0, str(Path(__file__).parent))
import make_pillow_v2_organic as v2
import test_cardboard_edge as edge_mod

ART_DOG_4X = v2.ART_DOG_4X
OUT_DIR = v2.OUT_DIR
DIM_252 = v2.DIM_252  # strictly 2.0 mm!


def mat_real_greyboard_core(is_side_wall: bool = True):
    """Authentic speckled cool blue-grey recycled puzzle chipboard (matched to real hand photo!).
    If is_side_wall=True, includes the hair-thin crisp white paper backing strip at top of the 2mm wall.
    """
    m = bpy.data.materials.new("RealGreyboardSide" if is_side_wall else "RealGreyboardBack")
    b = v2.bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")

    # 1. Fine isotropic salt-and-pepper cellulose fibers (in true 3D object meters -> zero stretching!)
    n_fine = nt.nodes.new("ShaderNodeTexNoise")
    n_fine.inputs["Scale"].default_value = 3200.0
    n_fine.inputs["Detail"].default_value = 15.0
    n_fine.inputs["Roughness"].default_value = 0.86
    nt.links.new(tc.outputs["Object"], n_fine.inputs["Vector"])

    # 2. Medium mottled recycled-paper pulp patches (gives that authentic Eska greyboard mottling!)
    n_med = nt.nodes.new("ShaderNodeTexNoise")
    n_med.inputs["Scale"].default_value = 780.0
    n_med.inputs["Detail"].default_value = 10.0
    n_med.inputs["Roughness"].default_value = 0.78
    nt.links.new(tc.outputs["Object"], n_med.inputs["Vector"])

    # 3. Tiny crisp dark recycled-pulp & pale cotton flecks (Voronoi micro-speckle!)
    n_fleck = nt.nodes.new("ShaderNodeTexVoronoi")
    n_fleck.inputs["Scale"].default_value = 2600.0
    nt.links.new(tc.outputs["Object"], n_fleck.inputs["Vector"])

    # Base cool slate/blue-grey recycled chipboard (calibrated directly from user's hand photo!)
    c_base = v2.mix_rgba(nt, "MIX")
    if is_side_wall:
        c_base.inputs["A"].default_value = v2.lin4((0.50, 0.52, 0.54))  # core cool medium greyboard
        c_base.inputs["B"].default_value = v2.lin4((0.63, 0.65, 0.66))  # pale mottled cellulose pulp
    else:
        # Flat back catches more overhead sky light -> slightly deeper cool slate-greyboard albedo matches hand photo!
        c_base.inputs["A"].default_value = v2.lin4((0.40, 0.43, 0.46))  # classic blue-grey Eska backing
        c_base.inputs["B"].default_value = v2.lin4((0.53, 0.56, 0.58))  # mottled pale recycled fibers
    nt.links.new(n_med.outputs["Fac"], c_base.inputs["Factor"])

    # Fine bright pale cellulose hairs
    c_hi = v2.mix_rgba(nt, "MIX")
    c_hi.inputs["B"].default_value = v2.lin4((0.76, 0.78, 0.79) if is_side_wall else (0.66, 0.68, 0.70))
    hi_fac = nt.nodes.new("ShaderNodeMapRange")
    hi_fac.inputs["From Min"].default_value = 0.44
    hi_fac.inputs["From Max"].default_value = 0.74
    hi_fac.inputs["To Min"].default_value = 0.0
    hi_fac.inputs["To Max"].default_value = 0.52 if is_side_wall else 0.44
    nt.links.new(n_fine.outputs["Fac"], hi_fac.inputs["Value"])
    nt.links.new(hi_fac.outputs["Result"], c_hi.inputs["Factor"])
    nt.links.new(c_base.outputs["Result"], c_hi.inputs["A"])

    # Tiny dark recycled-ink/pulp specks (characteristic of real grey puzzle cardboard!)
    c_dk = v2.mix_rgba(nt, "MIX")
    c_dk.inputs["B"].default_value = v2.lin4((0.30, 0.32, 0.34) if is_side_wall else (0.25, 0.27, 0.30))
    dk_fac = nt.nodes.new("ShaderNodeMapRange")
    dk_fac.inputs["From Min"].default_value = 0.00
    dk_fac.inputs["From Max"].default_value = 0.24
    dk_fac.inputs["To Min"].default_value = 0.48
    dk_fac.inputs["To Max"].default_value = 0.0
    nt.links.new(n_fleck.outputs["Distance"], dk_fac.inputs["Value"])
    nt.links.new(dk_fac.outputs["Result"], c_dk.inputs["Factor"])
    nt.links.new(c_hi.outputs["Result"], c_dk.inputs["A"])

    col_out = c_dk.outputs["Result"]

    if is_side_wall:
        # Authentic hair-thin crisp WHITE coated-paper backing strip right under the printed top!
        # UV.y on side wall goes 0 (bottom grey back) .. 1 (top where printed photo wraps over)
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tc.outputs["UV"], sep.inputs["Vector"])

        # Very faint horizontal compression line just inside the greyboard + crisp white paper top band (v > 0.85)
        white_band = nt.nodes.new("ShaderNodeMapRange")
        white_band.inputs["From Min"].default_value = 0.84
        white_band.inputs["From Max"].default_value = 0.90
        white_band.inputs["To Min"].default_value = 0.0
        white_band.inputs["To Max"].default_value = 0.92
        nt.links.new(sep.outputs["Y"], white_band.inputs["Value"])

        c_sand = v2.mix_rgba(nt, "MIX")
        c_sand.inputs["B"].default_value = v2.lin4((0.94, 0.94, 0.92))  # crisp white laminated print paper backing!
        nt.links.new(white_band.outputs["Result"], c_sand.inputs["Factor"])
        nt.links.new(col_out, c_sand.inputs["A"])
        col_out = c_sand.outputs["Result"]

        # Subtle micro-AO darkening inside piece-joint notches & table contact line (4 samples -> ultra fast!)
        ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
        ao.samples = 4
        ao.inputs["Distance"].default_value = 0.0018
        nt.links.new(col_out, ao.inputs["Color"])
        ao_pow = nt.nodes.new("ShaderNodeMath")
        ao_pow.operation = "POWER"
        ao_pow.inputs[1].default_value = 1.4
        nt.links.new(ao.outputs["AO"], ao_pow.inputs[0])

        c_ao = v2.mix_rgba(nt, "MULTIPLY", 0.65)
        nt.links.new(col_out, c_ao.inputs["A"])
        nt.links.new(ao_pow.outputs["Value"], c_ao.inputs["B"])
        col_out = c_ao.outputs["Result"]

    nt.links.new(col_out, b.inputs["Base Color"])

    # Real uncoated fibrous greyboard: dead matte (0.94 side / 0.88 back — gentle pressed paper sheen on flat back)
    v2.set_in(b, "Roughness", 0.95 if is_side_wall else 0.86)
    v2.set_in(b, "Specular IOR Level", 0.06 if is_side_wall else 0.14)

    # Authentic fibrous paperboard bump (sheared rough on cut side wall, finer pressed grain on flat back!)
    h_comb = nt.nodes.new("ShaderNodeMath")
    h_comb.operation = "MULTIPLY_ADD"
    h_comb.inputs[1].default_value = 0.45
    nt.links.new(n_med.outputs["Fac"], h_comb.inputs[0])
    nt.links.new(n_fine.outputs["Fac"], h_comb.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.85 if is_side_wall else 0.42
    bump.inputs["Distance"].default_value = 0.00050 if is_side_wall else 0.00028
    nt.links.new(h_comb.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def make_greyboard_notched_board(mat_top, mat_side, cols=18, rows=14, seed=25207):
    """Build 2.0mm assembled puzzle board with:
    - Real 3D piece-by-piece vertical seam notches matching organic cutlines on top
    - Top 0.28mm pressed printed photo lip curving smoothly downward (mat_top)
    - Underneath: hair-thin crisp white art-paper strip + speckled cool blue-grey fibrous chipboard (mat_side)
    """
    W, H, T = DIM_252
    rng = np.random.default_rng(seed + 99)
    b_xs, r_ys, t_xs, l_ys = edge_mod.get_border_seam_positions(cols, rows, seed)

    def build_edge_samples(length_m: float, seams_01: list[float], n_sub_per_piece: int = 12):
        seams_m = [0.0] + [s * length_m for s in seams_01] + [length_m]
        pts = []
        n_pieces = len(seams_m) - 1
        piece_in = rng.uniform(-0.00011, 0.00011, n_pieces)
        piece_dz = rng.uniform(-0.00004, 0.00004, n_pieces)
        notch_half = 0.00030
        notch_depth = 0.00034

        for pi in range(n_pieces):
            a, b = seams_m[pi], seams_m[pi + 1]
            p_off, p_z = float(piece_in[pi]), float(piece_dz[pi])
            if pi > 0:
                pts.append((a + notch_half * 0.42, -notch_depth * 0.55 + p_off, p_z - 0.00005))
                pts.append((a + notch_half * 1.15, p_off, p_z))
            else:
                pts.append((a, p_off, p_z))
            s0 = a + (notch_half * 1.6 if pi > 0 else 0.0006)
            s1 = b - (notch_half * 1.6 if pi < n_pieces - 1 else 0.0006)
            for k in range(1, n_sub_per_piece):
                u = k / float(n_sub_per_piece)
                sm = s0 + u * (s1 - s0)
                pts.append((sm, p_off + float(rng.uniform(-0.000045, 0.000045)), p_z + float(rng.uniform(-0.00002, 0.00002))))
            if pi < n_pieces - 1:
                pts.append((b - notch_half * 1.15, p_off, p_z))
                pts.append((b - notch_half * 0.42, -notch_depth * 0.55 + p_off, p_z - 0.00005))
                pts.append((b, -notch_depth, -0.00016))
        return pts

    perim = []
    cum_s = 0.0

    def add_side(samples, fn_xy, nx, ny):
        nonlocal cum_s
        prev = None
        for sm, in_off, zj in samples:
            x, y = fn_xy(sm, in_off)
            if prev is not None:
                cum_s += math.hypot(x - prev[0], y - prev[1])
            perim.append((x, y, nx, ny, zj, cum_s))
            prev = (x, y)

    add_side(build_edge_samples(W, b_xs), lambda s, o: (-W / 2 + s, -H / 2 - o), 0.0, -1.0)
    add_side(build_edge_samples(H, r_ys), lambda s, o: (W / 2 + o, -H / 2 + s), 1.0, 0.0)
    add_side(build_edge_samples(W, [1.0 - x for x in reversed(t_xs)]), lambda s, o: (W / 2 - s, H / 2 + o), 0.0, 1.0)
    add_side(build_edge_samples(H, [1.0 - y for y in reversed(l_ys)]), lambda s, o: (-W / 2 - o, H / 2 - s), -1.0, 0.0)
    n_p = len(perim)

    # 6 vertical rings:
    # 0..3 -> 0.00..1.72mm (sheared speckled greyboard + crisp white paper top strip at ring 3)
    # 3..5 -> 1.72..2.00mm (printed photo face curving softly over the die-pressed top shoulder!)
    rings_spec = [
        (0.00, 0.00004, 0.00003, 0.00),  # crisp sheared bottom greyboard edge resting flush on table
        (0.28, 0.00000, 0.00005, 0.32),  # rough fibrous greyboard core
        (0.62, 0.00001, 0.00005, 0.72),  # rough fibrous greyboard core
        (0.86, 0.00004, 0.000025, 1.00), # crisp white laminated art-paper backing line!
        (0.95, 0.00016, 0.00001, 1.00),  # die-pressed rolled printed shoulder mid
        (1.00, 0.00034, 0.00000, 1.00),  # planar top printed face boundary (strictly z=T!)
    ]

    me = bpy.data.meshes.new("PuzzleBoard_GreyboardV3")
    ob = bpy.data.objects.new("PuzzleBoard_GreyboardV3", me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    ring_verts = []
    for ri, (zf, inset, famp, _) in enumerate(rings_spec):
        rv = []
        for x, y, nx, ny, zj, _ in perim:
            if ri == len(rings_spec) - 1:
                vx, vy, vz = x - nx * inset, y - ny * inset, T
            else:
                jn = float(rng.uniform(-famp, famp)) if famp > 0 else 0.0
                vx = x - nx * (inset + jn)
                vy = y - ny * (inset + jn)
                vz = max(0.0, min(T - 0.00004, zf * T + zj * zf))
            rv.append(bm.verts.new((vx, vy, vz)))
        ring_verts.append(rv)

    for ri in range(len(rings_spec) - 1):
        is_print_roll = ri >= 3  # top 2 rolled rings carry the printed photo curving softly over the die-pressed lip!
        v0, v1 = rings_spec[ri][3], rings_spec[ri + 1][3]
        r_lo, r_hi = ring_verts[ri], ring_verts[ri + 1]
        for i in range(n_p):
            j = (i + 1) % n_p
            f = bm.faces.new((r_lo[i], r_lo[j], r_hi[j], r_hi[i]))
            if is_print_roll:
                f.material_index = 0
                f.smooth = True
                for lp in f.loops:
                    co = lp.vert.co
                    lp[uv_layer].uv = (max(0.0, min(1.0, (co.x + W / 2) / W)), max(0.0, min(1.0, (co.y + H / 2) / H)))
            else:
                f.material_index = 1
                f.smooth = False
                u0 = perim[i][5]
                u1 = perim[j][5] if j > 0 else (perim[-1][5] + 0.002)
                for lp, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                    lp[uv_layer].uv = uv

    top_f = bm.faces.new(ring_verts[-1])
    top_f.material_index = 0
    top_f.smooth = False
    bot_f = bm.faces.new(list(reversed(ring_verts[0])))
    bot_f.material_index = 1
    bot_f.smooth = False
    bmesh.ops.triangulate(bm, faces=[top_f, bot_f], quad_method="BEAUTY", ngon_method="BEAUTY")

    for f in bm.faces:
        if f.material_index == 0 and all(abs(lp.vert.co.z - T) < 1e-6 for lp in f.loops):
            f.smooth = False
            for lp in f.loops:
                co = lp.vert.co
                lp[uv_layer].uv = (max(0.0, min(1.0, (co.x + W / 2) / W)), max(0.0, min(1.0, (co.y + H / 2) / H)))

    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_top)
    me.materials.append(mat_side)
    return ob


def mat_loose_piece_print(art_path: Path):
    """Semi-gloss photographic print face for loose 3D cardboard pieces (matches V2 & hand photo!)."""
    m = bpy.data.materials.new("LoosePiecePrint")
    b = v2.bsdf_of(m)
    nt = m.node_tree
    art = nt.nodes.new("ShaderNodeTexImage")
    art.image = bpy.data.images.load(str(art_path), check_existing=True)
    art.extension = "EXTEND"
    nt.links.new(art.outputs["Color"], b.inputs["Base Color"])
    v2.set_in(b, "Roughness", 0.31)
    v2.set_in(b, "Specular IOR Level", 0.44)
    v2.set_in(b, "Coat Weight", 0.25)
    v2.set_in(b, "Coat Roughness", 0.24)
    # Subtle fine coated photo paper tooth
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 2200.0
    n.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.035
    bump.inputs["Distance"].default_value = 0.00012
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def make_organic_loose_piece_3d(name, w_m, h_m, flips, seed, mat_print, mat_side, mat_back,
                                uv_center=(0.50, 0.56), uv_scale=(1.0 / 0.343, 1.0 / 0.269)):
    """Build one authentic 2.0mm organic loose cardboard puzzle piece with:
    - Exact organic leaning-lobe silhouette from our V2 curve generator
    - 0.30mm rolled semi-gloss printed top shoulder (ZERO Gouraud flat-top streaks!)
    - Crisp white-paper-over-speckled-greyboard 2.0mm cut rim
    - Speckled cool blue-grey recycled chipboard back
    """
    rng = np.random.default_rng(seed)
    c_pts = [
        np.array([-w_m / 2, -h_m / 2], dtype=np.float32),
        np.array([w_m / 2, -h_m / 2], dtype=np.float32),
        np.array([w_m / 2, h_m / 2], dtype=np.float32),
        np.array([-w_m / 2, h_m / 2], dtype=np.float32),
    ]
    # Subtle organic corner stagger so body isn't a robotic square
    for i in range(4):
        c_pts[i] += rng.uniform(-0.00055, 0.00055, 2).astype(np.float32)

    loop_pts = []
    for i in range(4):
        p0, p1 = c_pts[i], c_pts[(i + 1) % 4]
        fl = flips[i]
        if fl == 0:
            t = np.linspace(0.0, 1.0, 10, endpoint=False)
            seg = p0[None, :] + t[:, None] * (p1 - p0)[None, :]
        else:
            # Make CCW outward normal match +1 = protruding tab, -1 = socket
            seg = v2.make_organic_edge_points(p0, p1, -float(fl), rng, samples_per_seg=14)[:-1]
        loop_pts.append(seg)
    loop = np.vstack(loop_pts)
    # Remove any ultra-close consecutive points (< 0.25mm) so bevel is 100% clean
    clean = [tuple(map(float, loop[0]))]
    for p in loop[1:]:
        if math.hypot(float(p[0]) - clean[-1][0], float(p[1]) - clean[-1][1]) >= 0.00028:
            clean.append((float(p[0]), float(p[1])))
    if math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) < 0.00028:
        clean.pop()

    T = 0.0020  # strictly 2.0 mm!
    tris = mg.tessellate_polygon([clean])
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    top_v = [bm.verts.new((x, y, T)) for x, y in clean]
    bot_v = [bm.verts.new((x, y, 0.0)) for x, y in clean]

    for a, b_i, c_i in tris:
        ft = bm.faces.new((top_v[a], top_v[b_i], top_v[c_i]))
        ft.material_index = 0
        ft.smooth = False  # flat top -> ZERO Gouraud streaks!
        fb = bm.faces.new((bot_v[c_i], bot_v[b_i], bot_v[a]))
        fb.material_index = 2
        fb.smooth = False

    n = len(clean)
    rim_edges_top = []
    cum = 0.0
    for k in range(n):
        kn = (k + 1) % n
        seg_l = math.hypot(clean[kn][0] - clean[k][0], clean[kn][1] - clean[k][1])
        f_side = bm.faces.new((bot_v[k], bot_v[kn], top_v[kn], top_v[k]))
        f_side.material_index = 1
        f_side.smooth = True
        for lp, uv in zip(f_side.loops, ((cum, 0.0), (cum + seg_l, 0.0), (cum + seg_l, 1.0), (cum, 1.0))):
            lp[uv_layer].uv = uv
        cum += seg_l
        e = bm.edges.get((top_v[k], top_v[kn]))
        if e is not None:
            rim_edges_top.append(e)

    # Smooth 0.30mm steel-die top press bevel carrying the printed photo softly over the edge!
    res = bmesh.ops.bevel(
        bm, geom=rim_edges_top, offset=0.00030, offset_type="OFFSET",
        segments=3, profile=0.62, affect="EDGES", clamp_overlap=True,
    )
    for f in res.get("faces", []):
        f.material_index = 0
        f.smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # Assign exact print UVs on mat 0 and crisp vertical UVs on mat 1 side wall!
    u0, v0 = uv_center
    su, sv = uv_scale
    for f in bm.faces:
        if f.material_index == 0:
            for lp in f.loops:
                co = lp.vert.co
                lp[uv_layer].uv = (u0 + co.x * su, v0 + co.y * sv)
        elif f.material_index == 1:
            for lp in f.loops:
                co = lp.vert.co
                # Map z in [0 .. T - 0.00030] to UV.y in [0..1] so crisp white paper line sits right under bevel!
                vy = max(0.0, min(1.0, co.z / (T - 0.00028)))
                lp[uv_layer].uv = (co.x * 10.0 + co.y * 10.0, vy)

    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_print)
    me.materials.append(mat_side)
    me.materials.append(mat_back)
    return ob


def main():
    t0 = time.time()
    norm_p = OUT_DIR / "v2_normal_252.png"
    ao_p = OUT_DIR / "v2_ao_252.png"
    rough_p = OUT_DIR / "v2_rough_252.png"

    sc = v2.setup_scene(samples=64)
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH" and ob.name.startswith("Plane"):
            ob.scale = (4.0, 4.0, 1.0)

    mat_top = v2.mat_v2_real_cardboard(ART_DOG_4X, norm_p, ao_p, rough_p)
    mat_grey_side = mat_real_greyboard_core(is_side_wall=True)
    mat_grey_back = mat_real_greyboard_core(is_side_wall=False)
    mat_loose_art = mat_loose_piece_print(ART_DOG_4X)

    # 1. Assembled puzzle with V3 Greyboard + White-Paper Sandwich 2.0mm Notched Edge!
    board = make_greyboard_notched_board(mat_top, mat_grey_side, cols=18, rows=14, seed=25207)

    cam_edge = v2.add_cam("CamEdgeMacro", loc=(0.015, -0.255, 0.034), target=(-0.015, -0.128, 0.0012), lens=115.0)
    cam_edge.data.clip_start = 0.005
    cam_hero = v2.add_cam("CamHero", loc=(0.14, -0.34, 0.25), target=(0.03, -0.01, 0.001), lens=65.0)
    cam_hero.data.clip_start = 0.005

    sc.camera = cam_edge
    sc.render.filepath = str(OUT_DIR / "edge_v3_greyboard.png")
    bpy.ops.render.render(write_still=True)

    sc.camera = cam_hero
    sc.render.filepath = str(OUT_DIR / "v3_hero_greyboard.png")
    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(board, do_unlink=True)

    # 2. 3 Real Loose 2.0mm Organic Pieces (Front + Flipped Greyboard Back + Leaning Side Sandwich!)
    p1 = make_organic_loose_piece_3d(
        "Piece_Front", 0.020, 0.020, (1, -1, 1, -1), 701,
        mat_loose_art, mat_grey_side, mat_grey_back, uv_center=(0.51, 0.57)
    )
    p1.location = Vector((-0.017, 0.003, 0.0))
    p1.rotation_euler = Euler((0.0, 0.0, math.radians(-14.0)))

    # Flipped piece showing the exact speckled cool blue-grey recycled chipboard back!
    p2 = make_organic_loose_piece_3d(
        "Piece_Back", 0.020, 0.020, (1, 1, -1, -1), 702,
        mat_loose_art, mat_grey_side, mat_grey_back, uv_center=(0.45, 0.45)
    )
    p2.location = Vector((0.017, 0.004, 0.0020))
    p2.rotation_euler = Euler((math.pi, 0.0, math.radians(22.0)))

    # 3rd piece resting tilted cleanly on the front corner of p1 -> reveals BOTH printed face & 2.0mm greyboard+white sandwich!
    p3 = make_organic_loose_piece_3d(
        "Piece_Leaning", 0.020, 0.020, (-1, 1, 1, -1), 703,
        mat_loose_art, mat_grey_side, mat_grey_back, uv_center=(0.47, 0.62)
    )
    p3.location = Vector((-0.002, -0.012, 0.0026))
    p3.rotation_euler = Euler((math.radians(12.0), math.radians(-8.0), math.radians(15.0)))

    cam_loose = v2.add_cam("CamLoosePieces", loc=(0.004, -0.088, 0.056), target=(0.000, -0.001, 0.0022), lens=95.0)
    cam_loose.data.clip_start = 0.005
    sc.camera = cam_loose
    sc.render.filepath = str(OUT_DIR / "v3_loose_greyboard_pieces.png")
    bpy.ops.render.render(write_still=True)

    print(f"[greyboard-v3] All 3 renders done in {time.time()-t0:.2f}s")


if __name__ == "__main__":
    main()
