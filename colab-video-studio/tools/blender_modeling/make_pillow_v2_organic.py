# -*- coding: utf-8 -*-
"""V2 Real-Product Calibrated Die-Cut Cardboard Puzzle Generator & Preview.

Calibrated directly against the user's real Printify Custom Made puzzle photo:
1. Organic ribbon-cut piece shapes: gently curved grid lines, slightly staggered
   vertices, asymmetric leaning sturdy-neck lobes, varied piece bodies & tab patterns
   (exact 18x14 = 252 closed pieces!).
2. Tight, crisp steel-die rolled lip (~0.95mm pressed shoulder, flat smooth center —
   eliminating V1's over-puffy 1.75mm quilted cushion look!).
3. Authentic semi-gloss photo-print paperboard finish (roughness ~0.30, satin-gloss
   coat ~0.28) + realistic ±0.65° per-piece micro-tilt so dark areas catch crisp light
   edge glints and individual tiles catch window/overhead light naturally.
4. Natural raw uncoated cardboard edge color (2.0 mm thickness, flush 1mm shadow).
"""
import math
import os
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

_BASE_WORK = Path(os.environ.get("PUZZLE_WORK_DIR", str(Path.cwd() / "_puzzle_work")))
ART_DOG_4X = Path(os.environ.get("PUZZLE_ART_PRIMARY", str(_BASE_WORK / "art" / "primary.png")))
V1_DIR = _BASE_WORK / "pillow_preview"
OUT_DIR = Path(os.environ.get("PUZZLE_OUT_DIR", str(_BASE_WORK / "pillow_v2")))
OUT_DIR.mkdir(parents=True, exist_ok=True)

DIM_252 = (0.343, 0.269, 0.0020)  # strictly 2.0 mm physical thickness


# ---------------------------------------------------------------------------
# 1. Organic Ribbon-Cut Jigsaw Die Generator (Real Printify / Spoke Custom style)
# ---------------------------------------------------------------------------

def eval_cubic(p0, p1, p2, p3, t: np.ndarray) -> np.ndarray:
    """Evaluate cubic Bezier at 1D array t in [0,1] -> shape (len(t), 2)."""
    mt = 1.0 - t
    w0 = (mt ** 3)[:, None]
    w1 = (3.0 * (mt ** 2) * t)[:, None]
    w2 = (3.0 * mt * (t ** 2))[:, None]
    w3 = (t ** 3)[:, None]
    return w0 * p0 + w1 * p1 + w2 * p2 + w3 * p3


