"""Printify-Exact 0 CU Photometric Fabric/Textile Wrap Engine.

Renders 2D textile designs onto real Printify blanket photography (Woven Blanket,
Velveteen Plush, Sherpa Fleece, and Sunlit Sofa throws) locally using NumPy, Pillow,
and SciPy without consuming Colab CU.
"""
from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image
from scipy.ndimage import (
    binary_erosion,
    binary_fill_holes,
    gaussian_filter,
    label,
    map_coordinates,
    median_filter,
    sobel,
)

TEMPLATES: list[dict[str, str]] = [
    {
        "id": "woven_flatlay",
        "label": "Woven · 4-Kenar Püsküllü Düz Serim",
        "product_type": "Woven Blanket",
        "default_material": "woven",
        "rel_path": "woven/03_67179ea01cae75dbb50ff7d2.jpg",
        "description": (
            "Printify 2048×2048 resmi Woven düz serim — 4 kenarlı çok renkli "
            "dokuma püskülü tasarım paletine göre otomatik boyanır."
        ),
    },
    {
        "id": "plush_model",
        "label": 'Velveteen Plush · 50×60" İnsan Ölçeği',
        "product_type": "Velveteen Plush",
        "default_material": "plush",
        "rel_path": "velveteen_plush/01_66d5cc9c071dc748fa087e03.jpg",
        "description": (
            'Printify 2048×2048 model tutuşlu şablon — gerçek 50×60" ölçek, '
            "eller ve kafa %100 korunur."
        ),
    },
    {
        "id": "plush_bed",
        "label": "Velveteen Plush · Yatak Ucu (Çift Dikiş)",
        "product_type": "Velveteen Plush",
        "default_material": "plush",
        "rel_path": "velveteen_plush/09_699fef2b9f24184d4a06da70.jpg",
        "description": (
            "Printify 2048×2048 yatak ucu şablonu — perspektif + kenar dikiş "
            "takibi ve kırışıklık deplasmanı."
        ),
    },
    {
        "id": "sofa_plush",
        "label": "Koltuk Üstü Yaşam Alanı (Plush / Woven)",
        "product_type": "Plush / Woven",
        "default_material": "plush",
        "rel_path": "custom/sofa_plush_master.jpg",
        "description": (
            "Gün ışıklı koltuk üstü şablonu — sıcak pencere ışığı transferi "
            "ve minder kıvrımı derinliği."
        ),
    },
]

_TEMPLATE_BY_ID: dict[str, dict[str, str]] = {t["id"]: t for t in TEMPLATES}


def templates_root(workspace_root: Path) -> Path:
    """Return directory containing Printify and custom blanket master photos."""
    return workspace_root / "_library" / "printify_blanket_refs"


def list_templates(workspace_root: Path) -> list[dict[str, Any]]:
    """List available fabric wrap templates with master presence status."""
    root = templates_root(workspace_root)
    items: list[dict[str, Any]] = []
    for tpl in TEMPLATES:
        master_path = root / tpl["rel_path"]
        items.append(
            {
                "id": tpl["id"],
                "label": tpl["label"],
                "product_type": tpl["product_type"],
                "default_material": tpl["default_material"],
                "description": tpl["description"],
                "available": master_path.is_file(),
            }
        )
    return items


def _compute_homography(src_pts: np.ndarray, dst_pts: np.ndarray) -> np.ndarray:
    """Compute 3x3 perspective transform matrix mapping destination to source."""
    rows = []
    for (x, y), (u, v) in zip(dst_pts, src_pts):
        rows.append([-x, -y, -1, 0, 0, 0, x * u, y * u, u])
        rows.append([0, 0, 0, -x, -y, -1, x * v, y * v, v])
    mat = np.array(rows, dtype=np.float64)
    _, _, vt = np.linalg.svd(mat)
    return vt[-1].reshape(3, 3)


