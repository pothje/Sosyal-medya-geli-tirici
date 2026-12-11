"""Degismez video uretim gecmisi (Reproducibility & Version History) ve ComfyUI graf disa aktarimi.

Her uretilen video klibi icin `05_outputs/renders/history/<shot_id>/<run_id>/` altinda:
  - `manifest.json`: model, profil, seed, prompt, girdi dosya SHA-256 ozetleri ve tam ComfyUI grafigi
  - `clip.mp4`: o uretimin degismez kopyasi (ayni diskte hardlink -> 0 ek alan, degilse kopya)
saklanir. Kullanici eski bir surumu tek tikla geri yukleyebilir veya ComfyUI grafigini indirebilir.
"""
from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import random
import re
import shutil
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Optional
from urllib.parse import urlsplit

from .bundle import make_plan
from . import photo as photo_mod
from .project import KEYFRAME_DIR, PROJECT_FILE, RENDER_DIR, Project, ProjectError, load_project

HISTORY_SUBDIR = "history"
PHOTO_HISTORY_SUBDIR = "photo_history"
MANIFEST_FILE = "manifest.json"
RUN_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,80}$")


def _file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(1 << 18):
            h.update(chunk)
    return h.hexdigest()


def _copy_immutable(src: Path, dst: Path) -> None:
    """Bagimsiz degismez kopya olusturur (hardlink kullanmaz: yerinde acilan ffmpeg arsive yazmasin)."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".copy_tmp")
    shutil.copy2(src, tmp)
    os.replace(tmp, dst)


def record_video_history(
    project_dir: Path,
    project: Project,
    shot_id: str,
    clip_path: Path,
    *,
    run_id: str,
    model: str,
    profile: str,
    digest: str,
    sha256: str,
    seconds: Optional[float] = None,
    gpu: Optional[str] = None,
    graph: Optional[dict] = None,
    inputs: Optional[dict[str, Path]] = None,
    label: str = "Üretim",
) -> Path:
    """Yeni uretilen ya da post-islenen bir klibin degismez surum kaydini olusturur."""
    safe_run = re.sub(r"[^A-Za-z0-9_\-]+", "_", run_id or str(int(time.time())))[:64]
    hdir = Path(project_dir) / RENDER_DIR / HISTORY_SUBDIR / shot_id / safe_run
    hdir.mkdir(parents=True, exist_ok=True)
    clip_dst = hdir / f"clip{clip_path.suffix or '.mp4'}"
    _copy_immutable(clip_path, clip_dst)

    shot_obj = next((s for s in project.shots if s.id == shot_id), None)
    input_hashes: dict[str, dict] = {}
    for k, p in sorted((inputs or {}).items()):
        if p.is_file():
            input_hashes[k] = {"file": p.name, "sha256": _file_sha256(p)}

    manifest = {
        "schema": 1,
        "run_id": safe_run,
        "shot_id": shot_id,
        "label": label,
        "model": model,
        "profile": profile,
        "digest": digest,
        "sha256": sha256,
        "bytes": clip_dst.stat().st_size,
        "seconds": seconds,
        "gpu": gpu,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "created_ts": time.time(),
        "clip_file": clip_dst.name,
        "shot_spec": shot_obj.model_dump(mode="json") if shot_obj else None,
        "input_hashes": input_hashes,
        "comfy_graph": graph,
    }
    mpath = hdir / MANIFEST_FILE
    tmp = mpath.with_suffix(".tmp")
    tmp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(mpath)
    return mpath


def list_shot_history(project_dir: Path, shot_id: str, url_fn=None) -> list[dict]:
    """Bir shot'in tum degismez uretim gecmisini yeniden eskiye listeler."""
    root = Path(project_dir) / RENDER_DIR / HISTORY_SUBDIR / shot_id
    if not root.is_dir():
        return []
    active_mp4 = Path(project_dir) / RENDER_DIR / f"{shot_id}.mp4"
    active_sha = _file_sha256(active_mp4) if active_mp4.is_file() else None

    rows: list[dict] = []
    for d in root.iterdir():
        mpath = d / MANIFEST_FILE
        if not d.is_dir() or not mpath.is_file():
            continue
        try:
            m = json.loads(mpath.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        clip_p = d / str(m.get("clip_file") or "clip.mp4")
        if not clip_p.is_file():
            continue
        spec = m.get("shot_spec") or {}
        rows.append({
            "run_id": m.get("run_id") or d.name,
            "label": m.get("label") or "Üretim",
            "note": str(m.get("note") or ""),
            "model": m.get("model"),
            "profile": m.get("profile"),
            "seed": spec.get("seed"),
            "preset": spec.get("preset"),
            "steps": spec.get("steps"),
            "sampler": spec.get("sampler"),
            "realism_people": spec.get("realism_people"),
            "upscale_2k": spec.get("upscale_2k"),
            "audio_lock": bool(spec.get("audio_lock")),
            "mode": spec.get("mode"),
            "prompt": (spec.get("prompt") or "")[:240],
            "full_prompt": str(spec.get("prompt") or ""),
            "bytes": clip_p.stat().st_size,
            "seconds": m.get("seconds"),
            "gpu": m.get("gpu"),
            "sha256": m.get("sha256"),
            "created_at": m.get("created_at"),
            "created_ts": float(m.get("created_ts") or clip_p.stat().st_mtime),
            "active": bool(active_sha and m.get("sha256") == active_sha),
            "has_graph": bool(m.get("comfy_graph")),
            "url": url_fn(clip_p) if url_fn else None,
        })
    rows.sort(key=lambda r: r["created_ts"], reverse=True)
    return rows


def restore_history_version(
    project_dir: Path,
    shot_id: str,
    run_id: str,
    restore_settings: bool = False,
) -> dict:
    """Arsivlenmis bir surumu aktif `<shot_id>.mp4` olarak geri yukler (istege bagli ayarlariyla)."""
    if not RUN_ID_RE.fullmatch(run_id or ""):
        raise ProjectError(f"gecersiz gecmis kimligi: {run_id!r}")
    hdir = Path(project_dir) / RENDER_DIR / HISTORY_SUBDIR / shot_id / run_id
    mpath = hdir / MANIFEST_FILE
    if not mpath.is_file():
        raise ProjectError(f"gecmis surum bulunamadi: {run_id}")
    m = json.loads(mpath.read_text(encoding="utf-8"))
    clip_p = hdir / str(m.get("clip_file") or "clip.mp4")
    if not clip_p.is_file():
        raise ProjectError(f"gecmis video dosyasi yok: {run_id}")

    dst = Path(project_dir) / RENDER_DIR / f"{shot_id}.mp4"
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".restore_tmp")
    shutil.copy2(clip_p, tmp)
    os.replace(tmp, dst)

    settings_restored = False
    if restore_settings and isinstance(m.get("shot_spec"), dict):
        pf = Path(project_dir) / PROJECT_FILE
        if pf.is_file():
            raw = json.loads(pf.read_text(encoding="utf-8"))
            shots = list(raw.get("shots") or [])
            for i, s in enumerate(shots):
                if isinstance(s, dict) and s.get("id") == shot_id:
                    shots[i] = m["shot_spec"]
                    settings_restored = True
                    break
            if settings_restored:
                raw["shots"] = shots
                ptmp = pf.with_suffix(".json.tmp")
                ptmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
                os.replace(ptmp, pf)

    return {"restored": True, "run_id": run_id, "settings_restored": settings_restored}