def make_organic_edge_points(p_start: np.ndarray, p_end: np.ndarray, flip: float, rng: np.random.Generator,
                             samples_per_seg: int = 44) -> np.ndarray:
    """Build one organic interlocking jigsaw edge between p_start and p_end.

    Matches real Printify cardboard die-cut shapes:
    - Gently curved/bowed shoulders (not ruler-straight)
    - Off-center knob placement (t_mid in 0.44..0.56)
    - Sturdy cardboard neck (never skinny/fragile)
    - Asymmetric, subtly leaning rounded lobe/ear head
    - Safe protrusion depth <= 0.255 * edge_len (zero self-intersections!)
    """
    vec = p_end - p_start
    L = float(np.linalg.norm(vec))
    u = vec / L                      # unit tangent along edge
    n = np.array([-u[1], u[0]]) * flip  # unit normal pointing toward tab protrusion

    def pt(s: float, d: float) -> np.ndarray:
        return p_start + (s * L) * u + (d * L) * n

    # Organic per-edge variation (calibrated to real customer photo crop3/crop4/crop5)
    t_mid = float(rng.uniform(0.455, 0.545))         # off-center knob position (safe from corners)
    lean = float(rng.uniform(-0.058, 0.058))         # leaning/asymmetric head tilt!
    neck_half = float(rng.uniform(0.092, 0.115))     # sturdy cardboard neck half-width (~18-23% total)
    head_half = float(rng.uniform(0.155, 0.190))     # generous plump rounded lobe
    depth = float(rng.uniform(0.205, 0.240))         # safe interlocking depth (zero collisions)
    sh_dip_l = float(rng.uniform(-0.032, 0.024))     # asymmetric left shoulder bow
    sh_dip_r = float(rng.uniform(-0.032, 0.024))     # asymmetric right shoulder bow
    neck_y = float(rng.uniform(0.048, 0.072))        # neck waist height
    crown_slope = float(rng.uniform(-0.08, 0.08))    # subtle lopsided ear/lobe crown

    s_nl = t_mid - neck_half
    s_nr = t_mid + neck_half
    s_crown = t_mid + lean

    neck_yr = neck_y + float(rng.uniform(-0.008, 0.008))
    A = pt(0.0, 0.0)
    B = pt(s_nl, neck_y)
    C = pt(s_crown, depth)
    D = pt(s_nr, neck_yr)
    E = pt(1.0, 0.0)

    # Strictly collinear C1 tangents at B (left waist), C (crown), D (right waist) -> ZERO kinks/loops!
    # At B (left waist): moving UP & slightly LEFT into left lobe cheek
    tb_s = -0.028 + lean * 0.22
    tb_d = 0.092
    c1a = pt(s_nl * 0.44, sh_dip_l)
    c1b = pt(s_nl - 0.55 * tb_s, neck_y - 0.55 * tb_d)
    c2a = pt(s_nl + 0.95 * tb_s, neck_y + 0.95 * tb_d)

    # At C (crown): moving RIGHT across plump rounded lobe
    c2b = pt(s_crown - head_half, depth - head_half * crown_slope)
    c3a = pt(s_crown + head_half, depth + head_half * crown_slope)

    # At D (right waist): moving DOWN & slightly LEFT from right lobe cheek into waist
    td_s = -0.028 - lean * 0.22
    td_d = -0.092
    c3b = pt(s_nr - 0.95 * td_s, neck_yr - 0.95 * td_d)
    c4a = pt(s_nr + 0.55 * td_s, neck_yr + 0.55 * td_d)
    c4b = pt(s_nr + (1.0 - s_nr) * 0.56, sh_dip_r)

    t = np.linspace(0.0, 1.0, samples_per_seg, dtype=np.float32)
    seg1 = eval_cubic(A, c1a, c1b, B, t[:-1])
    seg2 = eval_cubic(B, c2a, c2b, C, t[:-1])
    seg3 = eval_cubic(C, c3a, c3b, D, t[:-1])
    seg4 = eval_cubic(D, c4a, c4b, E, t)
    return np.vstack((seg1, seg2, seg3, seg4))


def rasterize_polyline_1px(mask: np.ndarray, pts: np.ndarray):
    """Rasterize dense polyline cleanly into boolean mask (1px continuous 8-connected centerline)."""
    h, w = mask.shape
    xs = pts[:, 0]
    ys = pts[:, 1]
    # Subdivide any step > 0.45 px so curve is 100% watertight without gaps
    dx = np.diff(xs)
    dy = np.diff(ys)
    dists = np.hypot(dx, dy)
    steps = np.maximum(1, np.ceil(dists / 0.40).astype(np.int32))
    out_x = []
    out_y = []
    for i in range(len(steps)):
        n = int(steps[i])
        if n == 1:
            out_x.append(np.array([xs[i]], dtype=np.float32))
            out_y.append(np.array([ys[i]], dtype=np.float32))
        else:
            f = np.linspace(0.0, 1.0, n, endpoint=False, dtype=np.float32)
            out_x.append(xs[i] + f * dx[i])
            out_y.append(ys[i] + f * dy[i])
    out_x.append(np.array([xs[-1]], dtype=np.float32))
    out_y.append(np.array([ys[-1]], dtype=np.float32))

    ax = np.clip(np.round(np.concatenate(out_x)).astype(np.int32), 0, w - 1)
    ay = np.clip(np.round(np.concatenate(out_y)).astype(np.int32), 0, h - 1)
    mask[ay, ax] = True


