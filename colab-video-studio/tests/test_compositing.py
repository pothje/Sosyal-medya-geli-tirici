"""Saf CPU VFX Kompozitleme Motoru (`studio.compositing`) deterministik birim testleri (0 GPU / 0 CU)."""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw

from studio import compositing as comp


def _make_textured_scene(h: int = 192, w: int = 192) -> tuple[np.ndarray, np.ndarray]:
    """Yuksek dokulu puzzle + ahşap arka plan ve ortadaki urun maskesi."""
    yy, xx = np.meshgrid(np.linspace(0.0, 1.0, h, dtype=np.float32), np.linspace(0.0, 1.0, w, dtype=np.float32), indexing="ij")
    bg = np.stack([
        0.35 + 0.10 * np.sin(xx * 24.0),
        0.28 + 0.08 * np.cos(yy * 18.0),
        0.22 + 0.06 * np.sin((xx + yy) * 20.0),
    ], axis=-1).astype(np.float32)

    mask = np.zeros((h, w), dtype=np.float32)
    mask[44:148, 44:148] = 1.0

    # Keskin puzzle deseni (coklu frekansli kenarlar + belirgin renk bloklari)
    prod = bg.copy()
    inner = mask > 0.5
    pattern_r = 0.55 + 0.35 * np.sin(xx * 55.0) * np.cos(yy * 45.0)
    pattern_g = 0.35 + 0.30 * np.cos(xx * 38.0 - yy * 42.0)
    pattern_b = 0.50 + 0.35 * np.sin((xx - yy) * 60.0)
    grid = (((np.arange(h)[:, None] % 16) < 2) | ((np.arange(w)[None, :] % 16) < 2)).astype(np.float32)
    prod[..., 0] = np.where(inner, np.clip(pattern_r * (1.0 - 0.55 * grid), 0.05, 0.95), bg[..., 0])
    prod[..., 1] = np.where(inner, np.clip(pattern_g * (1.0 - 0.55 * grid), 0.05, 0.95), bg[..., 1])
    prod[..., 2] = np.where(inner, np.clip(pattern_b * (1.0 - 0.55 * grid), 0.05, 0.95), bg[..., 2])
    return prod.astype(np.float32), mask


def test_srgb_linear_roundtrip():
    vals = np.linspace(0.0, 1.0, 257, dtype=np.float32)
    rt = comp.linear_to_srgb(comp.srgb_to_linear(vals))
    assert float(np.max(np.abs(rt - vals))) < 1e-5


def test_fft_subpixel_alignment_recovers_shift_under_lighting_change():
    ref, mask = _make_textured_scene(192, 192)
    # Bilinen alt-piksel kayma (+2.4 px y, -3.2 px x) + guclu sicak aydinlatma degisimi!
    shifted = comp._warp_affine_2d(ref, dy=2.4, dx=-3.2, order=3)
    relit_shifted = comp.linear_to_srgb(np.clip(comp.srgb_to_linear(shifted) * np.array([1.35, 1.15, 0.80], dtype=np.float32), 0.0, 1.0))

    aligned, dy, dx = comp.align_subpixel(ref, relit_shifted, max_shift=8.0)
    # Geri oturtma kaymasi (-2.4, +3.2) civarinda olmali (< 0.25 px hata!)
    assert abs(dy - (-2.4)) < 0.25, f"dy={dy}"
    assert abs(dx - 3.2) < 0.25, f"dx={dx}"
    assert comp.compute_ssim_masked(ref, aligned, mask) > 0.90


