"""Saf CPU VFX Kompozitleme, Hizalama, Relight ve Kalite Dogrulama Motoru (0 Colab CU).

Acik kaynak VFX algoritmalarinin (Apache-2.0 / MIT) saf NumPy / SciPy float32 uygulamasidir:
  1. FFT Alt-Piksel Hizalama (`structure` + Hanning 2D FFT faz korelasyonu + parabolik tepe)
  2. Gradyan NCC Urun Hizalama (`(scale_x, scale_y, dx, dy)` koordinat inisi)
  3. Frekans-Ayirmali Lineer `Relight Transfer` (dar sigma parlaklik + 4*sigma renk + CHANNEL_FLOOR=0.1)
  4. Cok-Olcekli `Push-Pull` Kenar Dikis Esleme (`seam_match_push_pull` — sifir yama halesi)
  5. Karosuz Kanal-Basi MAD Sensor Gren Esleme (`match_sensor_grain` — en duz %30 Sobel alani)
  6. Silme / Rotus Hayalet Temizligi (`level_fill`) ve Parlak Masa Yansima Onarimi (`repair_reflection`)
  7. Sifir-Difuzyon Float32 3-Isik Stüdyo Aydinlatma (`relight_3d`: 3 isik + rim + golge + okluzyon)
  8. Bit-Birebir `PlateLock` (`ZERO_SNAP = 1/512`), Vektorize SSIM (`label_match`) ve Hayalet Kontrolu

Iki net calisma modu destekler (mimari celiskiyi onler):
  - Mod A (`locked=True`): Kilitli alan pikselleri dondurulmusken isik/renk orani maske DISINDAN Push-Pull
    harmonik alaniyla iceri aktarilir.
  - Mod B (`locked=False`, Relight-in-Place): AI urunu odanin gercek isigiyla serbestce aydinlatir;
    ardindan NCC/FFT hizalama + lineer `Relight Transfer` ham Blender piksellerini sahneye kaynastirir.
"""
from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image

try:
    from scipy import ndimage as _ndimage  # type: ignore
except ImportError:  # pragma: no cover - saf NumPy yedegi
    _ndimage = None

CHANNEL_FLOOR = 0.1
ZERO_SNAP = 1.0 / 512.0
_EPS = 1e-6


# ---------------------------------------------------------------------------
# Temel goruntu donusumleri ve lineer isik uzayi
# ---------------------------------------------------------------------------

def pil_to_float(img: Image.Image) -> np.ndarray:
    """PIL RGB -> float32 (H, W, 3) [0.0, 1.0]."""
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    return arr * (1.0 / 255.0)


def float_to_pil(arr: np.ndarray) -> Image.Image:
    """float32 (H, W, 3) [0.0, 1.0] -> PIL RGB."""
    u8 = np.clip(np.rint(np.asarray(arr, dtype=np.float32) * 255.0), 0.0, 255.0).astype(np.uint8)
    return Image.fromarray(u8, mode="RGB")


def mask_to_float(mask: Image.Image | np.ndarray) -> np.ndarray:
    """PIL L veya NumPy -> float32 (H, W) [0.0, 1.0]."""
    if isinstance(mask, Image.Image):
        arr = np.asarray(mask.convert("L"), dtype=np.float32) * (1.0 / 255.0)
    else:
        arr = np.asarray(mask, dtype=np.float32)
        if arr.ndim == 3:
            arr = arr[..., 0]
        if arr.max(initial=0.0) > 1.001:
            arr = arr * (1.0 / 255.0)
    return np.clip(arr, 0.0, 1.0).astype(np.float32)


def srgb_to_linear(srgb: np.ndarray) -> np.ndarray:
    """IEC 61966-2-1 sRGB [0, 1] -> Lineer isik [0, 1]."""
    x = np.clip(np.asarray(srgb, dtype=np.float32), 0.0, 1.0)
    return np.where(x <= 0.04045, x / 12.92, np.power((x + 0.055) / 1.055, 2.4)).astype(np.float32)


def linear_to_srgb(lin: np.ndarray) -> np.ndarray:
    """Lineer isik [0, 1] -> IEC 61966-2-1 sRGB [0, 1]."""
    x = np.clip(np.asarray(lin, dtype=np.float32), 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 0.0), 1.0 / 2.4) - 0.055).astype(np.float32)


def luma(arr: np.ndarray) -> np.ndarray:
    """Rec.709 parlaklik (H, W) float32."""
    a = np.asarray(arr, dtype=np.float32)
    if a.ndim == 2:
        return a
    return (0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]).astype(np.float32)


def gaussian_blur(arr: np.ndarray, sigma: float) -> np.ndarray:
    """2D veya (H, W, C) uzamsal Gaussian bulaniklastirma (SciPy C-hizi, yoksa saf NumPy)."""
    a = np.asarray(arr, dtype=np.float32)
    s = float(sigma)
    if s <= 1e-4:
        return a.copy()
    if _ndimage is not None:
        if a.ndim == 2:
            return _ndimage.gaussian_filter(a, sigma=s, mode="nearest").astype(np.float32)
        return _ndimage.gaussian_filter(a, sigma=(s, s, 0.0), mode="nearest").astype(np.float32)
    # Saf NumPy ayrilabilir 1D konvolusyon yedegi
    rad = max(1, int(math.ceil(3.0 * s)))
    x = np.arange(-rad, rad + 1, dtype=np.float32)
    k = np.exp(-0.5 * (x / s) ** 2)
    k /= k.sum()

    def _conv1d(data: np.ndarray, axis: int) -> np.ndarray:
        pad_w = [(0, 0)] * data.ndim
        pad_w[axis] = (rad, rad)
        padded = np.pad(data, pad_w, mode="edge")
        return np.apply_along_axis(lambda v: np.convolve(v, k, mode="valid"), axis, padded).astype(np.float32)

    return _conv1d(_conv1d(a, 1), 0)


def _dilate_mask(mask_bin: np.ndarray, radius: int) -> np.ndarray:
    r = int(radius)
    if r <= 0:
        return mask_bin.astype(bool)
    if _ndimage is not None:
        return _ndimage.maximum_filter(mask_bin.astype(np.uint8), size=2 * r + 1) > 0
    # Kutu-bulaniklastirma yedegi
    out = mask_bin.astype(np.float32)
    return gaussian_blur(out, max(0.8, r * 0.6)) > 0.01


def _erode_mask(mask_bin: np.ndarray, radius: int) -> np.ndarray:
    r = int(radius)
    if r <= 0:
        return mask_bin.astype(bool)
    if _ndimage is not None:
        return _ndimage.minimum_filter(mask_bin.astype(np.uint8), size=2 * r + 1) > 0
    return ~_dilate_mask(~mask_bin.astype(bool), r)


def _gradient_mag(gray: np.ndarray) -> np.ndarray:
    """Sobel gradyan buyuklugu hypot(gx, gy) — aydinlatmadan bagimsiz yapisal kenarlar."""
    g = np.asarray(gray, dtype=np.float32)
    if _ndimage is not None:
        gx = _ndimage.sobel(g, axis=1, mode="nearest")
        gy = _ndimage.sobel(g, axis=0, mode="nearest")
    else:
        gy, gx = np.gradient(g)
    return np.hypot(gx, gy).astype(np.float32)