def generate_organic_centerline(w: int, h: int, cols: int, rows: int, seed: int = 25202) -> np.ndarray:
    """Generate exact 1px organic ribbon-cut die centerline mask for cols x rows puzzle."""
    rng = np.random.default_rng(seed)
    dx = w / float(cols)
    dy = h / float(rows)

    # 1. Build smoothly waving + organically jittered grid vertices (rows+1, cols+1, 2)
    verts = np.zeros((rows + 1, cols + 1, 2), dtype=np.float32)
    # Gentle macro ribbon waves (just like real hand-bent steel-rule die lines!)
    row_wave_phase = rng.uniform(0, 2 * math.pi, rows + 1)
    col_wave_phase = rng.uniform(0, 2 * math.pi, cols + 1)

    for r in range(rows + 1):
        for c in range(cols + 1):
            x = c * dx
            y = r * dy
            if 0 < c < cols:
                # Subtle organic column weave + local vertex stagger
                weave_x = 0.042 * dx * math.sin(r * 0.75 + col_wave_phase[c])
                jitter_x = float(rng.uniform(-0.068, 0.068)) * dx
                x += weave_x + jitter_x
            if 0 < r < rows:
                weave_y = 0.042 * dy * math.sin(c * 0.70 + row_wave_phase[r])
                jitter_y = float(rng.uniform(-0.068, 0.068)) * dy
                y += weave_y + jitter_y
            verts[r, c, 0] = x
            verts[r, c, 1] = y

    mask = np.zeros((h, w), dtype=bool)

    # 2. Interior horizontal edges (r = 1..rows-1, c = 0..cols-1)
    for r in range(1, rows):
        for c in range(cols):
            flip = 1.0 if rng.random() < 0.5 else -1.0
            pts = make_organic_edge_points(verts[r, c], verts[r, c + 1], flip, rng)
            rasterize_polyline_1px(mask, pts)

    # 3. Interior vertical edges (r = 0..rows-1, c = 1..cols-1)
    for r in range(rows):
        for c in range(1, cols):
            flip = 1.0 if rng.random() < 0.5 else -1.0
            pts = make_organic_edge_points(verts[r, c], verts[r + 1, c], flip, rng)
            rasterize_polyline_1px(mask, pts)

    return mask


# ---------------------------------------------------------------------------
# 2. Fast Exact 2D EDT + Connected Components + V2 Real-Product Maps
# ---------------------------------------------------------------------------

def edt_2d_exact(seed_mask: np.ndarray, max_r: int) -> np.ndarray:
    h, w = seed_mask.shape
    cols = np.arange(w, dtype=np.int32)[None, :]
    neg_inf = -1_000_000
    left_idx = np.maximum.accumulate(np.where(seed_mask, cols, neg_inf), axis=1)
    d_left = cols - left_idx
    right_rev = np.maximum.accumulate(np.where(seed_mask[:, ::-1], cols, neg_inf), axis=1)
    right_idx = (w - 1) - right_rev[:, ::-1]
    d_right = right_idx - cols
    d1 = np.minimum(np.minimum(d_left, d_right).astype(np.float32), float(max_r + 2))
    d1_sq = d1 * d1
    best = d1_sq.copy()
    for dy in range(1, max_r + 1):
        dy2 = float(dy * dy)
        np.minimum(best[dy:], d1_sq[:-dy] + dy2, out=best[dy:])
        np.minimum(best[:-dy], d1_sq[dy:] + dy2, out=best[:-dy])
    return np.sqrt(best)


def gaussian_blur_2d(arr: np.ndarray, sigma: float) -> np.ndarray:
    if sigma <= 0.05:
        return arr.copy()
    r = max(1, int(math.ceil(3.0 * sigma)))
    x = np.arange(-r, r + 1, dtype=np.float32)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    k /= k.sum()
    h, w = arr.shape
    pad_x = np.pad(arr, ((0, 0), (r, r)), mode="edge")
    tmp = np.zeros_like(arr, dtype=np.float32)
    for i, kv in enumerate(k):
        tmp += kv * pad_x[:, i:i + w]
    pad_y = np.pad(tmp, ((r, r), (0, 0)), mode="edge")
    out = np.zeros_like(arr, dtype=np.float32)
    for i, kv in enumerate(k):
        out += kv * pad_y[i:i + h, :]
    return out


