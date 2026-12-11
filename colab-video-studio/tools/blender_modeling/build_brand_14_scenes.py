# -*- coding: utf-8 -*-
"""Custom Photo Jigsaw Puzzle — Brand System V2: "Heirloom Atelier x Editorial" + Pure Minimalist Printify Box.

14 completely distinct, non-repetitive luxury brand scenes (ZERO repeated honey-oak/mug clichés!):
  01_kapak_traverten_hero   Hero #1 (4:3 safe) — Porous Ivory Travertine + 252pc Dog + Printify Box + Grosgrain Ribbon
  02_mermer_yasanmis_an     Editorial Flat-Lay — White Veined Carrara Marble + 252pc Couple (missing corner) + Iced Latte + Cake Plate & Fork
  03_ceviz_aksam_eller      Intimate Lifestyle — Deep Dark Walnut Table (w/ real back edge & sunlit room) + 252pc Couple + Hands Runway (pieces FAR LEFT!)
  04_kutu_ustunde_capraz    Signature Brand Crop — Printify Box resting diagonally ON TOP of the 252pc Dog puzzle corner on Carrara Marble!
  05_fotograftan_yapboza    Process Story — Full-Frame Rumpled Ecru Linen + Locked Phone (hidden in b_05!) + 252pc Dog + Knit Hand Runway
  06_kutu_acilis_dolu       Unboxing — Ivory Travertine + 100% Heaped-Full Open Printify Box (150+ pieces + bed!) + Lid + Grosgrain Bow & Card
  07_deri_koltuk_yadigar    Heirloom Decor — Cognac Leather Armchair + Wool Plaid + Dark Walnut Console + Silver Tray + Framed 252pc Cat + Cat Box!
  08_makro_2mm_kalite       Quality Proof Macro — Carrara Marble + f/11 Razor-Sharp 2.2mm Chipboard Edge + 2 Crisp Detached Pieces
  09_arka_yuz_karton        Material Proof — Deep Dark Walnut 90° Overhead + 110pc Cat + 6 High-Contrast Flipped Grey-Board Pieces + Espresso
  10_traverten_salon_520    Living Room Scale — Round Ivory Travertine Coffee Table + Terracotta Woven Rug + Soft Linen Sofa + 520pc Couple
  11_cift_paylasim_ceviz    Togetherness — Wide Dark Walnut Dining Table (w/ real edge & window!) + 520pc Couple + Roomy Hands Runway + Exactly 2 Mugs
  12_duvar_tablo_520        Wall Art Scale — Limewash Plaster Wall + Plush Subdivided Linen Sofa + Brass Floor Lamp + Real-Walnut Framed 520pc Dog
  13_uc_boyut_studyo        Size Guide — Signature Warm Limestone Studio (#EFECE6) + Wide-Spaced 110/252/520 True Scale + Standard Mug
  14_hediye_minimal_studyo  Pure Minimalist Gift Set — Warm Limestone Studio Sweep (#EFECE6) + Centered 252pc Dog + Printify Box + Grosgrain Ribbon & Card

Engineering Guarantees:
  - ZERO ShaderNodeTexWave wood stripes or corduroy linen ribs!
  - Consistent LEFT-WINDOW directional key light in ALL 14 scenes (exact shadow agreement w/ FLUX!).
  - Anti-glare matte-satin print shader (Roughness=0.54, Specular=0.22) so flat-lays never wash out.
  - Real 3D architectural anchors (table edges, round travertine pedestal, walls, plush subdivided cushions) -> ZERO perspective drift!
  - ALL locked secondary objects (KUTU, TELEFON, CERCEVE) hidden in b_* and shadowed in s0_* -> ZERO duplicates!
"""
import math
import os
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
import mathutils.geometry as mg

PROJECT_ROOT = Path(os.environ.get("PUZZLE_PROJ_DIR", str(Path.cwd() / "_puzzle_work" / "custom_photo_puzzle")))
REF_DIR = PROJECT_ROOT / "04_assets" / "references"
SCENE_DIR = PROJECT_ROOT / "04_assets" / "blender_scenes"
QA_DIR = Path(os.environ.get("PUZZLE_QA_DIR", str(PROJECT_ROOT / "_brand14_qa")))
HDRI_PATH = Path(os.environ.get("PUZZLE_HDRI_PATH", str(PROJECT_ROOT / "04_assets" / "hdri.hdr")))

SCENE_DIR.mkdir(parents=True, exist_ok=True)
QA_DIR.mkdir(parents=True, exist_ok=True)

# Real Printify BP 1149 horizontal dimensions in meters
DIM_110 = (0.254, 0.203, 0.0020)   # 10.0 x 8.0 in  (11 x 10)
DIM_252 = (0.343, 0.269, 0.0020)   # 13.5 x 10.6 in (18 x 14)
DIM_520 = (0.508, 0.406, 0.0020)   # 20.0 x 16.0 in (26 x 20)

# Heirloom Atelier x Editorial Signature Brand Palette (sRGB 0..1)
TRAVERTINE_L = (0.83, 0.79, 0.72)
TRAVERTINE_D = (0.74, 0.69, 0.61)
MARBLE_BASE  = (0.91, 0.90, 0.88)
MARBLE_VEIN  = (0.72, 0.71, 0.70)
WALNUT_L     = (0.25, 0.16, 0.105)
WALNUT_D     = (0.14, 0.085, 0.055)
WALNUT_FRM_L = (0.29, 0.19, 0.125)
WALNUT_FRM_D = (0.17, 0.105, 0.068)
LINEN_ECRU   = (0.84, 0.80, 0.74)
PLASTER_WARM = (0.88, 0.85, 0.80)
LIMESTONE_BG = (0.89, 0.87, 0.83)
COGNAC_L     = (0.48, 0.25, 0.12)
COGNAC_D     = (0.35, 0.16, 0.075)
TERRA_RUG    = (0.60, 0.34, 0.23)
GROSGRAIN_C  = (0.80, 0.75, 0.67)


# ============================================================================
# Core Blender 5.3 Helpers
# ============================================================================

