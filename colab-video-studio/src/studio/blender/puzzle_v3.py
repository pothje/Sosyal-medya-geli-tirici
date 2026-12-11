"""Blender 5.3+ (headless): V3 3D Puzzle, Eska Mavi-Gri Karton, 16-bit SDF ve Printify A5 Kutu Sahne Motoru.

Bu dosya Blender'in kendi Python'unda calisir (stdlib + bpy + bmesh + mathutils + numpy);
`studio` paketini, `scipy`'yi veya `PIL`'i ICE AKTARMAZ — sifir dis bagimlilik, %100 tasinabilir.

Master Rehber V3 Standartlari:
  - Gercek Printify BP 1149 / 1155 / 532 ve PrintKK fiziksel metre olculeri, kesin 2.0 mm (ahsap 4.0 mm) kalinlik.
  - Organik serit-kesim C1 kubik Bezier bicak + 4-komsulu bagli bilesen ile `assert n_pieces == cols * rows`.
  - Saf NumPy exact 2D EDT -> 16-bit Tangent-Space SDF Normal + Kilcal AO + Parca Basi Mikro-Egim & Roughness.
  - 6-halkali Eska mavi-gri mukavva + beyaz kuse kagit seridi sandvic kenar + dis kenarda 3D V-centikler + duz gri arka yuz.
  - Sifir-bosluklu 4x3 Makro (`mathutils.geometry.tessellate_polygon`, 0.22 mm yarik, +10.5 mm havada eslesen parca, 22 mm ters Eska parca).
  - Gercek Printify A5 kutu (19.5 x 13.6 x 4.0 cm, mat beyaz dis / sicak kraft ic) + %50 x %54 `KUTU_ETIKET` (+0.35 mm).
  - 10 Heirloom Atelier PBR malzemesi (Wave dokusu YASAK!), tek-yonlu sol pencere isik rigi, AgX + lin4(), METAL/OPTIX/CUDA.
"""
import argparse
import json
import math
import os
import random
import struct
import sys
import tempfile
import zlib

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon


# ---------------------------------------------------------------------------
# 1. Renk & Yardimcilar (Exact sRGB -> Lineer + Blender 5.x guvenli girdi)
# ---------------------------------------------------------------------------
def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def lin4(rgb, a=1.0):
    return (srgb_to_linear(rgb[0]), srgb_to_linear(rgb[1]), srgb_to_linear(rgb[2]), a)


def _set(node, name, val):
    inp = node.inputs.get(name)
    if inp is not None:
        inp.default_value = val


def _principled(mat):
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")


def _new_mix_color(nt, blend_type="MIX", factor=0.5):
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = blend_type
    mix.clamp_factor = True
    mix.inputs["Factor"].default_value = factor
    return mix


def _link_look_at(obj, target):
    d = Vector(target) - obj.location
    if abs(d.normalized().z) > 0.996:
        # 90° tam tepeden gorunumde kameranin yukari ekseni kesin +Y (kedi dikey durur, yana yatmaz!)
        obj.rotation_euler = (0.0, 0.0, 0.0) if d.z < 0 else (math.pi, 0.0, 0.0)
    else:
        obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def _write_png(path, arr, bit_depth=8, color_type=0):
    """Saf Python (struct + zlib) 8-bit veya 16-bit PNG yazici (Sub filtreli yuksek sikistirma, PIL yok)."""
    h, w = arr.shape[:2]
    if bit_depth == 16:
        raw_rows = arr.astype(">u2", copy=False)
        bpp = (raw_rows.shape[2] if raw_rows.ndim == 3 else 1) * 2
    else:
        raw_rows = arr.astype(np.uint8, copy=False)
        bpp = raw_rows.shape[2] if raw_rows.ndim == 3 else 1
    row_bytes = raw_rows.reshape(h, -1).view(np.uint8)
    # PNG Filter 1 (Sub): 16-bit duz parca merkezlerinde %85+ boyut tasarrufu saglar (kayipsiz!)
    sub = np.empty_like(row_bytes)
    sub[:, :bpp] = row_bytes[:, :bpp]
    sub[:, bpp:] = (row_bytes[:, bpp:].astype(np.int16) - row_bytes[:, :-bpp].astype(np.int16)) & 0xFF
    flat = np.empty((h, row_bytes.shape[1] + 1), dtype=np.uint8)
    flat[:, 0] = 1
    flat[:, 1:] = sub
    comp = zlib.compress(flat.tobytes(), level=6)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, bit_depth, color_type, 0, 0, 0)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", comp))
        f.write(chunk(b"IEND", b""))


# ---------------------------------------------------------------------------
# 2. Organik Serit-Kesim C1 Kubik Bezier Bicak (Bolum 2.1)
# ---------------------------------------------------------------------------
def _eval_cubic(p0, p1, p2, p3, n):
    t = np.linspace(0.0, 1.0, n, endpoint=False)
    mt = 1.0 - t
    x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
    y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
    return list(zip(x.tolist(), y.tolist()))


def _c1_tab_local(rng, sign):
    """4-segmentli kesin C1 surekli (collinear tegetli) kubik Bezier kulakcik egrisi (0..1 -> lokal u, v)."""
    t_mid = rng.uniform(0.455, 0.545)
    lean = rng.uniform(-0.058, 0.058)
    crown_slope = rng.uniform(-0.08, 0.08)
    neck_half = rng.uniform(0.092, 0.115)
    neck_y = rng.uniform(0.048, 0.072)
    head_half = rng.uniform(0.155, 0.190)
    depth = rng.uniform(0.205, 0.240)
    sh_dip_l = rng.uniform(-0.032, 0.024)
    sh_dip_r = rng.uniform(-0.032, 0.024)

    # Ana dugumler: A=(0,0) -> B(sol boyun) -> C(tepe) -> D(sag boyun) -> E=(1,0)
    bx, by = t_mid - neck_half, neck_y
    dx, dy = t_mid + neck_half, neck_y
    cx, cy = t_mid + lean, depth

    # B noktasinda kesin collinear C1 teget (disa egimli boyun)
    tb = (-0.048, 0.068)
    # C noktasinda kesin collinear C1 teget (yumusak kubbe tepe + hafif crown_slope)
    tc_w = head_half * 0.92
    tc = (tc_w, crown_slope * tc_w)
    # D noktasinda kesin collinear C1 teget (iceri donen sag boyun)
    td = (-0.048, -0.068)

    # Segment 1: A -> B (hafif kavisli omuz)
    s1 = ((0.0, 0.0), (bx * 0.55, sh_dip_l), (bx - tb[0], by - tb[1]), (bx, by))
    # Segment 2: B -> C (sol lob bas)
    s2 = ((bx, by), (bx + tb[0] * 1.15, by + tb[1] * 1.15), (cx - tc[0], cy - tc[1]), (cx, cy))
    # Segment 3: C -> D (sag lob bas)
    s3 = ((cx, cy), (cx + tc[0], cy + tc[1]), (dx - td[0] * 1.15, dy - td[1] * 1.15), (dx, dy))
    # Segment 4: D -> E (sag omuz)
    s4 = ((dx, dy), (dx + td[0], dy + td[1]), (1.0 - (1.0 - dx) * 0.55, sh_dip_r), (1.0, 0.0))

    pts = []
    for seg in (s1, s2, s3, s4):
        pts.extend(_eval_cubic(*seg, 12))
    pts.append((1.0, 0.0))
    return [(u, v * sign) for u, v in pts]


def _map_edge(a, b, local_pts):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    L = math.hypot(dx, dy)
    if L < 1e-12:
        return [a]
    nx, ny = -dy / L, dx / L
    return [(ax + dx * u + nx * v * L, ay + dy * u + ny * v * L) for u, v in local_pts]


def generate_ribbon_grid(width, height, cols, rows, seed=7, organic=True):
    """Organik serit-kesim kose izgarasi + paylasimli ic kenar egrileri uretir."""
    rng = random.Random(seed)
    dx, dy = width / cols, height / rows

    # Kose izgarasi (r=0..rows, c=0..cols)
    verts = [[None] * (cols + 1) for _ in range(rows + 1)]
    phase_x = rng.uniform(0.0, math.tau)
    phase_y = rng.uniform(0.0, math.tau)
    for r in range(rows + 1):
        for c in range(cols + 1):
            x = c * dx
            y = r * dy
            if organic and 0 < c < cols and 0 < r < rows:
                wave_x = 0.042 * dx * math.sin(math.pi * r / max(1, rows) * 1.5 + phase_x)
                wave_y = 0.042 * dy * math.sin(math.pi * c / max(1, cols) * 1.5 + phase_y)
                x += wave_x + rng.uniform(-0.068, 0.068) * dx
                y += wave_y + rng.uniform(-0.068, 0.068) * dy
            elif organic and 0 < c < cols:
                x += rng.uniform(-0.025, 0.025) * dx
            elif organic and 0 < r < rows:
                y += rng.uniform(-0.025, 0.025) * dy
            verts[r][c] = (x, y)

    # Yatay ic kenarlar: h_edges[r][c] (r=1..rows-1, c=0..cols-1) -> soldan saga
    h_edges = {}
    for r in range(1, rows):
        for c in range(cols):
            sign = rng.choice((-1, 1))
            h_edges[(r, c)] = _map_edge(verts[r][c], verts[r][c + 1], _c1_tab_local(rng, sign))

    # Dikey ic kenarlar: v_edges[r][c] (r=0..rows-1, c=1..cols-1) -> alttan uste
    v_edges = {}
    for r in range(rows):
        for c in range(1, cols):
            sign = rng.choice((-1, 1))
            v_edges[(r, c)] = _map_edge(verts[r][c], verts[r + 1][c], _c1_tab_local(rng, sign))

    return verts, h_edges, v_edges


# ---------------------------------------------------------------------------
# 3. Saf NumPy Exact 2D EDT + 4-Komsulu Parca Kilidi + 16-bit SDF Haritalari
# ---------------------------------------------------------------------------
def _rasterize_cut_mask(width_m, height_m, h_edges, v_edges, res_w, res_h):
    """1 px kesim merkez cizgisini (True = parca ici, False = kesim cizgisi) rasterler."""
    mask = np.ones((res_h, res_w), dtype=bool)
    sx = (res_w - 1) / width_m
    sy = (res_h - 1) / height_m

    def draw_poly(pts):
        arr = np.asarray(pts, dtype=np.float64)
        px = arr[:, 0] * sx
        py = arr[:, 1] * sy
        for i in range(len(pts) - 1):
            x0, y0 = px[i], py[i]
            x1, y1 = px[i + 1], py[i + 1]
            steps = max(2, int(math.ceil(max(abs(x1 - x0), abs(y1 - y0)) * 1.5)) + 1)
            xs = np.clip(np.rint(np.linspace(x0, x1, steps)).astype(np.int32), 0, res_w - 1)
            ys = np.clip(np.rint(np.linspace(y0, y1, steps)).astype(np.int32), 0, res_h - 1)
            mask[ys, xs] = False

    for pts in h_edges.values():
        draw_poly(pts)
    for pts in v_edges.values():
        draw_poly(pts)
    # Dis siniri da 1 px kapat
    mask[0, :] = False
    mask[-1, :] = False
    mask[:, 0] = False
    mask[:, -1] = False
    return mask