def _prepare_design(design_path: Path, material: str) -> np.ndarray:
    """Load and pre-soften design image according to plush vs woven yarn physics."""
    d_arr = np.asarray(Image.open(design_path).convert("RGB"), dtype=np.float32) / 255.0
    ink_sigma = 0.50 if material == "plush" else 0.42
    d_soft = np.stack(
        [gaussian_filter(d_arr[:, :, c], sigma=ink_sigma) for c in range(3)],
        axis=-1,
    )
    if material == "woven":
        # Woven jacquard cotton yarns do not reach pure #000 black; soften saturation slightly.
        d_luma = 0.299 * d_soft[:, :, 0] + 0.587 * d_soft[:, :, 1] + 0.114 * d_soft[:, :, 2]
        d_soft = d_soft * 0.90 + d_luma[:, :, None] * 0.06 + 0.045
    return d_soft


def _photometric_blend(
    rgb: np.ndarray,
    warped: np.ndarray,
    alpha: np.ndarray,
    material: str,
    *,
    seed: int = 7,
    sheen_woven: float = 0.11,
    sheen_plush: float = 0.06,
    tex_woven: float = 1.15,
    tex_plush: float = 0.45,
    tint_weight: float = 0.28,
    weave_pattern: bool = False,
) -> np.ndarray:
    """Apply split-lighting AO multiply, highlight sheen, color-temp transfer, micro-texture, and grain."""
    h, w, _ = rgb.shape
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    pts = luma[alpha > 0.65]
    base_white = float(np.percentile(pts, 65)) if len(pts) else 0.88
    rel_light = luma / max(0.2, base_white)

    ao = np.clip(rel_light, 0.40, 1.03)
    ao = (1.0 - 0.94) + 0.94 * ao
    sheen_mask = np.clip((rel_light - 0.92) / 0.20, 0.0, 1.0)
    sheen_boost = sheen_mask * (sheen_woven if material == "woven" else sheen_plush)

    smooth_rgb = np.stack([gaussian_filter(rgb[:, :, c], sigma=28.0) for c in range(3)], axis=-1)
    smooth_luma = np.maximum(
        0.15,
        0.299 * smooth_rgb[:, :, 0] + 0.587 * smooth_rgb[:, :, 1] + 0.114 * smooth_rgb[:, :, 2],
    )
    tint_ratio = np.clip(smooth_rgb / smooth_luma[:, :, None], 0.88, 1.12)

    lit = warped * ao[:, :, None] * ((1.0 - tint_weight) + tint_weight * tint_ratio)
    lit = lit + sheen_boost[:, :, None] * (1.0 - lit * 0.55)

    micro_tex = luma - gaussian_filter(luma, sigma=1.4)
    tex_gain = tex_woven if material == "woven" else tex_plush
    lit = lit + micro_tex[:, :, None] * tex_gain

    if weave_pattern and material == "woven":
        weave_x = np.sin(np.arange(w, dtype=np.float32)[None, :] * 1.9) * 0.008
        weave_y = np.sin(np.arange(h, dtype=np.float32)[:, None] * 1.9) * 0.008
        lit = lit + (weave_x + weave_y)[:, :, None]

    rng = np.random.default_rng(seed)
    grain = rng.normal(0.0, 0.0038, size=(h, w, 1)).astype(np.float32)
    lit = np.clip(lit + grain, 0.0, 1.0)
    return rgb * (1.0 - alpha[:, :, None]) + lit * alpha[:, :, None]