def lin(c):
    def _ch(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (_ch(c[0]), _ch(c[1]), _ch(c[2]))


def lin4(c, a=1.0):
    r, g, b = lin(c)
    return (r, g, b, a)


def apply_parent_xf(objs, parent_xf: Matrix):
    for o in objs:
        local_m = Matrix.LocRotScale(o.location, o.rotation_euler, o.scale)
        o.matrix_world = parent_xf @ local_m


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    sc.render.engine = "CYCLES"
    sc.cycles.use_denoising = True
    sc.cycles.samples = 64
    sc.cycles.max_bounces = 8
    sc.cycles.diffuse_bounces = 4
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 6
    sc.render.resolution_x = 1024
    sc.render.resolution_y = 1024
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    try:
        sc.view_settings.view_transform = "AgX"
        for look_cand in ("AgX - Medium High Contrast", "AgX - Base Contrast", "None"):
            try:
                sc.view_settings.look = look_cand
                break
            except Exception:
                pass
    except Exception:
        sc.view_settings.view_transform = "Filmic"
    sc.view_settings.exposure = 0.0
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
    return sc


def ensure_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(col)
    return col


def link_to(ob, col=None):
    target = col or bpy.context.scene.collection
    if ob.name not in target.objects:
        target.objects.link(ob)
    return ob


def bsdf_of(mat):
    if not mat.use_nodes:
        mat.use_nodes = True
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return None


def set_in(node, name, val):
    if name in node.inputs:
        node.inputs[name].default_value = val


def mix_rgba(nt, blend_type="MIX", fac=0.5):
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    n.blend_type = blend_type
    n.inputs["Factor"].default_value = fac
    return n


def load_named_image(path: Path, name: str, colorspace: str = "sRGB"):
    img = bpy.data.images.load(str(path), check_existing=False)
    img.name = name
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def setup_world(hdri_rot_deg=35.0, strength=0.12):
    """Lightweight procedural warm-studio dome (0 KB packed — avoids 14x 1.6 MB HDRI bloat in studio_render.tgz!)."""
    sc = bpy.context.scene
    w = bpy.data.worlds.new("StudioWorld")
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = lin4((0.68, 0.63, 0.56))
    ramp.color_ramp.elements[1].position = 0.65
    ramp.color_ramp.elements[1].color = lin4((0.96, 0.94, 0.90))
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return w


def add_area_light(name, loc, target, energy, size_x, size_y=None, color=(1.0, 0.97, 0.92), spread_deg=100.0):
    ld = bpy.data.lights.new(name, type="AREA")
    ld.energy = energy
    ld.color = color
    if size_y is not None:
        ld.shape = "RECTANGLE"
        ld.size = size_x
        ld.size_y = size_y
    else:
        ld.shape = "SQUARE"
        ld.size = size_x
    try:
        ld.spread = math.radians(spread_deg)
    except Exception:
        pass
    lo = bpy.data.objects.new(name, ld)
    link_to(lo)
    lo.location = Vector(loc)
    direction = Vector(target) - Vector(loc)
    lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return lo


def add_left_daylight_rig(target=(0.0, 0.0, 0.0), scale=1.0, key_energy=28.0, fill_energy=9.0, warm=(1.0, 0.96, 0.90)):
    """Consistent single-side LEFT window daylight casting soft shadows to the RIGHT."""
    tx, ty, tz = target
    add_area_light(
        "PencereKey",
        (tx - 1.15 * scale, ty - 0.18 * scale, tz + 0.92 * scale),
        target,
        energy=key_energy,
        size_x=0.80 * scale,
        size_y=1.10 * scale,
        color=warm,
        spread_deg=95.0,
    )
    add_area_light(
        "DolguSag",
        (tx + 1.15 * scale, ty - 0.25 * scale, tz + 0.85 * scale),
        target,
        energy=fill_energy,
        size_x=1.10 * scale,
        size_y=1.00 * scale,
        color=(0.95, 0.97, 1.0),
        spread_deg=120.0,
    )


def add_camera(loc, target, lens=50.0, fstop=None, focus_target=None):
    cd = bpy.data.cameras.new("KAM")
    cd.lens = lens
    cd.sensor_width = 36.0
    cd.clip_start = 0.005
    cd.clip_end = 50.0
    cam = bpy.data.objects.new("KAM", cd)
    link_to(cam)
    cam.location = Vector(loc)
    direction = Vector(target) - Vector(loc)
    if abs(direction.x) < 1e-6 and abs(direction.y) < 1e-6:
        cam.rotation_euler = (0.0, 0.0, 0.0)
    else:
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    if fstop is not None:
        cd.dof.use_dof = True
        cd.dof.aperture_fstop = fstop
        ft = Vector(focus_target if focus_target is not None else target)
        cd.dof.focus_distance = (ft - Vector(loc)).length
    bpy.context.scene.camera = cam
    return cam


# ============================================================================
# Brand-New Smooth Realistic PBR Materials (ZERO Corrugated Wave Stripes!)
# ============================================================================

def mat_simple(name, srgb, rough=0.5, metallic=0.0, coat=0.0, coat_rough=0.25, spec=0.45):
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    set_in(b, "Base Color", lin4(srgb))
    set_in(b, "Roughness", rough)
    set_in(b, "Metallic", metallic)
    set_in(b, "Specular IOR Level", spec)
    set_in(b, "Coat Weight", coat)
    set_in(b, "Coat Roughness", coat_rough)
    return m


def mat_dark_walnut(name="DarkWalnut", c1=WALNUT_L, c2=WALNUT_D, rough=0.42, scale=4.2, bump_str=0.025):
    """Smooth organic dark walnut wood — stretched 3D Noise ONLY, ZERO Wave stripes!"""
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.45, 3.8, 1.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = scale
    n1.inputs["Detail"].default_value = 8.0
    n1.inputs["Roughness"].default_value = 0.58
    n1.inputs["Distortion"].default_value = 0.85
    nt.links.new(mp.outputs["Vector"], n1.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.28
    ramp.color_ramp.elements[0].color = lin4(c2)
    ramp.color_ramp.elements[1].position = 0.76
    ramp.color_ramp.elements[1].color = lin4(c1)
    nt.links.new(n1.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])

    rr = nt.nodes.new("ShaderNodeMapRange")
    rr.inputs["From Min"].default_value = 0.25
    rr.inputs["From Max"].default_value = 0.80
    rr.inputs["To Min"].default_value = max(0.26, rough - 0.07)
    rr.inputs["To Max"].default_value = min(0.75, rough + 0.08)
    nt.links.new(n1.outputs["Fac"], rr.inputs["Value"])
    nt.links.new(rr.outputs["Result"], b.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_str
    bump.inputs["Distance"].default_value = 0.0012
    nt.links.new(n1.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    set_in(b, "Coat Weight", 0.10)
    set_in(b, "Coat Roughness", 0.34)
    return m


def mat_travertine(name="Travertine", c1=TRAVERTINE_L, c2=TRAVERTINE_D, rough=0.56):
    """Porous warm ivory travertine stone — soft organic sedimentary bedding + tiny pores."""
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.1, 2.6, 1.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 3.8
    n1.inputs["Detail"].default_value = 8.0
    n1.inputs["Roughness"].default_value = 0.62
    n1.inputs["Distortion"].default_value = 1.6
    nt.links.new(mp.outputs["Vector"], n1.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.30
    ramp.color_ramp.elements[0].color = lin4(c2)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = lin4(c1)
    nt.links.new(n1.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 42.0
    nt.links.new(mp.outputs["Vector"], vor.inputs["Vector"])

    pore_r = nt.nodes.new("ShaderNodeMapRange")
    pore_r.inputs["From Min"].default_value = 0.0
    pore_r.inputs["From Max"].default_value = 0.22
    pore_r.inputs["To Min"].default_value = 0.0
    pore_r.inputs["To Max"].default_value = 1.0
    pore_r.clamp = True
    nt.links.new(vor.outputs["Distance"], pore_r.inputs["Value"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.038
    bump.inputs["Distance"].default_value = 0.0018
    nt.links.new(pore_r.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])

    set_in(b, "Roughness", rough)
    set_in(b, "Specular IOR Level", 0.36)
    return m


def mat_carrara_marble(name="CarraraMarble"):
    """Honed white Carrara marble with soft natural grey veining."""
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.6, 0.9, 1.0)
    mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(28.0))
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 2.6
    n1.inputs["Detail"].default_value = 9.0
    n1.inputs["Roughness"].default_value = 0.60
    n1.inputs["Distortion"].default_value = 2.8
    nt.links.new(mp.outputs["Vector"], n1.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.44
    ramp.color_ramp.elements[0].color = lin4(MARBLE_BASE)
    e_mid = ramp.color_ramp.elements.new(0.51)
    e_mid.color = lin4(MARBLE_VEIN)
    ramp.color_ramp.elements[2].position = 0.59
    ramp.color_ramp.elements[2].color = lin4(MARBLE_BASE)
    nt.links.new(n1.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])

    set_in(b, "Roughness", 0.28)
    set_in(b, "Specular IOR Level", 0.45)
    set_in(b, "Coat Weight", 0.20)
    set_in(b, "Coat Roughness", 0.18)
    return m


def mat_smooth_linen(name="SmoothLinen", srgb=LINEN_ECRU, rough=0.92, bump_str=0.045):
    """Organic unbleached linen — fine micro-noise weave, ZERO corduroy Wave stripes!"""
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 180.0
    n1.inputs["Detail"].default_value = 8.0
    n1.inputs["Roughness"].default_value = 0.72
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])

    mix = mix_rgba(nt, "MIX", 0.12)
    mix.inputs["A"].default_value = lin4(srgb)
    mix.inputs["B"].default_value = lin4((srgb[0] * 0.88, srgb[1] * 0.87, srgb[2] * 0.85))
    nt.links.new(n1.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])

    set_in(b, "Roughness", rough)
    set_in(b, "Sheen Weight", 0.45)
    set_in(b, "Sheen Roughness", 0.65)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_str
    bump.inputs["Distance"].default_value = 0.001
    nt.links.new(n1.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_plaster(name="WarmPlaster", srgb=PLASTER_WARM, rough=0.88, bump_str=0.035):
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 4.5
    n1.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    mix = mix_rgba(nt, "MIX", 0.14)
    mix.inputs["A"].default_value = lin4(srgb)
    mix.inputs["B"].default_value = lin4((srgb[0] * 0.91, srgb[1] * 0.90, srgb[2] * 0.88))
    nt.links.new(n1.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    set_in(b, "Roughness", rough)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_str
    bump.inputs["Distance"].default_value = 0.002
    nt.links.new(n1.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_cognac_leather(name="CognacLeather"):
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 18.0
    n1.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    mix = mix_rgba(nt, "MIX", 0.25)
    mix.inputs["A"].default_value = lin4(COGNAC_L)
    mix.inputs["B"].default_value = lin4(COGNAC_D)
    nt.links.new(n1.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    set_in(b, "Roughness", 0.40)
    set_in(b, "Coat Weight", 0.16)
    set_in(b, "Coat Roughness", 0.28)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.04
    bump.inputs["Distance"].default_value = 0.001
    nt.links.new(n1.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_limestone_sweep(name="LimestoneSweep"):
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 140.0
    n1.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    mix = mix_rgba(nt, "MIX", 0.05)
    mix.inputs["A"].default_value = lin4(LIMESTONE_BG)
    mix.inputs["B"].default_value = lin4((0.84, 0.82, 0.78))
    nt.links.new(n1.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    set_in(b, "Roughness", 0.88)
    set_in(b, "Specular IOR Level", 0.25)
    return m


def mat_ceramic(name, base_srgb=(0.86, 0.82, 0.76), speck_srgb=(0.48, 0.42, 0.36), rough=0.38, coat=0.28):
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 115.0
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = lin4(speck_srgb)
    ramp.color_ramp.elements[1].position = 0.16
    ramp.color_ramp.elements[1].color = lin4(base_srgb)
    nt.links.new(vor.outputs["Distance"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    set_in(b, "Roughness", rough)
    set_in(b, "Coat Weight", coat)
    set_in(b, "Coat Roughness", 0.24)
    return m


def mat_glass_clear(name="ClearGlass"):
    m = bpy.data.materials.new(name)
    b = bsdf_of(m)
    set_in(b, "Base Color", (0.96, 0.98, 0.97, 1.0))
    set_in(b, "Roughness", 0.05)
    set_in(b, "IOR", 1.50)
    set_in(b, "Transmission Weight", 0.92)
    return m


def mat_chipboard():
    m = bpy.data.materials.get("KartonCekirdek")
    if m is not None:
        return m
    m = bpy.data.materials.new("KartonCekirdek")
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 460.0
    nz.inputs["Detail"].default_value = 10.0
    nz.inputs["Roughness"].default_value = 0.74
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    mix = mix_rgba(nt, "MIX", 0.32)
    mix.inputs["A"].default_value = lin4((0.58, 0.56, 0.52))
    mix.inputs["B"].default_value = lin4((0.44, 0.42, 0.39))
    nt.links.new(nz.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    set_in(b, "Roughness", 0.94)
    set_in(b, "Specular IOR Level", 0.18)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.24
    bump.inputs["Distance"].default_value = 0.0005
    nt.links.new(nz.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_puzzle_board_top(art_path: Path, cutmap_path: Path, img_slot="URUN_BASKI", mat_name="BoardUst"):
    """Anti-glare velvety matte-satin print surface (zero white washout on overhead flat-lays!)."""
    m = bpy.data.materials.new(mat_name)
    b = bsdf_of(m)
    nt = m.node_tree

    art = nt.nodes.new("ShaderNodeTexImage")
    ai = bpy.data.images.get(img_slot) or load_named_image(art_path, img_slot, "sRGB")
    art.image = ai
    art.extension = "EXTEND"

    cut = nt.nodes.new("ShaderNodeTexImage")
    ci = bpy.data.images.get(cutmap_path.stem) or load_named_image(cutmap_path, cutmap_path.stem, "Non-Color")
    cut.image = ci
    cut.extension = "EXTEND"

    inv = nt.nodes.new("ShaderNodeInvert")
    nt.links.new(cut.outputs["Color"], inv.inputs["Color"])

    groove_fac = nt.nodes.new("ShaderNodeMath")
    groove_fac.operation = "MULTIPLY"
    groove_fac.inputs[1].default_value = 0.62
    nt.links.new(inv.outputs["Color"], groove_fac.inputs[0])

    dark = mix_rgba(nt, "MULTIPLY", 1.0)
    dark.inputs["B"].default_value = (0.18, 0.16, 0.14, 1.0)
    nt.links.new(art.outputs["Color"], dark.inputs["A"])

    col_mix = mix_rgba(nt, "MIX")
    nt.links.new(groove_fac.outputs["Value"], col_mix.inputs["Factor"])
    nt.links.new(art.outputs["Color"], col_mix.inputs["A"])
    nt.links.new(dark.outputs["Result"], col_mix.inputs["B"])
    nt.links.new(col_mix.outputs["Result"], b.inputs["Base Color"])

    set_in(b, "Roughness", 0.54)
    set_in(b, "Specular IOR Level", 0.22)
    set_in(b, "Metallic", 0.0)
    set_in(b, "Coat Weight", 0.05)
    set_in(b, "Coat Roughness", 0.44)

    bump1 = nt.nodes.new("ShaderNodeBump")
    bump1.inputs["Strength"].default_value = 0.88
    bump1.inputs["Distance"].default_value = 0.0014
    nt.links.new(cut.outputs["Color"], bump1.inputs["Height"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 1200.0
    nz.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    bump2 = nt.nodes.new("ShaderNodeBump")
    bump2.inputs["Strength"].default_value = 0.022
    bump2.inputs["Distance"].default_value = 0.0002
    nt.links.new(nz.outputs["Fac"], bump2.inputs["Height"])
    nt.links.new(bump1.outputs["Normal"], bump2.inputs["Normal"])
    nt.links.new(bump2.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_puzzle_piece_top(art_path: Path, img_slot="URUN_BASKI"):
    key = f"ParcaUst_{img_slot}"
    existing = bpy.data.materials.get(key)
    if existing is not None:
        return existing
    m = bpy.data.materials.new(key)
    b = bsdf_of(m)
    nt = m.node_tree
    art = nt.nodes.new("ShaderNodeTexImage")
    ai = bpy.data.images.get(img_slot) or load_named_image(art_path, img_slot, "sRGB")
    art.image = ai
    art.extension = "EXTEND"
    nt.links.new(art.outputs["Color"], b.inputs["Base Color"])
    set_in(b, "Roughness", 0.54)
    set_in(b, "Specular IOR Level", 0.22)
    set_in(b, "Coat Weight", 0.05)
    set_in(b, "Coat Roughness", 0.42)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 1400.0
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.025
    bump.inputs["Distance"].default_value = 0.0002
    nt.links.new(nz.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_box_label(label_path: Path):
    m = bpy.data.materials.new("KutuEtiketMat")
    b = bsdf_of(m)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    img = load_named_image(label_path, "KUTU_ETIKET", "sRGB")
    tex.image = img
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    set_in(b, "Roughness", 0.50)
    set_in(b, "Specular IOR Level", 0.24)
    set_in(b, "Coat Weight", 0.06)
    set_in(b, "Coat Roughness", 0.38)
    return m


def mat_phone_screen(screen_path: Path):
    m = bpy.data.materials.new("TelEkranMat")
    b = bsdf_of(m)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    img = load_named_image(screen_path, "TEL_EKRAN", "sRGB")
    tex.image = img
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    set_in(b, "Emission Strength", 0.36)
    set_in(b, "Roughness", 0.16)
    set_in(b, "Coat Weight", 0.40)
    set_in(b, "Coat Roughness", 0.08)
    return m


# ============================================================================
# Real 3D Puzzle Geometry
# ============================================================================

def build_board_m(W, H, thick, art_path: Path, cutmap_path: Path, col,
                  name="PuzzleBoard", corner_r=0.0018, img_slot="URUN_BASKI"):
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob, col)
    bm = bmesh.new()
    seg = 6
    cs = [(W/2 - corner_r, H/2 - corner_r), (-W/2 + corner_r, H/2 - corner_r),
          (-W/2 + corner_r, -H/2 + corner_r), (W/2 - corner_r, -H/2 + corner_r)]
    a0 = [0.0, math.pi/2, math.pi, 1.5*math.pi]
    pts = []
    for (cx, cy), a in zip(cs, a0):
        for k in range(seg + 1):
            th = a + (math.pi/2) * (k / seg)
            pts.append((cx + corner_r * math.cos(th), cy + corner_r * math.sin(th)))
    vs = [bm.verts.new((x, y, thick)) for x, y in pts]
    bm.faces.new(vs)
    bm.to_mesh(me)
    bm.free()

    me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv[li].uv = ((co.x + W/2) / W, (co.y + H/2) / H)

    me.materials.append(mat_puzzle_board_top(art_path, cutmap_path, img_slot=img_slot, mat_name=f"BoardUst_{name}"))
    me.materials.append(mat_chipboard())

    sol = ob.modifiers.new("Kalinlik", type="SOLIDIFY")
    sol.thickness = thick
    sol.offset = -1.0
    sol.material_offset = 1
    sol.material_offset_rim = 1

    bev = ob.modifiers.new("Pah", type="BEVEL")
    bev.width = min(thick * 0.22, 0.00045)
    bev.segments = 2
    bev.limit_method = "ANGLE"
    bev.angle_limit = math.radians(35)
    bev.material = 1
    return ob


def _jigsaw_tab_profile(arc=14, amp=0.22):
    cx, w = 0.5, 0.135
    pts = [(0.0, 0.0), (cx - w, 0.0)]
    for k in range(1, arc):
        th = math.pi * (k / arc)
        pts.append((cx - w * math.cos(th), amp * math.sin(th)))
    pts += [(cx + w, 0.0), (1.0, 0.0)]
    return pts


_TAB_PTS = _jigsaw_tab_profile()


def _seg_pts(p0, p1, tabbed, sign, amp=0.58):
    p0, p1 = Vector(p0), Vector(p1)
    if not tabbed:
        return [p0.copy(), p1.copy()]
    d = p1 - p0
    L = d.length
    u = d / L
    nrm = Vector((-u.y, u.x))
    return [p0 + u * (a * L) + nrm * (sign * perp * amp * L) for a, perp in _TAB_PTS]


def _inset_ccw(loop, k):
    n = len(loop)
    out = []
    for i in range(n):
        a, b, c = loop[(i - 1) % n], loop[i], loop[(i + 1) % n]
        e1 = (b - a).normalized()
        e2 = (c - b).normalized()
        nr = Vector((-e1.y, e1.x)) + Vector((-e2.y, e2.x))
        if nr.length > 1e-9:
            nr.normalize()
        out.append(b + nr * k)
    return out


def build_3d_pieces_subset(
    cols, rows, W, H, thick, art_path: Path, col,
    col_range, row_range, kerf=0.00018, seed=11, name_prefix="Piece",
    img_slot="URUN_BASKI", add_bevel=True, exclude_cells=None, join_assembled=False
):
    rng = random.Random(seed)
    cw, ch = W / cols, H / rows
    node = lambda j, i: (j * cw - W / 2.0, i * ch - H / 2.0)

    vseg = {}
    for j in range(1, cols):
        for i in range(rows):
            vseg[(j, i)] = _seg_pts(node(j, i), node(j, i + 1), True, rng.choice((-1, 1)), 0.58)
    hseg = {}
    for i in range(1, rows):
        for j in range(cols):
            hseg[(j, i)] = _seg_pts(node(j, i), node(j + 1, i), True, rng.choice((-1, 1)), 0.58)

    def vedge(j, i):
        if j == 0 or j == cols:
            return [Vector(node(j, i)), Vector(node(j, i + 1))]
        return [p.copy() for p in vseg[(j, i)]]

    def hedge(j, i):
        if i == 0 or i == rows:
            return [Vector(node(j, i)), Vector(node(j + 1, i))]
        return [p.copy() for p in hseg[(j, i)]]

    mlam = mat_puzzle_piece_top(art_path, img_slot=img_slot)
    mkart = mat_chipboard()
    exclude = set(exclude_cells or ())

    if join_assembled:
        me = bpy.data.meshes.new(f"{name_prefix}_Assembled")
        ob = bpy.data.objects.new(me.name, me)
        link_to(ob, col)
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for i in row_range:
            for j in col_range:
                if (i, j) in exclude:
                    continue
                loop = hedge(j, i)[:-1] + vedge(j + 1, i)[:-1] + list(reversed(hedge(j, i + 1)))[:-1] + list(reversed(vedge(j, i)))[:-1]
                loop = _inset_ccw(loop, kerf)
                n = len(loop)
                top = [bm.verts.new((p.x, p.y, thick)) for p in loop]
                bot = [bm.verts.new((p.x, p.y, 0.0)) for p in loop]
                for k in range(n):
                    f = bm.faces.new((top[k], bot[k], bot[(k + 1) % n], top[(k + 1) % n]))
                    f.material_index = 1
                tris = mg.tessellate_polygon([[(p.x, p.y) for p in loop]])
                for a, b_idx, c_idx in tris:
                    ft = bm.faces.new((top[a], top[b_idx], top[c_idx]))
                    ft.material_index = 0
                    for lp in ft.loops:
                        co = lp.vert.co
                        lp[uv_layer].uv = ((co.x + W / 2.0) / W, (co.y + H / 2.0) / H)
                    fb = bm.faces.new((bot[c_idx], bot[b_idx], bot[a]))
                    fb.material_index = 1
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mlam)
        me.materials.append(mkart)
        if add_bevel:
            bev = ob.modifiers.new("Kenar", type="BEVEL")
            bev.width = 0.00018
            bev.segments = 1
            bev.limit_method = "ANGLE"
            bev.angle_limit = math.radians(58)
            bev.material = 0
        return ob, cw, ch

    out = {}
    for i in row_range:
        for j in col_range:
            if (i, j) in exclude:
                continue
            loop = hedge(j, i)[:-1] + vedge(j + 1, i)[:-1] + list(reversed(hedge(j, i + 1)))[:-1] + list(reversed(vedge(j, i)))[:-1]
            loop = _inset_ccw(loop, kerf)
            cx = (j + 0.5) * cw - W / 2.0
            cy = (i + 0.5) * ch - H / 2.0
            me = bpy.data.meshes.new(f"{name_prefix}_{i}_{j}")
            ob = bpy.data.objects.new(me.name, me)
            link_to(ob, col)
            ob.location = Vector((cx, cy, 0.0))
            bm = bmesh.new()
            n = len(loop)
            top = [bm.verts.new((p.x - cx, p.y - cy, thick)) for p in loop]
            bot = [bm.verts.new((p.x - cx, p.y - cy, 0.0)) for p in loop]
            for k in range(n):
                bm.faces.new((top[k], bot[k], bot[(k + 1) % n], top[(k + 1) % n]))
            tris = mg.tessellate_polygon([[(p.x - cx, p.y - cy) for p in loop]])
            for a, b_idx, c_idx in tris:
                bm.faces.new((top[a], top[b_idx], top[c_idx]))
                bm.faces.new((bot[c_idx], bot[b_idx], bot[a]))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            bm.to_mesh(me)
            bm.free()
            me.materials.append(mlam)
            me.materials.append(mkart)
            me.uv_layers.new(name="UVMap")
            uv = me.uv_layers.active.data
            for poly in me.polygons:
                is_top = poly.normal.z > 0.5
                poly.material_index = 0 if is_top else 1
                if is_top:
                    for li in poly.loop_indices:
                        co = me.vertices[me.loops[li].vertex_index].co
                        uv[li].uv = ((co.x + cx + W / 2.0) / W, (co.y + cy + H / 2.0) / H)
            if add_bevel:
                bev = ob.modifiers.new("Kenar", type="BEVEL")
                bev.width = 0.00020
                bev.segments = 2
                bev.limit_method = "ANGLE"
                bev.angle_limit = math.radians(58)
                bev.material = 0
            out[(i, j)] = ob
    return out, cw, ch


# ============================================================================
# Brand Architectural Props & Pure Minimalist Printify Packaging
# ============================================================================

def add_box_mesh(name, sx, sy, sz, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.002, mat=None, col=None):
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob, col)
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
        ob.data.materials.append(mat)
    return ob


def add_plush_cushion(name, sx, sy, sz, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, puff=0.22):
    """Organic subdivided soft pillow/cushion — ZERO sharp low-poly cube corners!"""
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=2, use_grid_fill=True)
    for v in bm.verts:
        x, y, z = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        # Soft pillow puff toward center, pinched gently near corners
        r2 = min(1.0, (x * x + y * y + z * z) / 3.0)
        inflate = 1.0 + puff * (1.0 - r2)
        v.co.x *= sx * (0.96 + 0.04 * inflate)
        v.co.y *= sy * inflate
        v.co.z *= sz * (0.96 + 0.04 * inflate)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    sub = ob.modifiers.new("SubSurf", type="SUBSURF")
    sub.levels = 2
    sub.render_levels = 3
    ob.location = Vector(loc)
    ob.rotation_euler = Euler(rot)
    if mat:
        me.materials.append(mat)
    return ob


def add_organic_sofa(loc=(0, 0.95, 0), width=2.05, depth=0.88, seat_h=0.42, back_h=0.82,
                     fabric_col=(0.82, 0.78, 0.72)):
    """Soft, subdivided organic linen sofa with plump rounded pillows (ZERO faceted boxes!)."""
    mat_sofa = mat_smooth_linen("SofaLinen", srgb=fabric_col, rough=0.93, bump_str=0.05)
    mat_leg = mat_dark_walnut("SofaLegs")
    mat_p1 = mat_smooth_linen("PillowTerra", srgb=(0.64, 0.38, 0.28), rough=0.92)
    mat_p2 = mat_smooth_linen("PillowSage", srgb=(0.62, 0.65, 0.58), rough=0.92)
    mat_throw = mat_smooth_linen("SofaThrow", srgb=(0.76, 0.71, 0.63), rough=0.95)
    x0, y0, z0 = loc
    add_box_mesh("SofaBase", width, depth, 0.15, (x0, y0, z0 + 0.18), bevel=0.022, mat=mat_sofa)
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box_mesh(f"SofaLeg_{sx}_{sy}", 0.042, 0.042, 0.11,
                         (x0 + sx * (width/2 - 0.09), y0 + sy * (depth/2 - 0.09), z0 + 0.055), bevel=0.008, mat=mat_leg)
    add_plush_cushion("SofaBackFrame", width * 0.98, 0.20, back_h - 0.14,
                      (x0, y0 + depth/2 - 0.10, z0 + 0.14 + (back_h - 0.14)/2), mat=mat_sofa, puff=0.06)
    for sx in (-1, 1):
        add_plush_cushion(f"SofaArm_{sx}", 0.18, depth * 0.96, 0.44,
                          (x0 + sx * (width/2 - 0.09), y0, z0 + 0.34), mat=mat_sofa, puff=0.08)
    cw = (width - 0.38) / 3.0
    for idx in range(3):
        cx = x0 + (idx - 1) * (cw + 0.008)
        add_plush_cushion(f"SofaSeat_{idx}", cw, depth - 0.20, 0.17,
                          (cx, y0 - 0.06, z0 + seat_h - 0.08), mat=mat_sofa, puff=0.12)
        add_plush_cushion(f"SofaBackCush_{idx}", cw * 0.98, 0.18, 0.39,
                          (cx, y0 + depth/2 - 0.25, z0 + seat_h + 0.17),
                          rot=(math.radians(-10), 0, 0), mat=mat_sofa, puff=0.18)
    # Soft organic throw pillows (plump rounded corners, natural slump!)
    add_plush_cushion("PillowLeft", 0.38, 0.13, 0.36,
                      (x0 - width/2 + 0.38, y0 + 0.06, z0 + seat_h + 0.16),
                      rot=(math.radians(-16), math.radians(7), math.radians(20)), mat=mat_p1, puff=0.34)
    add_plush_cushion("PillowRight", 0.35, 0.12, 0.34,
                      (x0 + width/2 - 0.38, y0 + 0.07, z0 + seat_h + 0.15),
                      rot=(math.radians(-14), math.radians(-6), math.radians(-18)), mat=mat_p2, puff=0.34)
    # Gently draped throw blanket over right cushion
    add_plush_cushion("SofaThrow", 0.34, 0.26, 0.045,
                      (x0 + 0.22, y0 - 0.18, z0 + seat_h + 0.015),
                      rot=(math.radians(8), math.radians(-4), math.radians(6)), mat=mat_throw, puff=0.15)


def add_round_travertine_table(name, loc, radius=0.54, height=0.38, slab_t=0.042):
    """Sculptural round ivory travertine coffee table with beveled rim & travertine drum base."""
    mat_t = mat_travertine(f"{name}_Mat")
    # Circular beveled top slab
    me = bpy.data.meshes.new(f"{name}_Top")
    ob = bpy.data.objects.new(me.name, me)
    link_to(ob)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=72,
                          radius1=radius, radius2=radius, depth=slab_t)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    bv = ob.modifiers.new("Bevel", type="BEVEL")
    bv.width = 0.0045
    bv.segments = 3
    me.materials.append(mat_t)
    ob.location = Vector((loc[0], loc[1], loc[2] + height - slab_t / 2.0))

    # Sculptural cylindrical travertine drum pedestal
    pme = bpy.data.meshes.new(f"{name}_Pedestal")
    pob = bpy.data.objects.new(pme.name, pme)
    link_to(pob)
    pbm = bmesh.new()
    bmesh.ops.create_cone(pbm, cap_ends=True, cap_tris=False, segments=48,
                          radius1=radius * 0.44, radius2=radius * 0.42, depth=height - slab_t)
    pbm.to_mesh(pme)
    pbm.free()
    for p in pme.polygons:
        p.use_smooth = True
    pme.materials.append(mat_t)
    pob.location = Vector((loc[0], loc[1], loc[2] + (height - slab_t) / 2.0))
    return ob, pob


def add_cognac_armchair(loc=(-0.62, -0.05, -0.34), yaw_deg=26.0):
    """Warm cognac saddle-leather armchair silhouette entering cleanly at the side of an heirloom interior."""
    mat_l = mat_cognac_leather("ArmchairCognac")
    mat_w = mat_dark_walnut("ArmchairLegs")
    parts = [
        add_plush_cushion("ChairSeat", 0.56, 0.56, 0.16, (0, 0, 0.40), mat=mat_l, puff=0.18),
        add_plush_cushion("ChairBack", 0.56, 0.17, 0.46, (0, 0.24, 0.66), rot=(math.radians(-12), 0, 0), mat=mat_l, puff=0.22),
        add_plush_cushion("ChairArmR", 0.13, 0.58, 0.30, (0.28, 0.0, 0.50), mat=mat_l, puff=0.18),
        add_plush_cushion("ChairArmL", 0.13, 0.58, 0.30, (-0.28, 0.0, 0.50), mat=mat_l, puff=0.18),
        add_box_mesh("ChairLeg1", 0.036, 0.036, 0.32, (0.24, -0.22, 0.16), bevel=0.006, mat=mat_w),
        add_box_mesh("ChairLeg2", 0.036, 0.036, 0.32, (0.24, 0.22, 0.16), bevel=0.006, mat=mat_w),
    ]
    xf = Matrix.Translation(Vector(loc)) @ Euler((0, 0, math.radians(yaw_deg))).to_matrix().to_4x4()
    apply_parent_xf(parts, xf)
    return parts


def add_silver_tray(name, loc, radius=0.105):
    mat_s = mat_simple(f"{name}_Mat", (0.82, 0.81, 0.79), rough=0.26, metallic=0.94)
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob)
    bm = bmesh.new()
    segs = 48
    profile = [(0.0, 0.0), (radius * 0.90, 0.0), (radius, 0.012), (radius * 0.96, 0.014), (radius * 0.88, 0.004), (0.0, 0.004)]
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((0, 0, z))] if r < 1e-6 else [
            bm.verts.new((r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs), z)) for k in range(segs)
        ])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1:
            for k in range(segs):
                bm.faces.new((a[0], b[(k + 1) % segs], b[k]))
        elif len(b) == 1:
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[0]))
        else:
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat_s)
    ob.location = Vector(loc)
    return ob


def add_tabletop(name, sx, sy, thick, top_z, mat, loc_xy=(0.0, 0.0)):
    return add_box_mesh(name, sx, sy, thick, loc=(loc_xy[0], loc_xy[1], top_z - thick / 2.0), bevel=0.0045, mat=mat)


def add_gift_box(loc, yaw_deg, label_path: Path, kutu_col, size=0.172, height=0.044, stand_upright=False):
    """Exact Printify matte-white rigid 2-piece square box — ALL parts inside `kutu_col`."""
    mat_white = mat_simple("KutuBeyaz", (0.94, 0.93, 0.91), rough=0.62, coat=0.03, spec=0.30)
    tray = add_box_mesh("KUTU_ALT", size * 0.985, size * 0.985, height * 0.56,
                        loc=(0, 0, height * 0.28), bevel=0.0018, mat=mat_white, col=kutu_col)
    lid = add_box_mesh("KUTU_GOVDE", size, size, height * 0.50,
                       loc=(0, 0, height * 0.75), bevel=0.0022, mat=mat_white, col=kutu_col)

    lbl_sz = size * 0.84
    me = bpy.data.meshes.new("KUTU_ETIKETI")
    lbl = bpy.data.objects.new("KUTU_ETIKETI", me)
    link_to(lbl, kutu_col)
    bm = bmesh.new()
    h = lbl_sz / 2.0
    bm.faces.new([bm.verts.new((-h, -h, 0.0)), bm.verts.new((h, -h, 0.0)),
                  bm.verts.new((h, h, 0.0)), bm.verts.new((-h, h, 0.0))])
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for li, uv_c in zip(me.polygons[0].loop_indices, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        uv[li].uv = uv_c
    me.materials.append(mat_box_label(label_path))
    lbl.location = Vector((0.0, 0.0, height + 0.00035))

    if stand_upright:
        # Stand box vertically on its bottom edge facing camera (-Y), tilted slightly back 5°
        rot_m = Euler((0.0, 0.0, math.radians(yaw_deg))).to_matrix().to_4x4() @ \
                Euler((math.radians(85.0), 0.0, 0.0)).to_matrix().to_4x4()
        xf = Matrix.Translation(Vector((loc[0], loc[1], loc[2] + size / 2.0))) @ rot_m @ \
             Matrix.Translation(Vector((0.0, 0.0, -height / 2.0)))
    else:
        xf = Matrix.Translation(Vector(loc)) @ Euler((0.0, 0.0, math.radians(yaw_deg))).to_matrix().to_4x4()
    apply_parent_xf([tray, lid, lbl], xf)
    return tray, lid, lbl


def add_open_gift_box_heaped(tray_loc, tray_yaw, lid_loc, lid_yaw, label_path: Path,
                             art_path: Path, kutu_col, urun_col, size=0.174, height=0.042):
    """Hollow Printify open white tray 100% HEAPED FULL with 150+ real 3D pieces + textured piece bed (ZERO bare white bottom!)."""
    mat_white = mat_simple("KutuBeyaz", (0.94, 0.93, 0.91), rough=0.62, coat=0.03, spec=0.30)
    mat_inner = mat_simple("KutuIc", (0.90, 0.89, 0.86), rough=0.72)
    wall = 0.0045
    tray_parts = [
        add_box_mesh("KUTU_TABAN", size, size, wall, loc=(0, 0, wall/2), bevel=0.001, mat=mat_inner, col=kutu_col),
        add_box_mesh("KUTU_DUVAR_N", size, wall, height, loc=(0, size/2 - wall/2, height/2), bevel=0.0012, mat=mat_white, col=kutu_col),
        add_box_mesh("KUTU_DUVAR_S", size, wall, height, loc=(0, -size/2 + wall/2, height/2), bevel=0.0012, mat=mat_white, col=kutu_col),
        add_box_mesh("KUTU_DUVAR_E", wall, size - 2*wall, height, loc=(size/2 - wall/2, 0, height/2), bevel=0.0012, mat=mat_white, col=kutu_col),
        add_box_mesh("KUTU_DUVAR_W", wall, size - 2*wall, height, loc=(-size/2 + wall/2, 0, height/2), bevel=0.0012, mat=mat_white, col=kutu_col),
    ]
    txf = Matrix.Translation(Vector(tray_loc)) @ Euler((0, 0, math.radians(tray_yaw))).to_matrix().to_4x4()
    apply_parent_xf(tray_parts, txf)

    # Dense shaded chipboard/piece-bed floor at z = wall + 0.008 so zero sterile white bottom can ever peek through!
    bed_sz = size - 2 * wall - 0.001
    bed = add_box_mesh("BoxPieceBed", bed_sz, bed_sz, 0.004, loc=(0, 0, wall + 0.006), bevel=0.0,
                       mat=mat_chipboard(), col=urun_col)

    # 156 real 3D tumbled pieces stacked in 4 generous mounded layers!
    W, H, _ = DIM_252
    pieces_dict, _, _ = build_3d_pieces_subset(
        cols=18, rows=14, W=W, H=H, thick=0.0020,
        art_path=art_path, col=urun_col,
        col_range=range(1, 14), row_range=range(1, 13),
        kerf=0.00018, seed=77, name_prefix="BoxFillP", add_bevel=False
    )
    rng = random.Random(77)
    inner_span = size * 0.405
    p_objs = list(pieces_dict.values())
    for idx, ob in enumerate(p_objs):
        layer = idx // 39
        # Mound gently higher toward center of tray
        px = rng.uniform(-inner_span, inner_span)
        py = rng.uniform(-inner_span, inner_span)
        dist = math.hypot(px, py) / inner_span
        mound = max(0.0, (1.0 - dist * dist)) * 0.008
        pz = wall + 0.009 + layer * 0.0062 + mound + rng.uniform(0.0, 0.0028)
        flip = math.pi if (idx % 3 == 0) else 0.0
        ob.location = Vector((px, py, pz))
        ob.rotation_euler = Euler((flip + math.radians(rng.uniform(-22, 22)),
                                   math.radians(rng.uniform(-22, 22)),
                                   math.radians(rng.uniform(0, 360))))
    apply_parent_xf([bed] + p_objs, txf)

    # Separate box lid resting beside tray
    lid_h = 0.022
    lid_s = size * 1.015
    lid_yaw_r = math.radians(lid_yaw)
    lid = add_box_mesh("KUTU_GOVDE", lid_s, lid_s, lid_h,
                       loc=(lid_loc[0], lid_loc[1], lid_loc[2] + lid_h/2),
                       rot=(0, 0, lid_yaw_r), bevel=0.002, mat=mat_white, col=kutu_col)
    lbl_sz = lid_s * 0.84
    me = bpy.data.meshes.new("KUTU_ETIKETI")
    lbl = bpy.data.objects.new("KUTU_ETIKETI", me)
    link_to(lbl, kutu_col)
    bm = bmesh.new()
    h = lbl_sz / 2.0
    bm.faces.new([bm.verts.new((-h, -h, 0.0)), bm.verts.new((h, -h, 0.0)),
                  bm.verts.new((h, h, 0.0)), bm.verts.new((-h, h, 0.0))])
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for li, uv_c in zip(me.polygons[0].loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv[li].uv = uv_c
    me.materials.append(mat_box_label(label_path))
    lbl.location = Vector((lid_loc[0], lid_loc[1], lid_loc[2] + lid_h + 0.00035))
    lbl.rotation_euler = Euler((0, 0, lid_yaw_r))
    return tray_parts, lid, lbl


def add_smartphone(loc, yaw_deg, screen_path: Path, tel_col):
    w, h, t = 0.076, 0.154, 0.0085
    mat_body = mat_simple("TelGovdeMat", (0.14, 0.14, 0.16), rough=0.28, metallic=0.86, coat=0.22)
    body = add_box_mesh("TEL_GOVDE", w, h, t, loc=(0, 0, 0), bevel=0.0040, mat=mat_body, col=tel_col)
    sw, sh = 0.068, 0.136
    me = bpy.data.meshes.new("TEL_EKRAN")
    scr = bpy.data.objects.new("TEL_EKRAN", me)
    link_to(scr, tel_col)
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((-sw/2, -sh/2, t/2 + 0.0003)), bm.verts.new((sw/2, -sh/2, t/2 + 0.0003)),
                  bm.verts.new((sw/2, sh/2, t/2 + 0.0003)), bm.verts.new((-sw/2, sh/2, t/2 + 0.0003))])
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for li, uv_c in zip(me.polygons[0].loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv[li].uv = uv_c
    me.materials.append(mat_phone_screen(screen_path))
    xf = Matrix.Translation(Vector((loc[0], loc[1], loc[2] + t / 2.0))) @ Euler((0, 0, math.radians(yaw_deg))).to_matrix().to_4x4()
    apply_parent_xf([body, scr], xf)
    return body, scr


def add_stoneware_mug(name, loc, yaw_deg=0.0, radius=0.041, height=0.088, base=(0.86, 0.82, 0.76), coffee=True):
    mat_mug = mat_ceramic(f"{name}_Mat", base_srgb=base, rough=0.38)
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob)
    bm = bmesh.new()
    segs = 40
    profile = [
        (0.0, 0.0), (radius * 0.88, 0.0), (radius * 0.96, 0.006),
        (radius, height * 0.25), (radius * 1.01, height * 0.88),
        (radius * 0.99, height), (radius * 0.91, height),
        (radius * 0.89, height * 0.95), (radius * 0.87, 0.012), (0.0, 0.012),
    ]
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((0, 0, z))] if r < 1e-6 else [
            bm.verts.new((r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs), z)) for k in range(segs)
        ])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1:
            for k in range(segs):
                bm.faces.new((a[0], b[(k + 1) % segs], b[k]))
        elif len(b) == 1:
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[0]))
        else:
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat_mug)

    hme = bpy.data.meshes.new(f"{name}_Handle")
    hob = bpy.data.objects.new(hme.name, hme)
    link_to(hob)
    hbm = bmesh.new()
    arc_steps, tube_segs = 20, 12
    tube_r, arc_rx, arc_rz = 0.0055, 0.024, height * 0.29
    cz, cx = height * 0.54, radius * 0.94
    path_pts = [Vector((cx + arc_rx * math.cos(-math.pi * 0.52 + math.pi * 1.04 * (s / arc_steps)),
                        0.0,
                        cz + arc_rz * math.sin(-math.pi * 0.52 + math.pi * 1.04 * (s / arc_steps))))
                for s in range(arc_steps + 1)]
    trings = []
    for idx, pt in enumerate(path_pts):
        tan = (path_pts[min(idx + 1, arc_steps)] - path_pts[max(idx - 1, 0)]).normalized()
        side = Vector((0.0, 1.0, 0.0))
        up = tan.cross(side).normalized()
        trings.append([hbm.verts.new(pt + side * (tube_r * 0.85 * math.cos(2 * math.pi * k / tube_segs))
                                     + up * (tube_r * 1.1 * math.sin(2 * math.pi * k / tube_segs)))
                       for k in range(tube_segs)])
    for r0, r1 in zip(trings, trings[1:]):
        for k in range(tube_segs):
            hbm.faces.new((r0[k], r0[(k + 1) % tube_segs], r1[(k + 1) % tube_segs], r1[k]))
    bmesh.ops.recalc_face_normals(hbm, faces=hbm.faces[:])
    hbm.to_mesh(hme)
    hbm.free()
    for p in hme.polygons:
        p.use_smooth = True
    hme.materials.append(mat_mug)

    objs = [ob, hob]
    if coffee:
        cme = bpy.data.meshes.new(f"{name}_Coffee")
        cob = bpy.data.objects.new(cme.name, cme)
        link_to(cob)
        cbm = bmesh.new()
        bmesh.ops.create_cone(cbm, cap_ends=True, cap_tris=False, segments=32,
                              radius1=radius * 0.87, radius2=radius * 0.87, depth=0.003)
        cbm.to_mesh(cme)
        cbm.free()
        cme.materials.append(mat_simple(f"{name}_LatteMat", (0.44, 0.27, 0.15), rough=0.14, coat=0.55, coat_rough=0.08))
        cob.location = Vector((0, 0, height * 0.82))
        objs.append(cob)
    xf = Matrix.Translation(Vector(loc)) @ Euler((0, 0, math.radians(yaw_deg))).to_matrix().to_4x4()
    apply_parent_xf(objs, xf)
    return objs