def _warp_affine_2d(
    arr: np.ndarray,
    *,
    dy: float = 0.0,
    dx: float = 0.0,
    scale_y: float = 1.0,
    scale_x: float = 1.0,
    center: Optional[tuple[float, float]] = None,
    order: int = 1,
) -> np.ndarray:
    """Gorseli veya maskeyi merkez cevresinde (scale_y, scale_x) + (dy, dx) ileri donusumle kaydirir.

    Not: Ileri donusum y_out = cy + (y_in - cy) * scale_y + dy -> ters ornekleme:
         y_in = cy + (y_out - cy - dy) / scale_y
    """
    a = np.asarray(arr, dtype=np.float32)
    h, w = a.shape[:2]
    cy = (h - 1) * 0.5 if center is None else float(center[0])
    cx = (w - 1) * 0.5 if center is None else float(center[1])
    sy = max(0.25, float(scale_y))
    sx = max(0.25, float(scale_x))

    if abs(dy) < 1e-4 and abs(dx) < 1e-4 and abs(sy - 1.0) < 1e-4 and abs(sx - 1.0) < 1e-4:
        return a.copy()

    yy, xx = np.meshgrid(np.arange(h, dtype=np.float32), np.arange(w, dtype=np.float32), indexing="ij")
    src_y = cy + (yy - cy - float(dy)) / sy
    src_x = cx + (xx - cx - float(dx)) / sx

    if _ndimage is not None:
        if a.ndim == 2:
            return _ndimage.map_coordinates(a, [src_y, src_x], order=order, mode="nearest").astype(np.float32)
        out = np.empty_like(a)
        for c in range(a.shape[2]):
            out[..., c] = _ndimage.map_coordinates(a[..., c], [src_y, src_x], order=order, mode="nearest")
        return out

    # Saf NumPy bilineer yedek
    y0 = np.clip(np.floor(src_y).astype(np.int32), 0, h - 1)
    x0 = np.clip(np.floor(src_x).astype(np.int32), 0, w - 1)
    y1 = np.clip(y0 + 1, 0, h - 1)
    x1 = np.clip(x0 + 1, 0, w - 1)
    wy = np.clip(src_y - y0, 0.0, 1.0)
    wx = np.clip(src_x - x0, 0.0, 1.0)
    if a.ndim == 3:
        wy = wy[..., None]
        wx = wx[..., None]
    top = a[y0, x0] * (1.0 - wx) + a[y0, x1] * wx
    bot = a[y1, x0] * (1.0 - wx) + a[y1, x1] * wx
    return (top * (1.0 - wy) + bot * wy).astype(np.float32)


# ---------------------------------------------------------------------------
# 1) FFT Alt-Piksel Hizalama (PaintAPlate mathops.py: structure + phase_shift)
# ---------------------------------------------------------------------------

def structure(img: np.ndarray, sigma: float = 8.0) -> np.ndarray:
    """Aydinlatmadan bagimsiz yapisal harita: log(Y + 1e-3) - G_sigma(log(Y + 1e-3))."""
    ly = np.log(np.maximum(luma(img), 0.0) + 1e-3).astype(np.float32)
    return (ly - gaussian_blur(ly, sigma)).astype(np.float32)


def phase_shift(
    ref: np.ndarray,
    img: np.ndarray,
    mask: Optional[np.ndarray] = None,
    *,
    max_shift: float = 8.0,
    sigma: float = 8.0,
) -> tuple[float, float, float]:
    """2D FFT faz korelasyonu + 3-nokta parabol interpolasyonu ile alt-piksel (dy, dx) bulur.

    Donus: `(dy, dx, confidence)` — `img`'yi `ref` ustune oturtmak icin gereken kaydirma.
    Eger `mask` verilirse yalniz o bolge (beyaz = hizalanacak obje) pencerelenir.
    """
    a = structure(ref, sigma=sigma)
    b = structure(img, sigma=sigma)
    h, w = a.shape
    if mask is not None:
        m = mask_to_float(mask)
        if m.shape != (h, w):
            m = _warp_affine_2d(m, order=1)
        # Maske etrafinda yumusak pencerele
        wgt = gaussian_blur((m > 0.1).astype(np.float32), max(2.0, min(h, w) / 40.0))
        if float(wgt.sum()) > 16.0:
            a = a * wgt
            b = b * wgt

    win = np.outer(np.hanning(h), np.hanning(w)).astype(np.float32)
    fa = np.fft.rfft2(a * win)
    fb = np.fft.rfft2(b * win)
    cross = fa * np.conj(fb)
    denom = np.abs(cross) + 1e-8
    corr = np.fft.irfft2(cross / denom, s=(h, w)).real
    corr = np.fft.fftshift(corr)

    cy, cx = h // 2, w // 2
    lim = max(1, int(math.ceil(float(max_shift))))
    y0, y1 = max(1, cy - lim), min(h - 1, cy + lim + 1)
    x0, x1 = max(1, cx - lim), min(w - 1, cx + lim + 1)
    patch = corr[y0:y1, x0:x1]
    if patch.size == 0:
        return 0.0, 0.0, 0.0

    flat_idx = int(np.argmax(patch))
    py_rel, px_rel = divmod(flat_idx, patch.shape[1])
    py, px = y0 + py_rel, x0 + px_rel
    peak = float(corr[py, px])

    # 3-nokta parabolik alt-piksel iyilestirme
    def _parabolic(v_prev: float, v_mid: float, v_next: float) -> float:
        d = v_prev - 2.0 * v_mid + v_next
        if abs(d) < 1e-12:
            return 0.0
        return float(np.clip(0.5 * (v_prev - v_next) / d, -0.5, 0.5))

    sub_y = _parabolic(float(corr[py - 1, px]), peak, float(corr[py + 1, px]))
    sub_x = _parabolic(float(corr[py, px - 1]), peak, float(corr[py, px + 1]))

    dy = float(np.clip((py - cy) + sub_y, -max_shift, max_shift))
    dx = float(np.clip((px - cx) + sub_x, -max_shift, max_shift))
    return dy, dx, peak


def align_subpixel(
    ref: np.ndarray,
    img: np.ndarray,
    mask: Optional[np.ndarray] = None,
    *,
    max_shift: float = 8.0,
) -> tuple[np.ndarray, float, float]:
    """`img`'yi `ref` uzerine alt-piksel hassasiyetle oturtur; `(aligned, dy, dx)` doner."""
    dy, dx, conf = phase_shift(ref, img, mask=mask, max_shift=max_shift)
    if conf < 0.02 or (abs(dy) < 0.02 and abs(dx) < 0.02):
        return np.asarray(img, dtype=np.float32).copy(), 0.0, 0.0
    aligned = _warp_affine_2d(img, dy=dy, dx=dx, order=3)
    return np.clip(aligned, 0.0, 1.0).astype(np.float32), dy, dx


# ---------------------------------------------------------------------------
# 2) Gradyan NCC Hizalama (Open Ads Studio glyph-paste.ts: scaleX, scaleY, dx, dy)
# ---------------------------------------------------------------------------

def _ncc_score(a: np.ndarray, b: np.ndarray, wmask: np.ndarray) -> float:
    va = a[wmask]
    vb = b[wmask]
    if va.size < 16:
        return -1.0
    ma = float(va.mean())
    mb = float(vb.mean())
    da = va - ma
    db = vb - mb
    den = math.sqrt(float((da * da).sum()) * float((db * db).sum()))
    if den < 1e-8:
        return 0.0
    return float((da * db).sum() / den)