def _render_woven_flatlay(master_path: Path, design_path: Path, material: str) -> Image.Image:
    """Render onto Printify Woven Blanket 03 flatlay with 4-sided palette-matched cotton fringe."""
    master = Image.open(master_path).rotate(90, expand=True).convert("RGB")
    rgb = np.asarray(master, dtype=np.float32) / 255.0
    h, w, _ = rgb.shape
    sx_ref, sy_ref = w / 2048.0, h / 2048.0

    d_arr = _prepare_design(design_path, material)
    dh, dw, _ = d_arr.shape

    x1, x2 = 392.0 * sx_ref, 1656.0 * sx_ref
    y1, y2 = 250.0 * sy_ref, 1800.0 * sy_ref
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (xx - x1) / max(1.0, x2 - x1)
    v = (yy - y1) / max(1.0, y2 - y1)

    inside = (u >= 0.0) & (u <= 1.0) & (v >= 0.0) & (v <= 1.0)
    edge_d = np.where(
        inside,
        np.minimum(np.minimum(u, 1.0 - u) * (x2 - x1), np.minimum(v, 1.0 - v) * (y2 - y1)),
        0.0,
    )
    alpha = gaussian_filter(np.clip((edge_d - 1.5) / 4.5, 0.0, 1.0), sigma=0.8)

    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    relief = gaussian_filter(luma - gaussian_filter(luma, sigma=36.0), sigma=8.0)
    dx = 3.0 * np.tanh((-sobel(relief, axis=1) / 8.0) * 6.0)
    dy = 2.0 * np.tanh((-sobel(relief, axis=0) / 8.0) * 4.0)

    src_x = np.clip(u * (dw - 1) + dx * (dw / max(1.0, x2 - x1)), 0.0, dw - 1)
    src_y = np.clip(v * (dh - 1) + dy * (dh / max(1.0, y2 - y1)), 0.0, dh - 1)
    warped = np.stack(
        [map_coordinates(d_arr[:, :, c], [src_y, src_x], order=1, mode="nearest") for c in range(3)],
        axis=-1,
    )

    comp = _photometric_blend(rgb, warped, alpha, material=material, seed=21)

    bg = np.array([186.0 / 255.0, 186.0 / 255.0, 167.0 / 255.0], dtype=np.float32)
    dist_bg = np.abs(rgb - bg[None, None, :]).mean(axis=2)
    outer_box = (
        (xx >= 320.0 * sx_ref)
        & (xx <= 1720.0 * sx_ref)
        & (yy >= 165.0 * sy_ref)
        & (yy <= 1875.0 * sy_ref)
    )
    fringe_mask = outer_box & (~inside) & (dist_bg > 0.085)

    clamped_x = np.clip(np.clip(u, 0.0, 1.0) * (dw - 1), 0.0, dw - 1)
    clamped_y = np.clip(np.clip(v, 0.0, 1.0) * (dh - 1), 0.0, dh - 1)
    border_col = np.stack(
        [map_coordinates(d_arr[:, :, c], [clamped_y, clamped_x], order=1, mode="nearest") for c in range(3)],
        axis=-1,
    )
    recolored_fringe = np.clip(luma[:, :, None] * (0.45 + 0.70 * border_col), 0.0, 1.0)
    f_alpha = gaussian_filter(fringe_mask.astype(np.float32), sigma=0.7)
    comp = comp * (1.0 - f_alpha[:, :, None]) + recolored_fringe * f_alpha[:, :, None]
    return Image.fromarray((np.clip(comp, 0.0, 1.0) * 255.0).astype(np.uint8))