def add_fluted_glass(name, loc, radius=0.036, height=0.105):
    """Clear fluted tumbler glass filled with iced coffee/aperitif (Ordinary Habit editorial prop!)."""
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=36,
                          radius1=radius * 0.86, radius2=radius, depth=height)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat_glass_clear(f"{name}_Glass"))
    ob.location = Vector((loc[0], loc[1], loc[2] + height / 2.0))

    lme = bpy.data.meshes.new(f"{name}_Liquid")
    lob = bpy.data.objects.new(lme.name, lme)
    link_to(lob)
    lbm = bmesh.new()
    bmesh.ops.create_cone(lbm, cap_ends=True, cap_tris=False, segments=32,
                          radius1=radius * 0.80, radius2=radius * 0.90, depth=height * 0.68)
    lbm.to_mesh(lme)
    lbm.free()
    lme.materials.append(mat_simple(f"{name}_LiqMat", (0.62, 0.42, 0.28), rough=0.12, coat=0.5))
    lob.location = Vector((loc[0], loc[1], loc[2] + height * 0.42))
    return [ob, lob]


def add_ceramic_dish(name, loc, radius=0.075, height=0.018, base=(0.88, 0.84, 0.78)):
    mat_d = mat_ceramic(f"{name}_Mat", base_srgb=base, rough=0.40)
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob)
    bm = bmesh.new()
    segs = 40
    profile = [(0.0, 0.0), (radius * 0.72, 0.0), (radius * 0.96, height * 0.45),
               (radius, height), (radius * 0.93, height), (radius * 0.86, height * 0.30),
               (radius * 0.62, 0.004), (0.0, 0.004)]
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((0, 0, z))] if r < 1e-6 else [
            bm.verts.new((r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs), z)) for k in range(segs)
        ])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1:
            for k in range(segs):
                bm.faces.new((a[0], b[(k + 1) % segs], b[k]))
        elif len(b) == 1:
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[0]))
        else:
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat_d)
    ob.location = Vector(loc)
    return ob


