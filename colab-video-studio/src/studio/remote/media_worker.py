"""VM'de (Google Colab arka planinda) calisir: QC, Kategori B video kompozitleme,
video post-produksiyon ve coklu-oran FFmpeg kurgu islemlerinin tamamini Colab'da yapar.

  python media_worker.py <kok>      # <kok>/job.json okunur

Yalniz Python stdlib + VM'de kurulu Pillow ve FFmpeg kullanir; studio paketini ICE AKTARMAZ.
Durum <kok>/status.json dosyasina atomik yazilir, ciktilar <kok>/out/ altina kaydedilir.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

try:
    from . import telemetry
except ImportError:
    try:
        import telemetry
    except ImportError:
        telemetry = None

VIDEO_EXTS = (".mp4", ".mov", ".webm", ".mkv")
IMAGE_EXTS = (".png", ".jpg", ".jpeg", ".webp")
SAMPLE_RATE = 48000
ASPECTS = {"source": None, "9:16": 9 / 16, "4:5": 4 / 5, "1:1": 1.0, "16:9": 16 / 9}
BRAND_DEFAULTS = {"name": "", "tagline": "", "cta": "", "color": "#0A84FF", "background": "#09090B", "logo": None}

COLOR_GRADES = {
    "none": "",
    "warm_etsy": "eq=contrast=1.04:saturation=1.07:brightness=0.01,colorbalance=rs=0.03:gs=0.01:bs=-0.03:rm=0.02:bm=-0.02",
    "clean_studio": "eq=contrast=1.05:saturation=1.04:brightness=0.015,unsharp=3:3:0.35:3:3:0.0",
    "cinematic_film": "eq=contrast=1.08:saturation=0.96:gamma=0.98,colorbalance=rs=-0.02:bs=0.03:rh=0.03:gh=0.01:bh=-0.02",
    "crisp_editorial": "eq=contrast=1.06:saturation=1.03,unsharp=5:5:0.55:5:5:0.0",
}


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class Status:
    def __init__(self, root: Path, task_id: str, label: str):
        self.path = root / "status.json"
        self.lock = threading.RLock()
        self.data = {
            "phase": "starting",
            "message": f"Colab medya işçisi başlatılıyor ({label})",
            "gpu": "",
            "error": None,
            "telemetry": None,
            "result": None,
            "outputs": [{"id": task_id, "state": "running", "progress": 0.0, "type": "media"}],
        }
        self.save()

    def save(self, **kw) -> None:
        with self.lock:
            self.data.update(kw)
            self.data["updated_at"] = time.time()
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.data, ensure_ascii=False, indent=1), encoding="utf-8")
            os.replace(tmp, self.path)

    def item(self, **kw) -> None:
        with self.lock:
            if self.data["outputs"]:
                self.data["outputs"][0].update(kw)
        self.save()

    def start_telemetry(self, interval: float = 5.0) -> None:
        if telemetry is not None:
            telemetry.start(lambda d: self.save(telemetry=d), interval)


def arm_deadman(seconds: int) -> None:
    if os.environ.get("TBE_RUNTIME_ADDR"):
        subprocess.Popen(
            ["sh", "-c", "sleep %d; curl -s -X POST http://$TBE_RUNTIME_ADDR/unassign" % int(seconds)],
            start_new_session=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


def unassign() -> None:
    if os.environ.get("TBE_RUNTIME_ADDR"):
        subprocess.call(
            ["sh", "-c", "curl -s -X POST http://$TBE_RUNTIME_ADDR/unassign"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


_NVENC_AVAILABLE: Optional[bool] = None
_VRAM_GB_CACHE: Optional[float] = None


def _detect_vram_gb() -> float:
    """Colab GPU VRAM boyutunu GB olarak dondurur (yoksa 0.0)."""
    global _VRAM_GB_CACHE
    if _VRAM_GB_CACHE is not None:
        return _VRAM_GB_CACHE
    try:
        cp = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=15,
        )
        lines = [ln.strip() for ln in (cp.stdout or "").splitlines() if ln.strip()]
        if cp.returncode == 0 and lines:
            _VRAM_GB_CACHE = round(float(lines[0]) / 1024.0, 1)
            return _VRAM_GB_CACHE
    except Exception:  # noqa: BLE001
        pass
    _VRAM_GB_CACHE = 0.0
    return 0.0


def _probe_nvenc() -> bool:
    """GPU + FFmpeg h264_nvenc donanim kodlayicisini gercek bir 1-kare testiyle dogrular."""
    global _NVENC_AVAILABLE
    if _NVENC_AVAILABLE is not None:
        return _NVENC_AVAILABLE
    if _detect_vram_gb() <= 0.0:
        _NVENC_AVAILABLE = False
        return False
    try:
        cp = subprocess.run(
            [
                "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=0.04",
                "-frames:v", "1", "-c:v", "h264_nvenc", "-preset", "p4", "-f", "null", "-",
            ],
            capture_output=True, text=True, timeout=20,
        )
        _NVENC_AVAILABLE = cp.returncode == 0
    except Exception:  # noqa: BLE001
        _NVENC_AVAILABLE = False
    return _NVENC_AVAILABLE


def _video_encode_args(cq: int = 16, *, prefer_nvenc: bool = True) -> list[str]:
    """Yuksek kaliteli GPU h264_nvenc (CQ 15-17, p6 hq) ya da otomatik CPU libx264 yedegi."""
    if prefer_nvenc and _probe_nvenc():
        return ["-c:v", "h264_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", str(int(cq)), "-b:v", "0", "-pix_fmt", "yuv420p"]
    return ["-c:v", "libx264", "-crf", str(int(cq)), "-preset", "medium", "-pix_fmt", "yuv420p"]


def _run_ffmpeg_video(pre_args: list[str], post_args: list[str], *, cq: int = 16, prefer_nvenc: bool = True, timeout: int = 1200) -> subprocess.CompletedProcess:
    """NVENC ile kodlar; beklenmedik surucu hatasinda otomatik libx264 ile kayipsiz yeniden dener."""
    enc = _video_encode_args(cq=cq, prefer_nvenc=prefer_nvenc)
    cp = subprocess.run(["ffmpeg", *pre_args, *enc, *post_args], capture_output=True, text=True, timeout=timeout)
    if cp.returncode != 0 and "h264_nvenc" in enc:
        cpu_enc = _video_encode_args(cq=cq, prefer_nvenc=False)
        cp = subprocess.run(["ffmpeg", *pre_args, *cpu_enc, *post_args], capture_output=True, text=True, timeout=timeout)
    return cp


def _pip_install_fast(args: list[str], *, timeout: int = 600) -> subprocess.CompletedProcess:
    if shutil.which("uv"):
        cp = subprocess.run(
            ["uv", "pip", "install", "--python", sys.executable, *args],
            capture_output=True, text=True, timeout=timeout,
        )
        if cp.returncode == 0:
            return cp
    return subprocess.run([sys.executable, "-m", "pip", "install", "-q", *args], capture_output=True, text=True, timeout=timeout)


def ensure_deps(status: Status) -> None:
    """Colab'da ffmpeg ve Pillow hazirdir; eksikse otomatik tamamlar."""
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        status.save(phase="install", message="FFmpeg kuruluyor")
        subprocess.run(
            "apt-get -qq update && apt-get -qq install -y ffmpeg > /dev/null 2>&1",
            shell=True,
            timeout=300,
        )
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise RuntimeError("Colab VM'de ffmpeg/ffprobe bulunamadi")
    try:
        import PIL  # noqa: F401
    except ImportError:
        status.save(phase="install", message="Pillow kuruluyor")
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", "Pillow"], timeout=180, check=True)


# -- Video probe & PIL yardimcilari --------------------------------------------

def probe_video(path: Path) -> dict:
    cp = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "stream=codec_type,width,height,r_frame_rate,nb_frames,duration:format=duration",
            "-of", "json", str(path),
        ],
        capture_output=True, text=True, timeout=60,
    )
    if cp.returncode != 0:
        raise RuntimeError(f"ffprobe hatasi ({path.name}): {(cp.stderr or '').strip()[-240:]}")
    data = json.loads(cp.stdout or "{}")
    streams = data.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    if v is None:
        raise RuntimeError(f"video akisi yok: {path.name}")
    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    rate_s = str(v.get("r_frame_rate") or "24/1")
    num, _, den = rate_s.partition("/")
    try:
        fps = float(num) / max(1.0, float(den or 1))
    except ValueError:
        fps = 24.0
    dur_raw = v.get("duration") or (data.get("format") or {}).get("duration")
    duration = float(dur_raw) if dur_raw not in (None, "N/A", "") else 0.0
    nb = v.get("nb_frames")
    frames = int(nb) if nb not in (None, "N/A", "") else max(1, int(round(duration * fps)))
    return {
        "width": int(v["width"]),
        "height": int(v["height"]),
        "fps": round(fps, 3),
        "duration": round(duration, 3),
        "frames": frames,
        "has_audio": has_audio,
    }