def _render_plush_bed(master_path: Path, design_path: Path, material: str) -> Image.Image:
    """Render onto Printify Velveteen Plush 09 bedroom throw preserving double-needle stitching."""
    rgb = np.asarray(Image.open(master_path).convert("RGB"), dtype=np.float32) / 255.0
    h, w, _ = rgb.shape
    sx_ref, sy_ref = w / 2048.0, h / 2048.0

    d_arr = _prepare_design(design_path, material)
    dh, dw, _ = d_arr.shape

    dst_pts = np.array(
        [
            [636.0 * sx_ref, 550.0 * sy_ref],
            [1422.0 * sx_ref, 588.0 * sy_ref],
            [1560.0 * sx_ref, 1654.0 * sy_ref],
            [282.0 * sx_ref, 1660.0 * sy_ref],
        ],
        dtype=np.float64,
    )
    src_pts = np.array([[0, 0], [dw - 1, 0], [dw - 1, dh - 1], [0, dh - 1]], dtype=np.float64)
    hom = _compute_homography(src_pts, dst_pts)

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    denom = hom[2, 0] * xx + hom[2, 1] * yy + hom[2, 2]
    denom = np.where(np.abs(denom) < 1e-8, 1e-8, denom)
    ux = (hom[0, 0] * xx + hom[0, 1] * yy + hom[0, 2]) / denom / max(1.0, dw - 1)
    vy = (hom[1, 0] * xx + hom[1, 1] * yy + hom[1, 2]) / denom / max(1.0, dh - 1)

    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    gx09 = np.abs(np.diff(luma, axis=1, prepend=luma[:, :1]))

    y_start = max(0, min(h - 2, int(round(565 * sy_ref))))
    y_end = max(y_start + 1, min(h, int(round(1650 * sy_ref))))
    win_pad = max(4, int(round(24 * sx_ref)))

    lx_curve = np.full(h, np.nan, dtype=np.float64)
    rx_curve = np.full(h, np.nan, dtype=np.float64)
    for y in range(y_start, y_end):
        t = (y - y_start) / max(1.0, float(y_end - y_start))
        est_l = (636.0 + t * (282.0 - 636.0)) * sx_ref
        est_r = (1422.0 + t * (1560.0 - 1422.0)) * sx_ref
        l_w1 = max(0, min(w - 2, int(est_l - win_pad)))
        l_w2 = max(l_w1 + 1, min(w, int(est_l + win_pad)))
        r_w1 = max(0, min(w - 2, int(est_r - win_pad)))
        r_w2 = max(r_w1 + 1, min(w, int(est_r + win_pad)))
        lx_curve[y] = l_w1 + int(np.argmax(gx09[y, l_w1:l_w2]))
        rx_curve[y] = r_w1 + int(np.argmax(gx09[y, r_w1:r_w2]))

    med_k = max(3, int(round(35 * sy_ref)))
    if med_k % 2 == 0:
        med_k += 1
    lx_clean = gaussian_filter(median_filter(lx_curve[y_start:y_end].astype(np.float32), size=med_k), sigma=18.0 * sy_ref)
    rx_clean = gaussian_filter(median_filter(rx_curve[y_start:y_end].astype(np.float32), size=med_k), sigma=18.0 * sy_ref)
    ux_row = np.zeros_like(ux)
    ux_row[y_start:y_end, :] = (xx[y_start:y_end, :] - lx_clean[:, None]) / np.maximum(1.0, (rx_clean - lx_clean)[:, None])
    ux_blended = np.where((yy >= y_start) & (yy < y_end), 0.30 * ux + 0.70 * ux_row, ux)

    inside_quad = (ux_blended >= 0.002) & (ux_blended <= 0.998) & (vy >= 0.002) & (vy <= 0.998)
    scale_px = 1100.0 * min(sx_ref, sy_ref)
    edge_d = np.where(
        inside_quad,
        np.minimum(np.minimum(ux_blended, 1.0 - ux_blended) * scale_px, np.minimum(vy, 1.0 - vy) * scale_px),
        0.0,
    )
    alpha = gaussian_filter(np.clip((edge_d - 2.0) / 5.0, 0.0, 1.0), sigma=0.9)

    relief = gaussian_filter(luma - gaussian_filter(luma, sigma=45.0), sigma=8.5)
    dx = 5.0 * np.tanh((-sobel(relief, axis=1) / 8.0) * 60.0 / 5.0)
    dy = 3.5 * np.tanh((-sobel(relief, axis=0) / 8.0) * 40.0 / 3.5)
    interior = np.clip(edge_d / 18.0, 0.0, 1.0)

    sx = np.clip(ux_blended * (dw - 1) + dx * interior, 0.0, dw - 1).astype(np.float32)
    sy = np.clip(vy * (dh - 1) + dy * interior, 0.0, dh - 1).astype(np.float32)
    warped = np.stack(
        [map_coordinates(d_arr[:, :, c], [sy, sx], order=1, mode="nearest") for c in range(3)],
        axis=-1,
    )

    comp = _photometric_blend(rgb, warped, alpha.astype(np.float32), material=material, seed=22)
    return Image.fromarray((np.clip(comp, 0.0, 1.0) * 255.0).astype(np.uint8))


