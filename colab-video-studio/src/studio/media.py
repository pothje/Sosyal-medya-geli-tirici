"""Yerel medya islemleri (ffmpeg): kontrol videosunu modelin bekledigi bicime uydurma."""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from pathlib import Path

from .project import ProjectError


def _tool(name: str) -> str:
    exe = shutil.which(name)
    if not exe:
        raise ProjectError(f"{name} bulunamadi. Kontrol videosu icin ffmpeg kurulu ve PATH'te olmali.")
    return exe


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def probe(path: Path) -> dict:
    """Videonun {width, height, fps, frames} bilgisi."""
    out = subprocess.run(
        [_tool("ffprobe"), "-v", "error", "-select_streams", "v:0", "-count_frames",
         "-show_entries", "stream=width,height,r_frame_rate,nb_read_frames", "-of", "json", str(path)],
        capture_output=True, text=True, timeout=300,
    )
    try:
        s = json.loads(out.stdout)["streams"][0]
        num, den = s["r_frame_rate"].split("/")
        return {"width": int(s["width"]), "height": int(s["height"]),
                "fps": round(int(num) / int(den), 3), "frames": int(s["nb_read_frames"])}
    except (KeyError, IndexError, ValueError, ZeroDivisionError):
        raise ProjectError(f"video okunamadi: {path} ({out.stderr.strip()[-200:]})") from None


def conform_control(src: Path, cache_dir: Path, fps: int, frames: int, width: int, height: int) -> Path:
    """Kontrol videosunu fps / kare sayisi / boyuta uydurur; sonucu onbellege yazar.

    - fps farkliysa kare atarak/tekrarlayarak ayni gercek-zaman hizinda yeniden ornekler,
    - boyut farkliysa ortadan kirparak olcekler (ComfyUI node'unun yaptigi gibi),
    - kisa kalirsa son kareyi tekrarlar, uzunsa keser.
    Dosya adi kaynak ozetini ve hedef bicimi icerir: ayni girdi -> ayni ad (graf kararli kalir).
    """
    src = Path(src)
    tag = file_sha256(src)[:10]
    dst = Path(cache_dir) / f"{src.stem}__{width}x{height}_{fps}fps_{frames}f_{tag}.mp4"
    if dst.is_file() and dst.stat().st_size > 0:
        return dst
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp.mp4")
    vf = (f"fps={fps},scale={width}:{height}:force_original_aspect_ratio=increase,"
          f"crop={width}:{height},tpad=stop_mode=clone:stop=-1")
    cp = subprocess.run(
        [_tool("ffmpeg"), "-v", "error", "-y", "-i", str(src), "-vf", vf, "-frames:v", str(frames),
         "-an", "-c:v", "libx264", "-crf", "12", "-preset", "medium", "-pix_fmt", "yuv420p", str(tmp)],
        capture_output=True, text=True, timeout=900,
    )
    if cp.returncode != 0 or not tmp.is_file():
        tmp.unlink(missing_ok=True)
        raise ProjectError(f"kontrol videosu donusturulemedi: {src.name}: {cp.stderr.strip()[-300:]}")
    tmp.replace(dst)
    return dst