def _lab_transforms():
    from PIL import ImageCms
    srgb = ImageCms.createProfile("sRGB")
    lab = ImageCms.createProfile("LAB")
    return (
        ImageCms.buildTransformFromOpenProfiles(srgb, lab, "RGB", "LAB"),
        ImageCms.buildTransformFromOpenProfiles(lab, srgb, "LAB", "RGB"),
    )


def _apply_contact_shadow(ai_img, shadow_img, mask_img, strength: float):
    from PIL import Image, ImageChops, ImageFilter, ImageOps
    s = max(0.0, min(1.0, float(strength)))
    if s <= 0.0:
        return ai_img
    if shadow_img.mode in ("RGBA", "LA"):
        alpha = shadow_img.getchannel("A")
        if alpha.size != ai_img.size:
            alpha = alpha.resize(ai_img.size, Image.Resampling.LANCZOS)
        inv = ImageOps.invert(alpha)
    else:
        inv = shadow_img.convert("L")
        if inv.size != ai_img.size:
            inv = inv.resize(ai_img.size, Image.Resampling.LANCZOS)
    inv = inv.filter(ImageFilter.GaussianBlur(radius=1.0))
    outside = ImageOps.invert(mask_img.convert("L"))
    # Golge yalniz urunun disindaki masaya uygulanir
    dark = ImageChops.multiply(ImageOps.invert(inv), outside)
    factor = dark.point(lambda v: max(0, min(255, int(round(255 - v * s)))))
    mul_rgb = Image.merge("RGB", (factor, factor, factor))
    return ImageChops.multiply(ai_img.convert("RGB"), mul_rgb)


def _match_sensor_grain(ai_img, prod_img, mask_img, amount: float):
    from PIL import Image, ImageChops, ImageFilter
    g = max(0.0, min(1.0, float(amount)))
    if g <= 0.0:
        return prod_img
    blur = ai_img.filter(ImageFilter.GaussianBlur(radius=1.5))
    # Yuksek frekansli kamera greni (ai - blur + 128) -> urune yumusakca aktar
    pos = ImageChops.subtract(ai_img, blur, scale=1.0, offset=0)
    neg = ImageChops.subtract(blur, ai_img, scale=1.0, offset=0)
    p_sc = pos.point(lambda v: int(round(v * g)))
    n_sc = neg.point(lambda v: int(round(v * g)))
    out = ImageChops.subtract(ImageChops.add(prod_img, p_sc), n_sc)
    return Image.composite(out, prod_img, mask_img)


# -- 1) QC (SSIM + CIELAB Delta-E76 + Keskinlik) -------------------------------

def _sample_video_frames(path: Path, count: int, width: int, height: int) -> list:
    from PIL import Image
    info = probe_video(path)
    total = max(1, info["frames"])
    indices = [0] if (count <= 1 or total <= 1) else sorted({int(round(i * (total - 1) / (count - 1))) for i in range(count)})
    select = "+".join(f"eq(n\\,{idx})" for idx in indices)
    base_cmd = [
        "ffmpeg", "-v", "error", "-i", str(path),
        "-vf", f"select='{select}',scale={width}:{height}:flags=lanczos",
    ]
    tail_cmd = ["-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]
    # FFmpeg >= 8 -vsync secenegini kaldirdi (-fps_mode passthrough); eski FFmpeg (<5.1) icin -vsync 0 yedegi
    cp = subprocess.run([*base_cmd, "-fps_mode", "passthrough", *tail_cmd], capture_output=True, timeout=180)
    if cp.returncode != 0 and b"fps_mode" in (cp.stderr or b""):
        cp = subprocess.run([*base_cmd, "-vsync", "0", *tail_cmd], capture_output=True, timeout=180)
    if cp.returncode != 0:
        raise RuntimeError(f"kare cikarma hatasi ({path.name}): {(cp.stderr or b'').decode('utf-8', 'replace')[-240:]}")
    raw = cp.stdout
    fb = width * height * 3
    frames = []
    for off in range(0, len(raw) - fb + 1, fb):
        frames.append(Image.frombytes("RGB", (width, height), raw[off:off + fb]))
    if not frames:
        raise RuntimeError(f"video karesi okunamadi: {path.name}")
    return frames


def _load_media_samples(path: Path, count: int, width: int, height: int) -> list:
    from PIL import Image, ImageOps
    ext = path.suffix.lower()
    if ext in VIDEO_EXTS:
        return _sample_video_frames(path, count, width, height)
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB").resize((width, height), Image.Resampling.LANCZOS)
        return [im.copy()] * max(1, count)


def _img_pixels(im):
    return list(im.get_flattened_data()) if hasattr(im, "get_flattened_data") else list(im.getdata())


def _windowed_ssim_luma(img_a, img_b, mask_l, grid: int = 8) -> float:
    from PIL import ImageStat
    la, lb = img_a.convert("L"), img_b.convert("L")
    w, h = la.size
    cw, ch = max(8, w // grid), max(8, h // grid)
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    scores, weights = [], []
    for r in range(grid):
        for c in range(grid):
            x0, y0 = c * cw, r * ch
            x1, y1 = (w if c == grid - 1 else min(w, x0 + cw)), (h if r == grid - 1 else min(h, y0 + ch))
            if x1 - x0 < 4 or y1 - y0 < 4:
                continue
            box = (x0, y0, x1, y1)
            if mask_l is not None:
                m_cov = ImageStat.Stat(mask_l.crop(box)).mean[0] / 255.0
                if m_cov < 0.25:
                    continue
            else:
                m_cov = 1.0
            pa = _img_pixels(la.crop(box))
            pb = _img_pixels(lb.crop(box))
            n = len(pa)
            if n < 4:
                continue
            ma = sum(pa) / n
            mb = sum(pb) / n
            va = sum((x - ma) ** 2 for x in pa) / n
            vb = sum((y - mb) ** 2 for y in pb) / n
            cov = sum((x - ma) * (y - mb) for x, y in zip(pa, pb)) / n
            ssim = ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2))
            scores.append(max(0.0, min(1.0, ssim)))
            weights.append(m_cov)
    return sum(s * wt for s, wt in zip(scores, weights)) / sum(weights) if weights else 1.0


