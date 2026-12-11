"""Otomatik urun tutarliligi kalite kontrolu (QC — Kategori B).

Uretilen videodaki urun bolgesini (maske icini) referans Blender urun karesi veya videosuyla
karsilastirarak yerel olarak (0 Colab CU) olcer:
  - Yerel pencereli Luminance SSIM (yapisal bozulma, yuzme, bozuk yazi tespiti)
  - CIELAB Delta-E76 renk sapmasi (solma / renk kaymasi tespiti)
  - Kenar keskinlik orani (difuzyon yumusamasi tespiti)
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from PIL import Image, ImageChops, ImageFilter, ImageStat

from .photo import _lab_transforms

VIDEO_EXTS = (".mp4", ".mov", ".webm", ".mkv")
IMAGE_EXTS = (".png", ".jpg", ".jpeg", ".webp")


class QcError(Exception):
    pass


def _find_bin(name: str) -> str:
    exe = shutil.which(name)
    if not exe:
        raise QcError(f"{name} bulunamadi; sistem PATH icinde kurulu olmali.")
    return exe


def probe_video(path: Path) -> dict:
    """ffprobe ile video boyut, fps, sure ve ses akisi bilgisini dondurur."""
    p = Path(path)
    if not p.is_file():
        raise QcError(f"video bulunamadi: {p}")
    ffprobe = _find_bin("ffprobe")
    cp = subprocess.run(
        [
            ffprobe, "-v", "error", "-print_format", "json",
            "-show_streams", "-show_format", str(p),
        ],
        capture_output=True, text=True, timeout=30,
    )
    if cp.returncode != 0:
        raise QcError(f"ffprobe hatasi ({p.name}): {cp.stderr.strip()[:300]}")
    data = json.loads(cp.stdout)
    streams = data.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    if v is None:
        raise QcError(f"video akisi yok: {p.name}")
    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    r_rate = v.get("avg_frame_rate") or v.get("r_frame_rate") or "24/1"
    num, _, den = str(r_rate).partition("/")
    try:
        fps = float(num) / max(1.0, float(den or 1))
    except ValueError:
        fps = 24.0
    if not (1.0 <= fps <= 120.0):
        fps = 24.0
    dur = float(v.get("duration") or (data.get("format") or {}).get("duration") or 0.0)
    nb_raw = v.get("nb_frames")
    nb_frames = int(nb_raw) if (nb_raw and str(nb_raw).isdigit()) else max(1, round(dur * fps))
    return {
        "width": int(v["width"]),
        "height": int(v["height"]),
        "fps": fps,
        "duration": dur,
        "nb_frames": nb_frames,
        "has_audio": has_audio,
    }


def _read_video_frames(path: Path, width: int, height: int, sample_indices: set[int], max_frame: int) -> dict[int, Image.Image]:
    """Secili kare indekslerini tek bir ffmpeg akisiyla RAM'e okur (gecici dosya yazmaz)."""
    ffmpeg = _find_bin("ffmpeg")
    frame_bytes = width * height * 3
    cmd = [
        ffmpeg, "-v", "error", "-i", str(path),
        "-vf", f"scale={width}:{height}:flags=bilinear",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    out: dict[int, Image.Image] = {}
    last_img: Optional[Image.Image] = None
    idx = 0
    try:
        assert proc.stdout is not None
        while idx <= max_frame:
            buf = proc.stdout.read(frame_bytes)
            if len(buf) < frame_bytes:
                break
            if idx in sample_indices or idx == 0:
                img = Image.frombytes("RGB", (width, height), buf)
                last_img = img
                if idx in sample_indices:
                    out[idx] = img
            idx += 1
    finally:
        proc.kill()
        proc.wait(timeout=10)
    if last_img is not None:
        for req in sample_indices:
            if req not in out:
                out[req] = last_img
    return out


def _load_source_samples(path: Path, width: int, height: int, indices: list[int]) -> dict[int, Image.Image]:
    p = Path(path)
    if not p.is_file():
        raise QcError(f"kaynak bulunamadi: {p}")
    ext = p.suffix.lower()
    if ext in IMAGE_EXTS:
        with Image.open(p) as im:
            rgb = im.convert("RGB")
            if rgb.size != (width, height):
                rgb = rgb.resize((width, height), Image.Resampling.LANCZOS)
        return {i: rgb for i in indices}
    if ext in VIDEO_EXTS:
        return _read_video_frames(p, width, height, set(indices), max(indices))
    raise QcError(f"desteklenmeyen dosya turu: {p.name}")


def _masked_ssim(ai_l: Image.Image, ref_l: Image.Image, mask_l: Image.Image) -> float:
    """8x8 pencereli yerel Luminance SSIM (yalniz maske icindeki bloklarda)."""
    c1 = (0.01 * 255.0) ** 2
    c2 = (0.03 * 255.0) ** 2
    w, h = ai_l.size
    ab, rb, mb = ai_l.tobytes(), ref_l.tobytes(), mask_l.tobytes()
    win = 8
    scores: list[float] = []
    for y0 in range(0, h - win + 1, win):
        for x0 in range(0, w - win + 1, win):
            xs: list[int] = []
            ys: list[int] = []
            for dy in range(win):
                row = (y0 + dy) * w + x0
                for dx in range(win):
                    idx = row + dx
                    if mb[idx] >= 128:
                        xs.append(ab[idx])
                        ys.append(rb[idx])
            n = len(xs)
            if n < 12:
                continue
            mx = sum(xs) / n
            my = sum(ys) / n
            vx = sum((x - mx) ** 2 for x in xs) / n
            vy = sum((y - my) ** 2 for y in ys) / n
            cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / n
            num = (2.0 * mx * my + c1) * (2.0 * cov + c2)
            den = (mx * mx + my * my + c1) * (vx + vy + c2)
            if den > 0:
                scores.append(max(0.0, min(1.0, num / den)))
    if not scores:
        # Kucuk maske yedegi: tum maskeli pikseller uzerinden global SSIM
        xs = [ab[i] for i in range(len(mb)) if mb[i] >= 128]
        ys = [rb[i] for i in range(len(mb)) if mb[i] >= 128]
        n = len(xs)
        if n < 4:
            return 1.0
        mx, my = sum(xs) / n, sum(ys) / n
        vx = sum((x - mx) ** 2 for x in xs) / n
        vy = sum((y - my) ** 2 for y in ys) / n
        cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / n
        return max(0.0, min(1.0, ((2 * mx * my + c1) * (2 * cov + c2)) / ((mx * mx + my * my + c1) * (vx + vy + c2))))
    return sum(scores) / len(scores)


def _masked_delta_e(ai_rgb: Image.Image, ref_rgb: Image.Image, mask_l: Image.Image) -> float:
    """Maske icinde ortalama CIELAB Delta-E76 renk sapmasi (dusuk = daha dogru)."""
    transforms = _lab_transforms()
    mb = mask_l.tobytes()
    if transforms:
        from PIL import ImageCms
        to_lab, _ = transforms
        al = ImageCms.applyTransform(ai_rgb, to_lab).tobytes()
        rl = ImageCms.applyTransform(ref_rgb, to_lab).tobytes()
        tot = 0.0
        cnt = 0
        for i, mv in enumerate(mb):
            if mv < 128:
                continue
            j = i * 3
            dl = (al[j] - rl[j]) * (100.0 / 255.0)
            da = float(al[j + 1] - rl[j + 1])
            db = float(al[j + 2] - rl[j + 2])
            tot += math.sqrt(dl * dl + da * da + db * db)
            cnt += 1
        return (tot / cnt) if cnt else 0.0
    # ImageCms olmayan ortam yedegi: olcekli RGB oklid mesafesi
    ab, rb = ai_rgb.tobytes(), ref_rgb.tobytes()
    tot = 0.0
    cnt = 0
    for i, mv in enumerate(mb):
        if mv < 128:
            continue
        j = i * 3
        tot += math.sqrt((ab[j] - rb[j]) ** 2 + (ab[j + 1] - rb[j + 1]) ** 2 + (ab[j + 2] - rb[j + 2]) ** 2) * 0.28
        cnt += 1
    return (tot / cnt) if cnt else 0.0


def _edge_sharpness_ratio(ai_l: Image.Image, ref_l: Image.Image, mask_l: Image.Image) -> float:
    e_ai = ImageChops.difference(ai_l, ai_l.filter(ImageFilter.GaussianBlur(1.2)))
    e_ref = ImageChops.difference(ref_l, ref_l.filter(ImageFilter.GaussianBlur(1.2)))
    m_ai = ImageStat.Stat(e_ai, mask_l).mean[0]
    m_ref = ImageStat.Stat(e_ref, mask_l).mean[0]
    if m_ref < 0.5:
        return 1.0
    return round(min(2.0, m_ai / m_ref), 3)


def evaluate_frame_pair(ai_img: Image.Image, ref_img: Image.Image, mask_img: Optional[Image.Image] = None) -> dict:
    """Tek bir kare ciftinde urun bolgesi icin SSIM, Delta-E ve keskinlik olcer."""
    # Hizli, tutarli karsilastirma boyutu (max kenar 320px: ~10 ms/kare)
    w, h = ai_img.size
    scale = min(1.0, 320.0 / max(w, h))
    tw, th = max(32, round(w * scale)), max(32, round(h * scale))
    a_s = ai_img.convert("RGB").resize((tw, th), Image.Resampling.BILINEAR)
    r_s = ref_img.convert("RGB").resize((tw, th), Image.Resampling.BILINEAR)
    if mask_img is not None:
        m_s = mask_img.convert("L").resize((tw, th), Image.Resampling.BILINEAR).point(lambda v: 255 if v >= 128 else 0)
    else:
        m_s = Image.new("L", (tw, th), 255)

    mask_pixels = sum(1 for b in m_s.tobytes() if b >= 128)
    coverage_pct = round(100.0 * mask_pixels / max(1, tw * th), 1)
    if mask_pixels < 16:
        return {"ssim": 1.0, "delta_e": 0.0, "sharpness_ratio": 1.0, "coverage_pct": coverage_pct}

    a_l, r_l = a_s.convert("L"), r_s.convert("L")
    ssim = _masked_ssim(a_l, r_l, m_s)
    de = _masked_delta_e(a_s, r_s, m_s)
    sharp = _edge_sharpness_ratio(a_l, r_l, m_s)
    return {
        "ssim": round(ssim, 4),
        "delta_e": round(de, 2),
        "sharpness_ratio": sharp,
        "coverage_pct": coverage_pct,
    }


def score_metrics(mean_ssim: float, min_ssim: float, mean_delta_e: float, sharpness_ratio: float) -> tuple[int, str, str]:
    """Olcumlerden 0-100 tutarlilik puani ve pass/warn/fail karari uretir."""
    ssim_pts = max(0.0, min(1.0, (mean_ssim - 0.35) / 0.65)) * 55.0
    min_pts = max(0.0, min(1.0, (min_ssim - 0.30) / 0.70)) * 15.0
    color_pts = max(0.0, min(1.0, 1.0 - (mean_delta_e / 30.0))) * 20.0
    sharp_pen = abs(1.0 - min(1.35, sharpness_ratio))
    sharp_pts = max(0.0, min(1.0, 1.0 - sharp_pen * 1.4)) * 10.0
    score = max(0, min(100, round(ssim_pts + min_pts + color_pts + sharp_pts)))
    if score >= 82 and min_ssim >= 0.78 and mean_delta_e <= 10.0:
        return score, "pass", "Ürün baskısı, renkler ve detaylar ticari Etsy standardında tutarlı."
    if score >= 60:
        return score, "warn", "Kareler arasında hafif doku veya renk kayması var — deterministik Blender kompozitleme önerilir."
    return score, "fail", "Ürün bölgesinde belirgin bozulma/kayma algılandı — deterministik Blender kompozitleme gerekli."


def run_video_qc(
    ai_video: Path,
    beauty_source: Path,
    mask_source: Optional[Path] = None,
    samples: int = 7,
) -> dict:
    """Video uzerinde orneklenmis karelerde otomatik Kategori B urun tutarliligi QC raporu uretir."""
    info = probe_video(ai_video)
    total = max(1, info["nb_frames"])
    k = max(1, min(samples, total))
    if k == 1:
        indices = [0]
    else:
        indices = sorted({round(i * (total - 1) / (k - 1)) for i in range(k)})

    ai_frames = _load_source_samples(ai_video, info["width"], info["height"], indices)
    ref_frames = _load_source_samples(beauty_source, info["width"], info["height"], indices)
    mask_frames = _load_source_samples(mask_source, info["width"], info["height"], indices) if mask_source else {}

    per_frame = []
    for idx in indices:
        if idx not in ai_frames or idx not in ref_frames:
            continue
        m_img = mask_frames.get(idx)
        res = evaluate_frame_pair(ai_frames[idx], ref_frames[idx], m_img)
        per_frame.append({"frame": idx, **res})

    if not per_frame:
        raise QcError("QC icin karsilastirilabilir kare okunamadi.")

    mean_ssim = sum(f["ssim"] for f in per_frame) / len(per_frame)
    min_ssim = min(f["ssim"] for f in per_frame)
    mean_de = sum(f["delta_e"] for f in per_frame) / len(per_frame)
    mean_sharp = sum(f["sharpness_ratio"] for f in per_frame) / len(per_frame)
    score, verdict, summary = score_metrics(mean_ssim, min_ssim, mean_de, mean_sharp)

    return {
        "score": score,
        "verdict": verdict,
        "summary": summary,
        "mean_ssim": round(mean_ssim, 4),
        "min_ssim": round(min_ssim, 4),
        "mean_delta_e": round(mean_de, 2),
        "sharpness_ratio": round(mean_sharp, 3),
        "frames_checked": len(per_frame),
        "total_frames": total,
        "beauty_source": str(beauty_source.name),
        "mask_source": str(mask_source.name) if mask_source else None,
        "per_frame": per_frame,
        "checked_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def qc_sidecar_path(video_path: Path) -> Path:
    return video_path.with_suffix(".qc.json")


def save_qc_report(video_path: Path, report: dict) -> Path:
    p = qc_sidecar_path(video_path)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(p)
    return p


def load_qc_report(video_path: Path) -> Optional[dict]:
    p = qc_sidecar_path(video_path)
    if not p.is_file():
        return None
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None