def test_ncc_packshot_alignment_recovers_shift_and_scale():
    src, mask = _make_textured_scene(192, 192)
    cy, cx = 96.0, 96.0
    # AI urunu +3 px saga, -2 px yukari kaydirip %5 buyuttu + isigi degistirdi
    ai = comp._warp_affine_2d(src, dy=-2.0, dx=3.0, scale_y=1.05, scale_x=1.05, center=(cy, cx), order=3)
    ai = comp.linear_to_srgb(np.clip(comp.srgb_to_linear(ai) * np.array([1.20, 1.05, 0.90], dtype=np.float32), 0.0, 1.0))

    info = comp.align_packshot_ncc(src, ai, mask, max_shift=10.0)
    assert abs(info["dx"] - 3.0) < 0.5, info
    assert abs(info["dy"] - (-2.0)) < 0.5, info
    assert abs(info["scale_x"] - 1.05) < 0.02, info
    assert info["ncc"] > 0.82, info


def test_relight_transfer_preserves_sharp_structure_with_room_gradient():
    plate, mask = _make_textured_scene(160, 160)
    # Soldan saga sicak pencere isigi gradyani + sagda keskin golge
    xx = np.linspace(0.0, 1.0, 160, dtype=np.float32)[None, :, None]
    light = np.concatenate([1.5 - 0.8 * xx, 1.3 - 0.7 * xx, 1.0 - 0.5 * xx], axis=-1)
    relit = comp.linear_to_srgb(np.clip(comp.srgb_to_linear(plate) * light, 0.0, 1.0))
    # Relit uzerine hafif difuzyon bulanikligi ekle (AI ciktisi gibi)
    relit_blur = comp.gaussian_blur(relit, 2.0)

    out = comp.relight_transfer(plate, plate, relit_blur, radius=16.0, strength=1.0)
    # Sol taraf sagdan belirgin aydinlik olmali VE ince puzzle dokusu (SSIM > 0.96) korunmali!
    assert float(comp.luma(out[:, 45:65]).mean()) > float(comp.luma(out[:, 115:135]).mean()) + 0.04
    assert comp.compute_ssim_masked(relit, out, mask) > 0.96


def test_shade_frame_darkens_linearly():
    plate, mask = _make_textured_scene(96, 96)
    shaded = comp.shade_frame(plate, mask, strength=0.7)
    assert float(comp.luma(shaded[mask > 0.5]).mean()) < float(comp.luma(plate[mask > 0.5]).mean()) * 0.7
    assert np.allclose(shaded[mask < 0.1], plate[mask < 0.1], atol=1e-5)


def test_seam_match_push_pull_eliminates_exposure_mismatch():
    plate, mask = _make_textured_scene(128, 128)
    # AI odasi 1.4x daha aydinlik
    gen = comp.linear_to_srgb(np.clip(comp.srgb_to_linear(plate) * 1.4, 0.0, 1.0))
    matched = comp.seam_match_push_pull(plate, gen, mask, band=12, strength=1.0)
    diff_before = abs(float(comp.luma(plate[mask > 0.5]).mean()) - float(comp.luma(gen[mask > 0.5]).mean()))
    diff_after = abs(float(comp.luma(matched[mask > 0.5]).mean()) - float(comp.luma(gen[mask > 0.5]).mean()))
    assert diff_after < diff_before * 0.35


def test_mad_sensor_grain_is_non_tiling_and_matches_reference():
    clean = np.full((192, 192, 3), 0.5, dtype=np.float32)
    rng = np.random.default_rng(123)
    noisy_ref = np.clip(clean + rng.normal(0.0, 0.025, clean.shape).astype(np.float32), 0.0, 1.0)

    sig_clean = comp.measure_noise_sigma(clean)
    sig_ref = comp.measure_noise_sigma(noisy_ref)
    assert float(sig_clean.mean()) < 1e-4
    assert float(sig_ref.mean()) > 0.01

    grained = comp.match_sensor_grain(clean, noisy_ref, strength=1.0, seed=7)
    assert float(comp.measure_noise_sigma(grained).mean()) > 0.005
    # Karosuz (non-tiling): 0..64 ve 128..192 bloklari birebir ayni olmamali!
    assert not np.allclose(grained[:64, :64], grained[128:192, 128:192])