def export_shot_comfy_graph(project_dir: Path, shot_id: str) -> dict:
    """Shot'in calistirilabilir ComfyUI API JSON grafigini dondurur (yerel ComfyUI'de acmak icin)."""
    pdir = Path(project_dir)
    project = load_project(pdir)
    shot = next((s for s in project.shots if s.id == shot_id), None)
    if shot is None:
        raise ProjectError(f"shot bulunamadi: {shot_id}")
    try:
        plan = make_plan(pdir, project, only=[shot_id])
        pj = plan.jobs[0]
        return {
            "shot_id": shot_id,
            "model": plan.adapter_name,
            "profile": plan.profile,
            "digest": pj.digest,
            "inputs": {k: p.name for k, p in pj.inputs.items()},
            "graph": pj.graph,
        }
    except ProjectError:
        # Girdiler henuz diskte degilse gecmisteki son kayitli grafigi dondur
        hist_root = pdir / RENDER_DIR / HISTORY_SUBDIR / shot_id
        if hist_root.is_dir():
            cands = sorted(hist_root.glob(f"*/{MANIFEST_FILE}"), key=lambda x: x.stat().st_mtime, reverse=True)
            for c in cands:
                m = json.loads(c.read_text(encoding="utf-8"))
                if m.get("comfy_graph"):
                    return {
                        "shot_id": shot_id,
                        "model": m.get("model"),
                        "profile": m.get("profile"),
                        "digest": m.get("digest"),
                        "inputs": m.get("input_hashes") or {},
                        "graph": m["comfy_graph"],
                    }
        raise


