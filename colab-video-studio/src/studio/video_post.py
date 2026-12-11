"""Yerel video post-produksiyon hatti (0 Colab CU — FFmpeg tabanli).

Uretilen (veya Kategori B urun-kilitli) video kliplerine tek tikla uygulanir:
  - Deflicker (difuzyon pozlama titresimini azaltir)
  - Upscale (1.5x / 2x Lanczos + kontrollu unsharp keskinlestirme)
  - Kare enterpolasyonu (24 / 30 / 48 fps akici hareket)
  - Renk derecelendirme hazir stilleri (Sicak Etsy, Temiz Studyo, Sinematik Film, Keskin Editorial)

Her islem oncesi ham klibi korur ve degismez uretim gecmisine (`history/`) yeni surum yazar.
"""
from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Literal, Optional

from .history import record_video_history
from .project import RENDER_DIR, load_project
from .qc_check import QcError, probe_video

ColorGrade = Literal["none", "warm_etsy", "clean_studio", "cinematic_film", "crisp_editorial"]

COLOR_GRADES: dict[ColorGrade, dict] = {
    "none": {"label": "Renk dokunulmasın", "vf": ""},
    "warm_etsy": {
        "label": "Sıcak Etsy (Altın & Davetkâr)",
        "vf": "eq=contrast=1.04:saturation=1.07:brightness=0.01,colorbalance=rs=0.03:gs=0.01:bs=-0.03:rm=0.02:bm=-0.02",
    },
    "clean_studio": {
        "label": "Temiz Stüdyo (Nötr & Canlı)",
        "vf": "eq=contrast=1.05:saturation=1.04:brightness=0.015,unsharp=3:3:0.35:3:3:0.0",
    },
    "cinematic_film": {
        "label": "Sinematik Film (Sıcak Işık / Derin Gölge)",
        "vf": "eq=contrast=1.08:saturation=0.96:gamma=0.98,colorbalance=rs=-0.02:bs=0.03:rh=0.03:gh=0.01:bh=-0.02",
    },
    "crisp_editorial": {
        "label": "Keskin Editorial (Baskı Detayı Odaklı)",
        "vf": "eq=contrast=1.06:saturation=1.03,unsharp=5:5:0.55:5:5:0.0",
    },
}


class PostError(Exception):
    pass


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(1 << 18):
            h.update(chunk)
    return h.hexdigest()


def _even(n: float) -> int:
    return max(2, int(round(n / 2.0)) * 2)