def _connected_components_4(fg):
    """Saf Python/NumPy scanline 4-komsulu bagli bilesen: (n_pieces, label_map)."""
    h, w = fg.shape
    parent = [0]
    row_runs = []

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    prev = []
    for y in range(h):
        row = fg[y]
        # Baslangic/bitis gecislerini vektorize bul
        padded = np.empty(w + 2, dtype=np.uint8)
        padded[0] = 0
        padded[1:-1] = row
        padded[-1] = 0
        diff = np.diff(padded.view(np.int8))
        starts = np.flatnonzero(diff == 1).tolist()
        ends = np.flatnonzero(diff == -1).tolist()
        cur = []
        pi = 0
        plen = len(prev)
        for s, e in zip(starts, ends):
            lbl = len(parent)
            parent.append(lbl)
            while pi < plen and prev[pi][1] <= s:
                pi += 1
            pj = pi
            while pj < plen and prev[pj][0] < e:
                union(lbl, prev[pj][2])
                pj += 1
            cur.append((s, e, find(lbl)))
        row_runs.append(cur)
        prev = cur

    # Kucuk 1-2 px kose kiyintilarini filtrele (yalniz gercek parca alanlarini say)
    root_area = {}
    for runs in row_runs:
        for s, e, lbl in runs:
            r = find(lbl)
            root_area[r] = root_area.get(r, 0) + (e - s)

    min_area = max(16, (h * w) // 80000)
    real_roots = [r for r, a in root_area.items() if a >= min_area]
    remap = {r: idx + 1 for idx, r in enumerate(sorted(real_roots))}

    labels = np.zeros((h, w), dtype=np.int32)
    for y, runs in enumerate(row_runs):
        for s, e, lbl in runs:
            rid = remap.get(find(lbl), 0)
            if rid:
                labels[y, s:e] = rid
    return len(real_roots), labels


def _exact_bounded_edt_2d(fg, max_radius_px):
    """Saf vektorize NumPy Exact 2D Euclidean Distance Transform (R <= max_radius_px icin %100 kesin).

    d^2 = dx^2 + dy^2 <= R^2 -> |dx| <= R ve |dy| <= R oldugundan iki 1D exact gecis
    scipy.ndimage.distance_transform_edt ile tam matematiksel esdeger sonuc verir.
    """
    R = max(2, int(math.ceil(max_radius_px)))
    inf = float((R + 2) ** 2 * 4)
    g = np.where(fg, inf, 0.0).astype(np.float32)

    # 1. Gecis (Dikey exact)
    v = g.copy()
    for k in range(1, R + 1):
        k2 = np.float32(k * k)
        np.minimum(v[k:, :], g[:-k, :] + k2, out=v[k:, :])
        np.minimum(v[:-k, :], g[k:, :] + k2, out=v[:-k, :])

    # 2. Gecis (Yatay exact)
    d2 = v.copy()
    for k in range(1, R + 1):
        k2 = np.float32(k * k)
        np.minimum(d2[:, k:], v[:, :-k] + k2, out=d2[:, k:])
        np.minimum(d2[:, :-k], v[:, k:] + k2, out=d2[:, :-k])

    return np.sqrt(np.minimum(d2, np.float32(R * R)))


def _gaussian_blur_sep(img, sigma):
    """Vektorize ayrik 1D Gauss yumusatma (saf NumPy)."""
    if sigma < 0.25:
        return img
    rad = max(1, int(math.ceil(sigma * 3.0)))
    x = np.arange(-rad, rad + 1, dtype=np.float32)
    ker = np.exp(-0.5 * (x / sigma) ** 2)
    ker /= ker.sum()

    # Yatay
    pad_x = np.pad(img, ((0, 0), (rad, rad)), mode="edge")
    tmp = np.zeros_like(img, dtype=np.float32)
    for i, w in enumerate(ker):
        tmp += w * pad_x[:, i:i + img.shape[1]]

    # Dikey
    pad_y = np.pad(tmp, ((rad, rad), (0, 0)), mode="edge")
    out = np.zeros_like(img, dtype=np.float32)
    for i, w in enumerate(ker):
        out += w * pad_y[i:i + img.shape[0], :]
    return out


def build_sdf_maps(width_m, height_m, cols, rows, res_w, res_h, seed, out_dir, anti_glare=False):
    """Master Rehber Bolum 2.1 + 2.2: Exact 2D EDT 16-bit Normal + AO + Roughness uretir."""
    verts = h_edges = v_edges = fg = labels = None
    n_expected = cols * rows
    for attempt in range(6):
        verts, h_edges, v_edges = generate_ribbon_grid(width_m, height_m, cols, rows, seed=seed + attempt * 17)
        fg = _rasterize_cut_mask(width_m, height_m, h_edges, v_edges, res_w, res_h)
        n_found, labels = _connected_components_4(fg)
        if n_found == n_expected:
            break
    else:
        raise RuntimeError(f"parca sayisi kilidi saglanamadi: beklenen {n_expected}, bulunan {n_found}")

    px_per_mm = 0.5 * ((res_w / (width_m * 1000.0)) + (res_h / (height_m * 1000.0)))
    r_max_px = math.ceil(5.8 * px_per_mm)
    d_px = _exact_bounded_edt_2d(fg, r_max_px)
    d_mm = d_px / px_per_mm

    # Exact 2D EDT Yukseklik Profili H(d_mm) (Gercek Printify musteri fotografina kalibre V3.1)
    # 1) Kilcal kesim yarigi (d < 0.16 mm): h_slit = -0.24 * (1 - d/0.16)^2
    u_slit = np.clip(1.0 - d_mm / 0.16, 0.0, 1.0)
    h_slit = -0.24 * (u_slit ** 2)

    # 2) Siki presli dudak (R_shoulder=1.05 mm, A=0.38 mm, p=2.35 -> koyu baskida bile belirgin kenar pariltisi)
    u_sh = np.clip(d_mm / 1.05, 0.0, 1.0)
    h_shoulder = 0.38 * (1.0 - (1.0 - u_sh) ** 2.35)

    # 3) Mikro karton kubbesi (0.032 mm, R=5.5 mm)
    u_dome = np.clip(d_mm / 5.5, 0.0, 1.0)
    h_dome = 0.032 * (1.0 - (1.0 - u_dome) ** 2.0)

    H = (h_slit + h_shoulder + h_dome).astype(np.float32)
    sigma_aa = max(0.65, 0.095 * px_per_mm)
    H = _gaussian_blur_sep(H, sigma_aa)

    # 3x3 izotropik Scharr gradyani (mm cinsinden egim)
    hp = np.pad(H, 1, mode="edge")
    gx = (3 * hp[:-2, 2:] + 10 * hp[1:-1, 2:] + 3 * hp[2:, 2:]
          - 3 * hp[:-2, :-2] - 10 * hp[1:-1, :-2] - 3 * hp[2:, :-2]) * (px_per_mm / 32.0)
    gy = (3 * hp[2:, :-2] + 10 * hp[2:, 1:-1] + 3 * hp[2:, 2:]
          - 3 * hp[:-2, :-2] - 10 * hp[:-2, 1:-1] - 3 * hp[:-2, 2:]) * (px_per_mm / 32.0)

    # Parca basi mikro-egim: N(0, 0.017) clamped +-0.032 rad -> komsu parcalar pencere isigini ayri yakalar
    rng_np = np.random.default_rng(seed + 101)
    tilt_x_lut = np.zeros(n_expected + 1, dtype=np.float32)
    tilt_y_lut = np.zeros(n_expected + 1, dtype=np.float32)
    tilt_x_lut[1:] = np.clip(rng_np.normal(0.0, 0.0170, n_expected), -0.032, 0.032)
    tilt_y_lut[1:] = np.clip(rng_np.normal(0.0, 0.0170, n_expected), -0.032, 0.032)
    gx += tilt_x_lut[labels]
    gy += tilt_y_lut[labels]
    # Not: Iki olcekli kuse kagit mikro-tanesi Cycles shader'inda 0 KB sonsuz-cozunurluklu prosedurel Noise Bump
    # olarak uygulanir -> 16-bit SDF Normal haritasi hem %100 keskin kalir hem .blend ~10x kuculur!

    # Tangent-Space Normal (-gx, -gy, 1) normalize -> 16-bit RGB PNG (y Blender'da yukari: flipud)
    nx = -gx
    ny = -gy
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    # Blender UV v=0 alt oldugu icin PNG satir 0 = ust -> flipud
    nrm16 = np.empty((res_h, res_w, 3), dtype=np.uint16)
    nrm16[:, :, 0] = np.clip(np.rint((nx * 0.5 + 0.5) * 65535.0), 0, 65535).astype(np.uint16)
    nrm16[:, :, 1] = np.clip(np.rint((ny * 0.5 + 0.5) * 65535.0), 0, 65535).astype(np.uint16)
    nrm16[:, :, 2] = np.clip(np.rint((nz * 0.5 + 0.5) * 65535.0), 0, 65535).astype(np.uint16)
    nrm16 = np.flipud(nrm16)

    # Kilcal AO: d < 0.42 mm icinde 0.14..1.0 -> koyu vitray baskida bile jilet gibi kesim yarigi
    u_ao = np.clip(d_mm / 0.42, 0.0, 1.0)
    ao = 0.14 + 0.86 * (1.0 - (1.0 - u_ao) ** 2.15)
    ao8 = np.flipud(np.clip(np.rint(ao * 255.0), 0, 255).astype(np.uint8))

    # Parca basi Roughness (0.24..0.34, yarikta 0.85; anti-glare flat-lay: 0.48)
    rough_lut = np.full(n_expected + 1, 0.85, dtype=np.float32)
    if anti_glare:
        rough_lut[1:] = np.clip(rng_np.normal(0.48, 0.018, n_expected), 0.44, 0.52)
    else:
        rough_lut[1:] = np.clip(rng_np.normal(0.285, 0.025, n_expected), 0.24, 0.34)
    rough = rough_lut[labels]
    rough = np.where(d_mm < 0.20, 0.85, rough)
    rough8 = np.flipud(np.clip(np.rint(rough * 255.0), 0, 255).astype(np.uint8))

    nrm_p = os.path.join(out_dir, "v3_sdf_normal16.png")
    ao_p = os.path.join(out_dir, "v3_sdf_ao.png")
    rgh_p = os.path.join(out_dir, "v3_sdf_rough.png")
    _write_png(nrm_p, nrm16, bit_depth=16, color_type=2)
    _write_png(ao_p, ao8, bit_depth=8, color_type=0)
    _write_png(rgh_p, rough8, bit_depth=8, color_type=0)

    return verts, h_edges, v_edges, {"normal": nrm_p, "ao": ao_p, "rough": rgh_p, "n_pieces": n_expected}


# ---------------------------------------------------------------------------
# 4. Eska Mavi-Gri Karton, Baskili Yuzey & 10 Heirloom Atelier PBR (Bolum 2.3 & 3.4)
# ---------------------------------------------------------------------------
def mat_puzzle_top(art_path, maps=None, anti_glare=False, slot_name="URUN_BASKI"):
    """V3 yari-parlak / anti-glare kuse fotograf baskisi (Emission=0, 16-bit Normal hem Normal hem Coat Normal)."""
    m = bpy.data.materials.new("V3_Puzzle_Top")
    m.use_nodes = True
    nt = m.node_tree
    b = _principled(m)

    img = bpy.data.images.load(os.path.abspath(art_path))
    img.name = slot_name
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Cubic"
    tex.extension = "EXTEND"

    if maps and maps.get("ao"):
        ao_tex = nt.nodes.new("ShaderNodeTexImage")
        ao_im = bpy.data.images.load(maps["ao"])
        ao_im.colorspace_settings.name = "Non-Color"
        ao_tex.image = ao_im
        mul = _new_mix_color(nt, "MULTIPLY", 1.0)
        nt.links.new(tex.outputs["Color"], mul.inputs["A"])
        nt.links.new(ao_tex.outputs["Color"], mul.inputs["B"])
        nt.links.new(mul.outputs["Result"], b.inputs["Base Color"])
    else:
        nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])

    if maps and maps.get("rough"):
        r_tex = nt.nodes.new("ShaderNodeTexImage")
        r_im = bpy.data.images.load(maps["rough"])
        r_im.colorspace_settings.name = "Non-Color"
        r_tex.image = r_im
        nt.links.new(r_tex.outputs["Color"], b.inputs["Roughness"])
    else:
        _set(b, "Roughness", 0.54 if anti_glare else 0.305)

    if anti_glare:
        _set(b, "Specular IOR Level", 0.28)
        _set(b, "Coat Weight", 0.12)
        _set(b, "Coat Roughness", 0.38)
    else:
        _set(b, "Specular IOR Level", 0.52)
        _set(b, "Coat Weight", 0.36)
        _set(b, "Coat Roughness", 0.20)
    _set(b, "Emission Strength", 0.0)

    # Iki olcekli kuse kagit mikro-tanesi (0 KB prosedurel 3D Noise Bump -> makro yakinlastirmada bile keskin!)
    tc_p = nt.nodes.new("ShaderNodeTexCoord")
    n_p1 = nt.nodes.new("ShaderNodeTexNoise")
    n_p1.inputs["Scale"].default_value = 950.0
    n_p1.inputs["Detail"].default_value = 6.0
    nt.links.new(tc_p.outputs["Object"], n_p1.inputs["Vector"])
    n_p2 = nt.nodes.new("ShaderNodeTexNoise")
    n_p2.inputs["Scale"].default_value = 280.0
    n_p2.inputs["Detail"].default_value = 4.0
    nt.links.new(tc_p.outputs["Object"], n_p2.inputs["Vector"])
    mix_g = _new_mix_color(nt, "MIX", 0.38)
    nt.links.new(n_p1.outputs["Fac"], mix_g.inputs["A"])
    nt.links.new(n_p2.outputs["Fac"], mix_g.inputs["B"])
    paper_bump = nt.nodes.new("ShaderNodeBump")
    paper_bump.inputs["Strength"].default_value = 0.045
    paper_bump.inputs["Distance"].default_value = 0.00012
    nt.links.new(mix_g.outputs["Result"], paper_bump.inputs["Height"])

    if maps and maps.get("normal"):
        n_tex = nt.nodes.new("ShaderNodeTexImage")
        n_im = bpy.data.images.load(maps["normal"])
        n_im.colorspace_settings.name = "Non-Color"
        n_tex.image = n_im
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 1.35
        nt.links.new(n_tex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], paper_bump.inputs["Normal"])
    nt.links.new(paper_bump.outputs["Normal"], b.inputs["Normal"])
    if "Coat Normal" in b.inputs:
        nt.links.new(paper_bump.outputs["Normal"], b.inputs["Coat Normal"])
    return m, img