def vary_history_seed(
    project_dir: Path,
    shot_id: str,
    run_id: str,
    new_seed: Optional[int] = None,
) -> dict:
    """Gecmisteki bir uretimin prompt/ayarlarini yeni bir seed ile shot'a uygular (A/B varyasyon icin)."""
    if not RUN_ID_RE.fullmatch(run_id or ""):
        raise ProjectError(f"gecersiz gecmis kimligi: {run_id!r}")
    pdir = Path(project_dir)
    mpath = pdir / RENDER_DIR / HISTORY_SUBDIR / shot_id / run_id / MANIFEST_FILE
    if not mpath.is_file():
        raise ProjectError(f"gecmis surum bulunamadi: {run_id}")
    m = json.loads(mpath.read_text(encoding="utf-8"))
    spec = dict(m.get("shot_spec") or {})
    if not spec:
        raise ProjectError(f"bu gecmis kaydinda shot ayarlari yok: {run_id}")
    old_seed = spec.get("seed")
    chosen_seed = int(new_seed) if new_seed is not None else random.randint(1000, 2**31 - 1)
    if old_seed is not None and chosen_seed == old_seed:
        chosen_seed = (chosen_seed + 137) % (2**31 - 1)
    spec["seed"] = chosen_seed
    spec["id"] = shot_id

    pf = pdir / PROJECT_FILE
    if not pf.is_file():
        raise ProjectError("project.json bulunamadi")
    raw = json.loads(pf.read_text(encoding="utf-8"))
    shots = list(raw.get("shots") or [])
    replaced = False
    for i, s in enumerate(shots):
        if isinstance(s, dict) and s.get("id") == shot_id:
            shots[i] = spec
            replaced = True
            break
    if not replaced:
        raise ProjectError(f"shot bulunamadi: {shot_id}")
    raw["shots"] = shots
    Project.model_validate(raw)
    tmp = pf.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, pf)
    return {"shot_id": shot_id, "run_id": run_id, "old_seed": old_seed, "new_seed": chosen_seed}


def _normalize_loopback_comfy(url: Optional[str]) -> str:
    raw = (url or "http://127.0.0.1:8188").strip().rstrip("/")
    sp = urlsplit(raw)
    if sp.scheme != "http" or sp.hostname not in ("127.0.0.1", "localhost"):
        raise ProjectError("yerel ComfyUI adresi yalniz 127.0.0.1 veya localhost olabilir")
    return f"http://{sp.hostname}:{sp.port or 8188}"


def ping_local_comfy(url: Optional[str] = None, timeout_s: float = 2.0) -> dict:
    """Yerel ComfyUI sunucusunun acik olup olmadigini denetler (yalniz loopback)."""
    base = _normalize_loopback_comfy(url)
    try:
        req = urllib.request.Request(f"{base}/system_stats", method="GET")
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        devs = data.get("devices") or []
        d0 = devs[0] if devs else {}
        sys_info = data.get("system") or {}
        vram = d0.get("vram_total")
        return {
            "online": True,
            "url": base,
            "comfyui_version": sys_info.get("comfyui_version"),
            "device": d0.get("name") or d0.get("type"),
            "vram_gb": round(float(vram) / (1024**3), 1) if vram else None,
        }
    except Exception as e:
        return {"online": False, "url": base, "error": str(e)}


