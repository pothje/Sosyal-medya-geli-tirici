"""Tek-Tık Akıllı Maskeleme Motoru (0 CU Yerel Fotoğraf Segmentasyonu + SAM 2 Köprüsü).

İki yerel (0 CU) segmentasyon modu sağlar:
  1. `segment_from_points`: Pozitif (+, nesne) ve negatif (-, arka plan) tıklama noktalarından
     Sobel kenar-bariyerli çift-tohumlu jeodezik rekabet (edge-aware geodesic watershed) ile
     tek/çok tıklamada temiz nesne maskesi çıkarır; saf Pillow + heapq (~60 ms).
  2. `segment_auto_subject`: Tıklama gerektirmeden tek düğmeyle ana özneyi/ürünü ayırır
     (varsa rembg, yoksa kenar bağlantılı akıllı flood-fill + delik kapatma).

Sonuç olarak hem maske PNG (beyaz = seçili, siyah = dışı) hem de RetouchModal tuvaline
anında çizilebilmesi için base64 data URL, kaplama yüzdesi ve 0..1000 bbox döndürür.
"""
from __future__ import annotations

import base64
import heapq
import io
from collections import deque
from pathlib import Path
from typing import Any

from PIL import Image, ImageFilter

from . import staging
from .project import ProjectError, resolve_frame


def _fill_interior_holes(mask_small: Image.Image) -> Image.Image:
    """Seçili nesnenin içinde kalan küçük delikleri dış kenardan flood-fill ile kapatır."""
    w, h = mask_small.size
    raw = mask_small.tobytes()
    visited = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()

    def _seed(x: int, y: int) -> None:
        idx = y * w + x
        if not visited[idx] and raw[idx] < 128:
            visited[idx] = 1
            q.append((x, y))

    for x in range(w):
        _seed(x, 0)
        _seed(x, h - 1)
    for y in range(h):
        _seed(0, y)
        _seed(w - 1, y)

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx] and raw[idx] < 128:
                    visited[idx] = 1
                    q.append((nx, ny))

    # Dışarıdan erişilemeyen her piksel nesnenin içidir -> 255
    filled = bytes(0 if visited[i] else 255 for i in range(w * h))
    return Image.frombytes("L", (w, h), filled)


def _sobel_edges(rgb_bytes: bytes, w: int, h: int) -> bytearray:
    """Hızlı 3x3 Sobel kenar büyüklüğü haritası (0..255)."""
    n = w * h
    lum = bytearray(n)
    for i in range(n):
        j = i * 3
        lum[i] = (rgb_bytes[j] * 77 + rgb_bytes[j + 1] * 150 + rgb_bytes[j + 2] * 29) >> 8

    # 1 geçiş kutu yumuşatma (ince doku gürültüsünü bastır, gerçek nesne kenarını koru)
    sm = bytearray(lum)
    for y in range(1, h - 1):
        row = y * w
        for x in range(1, w - 1):
            i = row + x
            sm[i] = (
                lum[i - w - 1] + lum[i - w] + lum[i - w + 1]
                + lum[i - 1] + lum[i] + lum[i + 1]
                + lum[i + w - 1] + lum[i + w] + lum[i + w + 1]
            ) // 9

    edge = bytearray(n)
    for y in range(1, h - 1):
        row = y * w
        for x in range(1, w - 1):
            i = row + x
            gx = (
                -sm[i - w - 1] + sm[i - w + 1]
                - (sm[i - 1] << 1) + (sm[i + 1] << 1)
                - sm[i + w - 1] + sm[i + w + 1]
            )
            gy = (
                -sm[i - w - 1] - (sm[i - w] << 1) - sm[i - w + 1]
                + sm[i + w - 1] + (sm[i + w] << 1) + sm[i + w + 1]
            )
            mag = (abs(gx) + abs(gy)) >> 2
            edge[i] = 255 if mag > 255 else mag
    return edge


def _patch_colors(rgb: bytes, w: int, h: int, cx: int, cy: int, radius: int = 2) -> list[tuple[int, int, int]]:
    out: list[tuple[int, int, int]] = []
    for dy in range(-radius, radius + 1):
        ny = cy + dy
        if not 0 <= ny < h:
            continue
        for dx in range(-radius, radius + 1):
            nx = cx + dx
            if 0 <= nx < w:
                j = (ny * w + nx) * 3
                out.append((rgb[j], rgb[j + 1], rgb[j + 2]))
    return out


def _min_color_dist(c: tuple[int, int, int], palette: list[tuple[int, int, int]]) -> float:
    best = 1e9
    r, g, b = c
    for pr, pg, pb in palette:
        d = abs(r - pr) + abs(g - pg) + abs(b - pb)
        if d < best:
            best = d
    return float(best)