def _render_plush_model(master_path: Path, design_path: Path, material: str) -> Image.Image:
    """Render onto Printify Velveteen Plush 01 model-held blanket keeping hands/face untouched."""
    rgb = np.asarray(Image.open(master_path).convert("RGB"), dtype=np.float32) / 255.0
    h, w, _ = rgb.shape
    sx_ref, sy_ref = w / 2048.0, h / 2048.0

    d_arr = _prepare_design(design_path, material)
    dh, dw, _ = d_arr.shape

    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    sat = rgb.max(axis=2) - rgb.min(axis=2)

    raw_cloth = (luma > 0.81) & (sat < 0.065)
    raw_cloth[: int(round(200 * sy_ref)), :] = False
    raw_cloth[int(round(1878 * sy_ref)) :, :] = False
    raw_cloth[:, : int(round(458 * sx_ref))] = False
    raw_cloth[:, int(round(1558 * sx_ref)) :] = False

    lbl, nlbl = label(raw_cloth)
    if nlbl > 0:
        counts = np.bincount(lbl.ravel())
        counts[0] = 0
        raw_cloth = lbl == int(np.argmax(counts))
    raw_cloth = binary_fill_holes(raw_cloth)
    cloth_mask = binary_erosion(raw_cloth, iterations=max(1, int(round(3 * min(sx_ref, sy_ref))))).astype(np.float32)
    alpha = gaussian_filter(cloth_mask, sigma=1.1)

    y_start = max(0, int(round(210 * sy_ref)))
    y_end = min(h, int(round(1870 * sy_ref)))
    x_min = max(0, int(round(455 * sx_ref)))
    x_max = min(w, int(round(1560 * sx_ref)))

    lx = np.full(h, 505.0 * sx_ref, dtype=np.float32)
    rx = np.full(h, 1528.0 * sx_ref, dtype=np.float32)
    min_span = max(8, int(round(80 * sx_ref)))
    for y in range(y_start, y_end):
        hits = np.where(raw_cloth[y, x_min:x_max])[0]
        if len(hits) > min_span:
            lx[y] = float(x_min + hits[0])
            rx[y] = float(x_min + hits[-1])
    med_k = max(3, int(round(35 * sy_ref)))
    if med_k % 2 == 0:
        med_k += 1
    lx[y_start:y_end] = gaussian_filter(median_filter(lx[y_start:y_end], size=med_k), sigma=20.0 * sy_ref)
    rx[y_start:y_end] = gaussian_filter(median_filter(rx[y_start:y_end], size=med_k), sigma=20.0 * sy_ref)

    xs_fit = np.array([470.0 * sx_ref, 1010.0 * sx_ref, 1536.0 * sx_ref])
    ys_fit = np.array([338.0 * sy_ref, 396.0 * sy_ref, 212.0 * sy_ref])
    poly_top = np.poly1d(np.polyfit(xs_fit, ys_fit, 2))
    ty = poly_top(np.arange(w, dtype=np.float32)).astype(np.float32)

    by = np.full(w, 1830.0 * sy_ref, dtype=np.float32)
    bx_start = max(0, int(round(460 * sx_ref)))
    bx_end = min(w, int(round(1555 * sx_ref)))
    by_top = max(0, int(round(400 * sy_ref)))
    by_bot = min(h, int(round(1875 * sy_ref)))
    min_col_hits = max(10, int(round(100 * sy_ref)))
    for x in range(bx_start, bx_end):
        hits = np.where(raw_cloth[by_top:by_bot, x])[0]
        if len(hits) > min_col_hits:
            by[x] = float(by_top + hits[-1])
    med_kx = max(3, int(round(35 * sx_ref)))
    if med_kx % 2 == 0:
        med_kx += 1
    by[bx_start:bx_end] = gaussian_filter(median_filter(by[bx_start:bx_end], size=med_kx), sigma=20.0 * sx_ref)

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = np.clip((xx - lx[:, None]) / np.maximum(1.0, rx[:, None] - lx[:, None]), 0.0, 1.0)
    v = np.clip((yy - ty[None, :]) / np.maximum(1.0, by[None, :] - ty[None, :]), 0.0, 1.0)

    relief = gaussian_filter(luma - gaussian_filter(luma, sigma=50.0), sigma=8.0)
    dx = 6.0 * np.tanh((-sobel(relief, axis=1) / 8.0) * 62.0 / 6.0)
    dy = 4.0 * np.tanh((-sobel(relief, axis=0) / 8.0) * 40.0 / 4.0)

    sx = np.clip(u * (dw - 1) + dx, 0.0, dw - 1)
    sy = np.clip(v * (dh - 1) + dy, 0.0, dh - 1)
    warped = np.stack(
        [map_coordinates(d_arr[:, :, c], [sy, sx], order=1, mode="nearest") for c in range(3)],
        axis=-1,
    )

    comp = _photometric_blend(rgb, warped, alpha, material=material, seed=23)
    return Image.fromarray((np.clip(comp, 0.0, 1.0) * 255.0).astype(np.uint8))