def _upload_to_local_comfy(base: str, path: Path, timeout_s: float = 15.0) -> None:
    boundary = f"----StudioBoundary{uuid.uuid4().hex}"
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    head = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="image"; filename="{path.name}"\r\n'
        f"Content-Type: {mime}\r\n\r\n"
    ).encode("utf-8")
    tail = (
        f"\r\n--{boundary}\r\n"
        f'Content-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n'
        f"--{boundary}--\r\n"
    ).encode("utf-8")
    body = head + path.read_bytes() + tail
    req = urllib.request.Request(
        f"{base}/upload/image",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:
        resp.read()


def submit_shot_to_local_comfy(project_dir: Path, shot_id: str, url: Optional[str] = None) -> dict:
    """Shot girdilerini yerel ComfyUI'ye yukler ve API grafigini kuyruga alir."""
    base = _normalize_loopback_comfy(url)
    pdir = Path(project_dir)
    project = load_project(pdir)
    plan = make_plan(pdir, project, only=[shot_id])
    pj = plan.jobs[0]
    try:
        for p in pj.inputs.values():
            if p.is_file():
                _upload_to_local_comfy(base, p)
        payload = json.dumps({"prompt": pj.graph, "client_id": f"studio-{uuid.uuid4().hex[:8]}"}).encode("utf-8")
        req = urllib.request.Request(
            f"{base}/prompt",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15.0) as resp:
            out = json.loads(resp.read().decode("utf-8"))
        return {
            "submitted": True,
            "url": base,
            "prompt_id": out.get("prompt_id"),
            "number": out.get("number"),
            "uploaded_inputs": sorted(p.name for p in pj.inputs.values()),
        }
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:400]
        raise ProjectError(f"yerel ComfyUI istegi reddetti ({e.code}): {detail}") from None
    except Exception as e:
        raise ProjectError(f"yerel ComfyUI ({base}) ulasilamadi: {e}") from None


# ------------------------------------------------------------------ Fotograf degismez gecmisi & ComfyUI graf
def _photo_history_root(project_dir: Path, photo_id: str) -> Path:
    return Path(project_dir) / "05_outputs" / PHOTO_HISTORY_SUBDIR / photo_id


def record_photo_history(
    project_dir: Path,
    project: Project,
    photo_id: str,
    image_path: Path,
    *,
    run_id: str,
    model: str,
    profile: str,
    digest: str,
    sha256: str,
    seconds: Optional[float] = None,
    gpu: Optional[str] = None,
    graph: Optional[dict] = None,
    inputs: Optional[dict[str, Path]] = None,
    label: str = "Üretim",
) -> Path:
    """Yeni uretilen bir fotografin tum ayarlari, girdi ozetleri ve ComfyUI grafigiyle degismez surum kaydini olusturur."""
    safe_run = re.sub(r"[^A-Za-z0-9_\-]+", "_", run_id or str(int(time.time())))[:64]
    hdir = _photo_history_root(project_dir, photo_id) / safe_run
    hdir.mkdir(parents=True, exist_ok=True)
    img_dst = hdir / f"image{image_path.suffix or '.png'}"
    _copy_immutable(image_path, img_dst)

    photo_obj = next((p for p in project.photos if p.id == photo_id), None)
    input_hashes: dict[str, dict] = {}
    for k, p in sorted((inputs or {}).items()):
        if p.is_file():
            input_hashes[k] = {"file": p.name, "sha256": _file_sha256(p)}

    manifest = {
        "schema": 1,
        "kind": "photo",
        "run_id": safe_run,
        "photo_id": photo_id,
        "label": "Rötuş" if (photo_obj and photo_obj.retouch) else label,
        "model": model,
        "profile": profile,
        "digest": digest,
        "sha256": sha256,
        "bytes": img_dst.stat().st_size,
        "seconds": seconds,
        "gpu": gpu,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "created_ts": time.time(),
        "image_file": img_dst.name,
        "photo_spec": photo_obj.model_dump(mode="json") if photo_obj else None,
        "input_hashes": input_hashes,
        "comfy_graph": graph,
    }
    mpath = hdir / MANIFEST_FILE
    tmp = mpath.with_suffix(".tmp")
    tmp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(mpath)
    return mpath


