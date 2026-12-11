"""Faz C — Etsy Baskı Hazırlık (300 DPI + Lab-L CLAHE), Printify m8 Kutu Etiketi ve 230 px Mobil QC.

Saf Pillow + LittleCMS2 (`PIL.ImageCms`) ile çalışır; OpenCV veya NumPy bağımlılığı gerektirmez (0 CU yerel).
"""
from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Any, Optional

from . import edit as edit_mod
from . import puzzle_specs
from .project import DELIVER_DIR, KEYFRAME_DIR, ProjectError, ensure_layout, load_project, resolve_frame

PRINT_READY_DIR = "05_outputs/print_ready"
QC_CACHE_DIR = "05_outputs/.cache/qc"
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,48}$")


def _hex_rgba(value: str, alpha: int = 255, fallback: tuple[int, int, int] = (20, 20, 22)) -> tuple[int, int, int, int]:
    v = (value or "").strip().lstrip("#")
    if len(v) == 6 and all(c in "0123456789abcdefABCDEF" for c in v):
        return (int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), alpha)
    return (*fallback, alpha)


def _load_font(size: int, bold: bool = True):
    from PIL import ImageFont

    p = edit_mod.system_font(bold=bold) or edit_mod.system_font(bold=not bold)
    if p and p.is_file():
        try:
            return ImageFont.truetype(str(p), size=size)
        except OSError:
            pass
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _cover_crop(im, target_w: int, target_h: int):
    """En-boy oranını bozmadan merkezden kırpıp hedef boyuta LANCZOS ölçekler."""
    from PIL import Image

    sw, sh = im.size
    src_ar = sw / max(1, sh)
    dst_ar = target_w / max(1, target_h)
    if abs(src_ar - dst_ar) > 1e-4:
        if src_ar > dst_ar:
            nw = max(1, round(sh * dst_ar))
            x0 = (sw - nw) // 2
            im = im.crop((x0, 0, x0 + nw, sh))
        else:
            nh = max(1, round(sw / dst_ar))
            y0 = (sh - nh) // 2
            im = im.crop((0, y0, sw, y0 + nh))
    return im.resize((target_w, target_h), Image.Resampling.LANCZOS)