def _masked_delta_e(img_a, img_b, mask_l, to_lab) -> float:
    from PIL import ImageCms
    la = _img_pixels(ImageCms.applyTransform(img_a, to_lab))
    lb = _img_pixels(ImageCms.applyTransform(img_b, to_lab))
    md = _img_pixels(mask_l) if mask_l is not None else None
    acc = 0.0
    cnt = 0
    step = max(1, len(la) // 4096)
    for i in range(0, len(la), step):
        if md is not None and md[i] < 128:
            continue
        l1, a1, b1 = la[i]
        l2, a2, b2 = lb[i]
        dl = (l1 - l2) * (100.0 / 255.0)
        da = float(a1 - a2)
        db = float(b1 - b2)
        acc += math.sqrt(dl * dl + da * da + db * db)
        cnt += 1
    return acc / max(1, cnt)


def _sharpness(img, mask_l) -> float:
    from PIL import ImageFilter, ImageStat
    edges = img.convert("L").filter(ImageFilter.FIND_EDGES)
    return float(ImageStat.Stat(edges, mask=mask_l).stddev[0])


def run_qc(video_path: Path, beauty_path: Path, mask_path: Optional[Path] = None, samples: int = 7) -> dict:
    from PIL import Image
    info = probe_video(video_path)
    ew = min(384, info["width"])
    eh = max(64, int(round(ew * info["height"] / max(1, info["width"]))))
    ew, eh = ew - (ew % 2), eh - (eh % 2)
    vid_f = _sample_video_frames(video_path, samples, ew, eh)
    n = len(vid_f)
    ref_f = _load_media_samples(beauty_path, n, ew, eh)
    mask_f = [_m.convert("L") for _m in _load_media_samples(mask_path, n, ew, eh)] if mask_path else [None] * n
    to_lab, _ = _lab_transforms()

    rows = []
    for i in range(n):
        vf = vid_f[i]
        rf = ref_f[min(i, len(ref_f) - 1)]
        mf = mask_f[min(i, len(mask_f) - 1)]
        if mf is not None:
            mf = mf.point(lambda v: 255 if v >= 128 else 0)
        ssim = _windowed_ssim_luma(vf, rf, mf)
        de = _masked_delta_e(vf, rf, mf, to_lab)
        sh_v = _sharpness(vf, mf)
        sh_r = max(1e-3, _sharpness(rf, mf))
        sh_ratio = min(1.5, sh_v / sh_r)
        rows.append({
            "sample": i + 1,
            "ssim": round(ssim, 4),
            "delta_e": round(de, 2),
            "sharpness_ratio": round(sh_ratio, 3),
        })

    mean_ssim = sum(r["ssim"] for r in rows) / len(rows)
    min_ssim = min(r["ssim"] for r in rows)
    mean_de = sum(r["delta_e"] for r in rows) / len(rows)
    max_de = max(r["delta_e"] for r in rows)
    mean_sh = sum(r["sharpness_ratio"] for r in rows) / len(rows)

    ssim_pts = max(0.0, min(1.0, (mean_ssim - 0.45) / 0.50)) * 55.0
    de_pts = max(0.0, min(1.0, 1.0 - (mean_de / 22.0))) * 30.0
    sh_pts = max(0.0, min(1.0, mean_sh / 0.90)) * 15.0
    score = int(round(max(0.0, min(100.0, ssim_pts + de_pts + sh_pts))))

    if score >= 80 and mean_de <= 8.5 and min_ssim >= 0.72:
        verdict = "pass"
        summary = "Ürün baskısı, renkleri ve keskinliği tüm karelerde Etsy ticari standardında tutarlı."
    elif score >= 60:
        verdict = "warn"
        summary = "Kareler arasında hafif renk veya doku sapması var; Kategori B Blender kompozitlemesi önerilir."
    else:
        verdict = "fail"
        summary = "Belirgin baskı/renk kayması tespit edildi; deterministik Blender ürün kilidi uygulayın."

    return {
        "score": score,
        "verdict": verdict,
        "summary": summary,
        "mean_ssim": round(mean_ssim, 4),
        "min_ssim": round(min_ssim, 4),
        "mean_delta_e": round(mean_de, 2),
        "max_delta_e": round(max_de, 2),
        "sharpness_ratio": round(mean_sh, 3),
        "samples": len(rows),
        "frames": rows,
        "video": video_path.name,
        "beauty": beauty_path.name,
        "mask": mask_path.name if mask_path else None,
        "checked_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


# -- 2) Kategori B Video Kompozitleme ------------------------------------------

class _FrameStream:
    def __init__(self, path: Path, width: int, height: int, is_mask: bool = False):
        self.path = path
        self.width = width
        self.height = height
        self.is_mask = is_mask
        self._still = None
        self._last = None
        self._proc = None
        self._fb = width * height * 3

    def __enter__(self):
        from PIL import Image, ImageOps
        if self.path.suffix.lower() in VIDEO_EXTS:
            self._proc = subprocess.Popen(
                [
                    "ffmpeg", "-v", "error", "-i", str(self.path),
                    "-vf", f"scale={self.width}:{self.height}:flags=lanczos",
                    "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
                ],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            )
        else:
            with Image.open(self.path) as im:
                im = ImageOps.exif_transpose(im)
                if self.is_mask:
                    im = im.convert("L").resize((self.width, self.height), Image.Resampling.LANCZOS)
                else:
                    im = im.convert("RGB").resize((self.width, self.height), Image.Resampling.LANCZOS)
                self._still = im.copy()
        return self

    def next_frame(self):
        from PIL import Image
        if self._still is not None:
            return self._still
        assert self._proc is not None and self._proc.stdout is not None
        buf = self._proc.stdout.read(self._fb)
        if len(buf) < self._fb:
            return self._last
        im = Image.frombytes("RGB", (self.width, self.height), buf)
        if self.is_mask:
            im = im.convert("L")
        self._last = im
        return im

    def __exit__(self, *_):
        if self._proc is not None:
            try:
                if self._proc.stdout:
                    self._proc.stdout.close()
                self._proc.terminate()
                self._proc.wait(timeout=5)
            except Exception:
                pass


def _temporal_relight(ai_img, beauty_img, mask_l, to_lab, to_rgb, ema: dict, alpha: float):
    from PIL import Image, ImageCms, ImageStat
    a_lab = ImageCms.applyTransform(ai_img, to_lab)
    b_lab = ImageCms.applyTransform(beauty_img, to_lab)
    sa = ImageStat.Stat(a_lab, mask=mask_l)
    sb = ImageStat.Stat(b_lab, mask=mask_l)
    if sum(sa.count) < 16:
        return beauty_img
    dl = max(-28.0, min(28.0, (sa.mean[0] - sb.mean[0]) * 0.65))
    da = max(-14.0, min(14.0, (sa.mean[1] - sb.mean[1]) * 0.55))
    db = max(-14.0, min(14.0, (sa.mean[2] - sb.mean[2]) * 0.55))
    if "dl" not in ema:
        ema["dl"], ema["da"], ema["db"] = dl, da, db
    else:
        ema["dl"] = alpha * ema["dl"] + (1.0 - alpha) * dl
        ema["da"] = alpha * ema["da"] + (1.0 - alpha) * da
        ema["db"] = alpha * ema["db"] + (1.0 - alpha) * db
    bl, ba, bb = b_lab.split()
    dli, dai, dbi = int(round(ema["dl"])), int(round(ema["da"])), int(round(ema["db"]))
    bl = bl.point(lambda v: max(0, min(255, v + dli)))
    ba = ba.point(lambda v: max(0, min(255, v + dai)))
    bb = bb.point(lambda v: max(0, min(255, v + dbi)))
    return ImageCms.applyTransform(Image.merge("LAB", (bl, ba, bb)), to_rgb)


def run_composite(job: dict, root: Path, out_dir: Path, status: Status) -> dict:
    from PIL import Image, ImageChops, ImageFilter
    clip = root / job["clip"]
    beauty = root / job["beauty"]
    mask = root / job["mask"]
    shadow = (root / job["shadow"]) if job.get("shadow") else None
    occluder = (root / job["occluder_mask"]) if job.get("occluder_mask") else None
    shadow_strength = float(job.get("shadow_strength", 0.65))
    grain = float(job.get("grain", 0.35))
    temporal_smooth = max(0.0, min(0.95, float(job.get("temporal_smooth", 0.72))))
    relight = bool(job.get("relight", True))

    info = probe_video(clip)
    w, h, fps, total = info["width"], info["height"], info["fps"], max(1, info["frames"])
    out_mp4 = out_dir / "output.mp4"
    tmp_vid = out_dir / "_comp_video.mp4"

    status.save(phase="running", message=f"Kategori B ürün kilidi uygulanıyor ({w}×{h}, {total} kare)")
    to_lab, to_rgb = _lab_transforms()
    ema: dict = {}

    enc_cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", f"{fps:.3f}", "-i", "pipe:0",
        *_video_encode_args(cq=16, prefer_nvenc=bool((job.get("optimization") or {}).get("nvenc_encode", True))),
        str(tmp_vid),
    ]
    enc = subprocess.Popen(enc_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert enc.stdin is not None

    frames_done = 0
    try:
        with (
            _FrameStream(clip, w, h, False) as s_ai,
            _FrameStream(beauty, w, h, False) as s_b,
            _FrameStream(mask, w, h, True) as s_m,
        ):
            s_sh = _FrameStream(shadow, w, h, False) if shadow else None
            s_occ = _FrameStream(occluder, w, h, True) if occluder else None
            if s_sh is not None:
                s_sh.__enter__()
            if s_occ is not None:
                s_occ.__enter__()
            try:
                while True:
                    # Ham akistan tek kare oku (eof'ta cik)
                    assert s_ai._proc is not None and s_ai._proc.stdout is not None
                    buf = s_ai._proc.stdout.read(w * h * 3)
                    if len(buf) < w * h * 3:
                        break
                    ai_im = Image.frombytes("RGB", (w, h), buf)
                    b_im = s_b.next_frame() or ai_im
                    m_im = s_m.next_frame()
                    if m_im is None:
                        enc.stdin.write(ai_im.tobytes())
                        frames_done += 1
                        continue
                    m_hard = m_im.point(lambda v: 255 if v >= 128 else 0)
                    # 2 px morfolojik kapatma (Max->Min): puzzle parca aralarindaki kilcal siyah cizgileri dis siniri buyutmeden kapatir
                    m_hard = m_hard.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
                    if s_occ is not None:
                        occ_im = s_occ.next_frame()
                        if occ_im is not None:
                            occ_hard = occ_im.point(lambda v: 255 if v >= 128 else 0)
                            m_hard = ImageChops.subtract(m_hard, occ_hard)
                    m_soft = m_hard.filter(ImageFilter.GaussianBlur(radius=0.8))

                    base = ai_im
                    if s_sh is not None:
                        sh_im = s_sh.next_frame()
                        if sh_im is not None:
                            base = _apply_contact_shadow(base, sh_im, m_hard, shadow_strength)
                    prod = _temporal_relight(ai_im, b_im, m_hard, to_lab, to_rgb, ema, temporal_smooth) if relight else b_im
                    if grain > 0.0:
                        prod = _match_sensor_grain(ai_im, prod, m_hard, grain)
                    comp = Image.composite(prod, base, m_soft)
                    enc.stdin.write(comp.tobytes())
                    frames_done += 1
                    if frames_done % 8 == 0 or frames_done == total:
                        status.item(frames_done=frames_done, frames_total=total, progress=round(min(0.95, frames_done / total), 3))
            finally:
                if s_occ is not None:
                    s_occ.__exit__(None, None, None)
                if s_sh is not None:
                    s_sh.__exit__(None, None, None)
        enc.stdin.close()
        err = enc.stderr.read().decode("utf-8", "replace") if enc.stderr else ""
        if enc.wait(timeout=300) != 0:
            raise RuntimeError(f"kompozit kodlama hatasi: {err[-300:]}")
    finally:
        if enc.poll() is None:
            enc.kill()

    if info["has_audio"]:
        cp = subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-i", str(tmp_vid), "-i", str(clip),
                "-map", "0:v:0", "-map", "1:a:0?", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-shortest", "-movflags", "+faststart", str(out_mp4),
            ],
            capture_output=True, text=True, timeout=180,
        )
        tmp_vid.unlink(missing_ok=True)
        if cp.returncode != 0:
            raise RuntimeError(f"ses birlestirme hatasi: {(cp.stderr or '')[-300:]}")
    else:
        os.replace(tmp_vid, out_mp4)

    status.save(phase="running", message="Kompozit sonrası ürün tutarlılığı (QC) ölçülüyor")
    qc = run_qc(out_mp4, beauty, mask, samples=7)
    qc_path = out_dir / "qc.json"
    qc_path.write_text(json.dumps(qc, ensure_ascii=False, indent=2), encoding="utf-8")

    return {
        "files": [
            {"key": "video", "name": out_mp4.name, "bytes": out_mp4.stat().st_size, "sha256": file_sha256(out_mp4)},
            {"key": "qc", "name": qc_path.name, "bytes": qc_path.stat().st_size, "sha256": file_sha256(qc_path)},
        ],
        "frames": frames_done,
        "qc": qc,
    }