def list_photo_history(project_dir: Path, photo_id: str, url_fn=None) -> list[dict]:
    """Bir fotografin tum degismez uretim gecmisini yeniden eskiye listeler."""
    root = _photo_history_root(project_dir, photo_id)
    if not root.is_dir():
        return []
    active_png = Path(project_dir) / KEYFRAME_DIR / f"{photo_id}.png"
    active_sha = _file_sha256(active_png) if active_png.is_file() else None

    rows: list[dict] = []
    for d in root.iterdir():
        mpath = d / MANIFEST_FILE
        if not d.is_dir() or not mpath.is_file():
            continue
        try:
            m = json.loads(mpath.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        img_p = d / str(m.get("image_file") or "image.png")
        if not img_p.is_file():
            continue
        spec = m.get("photo_spec") or {}
        rows.append({
            "run_id": m.get("run_id") or d.name,
            "label": m.get("label") or "Üretim",
            "note": str(m.get("note") or ""),
            "model": m.get("model"),
            "profile": m.get("profile"),
            "variant": spec.get("variant") or "distilled",
            "upsample_prompt": bool(spec.get("upsample_prompt")),
            "seed": spec.get("seed"),
            "megapixels": spec.get("megapixels"),
            "boxes": len(spec.get("boxes") or []),
            "refs": len(spec.get("refs") or []) + (1 if spec.get("layout") else 0),
            "prompt": (spec.get("prompt") or "")[:240],
            "full_prompt": str(spec.get("prompt") or ""),
            "bytes": img_p.stat().st_size,
            "seconds": m.get("seconds"),
            "gpu": m.get("gpu"),
            "sha256": m.get("sha256"),
            "created_at": m.get("created_at"),
            "created_ts": float(m.get("created_ts") or img_p.stat().st_mtime),
            "active": bool(active_sha and m.get("sha256") == active_sha),
            "has_graph": bool(m.get("comfy_graph")),
            "url": url_fn(img_p) if url_fn else None,
        })
    rows.sort(key=lambda r: r["created_ts"], reverse=True)
    return rows


def restore_photo_history_version(
    project_dir: Path,
    photo_id: str,
    run_id: str,
    restore_settings: bool = False,
) -> dict:
    """Arsivlenmis bir fotograf surumunu aktif `<photo_id>.png` olarak geri yukler (istege bagli ayarlariyla)."""
    if not RUN_ID_RE.fullmatch(run_id or ""):
        raise ProjectError(f"gecersiz gecmis kimligi: {run_id!r}")
    hdir = _photo_history_root(project_dir, photo_id) / run_id
    mpath = hdir / MANIFEST_FILE
    if not mpath.is_file():
        raise ProjectError(f"gecmis surum bulunamadi: {run_id}")
    m = json.loads(mpath.read_text(encoding="utf-8"))
    img_p = hdir / str(m.get("image_file") or "image.png")
    if not img_p.is_file():
        raise ProjectError(f"gecmis gorsel dosyasi yok: {run_id}")

    dst = Path(project_dir) / KEYFRAME_DIR / f"{photo_id}.png"
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".restore_tmp")
    shutil.copy2(img_p, tmp)
    os.replace(tmp, dst)

    settings_restored = False
    if restore_settings and isinstance(m.get("photo_spec"), dict):
        pf = Path(project_dir) / PROJECT_FILE
        if pf.is_file():
            raw = json.loads(pf.read_text(encoding="utf-8"))
            photos = list(raw.get("photos") or [])
            for i, ph in enumerate(photos):
                if isinstance(ph, dict) and ph.get("id") == photo_id:
                    photos[i] = m["photo_spec"]
                    settings_restored = True
                    break
            if settings_restored:
                raw["photos"] = photos
                ptmp = pf.with_suffix(".json.tmp")
                ptmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
                os.replace(ptmp, pf)

    return {"restored": True, "run_id": run_id, "settings_restored": settings_restored}


def export_photo_comfy_graph(project_dir: Path, photo_id: str, bucket: str = "40") -> dict:
    """Fotografin calistirilabilir ComfyUI API JSON grafigini dondurur."""
    pdir = Path(project_dir)
    project = load_project(pdir)
    ph = next((p for p in project.photos if p.id == photo_id), None)
    if ph is None:
        raise ProjectError(f"fotograf bulunamadi: {photo_id}")
    try:
        plan = photo_mod.make_plan(pdir, project, bucket=bucket, only=[photo_id])
        pj = next(j for j in plan.jobs if j.id == photo_id)
        return {
            "photo_id": photo_id,
            "model": plan.adapter_name,
            "profile": plan.profile,
            "digest": pj.digest,
            "inputs": {k: p.name for k, p in pj.inputs.items()},
            "graph": pj.graph,
        }
    except ProjectError:
        hist_root = _photo_history_root(pdir, photo_id)
        if hist_root.is_dir():
            cands = sorted(hist_root.glob(f"*/{MANIFEST_FILE}"), key=lambda x: x.stat().st_mtime, reverse=True)
            for c in cands:
                m = json.loads(c.read_text(encoding="utf-8"))
                if m.get("comfy_graph"):
                    return {
                        "photo_id": photo_id,
                        "model": m.get("model"),
                        "profile": m.get("profile"),
                        "digest": m.get("digest"),
                        "inputs": m.get("input_hashes") or {},
                        "graph": m["comfy_graph"],
                    }
        raise