def dilate_bool_3x3(m: np.ndarray) -> np.ndarray:
    p = np.pad(m, 1, mode="constant", constant_values=False)
    return (
        p[:-2, :-2] | p[:-2, 1:-1] | p[:-2, 2:]
        | p[1:-1, :-2] | p[1:-1, 1:-1] | p[1:-1, 2:]
        | p[2:, :-2] | p[2:, 1:-1] | p[2:, 2:]
    )


def label_connected_pieces(white_mask: np.ndarray) -> tuple[np.ndarray, int]:
    h, w = white_mask.shape
    parent = [0]
    next_id = 1

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a: int, b: int) -> int:
        ra, rb = find(a), find(b)
        if ra == rb:
            return ra
        if ra < rb:
            parent[rb] = ra
            return ra
        parent[ra] = rb
        return rb

    row_runs = []
    prev_runs = []
    for y in range(h):
        padded = np.empty(w + 2, dtype=np.int8)
        padded[0] = 0
        padded[1:-1] = white_mask[y]
        padded[-1] = 0
        diff = np.diff(padded)
        starts = np.nonzero(diff == 1)[0]
        ends = np.nonzero(diff == -1)[0]

        cur_runs = []
        pi = 0
        np_runs = len(prev_runs)
        for s, e in zip(starts.tolist(), ends.tolist()):
            while pi < np_runs and prev_runs[pi][1] <= s:
                pi += 1
            lbl = 0
            pj = pi
            while pj < np_runs and prev_runs[pj][0] < e:
                plbl = prev_runs[pj][2]
                lbl = find(plbl) if lbl == 0 else union(lbl, plbl)
                pj += 1
            if lbl == 0:
                lbl = next_id
                parent.append(next_id)
                next_id += 1
            cur_runs.append((s, e, lbl))
            if pj > pi:
                pi = pj - 1
        row_runs.append(cur_runs)
        prev_runs = cur_runs

    remap = {}
    cid = 0
    for i in range(1, next_id):
        r = find(i)
        if r not in remap:
            cid += 1
            remap[r] = cid
    labels = np.zeros((h, w), dtype=np.int32)
    for y, runs in enumerate(row_runs):
        for s, e, lbl in runs:
            labels[y, s:e] = remap[find(lbl)]
    return labels, cid


def dilate_labels_voronoi(labels: np.ndarray, steps: int = 3) -> np.ndarray:
    out = labels.copy()
    for _ in range(steps):
        zero = out == 0
        if not np.any(zero):
            break
        fill = np.zeros_like(out)
        fill[1:, :] = np.where(fill[1:, :] == 0, out[:-1, :], fill[1:, :])
        fill[:-1, :] = np.where(fill[:-1, :] == 0, out[1:, :], fill[:-1, :])
        fill[:, 1:] = np.where(fill[:, 1:] == 0, out[:, :-1], fill[:, 1:])
        fill[:, :-1] = np.where(fill[:, :-1] == 0, out[:, 1:], fill[:, :-1])
        out = np.where(zero, fill, out)
    return out