# -- 3) Video Post-Prodüksiyon (FFmpeg + SeedVR2 4K AI Difüzyon) ---------------

SEEDVR2_MODELS = {
    "3b_fp8": "seedvr2_ema_3b_fp8_e4m3fn.safetensors",
    "7b_fp8": "seedvr2_ema_7b_fp8_e4m3fn.safetensors",
}
SEEDVR2_REPO_URL = "https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler.git"


def snap_seedvr2_batch(n: int) -> int:
    """SeedVR2 zamansal tutarlilik (temporal consistency) icin zorunlu 4n + 1 kurali (1, 5, 9, 13, 17, 21)."""
    val = max(1, min(21, int(n)))
    if val <= 1:
        return 1
    return max(5, min(21, 1 + 4 * max(1, int(round((val - 1) / 4)))))


def seedvr2_profile_for_vram(
    vram_gb: float,
    model: str = "3b_fp8",
    target_short: int = 2160,
    requested_batch: int | None = None,
) -> dict:
    """GPU VRAM'ine gore kayipsiz en hizli SeedVR2 ayari (A100 80GB'de 0 block swap, yuksek 4n+1 batch)."""
    v = max(0.0, float(vram_gb or 0.0))
    is_7b = str(model or "3b_fp8").strip().lower() == "7b_fp8"
    is_4k = int(target_short or 1080) >= 1800
    if v >= 70.0:
        blocks_to_swap, swap_io, ideal_batch = 0, False, (17 if (is_7b and is_4k) else 21)
    elif v >= 36.0:
        blocks_to_swap, swap_io, ideal_batch = (10 if is_7b else 0), bool(is_7b), (9 if is_7b else (13 if is_4k else 17))
    elif v >= 20.0:
        blocks_to_swap, swap_io, ideal_batch = (22 if is_7b else 4), bool(is_7b), (5 if is_7b else (9 if is_4k else 13))
    else:
        blocks_to_swap, swap_io, ideal_batch = (24 if is_7b else 14), True, 5
    raw_batch = requested_batch if (requested_batch and requested_batch > 5) else ideal_batch
    return {
        "blocks_to_swap": blocks_to_swap,
        "swap_io": swap_io,
        "batch_size": snap_seedvr2_batch(raw_batch),
        "vram_gb": round(v, 1),
    }


def run_seedvr2_upscale(
    clip: Path,
    out_mp4: Path,
    *,
    upscale: float,
    model: str,
    batch: int,
    status: Status,
    dynamic_vram: bool = True,
    compile_dit: bool = False,
) -> Path:
    """Colab GPU'da SeedVR2 (numz/ComfyUI-SeedVR2_VideoUpscaler) tek adimli AI difuzyon 4K buyutme."""
    info = probe_video(clip)
    w, h = int(info["width"]), int(info["height"])
    scale = max(1.1, min(4.0, float(upscale)))
    nw = int(round(w * scale))
    nh = int(round(h * scale))
    # 4K tavan (3840 uzun kenar) + cift piksel hizalamasi
    if max(nw, nh) > 3840:
        ratio = 3840.0 / max(nw, nh)
        nw = int(round(nw * ratio))
        nh = int(round(nh * ratio))
    nw, nh = max(2, nw - (nw % 2)), max(2, nh - (nh % 2))
    target_short = min(nw, nh)
    dit_file = SEEDVR2_MODELS.get(model, SEEDVR2_MODELS["3b_fp8"])

    vram_gb = _detect_vram_gb()
    if dynamic_vram and vram_gb > 0:
        prof = seedvr2_profile_for_vram(vram_gb, model=model, target_short=target_short, requested_batch=batch)
        eff_batch = int(prof["batch_size"])
        blocks_to_swap = int(prof["blocks_to_swap"])
        swap_io = bool(prof["swap_io"])
    else:
        eff_batch = snap_seedvr2_batch(batch)
        blocks_to_swap = 24 if model == "7b_fp8" else 16
        swap_io = True

    repo_dir = Path("/content/SeedVR2_VideoUpscaler")
    if not (repo_dir / "inference_cli.py").is_file():
        status.save(phase="install", message="SeedVR2 4K AI Upscaler indiriliyor (uv hızlandırmalı)")
        cp_cl = subprocess.run(
            ["git", "clone", "--depth", "1", SEEDVR2_REPO_URL, str(repo_dir)],
            capture_output=True, text=True, timeout=300,
        )
        if cp_cl.returncode != 0:
            raise RuntimeError(f"SeedVR2 klonlanamadi: {(cp_cl.stderr or '')[-240:]}")
        req = repo_dir / "requirements.txt"
        if req.is_file():
            _pip_install_fast(["-r", str(req)], timeout=600)

    raw_up = out_mp4.with_name(f"_seedvr2_raw_{out_mp4.name}")
    # OOM durumunda 4n+1 batch basamagini otomatik dusurup block swap artiran guvenli deneme zinciri
    attempts = [(eff_batch, blocks_to_swap, swap_io, compile_dit)]
    if eff_batch > 9:
        attempts.append((9, max(blocks_to_swap, 8), True, False))
    if eff_batch > 5 or blocks_to_swap < 16:
        attempts.append((5, 24 if model == "7b_fp8" else 16, True, False))

    last_err = ""
    env = dict(os.environ)
    env.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
    if env.get("HF_TOKEN"):
        env.setdefault("HF_XET_HIGH_PERFORMANCE", "1")

    for cur_batch, cur_swap, cur_io, cur_compile in attempts:
        raw_up.unlink(missing_ok=True)
        status.save(
            phase="running",
            message=f"SeedVR2 4K difüzyon büyütme ({model}, {nw}×{nh}, batch {cur_batch}, swap {cur_swap})",
        )
        cmd = [
            sys.executable,
            str(repo_dir / "inference_cli.py"),
            str(clip),
            "--dit_model", dit_file,
            "--resolution", str(target_short),
            "--batch_size", str(cur_batch),
            "--color_correction", "lab",
            "--blocks_to_swap", str(cur_swap),
            "--output", str(raw_up),
        ]
        if cur_io:
            cmd.append("--swap_io_components")
        if cur_compile:
            cmd.append("--compile_dit")
        cp = subprocess.run(cmd, cwd=str(repo_dir), capture_output=True, text=True, timeout=1800, env=env)
        if cp.returncode == 0 and raw_up.is_file():
            break
        last_err = (cp.stderr or cp.stdout or "")[-360:]
        is_oom_or_flag = any(tok in last_err.lower() for tok in ("out of memory", "oom", "unrecognized arguments: --compile_dit"))
        if not is_oom_or_flag:
            break
    if not raw_up.is_file():
        raise RuntimeError(f"SeedVR2 buyutme hatasi: {last_err}")

    # Ses kanali varsa koruyarak nihai kapsayiciya aktar
    if info.get("has_audio"):
        cp_m = subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-i", str(raw_up), "-i", str(clip),
                "-map", "0:v:0", "-map", "1:a:0?",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-shortest", "-movflags", "+faststart", str(out_mp4),
            ],
            capture_output=True, text=True, timeout=180,
        )
        raw_up.unlink(missing_ok=True)
        if cp_m.returncode != 0 or not out_mp4.is_file():
            raise RuntimeError(f"SeedVR2 ses birlestirme hatasi: {(cp_m.stderr or '')[-240:]}")
    else:
        os.replace(raw_up, out_mp4)
    return out_mp4


