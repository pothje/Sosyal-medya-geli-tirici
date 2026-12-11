"""Blender (headless): bir puzzle tasarimindan urun-cekimi sahneleri kurar ve .blend olarak kaydeder.

Bu dosya Blender'in kendi Python'unda calisir; `studio` paketini ICE AKTARMAZ.
Jigsaw geometrisi, proplar, isik ve kamera on-ayarlari minimax-h3/blender/build_shots.py'den
uyarlandi (o sahne A100'de uretilen Starry Night promosunun kaynagiydi).

Her cekim durumu ayri bir .blend dosyasi olur (doku dosyaya GOMULU): dosya baska makinede
`blender -b dosya.blend -o <cikti> -F PNG -f 1` ile oldugu gibi render edilebilir.

  blender --background --python puzzle_scene.py -- \
      --art tasarim.jpg --out-dir <klasor> --width 896 --height 1120 \
      --cols 6 --rows 5 --gap-row 3 --gap-col 2 [--render-dir <klasor>] [--samples 96]

Uretilen durumlar (Etsy listing videosu: hero / el yerlestirir / yasam tarzi):
  s1_hero_first        tam puzzle, tepeden
  s2_hand_place_first  bir bosluk + yaninda duran parca, yakin plan
  s2_hand_place_last   tam puzzle, ayni yakin plan
  s3_lifestyle_first   tam puzzle, genis sicak masa
"""
import argparse
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--art", required=True)
    p.add_argument("--out-dir", required=True, help=".blend dosyalari buraya")
    p.add_argument("--render-dir", default=None, help="verilirse her durum yerelde de render edilir")
    p.add_argument("--only", default=None, help="yalniz bu durum")
    p.add_argument("--width", type=int, default=896)
    p.add_argument("--height", type=int, default=1120)
    p.add_argument("--cols", type=int, default=6)
    p.add_argument("--rows", type=int, default=5)
    p.add_argument("--gap-row", type=int, default=None, help="el-yerlestirme cekiminde bos kalan parca (alttan)")
    p.add_argument("--gap-col", type=int, default=None)
    p.add_argument("--thick", type=float, default=0.014, help="parca kalinligi (tasarim yuksekligi = 1)")
    p.add_argument("--seed", type=int, default=7)
    p.add_argument("--samples", type=int, default=96)
    return p.parse_args(argv)


# ----------------------------------------------------------------- malzemeler
def _principled(mat):
    return mat.node_tree.nodes.get("Principled BSDF") or mat.node_tree.nodes.get("Principled BSDF.001")