def mat_eska_edge(wooden=False):
    """V3.1 Gercek Avrupa Eska Mavi-Gri Mukavva Yan Duvar + Beyaz Kuse Kagit Seridi (UV.y in [0.84, 0.90])."""
    m = bpy.data.materials.new("V3_Laser_Wood_Edge" if wooden else "V3_Eska_Side_Edge")
    m.use_nodes = True
    nt = m.node_tree
    b = _principled(m)

    tc = nt.nodes.new("ShaderNodeTexCoord")
    n_fine = nt.nodes.new("ShaderNodeTexNoise")
    n_fine.inputs["Scale"].default_value = 3200.0
    n_fine.inputs["Detail"].default_value = 15.0
    _set(n_fine, "Roughness", 0.86)
    nt.links.new(tc.outputs["Object"], n_fine.inputs["Vector"])

    n_pulp = nt.nodes.new("ShaderNodeTexNoise")
    n_pulp.inputs["Scale"].default_value = 780.0
    n_pulp.inputs["Detail"].default_value = 10.0
    nt.links.new(tc.outputs["Object"], n_pulp.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 2600.0
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    # Temel mukavva (Eska mavi-gri, parlak isikta beyaza patlamayan gercek ton) veya lazer yanik ahsap
    ramp_base = nt.nodes.new("ShaderNodeValToRGB")
    if wooden:
        ramp_base.color_ramp.elements[0].position = 0.25
        ramp_base.color_ramp.elements[0].color = lin4((0.20, 0.12, 0.07))
        ramp_base.color_ramp.elements[1].position = 0.78
        ramp_base.color_ramp.elements[1].color = lin4((0.36, 0.24, 0.14))
    else:
        ramp_base.color_ramp.elements[0].position = 0.25
        ramp_base.color_ramp.elements[0].color = lin4((0.36, 0.39, 0.43))
        ramp_base.color_ramp.elements[1].position = 0.75
        ramp_base.color_ramp.elements[1].color = lin4((0.49, 0.52, 0.56))
    nt.links.new(n_pulp.outputs["Fac"], ramp_base.inputs["Fac"])

    # Acik tuz-biber seluloz lifleri + koyu geri donusum murekkep benekleri
    ramp_fib = nt.nodes.new("ShaderNodeValToRGB")
    ramp_fib.color_ramp.elements[0].position = 0.58
    ramp_fib.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_fib.color_ramp.elements[1].position = 0.72
    ramp_fib.color_ramp.elements[1].color = (0.38, 0.38, 0.38, 1.0)
    nt.links.new(n_fine.outputs["Fac"], ramp_fib.inputs["Fac"])

    mix_fib = _new_mix_color(nt, "MIX")
    mix_fib.inputs["B"].default_value = lin4((0.64, 0.67, 0.70) if not wooden else (0.44, 0.30, 0.18))
    nt.links.new(ramp_fib.outputs["Color"], mix_fib.inputs["Factor"])
    nt.links.new(ramp_base.outputs["Color"], mix_fib.inputs["A"])

    ramp_speck = nt.nodes.new("ShaderNodeValToRGB")
    ramp_speck.color_ramp.elements[0].position = 0.0
    ramp_speck.color_ramp.elements[0].color = (0.60, 0.60, 0.60, 1.0)
    ramp_speck.color_ramp.elements[1].position = 0.15
    ramp_speck.color_ramp.elements[1].color = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(vor.outputs["Distance"], ramp_speck.inputs["Fac"])

    mix_speck = _new_mix_color(nt, "MIX")
    mix_speck.inputs["B"].default_value = lin4((0.19, 0.21, 0.24) if not wooden else (0.11, 0.06, 0.03))
    nt.links.new(ramp_speck.outputs["Color"], mix_speck.inputs["Factor"])
    nt.links.new(mix_fib.outputs["Result"], mix_speck.inputs["A"])

    col_out = mix_speck.outputs["Result"]
    if not wooden:
        # Sac teli inceliginde beyaz kuse kagit seridi: UV.y in [0.84, 0.90]
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tc.outputs["UV"], sep.inputs["Vector"])
        band = nt.nodes.new("ShaderNodeValToRGB")
        cr = band.color_ramp
        cr.elements[0].position = 0.81
        cr.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        e1 = cr.elements.new(0.84)
        e1.color = (1.0, 1.0, 1.0, 1.0)
        e2 = cr.elements.new(0.90)
        e2.color = (1.0, 1.0, 1.0, 1.0)
        cr.elements[-1].position = 0.93
        cr.elements[-1].color = (0.0, 0.0, 0.0, 1.0)
        nt.links.new(sep.outputs["Y"], band.inputs["Fac"])

        mix_paper = _new_mix_color(nt, "MIX")
        mix_paper.inputs["B"].default_value = lin4((0.94, 0.94, 0.92))
        nt.links.new(band.outputs["Color"], mix_paper.inputs["Factor"])
        nt.links.new(col_out, mix_paper.inputs["A"])
        col_out = mix_paper.outputs["Result"]

    # Blender 5.3 Apple Silicon METAL uyumlu sifir-raytrace kenar derinligi (ShaderNodeAmbientOcclusion
    # Metal'de >240s kernel kilitlenmesine yol actigindan alt/ust temas golgesi UV.y ile deterministik verilir)
    sep_ao = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep_ao.inputs["Vector"])
    ao_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ao_cr = ao_ramp.color_ramp
    ao_cr.elements[0].position = 0.00
    ao_cr.elements[0].color = (0.72, 0.72, 0.72, 1.0)
    e_ao1 = ao_cr.elements.new(0.18)
    e_ao1.color = (1.0, 1.0, 1.0, 1.0)
    e_ao2 = ao_cr.elements.new(0.80)
    e_ao2.color = (1.0, 1.0, 1.0, 1.0)
    ao_cr.elements[-1].position = 0.96
    ao_cr.elements[-1].color = (0.82, 0.82, 0.82, 1.0)
    nt.links.new(sep_ao.outputs["Y"], ao_ramp.inputs["Fac"])
    mul_ao = _new_mix_color(nt, "MULTIPLY", 1.0)
    nt.links.new(col_out, mul_ao.inputs["A"])
    nt.links.new(ao_ramp.outputs["Color"], mul_ao.inputs["B"])
    nt.links.new(mul_ao.outputs["Result"], b.inputs["Base Color"])

    _set(b, "Roughness", 0.95)
    _set(b, "Specular IOR Level", 0.06)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.85
    bump.inputs["Distance"].default_value = 0.00050
    nt.links.new(n_fine.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_eska_back(wooden=False):
    """V3.1 Gercek Eska Mavi-Gri Duz Arka Yuz (lifli geri donusum mukavva + benek dokusu)."""
    m = bpy.data.materials.new("V3_Wood_Back" if wooden else "V3_Eska_Back")
    m.use_nodes = True
    nt = m.node_tree
    b = _principled(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 1200.0
    n.inputs["Detail"].default_value = 12.0
    _set(n, "Roughness", 0.80)
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 1800.0
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    if wooden:
        ramp.color_ramp.elements[0].color = lin4((0.58, 0.44, 0.30))
        ramp.color_ramp.elements[1].color = lin4((0.72, 0.58, 0.42))
    else:
        ramp.color_ramp.elements[0].position = 0.25
        ramp.color_ramp.elements[0].color = lin4((0.24, 0.27, 0.31))
        ramp.color_ramp.elements[1].position = 0.78
        ramp.color_ramp.elements[1].color = lin4((0.36, 0.39, 0.44))
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])

    if not wooden:
        rs = nt.nodes.new("ShaderNodeValToRGB")
        rs.color_ramp.elements[0].position = 0.0
        rs.color_ramp.elements[0].color = (0.45, 0.45, 0.45, 1.0)
        rs.color_ramp.elements[1].position = 0.14
        rs.color_ramp.elements[1].color = (0.0, 0.0, 0.0, 1.0)
        nt.links.new(vor.outputs["Distance"], rs.inputs["Fac"])
        mix_s = _new_mix_color(nt, "MIX")
        mix_s.inputs["B"].default_value = lin4((0.18, 0.20, 0.23))
        nt.links.new(rs.outputs["Color"], mix_s.inputs["Factor"])
        nt.links.new(ramp.outputs["Color"], mix_s.inputs["A"])
        nt.links.new(mix_s.outputs["Result"], b.inputs["Base Color"])
    else:
        nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])

    _set(b, "Roughness", 0.88)
    _set(b, "Specular IOR Level", 0.12)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.48
    bump.inputs["Distance"].default_value = 0.00030
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_pbr(kind):
    """Master Rehber Bolum 3.4 — 10 Heirloom Atelier PBR malzemesi (yalniz 3D Noise/Voronoi, Wave dokusu YOK)."""
    m = bpy.data.materials.new(f"PBR_{kind}")
    m.use_nodes = True
    nt = m.node_tree
    b = _principled(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

    def noise_bump(scale, detail, dist, rough, c0, c1, b_str, b_dist, map_scale=(1, 1, 1), rot_z=0.0):
        mp.inputs["Scale"].default_value = map_scale
        if rot_z:
            mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(rot_z))
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Distortion"].default_value = dist
        _set(n, "Roughness", rough)
        nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
        r = nt.nodes.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].position = 0.25
        r.color_ramp.elements[0].color = lin4(c0)
        r.color_ramp.elements[1].position = 0.78
        r.color_ramp.elements[1].color = lin4(c1)
        nt.links.new(n.outputs["Fac"], r.inputs["Fac"])
        nt.links.new(r.outputs["Color"], b.inputs["Base Color"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = b_str
        bump.inputs["Distance"].default_value = b_dist
        nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
        return n, r

    if kind == "dark_walnut":
        noise_bump(4.2, 8.0, 0.85, 0.65, (0.14, 0.085, 0.055), (0.25, 0.16, 0.105), 0.025, 0.002, (0.45, 3.8, 1.0))
        _set(b, "Roughness", 0.42)
        _set(b, "Coat Weight", 0.10)
    elif kind == "honey_oak":
        noise_bump(4.6, 9.0, 0.58, 0.62, (0.58, 0.45, 0.31), (0.74, 0.61, 0.46), 0.032, 0.0018, (2.2, 16.0, 2.2))
        _set(b, "Roughness", 0.52)
        _set(b, "Specular IOR Level", 0.28)
    elif kind == "travertine":
        n, _ = noise_bump(3.6, 8.0, 1.55, 0.62, (0.71, 0.66, 0.58), (0.85, 0.81, 0.74), 0.028, 0.0022, (0.65, 2.6, 1.0))
        vor = nt.nodes.new("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = 52.0
        nt.links.new(mp.outputs["Vector"], vor.inputs["Vector"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.045
        bump.inputs["Distance"].default_value = 0.0022
        nt.links.new(vor.outputs["Distance"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
        _set(b, "Roughness", 0.58)
        _set(b, "Specular IOR Level", 0.32)
    elif kind == "carrara_marble":
        _, ramp = noise_bump(2.6, 9.0, 2.8, 0.65, (0.94, 0.93, 0.91), (0.76, 0.75, 0.74), 0.010, 0.001, (1.0, 1.0, 1.0), rot_z=28.0)
        e_mid = ramp.color_ramp.elements.new(0.64)
        e_mid.color = lin4((0.92, 0.91, 0.89))
        _set(b, "Roughness", 0.30)
        _set(b, "Coat Weight", 0.18)
        _set(b, "Coat Roughness", 0.20)
    elif kind == "linen":
        noise_bump(180.0, 8.0, 0.0, 0.72, (0.80, 0.76, 0.70), (0.86, 0.82, 0.76), 0.045, 0.0015)
        _set(b, "Roughness", 0.92)
        _set(b, "Sheen Weight", 0.45)
    elif kind == "limewash":
        noise_bump(4.5, 6.0, 0.2, 0.62, (0.85, 0.82, 0.77), (0.90, 0.87, 0.82), 0.035, 0.002)
        _set(b, "Roughness", 0.88)
    elif kind == "cognac_leather":
        noise_bump(18.0, 8.0, 0.15, 0.65, (0.35, 0.16, 0.075), (0.48, 0.25, 0.12), 0.04, 0.0015)
        _set(b, "Roughness", 0.40)
        _set(b, "Coat Weight", 0.16)
    elif kind == "limestone_sweep":
        noise_bump(140.0, 6.0, 0.0, 0.55, (0.87, 0.85, 0.81), (0.91, 0.89, 0.85), 0.015, 0.001)
        _set(b, "Roughness", 0.88)
        _set(b, "Specular IOR Level", 0.25)
    elif kind == "speckled_ceramic":
        vor = nt.nodes.new("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = 115.0
        nt.links.new(mp.outputs["Vector"], vor.inputs["Vector"])
        r = nt.nodes.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].position = 0.0
        r.color_ramp.elements[0].color = lin4((0.48, 0.42, 0.36))
        r.color_ramp.elements[1].position = 0.16
        r.color_ramp.elements[1].color = lin4((0.86, 0.82, 0.76))
        nt.links.new(vor.outputs["Distance"], r.inputs["Fac"])
        nt.links.new(r.outputs["Color"], b.inputs["Base Color"])
        _set(b, "Roughness", 0.38)
        _set(b, "Coat Weight", 0.28)
    elif kind == "box_white":
        _set(b, "Base Color", lin4((0.965, 0.960, 0.948)))
        _set(b, "Roughness", 0.56)
        _set(b, "Specular IOR Level", 0.28)
    elif kind == "box_kraft":
        noise_bump(420.0, 8.0, 0.0, 0.75, (0.60, 0.48, 0.36), (0.68, 0.56, 0.42), 0.05, 0.001)
        _set(b, "Roughness", 0.86)
        _set(b, "Specular IOR Level", 0.12)
    elif kind == "emerald_ceramic":
        noise_bump(45.0, 6.0, 0.2, 0.5, (0.06, 0.16, 0.13), (0.10, 0.24, 0.19), 0.012, 0.001)
        _set(b, "Roughness", 0.30)
        _set(b, "Coat Weight", 0.35)
    elif kind == "gold_brass":
        _set(b, "Base Color", lin4((0.83, 0.64, 0.35)))
        _set(b, "Metallic", 0.92)
        _set(b, "Roughness", 0.26)
    elif kind == "grosgrain_ribbon":
        noise_bump(240.0, 6.0, 0.0, 0.6, (0.11, 0.22, 0.18), (0.15, 0.28, 0.23), 0.04, 0.001)
        _set(b, "Roughness", 0.76)
        _set(b, "Sheen Weight", 0.55)
    else:
        _set(b, "Base Color", lin4((0.80, 0.76, 0.70)))
        _set(b, "Roughness", 0.65)
    return m


# ---------------------------------------------------------------------------
# 5. V3 6-Halkali Eska Sandvic Pano + Dis Kenar 3D V-Centikler (Bolum 2.3)
# ---------------------------------------------------------------------------
def _outer_perimeter_points(width_m, height_m, verts, cols, rows, corner_r=0.0, seed=7):
    """Saat yonunun tersine dis cevre noktalari: her parca sinirinda 3D V-centik + opsiyonel yuvarlak kose."""
    rng = random.Random(seed + 505)
    notch_half = 0.00030
    notch_depth = 0.00034
    pts = []

    def add_side(p0, p1, splits, inward_n):
        x0, y0 = p0
        x1, y1 = p1
        dx, dy = x1 - x0, y1 - y0
        L = math.hypot(dx, dy)
        tx, ty = dx / L, dy / L
        nx, ny = inward_n
        pts.append((x0, y0, 0.0))
        for frac in splits:
            s = frac * L
            if s < max(corner_r + 0.004, 0.003) or s > L - max(corner_r + 0.004, 0.003):
                continue
            jit_along = rng.uniform(-0.00011, 0.00011)
            jit_z = rng.uniform(-0.00004, 0.00004)
            cx = x0 + tx * (s + jit_along)
            cy = y0 + ty * (s + jit_along)
            pts.append((cx - tx * notch_half, cy - ty * notch_half, jit_z))
            pts.append((cx + nx * notch_depth, cy + ny * notch_depth, jit_z))
            pts.append((cx + tx * notch_half, cy + ty * notch_half, jit_z))

    def add_corner(cx, cy, a0, a1):
        if corner_r <= 1e-5:
            return
        for k in range(1, 9):
            ang = a0 + (a1 - a0) * (k / 9.0)
            pts.append((cx + corner_r * math.cos(ang), cy + corner_r * math.sin(ang), 0.0))

    bx = [verts[0][c][0] / width_m for c in range(1, cols)]
    rx = [verts[r][cols][1] / height_m for r in range(1, rows)]
    tx = [1.0 - verts[rows][c][0] / width_m for c in range(cols - 1, 0, -1)]
    lx = [1.0 - verts[r][0][1] / height_m for r in range(rows - 1, 0, -1)]

    r = corner_r
    add_side((r, 0.0), (width_m - r, 0.0), bx, (0.0, 1.0))
    add_corner(width_m - r, r, -math.pi / 2, 0.0)
    add_side((width_m, r), (width_m, height_m - r), rx, (-1.0, 0.0))
    add_corner(width_m - r, height_m - r, 0.0, math.pi / 2)
    add_side((width_m - r, height_m), (r, height_m), tx, (0.0, -1.0))
    add_corner(r, height_m - r, math.pi / 2, math.pi)
    add_side((0.0, height_m - r), (0.0, r), lx, (1.0, 0.0))
    add_corner(r, r, math.pi, 1.5 * math.pi)
    return pts


def build_v3_board(name, width_m, height_m, thick_m, verts, cols, rows, m_top, m_edge, m_back, corner_r=0.0, seed=7):
    """6 dikey halkali gercek 2.0 mm Eska karton sandvic pano (ust duzlem smooth=False, dudak smooth=True)."""
    perim = _outer_perimeter_points(width_m, height_m, verts, cols, rows, corner_r=corner_r, seed=seed)
    n = len(perim)
    rng = random.Random(seed + 707)

    # 6 halka: (z_ratio, inset_m, uv_y, fibrous_amp, mat_slot_below, smooth_band)
    rings_def = [
        (0.00, 0.00004, 0.00, 0.00000),
        (0.28, 0.00000, 0.28, 0.00005),
        (0.62, 0.00000, 0.62, 0.00005),
        (0.86, 0.00002, 0.87, 0.00001),   # Beyaz kuse kagit seridi (1.72 mm)
        (0.95, 0.00016, 0.95, 0.00000),   # Asagi kivrilan baski dudagi
        (1.00, 0.00034, 1.00, 0.00000),   # Kesin duzlemsel ust sinir
    ]

    cx, cy = width_m * 0.5, height_m * 0.5
    # Her cevre noktasi icin iceri dogru normal hesapla
    inward = []
    for i in range(n):
        p_prev = perim[(i - 1) % n]
        p_next = perim[(i + 1) % n]
        tx, ty = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
        L = math.hypot(tx, ty) or 1.0
        # CCW sirali oldugundan sol normal (-ty, tx) iceridir
        inward.append((-ty / L, tx / L))

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    ring_verts = []
    for r_idx, (zr, inset, _uvy, famp) in enumerate(rings_def):
        rv = []
        for i, (px, py, zj) in enumerate(perim):
            nx, ny = inward[i]
            fib = rng.uniform(-famp, famp) if famp > 0 else 0.0
            d = inset + fib
            x = (px + nx * d) - cx
            y = (py + ny * d) - cy
            z = zr * thick_m + (zj if 0 < r_idx < 5 else 0.0)
            rv.append(bm.verts.new((x, y, z)))
        ring_verts.append(rv)

    # Yan bant yuzeyleri
    for b_idx in range(len(rings_def) - 1):
        r0 = ring_verts[b_idx]
        r1 = ring_verts[b_idx + 1]
        is_lip = b_idx >= 3  # 0.86->0.95 ve 0.95->1.00 baski dudagi (mat_top + smooth=True)
        mat_idx = 0 if is_lip else 1
        u_acc = 0.0
        v0_uv = rings_def[b_idx][2]
        v1_uv = rings_def[b_idx + 1][2]
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            f.material_index = mat_idx
            f.smooth = is_lip
            seg_l = math.hypot(perim[j][0] - perim[i][0], perim[j][1] - perim[i][1])
            if is_lip:
                for lp in f.loops:
                    co = lp.vert.co
                    lp[uv_layer].uv = (
                        min(max((co.x + cx) / width_m, 0.0), 1.0),
                        min(max((co.y + cy) / height_m, 0.0), 1.0),
                    )
            else:
                uvs = [(u_acc * 10.0, v0_uv), ((u_acc + seg_l) * 10.0, v0_uv),
                       ((u_acc + seg_l) * 10.0, v1_uv), (u_acc * 10.0, v1_uv)]
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_layer].uv = uv
            u_acc += seg_l

    # Ust duzlem (kesinlikle smooth=False -> sifir Gouraud cizgilenmesi)
    top_f = bm.faces.new(ring_verts[-1])
    top_f.material_index = 0
    top_f.smooth = False
    for lp in top_f.loops:
        co = lp.vert.co
        lp[uv_layer].uv = (
            min(max((co.x + cx) / width_m, 0.0), 1.0),
            min(max((co.y + cy) / height_m, 0.0), 1.0),
        )

    # Alt duzlem (Eska arka yuz)
    bot_f = bm.faces.new(list(reversed(ring_verts[0])))
    bot_f.material_index = 2
    bot_f.smooth = False
    for lp in bot_f.loops:
        co = lp.vert.co
        lp[uv_layer].uv = ((co.x + cx) / width_m, (co.y + cy) / height_m)

    # Ust/alt cokgenleri temiz duzlemsel ucgenlere bol (V-centiklerde tanjant uzayi kusursuz olsun)
    tri_res = bmesh.ops.triangulate(bm, faces=[top_f, bot_f], quad_method="BEAUTY", ngon_method="BEAUTY")
    for f in tri_res.get("faces", []):
        f.smooth = False

    bm.normal_update()
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()

    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(m_top)
    ob.data.materials.append(m_edge)
    ob.data.materials.append(m_back)
    return ob


# ---------------------------------------------------------------------------
# 6. Sifir-Bosluklu 4x3 3D Makro & Tekil Serbest Parcalar (Bolum 2.4)
# ---------------------------------------------------------------------------
def _piece_poly_from_grid(c, r, verts, h_edges, v_edges, cols, rows):
    pts = []
    # Alt kenar: soldan saga
    if r == 0:
        pts.append(verts[0][c])
    else:
        pts.extend(h_edges[(r, c)][:-1])
    # Sag kenar: alttan uste
    if c == cols - 1:
        pts.append(verts[r][cols])
    else:
        pts.extend(v_edges[(r, c + 1)][:-1])
    # Ust kenar: sagdan sola
    if r == rows - 1:
        pts.append(verts[rows][c + 1])
    else:
        pts.extend(list(reversed(h_edges[(r + 1, c)]))[:-1])
    # Sol kenar: ustten alta
    if c == 0:
        pts.append(verts[r + 1][0])
    else:
        pts.extend(list(reversed(v_edges[(r, c)]))[:-1])
    return pts


def _inset_polygon_2d(pts, inset_m):
    """Her kenari iceri inset_m (0.11 mm -> toplam 0.22 mm yarik) kaydirir."""
    n = len(pts)
    out = []
    for i in range(n):
        p0 = pts[(i - 1) % n]
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        t1x, t1y = p1[0] - p0[0], p1[1] - p0[1]
        t2x, t2y = p2[0] - p1[0], p2[1] - p1[1]
        l1 = math.hypot(t1x, t1y) or 1.0
        l2 = math.hypot(t2x, t2y) or 1.0
        n1x, n1y = -t1y / l1, t1x / l1
        n2x, n2y = -t2y / l2, t2x / l2
        bx, by = n1x + n2x, n1y + n2y
        bl = math.hypot(bx, by)
        if bl < 1e-6:
            bx, by = n1x, n1y
        else:
            bx, by = bx / bl, by / bl
        dot = max(0.35, bx * n1x + by * n1y)
        step = min(inset_m / dot, inset_m * 2.2)
        out.append((p1[0] + bx * step, p1[1] + by * step))
    return out


def make_3d_piece_object(name, pts_2d, cx, cy, uv_origin, uv_span, thick_m, m_top, m_edge, m_back,
                         inset_m=0.00011, bevel_m=0.00034):
    """mathutils.geometry.tessellate_polygon ile konkav-guvenli, 3 malzeme slotlu, yuvarlatilmis 3D parca."""
    inset_pts = _inset_polygon_2d(pts_2d, inset_m)
    # Tekrarlanan cok yakin noktalari temizle
    clean = []
    for p in inset_pts:
        if not clean or math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 1e-5:
            clean.append(p)
    if len(clean) > 2 and math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) <= 1e-5:
        clean.pop()

    n = len(clean)
    local_2d = [(p[0] - cx, p[1] - cy) for p in clean]
    tris = tessellate_polygon([[Vector((x, y, 0.0)) for x, y in local_2d]])

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # 3 katman: alt (z=0), kagit seridi basi (z=0.86T), ust (z=T) -> sonra ust kenara bevel
    bot_v = [bm.verts.new((x, y, 0.0)) for x, y in local_2d]
    mid_v = [bm.verts.new((x, y, thick_m * 0.86)) for x, y in local_2d]
    top_v = [bm.verts.new((x, y, thick_m)) for x, y in local_2d]

    def uv_for(co):
        wx, wy = co.x + cx, co.y + cy
        u = (wx - uv_origin[0]) / max(1e-6, uv_span[0])
        v = (wy - uv_origin[1]) / max(1e-6, uv_span[1])
        return (min(max(u, 0.0), 1.0), min(max(v, 0.0), 1.0))

    # Ust yuzey (tessellate_polygon ucgenleri -> kesin smooth=False, slot 0)
    for i0, i1, i2 in tris:
        try:
            f = bm.faces.new((top_v[i0], top_v[i1], top_v[i2]))
            f.material_index = 0
            f.smooth = False
        except ValueError:
            pass

    # Alt yuzey (slot 2: Eska duz arka yuz)
    for i0, i1, i2 in tris:
        try:
            f = bm.faces.new((bot_v[i0], bot_v[i2], bot_v[i1]))
            f.material_index = 2
            f.smooth = False
        except ValueError:
            pass

    # Yan duvarlar (slot 1: beyaz seritli Eska yan duvar)
    top_rim_edges = []
    u_acc = 0.0
    for i in range(n):
        j = (i + 1) % n
        seg_l = math.hypot(local_2d[j][0] - local_2d[i][0], local_2d[j][1] - local_2d[i][1])
        f_lo = bm.faces.new((bot_v[i], bot_v[j], mid_v[j], mid_v[i]))
        f_lo.material_index = 1
        f_lo.smooth = False
        for lp, uv in zip(f_lo.loops, [(u_acc * 10, 0.0), ((u_acc + seg_l) * 10, 0.0),
                                       ((u_acc + seg_l) * 10, 0.86), (u_acc * 10, 0.86)]):
            lp[uv_layer].uv = uv

        f_hi = bm.faces.new((mid_v[i], mid_v[j], top_v[j], top_v[i]))
        f_hi.material_index = 1
        f_hi.smooth = False
        for lp, uv in zip(f_hi.loops, [(u_acc * 10, 0.86), ((u_acc + seg_l) * 10, 0.86),
                                       ((u_acc + seg_l) * 10, 0.94), (u_acc * 10, 0.94)]):
            lp[uv_layer].uv = uv
        u_acc += seg_l

    bm.edges.ensure_lookup_table()
    top_set = set(top_v)
    for e in bm.edges:
        if e.verts[0] in top_set and e.verts[1] in top_set and any(f.material_index == 1 for f in e.link_faces):
            top_rim_edges.append(e)

    # Ust kenar yuvarlama (0.30-0.40 mm, 3 segment, profile=0.62, slot 0 baski dudagi)
    if top_rim_edges and bevel_m > 0:
        res = bmesh.ops.bevel(
            bm, geom=top_rim_edges, offset=min(bevel_m, thick_m * 0.28),
            segments=3, profile=0.62, affect="EDGES", clamp_overlap=True, material=0,
        )
        for f in res.get("faces", []):
            f.material_index = 0
            f.smooth = True

    # Tum ust ve bevel yuzeylerinin UV'lerini kesin baski konumuna esle
    for f in bm.faces:
        if f.material_index in (0, 2):
            for lp in f.loops:
                lp[uv_layer].uv = uv_for(lp.vert.co)
            if f.material_index == 0 and f.normal.z > 0.985:
                f.smooth = False

    bm.normal_update()
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()

    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(m_top)
    ob.data.materials.append(m_edge)
    ob.data.materials.append(m_back)
    return ob


def build_v3_macro_4x3(urun_col, piece_w, piece_h, thick_m, m_top, m_edge, m_back,
                       lift_piece=True, flipped_eska=True, seed=19):
    """Master Rehber Bolum 2.4: 4x3 paylasimli Bezier makro, 0.22 mm yarik, +10.5 mm havada parca, 22 mm ters Eska."""
    cols, rows = 4, 3
    W, H = cols * piece_w, rows * piece_h
    verts, h_edges, v_edges = generate_ribbon_grid(W, H, cols, rows, seed=seed, organic=True)

    # (r=1, c=2) kaldirilan parca icin belirleyici alternatif kulakciklar (Ust/Alt disa, Sol/Sag ice)
    rng_fix = random.Random(seed + 999)
    h_edges[(1, 2)] = _map_edge(verts[1][2], verts[1][3], _c1_tab_local(rng_fix, -1))  # Alt disa
    h_edges[(2, 2)] = _map_edge(verts[2][2], verts[2][3], _c1_tab_local(rng_fix, +1))  # Ust disa
    v_edges[(1, 2)] = _map_edge(verts[1][2], verts[2][2], _c1_tab_local(rng_fix, -1))  # Sol ice
    v_edges[(1, 3)] = _map_edge(verts[1][3], verts[2][3], _c1_tab_local(rng_fix, +1))  # Sag ice

    # Tasarimin merkez odak noktasini (kedi gozleri/yuzu + yildizlar) 4x3 bloga esle: u in [0.22..0.78], v in [0.34..0.76]
    uv_span = (W / 0.56, H / 0.42)
    uv_origin = (-uv_span[0] * 0.22, -uv_span[1] * 0.34)
    rng_tilt = random.Random(seed + 303)

    lifted_ob = None
    for r in range(rows):
        for c in range(cols):
            pts = _piece_poly_from_grid(c, r, verts, h_edges, v_edges, cols, rows)
            cx = (c + 0.5) * piece_w
            cy = (r + 0.5) * piece_h
            ob = make_3d_piece_object(
                f"macro_p_{r}_{c}", pts, cx, cy, uv_origin, uv_span, thick_m,
                m_top, m_edge, m_back, inset_m=0.00011, bevel_m=0.00038,
            )
            wx, wy = cx - W * 0.5, cy - H * 0.5
            if (r, c) == (1, 2) and lift_piece:
                # +10.5 mm kendi bos yuvasinin tam ustunde net gun isigiyla
                ob.location = (wx, wy, 0.0105)
                ob.rotation_euler = (math.radians(4.5), math.radians(-6.0), math.radians(3.0))
                lifted_ob = ob
            else:
                ob.location = (wx, wy, 0.0)
                ob.rotation_euler = (
                    math.radians(rng_tilt.uniform(-0.65, 0.65)),
                    math.radians(rng_tilt.uniform(-0.65, 0.65)),
                    0.0,
                )
            urun_col.objects.link(ob)

    if flipped_eska:
        # Sagda 18 mm temiz gun isigi araligiyla ters donmus Eska gri-mavi karton parca (siki kadraj)
        pts_flip = _piece_poly_from_grid(2, 1, verts, h_edges, v_edges, cols, rows)
        cx_f, cy_f = 2.5 * piece_w, 1.5 * piece_h
        ob_f = make_3d_piece_object(
            "macro_eska_flipped", pts_flip, cx_f, cy_f, uv_origin, uv_span, thick_m,
            m_top, m_edge, m_back, inset_m=0.00011, bevel_m=0.00034,
        )
        ob_f.location = (W * 0.5 + 0.016 + piece_w * 0.52, -piece_h * 0.10, thick_m)
        ob_f.rotation_euler = (math.radians(180.0), 0.0, math.radians(24.0))
        urun_col.objects.link(ob_f)

    return W, H, lifted_ob


# ---------------------------------------------------------------------------
# 7. Gercek Printify BP 1149 A5 Kutu & `KUTU_ETIKET` (Bolum 1.5)
# ---------------------------------------------------------------------------
def _make_beveled_box(name, sx, sy, sz, bevel_m, mat):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sy, sz, 1.0)))
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel_m, segments=3, profile=0.6, affect="EDGES", clamp_overlap=True)
    bm.normal_update()
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.use_smooth = False
    return ob


def _make_hollow_tray(name, sx, sy, sz, wall_m, m_outer, m_inner):
    """5-duvarli kesin acik agizli 3.6 mm duvar kalinlikli kutu (dis mat beyaz, ic sicak kraft karton).

    NOT: extrude_face_region ust yuzu muhurleyebildigi icin 5 ayri temiz duvar/taban geometriyle
    su gecirmez ve %100 acik agizli uretilir; tum 3D parcalar iceriden kusursuz gorunur.
    """
    bm = bmesh.new()
    hx, hy = sx * 0.5, sy * 0.5
    ix, iy = hx - wall_m, hy - wall_m
    z0, z_in, z1 = 0.0, wall_m, sz

    # 8 dis kose + 8 ic kose (alt z0..z1, ic z_in..z1)
    # Dis alt (0..3), Dis ust (4..7)
    o_bot = [
        bm.verts.new((-hx, -hy, z0)),
        bm.verts.new((+hx, -hy, z0)),
        bm.verts.new((+hx, +hy, z0)),
        bm.verts.new((-hx, +hy, z0)),
    ]
    o_top = [
        bm.verts.new((-hx, -hy, z1)),
        bm.verts.new((+hx, -hy, z1)),
        bm.verts.new((+hx, +hy, z1)),
        bm.verts.new((-hx, +hy, z1)),
    ]
    # Ic ust (z1) ve ic taban (z_in)
    i_top = [
        bm.verts.new((-ix, -iy, z1)),
        bm.verts.new((+ix, -iy, z1)),
        bm.verts.new((+ix, +iy, z1)),
        bm.verts.new((-ix, +iy, z1)),
    ]
    i_bot = [
        bm.verts.new((-ix, -iy, z_in)),
        bm.verts.new((+ix, -iy, z_in)),
        bm.verts.new((+ix, +iy, z_in)),
        bm.verts.new((-ix, +iy, z_in)),
    ]

    # Dis alt taban (slot 0: mat beyaz, normal -Z)
    f = bm.faces.new((o_bot[0], o_bot[3], o_bot[2], o_bot[1]))
    f.material_index = 0
    # 4 Dis yan duvar (slot 0: mat beyaz) + 4 ust duvar kenari (slot 0: mat beyaz) + 4 ic yan duvar (slot 1: kraft)
    for k in range(4):
        kn = (k + 1) % 4
        fo = bm.faces.new((o_bot[k], o_bot[kn], o_top[kn], o_top[k]))
        fo.material_index = 0
        fr = bm.faces.new((o_top[k], o_top[kn], i_top[kn], i_top[k]))
        fr.material_index = 0
        fi = bm.faces.new((i_top[k], i_top[kn], i_bot[kn], i_bot[k]))
        fi.material_index = 1
    # Ic taban (slot 1: sicak kraft karton, normal +Z)
    fb = bm.faces.new((i_bot[0], i_bot[1], i_bot[2], i_bot[3]))
    fb.material_index = 1

    # Dis ust/alt keskin kenarlara ince 0.6 mm pah
    bm.normal_update()
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(m_outer)
    ob.data.materials.append(m_inner)
    for p in ob.data.polygons:
        p.use_smooth = False
    return ob


def build_printify_box(col, box_m, loc, rot_z_deg=0.0, open_mode=False, label_path=None,
                       m_top_art=None, m_edge=None, m_back=None, thick_m=0.0020, piece_count=160):
    """Printify BP 1149 gercek A5 iki parcali sert kutu + %50 x %54 `KUTU_ETIKET` (+0.35 mm)."""
    bx, by, bz = box_m
    m_white = mat_pbr("box_white")
    m_kraft = mat_pbr("box_kraft")

    root = bpy.data.objects.new("KUTU_KOK", None)
    root.location = loc
    root.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    col.objects.link(root)

    tray_h = bz * 0.54
    lid_h = bz * 0.54

    if open_mode:
        tray_z = bz * 0.85
        tray = _make_hollow_tray("KUTU_TEPSI", bx * 0.988, by * 0.988, tray_z, 0.0036, m_white, m_kraft)
        tray.location = (0.0, 0.0, 0.0)
        tray.parent = root
        col.objects.link(tray)

        # Kapak kutunun sag-arka yanina net 1.5 cm boslukla hafif acili konur (sifir ic ice gecme!)
        lid = _make_beveled_box("KUTU_KAPAK", bx, by, lid_h, 0.0018, m_white)
        lid.location = (bx * 1.24, by * 0.16, lid_h * 0.5)
        lid.rotation_euler = (0.0, 0.0, math.radians(-14.0))
        lid.parent = root
        col.objects.link(lid)
        lid_top_z = lid_h * 0.5
        lid_parent = lid

        # Master Rehber Bolum 4.1 #6: Acik kutunun icini 150+ gercek 3D parca ile agzina kadar doldur!
        if m_top_art and m_edge and m_back:
            rng_p = random.Random(42)
            # 12 farkli organik parca sablonu uret (hizli + dusuk .blend boyutu, her biri farkli UV kesiti!)
            pw_s, ph_s = 0.0205, 0.0195
            verts_s, h_s, v_s = generate_ribbon_grid(4 * pw_s, 3 * ph_s, 4, 3, seed=42)
            templates = []
            for r_i in range(3):
                for c_i in range(4):
                    pts = _piece_poly_from_grid(c_i, r_i, verts_s, h_s, v_s, 4, 3)
                    # Her sablon tasarimin farkli bir renk bolgesinden (yildiz, kedi, cicek, yaprak) UV alir
                    u0 = rng_p.uniform(0.06, 0.72)
                    v0 = rng_p.uniform(0.06, 0.72)
                    span_x = (4 * pw_s) / 0.24
                    span_y = (3 * ph_s) / 0.24
                    uv_ori = ((c_i + 0.5) * pw_s - u0 * span_x, (r_i + 0.5) * ph_s - v0 * span_y)
                    tmpl_ob = make_3d_piece_object(
                        f"_box_tmpl_{r_i}_{c_i}", pts, (c_i + 0.5) * pw_s, (r_i + 0.5) * ph_s,
                        uv_ori, (span_x, span_y), thick_m, m_top_art, m_edge, m_back,
                        inset_m=0.00010, bevel_m=0.00028,
                    )
                    templates.append(tmpl_ob.data)
                    bpy.data.objects.remove(tmpl_ob, do_unlink=True)

            n_inside = max(130, int(piece_count) - 16)
            # Duvar kesismesini sifirlamak icin 23 mm guvenli ic pay (parca yaricapi + kulakcik)
            inner_hx = max(0.015, bx * 0.494 - 0.024)
            inner_hy = max(0.015, by * 0.494 - 0.024)
            for idx in range(n_inside):
                layer = idx / max(1, n_inside - 1)
                mesh_d = templates[idx % len(templates)]
                obp = bpy.data.objects.new(f"box_piece_{idx:03d}", mesh_d)
                px = rng_p.uniform(-inner_hx, inner_hx)
                py = rng_p.uniform(-inner_hy, inner_hy)
                mound = 0.004 * max(0.0, 1.0 - (px / max(1e-4, inner_hx)) ** 2 - (py / max(1e-4, inner_hy)) ** 2)
                pz = 0.0055 + layer * (tray_z - 0.0105) + mound + rng_p.uniform(-0.0010, 0.0010)
                obp.location = (px, py, min(tray_z - 0.0035, max(0.0055, pz)))
                flipped = rng_p.random() < 0.34
                obp.rotation_euler = (
                    math.radians(rng_p.uniform(-18, 18) + (180.0 if flipped else 0.0)),
                    math.radians(rng_p.uniform(-18, 18)),
                    math.radians(rng_p.uniform(0, 360)),
                )
                obp.parent = root
                col.objects.link(obp)

            # Kutu disina masaya dogal dokulmus 14 adet gercek olcekli parca (duvardan ve kapaktan net ayri!)
            spill_spots = [
                (-bx * 0.72, -by * 0.25), (-bx * 0.68, -by * 0.54), (-bx * 0.42, -by * 0.68),
                (-bx * 0.14, -by * 0.72), (bx * 0.16, -by * 0.68), (bx * 0.42, -by * 0.66),
                (bx * 0.68, -by * 0.56), (bx * 0.92, -by * 0.52), (bx * 0.74, -by * 0.72),
                (-bx * 0.78, by * 0.08), (-bx * 0.52, by * 0.68), (bx * 0.28, -by * 0.80),
                (-bx * 0.26, -by * 0.82), (bx * 0.54, -by * 0.78),
            ]
            for s_idx, (sx_p, sy_p) in enumerate(spill_spots):
                mesh_d = templates[(s_idx * 5 + 3) % len(templates)]
                obp = bpy.data.objects.new(f"box_spill_{s_idx:02d}", mesh_d)
                flipped = (s_idx % 3 == 1)
                obp.location = (
                    sx_p + rng_p.uniform(-0.005, 0.005),
                    sy_p + rng_p.uniform(-0.005, 0.005),
                    thick_m if flipped else 0.0,
                )
                obp.rotation_euler = (
                    math.radians(180.0 if flipped else 0.0),
                    0.0,
                    math.radians(rng_p.uniform(0, 360)),
                )
                obp.parent = root
                col.objects.link(obp)
    else:
        tray = _make_beveled_box("KUTU_TEPSI", bx * 0.988, by * 0.988, tray_h, 0.0014, m_white)
        tray.location = (0.0, 0.0, tray_h * 0.5)
        tray.parent = root
        col.objects.link(tray)

        lid = _make_beveled_box("KUTU_KAPAK", bx, by, lid_h, 0.0018, m_white)
        lid.location = (0.0, 0.0, bz - lid_h * 0.5)
        lid.parent = root
        col.objects.link(lid)
        lid_top_z = lid_h * 0.5
        lid_parent = lid

    # Kapak etiketi (`KUTU_ETIKET`): genislik %50 x derinlik %54, +0.35 mm ustte
    if label_path and os.path.isfile(label_path):
        lw, ld = bx * 0.50, by * 0.54
        bm = bmesh.new()
        uv_l = bm.loops.layers.uv.new("UVMap")
        vs = [
            bm.verts.new((-lw * 0.5, -ld * 0.5, 0.0)),
            bm.verts.new((lw * 0.5, -ld * 0.5, 0.0)),
            bm.verts.new((lw * 0.5, ld * 0.5, 0.0)),
            bm.verts.new((-lw * 0.5, ld * 0.5, 0.0)),
        ]
        f = bm.faces.new(vs)
        for lp, uv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            lp[uv_l].uv = uv
        me = bpy.data.meshes.new("KUTU_ETIKET_mesh")
        bm.to_mesh(me)
        bm.free()
        lbl_ob = bpy.data.objects.new("KUTU_ETIKET", me)
        lbl_ob.location = (0.0, 0.0, lid_top_z + 0.00035)
        lbl_ob.parent = lid_parent

        mat_lbl = bpy.data.materials.new("KUTU_ETIKET")
        mat_lbl.use_nodes = True
        nt = mat_lbl.node_tree
        bsdf = _principled(mat_lbl)
        tex = nt.nodes.new("ShaderNodeTexImage")
        im = bpy.data.images.load(os.path.abspath(label_path))
        im.name = "KUTU_ETIKET"
        tex.image = im
        tex.extension = "CLIP"
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if "Alpha" in bsdf.inputs:
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        _set(bsdf, "Roughness", 0.42)
        _set(bsdf, "Specular IOR Level", 0.25)
        lbl_ob.data.materials.append(mat_lbl)
        col.objects.link(lbl_ob)

    return root


# ---------------------------------------------------------------------------
# 8. Sahne Proplari, Isik Rigi, Dunya & Kamera (Bolum 3.2 - 3.5)
# ---------------------------------------------------------------------------
def setup_world_and_cycles(sc, width, height, samples, studio_ref=False):
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = int(samples)
    sc.cycles.max_bounces = 8
    sc.cycles.diffuse_bounces = 4
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 6
    sc.cycles.use_denoising = True
    try:
        sc.cycles.use_adaptive_sampling = True
        sc.cycles.adaptive_threshold = 0.012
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
                try:
                    sc.cycles.denoiser = "OPENIMAGEDENOISE"
                    sc.cycles.denoising_use_gpu = True
                except Exception:
                    pass
                break
        except Exception:
            pass

    sc.render.resolution_x = int(width)
    sc.render.resolution_y = int(height)
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.frame_start = sc.frame_end = 1

    # Renk yonetimi: AgX + Medium High Contrast (studyo ref: Base Contrast)
    tv = [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items]
    sc.view_settings.view_transform = "AgX" if "AgX" in tv else "Filmic"
    looks = [i.identifier for i in sc.view_settings.bl_rna.properties["look"].enum_items]
    want = ("AgX - Base Contrast", "Base Contrast", "None") if studio_ref else ("AgX - Medium High Contrast", "Medium High Contrast", "None")
    for cand in want:
        if cand in looks:
            sc.view_settings.look = cand
            break
    sc.view_settings.exposure = 0.0

    # 0 KB Prosedurel dikey gradyanli sicak studyo dunyasi (strength = 0.12)
    world = bpy.data.worlds.new("StudioWorld")
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = lin4((0.28, 0.25, 0.22))
    ramp.color_ramp.elements[1].position = 0.75
    ramp.color_ramp.elements[1].color = lin4((0.94, 0.91, 0.86))
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.20 if studio_ref else 0.15
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def setup_lights(sc, scale_s, rig="left_window", target=(0.0, 0.0, 0.0)):
    """Master Rehber Bolum 3.3 + Etsy Seller Handbook parlak yumusak pencere gun isigi + beyaz yansitici."""
    s = max(0.35, float(scale_s))

    def add_area(name, loc, sx, sy, energy, color, spread_deg):
        ld = bpy.data.lights.new(name, "AREA")
        ld.shape = "RECTANGLE"
        ld.size = sx
        ld.size_y = sy
        ld.energy = energy
        ld.color = color
        if hasattr(ld, "spread"):
            ld.spread = math.radians(spread_deg)
        lo = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo)
        lo.location = loc
        _link_look_at(lo, target)
        return lo

    if rig == "etsy_daylight":
        # Etsy Seller Handbook: sol buyuk pencereden dengeli parlak gun isigi (tas/ahsap dokusunu patlatmadan!)
        # + sagda yumusak beyaz yansitici dolgu
        add_area("EtsyWindowKey", (-1.02 * s, 0.16 * s, 0.62 * s), 0.90 * s, 1.10 * s, 29.0 * s * s, (1.0, 0.975, 0.93), 85.0)
        add_area("EtsyBounceRight", (1.15 * s, -0.22 * s, 0.82 * s), 1.35 * s, 1.15 * s, 11.0 * s * s, (0.97, 0.985, 1.0), 118.0)
        add_area("EtsyTopSoft", (0.10 * s, -0.35 * s, 1.25 * s), 1.25 * s, 1.15 * s, 5.5 * s * s, (1.0, 0.99, 0.97), 125.0)
    elif rig == "raking_studio":
        # Alca acili raking isik: 520 parca dudak pariltisi ve 2.0 mm Eska kenar vurgusu icin
        add_area("RakingKey", (-0.68 * s, 0.30 * s, 0.38 * s), 0.72 * s, 0.85 * s, 38.0 * s * s, (1.0, 0.97, 0.92), 82.0)
        add_area("SkyFill", (0.55 * s, -0.25 * s, 0.92 * s), 1.25 * s, 1.10 * s, 22.0 * s * s, (0.97, 0.985, 1.0), 120.0)
    else:
        add_area("PencereKey", (-1.10 * s, -0.10 * s, 0.85 * s), 0.90 * s, 1.15 * s, 36.0 * s * s, (1.0, 0.97, 0.92), 92.0)
        add_area("DolguSag", (1.15 * s, -0.25 * s, 0.85 * s), 1.25 * s, 1.05 * s, 14.0 * s * s, (0.96, 0.98, 1.0), 120.0)