def segment_from_points_image(
    src: Image.Image,
    points: list[dict[str, Any]],
    *,
    sensitivity: int = 50,
    feather: float = 1.0,
    fill_holes: bool = True,
    max_dim: int = 224,
) -> tuple[Image.Image, dict[str, Any]]:
    """Pozitif (+) ve negatif (-) tıklama noktalarından kenar-duyarlı jeodezik nesne maskesi üretir."""
    pos_pts = [pt for pt in points if int(pt.get("label", 1)) == 1]
    neg_pts = [pt for pt in points if int(pt.get("label", 1)) == 0]
    if not pos_pts:
        raise ProjectError("En az bir pozitif (+) nesne tıklama noktası gerekli.")

    orig_w, orig_h = src.size
    scale = min(1.0, float(max_dim) / float(max(orig_w, orig_h)))
    sw = max(24, round(orig_w * scale))
    sh = max(24, round(orig_h * scale))
    small = src.convert("RGB").resize((sw, sh), Image.BILINEAR)
    rgb = small.tobytes()
    edges = _sobel_edges(rgb, sw, sh)

    fg_seeds: list[tuple[int, int]] = []
    bg_seeds: list[tuple[int, int]] = []
    fg_palette: list[tuple[int, int, int]] = []
    bg_palette: list[tuple[int, int, int]] = []

    for pt in pos_pts:
        px = max(0, min(sw - 1, round(float(pt["x"]) * (sw - 1))))
        py = max(0, min(sh - 1, round(float(pt["y"]) * (sh - 1))))
        fg_seeds.append((px, py))
        fg_palette.extend(_patch_colors(rgb, sw, sh, px, py, radius=2))

    if neg_pts:
        for pt in neg_pts:
            px = max(0, min(sw - 1, round(float(pt["x"]) * (sw - 1))))
            py = max(0, min(sh - 1, round(float(pt["y"]) * (sh - 1))))
            bg_seeds.append((px, py))
            bg_palette.extend(_patch_colors(rgb, sw, sh, px, py, radius=2))
    else:
        # Negatif nokta verilmediyse dış çerçeveden pozitif tıklamalardan uzak 16 kenar tohumu al
        margin_pts = [
            (0, 0), (sw - 1, 0), (0, sh - 1), (sw - 1, sh - 1),
            (sw // 2, 0), (sw // 2, sh - 1), (0, sh // 2), (sw - 1, sh // 2),
            (sw // 4, 0), (3 * sw // 4, 0), (sw // 4, sh - 1), (3 * sw // 4, sh - 1),
        ]
        min_sep = max(6, min(sw, sh) // 6)
        for bx, by in margin_pts:
            if all(abs(bx - fx) + abs(by - fy) > min_sep for fx, fy in fg_seeds):
                bg_seeds.append((bx, by))
                j = (by * sw + bx) * 3
                bg_palette.append((rgb[j], rgb[j + 1], rgb[j + 2]))
        if not bg_seeds:
            bg_seeds = [(0, 0), (sw - 1, sh - 1)]
            bg_palette = [(rgb[0], rgb[1], rgb[2])]

    # Hassasiyet (10..90): yüksek hassasiyet = kenar duvarları daha esnek (daha geniş seçim)
    sens = max(10, min(95, int(sensitivity)))
    edge_weight = 4.2 - (sens / 100.0) * 2.8        # ~3.9 (dar/keskin) .. ~1.5 (geniş)
    fg_bias = 1.0 - (sens - 50) * 0.006             # >50 iken ön plan biraz daha avantajlı

    n = sw * sh
    INF = 1e12
    dist = [INF] * n
    label = bytearray(n)  # 0=unvisited, 1=FG, 2=BG
    heap: list[tuple[float, int, int]] = []  # (cost, idx, lbl)

    for fx, fy in fg_seeds:
        idx = fy * sw + fx
        dist[idx] = 0.0
        label[idx] = 1
        heapq.heappush(heap, (0.0, idx, 1))
    for bx, by in bg_seeds:
        idx = by * sw + bx
        if label[idx] == 0:
            dist[idx] = 0.0
            label[idx] = 2
            heapq.heappush(heap, (0.0, idx, 2))

    # Paleti kompakt tut (hız için en fazla 16 temsilci renk)
    fg_pal = fg_palette[:: max(1, len(fg_palette) // 16)][:16]
    bg_pal = bg_palette[:: max(1, len(bg_palette) // 16)][:16]

    while heap:
        d_cur, idx, lbl = heapq.heappop(heap)
        if d_cur > dist[idx]:
            continue
        cx = idx % sw
        cy = idx // sw
        j0 = idx * 3
        r0, g0, b0 = rgb[j0], rgb[j0 + 1], rgb[j0 + 2]

        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < sw and 0 <= ny < sh:
                nidx = ny * sw + nx
                nj = nidx * 3
                rn, gn, bn = rgb[nj], rgb[nj + 1], rgb[nj + 2]
                local_diff = abs(rn - r0) + abs(gn - g0) + abs(bn - b0)
                e_pen = edges[nidx] * edge_weight
                c_pen = _min_color_dist((rn, gn, bn), fg_pal if lbl == 1 else bg_pal) * 0.38
                step = 1.0 + local_diff * 0.55 + e_pen + c_pen
                if lbl == 1:
                    step *= fg_bias
                nd = d_cur + step
                if nd < dist[nidx]:
                    dist[nidx] = nd
                    label[nidx] = lbl
                    heapq.heappush(heap, (nd, nidx, lbl))

    mask_bytes = bytes(255 if label[i] == 1 else 0 for i in range(n))
    mask_small = Image.frombytes("L", (sw, sh), mask_bytes)
    mask_small = mask_small.filter(ImageFilter.MedianFilter(3))
    if fill_holes:
        mask_small = _fill_interior_holes(mask_small)

    mask_full = mask_small.resize((orig_w, orig_h), Image.BILINEAR)
    if feather > 0.05:
        mask_full = mask_full.filter(ImageFilter.GaussianBlur(float(feather)))
    mask_bin = mask_full.point(lambda v: 255 if v >= 120 else 0)

    cov = round(sum(1 for v in mask_small.tobytes() if v > 128) / max(1, n) * 100.0, 1)
    mb = mask_bin.getbbox()
    bbox = (
        [
            round(mb[1] / orig_h * 1000),
            round(mb[0] / orig_w * 1000),
            round(mb[3] / orig_h * 1000),
            round(mb[2] / orig_w * 1000),
        ]
        if mb
        else None
    )
    return mask_bin, {"method": "geodesic_edge_watershed", "coverage_pct": cov, "bbox": bbox, "width": orig_w, "height": orig_h}


def _mask_to_data_url(mask_l: Image.Image) -> str:
    buf = io.BytesIO()
    mask_l.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def smart_segment_photo(
    project_dir: str | Path,
    source_ref: str,
    *,
    mode: str = "points",
    points: list[dict[str, Any]] | None = None,
    sensitivity: int = 50,
    tolerance: int = 36,
    feather: float = 1.0,
    fill_holes: bool = True,
    save_as: str | None = None,
) -> dict[str, Any]:
    """Bir proje fotoğrafında 0 CU tek-tık veya otomatik özne maskesi çıkarır."""
    root = Path(project_dir)
    src_path = resolve_frame(root, source_ref, "first")
    with Image.open(src_path) as im:
        if mode == "subject":
            cut, method = staging.cutout_product_image(im, mode="auto", tolerance=tolerance, feather=feather)
            alpha = cut.getchannel("A")
            # Küçük kopyada delik kapatma
            sw = min(256, alpha.width)
            sh = max(16, round(alpha.height * sw / max(1, alpha.width)))
            small_a = alpha.resize((sw, sh), Image.BILINEAR).point(lambda v: 255 if v >= 128 else 0)
            if fill_holes:
                small_a = _fill_interior_holes(small_a)
            mask = small_a.resize(im.size, Image.BILINEAR).point(lambda v: 255 if v >= 128 else 0)
            mb = mask.getbbox()
            cov = round(sum(1 for v in small_a.tobytes() if v > 128) / max(1, sw * sh) * 100.0, 1)
            info = {
                "method": f"auto_subject:{method}",
                "coverage_pct": cov,
                "bbox": [round(mb[1] / im.height * 1000), round(mb[0] / im.width * 1000), round(mb[3] / im.height * 1000), round(mb[2] / im.width * 1000)] if mb else None,
                "width": im.width,
                "height": im.height,
            }
        else:
            mask, info = segment_from_points_image(
                im,
                points or [],
                sensitivity=sensitivity,
                feather=feather,
                fill_holes=fill_holes,
            )

    saved_path: str | None = None
    if save_as:
        rel = save_as if "/" in save_as else f"04_assets/keyframes/{save_as}"
        if not rel.lower().endswith(".png"):
            rel += ".png"
        dest = (root / rel).resolve()
        if root.resolve() not in dest.parents:
            raise ProjectError("geçersiz maske kayıt yolu")
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".tmp.png")
        mask.save(tmp, "PNG")
        tmp.replace(dest)
        saved_path = rel

    return {
        **info,
        "mask_data_url": _mask_to_data_url(mask),
        "saved_path": saved_path,
    }
