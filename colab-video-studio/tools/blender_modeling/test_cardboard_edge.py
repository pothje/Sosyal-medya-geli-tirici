# -*- coding: utf-8 -*-
"""Test realistic 3D die-cut cardboard outer edge (piece-by-piece vertical V-notches,
subtle per-piece micro-stagger, compressed layered paperboard plies & sheared fuzzy
cellulose fiber texture) vs old razor-flat single-slab edge.
Reuses cached V2 surface maps -> renders in ~10s on Blender Cycles GPU.
"""
import math
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

import sys
sys.path.insert(0, str(Path(__file__).parent))
import make_pillow_v2_organic as v2

ART_DOG_4X = v2.ART_DOG_4X
OUT_DIR = v2.OUT_DIR
DIM_252 = v2.DIM_252  # (0.343, 0.269, 0.0020) strictly 2.0 mm!


def get_border_seam_positions(cols: int, rows: int, seed: int = 25207):
    """Extract EXACT normalized [0..1] seam positions along all 4 outer edges matching generate_organic_centerline."""
    rng = np.random.default_rng(seed)
    w, h = 2600.0, 2042.0
    dx = w / cols
    dy = h / rows
    row_wave_phase = rng.uniform(0, 2 * math.pi, rows + 1)
    col_wave_phase = rng.uniform(0, 2 * math.pi, cols + 1)

    verts = np.zeros((rows + 1, cols + 1, 2), dtype=np.float32)
    for r in range(rows + 1):
        for c in range(cols + 1):
            x = c * dx
            y = r * dy
            if 0 < c < cols:
                x += 0.042 * dx * math.sin(r * 0.75 + col_wave_phase[c]) + float(rng.uniform(-0.068, 0.068)) * dx
            if 0 < r < rows:
                y += 0.042 * dy * math.sin(c * 0.70 + row_wave_phase[r]) + float(rng.uniform(-0.068, 0.068)) * dy
            verts[r, c, 0] = x / w
            verts[r, c, 1] = y / h

    # Interior seam t-positions in [0..1] for each outer edge:
    bottom_xs = [float(verts[0, c, 0]) for c in range(1, cols)]       # y = 0 (front edge)
    top_xs = [float(verts[rows, c, 0]) for c in range(1, cols)]       # y = 1 (back edge)
    left_ys = [float(verts[r, 0, 1]) for r in range(1, rows)]         # x = 0 (left edge)
    right_ys = [float(verts[r, cols, 1]) for r in range(1, rows)]     # x = 1 (right edge)
    return bottom_xs, right_ys, top_xs, left_ys