def test_level_fill_reduces_pale_erase_footprint():
    base = np.full((128, 128, 3), 0.45, dtype=np.float32)
    mask = np.zeros((128, 128), dtype=np.float32)
    mask[40:88, 40:88] = 1.0
    # Silme izi: maske ici +0.025 (~+6/255) daha soluk
    ghosted = base.copy()
    ghosted[mask > 0.5] += 0.025
    cleaned = comp.level_fill(ghosted, mask)
    err_before = abs(float(cleaned[mask < 0.1].mean()) - float(ghosted[mask > 0.5].mean()))
    err_after = abs(float(cleaned[mask < 0.1].mean()) - float(cleaned[mask > 0.5].mean()))
    assert err_after < err_before * 0.35


def test_plate_lock_zero_snap_is_bit_exact_outside_mask():
    plate, mask = _make_textured_scene(128, 128)
    edited = np.clip(plate * 0.5 + 0.3, 0.0, 1.0)
    out, rep = comp.plate_lock_composite(plate, edited, mask, feather=1.0)
    assert rep["bit_exact_outside"] is True
    assert rep["outside_psnr"] == 99.0
    # Uzak arka plan pikselleri bit-birebir ayni
    assert np.array_equal(out[:20, :20], plate[:20, :20])


def test_relight_3d_exact_noop_and_mask_occlusion():
    plate, mask = _make_textured_scene(128, 128)
    noop = comp.relight_3d(plate, mask=mask, lights=[{"x": 0.2, "y": 0.2, "intensity": 0.8}], effect_strength=0.0)
    assert np.array_equal(noop, plate)

    # Sadece arka plan isigi (`layer="bg"`): maske icindeki on obje aydinlanmamali!
    bg_lit = comp.relight_3d(
        plate, mask=mask,
        lights=[{"x": 0.5, "y": 0.5, "radius": 0.8, "intensity": 0.8, "layer": "bg"}],
        effect_strength=1.0,
    )
    assert float(comp.luma(bg_lit[mask < 0.1]).mean()) > float(comp.luma(plate[mask < 0.1]).mean()) + 0.06
    assert abs(float(comp.luma(bg_lit[mask > 0.5]).mean()) - float(comp.luma(plate[mask > 0.5]).mean())) < 1e-4


def test_align_and_paste_protected_end_to_end_with_reflection_and_ghost_check():
    src, mask = _make_textured_scene(160, 160)
    # AI ciktisi: urun biraz daha aydinlik ve bulanik
    ai = comp.linear_to_srgb(np.clip(comp.srgb_to_linear(comp.gaussian_blur(src, 1.8)) * 1.25, 0.0, 1.0))

    pil_out, rep = comp.align_and_paste_protected(
        comp.float_to_pil(src),
        comp.float_to_pil(ai),
        Image.fromarray((mask * 255).astype(np.uint8), mode="L"),
        align_mode="ncc",
        relight=True,
        grain=0.25,
        reflection=True,
    )
    assert pil_out.size == (160, 160)
    assert rep["ssim_label_match"] > 0.99
    assert rep["ssim_structure"] > 0.92
    assert rep["bit_exact_outside"] is True
    assert rep["ghost"]["ghost_detected"] is False


def test_panorama_seam_prep_roll_and_mask():
    im = Image.new("RGB", (256, 128), (10, 20, 30))
    ImageDraw.Draw(im).rectangle([0, 0, 15, 127], fill=(240, 20, 20))
    rolled = comp.panorama_seam_prep_roll(im)
    # Sol kenar (x=0) tam ortaya (x=128) tasinmis olmali; ikinci roll geri getirir
    assert rolled.getpixel((130, 64))[0] > 200
    assert np.array_equal(np.asarray(comp.panorama_seam_prep_roll(rolled)), np.asarray(im))
    sm = comp.panorama_seam_mask(256, 128, strip_px=64, blur_px=10.0)
    assert sm.getpixel((128, 64)) == 255
    assert sm.getpixel((10, 64)) == 0