def _add_prop_books(col, loc):
    m_lin = mat_pbr("linen")
    m_wal = mat_pbr("dark_walnut")
    z = 0.0
    for i, (w, d, h, m) in enumerate([(0.21, 0.15, 0.024, m_lin), (0.19, 0.14, 0.020, m_wal)]):
        ob = _make_beveled_box(f"Prop_Book_{i}", w, d, h, 0.002, m)
        ob.location = (loc[0], loc[1], z + h * 0.5)
        ob.rotation_euler = (0.0, 0.0, math.radians(8.0 - i * 11.0))
        col.objects.link(ob)
        z += h


def _add_prop_mug(col, loc):
    """Gercek 9 cm cap x 9.2 cm yukseklik ici oyuk torna seramik kupa (yalniz 1:1 olcek capasi icin)."""
    m_cer = mat_pbr("speckled_ceramic")
    m_tea = mat_pbr("dark_walnut")
    # Tornalanmis gercek ici oyuk kupa profili (4.5 mm duvar kalinligi, yuvarlak agiz dudagi)
    profile = [
        (0.000, 0.000), (0.039, 0.000), (0.042, 0.004), (0.043, 0.088),
        (0.042, 0.092), (0.0395, 0.0925), (0.038, 0.089), (0.0375, 0.010),
        (0.035, 0.007), (0.000, 0.007),
    ]
    segs = 44
    bm = bmesh.new()
    rings = []
    for r_p, z_p in profile:
        if r_p <= 1e-6:
            rings.append([bm.verts.new((0.0, 0.0, z_p))])
        else:
            rv = []
            for k in range(segs):
                a = math.tau * k / segs
                rv.append(bm.verts.new((r_p * math.cos(a), r_p * math.sin(a), z_p)))
            rings.append(rv)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        if len(r0) == 1 and len(r1) > 1:
            for k in range(segs):
                bm.faces.new((r0[0], r1[(k + 1) % segs], r1[k]))
        elif len(r0) > 1 and len(r1) == 1:
            for k in range(segs):
                bm.faces.new((r0[k], r0[(k + 1) % segs], r1[0]))
        elif len(r0) > 1 and len(r1) > 1:
            for k in range(segs):
                kn = (k + 1) % segs
                bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    bm.normal_update()
    me = bpy.data.meshes.new("Prop_Mug_mesh")
    bm.to_mesh(me)
    bm.free()
    cup = bpy.data.objects.new("Prop_Mug", me)
    cup.location = (loc[0], loc[1], 0.0)
    for p in cup.data.polygons:
        p.use_smooth = True
    cup.data.materials.append(m_cer)
    col.objects.link(cup)

    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.025, minor_radius=0.0055,
        location=(loc[0] + 0.043, loc[1], 0.048),
        rotation=(math.radians(90), 0, 0),
        major_segments=28, minor_segments=12,
    )
    hnd = bpy.context.active_object
    hnd.name = "Prop_Mug_Handle"
    for p in hnd.data.polygons:
        p.use_smooth = True
    hnd.data.materials.append(m_cer)

    # Kupanin ICINDE agizdan 12 mm asagida gercek kahve/cay yuzeyi
    bpy.ops.mesh.primitive_circle_add(vertices=36, radius=0.0372, fill_type="NGON", location=(loc[0], loc[1], 0.078))
    tea = bpy.context.active_object
    tea.name = "Prop_Mug_Tea"
    tea.data.materials.append(m_tea)


