"""Deterministik Video Urun Kompozitoru (Kategori B Kilidi — Yerel, 0 Colab CU).

Yapay zekanin urettigi sinematik video uzerine (Kategori A: karakter, oda, atmosfer, ses),
Blender'in ayni kamera yolundan render ettigi gercek 3D urunu (Kategori B: puzzle baskisi,
kesim hatlari, kutu yazilari, logolar) kare-kare deterministik olarak geri oturtur:

  1. İstege bagli Blender Shadow Catcher temas golgesini masaya carpar (`_apply_contact_shadow`).
  2. AI videosunun aydinlik / renk sicakligi / yonlu isik alanini CIELAB uzayinda olcup
     zamansal EMA filtresiyle yumusatarak (flicker-free!) Blender urunune aktarir.
  3. AI videosunun gercek kamera sensor grenini urun yuzeyine esler (`_match_sensor_grain`).
  4. Orijinal AI ses akisini (varsa) kayipsiz olarak final MP4'e aktarir.
  5. Hem hareketli Blender animasyon gecislerini (.mp4) hem sabit tripod tek karelerini (.png) destekler.
"""
from __future__ import annotations

import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from PIL import Image, ImageChops, ImageFilter, ImageStat

from .photo import _apply_contact_shadow, _lab_transforms, _match_sensor_grain
from .qc_check import IMAGE_EXTS, VIDEO_EXTS, QcError, probe_video, run_video_qc, save_qc_report


class CompositeError(Exception):
    pass


class _FrameStream:
    """Video (.mp4) veya tek kare (.png) kaynagini birlesik RGB/L kare akisi olarak sunar."""

    def __init__(self, path: Path, width: int, height: int, is_mask: bool = False):
        self.path = Path(path)
        self.width = width
        self.height = height
        self.is_mask = is_mask
        self._still: Optional[Image.Image] = None
        self._last: Optional[Image.Image] = None
        self._proc: Optional[subprocess.Popen] = None
        self._frame_bytes = width * height * 3

        if not self.path.is_file():
            raise CompositeError(f"kaynak dosya bulunamadi: {self.path}")
        ext = self.path.suffix.lower()
        if ext in IMAGE_EXTS:
            with Image.open(self.path) as im:
                if is_mask:
                    img = im.convert("L")
                    if img.size != (width, height):
                        img = img.resize((width, height), Image.Resampling.BILINEAR)
                    self._still = img
                else:
                    # Shadow RGBA ise alpha kanalini koru; digerleri RGB
                    if im.mode in ("RGBA", "LA"):
                        img = im.convert("RGBA")
                    else:
                        img = im.convert("RGB")
                    if img.size != (width, height):
                        img = img.resize((width, height), Image.Resampling.LANCZOS)
                    self._still = img
        elif ext in VIDEO_EXTS:
            ffmpeg = shutil.which("ffmpeg")
            if not ffmpeg:
                raise CompositeError("ffmpeg bulunamadi.")
            flags = "bilinear" if is_mask else "lanczos"
            cmd = [
                ffmpeg, "-v", "error", "-i", str(self.path),
                "-vf", f"scale={width}:{height}:flags={flags}",
                "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
            ]
            self._proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        else:
            raise CompositeError(f"desteklenmeyen dosya turu: {self.path.name}")

    def next_frame(self, hold_last: bool = True) -> Optional[Image.Image]:
        if self._still is not None:
            return self._still
        assert self._proc is not None and self._proc.stdout is not None
        buf = self._proc.stdout.read(self._frame_bytes)
        if len(buf) < self._frame_bytes:
            return self._last if hold_last else None
        img = Image.frombytes("RGB", (self.width, self.height), buf)
        if self.is_mask:
            img = img.convert("L")
        self._last = img
        return img

    def close(self) -> None:
        if self._proc is not None:
            try:
                self._proc.kill()
                self._proc.wait(timeout=10)
            except Exception:
                pass
            self._proc = None


@dataclass
class _TemporalLightState:
    l_gain: float = 1.0
    l_off: float = 0.0
    da: float = 0.0
    db: float = 0.0
    ratio_grid: Optional[list[float]] = None
    dy: float = 0.0
    dx: float = 0.0
    initialized: bool = False