def post_process_video(
    src_video: Path,
    out_video: Path,
    *,
    deflicker: bool = False,
    upscale: float = 1.0,
    target_fps: Optional[int] = None,
    color_grade: ColorGrade = "none",
    sharpen: float = 0.0,
) -> dict:
    """FFmpeg ile yerel video post-produksiyonu uygular; sesi kayipsiz korur."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise PostError("ffmpeg bulunamadi.")
    if color_grade not in COLOR_GRADES:
        raise PostError(f"bilinmeyen renk profili: {color_grade!r}")
    upscale = max(1.0, min(2.0, float(upscale or 1.0)))
    sharpen = max(0.0, min(1.0, float(sharpen or 0.0)))
    try:
        info = probe_video(src_video)
    except QcError as e:
        raise PostError(str(e)) from None

    filters: list[str] = []
    if deflicker:
        filters.append("deflicker=mode=am:size=5")
    if upscale > 1.01:
        nw, nh = _even(info["width"] * upscale), _even(info["height"] * upscale)
        filters.append(f"scale={nw}:{nh}:flags=lanczos")
        filters.append("unsharp=5:5:0.45:5:5:0.0")
    if COLOR_GRADES[color_grade]["vf"]:
        filters.append(COLOR_GRADES[color_grade]["vf"])
    if sharpen > 0.01:
        amt = round(0.2 + sharpen * 0.8, 2)
        filters.append(f"unsharp=5:5:{amt}:5:5:0.0")
    if target_fps is not None:
        tfps = max(12, min(60, int(target_fps)))
        if abs(tfps - info["fps"]) >= 1.0:
            filters.append(f"minterpolate=fps={tfps}:mi_mode=blend")

    if not filters:
        raise PostError("uygulanacak en az bir post-produksiyon secenegi acik olmali")

    out_p = Path(out_video)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_p.with_name(out_p.stem + ".post_tmp.mp4")

    cmd = [ffmpeg, "-y", "-v", "error", "-i", str(src_video), "-vf", ",".join(filters)]
    if info["has_audio"]:
        cmd += ["-c:a", "copy"]
    cmd += ["-c:v", "libx264", "-crf", "15", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(tmp)]

    cp = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    if cp.returncode != 0 or not tmp.is_file():
        if tmp.exists():
            tmp.unlink(missing_ok=True)
        raise PostError(f"post-produksiyon basarisiz: {cp.stderr.strip()[-350:]}")
    os.replace(tmp, out_p)

    after = probe_video(out_p)
    return {
        "output": str(out_p),
        "width": after["width"],
        "height": after["height"],
        "fps": round(after["fps"], 2),
        "bytes": out_p.stat().st_size,
        "sha256": _sha256(out_p),
        "filters": filters,
    }


def post_process_project_shot(
    project_dir: Path,
    shot_id: str,
    *,
    deflicker: bool = False,
    upscale: float = 1.0,
    target_fps: Optional[int] = None,
    color_grade: ColorGrade = "none",
    sharpen: float = 0.0,
) -> dict:
    """Projedeki bir shot'a post-produksiyon uygular, oncesini ve sonrasini gecmise arsivler."""
    pdir = Path(project_dir)
    target = pdir / RENDER_DIR / f"{shot_id}.mp4"
    if not target.is_file():
        raise PostError(f"once '{shot_id}' videosunu uretmelisin: {target.name} yok")
    project = load_project(pdir)

    # Islem oncesi kaynak gecmiste yoksa arsivle (geri donus garantisi)
    pre_sha = _sha256(target)
    raw_bak = pdir / RENDER_DIR / f"{shot_id}__raw.mp4"
    if not raw_bak.is_file():
        shutil.copy2(target, raw_bak)

    t0 = time.time()
    work_src = target.with_name(target.stem + ".post_src.mp4")
    shutil.copy2(target, work_src)
    try:
        res = post_process_video(
            work_src,
            target,
            deflicker=deflicker,
            upscale=upscale,
            target_fps=target_fps,
            color_grade=color_grade,
            sharpen=sharpen,
        )
    finally:
        work_src.unlink(missing_ok=True)

    run_id = time.strftime("post_%Y%m%d_%H%M%S")
    tags = []
    if deflicker:
        tags.append("Deflicker")
    if upscale > 1.01:
        tags.append(f"{upscale:g}x")
    if target_fps:
        tags.append(f"{target_fps}fps")
    if color_grade != "none":
        tags.append(COLOR_GRADES[color_grade]["label"].split(" (")[0])
    record_video_history(
        pdir, project, shot_id, target,
        run_id=run_id, model=project.model, profile="post",
        digest=pre_sha[:16], sha256=res["sha256"],
        seconds=round(time.time() - t0, 1), gpu="CPU (FFmpeg)",
        label="Post · " + " + ".join(tags),
    )
    res["run_id"] = run_id
    return res


# 9:16 Dikey Video Guvenli Alani (Reels / TikTok / Etsy Video): ust %14, alt %35, yanlar %6 disinda kalmali
REELS_SAFE_ZONE: dict[str, float] = {
    "top_pct": 0.14,
    "bottom_pct": 0.35,
    "side_pct": 0.06,
}