def align_packshot_ncc(
    packshot: np.ndarray,
    edited: np.ndarray,
    mask: np.ndarray,
    *,
    max_shift: float = 14.0,
    scale_range: tuple[float, float] = (0.90, 1.12),
    work_max_dim: int = 256,
) -> dict[str, Any]:
    """Gradyan buyuklugu uzerinde 3-turlu koordinat inisiyle `(scale_x, scale_y, dx, dy)` bulur.

    AI modeli urunu hafifce kaydirir veya %3-10 olceklerse, ham Blender urununu + maskesini
    AI sahnesindeki tam konuma geri oturtur.
    """
    src = np.asarray(packshot, dtype=np.float32)
    dst = np.asarray(edited, dtype=np.float32)
    m = mask_to_float(mask)
    h, w = m.shape

    ys, xs = np.nonzero(m >= 0.5)
    if ys.size < 25:
        return {"dx": 0.0, "dy": 0.0, "scale_x": 1.0, "scale_y": 1.0, "ncc": 1.0, "center": (h * 0.5, w * 0.5)}

    cy = float(ys.mean())
    cx = float(xs.mean())

    # Hiz icin kucultulmus calisma izgarasinda ara
    ds = min(1.0, float(work_max_dim) / float(max(h, w)))
    if ds < 0.99:
        sh, sw = max(32, int(round(h * ds))), max(32, int(round(w * ds)))
        src_s = pil_to_float(float_to_pil(src).resize((sw, sh), Image.Resampling.BILINEAR))
        dst_s = pil_to_float(float_to_pil(dst).resize((sw, sh), Image.Resampling.BILINEAR))
        m_s = np.asarray(
            Image.fromarray(np.clip(m * 255.0, 0, 255).astype(np.uint8), mode="L").resize((sw, sh), Image.Resampling.BILINEAR),
            dtype=np.float32,
        ) * (1.0 / 255.0)
        sy_c, sx_c = cy * ds, cx * ds
        max_s = max_shift * ds
    else:
        src_s, dst_s, m_s = src, dst, m
        sy_c, sx_c = cy, cx
        max_s = max_shift

    g_src = _gradient_mag(luma(src_s))
    g_dst = _gradient_mag(luma(dst_s))
    # Maske kenarlarini da hafifce iceren degerlendirme bolgesi
    eval_base = _dilate_mask(m_s >= 0.4, 2)

    # Baslangic tahmini: FFT faz korelasyonu (hizli kaba kayma)
    init_dy, init_dx, conf = phase_shift(dst_s, src_s, mask=m_s, max_shift=max_s)
    dy = init_dy if conf >= 0.03 else 0.0
    dx = init_dx if conf >= 0.03 else 0.0
    scale_y = 1.0
    scale_x = 1.0

    def _eval(c_dy: float, c_dx: float, c_sy: float, c_sx: float) -> float:
        warped_g = _warp_affine_2d(g_src, dy=c_dy, dx=c_dx, scale_y=c_sy, scale_x=c_sx, center=(sy_c, sx_c), order=1)
        warped_m = _warp_affine_2d(eval_base.astype(np.float32), dy=c_dy, dx=c_dx, scale_y=c_sy, scale_x=c_sx, center=(sy_c, sx_c), order=1) > 0.4
        return _ncc_score(warped_g, g_dst, warped_m)

    best_ncc = _eval(dy, dx, scale_y, scale_x)
    base_ncc = _eval(0.0, 0.0, 1.0, 1.0)
    if base_ncc > best_ncc:
        dy, dx, best_ncc = 0.0, 0.0, base_ncc

    s_min, s_max = float(scale_range[0]), float(scale_range[1])
    # 3-turlu kaba -> orta -> ince koordinat inisi
    schedule = [
        (max(1.5, max_s * 0.25), 0.03),
        (max(0.6, max_s * 0.08), 0.012),
        (0.25, 0.004),
    ]
    for step_t, step_s in schedule:
        for _ in range(3):
            improved = False
            # dx
            for d in (-step_t, step_t):
                cand = float(np.clip(dx + d, -max_s, max_s))
                sc = _eval(dy, cand, scale_y, scale_x)
                if sc > best_ncc + 1e-4:
                    dx, best_ncc, improved = cand, sc, True
            # dy
            for d in (-step_t, step_t):
                cand = float(np.clip(dy + d, -max_s, max_s))
                sc = _eval(cand, dx, scale_y, scale_x)
                if sc > best_ncc + 1e-4:
                    dy, best_ncc, improved = cand, sc, True
            # uniform scale
            for ds_step in (-step_s, step_s):
                csy = float(np.clip(scale_y + ds_step, s_min, s_max))
                csx = float(np.clip(scale_x + ds_step, s_min, s_max))
                sc = _eval(dy, dx, csy, csx)
                if sc > best_ncc + 1e-4:
                    scale_y, scale_x, best_ncc, improved = csy, csx, sc, True
            # hafif anizotropik duzeltme
            for ds_step in (-step_s * 0.6, step_s * 0.6):
                csx = float(np.clip(scale_x + ds_step, s_min, s_max))
                sc = _eval(dy, dx, scale_y, csx)
                if sc > best_ncc + 2e-4:
                    scale_x, best_ncc, improved = csx, sc, True
                csy = float(np.clip(scale_y + ds_step, s_min, s_max))
                sc = _eval(dy, dx, csy, scale_x)
                if sc > best_ncc + 2e-4:
                    scale_y, best_ncc, improved = csy, sc, True
            if not improved:
                break

    # Yeterli iyilesme yoksa sifir donusumde kal (yanlis hizalamayi onle)
    if best_ncc < base_ncc + 0.015:
        dy, dx, scale_y, scale_x, best_ncc = 0.0, 0.0, 1.0, 1.0, base_ncc
    else:
        dy /= ds
        dx /= ds

    return {
        "dx": round(float(dx), 3),
        "dy": round(float(dy), 3),
        "scale_x": round(float(scale_x), 5),
        "scale_y": round(float(scale_y), 5),
        "ncc": round(float(best_ncc), 4),
        "center": (cy, cx),
    }


# ---------------------------------------------------------------------------
# 3) Frekans-Ayirmali Lineer Relight Transfer & Golge Fircasi (PaintAPlate)
# ---------------------------------------------------------------------------