# ------------------------------------------------------------------ Surum notu & silme (video / fotograf)
def _write_manifest_atomic(mpath: Path, data: dict) -> None:
    tmp = mpath.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, mpath)


def update_shot_history_note(project_dir: Path, shot_id: str, run_id: str, note: str) -> dict:
    if not RUN_ID_RE.fullmatch(run_id or ""):
        raise ProjectError(f"gecersiz gecmis kimligi: {run_id!r}")
    mpath = Path(project_dir) / RENDER_DIR / HISTORY_SUBDIR / shot_id / run_id / MANIFEST_FILE
    if not mpath.is_file():
        raise ProjectError(f"gecmis surum bulunamadi: {run_id}")
    m = json.loads(mpath.read_text(encoding="utf-8"))
    clean_note = str(note or "").strip()[:240]
    m["note"] = clean_note
    _write_manifest_atomic(mpath, m)
    return {"updated": True, "run_id": run_id, "note": clean_note}


def delete_shot_history_version(project_dir: Path, shot_id: str, run_id: str) -> dict:
    if not RUN_ID_RE.fullmatch(run_id or ""):
        raise ProjectError(f"gecersiz gecmis kimligi: {run_id!r}")
    hdir = Path(project_dir) / RENDER_DIR / HISTORY_SUBDIR / shot_id / run_id
    if not hdir.is_dir():
        raise ProjectError(f"gecmis surum bulunamadi: {run_id}")
    shutil.rmtree(hdir)
    return {"deleted": True, "shot_id": shot_id, "run_id": run_id}


def update_photo_history_note(project_dir: Path, photo_id: str, run_id: str, note: str) -> dict:
    if not RUN_ID_RE.fullmatch(run_id or ""):
        raise ProjectError(f"gecersiz gecmis kimligi: {run_id!r}")
    mpath = _photo_history_root(project_dir, photo_id) / run_id / MANIFEST_FILE
    if not mpath.is_file():
        raise ProjectError(f"gecmis surum bulunamadi: {run_id}")
    m = json.loads(mpath.read_text(encoding="utf-8"))
    clean_note = str(note or "").strip()[:240]
    m["note"] = clean_note
    _write_manifest_atomic(mpath, m)
    return {"updated": True, "run_id": run_id, "note": clean_note}


def delete_photo_history_version(project_dir: Path, photo_id: str, run_id: str) -> dict:
    if not RUN_ID_RE.fullmatch(run_id or ""):
        raise ProjectError(f"gecersiz gecmis kimligi: {run_id!r}")
    hdir = _photo_history_root(project_dir, photo_id) / run_id
    if not hdir.is_dir():
        raise ProjectError(f"gecmis surum bulunamadi: {run_id}")
    shutil.rmtree(hdir)
    return {"deleted": True, "photo_id": photo_id, "run_id": run_id}


# ------------------------------------------------------------------ Proje duzeyi degisiklik gecmisi (Timeline, Restore & Fork)
PROJECT_BACKUPS_REL = Path("05_outputs/logs/project_backups")
REV_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-\.]{0,96}$")