def mat_solid(name, color, rough=0.6, metallic=0.0, emit=None, emit_s=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = _principled(m)
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    if "Metallic" in b.inputs:
        b.inputs["Metallic"].default_value = metallic
    if emit is not None:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = emit_s
    return m


def mat_wood(name):
    """Sicak ahsap masa: noise -> color ramp, bir eksende uzatilmis damar."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = _principled(m)
    b.inputs["Roughness"].default_value = 0.35
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (3.0, 28.0, 3.0)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 5.0
    noise.inputs["Detail"].default_value = 8.0
    if "Roughness" in noise.inputs:
        noise.inputs["Roughness"].default_value = 0.7
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.30
    ramp.color_ramp.elements[0].color = (0.16, 0.085, 0.040, 1)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.46, 0.27, 0.135, 1)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return m


def mat_art(path, emit_s=0.10):
    m = bpy.data.materials.new("art")
    m.use_nodes = True
    nt = m.node_tree
    b = _principled(m)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.abspath(path))
    tex.interpolation = "Cubic"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = emit_s
    b.inputs["Roughness"].default_value = 0.42
    return m


# ----------------------------------------------------------------- jigsaw geo
TAB = [(0.00, 0.00), (0.34, 0.00), (0.40, 0.04), (0.36, 0.13), (0.38, 0.22), (0.50, 0.26),
       (0.62, 0.22), (0.64, 0.13), (0.60, 0.04), (0.66, 0.00), (1.00, 0.00)]


def catmull(pts, n=8):
    out = []
    for i in range(len(pts) - 1):
        p0 = pts[max(i - 1, 0)]; p1 = pts[i]; p2 = pts[i + 1]; p3 = pts[min(i + 2, len(pts) - 1)]
        for k in range(n):
            t = k / n
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t
                                    + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2
                                    + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3) for j in range(2)))
    return out


TAB_CURVE = catmull(TAB)


def edge_points(a, b, sign):
    ax, ay = a; bx, by = b
    dx, dy = bx - ax, by - ay
    L = math.hypot(dx, dy)
    nx, ny = dy / L, -dx / L
    if sign == 0:
        return [a]
    return [(ax + dx * t + nx * h * L * sign, ay + dy * t + ny * h * L * sign) for t, h in TAB_CURVE]


def piece_outline(c, r, pw, ph, sv, sh, cols, rows):
    x0, y0 = c * pw, r * ph
    x1, y1 = x0 + pw, y0 + ph
    s_bottom = 0 if r == 0 else -sh[r - 1][c]
    s_right = 0 if c == cols - 1 else sv[r][c]
    s_top = 0 if r == rows - 1 else sh[r][c]
    s_left = 0 if c == 0 else -sv[r][c - 1]
    pts = []
    pts += edge_points((x0, y0), (x1, y0), s_bottom)
    pts += edge_points((x1, y0), (x1, y1), s_right)
    pts += edge_points((x1, y1), (x0, y1), s_top)
    pts += edge_points((x0, y1), (x0, y0), s_left)
    return pts


def make_piece_mesh(name, pts, cx, cy, art_w, art_h, thick, seam=0.020):
    """pts: tasarim duzleminde. Mesh masaya yatik: ust yuz +Z, UV tasarimdan.
    Parca KENDI merkezine gore uretilir (origin = parca merkezi); konum/donus obje transformundan.
    seam: parcayi merkezine dogru kuculterek ince kesim boslugu birakir."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    s = 1.0 - seam
    sp = [((x - cx) * s, (y - cy) * s) for x, y in pts]
    top = [bm.verts.new((px, py, thick)) for px, py in sp]
    bot = [bm.verts.new((px, py, 0.0)) for px, py in sp]
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    n = len(sp)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    for f in bm.faces:
        for lp in f.loops:
            co = lp.vert.co
            u = (co.x / s + cx) / art_w            # parcanin tasarimdaki gercek konumu
            v = (co.y / s + cy) / art_h
            lp[uv].uv = (min(max(u, 0), 1), min(max(v, 0), 1))
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    return me


# ----------------------------------------------------------------- proplar
def look_at(obj, target):
    d = (Vector(target) - obj.location)
    obj.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def add_mug(mat_cup, mat_drink, loc):
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.085, depth=0.16, location=(loc[0], loc[1], 0.08))
    cup = bpy.context.active_object; cup.data.materials.append(mat_cup)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.085, minor_radius=0.016,
                                     location=(loc[0] + 0.095, loc[1], 0.085),
                                     major_segments=24, minor_segments=10)
    handle = bpy.context.active_object; handle.rotation_euler = (math.radians(90), 0, 0)
    handle.data.materials.append(mat_cup)
    bpy.ops.mesh.primitive_circle_add(vertices=48, radius=0.072, fill_type="NGON",
                                      location=(loc[0], loc[1], 0.151))
    bpy.context.active_object.data.materials.append(mat_drink)


def add_books(mat_list, base):
    sizes = [(0.42, 0.30, 0.05), (0.40, 0.28, 0.045), (0.36, 0.26, 0.038)]
    z = 0.0
    for i, (w, d, h) in enumerate(sizes):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(base[0], base[1], z + h / 2))
        b = bpy.context.active_object
        b.scale = (w / 2, d / 2, h / 2)
        b.rotation_euler = (0, 0, math.radians(6 - i * 4))
        b.data.materials.append(mat_list[i % len(mat_list)])
        z += h
    return z