def add_linen_cloth(name, sx, sy, loc, yaw_deg=0.0, color=LINEN_ECRU, amp=0.0022):
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob)
    bm = bmesh.new()
    nx, ny = 32, 32
    verts = []
    for iy in range(ny + 1):
        row = []
        for ix in range(nx + 1):
            u = ix / nx - 0.5
            v = iy / ny - 0.5
            z = 0.0024 + amp * math.sin(u * 9.0 + v * 4.0) * math.cos(v * 7.0)
            row.append(bm.verts.new((u * sx, v * sy, max(0.0008, z))))
        verts.append(row)
    for iy in range(ny):
        for ix in range(nx):
            bm.faces.new((verts[iy][ix], verts[iy][ix+1], verts[iy+1][ix+1], verts[iy+1][ix]))
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    sol = ob.modifiers.new("Thick", type="SOLIDIFY")
    sol.thickness = 0.0018
    sol.offset = -1.0
    me.materials.append(mat_smooth_linen(f"{name}_Mat", srgb=color))
    ob.location = Vector(loc)
    ob.rotation_euler = Euler((0, 0, math.radians(yaw_deg)))
    return ob


def add_hardcover_book(name, sx, sy, sz, loc, yaw_deg=0.0, cover_color=(0.76, 0.71, 0.64)):
    mat_cov = mat_smooth_linen(f"{name}_Cov", srgb=cover_color, rough=0.88, bump_str=0.03)
    mat_pg = mat_simple(f"{name}_Pages", (0.91, 0.88, 0.82), rough=0.88)
    pages = add_box_mesh(f"{name}_Pages", sx * 0.95, sy * 0.95, sz * 0.84, loc=(0, 0, sz * 0.5), bevel=0.0008, mat=mat_pg)
    top_c = add_box_mesh(f"{name}_Top", sx, sy, sz * 0.10, loc=(0, 0, sz * 0.95), bevel=0.001, mat=mat_cov)
    bot_c = add_box_mesh(f"{name}_Bot", sx, sy, sz * 0.10, loc=(0, 0, sz * 0.05), bevel=0.001, mat=mat_cov)
    spine = add_box_mesh(f"{name}_Spine", sx * 0.05, sy, sz, loc=(-sx * 0.475, 0, sz * 0.5), bevel=0.0015, mat=mat_cov)
    xf = Matrix.Translation(Vector(loc)) @ Euler((0, 0, math.radians(yaw_deg))).to_matrix().to_4x4()
    apply_parent_xf([pages, top_c, bot_c, spine], xf)
    return [pages, top_c, bot_c, spine]