def _summarize_project_diff(prev: Optional[dict], curr: dict) -> list[str]:
    """Iki project.json surumu arasindaki insan-okunabilir Turkce fark ozetleri."""
    if not prev:
        sc = len(curr.get("shots") or [])
        pc = len(curr.get("photos") or [])
        return [f"İlk kayıt ({curr.get('model') or '?'}, {sc} sahne, {pc} fotoğraf)"]

    diffs: list[str] = []
    if prev.get("model") != curr.get("model"):
        diffs.append(f"Model: {prev.get('model')} → {curr.get('model')}")
    if (prev.get("width"), prev.get("height")) != (curr.get("width"), curr.get("height")):
        diffs.append(f"Boyut: {prev.get('width')}×{prev.get('height')} → {curr.get('width')}×{curr.get('height')}")

    p_comps = set(prev.get("components") or [])
    c_comps = set(curr.get("components") or [])
    for added in sorted(c_comps - p_comps):
        diffs.append(f"+{added}")
    for removed in sorted(p_comps - c_comps):
        diffs.append(f"-{removed}")

    p_def = prev.get("defaults") or {}
    c_def = curr.get("defaults") or {}
    if p_def.get("preset") != c_def.get("preset") or p_def.get("steps") != c_def.get("steps"):
        diffs.append(f"Varsayılan: {p_def.get('preset') or 'full'} ({p_def.get('steps') or 20}) → {c_def.get('preset') or 'full'} ({c_def.get('steps') or 20})")

    p_shots = {s.get("id"): s for s in (prev.get("shots") or []) if isinstance(s, dict) and s.get("id")}
    c_shots = {s.get("id"): s for s in (curr.get("shots") or []) if isinstance(s, dict) and s.get("id")}
    for sid in c_shots:
        if sid not in p_shots:
            diffs.append(f"Yeni sahne: {sid}")
    for sid in p_shots:
        if sid not in c_shots:
            diffs.append(f"Sahne silindi: {sid}")
    for sid, cs in c_shots.items():
        ps = p_shots.get(sid)
        if not ps:
            continue
        sub: list[str] = []
        if ps.get("preset") != cs.get("preset") or ps.get("steps") != cs.get("steps"):
            sub.append(f"{ps.get('preset') or 'varsayılan'}({ps.get('steps') or '-'})→{cs.get('preset') or 'varsayılan'}({cs.get('steps') or '-'})")
        if ps.get("realism_people") != cs.get("realism_people"):
            sub.append("Yüz Pro " + ("açık" if cs.get("realism_people") else "kapalı"))
        if ps.get("upscale_2k") != cs.get("upscale_2k"):
            sub.append("2K " + ("açık" if cs.get("upscale_2k") else "kapalı"))
        if bool(ps.get("audio_lock")) != bool(cs.get("audio_lock")) or ps.get("audio") != cs.get("audio"):
            sub.append("Ses güncellendi")
        if (ps.get("prompt") or "") != (cs.get("prompt") or ""):
            sub.append("Prompt değişti")
        if ps.get("seed") != cs.get("seed"):
            sub.append(f"Seed→{cs.get('seed')}")
        if sub:
            diffs.append(f"{sid}: {', '.join(sub)}")

    p_photos = {ph.get("id"): ph for ph in (prev.get("photos") or []) if isinstance(ph, dict) and ph.get("id")}
    c_photos = {ph.get("id"): ph for ph in (curr.get("photos") or []) if isinstance(ph, dict) and ph.get("id")}
    for pid in c_photos:
        if pid not in p_photos:
            diffs.append(f"Yeni fotoğraf: {pid}")
    for pid in p_photos:
        if pid not in c_photos:
            diffs.append(f"Fotoğraf silindi: {pid}")
    for pid, cp in c_photos.items():
        pp = p_photos.get(pid)
        if pp and (pp.get("prompt") or "") != (cp.get("prompt") or ""):
            diffs.append(f"{pid}: Prompt değişti")

    if not diffs:
        diffs.append("Küçük düzenleme / yeniden kayıt")
    return diffs[:8]


def _backup_timestamp_iso(path: Path) -> tuple[str, float]:
    ts = path.stat().st_mtime
    m = re.search(r"project_(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})", path.name)
    if m:
        iso = f"{m.group(1)}-{m.group(2)}-{m.group(3)}T{m.group(4)}:{m.group(5)}:{m.group(6)}"
    else:
        iso = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(ts))
    return iso, ts