def add_tree(mat_pot, mat_leaf, loc):
    """Kucuk saksida cam fidani (ust uste koniler)."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.07, depth=0.10, location=(loc[0], loc[1], 0.05))
    bpy.context.active_object.data.materials.append(mat_pot)
    for i, (r, d, z) in enumerate([(0.15, 0.20, 0.20), (0.115, 0.18, 0.31), (0.08, 0.16, 0.41)]):
        bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=r, depth=d, location=(loc[0], loc[1], z))
        bpy.context.active_object.data.materials.append(mat_leaf)


def add_baubles(loc):
    """Masada uc yilbasi susu (kirmizi / altin / yesil)."""
    for (dx, dy, r, col) in [(0.0, 0.0, 0.045, (0.62, 0.03, 0.03)), (0.10, 0.05, 0.038, (0.80, 0.55, 0.12)),
                             (0.04, 0.11, 0.034, (0.04, 0.32, 0.10))]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=r,
                                             location=(loc[0] + dx, loc[1] + dy, r))
        ob = bpy.context.active_object
        bpy.ops.object.shade_smooth()
        ob.data.materials.append(mat_solid("bauble", col, 0.18, metallic=0.85))


def add_backdrop(loc_y):
    """Arka planda yumusak aksam atmosferi: koyu dik duzlem + DOF ile bokeh'e donusen isiklar."""
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0.0, loc_y + 0.15, 0.9))
    back = bpy.context.active_object
    back.scale = (2.6, 1.0, 1.6)
    back.rotation_euler = (math.radians(90), 0, 0)
    back.data.materials.append(mat_solid("backdrop", (0.02, 0.025, 0.05), 0.9,
                                          emit=(0.03, 0.045, 0.08), emit_s=0.35))
    random.seed(11)
    palette = [(1.0, 0.78, 0.42), (1.0, 0.78, 0.42), (1.0, 0.25, 0.20), (0.35, 0.95, 0.45), (0.55, 0.75, 1.0)]
    for _ in range(26):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=random.uniform(0.012, 0.03),
                                               location=(random.uniform(-1.5, 1.5), loc_y + 0.1,
                                                         random.uniform(0.45, 1.5)))
        col = random.choice(palette)
        bpy.context.active_object.data.materials.append(
            mat_solid("bokeh", col, 0.5, emit=col, emit_s=random.uniform(8, 20)))


def light(name, typ, loc, energy, color, size=1.0, target=None):
    d = bpy.data.lights.new(name, typ); d.energy = energy; d.color = color
    if typ == "AREA":
        d.size = size
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o); o.location = loc
    if target is not None:
        look_at(o, target)
    return o