def check_vertical_safe_zone(
    width: int,
    height: int,
    boxes: list[tuple[int, int, int, int] | list[int]],
) -> dict:
    """Metin/rozet/fiyat kutularinin ([top, left, bottom, right], 0..1000 veya piksel) 9:16 guvenli alan icinde oldugunu denetler."""
    safe_top = int(round(height * REELS_SAFE_ZONE["top_pct"]))
    safe_bottom = int(round(height * (1.0 - REELS_SAFE_ZONE["bottom_pct"])))
    safe_left = int(round(width * REELS_SAFE_ZONE["side_pct"]))
    safe_right = int(round(width * (1.0 - REELS_SAFE_ZONE["side_pct"])))
    violations: list[dict] = []
    for idx, b in enumerate(boxes or []):
        t, l, bt, r = (int(b[0]), int(b[1]), int(b[2]), int(b[3]))
        reasons: list[str] = []
        if t < safe_top:
            reasons.append("top_margin")
        if bt > safe_bottom:
            reasons.append("bottom_ui_zone")
        if l < safe_left:
            reasons.append("left_margin")
        if r > safe_right:
            reasons.append("right_margin")
        if reasons:
            violations.append({"index": idx, "box": [t, l, bt, r], "reasons": reasons})
    return {
        "ok": not violations,
        "safe_rect_px": [safe_top, safe_left, safe_bottom, safe_right],
        "violations": violations,
    }


def apply_ad_rhythm(
    src_video: Path,
    out_video: Path,
    *,
    start_hold_s: float = 0.6,
    end_hold_s: float = 0.8,
    push_in_scale: float = 1.08,
) -> dict:
    """Post-VFX reklam ritmi (`Open Ads Studio` scripts/post-vfx.ts): bas/son kare hold + %100->%108 yumusak push-in."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise PostError("ffmpeg bulunamadi.")
    try:
        info = probe_video(src_video)
    except QcError as e:
        raise PostError(str(e)) from None

    w, h = int(info["width"]), int(info["height"])
    fps = max(12.0, min(60.0, float(info["fps"] or 24.0)))
    sh = max(0.0, min(3.0, float(start_hold_s)))
    eh = max(0.0, min(3.0, float(end_hold_s)))
    zoom_end = max(1.0, min(1.25, float(push_in_scale)))
    total_s = max(0.5, float(info["duration"] or 3.0) + sh + eh)

    vf_parts: list[str] = []
    if sh > 0.01 or eh > 0.01:
        vf_parts.append(f"tpad=start_duration={sh:.3f}:start_mode=clone:stop_duration={eh:.3f}:stop_mode=clone")
    if zoom_end > 1.002:
        # Cosine ease-in-out %100 -> zoom_end dijital push-in (2x supersample + zoompan d=1: titremesiz)
        dz = zoom_end - 1.0
        total_frames = max(1, int(round(total_s * fps)))
        sw, sh_px = _even(w * 2), _even(h * 2)
        vf_parts.append(f"scale={sw}:{sh_px}:flags=lanczos")
        vf_parts.append(
            f"zoompan=z='1+{dz:.4f}*0.5*(1-cos(PI*min(1,on/{total_frames})))'"
            f":d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s={w}x{h}:fps={fps:.3f}"
        )
    if not vf_parts:
        raise PostError("en az bir hold suresi veya push_in_scale > 1.0 gerekli")

    out_p = Path(out_video)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_p.with_name(out_p.stem + ".rhythm_tmp.mp4")

    cmd = [ffmpeg, "-y", "-v", "error", "-i", str(src_video), "-vf", ",".join(vf_parts)]
    if info["has_audio"]:
        if sh > 0.01:
            delay_ms = int(round(sh * 1000))
            cmd += ["-af", f"adelay={delay_ms}|{delay_ms},apad=pad_dur={eh:.3f}", "-c:a", "aac", "-b:a", "192k", "-shortest"]
        else:
            cmd += ["-af", f"apad=pad_dur={eh:.3f}", "-c:a", "aac", "-b:a", "192k", "-shortest"]
    cmd += ["-r", f"{fps:.3f}", "-c:v", "libx264", "-crf", "15", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(tmp)]

    cp = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    if cp.returncode != 0 or not tmp.is_file():
        tmp.unlink(missing_ok=True)
        raise PostError(f"ad rhythm basarisiz: {(cp.stderr or '').strip()[-350:]}")
    os.replace(tmp, out_p)
    after = probe_video(out_p)
    return {
        "output": str(out_p),
        "width": after["width"],
        "height": after["height"],
        "fps": round(after["fps"], 2),
        "duration": round(float(after["duration"]), 2),
        "bytes": out_p.stat().st_size,
        "sha256": _sha256(out_p),
        "start_hold_s": sh,
        "end_hold_s": eh,
        "push_in_scale": zoom_end,
    }