def relight_transfer(
    plate: np.ndarray,
    source: np.ndarray,
    relit: np.ndarray,
    *,
    radius: float = 24.0,
    strength: float = 1.0,
    chroma_strength: float = 1.0,
    min_gain: float = 0.35,
    max_gain: float = 2.6,
) -> np.ndarray:
    """Lineer isik uzayinda frekans-ayirmali aydinlatma aktarimi.

    - Parlaklik degisimi Delta_L: dar sigma (`radius`) -> keskin kenarli pencere golgelerini korur.
    - Renk tonu degisimi Delta_C: genis sigma (`4 * radius`) + `CHANNEL_FLOOR = 0.1` -> koyu golgelerde renk patlamasini engeller.
    - Sonuc: `plate_lin * exp(Delta_L + chroma_strength * Delta_C) ** strength` -> `sRGB`.
    """
    p_lin = srgb_to_linear(plate)
    s_lin = srgb_to_linear(source)
    r_lin = srgb_to_linear(relit)

    ys = np.maximum(luma(s_lin), 0.0)
    yr = np.maximum(luma(r_lin), 0.0)

    # Dar frekansli parlaklik orani (log uzayinda)
    d_luma = gaussian_blur(np.log(yr + 1e-3) - np.log(ys + 1e-3), float(radius))

    # Genis frekansli kromatik oran (CHANNEL_FLOOR koyu alanlarda gurultu/renk patlamasini keser)
    denom_s = (1.0 + CHANNEL_FLOOR) * ys[..., None] + 1e-3
    denom_r = (1.0 + CHANNEL_FLOOR) * yr[..., None] + 1e-3
    chroma_s = np.log((s_lin + CHANNEL_FLOOR * ys[..., None] + 1e-3) / denom_s)
    chroma_r = np.log((r_lin + CHANNEL_FLOOR * yr[..., None] + 1e-3) / denom_r)
    d_chroma = gaussian_blur(chroma_r - chroma_s, float(radius) * 4.0) * float(chroma_strength)

    log_ratio = d_luma[..., None] + d_chroma
    ratio = np.clip(np.exp(log_ratio), float(min_gain), float(max_gain)).astype(np.float32)
    if abs(float(strength) - 1.0) > 1e-4:
        ratio = np.power(ratio, float(strength)).astype(np.float32)

    out_lin = np.clip(p_lin * ratio, 0.0, 1.0)
    return linear_to_srgb(out_lin)


def shade_frame(img: np.ndarray, shade_mask: np.ndarray, strength: float = 0.7) -> np.ndarray:
    """Lineer isik uzayinda deterministik golge fircasi / temas golgesi: `img_lin * (1 - s * mask)`."""
    s = float(np.clip(strength, 0.0, 1.0))
    if s <= 1e-5:
        return np.asarray(img, dtype=np.float32).copy()
    m = mask_to_float(shade_mask)
    lin = srgb_to_linear(img)
    factor = np.clip(1.0 - s * m, 0.05, 1.0)[..., None]
    return linear_to_srgb(lin * factor)


# ---------------------------------------------------------------------------
# 4) Cok-Olcekli Push-Pull Dikis Alani (PaintAPlate seam_field + push_pull)
# ---------------------------------------------------------------------------