def add_grosgrain_ribbon(name, loc, yaw_deg=0.0, color=GROSGRAIN_C):
    mat_rib = mat_smooth_linen(f"{name}_Mat", srgb=color, rough=0.58, bump_str=0.02)
    objs = []
    w = 0.017
    for side in (-1, 1):
        me = bpy.data.meshes.new(f"{name}_Loop_{side}")
        ob = bpy.data.objects.new(me.name, me)
        link_to(ob)
        bm = bmesh.new()
        steps = 20
        rows_v = []
        for s in range(steps + 1):
            t = s / steps
            th = math.pi * t
            lx = side * (0.042 * math.sin(th) ** 0.85)
            lz = 0.003 + 0.014 * math.sin(th) * (1.0 - 0.25 * math.cos(2 * th))
            ly = 0.008 * math.sin(2 * math.pi * t) * side
            rows_v.append((bm.verts.new((lx, ly - w/2, lz)), bm.verts.new((lx, ly + w/2, lz))))
        for (a0, a1), (b0, b1) in zip(rows_v, rows_v[1:]):
            bm.faces.new((a0, a1, b1, b0))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = True
        sol = ob.modifiers.new("Thick", type="SOLIDIFY")
        sol.thickness = 0.0009
        me.materials.append(mat_rib)
        objs.append(ob)
    objs.append(add_box_mesh(f"{name}_Knot", 0.012, w * 1.05, 0.010, loc=(0, 0, 0.006), bevel=0.003, mat=mat_rib))
    for side in (-1, 1):
        me = bpy.data.meshes.new(f"{name}_Tail_{side}")
        ob = bpy.data.objects.new(me.name, me)
        link_to(ob)
        bm = bmesh.new()
        steps = 12
        rows_v = []
        for s in range(steps + 1):
            t = s / steps
            tx = side * (0.005 + 0.026 * t) + 0.005 * math.sin(t * math.pi)
            ty = -0.006 - 0.082 * t
            tz = 0.0012 + 0.0022 * math.sin(t * math.pi * 1.4)
            rows_v.append((bm.verts.new((tx - w/2, ty, tz)), bm.verts.new((tx + w/2, ty, tz))))
        for (a0, a1), (b0, b1) in zip(rows_v, rows_v[1:]):
            bm.faces.new((a0, a1, b1, b0))
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = True
        sol = ob.modifiers.new("Thick", type="SOLIDIFY")
        sol.thickness = 0.0008
        me.materials.append(mat_rib)
        objs.append(ob)
    xf = Matrix.Translation(Vector(loc)) @ Euler((0, 0, math.radians(yaw_deg))).to_matrix().to_4x4()
    apply_parent_xf(objs, xf)
    return objs