def _add_prop_ribbon(col, loc, length=0.22):
    ob = _make_beveled_box("Prop_Ribbon", length, 0.022, 0.0012, 0.0004, mat_pbr("grosgrain_ribbon"))
    ob.location = (loc[0], loc[1], 0.0006)
    ob.rotation_euler = (0.0, 0.0, math.radians(-18.0))
    col.objects.link(ob)


def _add_prop_linen_napkin(col, loc):
    ob = _make_beveled_box("Prop_Linen_Napkin", 0.19, 0.14, 0.008, 0.003, mat_pbr("linen"))
    ob.location = (loc[0], loc[1], 0.004)
    ob.rotation_euler = (0.0, 0.0, math.radians(14.0))
    col.objects.link(ob)


def _add_prop_soft_cushion(col, loc):
    """SubSurf Level 2 + merkez puff=0.22 yumusak yastik (Bolum 3.4)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=2, use_grid_fill=True)
    for v in bm.verts:
        r2 = v.co.x ** 2 + v.co.z ** 2
        puff = 1.0 + 0.22 * max(0.0, 1.0 - r2 * 2.0)
        v.co.x *= 0.44
        v.co.y *= 0.16 * puff
        v.co.z *= 0.44
    me = bpy.data.meshes.new("Prop_Cushion_mesh")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("Prop_Cushion", me)
    ob.location = loc
    ob.rotation_euler = (math.radians(-10), 0.0, math.radians(12))
    ob.data.materials.append(mat_pbr("linen"))
    mod = ob.modifiers.new("SubSurf", "SUBSURF")
    mod.levels = 2
    mod.render_levels = 2
    for p in ob.data.polygons:
        p.use_smooth = True
    col.objects.link(ob)


def _add_prop_baubles(col, loc):
    mats = [mat_pbr("gold_brass"), mat_pbr("emerald_ceramic")]
    for i, (dx, dy, rad) in enumerate([(0.0, 0.0, 0.024), (0.055, 0.028, 0.020)]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=14, radius=rad, location=(loc[0] + dx, loc[1] + dy, rad))
        ob = bpy.context.active_object
        ob.name = f"Prop_Ornament_{i}"
        for p in ob.data.polygons:
            p.use_smooth = True
        ob.data.materials.append(mats[i % len(mats)])


def _add_wall_frame(urun_col, board_ob, width_m, height_m, thick_m):
    """Gercek olcekli koyu ceviz galeri cercevesi (`CERCEVE` — `URUN` koleksiyonunda)."""
    m_frame = mat_pbr("dark_walnut")
    border = 0.022
    depth = 0.028
    cx, cy, cz = 0.0, 0.0, 1.42
    # Yapbozu duvara dik yerlestir (baski -Y kameraya bakar)
    board_ob.location = (cx, cy - 0.008, cz)
    board_ob.rotation_euler = (math.radians(90.0), 0.0, 0.0)

    bars = [
        ("CERCEVE_UST", width_m + border * 2, depth, border, (cx, cy - depth * 0.5, cz + height_m * 0.5 + border * 0.5)),
        ("CERCEVE_ALT", width_m + border * 2, depth, border, (cx, cy - depth * 0.5, cz - height_m * 0.5 - border * 0.5)),
        ("CERCEVE_SOL", border, depth, height_m, (cx - width_m * 0.5 - border * 0.5, cy - depth * 0.5, cz)),
        ("CERCEVE_SAG", border, depth, height_m, (cx + width_m * 0.5 + border * 0.5, cy - depth * 0.5, cz)),
    ]
    for nm, sx, sy, sz, pos in bars:
        ob = _make_beveled_box(nm, sx, sy, sz, 0.0018, m_frame)
        ob.location = pos
        urun_col.objects.link(ob)
    return (cx, cy, cz)


def _setup_camera(sc, scene_cfg, target, subject_w, subject_h):
    cd = bpy.data.cameras.new("KAM")
    cd.sensor_width = 36.0
    cd.clip_start = 0.005       # Makro kesilmeyi onler!
    cd.clip_end = 50.0
    cd.lens = float(scene_cfg.get("camera_lens", 52.0))
    cd.dof.use_dof = True
    cd.dof.aperture_fstop = float(scene_cfg.get("camera_fstop", 4.0))
    cam = bpy.data.objects.new("KAM", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam

    aspect = sc.render.resolution_x / max(1, sc.render.resolution_y)
    fov_w = cd.sensor_width * min(1.0, aspect) / cd.lens
    fov_h = cd.sensor_width * min(1.0, 1.0 / aspect) / cd.lens
    kind = scene_cfg.get("kind", "board")
    default_fill = 0.84 if kind == "macro_4x3" else (0.78 if kind in ("ref_box", "open_box", "size_chart") else 0.76)
    fill = float(scene_cfg.get("camera_fill", default_fill))
    dist = max(subject_w / (fill * fov_w), subject_h / (fill * fov_h)) * 1.03

    elev = math.radians(float(scene_cfg.get("camera_elev_deg", 42.0)))
    azim = math.radians(float(scene_cfg.get("camera_azim_deg", 0.0)))

    if kind == "wall_frame":
        cam.location = Vector((target[0] + dist * math.sin(azim), target[1] - dist * math.cos(azim), target[2] - 0.04))
    elif elev >= math.radians(89.0):
        cam.location = Vector((target[0], target[1] - 0.0005, target[2] + dist))
    else:
        horiz = dist * math.cos(elev)
        cam.location = Vector((
            target[0] + horiz * math.sin(azim),
            target[1] - horiz * math.cos(azim),
            target[2] + dist * math.sin(elev),
        ))
    _link_look_at(cam, target)
    cd.dof.focus_distance = (Vector(target) - cam.location).length
    return cam


def _project_objs_bbox_1000(sc, cam, objs):
    """Blender kamerasindan nesne listesinin kesin [ymin, xmin, ymax, xmax] (0..1000) FLUX 3 kutusunu hesaplar."""
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update()
    xs, ys = [], []
    for ob in objs:
        if ob is None or ob.type != "MESH":
            continue
        mw = ob.matrix_world
        for corner in ob.bound_box:
            co = world_to_camera_view(sc, cam, mw @ Vector(corner))
            if co.z > 0.0:
                xs.append(min(max(co.x, 0.0), 1.0))
                ys.append(min(max(1.0 - co.y, 0.0), 1.0))
    if not xs:
        return None
    return [
        max(0, min(1000, round(min(ys) * 1000))),
        max(0, min(1000, round(min(xs) * 1000))),
        max(0, min(1000, round(max(ys) * 1000))),
        max(0, min(1000, round(max(xs) * 1000))),
    ]


# ---------------------------------------------------------------------------
# 9. Ana Sahne Uretici
# ---------------------------------------------------------------------------
def build_one_scene(cfg, scene_id, scene_cfg, sdf_cache, tmp_dir):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    is_studio = scene_cfg.get("surface") == "limestone_sweep"
    setup_world_and_cycles(sc, cfg["width"], cfg["height"], cfg.get("samples", 64), studio_ref=is_studio)

    spec = cfg["spec"]
    width_m = float(spec["width_m"])
    height_m = float(spec["height_m"])
    thick_m = float(spec["thickness_m"])
    cols, rows = int(spec["cols"]), int(spec["rows"])
    corner_r = float(spec.get("corner_radius_m", 0.0))
    box_m = tuple(spec["box_m"])
    wooden = spec.get("material") == "wooden_laser"
    anti_glare = bool(scene_cfg.get("anti_glare", False))

    urun_col = bpy.data.collections.new("URUN")
    sc.collection.children.link(urun_col)

    m_edge = mat_eska_edge(wooden=wooden)
    m_back = mat_eska_back(wooden=wooden)

    kind = scene_cfg.get("kind", "board")
    surface_kind = scene_cfg.get("surface", "travertine")

    # Zemin / Masa / Duvar
    if kind == "wall_frame":
        bpy.ops.mesh.primitive_plane_add(size=5.0, location=(0.0, 0.0, 1.5), rotation=(math.radians(90), 0, 0))
        wall = bpy.context.active_object
        wall.name = "Duvar"
        wall.data.materials.append(mat_pbr(surface_kind))
        if "sideboard_console" in (scene_cfg.get("props") or ()):
            cons = _make_beveled_box("Prop_Console", 1.50, 0.38, 0.82, 0.004, mat_pbr("honey_oak"))
            cons.location = (0.0, -0.20, 0.41)
            sc.collection.objects.link(cons)
            if "ceramic_vase" in (scene_cfg.get("props") or ()):
                bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.055, depth=0.19, location=(-0.38, -0.18, 0.915))
                v = bpy.context.active_object
                v.name = "Prop_Vase"
                v.data.materials.append(mat_pbr("emerald_ceramic"))
        if "soft_cushion" in (scene_cfg.get("props") or ()):
            _add_prop_soft_cushion(sc.collection, (0.44, -0.22, 1.00))
        if "cognac_seat" in (scene_cfg.get("props") or ()):
            seat = _make_beveled_box("Prop_Cognac_Seat", 0.72, 0.55, 0.42, 0.04, mat_pbr("cognac_leather"))
            seat.location = (-0.55, -0.45, 0.65)
            sc.collection.objects.link(seat)
    else:
        bpy.ops.mesh.primitive_plane_add(size=4.5, location=(0.0, 0.0, 0.0))
        masa = bpy.context.active_object
        masa.name = "Masa"
        masa.data.materials.append(mat_pbr(surface_kind))
        if "back_wall" in (scene_cfg.get("props") or ()):
            bpy.ops.mesh.primitive_plane_add(size=4.5, location=(0.0, height_m * 0.5 + 0.62, 1.0), rotation=(math.radians(90), 0, 0))
            bw = bpy.context.active_object
            bw.name = "ArkaDuvar"
            bw.data.materials.append(mat_pbr("limewash"))

    # Urun geometrisi
    label_path = cfg.get("box_label") if (cfg.get("include_box", True) and cfg.get("box_label")) else None
    box_mode = scene_cfg.get("box_mode", "none") if cfg.get("include_box", True) else "none"
    board_objs = []
    box_objs = []

    if kind == "macro_4x3":
        m_top, _ = mat_puzzle_top(cfg["art"], maps=None, anti_glare=anti_glare)
        pw = width_m / max(1, cols)
        ph = height_m / max(1, rows)
        mw, mh, _ = build_v3_macro_4x3(
            urun_col, pw, ph, thick_m, m_top, m_edge, m_back,
            lift_piece=bool(scene_cfg.get("lift_piece", True)),
            flipped_eska=bool(scene_cfg.get("flipped_eska", True)),
            seed=cfg.get("seed", 7) + 12,
        )
        board_objs = list(urun_col.objects)
        target = (0.020 if scene_cfg.get("flipped_eska") else 0.0, 0.0, thick_m * 2.2)
        subj_w = mw + (0.044 if scene_cfg.get("flipped_eska") else 0.0)
        subj_h = mh * 1.05
        light_scale = max(0.35, subj_w * 2.4)
        if "baubles_bg" in (scene_cfg.get("props") or ()):
            _add_prop_baubles(sc.collection, (mw * 0.45, mh * 0.5 + 0.055))
    elif kind == "open_box":
        m_top, _ = mat_puzzle_top(cfg["art"], maps=None, anti_glare=False)
        build_printify_box(
            urun_col, box_m, (-box_m[0] * 0.34, 0.0, 0.0), rot_z_deg=9.0,
            open_mode=True, label_path=label_path, m_top_art=m_top, m_edge=m_edge, m_back=m_back,
            thick_m=thick_m, piece_count=int(scene_cfg.get("piece_count", 160)),
        )
        box_objs = list(urun_col.objects)
        target = (box_m[0] * 0.12, box_m[1] * 0.05, box_m[2] * 0.42)
        subj_w, subj_h = box_m[0] * 2.35, box_m[1] * 1.65
        light_scale = max(0.55, subj_w * 1.8)
    elif kind == "ref_box":
        build_printify_box(
            urun_col, box_m, (0.0, 0.0, 0.0), rot_z_deg=-14.0,
            open_mode=False, label_path=label_path,
        )
        box_objs = list(urun_col.objects)
        target = (0.0, 0.0, box_m[2] * 0.45)
        subj_w, subj_h = box_m[0] * 1.25, box_m[1] * 1.25
        light_scale = max(0.45, max(subj_w, subj_h) * 2.2)
    elif kind == "size_chart":
        # 4 Printify BP 1149 boyutu 1:1 gercek metre olceginde yan yana (110, 252, 520, 1014) + 9 cm gercek kupa!
        sizes_4 = [
            ("110", 0.203, 0.254, 10, 11, (1024, 1280)),
            ("252", 0.269, 0.343, 14, 18, (1200, 1540)),
            ("520", 0.406, 0.508, 20, 26, (1600, 2000)),
            ("1014", 0.483, 0.724, 26, 39, (1600, 2400)),
        ]
        gap = 0.055
        total_w = sum(s[1] for s in sizes_4) + gap * (len(sizes_4) - 1)
        x_cur = -total_w * 0.5
        max_h = max(s[2] for s in sizes_4)
        for tag_s, sw_m, sh_m, sc_c, sc_r, s_px in sizes_4:
            _v, _he, _ve, s_maps = build_sdf_maps(sw_m, sh_m, sc_c, sc_r, s_px[0], s_px[1], seed=cfg.get("seed", 7), out_dir=tmp_dir, anti_glare=True)
            m_t, _ = mat_puzzle_top(cfg["art"], maps=s_maps, anti_glare=True, slot_name=f"URUN_BASKI_{tag_s}")
            b_ob = build_v3_board(f"URUN_PANO_{tag_s}", sw_m, sh_m, thick_m, _v, sc_c, sc_r, m_t, m_edge, m_back, corner_r=0.0, seed=cfg.get("seed", 7))
            b_ob.location = (x_cur + sw_m * 0.5, -max_h * 0.5 + sh_m * 0.5, 0.0)
            urun_col.objects.link(b_ob)
            board_objs.append(b_ob)
            x_cur += sw_m + gap
        # Sol alt onune 9 cm gercek olcekli ici oyuk seramik kupa koy
        _add_prop_mug(sc.collection, (-total_w * 0.5 + 0.08, -max_h * 0.5 + 0.34))
        target = (0.0, 0.0, thick_m)
        subj_w, subj_h = total_w * 1.06, max_h * 1.08
        light_scale = max(1.2, total_w * 1.35)
    elif kind == "backside_macro":
        # Kurulu puzzle kosesi + 7 adet ters donmus Eska gri-mavi karton parca (arka yuz kaniti)
        sdf_key = (anti_glare,)
        if sdf_key not in sdf_cache:
            sdf_w, sdf_h = spec["sdf_px"]
            sdf_cache[sdf_key] = build_sdf_maps(
                width_m, height_m, cols, rows, sdf_w, sdf_h,
                seed=cfg.get("seed", 7), out_dir=tmp_dir, anti_glare=anti_glare,
            )
        verts, _he, _ve, maps = sdf_cache[sdf_key]
        m_top_b, _ = mat_puzzle_top(cfg["art"], maps=maps, anti_glare=anti_glare)
        board = build_v3_board(
            "URUN_PANO", width_m, height_m, thick_m, verts, cols, rows,
            m_top_b, m_edge, m_back, corner_r=corner_r, seed=cfg.get("seed", 7),
        )
        board.location = (-width_m * 0.32, 0.0, 0.0)
        urun_col.objects.link(board)
        board_objs.append(board)

        pw, ph = width_m / max(1, cols), height_m / max(1, rows)
        m_top_p, _ = mat_puzzle_top(cfg["art"], maps=None, anti_glare=False)
        vs_p, hs_p, vs_e = generate_ribbon_grid(4 * pw, 2 * ph, 4, 2, seed=cfg.get("seed", 7) + 55)
        rng_b = random.Random(77)
        spots = [
            (width_m * 0.24, 0.055), (width_m * 0.27, 0.015), (width_m * 0.24, -0.025),
            (width_m * 0.29, -0.055), (width_m * 0.32, 0.045), (width_m * 0.33, 0.000),
            (width_m * 0.31, -0.032),
        ]
        for idx_s, (px_s, py_s) in enumerate(spots):
            c_i, r_i = idx_s % 4, (idx_s // 4) % 2
            pts = _piece_poly_from_grid(c_i, r_i, vs_p, hs_p, vs_e, 4, 2)
            obp = make_3d_piece_object(
                f"eska_back_{idx_s}", pts, (c_i + 0.5) * pw, (r_i + 0.5) * ph,
                (0.0, 0.0), (4 * pw, 2 * ph), thick_m, m_top_p, m_edge, m_back,
                inset_m=0.00010, bevel_m=0.00034,
            )
            obp.location = (px_s, py_s, thick_m)
            obp.rotation_euler = (math.radians(180.0), 0.0, math.radians(rng_b.uniform(-35, 35)))
            urun_col.objects.link(obp)
            board_objs.append(obp)
        target = (width_m * 0.16, 0.0, thick_m)
        subj_w, subj_h = 0.26, 0.22
        light_scale = 0.65
    else:
        # Tam V3 Pano (16-bit SDF + 6-halkali Eska sandvic + dis V-centikler)
        sdf_key = (anti_glare,)
        if sdf_key not in sdf_cache:
            sdf_w, sdf_h = spec["sdf_px"]
            sdf_cache[sdf_key] = build_sdf_maps(
                width_m, height_m, cols, rows, sdf_w, sdf_h,
                seed=cfg.get("seed", 7), out_dir=tmp_dir, anti_glare=anti_glare,
            )
        verts, _he, _ve, maps = sdf_cache[sdf_key]
        m_top, _ = mat_puzzle_top(cfg["art"], maps=maps, anti_glare=anti_glare)
        board = build_v3_board(
            "URUN_PANO", width_m, height_m, thick_m, verts, cols, rows,
            m_top, m_edge, m_back, corner_r=corner_r, seed=cfg.get("seed", 7),
        )
        urun_col.objects.link(board)
        board_objs.append(board)

        if kind == "wall_frame":
            target = _add_wall_frame(urun_col, board, width_m, height_m, thick_m)
            # Gercek 16x20 in insan/oda olceginde cerceve (konsol ustu net gorunur)
            target = (target[0], target[1], target[2] - 0.14)
            subj_w, subj_h = width_m + 0.42, height_m + 0.56
            light_scale = max(1.0, max(width_m, height_m) * 1.9)
            if box_mode == "closed_console":
                build_printify_box(urun_col, box_m, (0.34, -0.20, 0.82), rot_z_deg=-18.0, label_path=label_path)
        else:
            board.location = (0.0, 0.0, 0.0)
            subj_w, subj_h = width_m, height_m
            target = (0.0, 0.0, thick_m * 0.5)
            before_box = set(urun_col.objects)
            if box_mode == "closed_angled":
                bx_pos = (width_m * 0.5 + box_m[0] * 0.48 + 0.025, height_m * 0.22, 0.0)
                build_printify_box(urun_col, box_m, bx_pos, rot_z_deg=-16.0, label_path=label_path)
                target = (box_m[0] * 0.24, height_m * 0.03, thick_m)
                subj_w = width_m + box_m[0] * 0.96 + 0.05
            elif box_mode == "closed_side":
                bx_pos = (width_m * 0.5 + box_m[0] * 0.55 + 0.032, 0.0, 0.0)
                build_printify_box(urun_col, box_m, bx_pos, rot_z_deg=0.0, label_path=label_path)
                target = (box_m[0] * 0.28, 0.0, thick_m)
                subj_w = width_m + box_m[0] + 0.06
            elif box_mode == "closed_corner":
                bx_pos = (width_m * 0.5 + box_m[0] * 0.40, height_m * 0.34, 0.0)
                build_printify_box(urun_col, box_m, bx_pos, rot_z_deg=-22.0, label_path=label_path)
                target = (box_m[0] * 0.14, height_m * 0.06, thick_m)
                subj_w = width_m + box_m[0] * 0.75
            elif box_mode == "closed_corner_rest":
                bx_pos = (width_m * 0.36, height_m * 0.32, thick_m)
                build_printify_box(urun_col, box_m, bx_pos, rot_z_deg=-24.0, label_path=label_path)
            box_objs = [o for o in urun_col.objects if o not in before_box]
            light_scale = max(0.65, max(subj_w, subj_h) * 1.45)

    # Cevre PBR proplari (varsayilan Etsy/V3.1 sahnelerinde amator CGI prop YOK; yalniz acikca istenirse)
    props = scene_cfg.get("props") or ()
    if kind not in ("wall_frame", "macro_4x3", "ref_box", "size_chart"):
        if "linen_books" in props:
            _add_prop_books(sc.collection, (-width_m * 0.5 - 0.14, height_m * 0.32))
        if "speckled_mug" in props:
            _add_prop_mug(sc.collection, (-width_m * 0.5 - 0.09, -height_m * 0.12))
        if "linen_napkin" in props:
            _add_prop_linen_napkin(sc.collection, (-width_m * 0.5 - 0.13, -height_m * 0.22))
        if "ribbon" in props:
            _add_prop_ribbon(sc.collection, (width_m * 0.32, -height_m * 0.5 - 0.05))

    setup_lights(sc, light_scale, rig=scene_cfg.get("light_rig", "etsy_daylight"), target=target)
    cam = _setup_camera(sc, scene_cfg, target, subj_w, subj_h)

    bboxes = {}
    if board_objs:
        bb = _project_objs_bbox_1000(sc, cam, board_objs)
        if bb:
            bboxes["puzzle"] = bb
    if box_objs:
        bb = _project_objs_bbox_1000(sc, cam, box_objs)
        if bb:
            bboxes["box"] = bb

    bpy.ops.file.pack_all()
    blend_path = os.path.join(os.path.abspath(cfg["out_dir"]), f"{scene_id}.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True, relative_remap=False)
    print("STUDIO_V3_SCENE_OK id=%s blend=%s pieces=%d thick_mm=%.2f bboxes=%s" % (
        scene_id, blend_path, spec["pieces"], spec["thickness_mm"], json.dumps(bboxes)
    ))

    if cfg.get("render_dir"):
        sc.render.filepath = os.path.join(os.path.abspath(cfg["render_dir"]), f"{scene_id}.png")
        bpy.ops.render.render(write_still=True)
        print("STUDIO_V3_RENDER_OK id=%s" % scene_id)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--config", required=True, help="JSON yapilandirma dosyasi")
    args = p.parse_args(argv)
    with open(args.config, encoding="utf-8") as f:
        cfg = json.load(f)

    os.makedirs(cfg["out_dir"], exist_ok=True)
    if cfg.get("render_dir"):
        os.makedirs(cfg["render_dir"], exist_ok=True)

    sdf_cache = {}
    with tempfile.TemporaryDirectory(prefix="v3_sdf_") as td:
        for scene_id, scene_cfg in cfg["scenes"].items():
            build_one_scene(cfg, scene_id, scene_cfg, sdf_cache, td)


if __name__ == "__main__":
    main()