def mat_real_fibrous_cardboard_side():
    """Layered, sheared, matte fibrous 2.0mm raw cardboard side wall shader (true isotropic pulp fibers)."""
    m = bpy.data.materials.new("RealCardboardSideWall")
    b = v2.bsdf_of(m)
    nt = m.node_tree

    tc = nt.nodes.new("ShaderNodeTexCoord")

    # 1. Compressed horizontal paperboard plies in true 3D object meters (gentle horizontal strata, NOT woodgrain!)
    mp_ply = nt.nodes.new("ShaderNodeMapping")
    mp_ply.inputs["Scale"].default_value = (140.0, 140.0, 1800.0)
    nt.links.new(tc.outputs["Object"], mp_ply.inputs["Vector"])

    n_ply = nt.nodes.new("ShaderNodeTexNoise")
    n_ply.inputs["Scale"].default_value = 1.6
    n_ply.inputs["Detail"].default_value = 10.0
    n_ply.inputs["Roughness"].default_value = 0.76
    n_ply.inputs["Distortion"].default_value = 0.15
    nt.links.new(mp_ply.outputs["Vector"], n_ply.inputs["Vector"])

    # 2. Isotropic ultra-fine sheared cellulose fibers (true fuzzy raw cardboard pulp in 3D meters!)
    n_fib = nt.nodes.new("ShaderNodeTexNoise")
    n_fib.inputs["Scale"].default_value = 3400.0
    n_fib.inputs["Detail"].default_value = 15.0
    n_fib.inputs["Roughness"].default_value = 0.86
    nt.links.new(tc.outputs["Object"], n_fib.inputs["Vector"])

    # 3. Medium torn-pulp dimples & compressed fiber clumps (breaks up any smooth flat shading!)
    n_clump = nt.nodes.new("ShaderNodeTexNoise")
    n_clump.inputs["Scale"].default_value = 950.0
    n_clump.inputs["Detail"].default_value = 12.0
    n_clump.inputs["Roughness"].default_value = 0.82
    nt.links.new(tc.outputs["Object"], n_clump.inputs["Vector"])

    # Natural raw uncoated cardboard color ('kartonun kendi rengi': pale warm cream-grey fiber + tiny darker pulp)
    c_core = v2.mix_rgba(nt, "MIX")
    c_core.inputs["A"].default_value = v2.lin4((0.83, 0.80, 0.75))  # bright raw cellulose fiber
    c_core.inputs["B"].default_value = v2.lin4((0.66, 0.62, 0.56))  # compressed darker pulp flecks/plies
    nt.links.new(n_ply.outputs["Fac"], c_core.inputs["Factor"])

    c_fib = v2.mix_rgba(nt, "MIX")
    c_fib.inputs["B"].default_value = v2.lin4((0.88, 0.86, 0.82))   # tiny pale fuzzy torn paper fibers
    fib_fac = nt.nodes.new("ShaderNodeMapRange")
    fib_fac.inputs["From Min"].default_value = 0.36
    fib_fac.inputs["From Max"].default_value = 0.74
    fib_fac.inputs["To Min"].default_value = 0.0
    fib_fac.inputs["To Max"].default_value = 0.55
    nt.links.new(n_fib.outputs["Fac"], fib_fac.inputs["Value"])
    nt.links.new(fib_fac.outputs["Result"], c_fib.inputs["Factor"])
    nt.links.new(c_core.outputs["Result"], c_fib.inputs["A"])

    # Subtle crisp white art-paper backing layer along top ~12% (0.24mm laminated print sheet)
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs["Vector"])
    top_strip = nt.nodes.new("ShaderNodeMapRange")
    top_strip.inputs["From Min"].default_value = 0.85
    top_strip.inputs["From Max"].default_value = 0.95
    top_strip.inputs["To Min"].default_value = 0.0
    top_strip.inputs["To Max"].default_value = 0.62
    nt.links.new(sep.outputs["Y"], top_strip.inputs["Value"])

    c_liner = v2.mix_rgba(nt, "MIX")
    c_liner.inputs["B"].default_value = v2.lin4((0.93, 0.92, 0.89))
    nt.links.new(top_strip.outputs["Result"], c_liner.inputs["Factor"])
    nt.links.new(c_fib.outputs["Result"], c_liner.inputs["A"])

    # Fast micro-AO (4 samples -> 3s render!) darkening inside V-notches & table contact line
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 4
    ao.inputs["Distance"].default_value = 0.0018
    nt.links.new(c_liner.outputs["Result"], ao.inputs["Color"])

    ao_pow = nt.nodes.new("ShaderNodeMath")
    ao_pow.operation = "POWER"
    ao_pow.inputs[1].default_value = 1.45
    nt.links.new(ao.outputs["AO"], ao_pow.inputs[0])

    c_final = v2.mix_rgba(nt, "MULTIPLY", 0.68)
    nt.links.new(c_liner.outputs["Result"], c_final.inputs["A"])
    nt.links.new(ao_pow.outputs["Value"], c_final.inputs["B"])
    nt.links.new(c_final.outputs["Result"], b.inputs["Base Color"])

    # Dead-matte fibrous cardboard side (absorbs light softly — ZERO plastic glare!)
    v2.set_in(b, "Roughness", 0.96)
    v2.set_in(b, "Specular IOR Level", 0.05)

    # Multi-scale rough sheared pulp micro-bump (ply + medium pulp clump + fine cellulose fiber!)
    h1 = nt.nodes.new("ShaderNodeMath")
    h1.operation = "MULTIPLY_ADD"
    h1.inputs[1].default_value = 0.35
    nt.links.new(n_ply.outputs["Fac"], h1.inputs[0])
    nt.links.new(n_clump.outputs["Fac"], h1.inputs[2])

    h2 = nt.nodes.new("ShaderNodeMath")
    h2.operation = "MULTIPLY_ADD"
    h2.inputs[1].default_value = 0.55
    nt.links.new(n_fib.outputs["Fac"], h2.inputs[0])
    nt.links.new(h1.outputs["Value"], h2.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.92
    bump.inputs["Distance"].default_value = 0.00060
    nt.links.new(h2.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def make_notched_cardboard_board(mat_top, mat_side, cols=18, rows=14, seed=25207):
    """Build real 3D piece-notched, micro-staggered, layered fibrous 2.0mm cardboard puzzle board.

    - Exact top UV mapping aligns 100% with the 252-piece organic SDF normal map.
    - Every border piece boundary has a real 3D rounded V-notch cut all the way down the 2.0mm wall.
    - Each individual border piece has subtle ±0.12mm in/out stagger & ±0.05mm micro-height jitter.
    - 5-band vertical profile softly rolls the top die-pressed lip & adds micro fibrous core roughness.
    """
    W, H, T = DIM_252
    rng = np.random.default_rng(seed + 99)
    b_xs, r_ys, t_xs, l_ys = get_border_seam_positions(cols, rows, seed)

    def build_edge_samples(length_m: float, seams_01: list[float], n_sub_per_piece: int = 12):
        """Return list of (s_m, in_offset_m, z_jitter_m) along one side from 0 to length_m."""
        seams_m = [0.0] + [s * length_m for s in seams_01] + [length_m]
        pts = []
        n_pieces = len(seams_m) - 1
        piece_in = rng.uniform(-0.00012, 0.00012, n_pieces)   # ±0.12mm organic piece alignment stagger
        piece_dz = rng.uniform(-0.000045, 0.000045, n_pieces) # ±0.045mm subtle height micro-step

        notch_half = 0.00032   # 0.32mm snug rounded V-notch at each border piece joint
        notch_depth = 0.00036  # 0.36mm inward cut seam — crisp & snug like real cardboard, NOT ceramic tiles!

        for pi in range(n_pieces):
            a = seams_m[pi]
            b = seams_m[pi + 1]
            p_off = float(piece_in[pi])
            p_z = float(piece_dz[pi])

            # Starting shoulder (rounded lip next to previous piece notch, except at outer corner)
            if pi > 0:
                pts.append((a + notch_half * 0.40, -notch_depth * 0.55 + p_off, p_z - 0.00006))
                pts.append((a + notch_half * 1.15, p_off, p_z))
            else:
                pts.append((a, p_off, p_z))

            # Interior micro-wavy cut edge samples of this cardboard border piece
            s0 = a + (notch_half * 1.6 if pi > 0 else 0.0006)
            s1 = b - (notch_half * 1.6 if pi < n_pieces - 1 else 0.0006)
            for k in range(1, n_sub_per_piece):
                u = k / float(n_sub_per_piece)
                sm = s0 + u * (s1 - s0)
                # Tiny fibrous die-sheared edge micro-roughness (±0.045mm!)
                micro_in = p_off + float(rng.uniform(-0.000045, 0.000045))
                micro_z = p_z + float(rng.uniform(-0.00002, 0.00002))
                pts.append((sm, micro_in, micro_z))

            # Ending shoulder + deep V-notch vertex right at exact seam position b
            if pi < n_pieces - 1:
                pts.append((b - notch_half * 1.15, p_off, p_z))
                pts.append((b - notch_half * 0.40, -notch_depth * 0.55 + p_off, p_z - 0.00006))
                pts.append((b, -notch_depth, -0.00018))
        return pts

    # Assemble closed CCW perimeter loop of (x, y, nx_out, ny_out, z_jit, perim_m)
    # Bottom edge: (-W/2 -> +W/2, y = -H/2), outward normal (0, -1)
    # Right edge:  (x = +W/2, -H/2 -> +H/2), outward normal (+1, 0)
    # Top edge:    (+W/2 -> -W/2, y = +H/2), outward normal (0, +1)
    # Left edge:   (x = -W/2, +H/2 -> -H/2), outward normal (-1, 0)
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

    # 6 vertical rings from bottom (z=0) to top pressed cardboard edge (z=T=2.0mm):
    # (z_frac, inset_from_wall_m, micro_fiber_amp_m, v_uv)
    # Gives a softly pressed die-cut top lip + slightly rough sheared fibrous cardboard middle + crisp bottom!
    rings_spec = [
        (0.00, 0.00008, 0.00003, 0.00),  # bottom lip resting flush on table
        (0.14, 0.00000, 0.00004, 0.14),  # lower cardboard wall
        (0.42, 0.00002, 0.000055, 0.42), # fibrous core layer 1 (subtle ply irregularity)
        (0.70, -0.00001, 0.000055, 0.70),# fibrous core layer 2
        (0.90, 0.00008, 0.00003, 0.90),  # upper compressed paper shoulder
        (1.00, 0.00034, 0.000015, 1.00), # top printed lip rolled softly inward (0.34mm die-press curve!)
    ]

    me = bpy.data.meshes.new("PuzzleBoard_RealCardboardEdge")
    ob = bpy.data.objects.new("PuzzleBoard_RealCardboardEdge", me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    ring_verts = []
    for ri, (zf, inset, famp, v_uv) in enumerate(rings_spec):
        rv = []
        for x, y, nx, ny, zj, _ in perim:
            # Keep top ring strictly planar (z=T) so triangulated top face has exact (0,0,+1) normal & zero facet seams!
            if ri == len(rings_spec) - 1:
                vx = x - nx * inset
                vy = y - ny * inset
                vz = T
            else:
                # Subtle 3D horizontal cellulose fiber irregularity along sheared cardboard core!
                jitter_n = float(rng.uniform(-famp, famp)) if famp > 0 else 0.0
                vx = x - nx * (inset + jitter_n)
                vy = y - ny * (inset + jitter_n)
                vz = max(0.0, min(T - 0.00006, zf * T + zj * zf))
            rv.append(bm.verts.new((vx, vy, vz)))
        ring_verts.append(rv)

    # Side wall quads (material index 1 = fibrous layered cardboard!)
    for ri in range(len(rings_spec) - 1):
        v0 = rings_spec[ri][3]
        v1 = rings_spec[ri + 1][3]
        r_lo = ring_verts[ri]
        r_hi = ring_verts[ri + 1]
        for i in range(n_p):
            j = (i + 1) % n_p
            u0 = perim[i][5]
            u1 = perim[j][5] if j > 0 else (perim[-1][5] + 0.002)
            f = bm.faces.new((r_lo[i], r_lo[j], r_hi[j], r_hi[i]))
            f.material_index = 1
            f.smooth = False  # crisp fibrous matte shading, zero plastic Gouraud smearing!
            for lp, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                lp[uv_layer].uv = uv

    # Flat top face (material index 0 = V2 organic pillowed printed surface!)
    # Planar exact UV: create top/bottom faces, triangulate cleanly with BEAUTY,
    # set all top faces smooth=False (perfectly flat +Z geometric normal so 16-bit normal map is 100% exact!)
    top_f = bm.faces.new(ring_verts[-1])
    top_f.material_index = 0
    top_f.smooth = False
    bot_f = bm.faces.new(list(reversed(ring_verts[0])))
    bot_f.material_index = 1
    bot_f.smooth = False

    bmesh.ops.triangulate(bm, faces=[top_f, bot_f], quad_method="BEAUTY", ngon_method="BEAUTY")

    # Assign exact physical UVs on all top faces matching (-W/2..+W/2, -H/2..+H/2) -> [0..1, 0..1]
    for f in bm.faces:
        if f.material_index == 0:
            f.smooth = False
            for lp in f.loops:
                co = lp.vert.co
                u = max(0.0, min(1.0, (co.x + W / 2) / W))
                v = max(0.0, min(1.0, (co.y + H / 2) / H))
                lp[uv_layer].uv = (u, v)

    bm.normal_update()
    bm.to_mesh(me)
    bm.free()

    me.materials.append(mat_top)
    me.materials.append(mat_side)
    return ob


def main():
    t0 = time.time()
    norm_p = OUT_DIR / "v2_normal_252.png"
    ao_p = OUT_DIR / "v2_ao_252.png"
    rough_p = OUT_DIR / "v2_rough_252.png"

    sc = v2.setup_scene(samples=64)
    # Expand tabletop plane so ultra-low-angle macro sees continuous birch wood everywhere
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH" and ob.name.startswith("Plane"):
            ob.scale = (4.0, 4.0, 1.0)
    mat_top = v2.mat_v2_real_cardboard(ART_DOG_4X, norm_p, ao_p, rough_p)
    mat_side_old = v2.mat_natural_cardboard_edge()
    mat_side_new = mat_real_fibrous_cardboard_side()

    # Exact V2 hero cam + Tight LOW-ANGLE SIDE-EDGE MACRO cam (looking right at the 2.0mm cardboard rim!)
    cam_hero = v2.add_cam("CamHero", loc=(0.14, -0.34, 0.25), target=(0.03, -0.01, 0.001), lens=65.0)
    cam_edge = v2.add_cam("CamEdgeMacro", loc=(0.015, -0.255, 0.034), target=(-0.015, -0.128, 0.0012), lens=115.0)

    # 1. Render OLD razor-flat slab edge close-up (for direct side-by-side comparison)
    ob_old = v2.make_board(mat_top, mat_side_old)
    sc.camera = cam_edge
    sc.render.filepath = str(OUT_DIR / "edge_old_flat.png")
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(ob_old, do_unlink=True)

    # 2. Render NEW 3D notched fibrous cardboard edge (both edge macro & hero 3/4!)
    ob_new = make_notched_cardboard_board(mat_top, mat_side_new, cols=18, rows=14, seed=25207)
    sc.camera = cam_edge
    sc.render.filepath = str(OUT_DIR / "edge_new_fibrous.png")
    bpy.ops.render.render(write_still=True)

    sc.camera = cam_hero
    sc.render.filepath = str(OUT_DIR / "v2_hero_real_edge.png")
    bpy.ops.render.render(write_still=True)

    print(f"[edge-test] All 3 renders done in {time.time()-t0:.2f}s")


if __name__ == "__main__":
    main()