def add_framed_puzzle(W, H, art_path: Path, cutmap_path: Path, urun_col, cerceve_col,
                      frame_w=0.022, frame_d=0.026, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Real walnut-grained picture frame inside `cerceve_col` + puzzle inside `urun_col`."""
    frame_mat = mat_dark_walnut("CerceveCeviz", c1=WALNUT_FRM_L, c2=WALNUT_FRM_D, rough=0.42, scale=6.5, bump_str=0.035)
    fme = bpy.data.meshes.new("CERCEVE")
    fob = bpy.data.objects.new("CERCEVE", fme)
    link_to(fob, cerceve_col)
    bm = bmesh.new()
    iw, ih = W / 2.0 - 0.002, H / 2.0 - 0.002
    ow, oh = W / 2.0 + frame_w, H / 2.0 + frame_w
    y0, y1 = 0.0, -frame_d

    def loop_verts(y):
        outer = [bm.verts.new((-ow, y, -oh)), bm.verts.new((ow, y, -oh)),
                 bm.verts.new((ow, y, oh)), bm.verts.new((-ow, y, oh))]
        inner = [bm.verts.new((-iw, y, -ih)), bm.verts.new((iw, y, -ih)),
                 bm.verts.new((iw, y, ih)), bm.verts.new((-iw, y, ih))]
        return outer, inner

    fo, fi = loop_verts(y1)
    bo, bi = loop_verts(y0)
    for k in range(4):
        kn = (k + 1) % 4
        bm.faces.new((fo[k], fo[kn], fi[kn], fi[k]))
        bm.faces.new((bo[kn], bo[k], bi[k], bi[kn]))
        bm.faces.new((fo[kn], fo[k], bo[k], bo[kn]))
        bm.faces.new((fi[k], fi[kn], bi[kn], bi[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(fme)
    bm.free()
    bv = fob.modifiers.new("Bevel", type="BEVEL")
    bv.width = 0.0014
    bv.segments = 2
    fme.materials.append(frame_mat)

    back = add_box_mesh("CERCEVE_ARKA", W + frame_w, 0.004, H + frame_w,
                        loc=(0, -0.002, 0), bevel=0.0,
                        mat=mat_simple("FrameBack", (0.24, 0.21, 0.18), rough=0.9), col=cerceve_col)

    board = build_board_m(W, H, 0.0020, art_path, cutmap_path, urun_col, name="PuzzleBoard", corner_r=0.001)
    board.location = Vector((0.0, -frame_d * 0.48, 0.0))
    board.rotation_euler = Euler((math.radians(90.0), 0.0, 0.0))

    xf = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    apply_parent_xf([fob, back, board], xf)
    return fob, back, board


def add_bud_vase(name, loc, height=0.14, max_r=0.042):
    mat_v = mat_ceramic(f"{name}_Mat", base_srgb=(0.82, 0.77, 0.71), rough=0.46)
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    link_to(ob)
    bm = bmesh.new()
    segs = 40
    profile = [(0.0, 0.0), (max_r * 0.70, 0.0), (max_r, height * 0.42),
               (max_r * 0.65, height * 0.75), (max_r * 0.36, height * 0.92),
               (max_r * 0.40, height), (max_r * 0.28, height), (0.0, height * 0.85)]
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((0, 0, z))] if r < 1e-6 else [
            bm.verts.new((r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs), z)) for k in range(segs)
        ])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1:
            for k in range(segs):
                bm.faces.new((a[0], b[(k + 1) % segs], b[k]))
        elif len(b) == 1:
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[0]))
        else:
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat_v)
    ob.location = Vector(loc)
    return ob


def add_floor_lamp(name, loc, height=1.52):
    mat_brass = mat_simple(f"{name}_Brass", (0.76, 0.61, 0.35), rough=0.26, metallic=0.92)
    mat_shade = mat_smooth_linen(f"{name}_Shade", srgb=(0.91, 0.88, 0.82), rough=0.86)
    for part, r1, r2, h, z, mat in [
        ("Base", 0.14, 0.13, 0.022, 0.011, mat_brass),
        ("Pole", 0.011, 0.010, height - 0.24, (height - 0.24)/2 + 0.02, mat_brass),
        ("Shade", 0.19, 0.16, 0.27, height - 0.12, mat_shade),
    ]:
        me = bpy.data.meshes.new(f"{name}_{part}")
        ob = bpy.data.objects.new(me.name, me)
        link_to(ob)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=32, radius1=r1, radius2=r2, depth=h)
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = True
        me.materials.append(mat)
        ob.location = Vector((loc[0], loc[1], loc[2] + z))


SWAPPED_SLOTS = ("URUN_BASKI", "URUN_BASKI_110", "URUN_BASKI_252", "URUN_BASKI_520", "KUTU_ETIKET", "TEL_EKRAN")


def _strip_swapped_images_to_tiny_placeholders():
    """Replace images that project.json swaps via `images` with tiny 16x16 placeholders so .blend files
    stay ~0.4 MB each instead of duplicating 4-7 MB of JPEGs/PNGs already bundled in studio_render.tgz!"""
    for slot in SWAPPED_SLOTS:
        old = bpy.data.images.get(slot)
        if old is None:
            continue
        ph = bpy.data.images.new(f"__ph_{slot}", width=16, height=16)
        ph.generated_color = (0.5, 0.5, 0.5, 1.0)
        for mat in bpy.data.materials:
            if not mat.use_nodes or not mat.node_tree:
                continue
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image == old:
                    node.image = ph
        bpy.data.images.remove(old, do_unlink=True)
        ph.name = slot


def save_and_qa(scene_name: str, hide_for_b: list[str]):
    sc = bpy.context.scene
    # Render quick local QA thumbnails BEFORE stripping swapped images
    sc.render.resolution_x = 512
    sc.render.resolution_y = 512
    sc.cycles.samples = 14
    sc.cycles.use_denoising = True
    sc.render.film_transparent = False
    sc.render.image_settings.color_mode = "RGB"

    sc.render.filepath = str(QA_DIR / f"y_{scene_name}.png")
    bpy.ops.render.render(write_still=True)

    hidden = []
    for nm in hide_for_b:
        t = bpy.data.collections.get(nm) or bpy.data.objects.get(nm)
        if t is not None:
            t.hide_render = True
            hidden.append(t)
    sc.render.filepath = str(QA_DIR / f"b_{scene_name}.png")
    bpy.ops.render.render(write_still=True)
    for t in hidden:
        t.hide_render = False

    # Restore full-res defaults, strip duplicate swapped images, pack only cutmaps, and save Zstd-compressed .blend!
    sc.render.resolution_x = 1024
    sc.render.resolution_y = 1024
    sc.cycles.samples = 64
    _strip_swapped_images_to_tiny_placeholders()
    bpy.ops.file.pack_all()
    blend_path = SCENE_DIR / f"{scene_name}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path), compress=True)
    bak = blend_path.with_suffix(".blend1")
    if bak.exists():
        bak.unlink()
    print(f"[SAVED] {blend_path.name} ({blend_path.stat().st_size / 1024:.0f} KB)")


# ============================================================================
# ALL 14 BRAND-NEW SCENES — "HEIRLOOM ATELIER x EDITORIAL + PURE PRINTIFY"
# ============================================================================

def build_01_kapak_traverten_hero():
    """#1 Hero Cover (4:3 Safe) — Porous Ivory Travertine Table + 252pc Dog + Pure Printify Box + Grosgrain Ribbon."""
    reset_scene()
    urun = ensure_collection("URUN")
    kutu = ensure_collection("KUTU")
    setup_world(30.0, 0.07)

    # Real beveled travertine table with visible back edge + warm plaster wall behind (100% perspective anchor!)
    add_tabletop("TravertenMasa", 1.30, 0.86, 0.042, 0.0, mat_travertine("HeroTravertine"), loc_xy=(0.0, -0.02))
    add_box_mesh("ArkaDuvar", 2.8, 0.06, 1.8, loc=(0.0, 0.82, 0.45), bevel=0.0, mat=mat_plaster("HeroWall"))

    W, H, T = DIM_252
    board = build_board_m(W, H, T, REF_DIR / "baski_dog_252.jpg", REF_DIR / "cutmap_252.png", urun)
    board.location = Vector((-0.072, -0.025, 0.0))
    board.rotation_euler = Euler((0, 0, math.radians(1.5)))

    add_gift_box(loc=(0.205, 0.088, 0.0), yaw_deg=-13.0, label_path=REF_DIR / "etiket_dog_252.png",
                 kutu_col=kutu, size=0.172, height=0.044)
    add_grosgrain_ribbon("GrogrenKurdele", loc=(0.195, -0.088, 0.0), yaw_deg=18.0)

    add_left_daylight_rig(target=(0.02, 0.0, 0.0), key_energy=30.0, fill_energy=10.0)
    add_camera(loc=(0.02, -0.68, 0.61), target=(0.02, 0.01, 0.0), lens=55.0, fstop=7.1, focus_target=(-0.03, -0.02, 0.002))
    save_and_qa("01_kapak_traverten_hero", hide_for_b=["URUN", "KUTU"])


def build_02_mermer_yasanmis_an():
    """#2 Editorial Flat-Lay (Ordinary Habit inspired) — Carrara Marble + 252pc Couple (missing corner) + Iced Latte + Cake Plate."""
    reset_scene()
    urun = ensure_collection("URUN")
    setup_world(35.0, 0.07)

    add_tabletop("MermerMasa", 1.8, 1.8, 0.04, 0.0, mat_carrara_marble("Mermer02"))

    # True 3D 252pc mesh with clean 5-piece missing lower-right corner + 4 crisp detached pieces nearby!
    W, H, T = DIM_252
    missing = [(0, 17), (0, 16), (0, 15), (1, 17), (1, 16)]
    board, _, _ = build_3d_pieces_subset(
        18, 14, W, H, 0.0022, REF_DIR / "baski_couple_252.jpg", urun,
        col_range=range(18), row_range=range(14),
        kerf=0.00018, seed=21, name_prefix="MermerBoard", add_bevel=True,
        exclude_cells=missing, join_assembled=True
    )
    board.location = Vector((0.012, -0.015, 0.0))
    board.rotation_euler = Euler((0, 0, math.radians(-1.5)))

    loose, _, _ = build_3d_pieces_subset(
        18, 14, W, H, 0.0022, REF_DIR / "baski_couple_252.jpg", urun,
        col_range=range(15, 18), row_range=range(0, 2),
        kerf=0.00018, seed=21, name_prefix="MermerP"
    )
    targets = [(0.185, -0.175, 22), (0.232, -0.138, -34), (0.212, -0.092, 14), (0.132, -0.188, -18)]
    for key, ob in list(loose.items()):
        if key not in missing[:4]:
            bpy.data.objects.remove(ob, do_unlink=True)
    for key, (px, py, yaw) in zip(missing[:4], targets):
        ob = loose[key]
        ob.location = Vector((px, py, 0.0))
        ob.rotation_euler = Euler((0, 0, math.radians(yaw)))

    # Lived-in editorial marble props: fluted iced latte glass upper-left + ceramic dessert plate upper-right + napkin edge far-left
    add_fluted_glass("BuzluLatte", loc=(-0.195, 0.195, 0.0), radius=0.036, height=0.105)
    add_ceramic_dish("TatliTabagi", loc=(0.175, 0.205, 0.0), radius=0.088, height=0.018)
    add_linen_cloth("PeceteSol", 0.16, 0.34, loc=(-0.295, -0.06, 0.0), yaw_deg=4.0, amp=0.0025)

    add_left_daylight_rig(target=(0.0, 0.0, 0.0), key_energy=26.0, fill_energy=11.0, warm=(0.99, 0.98, 0.96))
    add_camera(loc=(0.0, 0.0, 0.96), target=(0.0, 0.0, 0.0), lens=55.0)
    save_and_qa("02_mermer_yasanmis_an", hide_for_b=["URUN"])


def build_03_ceviz_aksam_eller():
    """#3 Intimate Lifestyle (Ordinary Habit Bundle Up inspired) — Deep Dark Walnut + Cozy Hands Runway (Loose Pieces FAR LEFT!)."""
    reset_scene()
    urun = ensure_collection("URUN")
    setup_world(40.0, 0.07)

    # Dark walnut dining table with visible clean back edge + warm plaster wall behind -> ZERO perspective drift!
    add_tabletop("CevizMasa", 1.35, 0.80, 0.040, 0.0, mat_dark_walnut("Walnut03"), loc_xy=(0.0, -0.02))
    add_box_mesh("ArkaDuvar", 2.8, 0.06, 1.8, loc=(0.0, 0.88, 0.45), bevel=0.0, mat=mat_plaster("Wall03"))

    W, H, T = DIM_252
    missing = [(0, 17), (0, 16), (0, 15), (1, 17), (1, 16)]
    board, _, _ = build_3d_pieces_subset(
        18, 14, W, H, 0.0022, REF_DIR / "baski_couple_252.jpg", urun,
        col_range=range(18), row_range=range(14),
        kerf=0.00018, seed=33, name_prefix="CevizBoard", add_bevel=True,
        exclude_cells=missing, join_assembled=True
    )
    board.location = Vector((-0.025, -0.02, 0.0))
    board.rotation_euler = Euler((0, 0, math.radians(1.5)))

    # 3 crisp loose pieces strictly on FAR LEFT away from lower-right hands!
    loose, _, _ = build_3d_pieces_subset(
        18, 14, W, H, 0.0022, REF_DIR / "baski_couple_252.jpg", urun,
        col_range=range(15, 18), row_range=range(0, 2),
        kerf=0.00018, seed=33, name_prefix="CevizLoose"
    )
    for key, ob in list(loose.items()):
        if key not in missing[:3]:
            bpy.data.objects.remove(ob, do_unlink=True)
    for key, (px, py, yaw) in zip(missing[:3], [(-0.238, -0.025, 18), (-0.255, -0.082, -26), (-0.218, -0.125, 40)]):
        ob = loose[key]
        ob.location = Vector((px, py, 0.0))
        ob.rotation_euler = Euler((0, 0, math.radians(yaw)))

    # Cozy warm ceramic mugs upper-left + cookie dish upper-right (ENTIRE right/lower-right clear for knit hands!)
    add_stoneware_mug("Kupa1", loc=(-0.215, 0.195, 0.0), yaw_deg=-40.0)
    add_ceramic_dish("KurabiyeTabagi", loc=(0.205, 0.195, 0.0), radius=0.072, height=0.018)

    add_left_daylight_rig(target=(0.0, 0.0, 0.0), key_energy=32.0, fill_energy=10.0, warm=(1.0, 0.94, 0.85))
    add_camera(loc=(0.0, -0.58, 0.54), target=(0.0, 0.01, 0.0), lens=50.0, fstop=5.6, focus_target=(0.04, -0.06, 0.002))
    save_and_qa("03_ceviz_aksam_eller", hide_for_b=["URUN"])


def build_04_kutu_ustunde_capraz():
    """#4 Signature Brand Crop (Ordinary Habit inspired) — Printify Box resting diagonally ON TOP of the 252pc Puzzle on Carrara Marble!"""
    reset_scene()
    urun = ensure_collection("URUN")
    kutu = ensure_collection("KUTU")
    setup_world(32.0, 0.07)

    add_tabletop("MermerMasa", 1.8, 1.8, 0.04, 0.0, mat_carrara_marble("Mermer04"))

    W, H, T = DIM_252
    board = build_board_m(W, H, T, REF_DIR / "baski_dog_252.jpg", REF_DIR / "cutmap_252.png", urun)
    board.location = Vector((-0.025, -0.020, 0.0))
    board.rotation_euler = Euler((0, 0, math.radians(5.0)))

    # Real Printify white box sitting PHYSICALLY ON TOP of the puzzle's upper-right corner (z = T = 0.0020)!
    # Cycles raytraces the EXACT real contact shadow of the box directly onto the puzzle pieces!
    add_gift_box(loc=(0.115, 0.078, T), yaw_deg=-15.0, label_path=REF_DIR / "etiket_dog_252.png",
                 kutu_col=kutu, size=0.172, height=0.044)

    # Subtle espresso cup edge in far upper-left on marble for editorial rhythm
    add_stoneware_mug("Espresso", loc=(-0.225, 0.185, 0.0), yaw_deg=35.0, radius=0.036, height=0.072)

    add_left_daylight_rig(target=(0.02, 0.01, 0.01), key_energy=28.0, fill_energy=11.0, warm=(0.99, 0.97, 0.94))
    add_camera(loc=(0.015, -0.57, 0.46), target=(0.015, 0.015, 0.012), lens=56.0, fstop=6.3, focus_target=(0.04, 0.02, 0.02))
    save_and_qa("04_kutu_ustunde_capraz", hide_for_b=["URUN", "KUTU"])


def build_05_fotograftan_yapboza():
    """#5 Process / Transformation — Full-Frame Rumpled Ecru Linen + Locked Phone (HIDDEN in b_05!) + 252pc Dog."""
    reset_scene()
    urun = ensure_collection("URUN")
    tel = ensure_collection("TELEFON")
    setup_world(35.0, 0.07)

    # Full-frame rumpled linen tablecloth (no floating table edge for FLUX to warp!)
    add_tabletop("MasaAlt", 2.0, 2.0, 0.04, -0.002, mat_smooth_linen("AltKeten"))
    add_linen_cloth("KetenOrtu", 1.65, 1.65, loc=(0.0, 0.0, 0.0), yaw_deg=0.0, color=LINEN_ECRU, amp=0.0018)

    W, H, T = DIM_252
    board = build_board_m(W, H, T, REF_DIR / "baski_dog_252.jpg", REF_DIR / "cutmap_252.png", urun)
    board.location = Vector((0.056, -0.018, 0.0038))
    board.rotation_euler = Euler((0, 0, math.radians(-2.0)))

    # Smartphone lying flat on linen on left — ENTIRE TELEFON collection hidden in b_05 -> ZERO duplicate phone!
    add_smartphone(loc=(-0.215, 0.012, 0.0038), yaw_deg=8.0, screen_path=REF_DIR / "telefon_dog.png", tel_col=tel)

    add_left_daylight_rig(target=(0.0, 0.0, 0.0), key_energy=28.0, fill_energy=10.0)
    add_camera(loc=(0.0, -0.51, 0.74), target=(0.0, -0.01, 0.004), lens=55.0, fstop=6.3, focus_target=(0.0, 0.0, 0.005))
    save_and_qa("05_fotograftan_yapboza", hide_for_b=["URUN", "TELEFON"])


def build_06_kutu_acilis_dolu():
    """#6 Packaging Unboxing — Ivory Travertine + 100% Heaped-Full Open Printify Box + Lid + Grosgrain Bow & Card."""
    reset_scene()
    urun = ensure_collection("URUN")
    kutu = ensure_collection("KUTU")
    setup_world(34.0, 0.07)

    add_tabletop("TravertenMasa", 1.25, 0.84, 0.042, 0.0, mat_travertine("Trav06"), loc_xy=(0.0, -0.02))
    add_box_mesh("ArkaDuvar", 2.8, 0.06, 1.8, loc=(0.0, 0.85, 0.45), bevel=0.0, mat=mat_plaster("Wall06"))
    add_linen_cloth("SolKeten", 0.24, 0.72, loc=(-0.34, -0.02, 0.0), yaw_deg=2.0, amp=0.0018)

    add_open_gift_box_heaped(
        tray_loc=(-0.105, 0.018, 0.0), tray_yaw=6.0,
        lid_loc=(0.118, 0.062, 0.0), lid_yaw=-10.0,
        label_path=REF_DIR / "etiket_couple_252.png",
        art_path=REF_DIR / "baski_couple_252.jpg",
        kutu_col=kutu, urun_col=urun, size=0.174, height=0.042
    )

    # 4 crisp loose pieces spilled naturally in front of the open tray (2 face-up, 2 face-down!)
    W, H, _ = DIM_252
    spill, _, _ = build_3d_pieces_subset(
        18, 14, W, H, 0.0022, REF_DIR / "baski_couple_252.jpg", urun,
        col_range=range(6, 10), row_range=range(5, 6), seed=88, name_prefix="SpillP"
    )
    sp_coords = [(-0.145, -0.105, 16, False), (-0.088, -0.125, -28, True),
                 (-0.042, -0.102, 34, False), (-0.115, -0.155, -12, True)]
    for ob, (px, py, yaw, flip) in zip(spill.values(), sp_coords):
        ob.location = Vector((px, py, 0.0022 if flip else 0.0))
        ob.rotation_euler = Euler((math.pi if flip else 0.0, 0.0, math.radians(yaw)))

    # Pure minimalist gifting touches: grosgrain bow + blank cotton card over kraft envelope (zero overlap!)
    add_grosgrain_ribbon("GrogrenFiyonk", loc=(0.082, -0.048, 0.0), yaw_deg=24.0)
    add_box_mesh("KraftZarf", 0.132, 0.092, 0.0022, loc=(0.158, -0.148, 0.0012), rot=(0, 0, math.radians(10)),
                 bevel=0.0004, mat=mat_simple("KraftMat", (0.72, 0.59, 0.45), rough=0.90))
    add_box_mesh("HediyeKart", 0.120, 0.084, 0.0018, loc=(0.145, -0.155, 0.0032), rot=(0, 0, math.radians(4)),
                 bevel=0.0003, mat=mat_simple("KartMat", (0.95, 0.93, 0.89), rough=0.86))

    add_left_daylight_rig(target=(0.0, -0.01, 0.02), key_energy=30.0, fill_energy=10.0)
    add_camera(loc=(0.0, -0.50, 0.45), target=(0.0, -0.01, 0.015), lens=55.0, fstop=6.3, focus_target=(-0.02, 0.0, 0.02))
    save_and_qa("06_kutu_acilis_dolu", hide_for_b=["URUN", "KUTU"])


def build_07_deri_koltuk_yadigar():
    """#7 Heirloom Home Decor (Artifact Uprising inspired!) — Cognac Leather Armchair + Wool Plaid + Walnut Console + Silver Tray + Framed 252pc Cat + Cat Box!"""
    reset_scene()
    urun = ensure_collection("URUN")
    cerceve = ensure_collection("CERCEVE")
    kutu = ensure_collection("KUTU")
    setup_world(32.0, 0.08)

    # Warm cream limewash wall + dark walnut heirloom console
    add_box_mesh("Duvar", 3.8, 0.08, 2.4, loc=(0.0, 0.28, 0.80), bevel=0.0, mat=mat_plaster("Wall07"))
    add_box_mesh("KonsolUst", 1.56, 0.44, 0.038, loc=(0.08, 0.02, -0.019), bevel=0.004, mat=mat_dark_walnut("KonsolCeviz"))
    add_box_mesh("KonsolGovde", 1.50, 0.40, 0.58, loc=(0.08, 0.03, -0.328), bevel=0.006, mat=mat_dark_walnut("KonsolGovdeCeviz"))

    # Cognac saddle-leather armchair visibly entering warm left foreground!
    add_cognac_armchair(loc=(-0.64, -0.22, -0.50), yaw_deg=32.0)

    # Draped wool throw on left console corner + brushed silver tray cleanly visible
    add_linen_cloth("YunEkose", 0.28, 0.40, loc=(-0.38, -0.01, 0.0), yaw_deg=-4.0, color=(0.74, 0.69, 0.62), amp=0.004)
    add_silver_tray("GumusTepsi", loc=(-0.36, -0.02, 0.003), radius=0.086)

    # Stacked neutral linen art books on right holding the standing Printify Cat Box!
    add_hardcover_book("KitapAlt", 0.23, 0.175, 0.024, loc=(0.315, -0.02, 0.0), yaw_deg=-6.0, cover_color=(0.82, 0.78, 0.72))
    add_hardcover_book("KitapUst", 0.21, 0.160, 0.021, loc=(0.310, -0.02, 0.024), yaw_deg=-10.0, cover_color=(0.70, 0.64, 0.56))

    # Walnut-framed 252pc Cat leaning naturally on console (center)
    W, H, _ = DIM_252
    frame_w = 0.022
    lean = math.radians(-6.0)
    z_center = (H / 2.0 + frame_w) * math.cos(abs(lean))
    add_framed_puzzle(W, H, REF_DIR / "baski_cat_252.jpg", REF_DIR / "cutmap_252.png", urun, cerceve,
                      frame_w=frame_w, frame_d=0.024, loc=(-0.035, 0.08, z_center), rot=(lean, 0.0, math.radians(3.0)))

    # Matching Printify Cat box standing upright angled on the stacked books right beside the frame!
    add_gift_box(loc=(0.310, -0.01, 0.045), yaw_deg=-22.0, label_path=REF_DIR / "etiket_cat_252.png",
                 kutu_col=kutu, size=0.172, height=0.044, stand_upright=True)

    add_left_daylight_rig(target=(-0.02, 0.05, 0.14), scale=1.4, key_energy=52.0, fill_energy=16.0)
    add_camera(loc=(-0.03, -1.26, 0.16), target=(-0.03, 0.05, 0.125), lens=45.0, fstop=5.6, focus_target=(0.0, 0.06, 0.14))
    save_and_qa("07_deri_koltuk_yadigar", hide_for_b=["URUN", "CERCEVE", "KUTU"])


def build_08_makro_2mm_kalite():
    """#8 Macro Quality Proof — Carrara Marble + f/16 Razor-Sharp Golden Retriever Face + 2.2mm Chipboard Edge + 2 Crisp Detached Pieces."""
    reset_scene()
    urun = ensure_collection("URUN")
    setup_world(35.0, 0.07)

    add_tabletop("MermerMasa", 1.4, 1.4, 0.04, 0.0, mat_carrara_marble("Mermer08"))
    add_box_mesh("ArkaDuvar", 2.8, 0.06, 1.8, loc=(0.0, 0.72, 0.45), bevel=0.0, mat=mat_plaster("Wall08"))

    W, H, _ = DIM_252
    thick = 0.0024
    # Golden Retriever nose, tongue & smiling eyes + exposed front 2.2mm bevel edge!
    pieces, cw, ch = build_3d_pieces_subset(
        18, 14, W, H, thick, REF_DIR / "baski_dog_252.jpg", urun,
        col_range=range(5, 13), row_range=range(6, 12),
        kerf=0.00018, seed=19, name_prefix="MakroP", add_bevel=True
    )
    p1 = pieces.pop((6, 9))
    p2 = pieces.pop((6, 10))
    p3 = pieces.pop((6, 11))
    p4 = pieces.pop((6, 12))
    bpy.data.objects.remove(p3, do_unlink=True)
    bpy.data.objects.remove(p4, do_unlink=True)

    # Shift board slightly forward so dog's smiling face fills upper-mid frame & 2.2mm edge sits right in the sweet spot!
    for ob in pieces.values():
        ob.location.y -= 0.025

    p1.location = Vector((-0.015, -0.066, 0.0))
    p1.rotation_euler = Euler((0, 0, math.radians(-14.0)))
    p2.location = Vector((0.036, -0.062, 0.0))
    p2.rotation_euler = Euler((0, 0, math.radians(22.0)))

    add_stoneware_mug("ArkaKupa", loc=(0.045, 0.21, 0.0), yaw_deg=-15.0)

    add_left_daylight_rig(target=(0.005, -0.02, 0.002), scale=0.68, key_energy=22.0, fill_energy=8.0)
    # f/16 keeps BOTH dog face + 2.2mm bevel edge + both detached foreground pieces tack-sharp!
    add_camera(loc=(0.006, -0.255, 0.112), target=(0.006, -0.008, 0.002),
               lens=80.0, fstop=16.0, focus_target=(0.006, -0.030, 0.002))
    save_and_qa("08_makro_2mm_kalite", hide_for_b=["URUN"])


def build_09_arka_yuz_karton():
    """#9 Material Honesty — Deep Dark Walnut Overhead (High Contrast for Light-Grey Chipboard Backs!) + 110pc Cat."""
    reset_scene()
    urun = ensure_collection("URUN")
    setup_world(32.0, 0.07)

    add_tabletop("CevizMasa", 1.8, 1.8, 0.04, 0.0, mat_dark_walnut("Walnut09"))
    add_linen_cloth("SolPecete", 0.16, 0.42, loc=(-0.315, -0.02, 0.0), yaw_deg=1.5, amp=0.0018)

    W, H, T = DIM_110
    board = build_board_m(W, H, T, REF_DIR / "baski_cat_110.jpg", REF_DIR / "cutmap_110.png", urun)
    board.location = Vector((-0.075, 0.036, 0.0))
    board.rotation_euler = Euler((0, 0, math.radians(1.5)))

    # 6 crisp face-down grey chipboard pieces + 2 face-up pieces on rich dark walnut (SUPER high contrast!)
    pieces, _, _ = build_3d_pieces_subset(
        11, 10, W, H, 0.0024, REF_DIR / "baski_cat_110.jpg", urun,
        col_range=range(3, 7), row_range=range(4, 6), seed=61, name_prefix="ArkaP", add_bevel=True
    )
    layout = [
        (0.118,  0.070,  14, True),
        (0.185,  0.038, -24, True),
        (0.112,  0.002,  38, True),
        (0.180, -0.036, -15, True),
        (0.122, -0.068,  28, True),
        (0.192, -0.098, -32, True),
        (0.088, -0.122,  12, False),
        (0.148, -0.132, -20, False),
    ]
    for ob, (px, py, yaw, flip) in zip(pieces.values(), layout):
        ob.location = Vector((px, py, 0.0024 if flip else 0.0))
        ob.rotation_euler = Euler((math.pi if flip else 0.0, 0.0, math.radians(yaw)))

    # Espresso cup & saucer upper-right (no sterile empty bowl!)
    add_ceramic_dish("FincanTabak", loc=(0.188, 0.188, 0.0), radius=0.056, height=0.012)
    add_stoneware_mug("Espresso", loc=(0.188, 0.188, 0.005), yaw_deg=-130.0, radius=0.036, height=0.068)

    add_left_daylight_rig(target=(0.0, 0.0, 0.0), key_energy=32.0, fill_energy=11.0)
    add_camera(loc=(0.0, 0.0, 0.94), target=(0.0, 0.0, 0.0), lens=62.0)
    save_and_qa("09_arka_yuz_karton", hide_for_b=["URUN"])


def build_10_traverten_salon_520():
    """#10 Living Room Scale (Papier inspired!) — Round Ivory Travertine Coffee Table + Terracotta Woven Rug + Soft Linen Sofa + 520pc Couple."""
    reset_scene()
    urun = ensure_collection("URUN")
    setup_world(34.0, 0.08)

    # Oak floor + terracotta woven rug + sculptural round travertine coffee table + organic plush sofa!
    add_box_mesh("Zemin", 4.5, 4.5, 0.04, loc=(0, 0.3, -0.02), bevel=0.0, mat=mat_dark_walnut("FloorWalnut"))
    add_box_mesh("Kilim", 2.30, 1.85, 0.010, loc=(0.0, 0.15, 0.005), bevel=0.002,
                 mat=mat_smooth_linen("TerraKilim", srgb=TERRA_RUG, rough=0.96, bump_str=0.07))
    add_box_mesh("ArkaDuvar", 4.5, 0.08, 2.6, loc=(0, 1.85, 1.2), bevel=0.0, mat=mat_plaster("Wall10"))

    add_organic_sofa(loc=(0.0, 1.18, 0.0), width=2.15, depth=0.88, seat_h=0.42, back_h=0.84)
    add_round_travertine_table("TravertenSehpa", loc=(0.0, 0.02, 0.0), radius=0.56, height=0.38, slab_t=0.042)

    # 520pc Sunset Couple resting squarely on the round travertine tabletop (z = 0.38, zero book touch!)
    W, H, T = DIM_520
    board = build_board_m(W, H, T, REF_DIR / "baski_couple_520.jpg", REF_DIR / "cutmap_520.png", urun)
    board.location = Vector((-0.015, -0.055, 0.38))
    board.rotation_euler = Euler((0, 0, math.radians(1.5)))

    # Editorial props on round travertine: stacked books back-left + fluted mug & bud vase on right
    add_hardcover_book("Kitap1", 0.18, 0.135, 0.022, loc=(-0.385, 0.225, 0.38), yaw_deg=22.0, cover_color=(0.82, 0.78, 0.72))
    add_hardcover_book("Kitap2", 0.165, 0.125, 0.018, loc=(-0.380, 0.230, 0.402), yaw_deg=28.0, cover_color=(0.68, 0.62, 0.54))
    add_stoneware_mug("SalonKupa", loc=(0.355, -0.04, 0.38), yaw_deg=-115.0)
    add_bud_vase("SeramikVazo", loc=(0.295, 0.195, 0.38), height=0.14, max_r=0.042)

    add_left_daylight_rig(target=(0.0, 0.10, 0.38), scale=1.5, key_energy=60.0, fill_energy=20.0)
    add_camera(loc=(0.0, -1.00, 1.09), target=(0.0, 0.03, 0.38), lens=45.0, fstop=4.0, focus_target=(-0.01, -0.02, 0.382))
    save_and_qa("10_traverten_salon_520", hide_for_b=["URUN"])


def build_11_cift_paylasim_ceviz():
    """#11 Togetherness — Wide Dark Walnut Dining Table (w/ Real Back Edge + Window Frame!) + 520pc Couple + Roomy Hands Margin + Strictly 2 Mugs."""
    reset_scene()
    urun = ensure_collection("URUN")
    setup_world(36.0, 0.07)

    # Real dark walnut table with visible back edge + left window architecture -> ZERO perspective drift!
    add_tabletop("CevizMasa", 1.52, 0.96, 0.042, 0.0, mat_dark_walnut("Walnut11"), loc_xy=(0.0, 0.02))
    add_box_mesh("ArkaDuvar", 3.4, 0.08, 2.2, loc=(0.0, 1.15, 0.60), bevel=0.0, mat=mat_plaster("Wall11"))

    # Shift 520pc slightly up so bottom woman's hands rest comfortably ON the walnut table below the puzzle!
    W, H, T = DIM_520
    board = build_board_m(W, H, T, REF_DIR / "baski_couple_520.jpg", REF_DIR / "cutmap_520.png", urun)
    board.location = Vector((0.0, 0.038, 0.0))
    board.rotation_euler = Euler((0, 0, math.radians(-0.8)))

    # Strictly TWO mugs total (one upper-right near man, one lower-left near woman), ZERO crumb-sized loose pieces!
    add_stoneware_mug("KupaUstSag", loc=(0.315, 0.255, 0.0), yaw_deg=-130.0)
    add_stoneware_mug("KupaAltSol", loc=(-0.315, -0.215, 0.0), yaw_deg=30.0)

    add_left_daylight_rig(target=(0.0, 0.04, 0.0), scale=1.25, key_energy=44.0, fill_energy=14.0, warm=(1.0, 0.95, 0.87))
    add_camera(loc=(0.0, -0.84, 0.92), target=(0.0, 0.02, 0.0), lens=48.0, fstop=5.6, focus_target=(0.0, 0.02, 0.002))
    save_and_qa("11_cift_paylasim_ceviz", hide_for_b=["URUN"])


def build_12_duvar_tablo_520():
    """#12 Large Wall Art Scale — Limewash Plaster Wall + Plush Subdivided Linen Sofa + Brass Floor Lamp + Walnut Framed 520pc Dog."""
    reset_scene()
    urun = ensure_collection("URUN")
    cerceve = ensure_collection("CERCEVE")
    setup_world(32.0, 0.09)

    add_box_mesh("Duvar", 4.6, 0.08, 3.0, loc=(0, 0.04, 1.5), bevel=0.0, mat=mat_plaster("Wall12"))
    add_box_mesh("Zemin", 4.6, 3.4, 0.04, loc=(0, -1.5, -0.02), bevel=0.0, mat=mat_dark_walnut("Floor12"))

    add_organic_sofa(loc=(0.0, -0.46, 0.0), width=2.05, depth=0.86, seat_h=0.42, back_h=0.82)
    add_floor_lamp("Lambader", loc=(-0.82, -0.36, 0.0), height=1.54)

    W, H, _ = DIM_520
    add_framed_puzzle(W, H, REF_DIR / "baski_dog_520.jpg", REF_DIR / "cutmap_520.png", urun, cerceve,
                      frame_w=0.024, frame_d=0.028, loc=(0.0, 0.0, 1.38))

    add_left_daylight_rig(target=(0.0, -0.15, 1.18), scale=1.9, key_energy=90.0, fill_energy=32.0)
    add_camera(loc=(0.0, -2.35, 1.18), target=(0.0, 0.0, 1.16), lens=45.0, fstop=5.6, focus_target=(0.0, 0.0, 1.38))
    save_and_qa("12_duvar_tablo_520", hide_for_b=["URUN", "CERCEVE"])


def build_13_uc_boyut_studyo():
    """#13 True-to-Scale 3-Size Comparison — Signature Warm Limestone Studio (#EFECE6) + Wide Anti-Bleed Spacing + Mug Scale Anchor."""
    reset_scene()
    urun = ensure_collection("URUN")
    setup_world(30.0, 0.07)

    add_tabletop("StudyoZemin", 2.8, 2.8, 0.04, 0.0, mat_limestone_sweep("Limestone13"))

    # Generous 12.5 cm vertical gap between 110pc and 252pc -> ZERO ghost-bridge outpainting!
    b110 = build_board_m(*DIM_110, REF_DIR / "baski_cat_110.jpg", REF_DIR / "cutmap_110.png",
                         urun, name="Puzzle_110", img_slot="URUN_BASKI_110")
    b110.location = Vector((-0.315, 0.215, 0.0))

    b252 = build_board_m(*DIM_252, REF_DIR / "baski_couple_252.jpg", REF_DIR / "cutmap_252.png",
                         urun, name="Puzzle_252", img_slot="URUN_BASKI_252")
    b252.location = Vector((-0.270, -0.145, 0.0))

    b520 = build_board_m(*DIM_520, REF_DIR / "baski_dog_520.jpg", REF_DIR / "cutmap_520.png",
                         urun, name="Puzzle_520", img_slot="URUN_BASKI_520")
    b520.location = Vector((0.215, 0.015, 0.0))

    # Standard coffee mug cleanly centered in upper-left gap as real-world human scale anchor
    add_stoneware_mug("OlcekKupa", loc=(-0.105, 0.220, 0.0), yaw_deg=-40.0)

    add_left_daylight_rig(target=(0.0, 0.0, 0.0), scale=1.6, key_energy=54.0, fill_energy=22.0, warm=(0.99, 0.98, 0.96))
    # Exact straight-down overhead (same XY for loc & target -> rotation_euler=(0,0,0), right-side-up!)
    add_camera(loc=(0.0, -0.02, 1.56), target=(0.0, -0.02, 0.0), lens=48.0)
    save_and_qa("13_uc_boyut_studyo", hide_for_b=["URUN"])


def build_14_hediye_minimal_studyo():
    """#14 Pure Minimalist Gift Catalog — Signature Warm Limestone Sweep (#EFECE6) + Generous Centered Margin (ZERO Edge Clipping!) + Printify Box + Grosgrain Bow & Card."""
    reset_scene()
    urun = ensure_collection("URUN")
    kutu = ensure_collection("KUTU")
    setup_world(28.0, 0.07)

    # Seamless curved warm limestone studio sweep
    me = bpy.data.meshes.new("StudyoSweep")
    ob = bpy.data.objects.new("StudyoSweep", me)
    link_to(ob)
    bm = bmesh.new()
    prof = [(-0.85, 0.0), (0.30, 0.0)]
    r_c = 0.45
    for k in range(1, 17):
        th = (math.pi / 2.0) * (k / 16.0)
        prof.append((0.30 + r_c * math.sin(th), r_c * (1.0 - math.cos(th))))
    prof.append((0.30 + r_c, r_c + 1.10))
    rows = [[bm.verts.new((-1.5, y, z)), bm.verts.new((1.5, y, z))] for (y, z) in prof]
    for a, b in zip(rows, rows[1:]):
        bm.faces.new((a[0], a[1], b[1], b[0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat_limestone_sweep("Limestone14"))

    # Puzzle cleanly inside frame with generous left margin (ZERO border clipping -> kills wavy outpainting!)
    W, H, T = DIM_252
    board = build_board_m(W, H, T, REF_DIR / "baski_dog_252.jpg", REF_DIR / "cutmap_252.png", urun)
    board.location = Vector((-0.095, -0.025, 0.0))
    board.rotation_euler = Euler((0, 0, math.radians(1.5)))

    add_gift_box(loc=(0.205, 0.088, 0.0), yaw_deg=-13.0, label_path=REF_DIR / "etiket_dog_252.png",
                 kutu_col=kutu, size=0.172, height=0.044)
    add_grosgrain_ribbon("StudyoKurdele", loc=(0.155, -0.048, 0.0), yaw_deg=22.0)
    add_box_mesh("KraftZarf14", 0.128, 0.088, 0.0022, loc=(0.228, -0.148, 0.0012), rot=(0, 0, math.radians(9)),
                 bevel=0.0004, mat=mat_simple("Kraft14", (0.72, 0.59, 0.45), rough=0.90))
    add_box_mesh("HediyeKart14", 0.116, 0.080, 0.0018, loc=(0.215, -0.156, 0.0032), rot=(0, 0, math.radians(3)),
                 bevel=0.0003, mat=mat_simple("Kart14", (0.95, 0.93, 0.89), rough=0.86))

    add_left_daylight_rig(target=(0.03, 0.0, 0.01), scale=1.15, key_energy=34.0, fill_energy=15.0, warm=(0.99, 0.98, 0.96))
    add_camera(loc=(0.03, -0.82, 0.62), target=(0.03, 0.0, 0.01), lens=56.0, fstop=7.1, focus_target=(0.0, -0.01, 0.005))
    save_and_qa("14_hediye_minimal_studyo", hide_for_b=["URUN", "KUTU"])


ALL_BUILDERS = [
    build_01_kapak_traverten_hero,
    build_02_mermer_yasanmis_an,
    build_03_ceviz_aksam_eller,
    build_04_kutu_ustunde_capraz,
    build_05_fotograftan_yapboza,
    build_06_kutu_acilis_dolu,
    build_07_deri_koltuk_yadigar,
    build_08_makro_2mm_kalite,
    build_09_arka_yuz_karton,
    build_10_traverten_salon_520,
    build_11_cift_paylasim_ceviz,
    build_12_duvar_tablo_520,
    build_13_uc_boyut_studyo,
    build_14_hediye_minimal_studyo,
]


if __name__ == "__main__":
    import sys
    only = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else set()
    for fn in ALL_BUILDERS:
        if only and not any(k in fn.__name__ for k in only):
            continue
        print(f"=== Building {fn.__name__} ===")
        fn()
    print("=== ALL REQUESTED BRAND SCENES BUILT & QA RENDERED ===")