def list_project_history(project_dir: Path, limit: int = 40) -> list[dict]:
    """Projenin tum project.json kayit yedeklerini kronolojik fark ozetleriyle (yeniden eskiye) dondurur."""
    pdir = Path(project_dir)
    bdir = pdir / PROJECT_BACKUPS_REL
    entries: list[tuple[str, Optional[Path], dict, str, float]] = []

    if bdir.is_dir():
        for fp in sorted(bdir.glob("project_*.json"), key=lambda x: (x.name, x.stat().st_mtime)):
            try:
                raw = json.loads(fp.read_text(encoding="utf-8"))
                if not isinstance(raw, dict):
                    continue
            except (OSError, json.JSONDecodeError):
                continue
            iso, ts = _backup_timestamp_iso(fp)
            entries.append((fp.stem, fp, raw, iso, ts))

    cur_pf = pdir / PROJECT_FILE
    if cur_pf.is_file():
        try:
            cur_raw = json.loads(cur_pf.read_text(encoding="utf-8"))
            if isinstance(cur_raw, dict):
                ts = cur_pf.stat().st_mtime
                iso = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(ts))
                entries.append(("current", cur_pf, cur_raw, iso, ts))
        except (OSError, json.JSONDecodeError):
            pass

    # Kronolojik fark ozetlerini hesapla (eskiden yeniye)
    rows: list[dict] = []
    prev_raw: Optional[dict] = None
    for idx, (rev_id, fp, raw, iso, ts) in enumerate(entries, 1):
        diffs = _summarize_project_diff(prev_raw, raw)
        rows.append({
            "rev_id": rev_id,
            "version": idx,
            "current": rev_id == "current",
            "created_at": iso,
            "created_ts": ts,
            "model": raw.get("model"),
            "shot_count": len(raw.get("shots") or []),
            "photo_count": len(raw.get("photos") or []),
            "components": list(raw.get("components") or []),
            "diffs": diffs,
            "bytes": fp.stat().st_size if fp and fp.is_file() else 0,
        })
        prev_raw = raw

    rows.reverse()  # En yeni ustte
    return rows[:limit]


def _read_revision_raw(project_dir: Path, rev_id: str) -> dict:
    pdir = Path(project_dir)
    if rev_id == "current":
        target = pdir / PROJECT_FILE
    else:
        if not REV_ID_RE.fullmatch(rev_id or ""):
            raise ProjectError(f"gecersiz revizyon kimligi: {rev_id!r}")
        fname = rev_id if rev_id.endswith(".json") else f"{rev_id}.json"
        target = pdir / PROJECT_BACKUPS_REL / fname
    if not target.is_file():
        raise ProjectError(f"proje gecmis kaydi bulunamadi: {rev_id}")
    raw = json.loads(target.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ProjectError("bozuk proje gecmis kaydi")
    return raw


def restore_project_revision(project_dir: Path, rev_id: str) -> dict:
    """Eski bir project.json revizyonunu guvenle (mevcut hali yedekleyerek) geri yukler."""
    pdir = Path(project_dir)
    raw = _read_revision_raw(pdir, rev_id)
    raw["project"] = pdir.name
    Project.model_validate(raw)

    cur_pf = pdir / PROJECT_FILE
    bdir = pdir / PROJECT_BACKUPS_REL
    bdir.mkdir(parents=True, exist_ok=True)
    if cur_pf.is_file():
        stamp = f"{time.strftime('%Y%m%d-%H%M%S')}_{uuid.uuid4().hex[:4]}"
        shutil.copy2(cur_pf, bdir / f"project_{stamp}.json")

    tmp = cur_pf.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, cur_pf)
    return {"restored": True, "rev_id": rev_id, "project": pdir.name}


def fork_project_revision(ws_root: Path, project_name: str, rev_id: str, new_name: str) -> dict:
    """Secilen proje revizyonundan yeni bir proje klasoru dallandirir (04_assets kopyalanir)."""
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_\-]{0,63}", new_name or ""):
        raise ProjectError("yeni proje adi harf/rakam ile baslamali; yalniz harf, rakam, '-' ve '_' icerebilir")
    src_dir = Path(ws_root) / project_name
    dst_dir = Path(ws_root) / new_name
    if not src_dir.is_dir():
        raise ProjectError(f"kaynak proje bulunamadi: {project_name}")
    if dst_dir.exists():
        raise ProjectError(f"bu adda bir proje zaten var: {new_name}")

    raw = _read_revision_raw(src_dir, rev_id)
    raw["project"] = new_name
    Project.model_validate(raw)

    dst_dir.mkdir(parents=True, exist_ok=True)
    src_assets = src_dir / "04_assets"
    if src_assets.is_dir():
        shutil.copytree(src_assets, dst_dir / "04_assets", dirs_exist_ok=True)
    (dst_dir / "05_outputs").mkdir(parents=True, exist_ok=True)
    (dst_dir / PROJECT_FILE).write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"forked": True, "source": project_name, "rev_id": rev_id, "name": new_name}