# ----------------------------------------------------------------- sahne
def build_base_scene(A, gap=None):
    """Masa, (gap haric) birlesmis puzzle, proplar, isiklar. Yardimci sozluk doner."""
    random.seed(A.seed)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    world = bpy.data.worlds.new("w"); sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.012, 0.012, 0.018, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.25

    m_art = mat_art(A.art)
    img = m_art.node_tree.nodes["Image Texture"].image
    img.name = "URUN_BASKI"
    aspect = img.size[0] / img.size[1]
    art_h = 1.0
    art_w = art_h * aspect
    cols, rows, thick = A.cols, A.rows, A.thick
    pw, ph = art_w / cols, art_h / rows
    sv = [[random.choice((-1, 1)) for _ in range(cols - 1)] for _ in range(rows)]
    sh = [[random.choice((-1, 1)) for _ in range(cols)] for _ in range(rows - 1)]

    bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, 0))
    bpy.context.active_object.name = "Masa"
    bpy.context.active_object.data.materials.append(mat_wood("desk"))

    urun_col = bpy.data.collections.new("URUN")
    sc.collection.children.link(urun_col)

    center = Vector((0, -0.05, 0))

    def world_xy(cx, cy):
        return (center.x + cx - art_w / 2, center.y + cy - art_h / 2)

    h = dict(art_w=art_w, art_h=art_h, pw=pw, ph=ph, thick=thick, cols=cols, rows=rows,
             sv=sv, sh=sh, m_art=m_art, center=center, world_xy=world_xy, urun_col=urun_col)

    for r in range(rows):
        for c in range(cols):
            if gap is not None and (r, c) == gap:
                continue
            pts = piece_outline(c, r, pw, ph, sv, sh, cols, rows)
            cx, cy = (c + 0.5) * pw, (r + 0.5) * ph
            ob = bpy.data.objects.new(f"p_{r}_{c}", make_piece_mesh(f"pm_{r}_{c}", pts, cx, cy, art_w, art_h, thick))
            ob.data.materials.append(m_art)
            urun_col.objects.link(ob)
            wx, wy = world_xy(cx, cy)
            ob.location = (wx, wy, 0.0)

    far = center.y + art_h / 2
    m_book = [mat_solid("book_red", (0.42, 0.05, 0.05), 0.6),
              mat_solid("book_green", (0.05, 0.22, 0.12), 0.6),
              mat_solid("book_cream", (0.72, 0.66, 0.52), 0.7)]
    add_books(m_book, (-art_w / 2 + 0.16, far + 0.20))
    add_tree(mat_solid("pot", (0.55, 0.20, 0.14), 0.6), mat_solid("pine", (0.05, 0.20, 0.09), 0.6),
             (-art_w / 2 + 0.02, far + 0.42))
    add_mug(mat_solid("ceramic", (0.80, 0.10, 0.08), 0.35), mat_solid("cocoa", (0.16, 0.08, 0.04), 0.25),
            (art_w / 2 - 0.12, far + 0.10))
    add_baubles((art_w / 2 - 0.42, far + 0.16))
    add_backdrop(far + 0.55)

    light("key", "AREA", (0.9, -0.2, 1.4), 80, (1.0, 0.80, 0.55), 1.6, target=(0, -0.05, 0))
    light("fill_cool", "AREA", (-0.2, far + 0.5, 1.1), 22, (0.5, 0.66, 1.0), 2.0, target=(0, 0, 0.2))
    light("lamp", "POINT", (art_w / 2 + 0.05, far + 0.05, 0.75), 28, (1.0, 0.72, 0.40))
    light("soft_top", "AREA", (0, -0.05, 2.2), 16, (1.0, 0.9, 0.8), 2.5, target=(0, -0.05, 0))
    return sc, h


def piece_world(h, gap):
    r, c = gap
    return h["world_xy"]((c + 0.5) * h["pw"], (r + 0.5) * h["ph"])


def place_loose_piece(h, gap):
    """Bosluga ait parca: boslugun saginda, tamamlanmis yuzeyin USTUNDE yatik (havada degil)."""
    r, c = gap
    pts = piece_outline(c, r, h["pw"], h["ph"], h["sv"], h["sh"], h["cols"], h["rows"])
    cx, cy = (c + 0.5) * h["pw"], (r + 0.5) * h["ph"]
    ob = bpy.data.objects.new("p_loose", make_piece_mesh("pm_loose", pts, cx, cy, h["art_w"], h["art_h"], h["thick"]))
    ob.data.materials.append(h["m_art"])
    h["urun_col"].objects.link(ob)
    wx, wy = h["world_xy"](cx, cy)
    ob.location = (wx + h["pw"] * 1.15, wy - h["ph"] * 0.28, h["thick"] + 0.001)
    ob.rotation_euler = (0, 0, math.radians(28))
    return ob