def push_pull(values: np.ndarray, weights: np.ndarray, levels: int = 12) -> np.ndarray:
    """Cok-olcekli Push-Pull piramidiyle bilinen sinir degerlerini maske icine dikissiz yayar."""
    v = np.asarray(values, dtype=np.float32)
    w = np.clip(np.asarray(weights, dtype=np.float32), 0.0, 1.0)
    if v.ndim == 2:
        v = v[..., None]
        squeeze = True
    else:
        squeeze = False
    if w.ndim == 2:
        w = w[..., None]

    # Push: 1x1 global ortalamaya kadar asagi ornekleme (ic delikte sifir agirlik kalmaz!)
    pyr_v = [v * w]
    pyr_w = [w]
    for _ in range(levels):
        cv, cw = pyr_v[-1], pyr_w[-1]
        h, ww = cv.shape[:2]
        if h <= 1 and ww <= 1:
            break
        nh, nw = max(1, (h + 1) // 2), max(1, (ww + 1) // 2)
        pv = np.pad(cv, ((0, nh * 2 - h), (0, nw * 2 - ww), (0, 0)), mode="constant", constant_values=0.0)
        pw = np.pad(cw, ((0, nh * 2 - h), (0, nw * 2 - ww), (0, 0)), mode="constant", constant_values=0.0)
        dv = 0.25 * (pv[0::2, 0::2] + pv[0::2, 1::2] + pv[1::2, 0::2] + pv[1::2, 1::2])
        dw = 0.25 * (pw[0::2, 0::2] + pw[0::2, 1::2] + pw[1::2, 0::2] + pw[1::2, 1::2])
        pyr_v.append(dv)
        pyr_w.append(dw)

    # En kaba seviye (1x1): tum bilinen piksellerin kesin agirlikli ortalamasi
    cur = pyr_v[-1] / np.maximum(pyr_w[-1], 1e-6)
    # Pull: yukari ornekleme + bilinen degerle (vl / wl) duzgun harmonik birlestirme
    for lvl in range(len(pyr_v) - 2, -1, -1):
        th, tw = pyr_v[lvl].shape[:2]
        up = np.repeat(np.repeat(cur, 2, axis=0), 2, axis=1)[:th, :tw]
        if min(th, tw) >= 4:
            up = gaussian_blur(up, 1.1)
        wl = pyr_w[lvl]
        vl = pyr_v[lvl]
        known_val = vl / np.maximum(wl, 1e-6)
        blend = np.clip(wl * 2.5, 0.0, 1.0)
        cur = np.where(wl > 1e-6, known_val * blend + up * (1.0 - blend), up)

    return cur[..., 0].astype(np.float32) if squeeze else cur.astype(np.float32)


def seam_match_push_pull(
    plate: np.ndarray,
    gen: np.ndarray,
    mask: np.ndarray,
    *,
    band: int = 12,
    strength: float = 1.0,
    min_gain: float = 0.55,
    max_gain: float = 1.85,
) -> np.ndarray:
    """Maske disindaki dar halkada %10-%90 kirpilmis log-RGB farkini olcup Push-Pull ile iceri yayar."""
    m_bin = mask_to_float(mask) >= 0.5
    outer = _dilate_mask(m_bin, max(3, int(band)))
    inner = _dilate_mask(m_bin, 2)
    ring = outer & (~inner)
    if int(ring.sum()) < 12:
        return np.asarray(plate, dtype=np.float32).copy()

    p_lin = srgb_to_linear(plate)
    g_lin = srgb_to_linear(gen)
    diff = np.log(g_lin + 1e-3) - np.log(p_lin + 1e-3)

    # Aykiri degerleri (kucuk obje / parlama) %10-%90 yuzdelik araliginda kirp
    clipped = np.zeros_like(diff)
    for c in range(3):
        vals = diff[..., c][ring]
        lo, hi = float(np.percentile(vals, 10)), float(np.percentile(vals, 90))
        clipped[..., c] = np.clip(diff[..., c], lo, hi)

    field = push_pull(clipped, ring.astype(np.float32))
    field = gaussian_blur(field, max(1.5, float(band) * 0.35))
    ratio = np.clip(np.exp(field * float(strength)), float(min_gain), float(max_gain)).astype(np.float32)
    return linear_to_srgb(np.clip(p_lin * ratio, 0.0, 1.0))


# ---------------------------------------------------------------------------
# 5) Karosuz Kanal-Basi MAD Sensor Gren Esleme (PaintAPlate noise_sigma)
# ---------------------------------------------------------------------------

def measure_noise_sigma(img: np.ndarray, mask: Optional[np.ndarray] = None) -> np.ndarray:
    """En duz %30 Sobel alaninda kanal-basi MAD sensor gurultu sigma'sini olcer."""
    arr = np.asarray(img, dtype=np.float32)
    grad = _gradient_mag(luma(arr))
    hp = arr - gaussian_blur(arr, 1.0)

    valid = np.ones(grad.shape, dtype=bool)
    if mask is not None:
        m = mask_to_float(mask)
        outside = m < 0.2
        if int(outside.sum()) > 64:
            valid = outside

    g_vals = grad[valid]
    if g_vals.size < 32:
        return np.zeros(3, dtype=np.float32)

    thresh = float(np.percentile(g_vals, 30.0))
    flat = valid & (grad <= thresh + 1e-6)
    if int(flat.sum()) < 16:
        flat = valid

    sigmas = np.zeros(3, dtype=np.float32)
    for c in range(3):
        vals = hp[..., c][flat]
        med = float(np.median(vals))
        mad = float(np.median(np.abs(vals - med)))
        sigmas[c] = 1.4826 * mad
    return sigmas


def match_sensor_grain(
    target: np.ndarray,
    ref: np.ndarray,
    mask: Optional[np.ndarray] = None,
    *,
    strength: float = 1.0,
    seed: Optional[int] = None,
) -> np.ndarray:
    """Karosuz (non-tiling) tam kare kanal-basi deterministik sensor greni esleme."""
    s = float(np.clip(strength, 0.0, 1.5))
    if s <= 1e-4:
        return np.asarray(target, dtype=np.float32).copy()

    tgt = np.asarray(target, dtype=np.float32)
    sig_ref = measure_noise_sigma(ref, mask=mask)
    sig_tgt = measure_noise_sigma(tgt, mask=None)
    missing = np.sqrt(np.maximum(sig_ref ** 2 - sig_tgt ** 2, 0.0)) * s
    missing = np.clip(missing, 0.0, 0.045)
    if float(missing.max()) < 1e-4:
        return tgt.copy()

    h, w = tgt.shape[:2]
    rng_seed = int(seed) if seed is not None else (h * 1009 + w * 37 + 17)
    rng = np.random.default_rng(rng_seed)
    noise = rng.standard_normal((h, w, 3), dtype=np.float32)
    noise = gaussian_blur(noise, 0.6)
    # Blur sonrasi standart sapmayi 1.0'a yeniden normalize et
    cur_std = float(noise.std()) or 1.0
    noise = (noise / cur_std) * missing[None, None, :]
    return np.clip(tgt + noise, 0.0, 1.0).astype(np.float32)


# ---------------------------------------------------------------------------
# 6) Level Fill (Hayalet Silme Izi Temizligi) & Yansima Onarimi
# ---------------------------------------------------------------------------

def level_fill(img: np.ndarray, mask: np.ndarray, *, grid: int = 8, bands: int = 5) -> np.ndarray:
    """Silme/rotus sonrasi maske icinde kalan +4..+6 ton soluk hayalet izini 8x8 blok & 5 parlaklik bandinda dengeler."""
    arr = np.asarray(img, dtype=np.float32)
    m = mask_to_float(mask)
    m_bin = m >= 0.5
    outer = _dilate_mask(m_bin, 10) & (~_dilate_mask(m_bin, 2))
    if int(m_bin.sum()) < 16 or int(outer.sum()) < 16:
        return arr.copy()

    h, w = m.shape
    ly = luma(arr)
    out = arr.copy()
    bh = max(8, h // max(1, int(grid)))
    bw = max(8, w // max(1, int(grid)))

    # Global dis referans bandi (yerel blokta dis piksel yoksa yedek)
    g_out_y = ly[outer]
    g_in_y = ly[m_bin]
    global_delta = float(np.median(g_out_y) - np.median(g_in_y))
    global_delta = float(np.clip(global_delta, -0.04, 0.04))

    edges = np.linspace(0.0, 1.0001, max(2, int(bands)) + 1)
    delta_map = np.zeros((h, w), dtype=np.float32)
    for y0 in range(0, h, bh):
        y1 = min(h, y0 + bh)
        for x0 in range(0, w, bw):
            x1 = min(w, x0 + bw)
            bm = m_bin[y0:y1, x0:x1]
            if not np.any(bm):
                continue
            bo = outer[y0:y1, x0:x1]
            if int(bo.sum()) >= 8:
                local_d = float(np.median(ly[y0:y1, x0:x1][bo]) - np.median(ly[y0:y1, x0:x1][bm]))
                local_d = float(np.clip(local_d, -0.04, 0.04))
            else:
                local_d = global_delta
            # Parlaklik bandina gore yumusak agirliklandirma (en karanlik/en parlak uclari koru)
            sub_y = ly[y0:y1, x0:x1]
            for bi in range(len(edges) - 1):
                in_b = bm & (sub_y >= edges[bi]) & (sub_y < edges[bi + 1])
                if np.any(in_b):
                    weight = 0.5 if bi in (0, len(edges) - 2) else 1.0
                    delta_map[y0:y1, x0:x1][in_b] = local_d * weight

    delta_map = gaussian_blur(delta_map, 3.0)
    soft_m = gaussian_blur(m, 2.0)
    out = np.clip(arr + (delta_map * soft_m)[..., None], 0.0, 1.0)
    return out.astype(np.float32)


def repair_reflection(
    img: np.ndarray,
    source: np.ndarray,
    mask: np.ndarray,
    *,
    strip_ratio: float = 0.18,
    opacity: float = 0.25,
) -> np.ndarray:
    """Urunun tabani altindaki %18 yukseklikteki yansima seridini duzeltir (Open Ads Studio)."""
    arr = np.asarray(img, dtype=np.float32).copy()
    src = np.asarray(source, dtype=np.float32)
    m = mask_to_float(mask)
    ys, xs = np.nonzero(m >= 0.5)
    if ys.size < 25:
        return arr

    h, w = m.shape
    top_y, bot_y = int(ys.min()), int(ys.max())
    left_x, right_x = int(xs.min()), int(xs.max())
    prod_h = max(4, bot_y - top_y + 1)
    strip_h = max(2, int(round(prod_h * float(strip_ratio))))
    y_start = min(h - 1, bot_y + 1)
    y_end = min(h, y_start + strip_h)
    avail = y_end - y_start
    if avail < 2:
        return arr

    # 1) AI'in uydurdugu bozuk yansimayi hafifce yumusat
    roi = arr[y_start:y_end, left_x:right_x + 1]
    blurred_roi = gaussian_blur(roi, max(2.0, avail * 0.25))

    # 2) Urunun alt kismindan ters cevrilmis yansima al
    src_top = max(0, bot_y - avail + 1)
    src_slice = src[src_top:bot_y + 1, left_x:right_x + 1][::-1]
    src_mask_slice = m[src_top:bot_y + 1, left_x:right_x + 1][::-1]
    if src_slice.shape[0] != avail:
        return arr

    # Dikey sonumleme (ustten alta 1.0 -> 0.0)
    fade = np.linspace(1.0, 0.0, avail, dtype=np.float32)[:, None]
    alpha = (fade * src_mask_slice * float(np.clip(opacity, 0.0, 0.6)))[..., None]
    # Orijinal maske icine tasmamasi icin yalniz maske disina uygula
    outside = (m[y_start:y_end, left_x:right_x + 1] < 0.2)[..., None]
    alpha = np.where(outside, alpha, 0.0)
    refl_blur = gaussian_blur(src_slice, max(1.0, avail * 0.12))
    blended = blurred_roi * (1.0 - alpha) + refl_blur * alpha
    arr[y_start:y_end, left_x:right_x + 1] = np.clip(blended, 0.0, 1.0)
    return arr


# ---------------------------------------------------------------------------
# 7) Sifir-Difuzyon Float32 3-Isik Relight (EnragedAntelope/comfyui-relight)
# ---------------------------------------------------------------------------

def relight_3d(
    img: np.ndarray,
    *,
    mask: Optional[np.ndarray] = None,
    lights: Optional[list[dict[str, Any]]] = None,
    ambient: float = 0.0,
    rim_amplification: float = 0.0,
    rim_color: tuple[float, float, float] = (1.0, 0.95, 0.85),
    shadow_strength: float = 0.0,
    shadow_offset: tuple[float, float] = (0.02, 0.03),
    effect_strength: float = 1.0,
) -> np.ndarray:
    """0-difuzyon float32 3-isik + rim + golge + maske okluzyonu (`effect_strength=0.0` kesin no-op).

    Her isik sozlugu:
      `{"x": 0.2, "y": 0.15, "radius": 0.65, "intensity": 0.4, "color": (1.0, 0.92, 0.8), "layer": "both"|"fg"|"bg"}`
    """
    arr = np.asarray(img, dtype=np.float32)
    eff = float(np.clip(effect_strength, 0.0, 2.0))
    if eff <= 1e-6:
        return arr.copy()

    h, w = arr.shape[:2]
    lin = srgb_to_linear(arr)
    m = mask_to_float(mask) if mask is not None else np.ones((h, w), dtype=np.float32)

    yy, xx = np.meshgrid(np.linspace(0.0, 1.0, h, dtype=np.float32), np.linspace(0.0, 1.0, w, dtype=np.float32), indexing="ij")
    light_accum = np.ones((h, w, 3), dtype=np.float32) * (1.0 + float(ambient))

    for lgt in (lights or [])[:3]:
        lx = float(lgt.get("x", 0.5))
        ly_p = float(lgt.get("y", 0.2))
        rad = max(0.05, float(lgt.get("radius", 0.6)))
        inten = float(lgt.get("intensity", 0.35))
        col = np.asarray(lgt.get("color", (1.0, 0.95, 0.88)), dtype=np.float32).reshape(1, 1, 3)
        layer = str(lgt.get("layer", "both")).lower()

        dist2 = (xx - lx) ** 2 + (yy - ly_p) ** 2
        falloff = np.exp(-dist2 / (2.0 * rad * rad)).astype(np.float32)
        if layer == "fg":
            falloff = falloff * m
        elif layer == "bg":
            # Maske-farkinda 3D okluzyon: arka isik on siluetin ustune tasmaz
            falloff = falloff * (1.0 - m)
        light_accum += falloff[..., None] * inten * col

    out_lin = lin * light_accum

    # Maske kenar rim isigi
    if mask is not None and float(rim_amplification) > 1e-4:
        edge = np.clip(_dilate_mask(m >= 0.5, 2).astype(np.float32) - _erode_mask(m >= 0.5, 2).astype(np.float32), 0.0, 1.0)
        rim = gaussian_blur(edge, 1.8) * m
        rcol = np.asarray(rim_color, dtype=np.float32).reshape(1, 1, 3)
        out_lin = out_lin + rim[..., None] * float(rim_amplification) * rcol * 0.35

    # Arka plana dusen golge
    if mask is not None and float(shadow_strength) > 1e-4:
        dy_px = float(shadow_offset[0]) * h
        dx_px = float(shadow_offset[1]) * w
        shifted_m = _warp_affine_2d(m, dy=dy_px, dx=dx_px, order=1)
        cast = gaussian_blur(shifted_m, max(2.0, min(h, w) * 0.015)) * (1.0 - m)
        out_lin = out_lin * (1.0 - float(np.clip(shadow_strength, 0.0, 0.9)) * cast[..., None])

    relit_srgb = linear_to_srgb(np.clip(out_lin, 0.0, 1.0))
    if abs(eff - 1.0) > 1e-4:
        relit_srgb = np.clip(arr * (1.0 - eff) + relit_srgb * eff, 0.0, 1.0)
    return relit_srgb.astype(np.float32)


# ---------------------------------------------------------------------------
# 8) PlateLock (ZERO_SNAP), Vektorize SSIM, PSNR & Hayalet Kontrolu
# ---------------------------------------------------------------------------

def compute_psnr(a: np.ndarray, b: np.ndarray, mask: Optional[np.ndarray] = None) -> float:
    x = np.asarray(a, dtype=np.float32)
    y = np.asarray(b, dtype=np.float32)
    if mask is not None:
        sel = mask_to_float(mask) >= 0.5
        if not np.any(sel):
            return 99.0
        diff = x[sel] - y[sel]
    else:
        diff = x - y
    mse = float(np.mean(diff * diff))
    if mse <= 1e-10:
        return 99.0
    return round(float(10.0 * math.log10(1.0 / mse)), 2)


def compute_ssim_masked(img_a: np.ndarray, img_b: np.ndarray, mask: Optional[np.ndarray] = None, *, sigma: float = 1.5) -> float:
    """Vektorize yerel parlaklik SSIM (yalniz maske icinde, Open Ads Studio label_match uyumlu)."""
    la = luma(img_a)
    lb = luma(img_b)
    c1 = 0.01 ** 2
    c2 = 0.03 ** 2

    mu_a = gaussian_blur(la, sigma)
    mu_b = gaussian_blur(lb, sigma)
    mu_a2 = mu_a * mu_a
    mu_b2 = mu_b * mu_b
    mu_ab = mu_a * mu_b

    sig_a2 = np.maximum(0.0, gaussian_blur(la * la, sigma) - mu_a2)
    sig_b2 = np.maximum(0.0, gaussian_blur(lb * lb, sigma) - mu_b2)
    sig_ab = gaussian_blur(la * lb, sigma) - mu_ab

    ssim_map = ((2.0 * mu_ab + c1) * (2.0 * sig_ab + c2)) / ((mu_a2 + mu_b2 + c1) * (sig_a2 + sig_b2 + c2))
    if mask is not None:
        sel = mask_to_float(mask) >= 0.5
        if int(sel.sum()) < 8:
            return 1.0
        return float(np.clip(ssim_map[sel].mean(), 0.0, 1.0))
    return float(np.clip(ssim_map.mean(), 0.0, 1.0))


def plate_lock_composite(
    plate: np.ndarray,
    edited: np.ndarray,
    edit_mask: np.ndarray,
    *,
    feather: float = 1.0,
    zero_snap: float = ZERO_SNAP,
) -> tuple[np.ndarray, dict[str, Any]]:
    """`edit_mask <= zero_snap` olan pikselleri `plate`'den bit-birebir (kayipsiz) kopyalar."""
    p = np.asarray(plate, dtype=np.float32)
    e = np.asarray(edited, dtype=np.float32)
    m = mask_to_float(edit_mask)
    if feather > 1e-3:
        m = gaussian_blur(m, float(feather))
    m = np.where(m <= float(zero_snap), 0.0, m).astype(np.float32)
    out = np.where(m[..., None] <= 0.0, p, p * (1.0 - m[..., None]) + e * m[..., None]).astype(np.float32)
    outside = m <= 0.0
    outside_psnr = compute_psnr(p, out, outside.astype(np.float32))
    return out, {
        "outside_psnr": outside_psnr,
        "locked_ratio": round(float(outside.mean()), 4),
        "bit_exact_outside": bool(outside_psnr >= 99.0),
    }


def ghost_check(raw_ai: np.ndarray, final_img: np.ndarray, mask: np.ndarray, *, band: int = 10) -> dict[str, Any]:
    """Maskenin hemen disindaki dar seritte hayalet cift-baski / kenar halesi anomalisini olcer."""
    m_bin = mask_to_float(mask) >= 0.5
    outer = _dilate_mask(m_bin, max(4, int(band))) & (~_dilate_mask(m_bin, 2))
    if int(outer.sum()) < 16:
        return {"ring_mae": 0.0, "ring_ssim": 1.0, "ghost_detected": False}
    diff = np.abs(np.asarray(final_img, dtype=np.float32)[outer] - np.asarray(raw_ai, dtype=np.float32)[outer])
    mae = float(diff.mean())
    ring_ssim = compute_ssim_masked(raw_ai, final_img, outer.astype(np.float32))
    return {
        "ring_mae": round(mae, 5),
        "ring_ssim": round(ring_ssim, 4),
        "ghost_detected": bool(mae > 0.08 or ring_ssim < 0.82),
    }


# ---------------------------------------------------------------------------
# 9) Birlesik Urun Koruma Orkestratoru (Mod A: Kilitli | Mod B: Relight-in-Place)
# ---------------------------------------------------------------------------

def align_and_paste_protected(
    packshot: Image.Image | np.ndarray,
    edited: Image.Image | np.ndarray,
    protect_mask: Image.Image | np.ndarray,
    *,
    layout: Optional[Image.Image | np.ndarray] = None,
    excl_mask: Optional[Image.Image | np.ndarray] = None,
    align_mode: str = "ncc",
    relight: bool = True,
    seam_match: bool = True,
    grain: float = 0.35,
    reflection: bool = False,
    feather: Optional[float] = None,
    max_shift: float = 12.0,
) -> tuple[Image.Image, dict[str, Any]]:
    """Ham Blender urununu AI sahnesine milimetrik hizalama + lineer isik aktarimi + MAD gren ile oturtur.

    - `layout` verilirse (Mod A — kilitli urun): dis yuzeydeki AI/layout isik orani Push-Pull ile urune aktarilir.
    - `layout is None` (Mod B — Relight-in-Place): urun icindeki AI isigi frekans-ayirmali `Relight Transfer` ile aktarilir.
    Donus: `(PIL.Image, report_dict)` (dx, dy, scale_x, scale_y, ssim, ghost_check, psnr).
    """
    ai_arr = pil_to_float(edited) if isinstance(edited, Image.Image) else np.asarray(edited, dtype=np.float32)
    h, w = ai_arr.shape[:2]

    if isinstance(packshot, Image.Image):
        src_im = packshot.convert("RGB")
        if src_im.size != (w, h):
            src_im = src_im.resize((w, h), Image.Resampling.LANCZOS)
        src_arr = pil_to_float(src_im)
    else:
        src_arr = np.asarray(packshot, dtype=np.float32)

    if isinstance(protect_mask, Image.Image):
        m_im = protect_mask.convert("L")
        if m_im.size != (w, h):
            m_im = m_im.resize((w, h), Image.Resampling.BILINEAR)
        m_arr = mask_to_float(m_im)
    else:
        m_arr = mask_to_float(protect_mask)

    if float((m_arr >= 0.5).sum()) < 8:
        return float_to_pil(ai_arr), {"skipped": True, "reason": "empty_mask"}

    # 1) Hizalama: kilitli (layout != None) modda kayma minimal -> yalniz FFT alt-piksel;
    #    serbest (Relight-in-Place) modda NCC (scale + shift) veya FFT
    align_info: dict[str, Any] = {"dx": 0.0, "dy": 0.0, "scale_x": 1.0, "scale_y": 1.0, "ncc": 1.0}
    aligned_src = src_arr
    aligned_mask = m_arr

    mode_norm = (align_mode or "none").lower()
    if mode_norm == "ncc" and layout is None:
        align_info = align_packshot_ncc(src_arr, ai_arr, m_arr, max_shift=max_shift)
        if any(abs(align_info[k] - v) > 1e-3 for k, v in (("dx", 0.0), ("dy", 0.0), ("scale_x", 1.0), ("scale_y", 1.0))):
            aligned_src = _warp_affine_2d(
                src_arr,
                dy=align_info["dy"],
                dx=align_info["dx"],
                scale_y=align_info["scale_y"],
                scale_x=align_info["scale_x"],
                center=align_info["center"],
                order=3,
            )
            aligned_mask = _warp_affine_2d(
                m_arr,
                dy=align_info["dy"],
                dx=align_info["dx"],
                scale_y=align_info["scale_y"],
                scale_x=align_info["scale_x"],
                center=align_info["center"],
                order=1,
            )
            aligned_src = np.clip(aligned_src, 0.0, 1.0)
            aligned_mask = np.clip(aligned_mask, 0.0, 1.0)
    elif mode_norm in ("fft", "ncc"):
        dy, dx, conf = phase_shift(ai_arr, src_arr, mask=m_arr, max_shift=min(8.0, max_shift))
        if conf >= 0.04 and (abs(dy) >= 0.15 or abs(dx) >= 0.15):
            aligned_src = np.clip(_warp_affine_2d(src_arr, dy=dy, dx=dx, order=3), 0.0, 1.0)
            aligned_mask = np.clip(_warp_affine_2d(m_arr, dy=dy, dx=dx, order=1), 0.0, 1.0)
            align_info.update({"dx": round(dx, 3), "dy": round(dy, 3), "fft_conf": round(conf, 4)})

    # 2) Aydinlatma aktarimi
    lit = aligned_src
    if relight:
        if layout is not None:
            # Mod A: dis yuzeydeki AI / layout oranini Push-Pull ile urune aktar
            if isinstance(layout, Image.Image):
                lay_im = layout.convert("RGB")
                if lay_im.size != (w, h):
                    lay_im = lay_im.resize((w, h), Image.Resampling.LANCZOS)
                lay_arr = pil_to_float(lay_im)
            else:
                lay_arr = np.asarray(layout, dtype=np.float32)
            ex_arr = mask_to_float(excl_mask) if excl_mask is not None else aligned_mask
            if ex_arr.shape != (h, w):
                ex_arr = aligned_mask
            # Dis yuzeyin (ai / lay) dogrudan lineer orani Push-Pull ile iceri yayilir (kilitli urun baskisi korunur)
            lay_lin = srgb_to_linear(lay_arr)
            ai_lin = srgb_to_linear(ai_arr)
            ex_bin = ex_arr >= 0.5
            outside = ~_dilate_mask(ex_bin, 3)
            if int(outside.sum()) >= 16:
                log_diff = np.log(ai_lin + 1e-3) - np.log(lay_lin + 1e-3)
                clipped = np.zeros_like(log_diff)
                for c in range(3):
                    vals = log_diff[..., c][outside]
                    lo, hi = float(np.percentile(vals, 5)), float(np.percentile(vals, 95))
                    clipped[..., c] = np.clip(log_diff[..., c], lo, hi)
                field = gaussian_blur(push_pull(clipped, outside.astype(np.float32)), max(3.0, min(h, w) / 48.0))
                ratio = np.clip(np.exp(field), 0.50, 1.95).astype(np.float32)
                lit = linear_to_srgb(np.clip(srgb_to_linear(aligned_src) * ratio, 0.0, 1.0))
        else:
            # Mod B: Relight-in-Place (lineer frekans-ayirmali Relight Transfer; baski renkleri %100 sadik)
            # Not: Packshot'in dis arka plani AI odasindan farkli olabilecegi icin oran yalniz maske icinden olculur.
            rad = max(12.0, min(42.0, float(min(h, w)) / 14.0))
            m_in = (aligned_mask >= 0.5).astype(np.float32)
            # Maske disindaki arka plan farkinin blur ile maske kenarina sizmasini onlemek icin maske ici ortalama dolgu
            src_lin = srgb_to_linear(aligned_src)
            ai_lin = srgb_to_linear(ai_arr)
            ys = np.maximum(luma(src_lin), 0.0)
            yr = np.maximum(luma(ai_lin), 0.0)
            log_dy = np.log(yr + 1e-3) - np.log(ys + 1e-3)
            # Maske icinde normalize edilmis Gaussian bulaniklastirma (arka plan sizintisi = 0!)
            w_blur = np.maximum(gaussian_blur(m_in, rad), 1e-5)
            d_luma = gaussian_blur(log_dy * m_in, rad) / w_blur
            denom_s = (1.0 + CHANNEL_FLOOR) * ys[..., None] + 1e-3
            denom_r = (1.0 + CHANNEL_FLOOR) * yr[..., None] + 1e-3
            d_c_raw = np.log((ai_lin + CHANNEL_FLOOR * yr[..., None] + 1e-3) / denom_r) - np.log((src_lin + CHANNEL_FLOOR * ys[..., None] + 1e-3) / denom_s)
            w_c_blur = np.maximum(gaussian_blur(m_in, rad * 3.0), 1e-5)[..., None]
            d_chroma = (gaussian_blur(d_c_raw * m_in[..., None], rad * 3.0) / w_c_blur) * 0.42
            ratio = np.clip(np.exp(d_luma[..., None] + d_chroma), 0.35, 3.8).astype(np.float32)
            lit = linear_to_srgb(np.clip(src_lin * ratio, 0.0, 1.0))

    # 3) Karosuz kanal-basi MAD sensor greni
    if grain > 0.0:
        lit = match_sensor_grain(lit, ai_arr, mask=aligned_mask, strength=float(grain))

    # 4) ZERO_SNAP bit-birebir maske disi koruma ile kompozit
    f_px = float(feather) if feather is not None else max(0.7, min(1.5, float(min(h, w)) / 1800.0))
    comp, lock_rep = plate_lock_composite(ai_arr, lit, aligned_mask, feather=f_px, zero_snap=ZERO_SNAP)

    # 5) Opsiyonel parlak masa yansima onarimi
    if reflection:
        comp = repair_reflection(comp, lit, aligned_mask)

    # 6) Otomatik SSIM (urun sadakati) + hayalet cift-baski denetimi
    # Not: Isiklandirilmis `lit` ile `comp` arasindaki SSIM yapistirma sadakatini,
    #      `aligned_src` ile `comp` arasindaki SSIM yapisal doku korunumunu olcer.
    ssim_struct = compute_ssim_masked(aligned_src, comp, aligned_mask)
    ssim_lit = compute_ssim_masked(lit, comp, aligned_mask)
    ghost = ghost_check(ai_arr, comp, aligned_mask)

    report = {
        **align_info,
        "mode": "locked_harmonic" if layout is not None else "relight_in_place",
        "ssim_structure": round(ssim_struct, 4),
        "ssim_label_match": round(ssim_lit, 4),
        "outside_psnr": lock_rep["outside_psnr"],
        "bit_exact_outside": lock_rep["bit_exact_outside"],
        "ghost": ghost,
    }
    return float_to_pil(comp), report


def panorama_seam_prep_roll(img: Image.Image) -> Image.Image:
    """360° equirectangular panoramayi yatayda `width // 2` kaydirarak kenar dikisini ortaya getirir."""
    w, h = img.size
    shift = w // 2
    arr = np.asarray(img)
    rolled = np.roll(arr, shift=shift, axis=1)
    return Image.fromarray(rolled, mode=img.mode)


def panorama_seam_mask(width: int, height: int, strip_px: int = 64, blur_px: float = 10.0) -> Image.Image:
    """360° PanoramaSeamPrep icin orta dikey serit maskesi (beyaz = inpaint edilecek dikis)."""
    cx = width // 2
    half = max(4, int(strip_px) // 2)
    m = np.zeros((height, width), dtype=np.float32)
    m[:, max(0, cx - half):min(width, cx + half)] = 1.0
    if blur_px > 0:
        m = gaussian_blur(m, float(blur_px))
    return Image.fromarray(np.clip(np.rint(m * 255.0), 0, 255).astype(np.uint8), mode="L")


def build_ingredients_sheet(
    image_paths: list[Path | str],
    dest: Path | str,
    *,
    width: int = 1280,
    height: int = 720,
    bg: tuple[int, int, int] = (0, 0, 0),
    pad: int = 16,
) -> Path:
    """LTX-2.5 IC-LoRA-Ingredients icin saf siyah (#000000), yazisiz ve cercevesiz birlesik referans sayfasi olusturur.

    Kutuphanedeki kirpilmis tekil PNG'leri (BiRefNet seffaf RGBA dahil) oranini bozmadan dengeli bir 16:9 siyah tuvale yerlestirir.
    """
    from PIL import ImageOps

    paths = [Path(p) for p in image_paths if p]
    if not paths:
        raise ValueError("build_ingredients_sheet icin en az 1 gorsel yolu gerekli")

    n = len(paths)
    if n == 1:
        cols, rows = 1, 1
    elif n == 2:
        cols, rows = 2, 1
    elif n == 3:
        cols, rows = 3, 1
    elif n == 4:
        cols, rows = 2, 2
    else:
        cols = 3
        rows = int(math.ceil(n / 3))

    w = max(256, int(width))
    h = max(256, int(height))
    p = max(0, int(pad))
    cell_w = max(64, (w - (cols + 1) * p) // cols)
    cell_h = max(64, (h - (rows + 1) * p) // rows)

    canvas = Image.new("RGB", (w, h), color=bg)
    for idx, img_path in enumerate(paths):
        r, c = divmod(idx, cols)
        # Son satirda eksik eleman varsa ortala
        items_in_row = cols if (r < rows - 1 or n % cols == 0) else (n % cols)
        row_total_w = items_in_row * cell_w + (items_in_row - 1) * p
        row_start_x = (w - row_total_w) // 2
        cx0 = row_start_x + c * (cell_w + p)
        cy0 = p + r * (cell_h + p)

        with Image.open(img_path) as raw:
            im = ImageOps.exif_transpose(raw)
            if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                rgba = im.convert("RGBA")
                rgba.thumbnail((cell_w, cell_h), Image.Resampling.LANCZOS)
                tile = Image.new("RGB", rgba.size, color=bg)
                tile.paste(rgba, (0, 0), mask=rgba.split()[3])
            else:
                tile = im.convert("RGB")
                tile.thumbnail((cell_w, cell_h), Image.Resampling.LANCZOS)
            ox = cx0 + (cell_w - tile.width) // 2
            oy = cy0 + (cell_h - tile.height) // 2
            canvas.paste(tile, (ox, oy))

    out = Path(dest)
    out.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out, format="PNG")
    return out
