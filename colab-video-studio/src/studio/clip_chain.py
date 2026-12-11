"""Kesintisiz Klip Zincirleme (Video Extension — 15–30 sn Sürekli Sahne Motoru, 0 CU).

5 saniyelik klip sınırını aşmak için:
  1. `extract_last_frame`: Üretilmiş bir klibin tam son karesini yerel `ffmpeg` ile kayıpsız PNG olarak çıkarır (0 CU).
  2. `extend_shot_from_clip`: O son kareyi yeni devam shot'ının `first` karesi yapıp optik/ışık `director`
     profilini miras alır ve `chained_from` bağıyla projeye ekler.
  3. `stitch_chained_shots`: Zincirdeki 2+ üretilmiş klibi yerel `ffmpeg` ile 0 CU kesintisiz tek 15–30 sn
     master videoda birleştirir.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from . import director as director_mod
from .adapters import base as adapter_base
from .catalog import ADAPTERS, get_adapter
from .project import KEYFRAME_DIR, PROJECT_FILE, RENDER_DIR, Project, ProjectError, ensure_layout, load_project


def extract_last_frame(video_path: str | Path, dest_png: str | Path) -> Path:
    """Bir MP4 klibin son karesini kayıpsız PNG olarak çıkarır (0 CU yerel ffmpeg)."""
    src = Path(video_path)
    if not src.is_file():
        raise ProjectError(f"kaynak video bulunamadı: {src}")
    if not shutil.which("ffmpeg"):
        raise ProjectError("Son kare çıkarma için yerel ffmpeg gerekli.")

    dst = Path(dest_png)
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp.png")

    # Önce sondan 0.12 sn yaklaşıp son kareyi al; çok kısa videolarda baştan son kareye düş
    for extra in (["-sseof", "-0.12"], []):
        cp = subprocess.run(
            ["ffmpeg", "-y", "-v", "error", *extra, "-i", str(src), "-update", "1", "-frames:v", "1", str(tmp)],
            capture_output=True, text=True, timeout=30,
        )
        if cp.returncode == 0 and tmp.is_file() and tmp.stat().st_size > 0:
            tmp.replace(dst)
            return dst
    raise ProjectError(f"Videodan son kare çıkarılamadı: {src.name}")


def extend_shot_from_clip(
    project_dir: str | Path,
    source_shot_id: str,
    *,
    continuation_prompt: str = "",
    new_shot_id: str | None = None,
    duration_s: float = 5.0,
    director: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Bir shot'ın son karesini çıkarıp kesintisiz devam shot'ını (video extension) projeye ekler."""
    root = Path(project_dir)
    ensure_layout(root)
    proj = load_project(root)

    src_shot = next((s for s in proj.shots if s.id == source_shot_id), None)
    if src_shot is None:
        raise ProjectError(f"kaynak shot bulunamadı: {source_shot_id!r}")

    rendered_mp4 = root / RENDER_DIR / f"{source_shot_id}.mp4"
    extracted = False
    if rendered_mp4.is_file():
        end_rel = f"{KEYFRAME_DIR}/{source_shot_id}_endframe.png"
        extract_last_frame(rendered_mp4, root / end_rel)
        first_ref = end_rel
        extracted = True
    elif src_shot.last:
        first_ref = src_shot.last
    elif src_shot.first:
        first_ref = src_shot.first
    else:
        raise ProjectError(f"'{source_shot_id}' henüz üretilmedi ve başlangıç/bitiş karesi yok.")

    raw = json.loads((root / PROJECT_FILE).read_text(encoding="utf-8"))
    shots = list(raw.get("shots", []))
    existing = {s["id"] for s in shots}

    base_id = re.sub(r"[^A-Za-z0-9_\-]", "_", (new_shot_id or f"{source_shot_id}_ext1")).strip("_")[:56]
    if not base_id or not base_id[0].isalnum():
        base_id = f"ext_{source_shot_id}"[:56]
    cid = base_id
    n = 2
    while cid in existing:
        cid = f"{source_shot_id}_ext{n}"[:56]
        n += 1

    model_id = raw.get("model") if raw.get("model") in ADAPTERS else "ltx25"
    m = get_adapter(model_id).MANIFEST
    fps = int(raw.get("fps") or m["constraints"]["fps"])
    frames = adapter_base.snap_frames(m, max(1, round(float(duration_s) * fps) + 1))

    # Kaynak shot'ın optik/ışık profilini miras al ki iki klip arasında kesintisiz görsel süreklilik korunsun
    inherited_dir = dict(src_shot.director or {})
    if isinstance(director, dict):
        inherited_dir.update(director)
    norm_dir = director_mod.normalize_director(inherited_dir)

    cont = (continuation_prompt or "").strip()
    if not cont:
        cont = (
            "Seamless continuous continuation from the exact last frame: the camera glides forward smoothly "
            "keeping identical lighting, color palette, lens depth, and subject fidelity with natural fluid motion."
        )
    final_prompt = director_mod.apply_director_prompt(cont, norm_dir, kind="video") if norm_dir else cont

    new_rec: dict[str, Any] = {
        "id": cid,
        "name": f"{src_shot.name or src_shot.id} · Devam"[:64],
        "mode": "i2v",
        "first": first_ref,
        "length": frames,
        "chained_from": source_shot_id,
        "prompt": final_prompt,
        **({"director": norm_dir} if norm_dir else {}),
    }

    # Yeni devam shot'ını doğrudan kaynak shot'ın hemen sonrasına yerleştir
    insert_at = next((i + 1 for i, s in enumerate(shots) if s["id"] == source_shot_id), len(shots))
    shots.insert(insert_at, new_rec)
    raw["shots"] = shots
    Project.model_validate(raw)
    tmp = root / (PROJECT_FILE + ".tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(root / PROJECT_FILE)

    return {
        "shot_id": cid,
        "chained_from": source_shot_id,
        "first": first_ref,
        "extracted_endframe": extracted,
        "frames": frames,
        "seconds": round(frames / float(fps), 2),
    }


def _has_audio_stream(video: Path) -> bool:
    if not shutil.which("ffprobe"):
        return False
    cp = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(video)],
        capture_output=True, text=True, timeout=10,
    )
    return bool((cp.stdout or "").strip())