# ----------------------------------------------------------------- kameralar
def set_camera(sc, preset, h, focus_xy=None):
    center = h["center"]
    cd = bpy.data.cameras.new("cam"); cd.sensor_width = 36
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam); sc.camera = cam
    cd.dof.use_dof = True
    if preset == "gap_closeup":
        gx, gy = focus_xy
        cd.lens = 52; cd.dof.aperture_fstop = 2.8
        tgt = (gx + h["pw"] * 0.35, gy, 0.02)                 # bosluk + yanindaki parca kadrajda
        cam.location = (tgt[0] + 0.10, tgt[1] - 0.87, 0.74)
    elif preset == "wide":
        cd.lens = 34; cd.dof.aperture_fstop = 4.0
        cam.location = (0, -1.44, 1.16); tgt = (0, center.y + 0.14, 0.05)
    elif preset == "topdown":
        # Dikey kadrajda yatay puzzle'in tamami gorunsun: genislik, kadraj genisliginin ~%88'i.
        cd.lens = 50; cd.dof.aperture_fstop = 5.6
        frame_w = cd.sensor_width * min(1.0, sc.render.resolution_x / sc.render.resolution_y) / cd.lens
        dist = h["art_w"] / 0.88 / frame_w
        cam.location = (0, center.y + 0.10 - 0.001, dist); tgt = (0, center.y + 0.10, 0.0)
    else:
        raise ValueError(preset)
    cam.location = Vector(cam.location)
    look_at(cam, tgt)
    cd.dof.focus_distance = (Vector(tgt) - cam.location).length
    return cam


# ----------------------------------------------------------------- render ayari
def configure_render(sc, w, hgt, samples):
    avail = sc.render.bl_rna.properties["engine"].enum_items.keys()
    sc.render.engine = next(e for e in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE") if e in avail)
    sc.render.resolution_x = w
    sc.render.resolution_y = hgt
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.frame_start = sc.frame_end = 1
    if hasattr(sc, "eevee") and hasattr(sc.eevee, "taa_render_samples"):
        sc.eevee.taa_render_samples = samples
    tv = [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items]
    sc.view_settings.view_transform = "AgX" if "AgX" in tv else "Filmic"
    looks = [i.identifier for i in sc.view_settings.bl_rna.properties["look"].enum_items]
    for cand in ("AgX - Medium High Contrast", "Medium High Contrast", "None"):
        if cand in looks:
            sc.view_settings.look = cand
            break
    if hasattr(sc, "eevee") and hasattr(sc.eevee, "use_raytracing"):
        try:
            sc.eevee.use_raytracing = True
        except Exception:
            pass


STATES = {
    # ad: (kamera, bosluk var mi, gevsek parca var mi)
    "s1_hero_first": ("topdown", False, False),
    "s2_hand_place_first": ("gap_closeup", True, True),
    "s2_hand_place_last": ("gap_closeup", False, False),
    "s3_lifestyle_first": ("wide", False, False),
}


def main():
    A = parse_args()
    A.art = os.path.abspath(A.art)
    gap = (A.gap_row if A.gap_row is not None else A.rows // 2,
           A.gap_col if A.gap_col is not None else A.cols // 2)
    os.makedirs(A.out_dir, exist_ok=True)
    for name, (cam, has_gap, loose) in STATES.items():
        if A.only and name != A.only:
            continue
        sc, h = build_base_scene(A, gap=gap if has_gap else None)
        if loose:
            place_loose_piece(h, gap)
        configure_render(sc, A.width, A.height, A.samples)        # kamera kadraji cozunurluge bakar
        set_camera(sc, cam, h, focus_xy=piece_world(h, gap))
        bpy.ops.file.pack_all()                                   # doku .blend'in icine
        blend = os.path.join(os.path.abspath(A.out_dir), name + ".blend")
        bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True, relative_remap=False)
        print("STUDIO_SCENE_OK name=%s blend=%s" % (name, blend))
        if A.render_dir:
            sc.render.filepath = os.path.join(os.path.abspath(A.render_dir), name + ".png")
            bpy.ops.render.render(write_still=True)
            print("STUDIO_RENDER_OK name=%s" % name)


if __name__ == "__main__":
    main()