def _clean_curve(vals: np.ndarray, y1: int, y2: int, med_k: int = 25, sigma: float = 20.0) -> np.ndarray:
    sub = median_filter(vals[y1:y2].astype(np.float32), size=med_k, mode="nearest")
    out = vals.copy()
    out[y1:y2] = gaussian_filter(sub, sigma=sigma, mode="nearest")
    return out


def _detect_sofa_bounds(rgb255: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Detect stitched sofa blanket edges on the sunlit sofa master (native 896x1200, scales proportionally)."""
    h, w, _ = rgb255.shape
    sx_ref, sy_ref = w / 896.0, h / 1200.0
    luma = 0.299 * rgb255[:, :, 0] + 0.587 * rgb255[:, :, 1] + 0.114 * rgb255[:, :, 2]
    gx = np.abs(np.diff(luma, axis=1, prepend=luma[:, :1]))
    gy = np.abs(np.diff(luma, axis=0, prepend=luma[:1, :]))

    lx = np.full(h, 380.0 * sx_ref, dtype=np.float32)
    rx = np.full(h, 818.0 * sx_ref, dtype=np.float32)
    y_start = max(0, int(round(432 * sy_ref)))
    y_end = min(h, int(round(998 * sy_ref)))
    for y in range(y_start, y_end):
        y_nom = y / max(1e-6, sy_ref)
        if y_nom < 645:
            x1_l, x2_l = 372, 422
        elif y_nom < 740:
            x1_l, x2_l = 338, 412
        else:
            x1_l, x2_l = 330, 368
        lx1 = max(0, min(w - 2, int(round(x1_l * sx_ref))))
        lx2 = max(lx1 + 1, min(w, int(round(x2_l * sx_ref))))
        lx[y] = float(np.argmax(gx[y, lx1:lx2]) + lx1)

        x1_r, x2_r = (782, 830) if y_nom < 660 else (815, 862)
        rx1 = max(0, min(w - 2, int(round(x1_r * sx_ref))))
        rx2 = max(rx1 + 1, min(w, int(round(x2_r * sx_ref))))
        rx[y] = float(np.argmax(gx[y, rx1:rx2]) + rx1)

    med_ky = max(3, int(round(21 * sy_ref)))
    if med_ky % 2 == 0:
        med_ky += 1
    lx = _clean_curve(lx, y_start, y_end, med_k=med_ky, sigma=12.0 * sy_ref) + 1.5 * sx_ref
    rx = _clean_curve(rx, y_start, y_end, med_k=med_ky, sigma=12.0 * sy_ref) - 1.5 * sx_ref

    ty = np.full(w, 438.0 * sy_ref, dtype=np.float32)
    by = np.full(w, 988.0 * sy_ref, dtype=np.float32)
    x_start = max(0, int(round(330 * sx_ref)))
    x_end = min(w, int(round(862 * sx_ref)))
    by_y1 = max(0, min(h - 2, int(round(965 * sy_ref))))
    by_y2 = max(by_y1 + 1, min(h, int(round(1008 * sy_ref))))
    ty_y1 = max(0, min(h - 2, int(round(426 * sy_ref))))
    ty_y2 = max(ty_y1 + 1, min(h, int(round(465 * sy_ref))))
    for x in range(x_start, x_end):
        col = luma[by_y1:by_y2, x]
        drops = np.where(col < 145.0)[0]
        if len(drops):
            by[x] = float(by_y1 + drops[0]) - 2.0 * sy_ref
        else:
            by[x] = float(np.argmax(gy[by_y1:by_y2, x]) + by_y1) - 2.0 * sy_ref
        top_hits = np.where(luma[ty_y1:ty_y2, x] > 180.0)[0]
        if len(top_hits):
            ty[x] = float(ty_y1 + top_hits[0]) + 1.5 * sy_ref

    med_kx = max(3, int(round(17 * sx_ref)))
    if med_kx % 2 == 0:
        med_kx += 1
    ty = _clean_curve(ty, x_start, x_end, med_k=med_kx, sigma=12.0 * sx_ref)
    by = _clean_curve(by, x_start, x_end, med_k=med_kx, sigma=12.0 * sx_ref)
    return lx, rx, ty, by


def _render_sofa_plush(master_path: Path, design_path: Path, material: str) -> Image.Image:
    """Render onto sunlit studio sofa throw with cushion foreshortening and warm window light transfer."""
    rgb = np.asarray(Image.open(master_path).convert("RGB"), dtype=np.float32) / 255.0
    h, w, _ = rgb.shape
    sx_ref, sy_ref = w / 896.0, h / 1200.0

    d_arr = _prepare_design(design_path, material)
    dh, dw, _ = d_arr.shape

    lx, rx, ty, by = _detect_sofa_bounds(rgb * 255.0)
    y_min, y_max = 434.0 * sy_ref, 998.0 * sy_ref
    x_min, x_max = 330.0 * sx_ref, 860.0 * sx_ref
    hem_inset = 5.5 * min(sx_ref, sy_ref)
    disp_scale = 4.6

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    left_grid = lx[:, None]
    right_grid = rx[:, None]
    top_grid = ty[None, :]
    bot_grid = by[None, :]

    width_row = np.maximum(1.0, right_grid - left_grid)
    height_col = np.maximum(1.0, bot_grid - top_grid)

    u = (xx - left_grid) / width_row
    v = (yy - top_grid) / height_col

    v_raw = np.clip(v, 0.0, 1.0)
    seat_bump = 0.075 * np.exp(-((v_raw - 0.49) / 0.14) ** 2)
    v = np.where((v >= 0.0) & (v <= 1.0), np.clip(v_raw - seat_bump * (v_raw - 0.5), 0.0, 1.0), v)

    inside = (
        (u >= 0.0)
        & (u <= 1.0)
        & (v >= 0.0)
        & (v <= 1.0)
        & (yy >= y_min)
        & (yy <= y_max)
        & (xx >= x_min)
        & (xx <= x_max)
    )
    edge_dist = np.where(
        inside,
        np.minimum(np.minimum(u, 1.0 - u) * width_row, np.minimum(v, 1.0 - v) * height_col),
        0.0,
    )
    alpha = gaussian_filter(np.clip((edge_dist - hem_inset) / 4.0, 0.0, 1.0), sigma=0.85)

    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    relief_broad = gaussian_filter(luma - gaussian_filter(luma, sigma=48.0), sigma=13.0)
    relief_fine = gaussian_filter(luma - gaussian_filter(luma, sigma=18.0), sigma=5.5)
    relief = relief_broad * 0.72 + relief_fine * 0.28

    gx_r = sobel(relief, axis=1) / 8.0
    gy_r = sobel(relief, axis=0) / 8.0
    raw_dx = (-gx_r * 58.0 - relief * 20.0) * (disp_scale / 5.0)
    raw_dy = (-gy_r * 38.0 + relief * 14.0) * (disp_scale / 5.0)
    dx = disp_scale * np.tanh(raw_dx / max(1.0, disp_scale))
    dy = (disp_scale * 0.7) * np.tanh(raw_dy / max(1.0, disp_scale * 0.7))

    interior_w = np.clip(edge_dist / 16.0, 0.0, 1.0)
    src_x = np.clip(u * (dw - 1) + dx * interior_w * (dw / np.maximum(1.0, width_row)), 0.0, dw - 1)
    src_y = np.clip(v * (dh - 1) + dy * interior_w * (dh / np.maximum(1.0, height_col)), 0.0, dh - 1)

    warped = np.stack(
        [map_coordinates(d_arr[:, :, c], [src_y, src_x], order=1, mode="nearest") for c in range(3)],
        axis=-1,
    )

    comp = _photometric_blend(
        rgb,
        warped,
        alpha,
        material=material,
        seed=11,
        sheen_woven=0.12,
        sheen_plush=0.07,
        tex_woven=0.82,
        tex_plush=0.42,
        tint_weight=0.35,
        weave_pattern=True,
    )
    return Image.fromarray((np.clip(comp, 0.0, 1.0) * 255.0).astype(np.uint8))


_RENDERERS = {
    "woven_flatlay": _render_woven_flatlay,
    "plush_model": _render_plush_model,
    "plush_bed": _render_plush_bed,
    "sofa_plush": _render_sofa_plush,
}


def render_template(
    workspace_root: Path,
    template_id: str,
    design_path: Path,
    out_path: Path,
    *,
    material: Optional[str] = None,
) -> dict[str, Any]:
    """Render a 2D blanket design onto a Printify/custom master template atomically (0 CU)."""
    tpl = _TEMPLATE_BY_ID.get(template_id)
    if tpl is None:
        raise ValueError(f"bilinmeyen kumaş şablonu: {template_id}")
    if not design_path.is_file():
        raise FileNotFoundError(f"tasarım dosyası bulunamadı: {design_path}")

    master_path = templates_root(workspace_root) / tpl["rel_path"]
    if not master_path.is_file():
        raise FileNotFoundError(f"şablon ana görseli bulunamadı: {master_path}")

    mat = (material or "").strip().lower() or tpl["default_material"]
    if mat in ("auto", "default"):
        mat = tpl["default_material"]
    if mat not in ("plush", "woven"):
        raise ValueError(f"gecersiz malzeme profili: {mat} ('plush' veya 'woven' olmalı)")

    t0 = time.perf_counter()
    renderer = _RENDERERS[template_id]
    img = renderer(master_path, design_path, mat)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f".{out_path.name}.{os.getpid()}.tmp")
    img.save(tmp_path, format="JPEG", quality=96)
    os.replace(tmp_path, out_path)

    elapsed = round(time.perf_counter() - t0, 2)
    w, h = img.size
    return {
        "template": template_id,
        "label": tpl["label"],
        "material": mat,
        "width": w,
        "height": h,
        "seconds": elapsed,
        "bytes": out_path.stat().st_size,
    }