def _try_gpu_film_interpolate(clip: Path, out_mp4: Path, target_fps: int, status: Status, prefer_nvenc: bool = True) -> Optional[Path]:
    """Colab GPU varsa `film_net_fp16` (TorchScript) ile 10x-15x hizli 60fps enterpolasyon; yoksa None doner (FFmpeg yedegi)."""
    try:
        import torch  # type: ignore
    except ImportError:
        return None
    if not torch.cuda.is_available():
        return None
    info = probe_video(clip)
    src_fps = float(info.get("fps") or 24.0)
    if target_fps <= src_fps + 1.0:
        return None
    # TorchScript FILM modeli onbellekte veya HF'de varsa kullan; yoksa hizlica None donup FFmpeg yedegine gec
    film_path = Path("/content/models/film_net_fp16.pt")
    if not film_path.is_file():
        try:
            from huggingface_hub import hf_hub_download  # type: ignore
            film_path.parent.mkdir(parents=True, exist_ok=True)
            dl = hf_hub_download("dajes/frame-interpolation-pytorch", "film_net_fp16.pt", local_dir=str(film_path.parent))
            film_path = Path(dl)
        except Exception:  # noqa: BLE001
            return None
    if not film_path.is_file():
        return None
    try:
        import numpy as np  # type: ignore
        status.save(phase="running", message=f"GPU FILM ile {target_fps} fps akıcılaştırılıyor")
        model = torch.jit.load(str(film_path), map_location="cuda").eval().half()
        w, h = int(info["width"]), int(info["height"])
        mul = max(2, int(round(target_fps / max(1.0, src_fps))))
        raw_dec = subprocess.Popen(
            ["ffmpeg", "-v", "error", "-i", str(clip), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        frame_bytes = w * h * 3
        frames: list[np.ndarray] = []
        assert raw_dec.stdout is not None
        while True:
            buf = raw_dec.stdout.read(frame_bytes)
            if len(buf) < frame_bytes:
                break
            frames.append(np.frombuffer(buf, dtype=np.uint8).reshape(h, w, 3))
        raw_dec.wait(timeout=120)
        if len(frames) < 2:
            return None

        tmp_vid = out_mp4.with_name(f"_film_{out_mp4.name}")
        enc_cmd = [
            "ffmpeg", "-y", "-v", "error",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(target_fps), "-i", "-",
        ]
        if info.get("has_audio"):
            enc_cmd += ["-i", str(clip), "-map", "0:v:0", "-map", "1:a:0?", "-c:a", "copy", "-shortest"]
        if prefer_nvenc and _probe_nvenc():
            enc_cmd += ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "15", "-b:v", "0"]
        else:
            enc_cmd += ["-c:v", "libx264", "-crf", "15"]
        enc_cmd += ["-pix_fmt", "yuv420p", "-movflags", "+faststart", str(tmp_vid)]
        enc = subprocess.Popen(enc_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        assert enc.stdin is not None
        with torch.inference_mode():
            for idx in range(len(frames) - 1):
                enc.stdin.write(frames[idx].tobytes())
                t0 = torch.from_numpy(frames[idx]).permute(2, 0, 1).unsqueeze(0).cuda().half() / 255.0
                t1 = torch.from_numpy(frames[idx + 1]).permute(2, 0, 1).unsqueeze(0).cuda().half() / 255.0
                for step in range(1, mul):
                    dt = torch.full((1, 1), step / float(mul), device="cuda", dtype=torch.half)
                    mid = model(t0, t1, dt).clamp(0.0, 1.0)[0].permute(1, 2, 0).mul(255.0).byte().cpu().numpy()
                    enc.stdin.write(mid.tobytes())
            enc.stdin.write(frames[-1].tobytes())
        enc.stdin.close()
        if enc.wait(timeout=300) == 0 and tmp_vid.is_file():
            os.replace(tmp_vid, out_mp4)
            return out_mp4
        tmp_vid.unlink(missing_ok=True)
    except Exception:  # noqa: BLE001
        return None
    return None


def run_post(job: dict, root: Path, out_dir: Path, status: Status) -> dict:
    clip = root / job["clip"]
    deflicker = bool(job.get("deflicker"))
    upscale = float(job.get("upscale") or 1.0)
    upscaler = str(job.get("upscaler") or "lanczos").strip().lower()
    if upscaler not in ("lanczos", "seedvr2"):
        upscaler = "lanczos"
    seedvr2_model = str(job.get("seedvr2_model") or "3b_fp8")
    seedvr2_batch = snap_seedvr2_batch(int(job.get("seedvr2_batch") or 5))
    target_fps = int(job["target_fps"]) if job.get("target_fps") else None
    color_grade = str(job.get("color_grade") or "none")
    sharpen = float(job.get("sharpen") or 0.0)

    opt = job.get("optimization") or {}
    work_clip = clip
    seedvr2_used = False
    if upscale > 1.01 and upscaler == "seedvr2":
        seedvr2_tmp = out_dir / "_seedvr2_stage.mp4"
        work_clip = run_seedvr2_upscale(
            clip,
            seedvr2_tmp,
            upscale=upscale,
            model=seedvr2_model,
            batch=seedvr2_batch,
            status=status,
            dynamic_vram=bool(opt.get("seedvr2_dynamic_vram", True)),
            compile_dit=bool(job.get("multi_clip_batch") and opt.get("regional_compile", True)),
        )
        seedvr2_used = True

    film_used = False
    if target_fps and target_fps > 0:
        film_tmp = out_dir / "_film_stage.mp4"
        if _try_gpu_film_interpolate(work_clip, film_tmp, target_fps, status, prefer_nvenc=bool(opt.get("nvenc_encode", True))):
            if seedvr2_used and work_clip != clip:
                work_clip.unlink(missing_ok=True)
            work_clip = film_tmp
            film_used = True

    info = probe_video(work_clip)
    vf: list[str] = []
    if deflicker:
        vf.append("deflicker=mode=pm:size=5")
    if upscale > 1.01 and not seedvr2_used:
        nw = int(round(info["width"] * upscale))
        nh = int(round(info["height"] * upscale))
        nw, nh = nw - (nw % 2), nh - (nh % 2)
        vf.append(f"scale={nw}:{nh}:flags=lanczos")
        vf.append("unsharp=5:5:0.45:5:5:0.0")
    if target_fps and target_fps > 0 and not film_used:
        vf.append(f"minterpolate=fps={target_fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1")
    grade_vf = COLOR_GRADES.get(color_grade, "")
    if grade_vf:
        vf.append(grade_vf)
    if sharpen > 0.01:
        amt = max(0.1, min(1.5, sharpen))
        vf.append(f"unsharp=5:5:{amt:.2f}:5:5:0.0")
    if not vf and not seedvr2_used and not film_used:
        raise RuntimeError("en az bir post-produksiyon filtresi secilmelidir")

    out_mp4 = out_dir / "output.mp4"
    if not vf and (seedvr2_used or film_used):
        os.replace(work_clip, out_mp4)
    else:
        status.save(phase="running", message="Colab'da post-prodüksiyon filtreleri uygulanıyor")
        cp = _run_ffmpeg_video(
            ["-y", "-v", "error", "-i", str(work_clip), "-vf", ",".join(vf)],
            ["-c:a", "copy", "-movflags", "+faststart", str(out_mp4)],
            cq=16,
            prefer_nvenc=bool(opt.get("nvenc_encode", True)),
            timeout=900,
        )
        if (seedvr2_used or film_used) and work_clip != out_mp4:
            work_clip.unlink(missing_ok=True)
        if cp.returncode != 0 or not out_mp4.is_file():
            raise RuntimeError(f"post-produksiyon hatasi: {(cp.stderr or '')[-300:]}")
    out_info = probe_video(out_mp4)
    res = {
        "files": [
            {"key": "video", "name": out_mp4.name, "bytes": out_mp4.stat().st_size, "sha256": file_sha256(out_mp4)},
        ],
        "width": out_info["width"],
        "height": out_info["height"],
        "fps": out_info["fps"],
        "bytes": out_mp4.stat().st_size,
        "upscaler": "seedvr2" if seedvr2_used else "lanczos",
    }
    if seedvr2_used:
        res["seedvr2_model"] = seedvr2_model
        res["seedvr2_batch"] = seedvr2_batch
    return res


# -- 4) Coklu-Oran FFmpeg Kurgu ------------------------------------------------

def _even(x: float) -> int:
    return max(2, int(round(x / 2)) * 2)


def _target_size(width: int, height: int, aspect: str, fit: str) -> tuple[int, int]:
    r = ASPECTS.get(aspect)
    if r is None or abs(r - width / height) / r < 0.03:
        return width, height
    wider = r > width / height
    if fit == "blur":
        return (_even(height * r), height) if wider else (width, _even(width / r))
    return (width, _even(width / r)) if wider else (_even(height * r), height)


def _ff_path(p: Path) -> str:
    return str(p).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


def _hex_color(value: str, fallback: str) -> str:
    v = (value or "").strip().lstrip("#")
    return "0x" + (v if len(v) == 6 and all(c in "0123456789abcdefABCDEF" for c in v) else fallback.lstrip("#"))


def _system_font() -> Optional[Path]:
    cands = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ]
    return next((Path(c) for c in cands if Path(c).is_file()), None)


def _end_card_filter(brand: dict, width: int, height: int, seconds: float, text_dir: Path, logo_index: Optional[int],
                     font: Optional[Path], out_label: str) -> list[str]:
    b = {**BRAND_DEFAULTS, **(brand or {})}
    bg = _hex_color(b["background"], BRAND_DEFAULTS["background"])
    accent = _hex_color(b["color"], BRAND_DEFAULTS["color"])
    parts = [f"color=c={bg}:s={width}x{height}:r=30:d={seconds:.3f}[card0]"]
    cur = "card0"
    short = min(width, height)
    y = 0.36 if logo_index is None else 0.46
    if logo_index is not None:
        size = _even(short * 0.22)
        parts.append(f"[{logo_index}:v]scale={size}:{size}:force_original_aspect_ratio=decrease,format=rgba[logo]")
        parts.append(f"[{cur}][logo]overlay=(W-w)/2:H*0.20:shortest=0[card1]")
        cur = "card1"
    fontopt = f"fontfile='{_ff_path(font)}':" if font else ""
    lines = [
        ("name", b["name"], 0.085, "white", y),
        ("tagline", b["tagline"], 0.042, "white@0.72", y + 0.10),
        ("cta", b["cta"], 0.046, accent, y + 0.22),
    ]
    n = 0
    for key, text, scale, color, ypos in lines:
        text = (text or "").strip()
        if not text:
            continue
        f = text_dir / f"card_{key}.txt"
        f.write_text(text, encoding="utf-8")
        n += 1
        nxt = f"cardt{n}"
        parts.append(
            f"[{cur}]drawtext={fontopt}expansion=none:textfile='{_ff_path(f)}':fontsize={_even(short * scale)}:fontcolor={color}:"
            f"x=(w-text_w)/2:y=h*{ypos:.3f}[{nxt}]"
        )
        cur = nxt
    fade = min(0.5, seconds / 3)
    parts.append(f"[{cur}]fade=t=in:st=0:d={fade:.2f},format=yuv420p,setsar=1[{out_label}]")
    return parts


def run_edit(job: dict, root: Path, out_dir: Path, status: Status) -> dict:
    o = job["options"]
    brand = {**BRAND_DEFAULTS, **(job.get("brand") or {})}
    proj_name = job["project_name"]
    pw, ph = int(job["width"]), int(job["height"])
    music = (root / job["music"]) if job.get("music") else None
    logo = (root / job["logo"]) if job.get("logo") else None

    clips = []
    rates = []
    for item in job["clips"]:
        p = root / item["file"]
        info = probe_video(p)
        clips.append({"path": p, "seconds": info["duration"] or (info["frames"] / max(1.0, info["fps"])),
                      "has_audio": info["has_audio"], "label": item["label"]})
        if info["fps"] > 0:
            rates.append(info["fps"])
    if not clips:
        raise RuntimeError("kurgulanacak klip yok")

    card = bool(o.get("end_card")) and any((brand.get(k) or "").strip() for k in ("name", "tagline", "cta"))
    if card:
        clips.append({"path": None, "seconds": float(o.get("end_card_s") or 2.5), "has_audio": False, "label": "son_kart"})

    rate = int(job.get("fps") or (min(60, round(max(rates))) if rates else 24))
    aspects = list(o.get("aspects") or ["source"])
    font = _system_font()
    files_out = []
    results = []

    with tempfile.TemporaryDirectory(prefix="studio_edit_") as td:
        for idx, aspect in enumerate(aspects):
            status.save(phase="running", message=f"Kurgu işleniyor ({aspect}, {idx + 1}/{len(aspects)})")
            w, h = _target_size(pw, ph, aspect, o.get("fit") or "crop")
            tag = "kaynak" if aspect == "source" else aspect.replace(":", "x")
            out_name = f"{proj_name}__{tag}.mp4"
            dst = out_dir / out_name

            cmd = ["ffmpeg", "-v", "error", "-y"]
            in_map = {}
            n_in = 0
            for i, c in enumerate(clips):
                if c["path"] is not None:
                    cmd += ["-i", str(c["path"])]
                    in_map[i] = n_in
                    n_in += 1
            music_idx = logo_idx = None
            if music:
                cmd += ["-stream_loop", "-1", "-i", str(music)]
                music_idx, n_in = n_in, n_in + 1
            if logo and card:
                cmd += ["-loop", "1", "-i", str(logo)]
                logo_idx, n_in = n_in, n_in + 1

            fc = []
            blur = (o.get("fit") or "crop") == "blur"
            for i, c in enumerate(clips):
                if c["path"] is None:
                    fc += _end_card_filter(brand, w, h, c["seconds"], Path(td), logo_idx, font, f"v{i}")
                    fc.append(f"[v{i}]fps={rate}[vv{i}]")
                    fc.append(f"anullsrc=r={SAMPLE_RATE}:cl=stereo,atrim=0:{c['seconds']:.3f}[a{i}]")
                    continue
                k = in_map[i]
                if blur:
                    fc.append(f"[{k}:v]fps={rate},split[fg{i}][bg{i}]")
                    fc.append(
                        f"[bg{i}]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},"
                        f"boxblur=luma_radius=24:luma_power=2,eq=brightness=-0.08[bgb{i}]"
                    )
                    fc.append(f"[fg{i}]scale={w}:{h}:force_original_aspect_ratio=decrease[fgs{i}]")
                    fc.append(f"[bgb{i}][fgs{i}]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[vv{i}]")
                else:
                    fc.append(
                        f"[{k}:v]fps={rate},scale={w}:{h}:force_original_aspect_ratio=increase,"
                        f"crop={w}:{h},setsar=1,format=yuv420p[vv{i}]"
                    )
                if c["has_audio"] and o.get("keep_audio", True):
                    fc.append(
                        f"[{k}:a]aresample={SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,"
                        f"apad,atrim=0:{c['seconds']:.3f}[a{i}]"
                    )
                else:
                    fc.append(f"anullsrc=r={SAMPLE_RATE}:cl=stereo,atrim=0:{c['seconds']:.3f}[a{i}]")

            n = len(clips)
            t = float(o.get("transition_s") or 0.4) if o.get("transition") == "fade" and n > 1 else 0.0
            t = min(t, min(c["seconds"] for c in clips) / 2.5) if t else 0.0
            if t:
                v, a, offset = "vv0", "a0", clips[0]["seconds"] - t
                for i in range(1, n):
                    fc.append(f"[{v}][vv{i}]xfade=transition=fade:duration={t:.3f}:offset={offset:.3f}[xv{i}]")
                    fc.append(f"[{a}][a{i}]acrossfade=d={t:.3f}:c1=tri:c2=tri[xa{i}]")
                    v, a = f"xv{i}", f"xa{i}"
                    offset += clips[i]["seconds"] - t
                total = sum(c["seconds"] for c in clips) - t * (n - 1)
            else:
                fc.append("".join(f"[vv{i}][a{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[cv][ca]")
                v, a, total = "cv", "ca", sum(c["seconds"] for c in clips)

            if music_idx is not None:
                fade_out = min(1.5, total / 4)
                mv = float(o.get("music_volume", 0.25))
                fc.append(
                    f"[{music_idx}:a]aresample={SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,"
                    f"atrim=0:{total:.3f},volume={mv:.3f},afade=t=out:st={total - fade_out:.3f}:d={fade_out:.3f}[mus]"
                )
                fc.append(f"[{a}][mus]amix=inputs=2:duration=first:normalize=0[mixed]")
                a = "mixed"
            has_sound = music_idx is not None or (o.get("keep_audio", True) and any(c["has_audio"] for c in clips))
            if has_sound:
                fc.append(f"[{a}]loudnorm=I=-16:TP=-1.5:LRA=11,aresample={SAMPLE_RATE}[aout]")
                a = "aout"

            pre = cmd[1:] + ["-filter_complex", ";".join(fc), "-map", f"[{v}]", "-map", f"[{a}]", "-t", f"{total:.3f}"]
            post = ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(dst)]
            cp = _run_ffmpeg_video(
                pre, post, cq=17,
                prefer_nvenc=bool((job.get("optimization") or {}).get("nvenc_encode", True)),
                timeout=1800,
            )
            if cp.returncode != 0 or not dst.is_file():
                raise RuntimeError(f"kurgu basarisiz ({aspect}): {(cp.stderr or '')[-400:]}")
            files_out.append({"key": aspect, "name": out_name, "bytes": dst.stat().st_size, "sha256": file_sha256(dst)})
            results.append({
                "aspect": aspect,
                "file": out_name,
                "width": w,
                "height": h,
                "bytes": dst.stat().st_size,
                "seconds": round(total, 2),
            })
            status.item(progress=round((idx + 1) / len(aspects), 3))

    record = {
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "options": o,
        "clips": [c["label"] for c in clips],
        "missing": job.get("missing") or [],
        "outputs": results,
    }
    idx_path = out_dir / "index.json"
    idx_path.write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
    files_out.append({"key": "index", "name": idx_path.name, "bytes": idx_path.stat().st_size, "sha256": file_sha256(idx_path)})
    return {"files": files_out, "record": record}


def run_batch(job: dict, root: Path, out_dir: Path, status: Status) -> dict:
    """Tek Colab oturumunda sirayla: Kategori B Kompozit -> QC -> Post-Produksiyon -> Final Kurgu."""
    shot_steps = list(job.get("shots") or [])
    edit_spec = job.get("edit")
    total_units = max(1, len(shot_steps) + (1 if edit_spec else 0))
    done_units = 0

    all_files: list[dict] = []
    shot_reports: dict[str, dict] = {}
    updated_clips: dict[str, str] = {}

    for st_spec in shot_steps:
        sid = st_spec["shot_id"]
        cur_rel = st_spec["clip"]
        s_out = out_dir / f"shot_{sid}"
        s_out.mkdir(parents=True, exist_ok=True)
        modified = False
        rep: dict = {"shot_id": sid, "composited": False, "post": False, "qc": None}

        # 1) Kategori B Kompozit (varsa)
        if st_spec.get("composite"):
            status.save(phase="running", message=f"[{sid}] Kategori B ürün kilidi uygulanıyor")
            c_sub = {**st_spec["composite"], "clip": cur_rel}
            c_res = run_composite(c_sub, root, s_out, status)
            comp_mp4 = s_out / f"{sid}_comp.mp4"
            os.replace(s_out / "output.mp4", comp_mp4)
            cur_rel = str(comp_mp4.relative_to(root).as_posix())
            modified = True
            rep["composited"] = True
            rep["qc"] = c_res.get("qc")
            if (s_out / "qc.json").is_file():
                qc_dst = out_dir / f"qc_{sid}.json"
                os.replace(s_out / "qc.json", qc_dst)
                all_files.append({
                    "key": f"qc:{sid}", "shot_id": sid, "kind": "qc",
                    "name": qc_dst.name, "bytes": qc_dst.stat().st_size, "sha256": file_sha256(qc_dst),
                })

        # 2) Otomatik QC (kompozit zaten olcmediyse)
        elif st_spec.get("qc"):
            status.save(phase="running", message=f"[{sid}] Ürün tutarlılığı (QC) ölçülüyor")
            q = st_spec["qc"]
            qc_res = run_qc(
                root / cur_rel,
                root / q["beauty"],
                (root / q["mask"]) if q.get("mask") else None,
                samples=int(q.get("samples") or 7),
            )
            qc_dst = out_dir / f"qc_{sid}.json"
            qc_dst.write_text(json.dumps(qc_res, ensure_ascii=False, indent=2), encoding="utf-8")
            rep["qc"] = qc_res
            all_files.append({
                "key": f"qc:{sid}", "shot_id": sid, "kind": "qc",
                "name": qc_dst.name, "bytes": qc_dst.stat().st_size, "sha256": file_sha256(qc_dst),
            })

        # 3) Otomatik Post-Produksiyon (varsa)
        if st_spec.get("post"):
            status.save(phase="running", message=f"[{sid}] Post-prodüksiyon uygulanıyor")
            p_sub = {
                **st_spec["post"],
                "clip": cur_rel,
                "optimization": job.get("optimization") or {},
                "multi_clip_batch": len(shot_steps) >= 2,
            }
            run_post(p_sub, root, s_out, status)
            post_mp4 = s_out / f"{sid}_post.mp4"
            os.replace(s_out / "output.mp4", post_mp4)
            cur_rel = str(post_mp4.relative_to(root).as_posix())
            modified = True
            rep["post"] = True

        updated_clips[sid] = cur_rel
        if modified:
            final_shot = out_dir / f"shot_{sid}.mp4"
            shutil.copy2(root / cur_rel, final_shot)
            all_files.append({
                "key": f"shot:{sid}", "shot_id": sid, "kind": "shot",
                "composited": rep["composited"], "post": rep["post"],
                "name": final_shot.name, "bytes": final_shot.stat().st_size, "sha256": file_sha256(final_shot),
            })
        shot_reports[sid] = rep
        done_units += 1
        status.item(progress=round(done_units / total_units, 3))

    edit_record = None
    if edit_spec:
        # Kurgu dogrudan yeni islenmis klipleri kullansin (sifir yeniden yukleme!)
        e_job = dict(edit_spec)
        e_clips = []
        for c in e_job.get("clips") or []:
            lbl = c["label"]
            e_clips.append({"label": lbl, "file": updated_clips.get(lbl, c["file"])})
        e_job["clips"] = e_clips
        e_res = run_edit(e_job, root, out_dir, status)
        edit_record = e_res.get("record")
        for f in e_res.get("files") or []:
            all_files.append({**f, "kind": "edit_index" if f["key"] == "index" else "edit"})
        done_units += 1
        status.item(progress=1.0)

    return {"files": all_files, "shots": shot_reports, "record": edit_record}


def run_multi_batch(job: dict, root: Path, out_dir: Path, status: Status) -> dict:
    """Birden fazla projenin otomatik son-islem & kurgu adimlarini TEK T4 oturumunda sirayla calistirir."""
    projects = list(job.get("projects") or [])
    all_files: list[dict] = []
    per_project: dict[str, dict] = {}
    for idx, pspec in enumerate(projects, 1):
        pname = str(pspec.get("project") or f"p{idx}")
        status.save(phase="running", message=f"[{idx}/{len(projects)}] {pname} işleniyor")
        p_out = out_dir / pname
        p_out.mkdir(parents=True, exist_ok=True)
        res = run_batch(pspec, root, p_out, status)
        per_project[pname] = {"shots": res.get("shots"), "record": res.get("record")}
        for fi in (res.get("files") or []):
            all_files.append({
                **fi,
                "project": pname,
                "name": f"{pname}/{fi['name']}",
                "local_name": fi["name"],
            })
    return {"files": all_files, "projects": per_project}


def run_sam2_track(job: dict, root: Path, out_dir: Path, status: Status) -> dict:
    """Colab GPU'da Meta SAM 2 (sam2.1-hiera-small) ile tek/çok tıklama video nesne maskesi takibi."""
    import tempfile

    src_video = root / job["video"]
    points = list(job.get("points") or [])
    if not points:
        raise RuntimeError("SAM 2 video takibi için en az 1 pozitif (+) tıklama noktası gerekli")
    frame_idx = int(job.get("frame_idx") or 0)
    model_id = str(job.get("model_id") or "facebook/sam2.1-hiera-small")

    info = probe_video(src_video)
    w, h, fps = info["width"], info["height"], info["fps"]

    opt = job.get("optimization") or {}
    status.save(phase="install", message="SAM 2 video takip modeli hazırlanıyor")
    try:
        from sam2.sam2_video_predictor import SAM2VideoPredictor  # type: ignore
    except ImportError:
        cp_sam = _pip_install_fast(["git+https://github.com/facebookresearch/sam2.git"], timeout=600)
        if cp_sam.returncode != 0:
            raise RuntimeError("SAM 2 paketi kurulamadı (Colab ağ / git bağlantısını kontrol et)")
        from sam2.sam2_video_predictor import SAM2VideoPredictor  # type: ignore

    import contextlib
    import numpy as np
    import torch
    from PIL import Image

    with tempfile.TemporaryDirectory(prefix="sam2_frames_") as td:
        fdir = Path(td) / "frames"
        mdir = Path(td) / "masks"
        fdir.mkdir()
        mdir.mkdir()

        status.save(phase="running", message="Video kareleri SAM 2 için çıkarılıyor")
        cmd = [
            "ffmpeg", "-y", "-v", "error", "-i", str(src_video),
            "-q:v", "2", "-start_number", "0", str(fdir / "%05d.jpg"),
        ]
        subprocess.run(cmd, check=True)
        frame_files = sorted(fdir.glob("*.jpg"))
        if not frame_files:
            raise RuntimeError("Videodan kare çıkarılamadı")

        status.save(phase="running", message=f"SAM 2 ({model_id}) yükleniyor ({len(frame_files)} kare)")
        device = "cuda" if torch.cuda.is_available() else "cpu"
        use_autocast = device == "cuda" and bool(opt.get("sam2_autocast", True))
        if use_autocast:
            torch.backends.cuda.matmul.allow_tf32 = True
            torch.backends.cudnn.allow_tf32 = True
            amp_dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
            amp_ctx = torch.autocast("cuda", dtype=amp_dtype)
        else:
            amp_ctx = contextlib.nullcontext()
        predictor = SAM2VideoPredictor.from_pretrained(model_id, device=device)

        pts_xy = np.array([[float(pt["x"]) * w, float(pt["y"]) * h] for pt in points], dtype=np.float32)
        pts_lbl = np.array([int(pt.get("label", 1)) for pt in points], dtype=np.int32)

        with torch.inference_mode(), amp_ctx:
            state = predictor.init_state(video_path=str(fdir))
            predictor.add_new_points_or_box(
                inference_state=state,
                frame_idx=max(0, min(len(frame_files) - 1, frame_idx)),
                obj_id=1,
                points=pts_xy,
                labels=pts_lbl,
            )
            total = len(frame_files)
            for out_fidx, _obj_ids, out_logits in predictor.propagate_in_video(state):
                mask_bool = (out_logits[0] > 0.0).cpu().numpy().squeeze()
                mask_u8 = (mask_bool.astype(np.uint8) * 255)
                Image.fromarray(mask_u8, mode="L").save(mdir / f"{out_fidx:05d}.png")
                if out_fidx % 5 == 0 or out_fidx == total - 1:
                    status.item(progress=round((out_fidx + 1) / max(1, total), 3))
                    status.save(phase="running", message=f"SAM 2 takip: {out_fidx + 1}/{total} kare")

        mask_mp4 = out_dir / "sam2_mask.mp4"
        cp_enc = _run_ffmpeg_video(
            ["-y", "-v", "error", "-framerate", f"{fps:.6f}", "-i", str(mdir / "%05d.png")],
            ["-movflags", "+faststart", str(mask_mp4)],
            cq=16,
            prefer_nvenc=bool(opt.get("nvenc_encode", True)),
            timeout=600,
        )
        if cp_enc.returncode != 0 or not mask_mp4.is_file():
            raise RuntimeError(f"SAM 2 maske kodlama hatası: {(cp_enc.stderr or '')[-240:]}")

    return {
        "files": [{
            "key": "mask",
            "name": mask_mp4.name,
            "bytes": mask_mp4.stat().st_size,
            "sha256": file_sha256(mask_mp4),
        }],
        "frames": len(frame_files),
        "width": w,
        "height": h,
        "fps": fps,
        "model_id": model_id,
    }


def main(root_arg: Optional[str] = None) -> int:
    root = Path(root_arg or (sys.argv[1] if len(sys.argv) > 1 else "/content/studio_media"))
    job = json.loads((root / "job.json").read_text(encoding="utf-8"))
    task = str(job.get("task") or "")
    task_id = str(job.get("id") or task or "media")
    label = str(job.get("label") or task)
    out_dir = root / "out"
    out_dir.mkdir(parents=True, exist_ok=True)
    status = Status(root, task_id, label)
    status.start_telemetry()
    arm_deadman(int(job.get("deadman_s") or 1800))

    try:
        ensure_deps(status)
        t0 = time.time()
        if task == "qc":
            status.save(phase="running", message="Colab'da ürün tutarlılığı (QC) ölçülüyor")
            clip = root / job["clip"]
            beauty = root / job["beauty"]
            mask = (root / job["mask"]) if job.get("mask") else None
            qc = run_qc(clip, beauty, mask, samples=int(job.get("samples") or 7))
            qc_path = out_dir / "qc.json"
            qc_path.write_text(json.dumps(qc, ensure_ascii=False, indent=2), encoding="utf-8")
            res = {
                "files": [{"key": "qc", "name": qc_path.name, "bytes": qc_path.stat().st_size, "sha256": file_sha256(qc_path)}],
                "qc": qc,
            }
        elif task == "composite":
            res = run_composite(job, root, out_dir, status)
        elif task == "post":
            res = run_post(job, root, out_dir, status)
        elif task == "edit":
            res = run_edit(job, root, out_dir, status)
        elif task == "batch":
            res = run_batch(job, root, out_dir, status)
        elif task == "multi_batch":
            res = run_multi_batch(job, root, out_dir, status)
        elif task == "sam2_track":
            res = run_sam2_track(job, root, out_dir, status)
        else:
            raise RuntimeError(f"bilinmeyen colab medya gorevi: {task!r}")

        res["seconds"] = round(time.time() - t0, 1)
        status.item(state="done", progress=1.0, seconds=res["seconds"])
        status.save(phase="done", message="Tamamlandı", result=res)
        return 0
    except Exception as e:  # noqa: BLE001
        status.item(state="error", error=str(e))
        status.save(phase="error", message=str(e)[:200], error=str(e))
        return 1
    finally:
        if job.get("unassign_on_exit", False):
            time.sleep(min(int(job.get("done_grace_s") or 30), 60))
            unassign()


if __name__ == "__main__":
    raise SystemExit(main())