# ---------------------------------------------------------------------------
# 1. Printify m8 Kapak Etiketi Üretici (1330x1000 px RGBA, #141416, radius=32)
# ---------------------------------------------------------------------------
def render_box_label_image(
    artwork_path: str | Path,
    *,
    title: str = "252 Piece Puzzle",
    bg_hex: str = "#141416",
    text_color: str = "#FAF6EF",
    width: int = 1330,
    height: int = 1000,
    radius: int = 32,
):
    """Master Rehber Bölüm 1.5 — Printify `m8` yuvarlak köşeli mat siyah kapak etiketi.

    Üst %80 keskin fotoğraf penceresi, alt şeritte AI'ın bozamayacağı tek satır kalın beyaz başlık.
    """
    from PIL import Image, ImageDraw, ImageOps

    Image.MAX_IMAGE_PIXELS = None
    bg_rgba = _hex_rgba(bg_hex, 255, (20, 20, 22))
    txt_rgba = _hex_rgba(text_color, 255, (250, 246, 239))

    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas, "RGBA")
    draw.rounded_rectangle([0, 0, width - 1, height - 1], radius=radius, fill=bg_rgba)

    pad_x = round(width * 0.036)
    pad_top = round(height * 0.036)
    photo_w = width - pad_x * 2
    photo_h = round(height * 0.775)

    with Image.open(artwork_path) as raw:
        art = ImageOps.exif_transpose(raw).convert("RGB")
        art_fit = _cover_crop(art, photo_w, photo_h)

    # Fotoğraf penceresine temiz yuvarlak köşe maskesi
    inner_mask = Image.new("L", (photo_w, photo_h), 0)
    ImageDraw.Draw(inner_mask).rounded_rectangle([0, 0, photo_w - 1, photo_h - 1], radius=max(10, radius // 2), fill=255)
    canvas.paste(art_fit.convert("RGBA"), (pad_x, pad_top), inner_mask)

    # Alt şerit: tek satır kalın beyaz başlık (otomatik sığdırmalı)
    label_text = (title or "252 Piece Puzzle").strip()[:48]
    strip_y0 = pad_top + photo_h
    strip_h = height - strip_y0
    max_tw = width - pad_x * 2
    font_sz = max(36, round(height * 0.068))
    font = _load_font(font_sz, bold=True)
    while font_sz > 28:
        bb = draw.textbbox((0, 0), label_text, font=font)
        if (bb[2] - bb[0]) <= max_tw:
            break
        font_sz -= 4
        font = _load_font(font_sz, bold=True)
    bb = draw.textbbox((0, 0), label_text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    tx = (width - tw) // 2 - bb[0]
    ty = strip_y0 + (strip_h - th) // 2 - bb[1]
    draw.text((tx, ty), label_text, font=font, fill=txt_rgba)
    return canvas


def create_box_label(
    project_dir: str | Path,
    artwork: str | Path,
    *,
    title: Optional[str] = None,
    pieces: Optional[int | str] = None,
    blueprint: str = "bp1149",
    label_id: str = "kutu_etiket",
    bg_hex: str = "#141416",
    text_color: str = "#FAF6EF",
) -> dict[str, Any]:
    """Proje içine Blender `KUTU_ETIKET` slotuna hazır Printify `m8` (1330×1000 RGBA) etiket üretir."""
    if not ID_RE.match(label_id or ""):
        raise ProjectError(f"geçersiz etiket kimliği: {label_id!r}")
    pdir = Path(project_dir).resolve()
    ensure_layout(pdir)
    art_p = Path(artwork).expanduser()
    if not art_p.is_absolute():
        cand = (pdir / artwork).resolve()
        art_p = cand if cand.is_file() else resolve_frame(pdir, str(artwork), "ref")
    if not art_p.is_file():
        raise ProjectError(f"tasarım görseli bulunamadı: {artwork}")

    piece_num = None
    if pieces is not None:
        spec = puzzle_specs.resolve_puzzle_spec(blueprint=blueprint, pieces=pieces)
        piece_num = spec["pieces"]
    label_title = (title or (f"{piece_num} Piece Puzzle" if piece_num else "252 Piece Puzzle")).strip()

    box_spec = puzzle_specs.PRINTIFY_BOX_SPEC
    w, h = box_spec["label_px"]
    img = render_box_label_image(
        art_p,
        title=label_title,
        bg_hex=bg_hex,
        text_color=text_color,
        width=w,
        height=h,
        radius=box_spec["label_radius_px"],
    )
    rel = f"04_assets/references/{label_id}.png"
    dst = pdir / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp.png")
    img.save(tmp, format="PNG")
    tmp.replace(dst)
    return {
        "id": label_id,
        "path": rel,
        "abs_path": str(dst),
        "title": label_title,
        "width": w,
        "height": h,
        "bytes": dst.stat().st_size,
        "slot": "KUTU_ETIKET",
    }


# ---------------------------------------------------------------------------
# 2. Saf Pillow + LittleCMS2 CIELAB `L` Kanalı CLAHE & 300 DPI Baskı Hazırlık
# ---------------------------------------------------------------------------
def _clahe_l_channel(l_img, clip_limit: float = 3.0, tile_grid: int = 8):
    """Master Rehber Bölüm 7.4 — Lab `L` kanalında 8×8 bloklu CLAHE (saf Pillow, OpenCV yok).

    Kar/gökyüzü/gece gibi düşük kontrastlı alanlarda detay uydurmadan mevcut ton farkını açar.
    """
    from PIL import Image

    w, h = l_img.size
    gx = max(2, min(16, int(tile_grid)))
    gy = max(2, min(16, int(tile_grid)))
    clip_factor = max(1.0, min(8.0, float(clip_limit)))

    # Büyük baskı dosyalarında (5768x8700) 1024 px üzerinden hızlı LUT hesaplayıp tam çözünürlüğe uygula
    work_scale = min(1.0, 1024.0 / max(w, h))
    sw, sh = max(gx * 8, round(w * work_scale)), max(gy * 8, round(h * work_scale))
    small = l_img.resize((sw, sh), Image.Resampling.BILINEAR) if work_scale < 0.999 else l_img
    sb = small.tobytes()

    tw, th = sw / gx, sh / gy
    luts: list[list[list[int]]] = []
    for ty in range(gy):
        y0, y1 = int(round(ty * th)), int(round((ty + 1) * th))
        row_luts: list[list[int]] = []
        for tx in range(gx):
            x0, x1 = int(round(tx * tw)), int(round((tx + 1) * tw))
            hist = [0] * 256
            count = 0
            for y in range(y0, y1):
                base = y * sw
                for x in range(x0, x1):
                    hist[sb[base + x]] += 1
                    count += 1
            if count == 0:
                row_luts.append(list(range(256)))
                continue
            limit = max(1, int(round(clip_factor * count / 256.0)))
            excess = 0
            for i in range(256):
                if hist[i] > limit:
                    excess += hist[i] - limit
                    hist[i] = limit
            inc = excess // 256
            rem = excess % 256
            for i in range(256):
                hist[i] += inc + (1 if i < rem else 0)
            cdf = 0
            lut = [0] * 256
            scale = 255.0 / max(1, count)
            for i in range(256):
                cdf += hist[i]
                lut[i] = min(255, max(0, int(round(cdf * scale))))
            row_luts.append(lut)
        luts.append(row_luts)

    # Bilineer karo harmanlamasını 256-girişli LUT'lardan 4-karo ağırlıklı görüntü senteziyle C-hızında uygula:
    # Her (ty, tx) karosunun LUT'unu görüntüye uygulamak yerine 2048 px üstünde doğrudan hızlı döngü veya
    # düşük çözünürlükte delta alanı (enhanced_small - small) hesaplayıp LANCZOS ile tam boyuta ekle!
    out_small = bytearray(sw * sh)
    for y in range(sh):
        fy = (y + 0.5) / th - 0.5
        ty0 = max(0, min(gy - 1, int(math.floor(fy))))
        ty1 = min(gy - 1, ty0 + 1)
        wy = max(0.0, min(1.0, fy - ty0)) if ty1 != ty0 else 0.0
        wy0 = 1.0 - wy
        base = y * sw
        for x in range(sw):
            fx = (x + 0.5) / tw - 0.5
            tx0 = max(0, min(gx - 1, int(math.floor(fx))))
            tx1 = min(gx - 1, tx0 + 1)
            wx = max(0.0, min(1.0, fx - tx0)) if tx1 != tx0 else 0.0
            wx0 = 1.0 - wx
            v = sb[base + x]
            v00 = luts[ty0][tx0][v]
            v10 = luts[ty0][tx1][v]
            v01 = luts[ty1][tx0][v]
            v11 = luts[ty1][tx1][v]
            val = wy0 * (wx0 * v00 + wx * v10) + wy * (wx0 * v01 + wx * v11)
            out_small[base + x] = max(0, min(255, int(round(val))))

    enh_small = Image.frombytes("L", (sw, sh), bytes(out_small))
    if work_scale >= 0.999:
        return enh_small
    # Yüksek çözünürlüklü baskı dosyasında (5768x8700) pürüzsüz fark alanını koruyarak sıfır bulanıklıkla uygula
    from PIL import ImageChops

    pos = ImageChops.subtract(enh_small, small).resize((w, h), Image.Resampling.BILINEAR)
    neg = ImageChops.subtract(small, enh_small).resize((w, h), Image.Resampling.BILINEAR)
    return ImageChops.subtract(ImageChops.add(l_img, pos), neg)


def _measure_low_contrast_pieces(l_img, cols: int, rows: int, min_std: float = 8.0) -> dict[str, Any]:
    """Parça ızgarasında çözülemez / düz (ölü alan) parça sayısını ölçer."""
    from PIL import Image, ImageStat

    small = l_img.resize((cols * 16, rows * 16), Image.Resampling.BILINEAR)
    low_count = 0
    stds: list[float] = []
    for r in range(rows):
        for c in range(cols):
            cell = small.crop((c * 16, r * 16, (c + 1) * 16, (r + 1) * 16))
            sd = float(ImageStat.Stat(cell).stddev[0])
            stds.append(sd)
            if sd < min_std:
                low_count += 1
    total = cols * rows
    return {
        "total_pieces": total,
        "low_contrast_pieces": low_count,
        "low_contrast_pct": round(100.0 * low_count / max(1, total), 1),
        "min_piece_std": round(min(stds) if stds else 0.0, 2),
        "mean_piece_std": round(sum(stds) / max(1, len(stds)), 2),
    }


def prepare_print_file(
    project_dir: str | Path,
    artwork: str | Path,
    *,
    blueprint: str = "bp1149",
    pieces: str | int = "252",
    orientation: str = "auto",
    apply_clahe: bool = True,
    clahe_clip: float = 3.0,
    tile_grid: int = 8,
    out_name: Optional[str] = None,
) -> dict[str, Any]:
    """Seçilen Printify/PrintKK Blueprint'ine göre 300 DPI baskı dosyası + Lab-L CLAHE ölü-alan kontrolü."""
    from PIL import Image, ImageCms, ImageOps

    Image.MAX_IMAGE_PIXELS = None
    pdir = Path(project_dir).resolve()
    ensure_layout(pdir)
    art_p = Path(artwork).expanduser()
    if not art_p.is_absolute():
        cand = (pdir / artwork).resolve()
        art_p = cand if cand.is_file() else resolve_frame(pdir, str(artwork), "ref")
    if not art_p.is_file():
        raise ProjectError(f"tasarım görseli bulunamadı: {artwork}")

    spec = puzzle_specs.resolve_puzzle_spec(blueprint=blueprint, pieces=pieces, orientation=orientation)
    pw, ph = spec["print_px_300dpi"]

    with Image.open(art_p) as raw:
        rgb = ImageOps.exif_transpose(raw).convert("RGB")
        src_w, src_h = rgb.size
        fitted = _cover_crop(rgb, pw, ph)

    srgb_prof = ImageCms.createProfile("sRGB")
    lab_prof = ImageCms.createProfile("LAB")
    to_lab = ImageCms.buildTransformFromOpenProfiles(srgb_prof, lab_prof, "RGB", "LAB")
    to_rgb = ImageCms.buildTransformFromOpenProfiles(lab_prof, srgb_prof, "LAB", "RGB")

    lab = ImageCms.applyTransform(fitted, to_lab)
    l_ch, a_ch, b_ch = lab.split()
    before_stats = _measure_low_contrast_pieces(l_ch, spec["cols"], spec["rows"])

    if apply_clahe:
        l_enh = _clahe_l_channel(l_ch, clip_limit=clahe_clip, tile_grid=tile_grid)
        # Baskı renklerini abartmamak için %65 CLAHE + %35 orijinal L harmanı
        from PIL import Image as _Img

        l_blend = _Img.blend(l_ch, l_enh, 0.65)
        after_stats = _measure_low_contrast_pieces(l_blend, spec["cols"], spec["rows"])
        final_rgb = ImageCms.applyTransform(_Img.merge("LAB", (l_blend, a_ch, b_ch)), to_rgb)
    else:
        after_stats = before_stats
        final_rgb = fitted

    stem = re.sub(r"[^A-Za-z0-9_\-]+", "_", out_name or f"{art_p.stem}_{spec['blueprint']}_{spec['piece_key']}pc_300dpi").strip("_")
    rel = f"{PRINT_READY_DIR}/{stem}.png"
    dst = pdir / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp.png")
    final_rgb.save(tmp, format="PNG", dpi=(300, 300), compress_level=3)
    tmp.replace(dst)

    upscale_ratio = round(max(pw / max(1, src_w), ph / max(1, src_h)), 2)
    warnings: list[str] = []
    if upscale_ratio > 2.2:
        warnings.append(
            f"Kaynak görsel ({src_w}×{src_h}) 300 DPI baskı hedefi ({pw}×{ph}) için {upscale_ratio}× büyütüldü; "
            "baskı öncesi SeedVR2/Real-ESRGAN ile 2×–4× büyütme önerilir."
        )
    if after_stats["low_contrast_pct"] > 8.0:
        warnings.append(
            f"Parçaların %{after_stats['low_contrast_pct']}'i hâlâ düşük kontrastlı ({after_stats['low_contrast_pieces']} parça); "
            "clahe_clip değerini 3.5–4.0'a çıkarabilirsiniz."
        )

    return {
        "path": rel,
        "abs_path": str(dst),
        "blueprint": spec["blueprint"],
        "pieces": spec["pieces"],
        "orientation": spec["orientation"],
        "finished_cm": f"{spec['width_cm']} × {spec['height_cm']} cm",
        "finished_in": f"{spec['width_in']} × {spec['height_in']} in",
        "print_px": [pw, ph],
        "dpi": 300,
        "source_px": [src_w, src_h],
        "upscale_ratio": upscale_ratio,
        "clahe_applied": bool(apply_clahe),
        "clahe_clip": float(clahe_clip),
        "contrast_before": before_stats,
        "contrast_after": after_stats,
        "bytes": dst.stat().st_size,
        "warnings": warnings,
    }


# ---------------------------------------------------------------------------
# 3. 230 px Etsy Mobil Önizleme & Dürüstlük QC (Master Rehber Bölüm 7.1 & 7.3)
# ---------------------------------------------------------------------------
def _analyze_mobile_thumb(img_path: Path, thumb_px: int = 230) -> tuple[dict[str, Any], Any]:
    from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat

    Image.MAX_IMAGE_PIXELS = None
    with Image.open(img_path) as raw:
        im = ImageOps.exif_transpose(raw).convert("RGB")
        w, h = im.size
        file_bytes = img_path.stat().st_size

        # Etsy arama kartı 4:3 / 1:1 merkez kırpma + 230 px küçültme simülasyonu
        side = min(w, h)
        sq = im.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2))
        thumb = sq.resize((thumb_px, thumb_px), Image.Resampling.LANCZOS)

        # 1) Kenar beyaz boşluk oranı (%8 dış şerit parlaklığı > 242)
        gray = thumb.convert("L")
        gb = gray.tobytes()
        band = max(8, round(thumb_px * 0.08))
        border_px = 0
        white_px = 0
        for y in range(thumb_px):
            row = y * thumb_px
            for x in range(thumb_px):
                if x < band or x >= thumb_px - band or y < band or y >= thumb_px - band:
                    border_px += 1
                    if gb[row + x] >= 242:
                        white_px += 1
        white_border_pct = round(100.0 * white_px / max(1, border_px), 1)

        # 2) Merkez kontrast & 230 px detay yoğunluğu
        c_box = (thumb_px // 6, thumb_px // 6, thumb_px * 5 // 6, thumb_px * 5 // 6)
        center_std = round(float(ImageStat.Stat(gray.crop(c_box)).stddev[0]), 1)
        edges = ImageChops.difference(gray, gray.filter(ImageFilter.GaussianBlur(1.0)))
        edge_score = round(float(ImageStat.Stat(edges.crop(c_box)).mean[0]), 2)

    issues: list[str] = []
    score = 100
    if max(w, h) < 2000:
        issues.append(f"Çözünürlük {w}×{h} (<2000 px Etsy önerisi; upscale=2 önerilir)")
        score -= 18
    if file_bytes > 10 * 1024 * 1024:
        issues.append(f"Dosya {file_bytes / 1e6:.1f} MB (>10 MB Etsy sınırı)")
        score -= 20
    if white_border_pct > 45.0:
        issues.append(f"Kenarlarda %{white_border_pct} boş beyaz alan var; 230 px mobil kapakta ürün küçük kalır")
        score -= 15
    if center_std < 24.0:
        issues.append(f"230 px merkez kontrastı düşük (std={center_std}); mobilde soluk görünebilir")
        score -= 15
    if edge_score < 2.4:
        issues.append(f"230 px detay okunabilirliği düşük (kenar={edge_score})")
        score -= 12

    score = max(0, min(100, score))
    verdict = "pass" if score >= 80 else ("warn" if score >= 60 else "fail")
    return {
        "file": img_path.name,
        "width": w,
        "height": h,
        "bytes": file_bytes,
        "white_border_pct": white_border_pct,
        "center_contrast_std": center_std,
        "mobile_detail_score": edge_score,
        "score": score,
        "verdict": verdict,
        "issues": issues,
    }, thumb


def render_mobile_contact_sheet(thumbs: list[tuple[str, Any, dict[str, Any]]], thumb_px: int = 230):
    """Gerçek 230 px Etsy mobil arama gridi simülasyon sayfası oluşturur."""
    from PIL import Image, ImageDraw

    cols = min(4, max(1, len(thumbs)))
    rows = math.ceil(len(thumbs) / cols)
    pad = 24
    cap_h = 46
    cw = cols * (thumb_px + pad) + pad
    ch = rows * (thumb_px + cap_h + pad) + pad + 42

    sheet = Image.new("RGB", (cw, ch), (250, 248, 244))
    draw = ImageDraw.Draw(sheet)
    f_head = _load_font(18, bold=True)
    f_cap = _load_font(12, bold=False)
    draw.text((pad, 12), f"Etsy {thumb_px}px Mobil Önizleme QC Sayfası ({len(thumbs)} görsel)", font=f_head, fill=(27, 42, 74))

    for idx, (label, thumb, meta) in enumerate(thumbs):
        r, c = divmod(idx, cols)
        x = pad + c * (thumb_px + pad)
        y = 46 + pad // 2 + r * (thumb_px + cap_h + pad)
        sheet.paste(thumb, (x, y))
        col_bd = (34, 150, 88) if meta["verdict"] == "pass" else ((214, 138, 24) if meta["verdict"] == "warn" else (210, 52, 52))
        draw.rectangle([x - 2, y - 2, x + thumb_px + 1, y + thumb_px + 1], outline=col_bd, width=2)
        draw.text((x, y + thumb_px + 6), f"{label[:24]}", font=f_cap, fill=(30, 34, 42))
        draw.text((x, y + thumb_px + 22), f"Skor {meta['score']}/100 · {meta['width']}×{meta['height']}", font=f_cap, fill=col_bd)
    return sheet


def etsy_mobile_qc(
    project_dir: str | Path,
    *,
    photo_id: Optional[str] = None,
    image_path: Optional[str | Path] = None,
    thumb_px: int = 230,
) -> dict[str, Any]:
    """Projenin hazır fotoğraf(lar)ını 230 px Etsy mobil kartı ve dürüstlük kapısında denetler (0 CU)."""
    pdir = Path(project_dir).resolve()
    project = load_project(pdir)
    targets: list[tuple[str, Path]] = []

    if image_path:
        ip = Path(image_path).expanduser()
        if not ip.is_absolute():
            cand = (pdir / image_path).resolve()
            ip = cand if cand.is_file() else resolve_frame(pdir, str(image_path), "first")
        if not ip.is_file():
            raise ProjectError(f"görsel bulunamadı: {image_path}")
        targets.append((ip.stem, ip))
    else:
        for ph in project.photos:
            if photo_id and ph.id != photo_id:
                continue
            deliv = pdir / DELIVER_DIR / f"{ph.id}.jpg"
            kf = pdir / KEYFRAME_DIR / f"{ph.id}.png"
            if deliv.is_file():
                targets.append((ph.id, deliv))
            elif kf.is_file():
                targets.append((ph.id, kf))

    if not targets:
        raise ProjectError("230 px mobil QC için üretilmiş fotoğraf bulunamadı.")

    items: list[dict[str, Any]] = []
    thumbs = []
    for label, path in targets:
        meta, thumb = _analyze_mobile_thumb(path, thumb_px=thumb_px)
        meta["id"] = label
        meta["path"] = str(path.relative_to(pdir).as_posix()) if pdir in path.parents else str(path)
        items.append(meta)
        thumbs.append((label, thumb, meta))

    sheet = render_mobile_contact_sheet(thumbs, thumb_px=thumb_px)
    rel_sheet = f"{QC_CACHE_DIR}/mobile_{thumb_px}px_sheet.jpg"
    dst_sheet = pdir / rel_sheet
    dst_sheet.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst_sheet.with_suffix(".tmp.jpg")
    sheet.save(tmp, format="JPEG", quality=92)
    tmp.replace(dst_sheet)

    # Etsy dürüstlük kapısı kontrolleri
    honesty_warnings: list[str] = []
    notes_low = str(getattr(project, "notes", None) or "").lower()
    if "wooden" not in notes_low and "ahşap" not in notes_low:
        for ph in project.photos:
            if re.search(r"\b(carved|engraved)\s+into\s+wood\b", ph.prompt, re.I):
                honesty_warnings.append(f"{ph.id}: Karton yapboz için 'carved/engraved into wood' yerine 'printed onto' kullanın.")

    avg_score = round(sum(x["score"] for x in items) / len(items), 1)
    overall = "pass" if all(x["verdict"] == "pass" for x in items) and not honesty_warnings else (
        "fail" if any(x["verdict"] == "fail" for x in items) else "warn"
    )
    return {
        "project": project.project,
        "thumb_px": thumb_px,
        "score": avg_score,
        "verdict": overall,
        "sheet_path": rel_sheet,
        "abs_sheet_path": str(dst_sheet),
        "items": items,
        "honesty_warnings": honesty_warnings,
    }