def _blend_frame_product(
    ai_rgb: Image.Image,
    beauty_rgb: Image.Image,
    mask_l: Image.Image,
    state: _TemporalLightState,
    *,
    shadow_img: Optional[Image.Image] = None,
    occluder_l: Optional[Image.Image] = None,
    shadow_strength: float = 0.65,
    grain: float = 0.35,
    temporal_smooth: float = 0.72,
    relight: bool = True,
    align_subpixel: bool = True,
) -> Image.Image:
    """Tek karede zamansal yumusatilmis (flicker-free) FFT hizalama + isik uyumu + temas golgesi + MAD gren."""
    out = ai_rgb
    bin_mask = mask_l.point(lambda v: 255 if v >= 128 else 0)
    # 2 px morfolojik kapatma: puzzle parca aralarindaki kilcal siyah cizgileri dis siniri buyutmeden kapatir
    bin_mask = bin_mask.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))

    # Zamansal yumusatilmis FFT alt-piksel urun hizalama (kilitli karede 1-4 px AI kaymasini sifirlar)
    aligned_beauty = beauty_rgb
    if align_subpixel:
        try:
            from . import compositing as comp
            ai_f = comp.pil_to_float(out)
            b_f = comp.pil_to_float(beauty_rgb)
            m_f = comp.mask_to_float(bin_mask)
            dy, dx, conf = comp.phase_shift(ai_f, b_f, mask=m_f, max_shift=6.0)
            if conf >= 0.08:
                alpha_s = 1.0 if not state.initialized else max(0.12, min(1.0, 1.0 - float(temporal_smooth)))
                state.dy = dy if not state.initialized else (state.dy * (1.0 - alpha_s) + dy * alpha_s)
                state.dx = dx if not state.initialized else (state.dx * (1.0 - alpha_s) + dx * alpha_s)
                if abs(state.dy) >= 0.2 or abs(state.dx) >= 0.2:
                    aligned_beauty = comp.float_to_pil(comp._warp_affine_2d(b_f, dy=state.dy, dx=state.dx, order=3))
                    warped_m = comp._warp_affine_2d(m_f, dy=state.dy, dx=state.dx, order=1)
                    bin_mask = Image.fromarray((warped_m >= 0.5).astype("uint8") * 255, mode="L")
        except Exception:  # noqa: BLE001 - numpy yoksa hizalamasiz devam
            pass

    # SAM2 tikanma (occluder) maskesi cikarimi: el/nesne urunun onune gecerse kompozit eli silmez
    if occluder_l is not None:
        occ_src = occluder_l.resize(out.size, Image.Resampling.BILINEAR) if occluder_l.size != out.size else occluder_l
        occ_bin = occ_src.point(lambda v: 255 if v >= 128 else 0)
        bin_mask = ImageChops.subtract(bin_mask, occ_bin)

    if shadow_img is not None and shadow_strength > 0:
        out = _apply_contact_shadow(out, shadow_img, [bin_mask], strength=shadow_strength)

    sp_check = ImageStat.Stat(out, bin_mask)
    if not sp_check.count[0]:
        return out

    if not relight:
        lit = aligned_beauty
    else:
        alpha = 1.0 if not state.initialized else max(0.10, min(1.0, 1.0 - float(temporal_smooth)))
        transforms = _lab_transforms()
        if transforms:
            from PIL import ImageCms
            to_lab, to_rgb = transforms
            p_lab = ImageCms.applyTransform(out, to_lab)
            s_lab = ImageCms.applyTransform(aligned_beauty, to_lab)
            pl, pa, pb = p_lab.split()
            sl, sa, sb = s_lab.split()

            spl, ssl = ImageStat.Stat(pl, bin_mask), ImageStat.Stat(sl, bin_mask)
            spa, ssa = ImageStat.Stat(pa, bin_mask), ImageStat.Stat(sa, bin_mask)
            spb, ssb = ImageStat.Stat(pb, bin_mask), ImageStat.Stat(sb, bin_mask)

            raw_gain = min(1.30, max(0.75, (spl.stddev[0] or 1.0) / (ssl.stddev[0] or 1.0)))
            raw_off = spl.mean[0] - raw_gain * ssl.mean[0]
            raw_da = max(-12.0, min(12.0, (spa.mean[0] - ssa.mean[0]) * 0.35))
            raw_db = max(-12.0, min(12.0, (spb.mean[0] - ssb.mean[0]) * 0.35))

            if not state.initialized:
                state.l_gain, state.l_off, state.da, state.db = raw_gain, raw_off, raw_da, raw_db
            else:
                state.l_gain = state.l_gain * (1.0 - alpha) + raw_gain * alpha
                state.l_off = state.l_off * (1.0 - alpha) + raw_off * alpha
                state.da = state.da * (1.0 - alpha) + raw_da * alpha
                state.db = state.db * (1.0 - alpha) + raw_db * alpha

            sl_m = sl.point([max(0, min(255, round(state.l_gain * v + state.l_off))) for v in range(256)])

            # Dusuk-frekans yonlu isik gradyani (24x24 izgarada zamansal EMA ile titresimsiz)
            gw = max(12, min(32, out.width // 32))
            gh = max(12, min(32, out.height // 32))
            rad = max(1.8, min(gw, gh) / 7.0)
            lp = pl.resize((gw, gh), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(rad)).tobytes()
            lm = sl_m.resize((gw, gh), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(rad)).tobytes()
            cur_grid = [max(102.0, min(158.0, 128.0 * max(16, pv) / max(24, mv))) for pv, mv in zip(lp, lm)]
            if state.ratio_grid is None or len(state.ratio_grid) != len(cur_grid):
                state.ratio_grid = cur_grid
            else:
                state.ratio_grid = [old * (1.0 - alpha) + nw * alpha for old, nw in zip(state.ratio_grid, cur_grid)]
            state.initialized = True

            ratio = Image.frombytes("L", (gw, gh), bytes(round(v) for v in state.ratio_grid)).resize(out.size, Image.Resampling.BILINEAR)
            rescale_lut = [min(255, round(v * 255.0 / 128.0)) for v in range(256)]
            sl_lit = ImageChops.multiply(sl_m, ratio).point(rescale_lut)
            sa_m = sa.point([max(0, min(255, round(v + state.da))) for v in range(256)])
            sb_m = sb.point([max(0, min(255, round(v + state.db))) for v in range(256)])
            lit = ImageCms.applyTransform(Image.merge("LAB", (sl_lit, sa_m, sb_m)), to_rgb)
        else:
            lit = aligned_beauty
            state.initialized = True

    if grain > 0:
        lit = _match_sensor_grain(lit, out, bin_mask, grain)

    feather = max(0.6, min(1.3, min(out.width, out.height) / 1400.0))
    return Image.composite(lit, out, bin_mask.filter(ImageFilter.GaussianBlur(feather)))


def composite_video(
    ai_video: Path,
    beauty_source: Path,
    mask_source: Path,
    out_path: Path,
    *,
    shadow_source: Optional[Path] = None,
    occluder_source: Optional[Path] = None,
    shadow_strength: float = 0.65,
    grain: float = 0.35,
    temporal_smooth: float = 0.72,
    relight: bool = True,
    run_qc: bool = True,
) -> dict:
    """AI videosuna deterministik Blender urun gecislerini kompozitler ve istege bagli QC kosar."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise CompositeError("ffmpeg bulunamadi; video kompozitleme icin ffmpeg gerekli.")
    try:
        info = probe_video(ai_video)
    except QcError as e:
        raise CompositeError(str(e)) from None

    w, h, fps = info["width"], info["height"], info["fps"]
    ai_stream = _FrameStream(ai_video, w, h, is_mask=False)
    beauty_stream = _FrameStream(beauty_source, w, h, is_mask=False)
    mask_stream = _FrameStream(mask_source, w, h, is_mask=True)
    shadow_stream = _FrameStream(shadow_source, w, h, is_mask=False) if shadow_source else None
    occluder_stream = _FrameStream(occluder_source, w, h, is_mask=True) if occluder_source else None

    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    tmp_out = out_p.with_name(out_p.stem + ".comp_tmp.mp4")

    cmd = [
        ffmpeg, "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", f"{fps:.6f}",
        "-i", "-",
    ]
    if info["has_audio"]:
        cmd += ["-i", str(ai_video), "-map", "0:v:0", "-map", "1:a:0", "-c:a", "copy", "-shortest"]
    cmd += ["-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(tmp_out)]

    writer = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    state = _TemporalLightState()
    count = 0
    try:
        assert writer.stdin is not None
        while True:
            ai_f = ai_stream.next_frame(hold_last=False)
            if ai_f is None:
                break
            b_f = beauty_stream.next_frame(hold_last=True)
            m_f = mask_stream.next_frame(hold_last=True)
            s_f = shadow_stream.next_frame(hold_last=True) if shadow_stream else None
            o_f = occluder_stream.next_frame(hold_last=True) if occluder_stream else None
            if b_f is None or m_f is None:
                raise CompositeError("Blender beauty veya maske kaynagindan kare okunamadi.")
            blended = _blend_frame_product(
                ai_f.convert("RGB"),
                b_f.convert("RGB"),
                m_f.convert("L"),
                state,
                shadow_img=s_f,
                occluder_l=o_f.convert("L") if o_f is not None else None,
                shadow_strength=shadow_strength,
                grain=grain,
                temporal_smooth=temporal_smooth,
                relight=relight,
            )
            writer.stdin.write(blended.tobytes())
            count += 1
        writer.stdin.close()
        err = (writer.stderr.read() if writer.stderr else b"").decode("utf-8", "replace")
        rc = writer.wait(timeout=300)
        if rc != 0 or not tmp_out.is_file() or count == 0:
            raise CompositeError(f"kompozit video kodlanamadi (kod {rc}): {err[-400:]}")
        os.replace(tmp_out, out_p)
    except Exception:
        if writer.poll() is None:
            writer.kill()
            writer.wait(timeout=10)
        if tmp_out.exists():
            try:
                tmp_out.unlink()
            except OSError:
                pass
        raise
    finally:
        ai_stream.close()
        beauty_stream.close()
        mask_stream.close()
        if shadow_stream:
            shadow_stream.close()
        if occluder_stream:
            occluder_stream.close()

    qc = None
    if run_qc:
        qc = run_video_qc(out_p, beauty_source, mask_source)
        save_qc_report(out_p, qc)

    return {
        "output": str(out_p),
        "frames": count,
        "width": w,
        "height": h,
        "fps": round(fps, 3),
        "bytes": out_p.stat().st_size,
        "qc": qc,
    }


def composite_project_shot(
    project_dir: Path,
    shot_id: str,
    beauty_path: Path,
    mask_path: Path,
    *,
    shadow_path: Optional[Path] = None,
    occluder_path: Optional[Path] = None,
    shadow_strength: float = 0.65,
    grain: float = 0.35,
    temporal_smooth: float = 0.72,
    relight: bool = True,
) -> dict:
    """Proje shot'ini korur: ham AI klibini `__raw.mp4` olarak saklar ve urun-kilitli final MP4 yazar."""
    render_dir = Path(project_dir) / "05_outputs" / "renders"
    target = render_dir / f"{shot_id}.mp4"
    raw_backup = render_dir / f"{shot_id}__raw.mp4"
    if not target.is_file() and not raw_backup.is_file():
        raise CompositeError(f"once '{shot_id}' videosunu uretmelisin: {target.name} yok")
    if not raw_backup.is_file():
        shutil.copy2(target, raw_backup)
    res = composite_video(
        raw_backup,
        beauty_path,
        mask_path,
        target,
        shadow_source=shadow_path,
        occluder_source=occluder_path,
        shadow_strength=shadow_strength,
        grain=grain,
        temporal_smooth=temporal_smooth,
        relight=relight,
        run_qc=True,
    )
    res["raw_backup"] = raw_backup.name
    return res


def revert_project_shot_composite(project_dir: Path, shot_id: str) -> bool:
    """Kompozitlenmis shot'i orijinal ham AI videosuna geri dondurur."""
    render_dir = Path(project_dir) / "05_outputs" / "renders"
    target = render_dir / f"{shot_id}.mp4"
    raw_backup = render_dir / f"{shot_id}__raw.mp4"
    if not raw_backup.is_file():
        return False
    shutil.copy2(raw_backup, target)
    return True