def save_raw_png(arr_rgb_01: np.ndarray, path: Path, depth: str = "16"):
    h, w, _ = arr_rgb_01.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(arr_rgb_01, 0.0, 1.0)
    img = bpy.data.images.new("_tmp_raw_save", width=w, height=h, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(rgba.ravel())

    sc = bpy.data.scenes.new("_RawSaveScene")
    sc.view_settings.view_transform = "Raw"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0
    sc.view_settings.gamma = 1.0
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.image_settings.color_depth = depth
    sc.render.image_settings.compression = 15
    img.save_render(str(path), scene=sc)
    bpy.data.scenes.remove(sc)
    bpy.data.images.remove(img)


def build_v2_organic_pillow_maps(w: int, h: int, cols: int, rows: int, board_w_mm: float,
                                 out_norm: Path, out_ao: Path, out_rough: Path, out_cutvis: Path):
    t0 = time.time()
    px_per_mm = w / board_w_mm

    # 1. Exact 1px organic ribbon-cut steel-die centerline
    seam_1px = generate_organic_centerline(w, h, cols, rows, seed=25207)

    # Exact Euclidean distance from zero-width steel blade!
    d_px = edt_2d_exact(seam_1px, max_r=int(math.ceil(6.0 * px_per_mm)))
    # Include outer 4 board edges as die-cut pressed borders
    yy, xx = np.ogrid[:h, :w]
    border_px = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)).astype(np.float32)
    d_px = np.minimum(d_px, border_px)
    d_mm = d_px / px_per_mm

    # Save crisp preview of the organic cut pattern (thin clean dark line on white)
    vis = np.clip((d_mm - 0.14) / 0.18, 0.0, 1.0)
    save_raw_png(np.stack((vis, vis, vis), axis=-1), out_cutvis, depth="8")

    # 2. Exact connected piece labeling (dilate 1px seam to 3px strictly for 4-conn separation)
    barrier = dilate_bool_3x3(seam_1px)
    labels, n_raw = label_connected_pieces(~barrier)
    # Absorb any 1-pixel acute-junction nook enclosed by 3x3 dilation into parent piece
    counts = np.bincount(labels.ravel())
    valid_ids = np.nonzero(counts[1:] >= 500)[0] + 1
    n_pieces = len(valid_ids)
    remap = np.zeros(n_raw + 1, dtype=np.int32)
    remap[valid_ids] = np.arange(1, n_pieces + 1, dtype=np.int32)
    labels = remap[labels]
    labels_full = dilate_labels_voronoi(labels, steps=4)
    print(f"[v2-organic] {w}x{h} ({px_per_mm:.2f} px/mm): target={cols*rows}, found={n_pieces} pieces (raw={n_raw}) in {time.time()-t0:.2f}s")
    assert n_pieces == cols * rows, f"Expected {cols*rows} pieces, got {n_pieces}!"

    rng = np.random.default_rng(202609)

    # Real-photo calibrated per-piece micro-tilt (±0.62° std, clamped ±1.25°!)
    # Matches crop5 where individual adjacent pieces catch distinct overhead/window reflections!
    tilt_x_lut = np.zeros(n_pieces + 1, dtype=np.float32)
    tilt_y_lut = np.zeros(n_pieces + 1, dtype=np.float32)
    rough_lut = np.full(n_pieces + 1, 0.30, dtype=np.float32)
    amp_lut = np.ones(n_pieces + 1, dtype=np.float32)

    tilt_x_lut[1:] = np.clip(rng.normal(0.0, 0.0110, n_pieces), -0.022, 0.022)
    tilt_y_lut[1:] = np.clip(rng.normal(0.0, 0.0110, n_pieces), -0.022, 0.022)
    rough_lut[1:] = np.clip(rng.normal(0.305, 0.022, n_pieces), 0.26, 0.36)
    amp_lut[1:] = np.clip(rng.normal(1.0, 0.07, n_pieces), 0.86, 1.14)

    # Low-frequency subtle paperboard waviness (wavelength ~12mm)
    ch, cw = max(8, h // 48), max(8, w // 48)
    cn = rng.normal(0.0, 1.0, (ch, cw)).astype(np.float32)
    low_n = np.repeat(np.repeat(cn, int(math.ceil(h / ch)), axis=0), int(math.ceil(w / cw)), axis=1)[:h, :w]
    low_n = gaussian_blur_2d(low_n, sigma=11.0)
    low_n /= (np.std(low_n) + 1e-6)

    # 3. V2 REAL-PRODUCT STEEL-DIE HEIGHT PROFILE H_mm (calibrated to crop3/crop4/crop5!):
    #    - Hairline snug interlocking cut slit (d < 0.13mm): crisp micro-seam drop
    #    - Tight, tactile rolled die-pressed lip: R_shoulder = 0.96mm, A_shoulder = 0.25mm, p = 2.65
    #      -> Center ~80% of each piece stays CLEAN & SMOOTH (no puffy quilted pillow look!)
    #      -> Outer ~0.96mm rolls crisply down into the seam, catching delicate silvery/white
    #         specular rim glints on dark areas & clean soft shadow edge on bright areas!
    #    - Whisper-subtle cardboard center cushion (0.028mm over 5.5mm — organic, NOT bloated!)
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
    # Light anti-aliasing smooth (sigma = 0.85 px = 0.11mm) preserves crisp rolled lip with zero jaggies!
    h_smooth = gaussian_blur_2d(h_mm, sigma=0.85)

    # 4. Isotropic 3x3 Scharr gradient -> exact surface normal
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

    # Subtle coated photographic paperboard micro-grain (tactile, not glassy plastic!)
    raw_n = rng.normal(0.0, 1.0, (h, w)).astype(np.float32)
    fine_n = gaussian_blur_2d(raw_n, sigma=0.75)
    med_n = gaussian_blur_2d(raw_n, sigma=2.40)
    paper_h = fine_n * 0.0085 + med_n * 0.0075
    paper_p = np.pad(paper_h, 1, mode="edge")
    fn_x = (paper_p[1:-1, 2:] - paper_p[1:-1, :-2])
    fn_y = (paper_p[2:, 1:-1] - paper_p[:-2, 1:-1])

    nx = -dh_dx + tx + fn_x
    ny = -dh_dy + ty + fn_y
    nz = np.ones_like(nx, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    normal_rgb = np.stack((nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5), axis=-1)

    # 5. Snug Hairline Micro-Crevice AO (ONLY inside d < 0.28mm — clean, crisp, ZERO heavy dark bands!)
    u_ao = np.clip(d_mm / 0.28, 0.0, 1.0)
    ao = 0.40 + 0.60 * (1.0 - (1.0 - u_ao) ** 2.4)
    ao = gaussian_blur_2d(ao.astype(np.float32), sigma=0.50)
    ao_rgb = np.stack((ao, ao, ao), axis=-1)

    # 6. Authentic Semi-Gloss Coated Photo-Paperboard Roughness (~0.27..0.35 on face, ~0.78 in micro-slit)
    paper_r = rough_lut[labels_full] + 0.018 * np.clip(fine_n, -2.0, 2.0)
    slit_r = np.where(d_mm < 0.16, 0.78 - 0.48 * np.clip(d_mm / 0.16, 0.0, 1.0), 0.0)
    rough_map = np.clip(np.maximum(paper_r, slit_r), 0.24, 0.85)
    rough_rgb = np.stack((rough_map, rough_map, rough_map), axis=-1)

    save_raw_png(normal_rgb, out_norm, depth="16")
    save_raw_png(ao_rgb, out_ao, depth="8")
    save_raw_png(rough_rgb, out_rough, depth="8")
    print(f"[v2-organic] Saved V2 16-bit normal + AO + roughness in {time.time()-t0:.2f}s")


# ---------------------------------------------------------------------------
# 3. Blender Cycles GPU Renderer
# ---------------------------------------------------------------------------

def lin(c):
    def _ch(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (_ch(c[0]), _ch(c[1]), _ch(c[2]))


def lin4(c, a=1.0):
    r, g, b = lin(c)
    return (r, g, b, a)


def bsdf_of(mat):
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


def mat_v2_real_cardboard(art_path: Path, norm_path: Path, ao_path: Path, rough_path: Path):
    m = bpy.data.materials.new("PuzzleTop_V2_Real")
    b = bsdf_of(m)
    nt = m.node_tree

    art = nt.nodes.new("ShaderNodeTexImage")
    art.image = bpy.data.images.load(str(art_path), check_existing=True)
    art.extension = "EXTEND"

    ao = nt.nodes.new("ShaderNodeTexImage")
    aoi = bpy.data.images.load(str(ao_path), check_existing=True)
    aoi.colorspace_settings.name = "Non-Color"
    ao.image = aoi
    ao.extension = "EXTEND"

    mul = mix_rgba(nt, "MULTIPLY", 1.0)
    nt.links.new(art.outputs["Color"], mul.inputs["A"])
    nt.links.new(ao.outputs["Color"], mul.inputs["B"])
    nt.links.new(mul.outputs["Result"], b.inputs["Base Color"])

    rtex = nt.nodes.new("ShaderNodeTexImage")
    ri = bpy.data.images.load(str(rough_path), check_existing=True)
    ri.colorspace_settings.name = "Non-Color"
    rtex.image = ri
    rtex.extension = "EXTEND"
    nt.links.new(rtex.outputs["Color"], b.inputs["Roughness"])

    # Real Printify semi-gloss photographic laminate sheen (matching real photo crop3/crop4/crop5!)
    set_in(b, "Specular IOR Level", 0.45)
    set_in(b, "Coat Weight", 0.26)
    set_in(b, "Coat Roughness", 0.24)

    ntex = nt.nodes.new("ShaderNodeTexImage")
    ni = bpy.data.images.load(str(norm_path), check_existing=True)
    ni.colorspace_settings.name = "Non-Color"
    ntex.image = ni
    ntex.extension = "EXTEND"

    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.space = "TANGENT"
    nmap.inputs["Strength"].default_value = 1.0
    nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], b.inputs["Normal"])
    if "Coat Normal" in b.inputs:
        nt.links.new(nmap.outputs["Normal"], b.inputs["Coat Normal"])
    return m


def mat_natural_cardboard_edge():
    """Natural raw uncoated cardboard core color ('kartonun kendi rengi')."""
    m = bpy.data.materials.new("RawCardboardEdge")
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 340.0
    n.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    mix = mix_rgba(nt, "MIX")
    # Clean natural pale warm-cream/off-white raw paperboard (matches real product photo & 08.jpg!)
    mix.inputs["A"].default_value = lin4((0.80, 0.77, 0.72))
    mix.inputs["B"].default_value = lin4((0.68, 0.64, 0.58))
    nt.links.new(n.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    set_in(b, "Roughness", 0.88)
    set_in(b, "Specular IOR Level", 0.12)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.18
    bump.inputs["Distance"].default_value = 0.00035
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_oak_table():
    m = bpy.data.materials.new("WarmBirchTable")
    b = bsdf_of(m)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (2.5, 18.0, 2.5)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 4.2
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.58
    noise.inputs["Distortion"].default_value = 0.65
    nt.links.new(mp.outputs["Vector"], noise.inputs["Vector"])
    mix = mix_rgba(nt, "MIX")
    mix.inputs["A"].default_value = lin4((0.83, 0.76, 0.66))
    mix.inputs["B"].default_value = lin4((0.72, 0.63, 0.52))
    nt.links.new(noise.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    set_in(b, "Roughness", 0.62)
    set_in(b, "Specular IOR Level", 0.25)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.04
    bump.inputs["Distance"].default_value = 0.0005
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def add_light(name, loc, target, energy, sx, sy=None, color=(1.0, 0.99, 0.97)):
    ld = bpy.data.lights.new(name, type="AREA")
    ld.energy = energy
    ld.color = color
    ld.shape = "RECTANGLE" if sy else "SQUARE"
    ld.size = sx
    if sy:
        ld.size_y = sy
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = Vector(loc)
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def add_cam(name, loc, target, lens=65.0):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.sensor_width = 36.0
    cd.dof.use_dof = False
    ob = bpy.data.objects.new(name, cd)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = Vector(loc)
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def setup_scene(samples=64):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.render.engine = "CYCLES"
    sc.cycles.use_denoising = True
    sc.cycles.samples = samples
    sc.cycles.max_bounces = 6
    sc.render.resolution_x = 920
    sc.render.resolution_y = 920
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

    w = bpy.data.worlds.new("StudioWorld")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = lin4((0.94, 0.93, 0.91))
        bg.inputs["Strength"].default_value = 0.26

    bpy.ops.mesh.primitive_plane_add(size=2.4, location=(0, 0, 0))
    bpy.context.active_object.data.materials.append(mat_oak_table())

    # Exact same lighting as V1 so V1 vs V2 comparison is 100% fair!
    add_light("WindowKey", loc=(-0.56, 0.24, 0.30), target=(0.0, 0.0, 0.002),
              energy=28.0, sx=0.38, sy=0.24, color=(1.0, 0.97, 0.92))
    add_light("SkyFill", loc=(0.15, -0.25, 0.78), target=(0.0, 0.0, 0.0),
              energy=16.0, sx=1.10, sy=0.90, color=(0.94, 0.97, 1.0))
    add_light("WarmBounce", loc=(0.60, -0.10, 0.22), target=(0.0, 0.0, 0.0),
              energy=4.0, sx=0.65, sy=0.40, color=(1.0, 0.98, 0.95))
    return sc


def make_board(mat_top, mat_edge):
    W, H, T = DIM_252
    me = bpy.data.meshes.new("PuzzleBoard_V2")
    ob = bpy.data.objects.new("PuzzleBoard_V2", me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    vs = [
        bm.verts.new((-W / 2, -H / 2, T)),
        bm.verts.new((W / 2, -H / 2, T)),
        bm.verts.new((W / 2, H / 2, T)),
        bm.verts.new((-W / 2, H / 2, T)),
    ]
    bm.faces.new(vs)
    bm.to_mesh(me)
    bm.free()

    me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for li, c in zip(me.polygons[0].loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv[li].uv = c

    me.materials.append(mat_top)
    me.materials.append(mat_edge)

    sol = ob.modifiers.new("Sol", type="SOLIDIFY")
    sol.thickness = T
    sol.offset = -1.0
    sol.material_offset = 1
    sol.material_offset_rim = 1

    bv = ob.modifiers.new("EdgePress", type="BEVEL")
    bv.width = 0.00032  # crisp subtle 0.32mm die-pressed edge softening on 2.0mm board
    bv.segments = 3
    bv.limit_method = "ANGLE"
    return ob


def main():
    norm_p = OUT_DIR / "v2_normal_252.png"
    ao_p = OUT_DIR / "v2_ao_252.png"
    rough_p = OUT_DIR / "v2_rough_252.png"
    cutvis_p = OUT_DIR / "v2_organic_cutmap_252.png"

    build_v2_organic_pillow_maps(2600, 2042, 18, 14, DIM_252[0] * 1000.0,
                                 norm_p, ao_p, rough_p, cutvis_p)

    sc = setup_scene(samples=64)
    edge_mat = mat_natural_cardboard_edge()
    v2_mat = mat_v2_real_cardboard(ART_DOG_4X, norm_p, ao_p, rough_p)
    make_board(v2_mat, edge_mat)

    # Exact same 2 cameras as V1 + 3rd dark-area & whole-board tabletop check!
    cam_hero = add_cam("CamHero", loc=(0.14, -0.34, 0.25), target=(0.03, -0.01, 0.001), lens=65.0)
    cam_macro = add_cam("CamMacro", loc=(0.06, -0.17, 0.115), target=(0.005, 0.005, 0.002), lens=105.0)
    cam_table = add_cam("CamTable", loc=(0.0, -0.32, 0.44), target=(0.0, -0.005, 0.001), lens=55.0)

    t1 = time.time()
    for cam, fn in ((cam_hero, "v2_hero.png"), (cam_macro, "v2_macro.png"), (cam_table, "v2_tabletop.png")):
        sc.camera = cam
        sc.render.filepath = str(OUT_DIR / fn)
        bpy.ops.render.render(write_still=True)

    print(f"[v2-organic] All 3 V2 renders done in {time.time()-t1:.2f}s")


if __name__ == "__main__":
    main()