def stitch_chained_shots(
    project_dir: str | Path,
    shot_ids: list[str],
    *,
    output_name: str = "chained_master.mp4",
) -> dict[str, Any]:
    """Zincirdeki 2+ üretilmiş klibi yerel ffmpeg ile 0 CU kesintisiz tek uzun videoda birleştirir."""
    if len(shot_ids) < 2:
        raise ProjectError("Birleştirmek için en az 2 shot kimliği gerekli.")
    if not shutil.which("ffmpeg"):
        raise ProjectError("Klip birleştirme için yerel ffmpeg gerekli.")

    root = Path(project_dir)
    clips: list[Path] = []
    for sid in shot_ids:
        p = root / RENDER_DIR / f"{sid}.mp4"
        if not p.is_file():
            raise ProjectError(f"üretilmiş klip bulunamadı: {sid} ({p.name})")
        clips.append(p)

    clean_out = re.sub(r"[^A-Za-z0-9_.\-]", "_", output_name.strip()) or "chained_master.mp4"
    if not clean_out.lower().endswith(".mp4"):
        clean_out += ".mp4"
    out_rel = f"{RENDER_DIR}/{clean_out}"
    out_abs = root / out_rel
    out_abs.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_abs.with_suffix(".tmp.mp4")

    all_audio = all(_has_audio_stream(c) for c in clips)
    with tempfile.TemporaryDirectory(prefix="studio_chain_") as td:
        lst = Path(td) / "concat.txt"
        lst.write_text("\n".join(f"file '{c.resolve().as_posix()}'" for c in clips) + "\n", encoding="utf-8")
        cmd = [
            "ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-movflags", "+faststart",
        ]
        if all_audio:
            cmd += ["-c:a", "aac", "-b:a", "192k"]
        else:
            cmd += ["-an"]
        cmd.append(str(tmp))
        cp = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if cp.returncode != 0 or not tmp.is_file():
            raise ProjectError(f"Klip birleştirme hatası: {(cp.stderr or '').strip()[-240:]}")
    tmp.replace(out_abs)
    dur_s = 0.0
    if shutil.which("ffprobe"):
        try:
            cp_d = subprocess.run(
                [
                    "ffprobe", "-v", "error", "-show_entries", "format=duration",
                    "-of", "default=noprint_wrappers=1:nokey=1", str(out_abs),
                ],
                capture_output=True, text=True, timeout=15, check=True,
            )
            dur_s = round(float((cp_d.stdout or "0").strip()), 2)
        except Exception:
            dur_s = 0.0
    return {
        "path": out_rel,
        "shots": list(shot_ids),
        "clip_count": len(shot_ids),
        "duration_s": dur_s,
        "bytes": out_abs.stat().st_size,
        "has_audio": all_audio,
    }
