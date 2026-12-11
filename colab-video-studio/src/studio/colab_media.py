"""Colab Medya Islemcisi: QC, Kategori B video kompozitleme, post-produksiyon ve FFmpeg kurguyu
yerel bilgisayarda degil, %100 Google Colab uzerinde calistirir.

Kullanicinin PC'si yalniz ince kumanda ve kalici dosya deposu olarak kalir; agir video/gorsel
kodlama, kare-kare kompozitleme, upscale/deflicker ve coklu-oran kurgu tamamen Colab VM'inde yapilir.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import tarfile
import tempfile
import time
from importlib import resources
from pathlib import Path
from typing import Callable, Optional

from . import edit as edit_mod
from . import estimate as estimate_mod
from . import history as history_mod
from . import qc_check as qc_mod
from .colab import CliDriver, ColabError
from .media import file_sha256
from .orchestrator import (
    BUNDLE_CHUNK_BYTES,
    KEEPER,
    RunError,
    _sleep_interruptible,
    compute_session_cu,
    driver_error,
    open_session,
    register_open_session,
    session_name,
    unregister_open_session,
)
from .project import DELIVER_DIR, LOG_DIR, RENDER_DIR, Project, ProjectError, load_project

REMOTE_ROOT = "content/studio_media"
REMOTE_BUNDLE = "content/studio_media.tgz"
VM_FILES = ("media_worker.py", "telemetry.py")
DEADMAN_S = 1800

LAUNCHER = '''\
import glob, os, shutil, subprocess, sys, tarfile
root = "/content/studio_media"
os.makedirs(root, exist_ok=True)
lock = os.path.join(root, "run.lock")
if os.path.exists(lock):
    print("STUDIO_MEDIA_STARTED (zaten calisiyor)", flush=True)
else:
    with open(lock, "w") as f:
        f.write(str(os.getpid()))
    parts = sorted(glob.glob("/content/studio_media.tgz.part*"))
    if parts:
        with open("/content/studio_media.tgz", "wb") as out:
            for p in parts:
                with open(p, "rb") as src:
                    shutil.copyfileobj(src, out, 1 << 20)
                os.remove(p)
    with tarfile.open("/content/studio_media.tgz") as t:
        t.extractall(root, filter="data")
    log = open(os.path.join(root, "media.log"), "w")
    subprocess.Popen([sys.executable, "-u", root + "/media_worker.py", root], stdout=log,
                     stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
    print("STUDIO_MEDIA_STARTED", flush=True)
'''


def upload_tgz_chunked(
    driver: CliDriver,
    name: str,
    bundle: Path,
    remote_bundle: str,
    say: Callable[[str], None],
    emit: Callable[[str, str], None],
    should_stop: Optional[Callable[[], bool]] = None,
    chunk_bytes: Optional[int] = None,
) -> None:
    """Tarball'i Colab proxy limitine takilmadan 18 MiB parcalar halinde VM'e yukler."""
    limit = BUNDLE_CHUNK_BYTES if chunk_bytes is None else chunk_bytes
    size = bundle.stat().st_size
    if size <= limit:
        emit("upload", f"Veriler Colab'a gönderiliyor ({size / 1e6:.1f} MB)")
        driver.upload(name, bundle, remote_bundle)
        return
    n_parts = (size + limit - 1) // limit
    say(f"buyuk paket ({size / 1e6:.1f} MB) {n_parts} parca halinde Colab'a gonderiliyor...")
    with tempfile.TemporaryDirectory(prefix="studio_parts_") as td:
        with open(bundle, "rb") as src:
            for i in range(n_parts):
                if should_stop and should_stop():
                    raise RunError("kullanici iptal etti")
                part = Path(td) / f"part_{i:03d}"
                data = src.read(limit)
                part.write_bytes(data)
                emit("upload", f"Colab'a gönderiliyor (parça {i + 1}/{n_parts} · {size / 1e6:.1f} MB)")
                driver.upload(name, part, f"{remote_bundle}.part{i:03d}")
                part.unlink(missing_ok=True)


def _resolve_proj_media(pdir: Path, rel: str, label: str) -> Path:
    if not rel:
        raise ProjectError(f"{label} yolu gerekli")
    base = pdir.resolve()
    cands = [base / rel] + [
        base / d / rel
        for d in ("05_outputs/blender", "04_assets/blender_graybox", "04_assets/keyframes", DELIVER_DIR, "04_assets/references")
    ]
    for c in cands:
        res = c.resolve()
        if base in res.parents and res.is_file():
            return res
    raise ProjectError(f"{label} bulunamadi: {rel}")


def _write_media_bundle(job: dict, files: dict[str, Path], dest: Path) -> Path:
    from . import optimizer as optimizer_mod, settings as settings_mod
    payload = dict(job)
    if "optimization" not in payload:
        payload["optimization"] = optimizer_mod.normalize_optimization(settings_mod.load().get("optimization"))
    with tempfile.TemporaryDirectory(prefix="studio_mb_") as td:
        jf = Path(td) / "job.json"
        jf.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
        with tarfile.open(dest, "w:gz") as t:
            t.add(jf, "job.json")
            for fname in VM_FILES:
                with resources.as_file(resources.files("studio").joinpath(f"remote/{fname}")) as script:
                    t.add(script, fname)
            for arc, path in sorted(files.items()):
                t.add(path, arc)
    return dest


def has_auto_post_stages(project: Project) -> bool:
    """Projede video uretimi sonrasinda otomatik calisacak Colab son-islem / kurgu tanimli mi?"""
    if project.auto_qc:
        return True
    if project.post and project.post.active():
        return True
    if project.edit and project.edit.enabled:
        return True
    return any(s.composite is not None or (s.post is not None and s.post.active()) for s in project.shots)


def _prepare_batch_task(pdir: Path, project: Project, brand: Optional[dict] = None) -> tuple[dict, dict[str, Path], dict]:
    """Projenin tum otomatik son-islem adimlarini (composite + qc + post + edit) tek T4 paketinde birlestirir."""
    files: dict[str, Path] = {}

    def add_file(path: Path, prefix: str) -> str:
        arc = f"inputs/{prefix}_{file_sha256(path)[:10]}{path.suffix.lower()}"
        files[arc] = path
        return arc

    shot_steps: list[dict] = []
    ready_clips_map: dict[str, Path] = {}
    for s in project.shots:
        mp4 = pdir / RENDER_DIR / f"{s.id}.mp4"
        raw_bak = mp4.with_name(f"{s.id}__raw.mp4")
        # Eger kompozit yapilacaksa her zaman ham AI klibi (__raw.mp4) kaynak alinir (cift kilit onlenir)
        src_clip = (raw_bak if (s.composite and raw_bak.is_file()) else mp4)
        if not src_clip.is_file():
            continue
        ready_clips_map[s.id] = mp4
        clip_arc = add_file(src_clip, f"clip_{s.id}")

        step: dict = {"shot_id": s.id, "clip": clip_arc}
        has_work = False

        if s.composite is not None:
            c = s.composite
            b_p = _resolve_proj_media(pdir, c.beauty, f"{s.id} beauty kaynagi")
            m_p = _resolve_proj_media(pdir, c.mask, f"{s.id} maske kaynagi")
            comp_cfg: dict = {
                "beauty": add_file(b_p, f"b_{s.id}"),
                "mask": add_file(m_p, f"m_{s.id}"),
                "shadow_strength": c.shadow_strength,
                "grain": c.grain,
                "temporal_smooth": c.temporal_smooth,
                "relight": c.relight,
            }
            if c.shadow:
                sh_p = _resolve_proj_media(pdir, c.shadow, f"{s.id} golge kaynagi")
                comp_cfg["shadow"] = add_file(sh_p, f"sh_{s.id}")
            if c.occluder_mask:
                oc_p = _resolve_proj_media(pdir, c.occluder_mask, f"{s.id} tikanma maskesi")
                comp_cfg["occluder_mask"] = add_file(oc_p, f"occ_{s.id}")
            step["composite"] = comp_cfg
            has_work = True
        elif project.auto_qc:
            ref_src = s.first or s.ref
            if ref_src:
                try:
                    b_p = _resolve_proj_media(pdir, ref_src, f"{s.id} QC referansi")
                    q_cfg: dict = {"beauty": add_file(b_p, f"qcb_{s.id}"), "samples": 7}
                    if s.mask:
                        try:
                            m_p = _resolve_proj_media(pdir, s.mask, f"{s.id} QC maskesi")
                            q_cfg["mask"] = add_file(m_p, f"qcm_{s.id}")
                        except ProjectError:
                            pass
                    step["qc"] = q_cfg
                    has_work = True
                except ProjectError:
                    pass

        eff_post = s.post if (s.post and s.post.active()) else (project.post if (project.post and project.post.active()) else None)
        if eff_post is not None:
            step["post"] = {
                "deflicker": eff_post.deflicker,
                "upscale": eff_post.upscale,
                "upscaler": getattr(eff_post, "upscaler", "lanczos"),
                "seedvr2_model": getattr(eff_post, "seedvr2_model", "3b_fp8"),
                "seedvr2_batch": getattr(eff_post, "seedvr2_batch", 5),
                "target_fps": eff_post.target_fps,
                "color_grade": eff_post.color_grade,
                "sharpen": eff_post.sharpen,
            }
            has_work = True

        if has_work:
            shot_steps.append(step)

    edit_spec = None
    if project.edit and project.edit.enabled and ready_clips_map:
        if project.edit.voiceover or project.edit.captions or project.edit.targets:
            raise ProjectError(
                "Seslendirme, altyazı veya Etsy/Sosyal hedefli kurgu yalnızca yerelde (0 CU) çalışır — "
                "Teslim Merkezi > Video Kurgu sekmesini kullanın."
            )
        opts = edit_mod.normalize_options(project.edit.model_dump(exclude={"enabled"}))
        clip_entries = []
        missing = []
        for s in project.shots:
            if s.id in ready_clips_map:
                arc = add_file(ready_clips_map[s.id], f"clip_{s.id}")
                clip_entries.append({"file": arc, "label": s.id})
            else:
                missing.append(s.id)
        if clip_entries:
            music = edit_mod.find_music(pdir, opts.get("music"))
            b = {**edit_mod.BRAND_DEFAULTS, **(brand or {})}
            logo_p = Path(str(b["logo"])) if b.get("logo") and Path(str(b["logo"])).is_file() else None
            edit_spec = {
                "project_name": project.project,
                "width": project.width,
                "height": project.height,
                "fps": project.fps,
                "options": opts,
                "brand": {k: b.get(k) for k in ("name", "tagline", "cta", "color", "background")},
                "clips": clip_entries,
                "missing": missing,
            }
            if music is not None:
                edit_spec["music"] = add_file(music, "music")
            if logo_p is not None:
                edit_spec["logo"] = add_file(logo_p, "logo")

    if not shot_steps and not edit_spec:
        raise ProjectError("otomatik son-islem / kurgu icin hazir video klibi bulunamadi")

    job = {
        "id": f"auto_{project.project}",
        "task": "batch",
        "label": f"Otomatik Son İşlem & Kurgu · {project.project}",
        "deadman_s": DEADMAN_S,
        "shots": shot_steps,
        "edit": edit_spec,
    }
    meta = {"task": "batch", "project": project, "out_dir": pdir / edit_mod.FINAL_DIR}
    return job, files, meta


def _prepare_task(project_dir: Path, params: dict, brand: Optional[dict] = None) -> tuple[dict, dict[str, Path], dict]:
    """Yerelde yalniz girdi yollarini dogrular ve Colab'a gidecek paket tanimini kurar (0 islem)."""
    pdir = Path(project_dir).resolve()
    project = load_project(pdir)
    task = str(params.get("task") or "").strip()
    if task == "batch":
        return _prepare_batch_task(pdir, project, brand=brand)
    files: dict[str, Path] = {}
    meta: dict = {"task": task, "project": project}

    if task == "qc":
        sid = str(params.get("shot_id") or "").strip()
        clip = pdir / RENDER_DIR / f"{sid}.mp4"
        if not clip.is_file():
            raise ProjectError(f"video ciktisi yok: {sid}.mp4")
        beauty = _resolve_proj_media(pdir, str(params.get("beauty") or ""), "Blender beauty kaynagi")
        mask_rel = str(params.get("mask") or "").strip()
        mask = _resolve_proj_media(pdir, mask_rel, "Blender maske kaynagi") if mask_rel else None
        files[f"inputs/clip{clip.suffix.lower()}"] = clip
        files[f"inputs/beauty{beauty.suffix.lower()}"] = beauty
        job = {
            "id": f"qc_{sid}",
            "task": "qc",
            "label": f"QC · {sid}",
            "deadman_s": DEADMAN_S,
            "clip": f"inputs/clip{clip.suffix.lower()}",
            "beauty": f"inputs/beauty{beauty.suffix.lower()}",
            "samples": max(1, min(15, int(params.get("samples") or 7))),
        }
        if mask is not None:
            files[f"inputs/mask{mask.suffix.lower()}"] = mask
            job["mask"] = f"inputs/mask{mask.suffix.lower()}"
        meta.update(shot_id=sid, clip=clip)
        return job, files, meta

    if task == "composite":
        sid = str(params.get("shot_id") or "").strip()
        mp4 = pdir / RENDER_DIR / f"{sid}.mp4"
        raw_bak = mp4.with_name(f"{sid}__raw.mp4")
        src_clip = raw_bak if raw_bak.is_file() else mp4
        if not src_clip.is_file():
            raise ProjectError(f"video ciktisi yok: {sid}.mp4")
        beauty = _resolve_proj_media(pdir, str(params.get("beauty") or ""), "Blender beauty kaynagi")
        mask = _resolve_proj_media(pdir, str(params.get("mask") or ""), "Blender maske kaynagi")
        shadow_rel = str(params.get("shadow") or "").strip()
        shadow = _resolve_proj_media(pdir, shadow_rel, "Blender golge kaynagi") if shadow_rel else None
        occ_rel = str(params.get("occluder_mask") or "").strip()
        occluder = _resolve_proj_media(pdir, occ_rel, "SAM2 tikanma maskesi") if occ_rel else None
        files["inputs/clip.mp4"] = src_clip
        files[f"inputs/beauty{beauty.suffix.lower()}"] = beauty
        files[f"inputs/mask{mask.suffix.lower()}"] = mask
        job = {
            "id": f"composite_{sid}",
            "task": "composite",
            "label": f"Kategori B Kilit · {sid}",
            "deadman_s": DEADMAN_S,
            "clip": "inputs/clip.mp4",
            "beauty": f"inputs/beauty{beauty.suffix.lower()}",
            "mask": f"inputs/mask{mask.suffix.lower()}",
            "shadow_strength": float(params.get("shadow_strength", 0.65)),
            "grain": float(params.get("grain", 0.35)),
            "temporal_smooth": float(params.get("temporal_smooth", 0.72)),
            "relight": bool(params.get("relight", True)),
        }
        if shadow is not None:
            files[f"inputs/shadow{shadow.suffix.lower()}"] = shadow
            job["shadow"] = f"inputs/shadow{shadow.suffix.lower()}"
        if occluder is not None:
            files[f"inputs/occluder{occluder.suffix.lower()}"] = occluder
            job["occluder_mask"] = f"inputs/occluder{occluder.suffix.lower()}"
        meta.update(shot_id=sid, mp4=mp4, raw_bak=raw_bak, src_clip=src_clip)
        return job, files, meta

    if task == "post":
        sid = str(params.get("shot_id") or "").strip()
        mp4 = pdir / RENDER_DIR / f"{sid}.mp4"
        if not mp4.is_file():
            raise ProjectError(f"video ciktisi yok: {sid}.mp4")
        deflicker = bool(params.get("deflicker"))
        upscale = float(params.get("upscale") or 1.0)
        upscaler = str(params.get("upscaler") or "lanczos").strip().lower()
        if upscaler not in ("lanczos", "seedvr2"):
            upscaler = "lanczos"
        seedvr2_model = str(params.get("seedvr2_model") or "3b_fp8")
        if seedvr2_model not in ("3b_fp8", "7b_fp8"):
            seedvr2_model = "3b_fp8"
        seedvr2_batch = max(1, min(21, int(params.get("seedvr2_batch") or 5)))
        target_fps = int(params["target_fps"]) if params.get("target_fps") else None
        color_grade = str(params.get("color_grade") or "none")
        sharpen = float(params.get("sharpen") or 0.0)
        if not (deflicker or upscale > 1.01 or target_fps or color_grade != "none" or sharpen > 0.01):
            raise ProjectError("en az bir post-produksiyon filtresi secilmelidir")
        files["inputs/clip.mp4"] = mp4
        job = {
            "id": f"post_{sid}",
            "task": "post",
            "label": f"{'SeedVR2 4K · ' if upscaler == 'seedvr2' and upscale > 1.01 else 'Post-Prodüksiyon · '}{sid}",
            "deadman_s": DEADMAN_S,
            "clip": "inputs/clip.mp4",
            "deflicker": deflicker,
            "upscale": upscale,
            "upscaler": upscaler,
            "seedvr2_model": seedvr2_model,
            "seedvr2_batch": seedvr2_batch,
            "target_fps": target_fps,
            "color_grade": color_grade,
            "sharpen": sharpen,
        }
        meta.update(shot_id=sid, mp4=mp4)
        return job, files, meta

    if task == "edit":
        raw_eo = params.get("edit_options") or params.get("options") or {}
        if isinstance(raw_eo, dict) and any(raw_eo.get(k) for k in ("voiceover", "captions", "targets")):
            raise ProjectError(
                "Seslendirme, altyazı veya Etsy/Sosyal hedefli kurgu yalnızca yerelde (0 CU) çalıştırılabilir."
            )
        opts = edit_mod.normalize_options(raw_eo)
        clip_paths, missing = edit_mod.ready_clips(pdir, project)
        if not clip_paths:
            raise ProjectError("kurgulanacak klip yok: once shot'lari uret")
        clip_entries = []
        for idx, cp in enumerate(clip_paths):
            arc = f"inputs/clips/{idx:02d}_{cp.name}"
            files[arc] = cp
            clip_entries.append({"file": arc, "label": cp.stem})
        music = edit_mod.find_music(pdir, opts.get("music"))
        b = {**edit_mod.BRAND_DEFAULTS, **(brand or {})}
        logo_p = Path(str(b["logo"])) if b.get("logo") and Path(str(b["logo"])).is_file() else None
        job = {
            "id": f"edit_{project.project}",
            "task": "edit",
            "label": f"Kurgu · {project.project}",
            "deadman_s": DEADMAN_S,
            "project_name": project.project,
            "width": project.width,
            "height": project.height,
            "fps": project.fps,
            "options": opts,
            "brand": {k: b.get(k) for k in ("name", "tagline", "cta", "color", "background")},
            "clips": clip_entries,
            "missing": missing,
        }
        if music is not None:
            arc_m = f"inputs/music{music.suffix.lower()}"
            files[arc_m] = music
            job["music"] = arc_m
        if logo_p is not None:
            arc_l = f"inputs/logo{logo_p.suffix.lower()}"
            files[arc_l] = logo_p
            job["logo"] = arc_l
        meta.update(out_dir=pdir / edit_mod.FINAL_DIR)
        return job, files, meta

    if task == "sam2_track":
        video_ref = str(params.get("video") or "").strip()
        shot_id = str(params.get("shot_id") or "").strip()
        if not video_ref and shot_id:
            video_ref = f"{RENDER_DIR}/{shot_id}.mp4"
        if not video_ref:
            raise ProjectError("SAM 2 video takibi için 'video' veya 'shot_id' gerekli")
        src_p = _resolve_proj_media(pdir, video_ref, "kaynak video")
        points = list(params.get("points") or [])
        if not points:
            raise ProjectError("SAM 2 video takibi için en az 1 pozitif (+) tıklama noktası gerekli")
        out_name = str(params.get("output_name") or f"{shot_id or src_p.stem}_sam2_mask.mp4")
        if not out_name.lower().endswith(".mp4"):
            out_name += ".mp4"
        files["inputs/video.mp4"] = src_p
        job = {
            "id": f"sam2_{shot_id or src_p.stem}",
            "task": "sam2_track",
            "label": f"SAM 2 Maske Takibi · {shot_id or src_p.stem}",
            "deadman_s": DEADMAN_S,
            "video": "inputs/video.mp4",
            "points": points,
            "frame_idx": int(params.get("frame_idx") or 0),
            "model_id": str(params.get("model_id") or "facebook/sam2.1-hiera-small"),
        }
        meta.update(shot_id=shot_id, output_name=out_name, attach_to_shot=bool(params.get("attach_to_shot", True)))
        return job, files, meta

    raise ProjectError(f"bilinmeyen Colab medya gorevi: {task!r}")


def _download_verified(driver: CliDriver, name: str, remote_path: str, dst: Path, exp_bytes: int, exp_sha: str) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".incoming")
    if not driver.download(name, remote_path, tmp, timeout=600, retries=0):
        raise RunError(f"Colab ciktisi indirilemedi: {remote_path} ({driver_error(driver)})")
    if tmp.stat().st_size != exp_bytes or file_sha256(tmp) != exp_sha:
        tmp.unlink(missing_ok=True)
        raise RunError(f"Colab ciktisi bozuk indi (boyut/hash uyusmuyor): {dst.name}")
    os.replace(tmp, dst)


def run_colab_media(
    project_dir: str | Path,
    params: dict,
    *,
    brand: Optional[dict] = None,
    driver: Optional[CliDriver] = None,
    gpu: str = "T4",
    poll_s: float = 5.0,
    say: Callable[[str], None] = print,
    on_status: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    on_delivered: Optional[Callable[[Path, Path], None]] = None,
    wait_capacity_s: float = 0,
    fallback_gpus: Optional[list[str]] = None,
) -> dict:
    """QC, Kategori B Kompozitleme, Post-Produksiyon veya Kurgu isini %100 Colab VM'inde calistirir."""
    pdir = Path(project_dir).resolve()
    job, files, meta = _prepare_task(pdir, params, brand=brand)
    task = meta["task"]
    project = meta["project"]

    driver = driver or CliDriver()
    KEEPER.release_if_needed(say=say)
    name = session_name(f"{pdir.name}-{task}")
    t_start = time.time()

    def emit(phase: str, message: str) -> None:
        if on_status:
            on_status({"phase": phase, "message": message, "local": True})

    try:
        before = driver.usage()
        say(f"bakiye {before.balance:.2f} CU; Colab oturumu aciliyor ({gpu})...")
    except ColabError:
        before = None
        say(f"Colab oturumu aciliyor ({gpu})...")

    st: Optional[dict] = None
    session_open = session_tried = False
    actual_gpu = gpu
    t_open: Optional[float] = None
    delivered_names: list[str] = []
    out_summary: dict = {}

    try:
        session_tried = True
        info = open_session(driver, name, gpu, False, say, emit, should_stop, wait_capacity_s, fallback_gpus=fallback_gpus)
        actual_gpu = getattr(info, "requested_gpu", None) or gpu
        session_open = True
        register_open_session(name)
        t_open = time.time()
        gpu_rate = estimate_mod.rate_for(actual_gpu)
        if on_status:
            on_status({
                "phase": "session",
                "message": f"Medya oturumu hazır ({actual_gpu})",
                "session_name": name,
                "session_started_at": t_open,
                "gpu_rate": gpu_rate,
                "cu_live": 0.0,
            })
        say(f"Colab oturumu hazir: {info.hardware} / {info.shape}; gorev={job['label']}")

        with tempfile.TemporaryDirectory(prefix="studio_cm_") as td:
            bundle = _write_media_bundle(job, files, Path(td) / "media.tgz")
            say(f"girdiler Colab'a gonderiliyor ({bundle.stat().st_size / 1e6:.1f} MB, {len(files)} dosya)...")
            upload_tgz_chunked(driver, name, bundle, REMOTE_BUNDLE, say, emit, should_stop)

            launcher = Path(td) / "launcher.py"
            launcher.write_text(LAUNCHER, encoding="utf-8")

            def launch():
                h = driver.exec_file(name, launcher)
                t0 = time.time()
                while h.running and time.time() - t0 < 60:
                    time.sleep(0.5)
                getattr(h, "kill", lambda: None)()

            emit("starting", f"Colab'da '{job['label']}' başlatılıyor")
            launch()

            starts, misses, last_line = 1, 0, ""
            while True:
                _sleep_interruptible(poll_s, should_stop)
                if should_stop and should_stop():
                    raise RunError("kullanici iptal etti")
                fresh = driver.read_json(name, f"{REMOTE_ROOT}/status.json")
                misses = 0 if fresh else misses + 1
                st = fresh or st
                if fresh and on_status:
                    on_status(fresh)
                if st is None:
                    if misses >= 6 and starts < 3:
                        say(f"VM isi baslamadi; yeniden deneniyor ({starts + 1})")
                        launch()
                        starts, misses = starts + 1, 0
                    elif misses >= 6:
                        raise RunError("Colab medya isi 3 denemede baslatilamadi")
                    continue
                if misses and misses % 12 == 0 and driver.status(name) is None:
                    raise RunError("Colab oturumu beklenmedik sekilde kapandi")
                line = f"[{st.get('phase')}] {st.get('message', '')}"
                if line != last_line:
                    say(line)
                    last_line = line
                if st.get("phase") in ("done", "error"):
                    break
                if time.time() - t_start > DEADMAN_S + wait_capacity_s:
                    raise RunError("azami Colab oturum suresi asildi")

            if st.get("phase") == "error":
                raise RunError(f"Colab islem hatasi: {st.get('error') or 'bilinmeyen hata'}")

            vm_res = st.get("result") or {}
            vm_files = {f["key"]: f for f in (vm_res.get("files") or [])}
            emit("closing", "Sonuçlar Colab'dan indiriliyor")

            if task == "qc":
                sid = meta["shot_id"]
                f_qc = vm_files["qc"]
                qc_dst = qc_mod.qc_sidecar_path(meta["clip"])
                _download_verified(driver, name, f"{REMOTE_ROOT}/out/{f_qc['name']}", qc_dst, f_qc["bytes"], f_qc["sha256"])
                say(f"indi: {qc_dst.name} (skor {vm_res.get('qc', {}).get('score', '?')}/100)")
                delivered_names.append(f"qc:{sid}")
                out_summary["qc"] = vm_res.get("qc")

            elif task == "composite":
                sid = meta["shot_id"]
                mp4: Path = meta["mp4"]
                raw_bak: Path = meta["raw_bak"]
                if not raw_bak.is_file() and mp4.is_file():
                    shutil.copy2(mp4, raw_bak)
                f_vid = vm_files["video"]
                _download_verified(driver, name, f"{REMOTE_ROOT}/out/{f_vid['name']}", mp4, f_vid["bytes"], f_vid["sha256"])
                if "qc" in vm_files:
                    f_qc = vm_files["qc"]
                    _download_verified(driver, name, f"{REMOTE_ROOT}/out/{f_qc['name']}", qc_mod.qc_sidecar_path(mp4), f_qc["bytes"], f_qc["sha256"])
                run_id = f"colab_comp_{time.strftime('%Y%m%d_%H%M%S')}"
                history_mod.record_video_history(
                    pdir, project, sid, mp4,
                    run_id=run_id, model=project.model, profile="colab-composite",
                    digest=f_vid["sha256"][:16], sha256=f_vid["sha256"],
                    seconds=vm_res.get("seconds"), gpu=gpu, label="Kategori B Kilit (Colab)",
                )
                say(f"indi: {mp4.name} ({f_vid['bytes'] / 1e6:.1f} MB, Kategori B kilitli)")
                delivered_names.append(sid)
                out_summary["qc"] = vm_res.get("qc")
                if on_delivered:
                    on_delivered(pdir, mp4)

            elif task == "post":
                sid = meta["shot_id"]
                mp4 = meta["mp4"]
                f_vid = vm_files["video"]
                _download_verified(driver, name, f"{REMOTE_ROOT}/out/{f_vid['name']}", mp4, f_vid["bytes"], f_vid["sha256"])
                run_id = f"colab_post_{time.strftime('%Y%m%d_%H%M%S')}"
                history_mod.record_video_history(
                    pdir, project, sid, mp4,
                    run_id=run_id, model=project.model, profile="colab-post",
                    digest=f_vid["sha256"][:16], sha256=f_vid["sha256"],
                    seconds=vm_res.get("seconds"), gpu=gpu, label="Post-Prodüksiyon (Colab)",
                )
                say(f"indi: {mp4.name} ({vm_res.get('width')}x{vm_res.get('height')}, {vm_res.get('fps')} fps)")
                delivered_names.append(sid)
                if on_delivered:
                    on_delivered(pdir, mp4)

            elif task == "edit":
                out_dir: Path = meta["out_dir"]
                out_dir.mkdir(parents=True, exist_ok=True)
                for key, fi in vm_files.items():
                    dst = out_dir / fi["name"]
                    _download_verified(driver, name, f"{REMOTE_ROOT}/out/{fi['name']}", dst, fi["bytes"], fi["sha256"])
                    if key != "index":
                        say(f"indi: 05_outputs/final/{fi['name']} ({fi['bytes'] / 1e6:.1f} MB)")
                        delivered_names.append(fi["name"])
                        if on_delivered:
                            on_delivered(pdir, dst)
                out_summary["record"] = vm_res.get("record")

            elif task == "batch":
                out_dir = meta["out_dir"]
                for fi in (vm_res.get("files") or []):
                    kind = fi.get("kind")
                    if kind == "qc":
                        sid = fi["shot_id"]
                        qc_dst = qc_mod.qc_sidecar_path(pdir / RENDER_DIR / f"{sid}.mp4")
                        _download_verified(driver, name, f"{REMOTE_ROOT}/out/{fi['name']}", qc_dst, fi["bytes"], fi["sha256"])
                        say(f"indi: {qc_dst.name}")
                        delivered_names.append(f"qc:{sid}")
                    elif kind == "shot":
                        sid = fi["shot_id"]
                        mp4 = pdir / RENDER_DIR / f"{sid}.mp4"
                        if fi.get("composited"):
                            raw_bak = mp4.with_name(f"{sid}__raw.mp4")
                            if not raw_bak.is_file() and mp4.is_file():
                                shutil.copy2(mp4, raw_bak)
                        _download_verified(driver, name, f"{REMOTE_ROOT}/out/{fi['name']}", mp4, fi["bytes"], fi["sha256"])
                        lbl = "Otomatik Kilit + Post (Colab)" if (fi.get("composited") and fi.get("post")) else (
                            "Kategori B Kilit (Colab)" if fi.get("composited") else "Post-Prodüksiyon (Colab)"
                        )
                        history_mod.record_video_history(
                            pdir, project, sid, mp4,
                            run_id=f"colab_auto_{time.strftime('%Y%m%d_%H%M%S')}_{sid}",
                            model=project.model, profile="colab-auto",
                            digest=fi["sha256"][:16], sha256=fi["sha256"],
                            seconds=vm_res.get("seconds"), gpu=gpu, label=lbl,
                        )
                        say(f"indi: {mp4.name} ({fi['bytes'] / 1e6:.1f} MB · {lbl})")
                        delivered_names.append(sid)
                        if on_delivered:
                            on_delivered(pdir, mp4)
                    elif kind in ("edit", "edit_index"):
                        out_dir.mkdir(parents=True, exist_ok=True)
                        dst = out_dir / fi["name"]
                        _download_verified(driver, name, f"{REMOTE_ROOT}/out/{fi['name']}", dst, fi["bytes"], fi["sha256"])
                        if kind == "edit":
                            say(f"indi: 05_outputs/final/{fi['name']} ({fi['bytes'] / 1e6:.1f} MB)")
                            delivered_names.append(fi["name"])
                            if on_delivered:
                                on_delivered(pdir, dst)
                out_summary["shots"] = vm_res.get("shots")
                out_summary["record"] = vm_res.get("record")

            elif task == "sam2_track":
                fi = vm_files["mask"]
                dst_rel = f"04_assets/blender_graybox/{meta['output_name']}"
                dst = pdir / dst_rel
                _download_verified(driver, name, f"{REMOTE_ROOT}/out/{fi['name']}", dst, fi["bytes"], fi["sha256"])
                if meta.get("attach_to_shot") and meta.get("shot_id"):
                    raw = json.loads((pdir / "project.json").read_text(encoding="utf-8"))
                    for s in raw.get("shots", []):
                        if s.get("id") == meta["shot_id"]:
                            s["mask"] = dst_rel
                    tmp = pdir / "project.json.tmp"
                    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
                    tmp.replace(pdir / "project.json")
                say(f"indi: {dst_rel} ({fi['bytes'] / 1e6:.1f} MB · SAM 2 maske videosu)")
                delivered_names.append(dst_rel)
                out_summary["mask"] = dst_rel
                if on_delivered:
                    on_delivered(pdir, dst)

            log_dir = pdir / LOG_DIR / time.strftime(f"media-{task}-%Y%m%d-%H%M%S")
            log_dir.mkdir(parents=True, exist_ok=True)
            (log_dir / "status.json").write_text(json.dumps(st, ensure_ascii=False, indent=1), encoding="utf-8")
            driver.download(name, f"{REMOTE_ROOT}/media.log", log_dir / "media.log", timeout=60, retries=0)
    finally:
        if session_tried:
            ok = driver.stop(name)
            if session_open or not ok:
                say("Colab oturumu kapatildi." if ok else "UYARI: oturum kapatilamadi! `colab sessions` ile kontrol et.")
        peak_conc = unregister_open_session(name) if session_open else 1

    result = {
        "task": task,
        "done": delivered_names,
        "failed": [],
        "seconds": round(time.time() - t_start),
        "gpu": actual_gpu,
        **out_summary,
    }
    elapsed_open = (time.time() - t_open) if (session_open and t_open is not None) else 0.0
    after = None
    try:
        after = driver.usage()
        result["active_assignments"] = after.active
    except ColabError:
        after = None
    used_cu, _, isolated = compute_session_cu(
        elapsed_open, actual_gpu, before, after, peak_concurrent=peak_conc,
    )
    if used_cu > 0 or (before is not None and after is not None):
        result["cu_spent"] = used_cu
    if isolated:
        result["cu_isolated"] = True
    if after is not None:
        say(f"harcanan: {result.get('cu_spent', '?')} CU" + (" (izole)" if isolated else "") + f"; aktif oturum: {after.active}")
    return result


def _prefix_job_paths(obj, prefix: str):
    """Tek-proje media job sozlugundeki 'inputs/...' yollarina 'inputs/<proje>/...' oneki ekler."""
    if isinstance(obj, dict):
        return {k: _prefix_job_paths(v, prefix) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_prefix_job_paths(v, prefix) for v in obj]
    if isinstance(obj, str) and obj.startswith("inputs/"):
        return f"inputs/{prefix}/{obj[len('inputs/'):]}"
    return obj


def run_colab_media_batch_projects(
    project_dirs: list[str | Path],
    *,
    brand: Optional[dict] = None,
    driver: Optional[CliDriver] = None,
    gpu: str = "T4",
    poll_s: float = 5.0,
    say: Callable[[str], None] = print,
    on_status: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    on_delivered: Optional[Callable[[Path, Path], None]] = None,
    wait_capacity_s: float = 0,
    fallback_gpus: Optional[list[str]] = None,
) -> dict:
    """Birden fazla projenin otomatik QC / Kategori B Kompozit / Post / Kurgu islerini TEK T4 oturumunda calistirir."""
    dirs = [Path(d).resolve() for d in project_dirs]
    if len(dirs) == 1:
        return run_colab_media(
            dirs[0], {"task": "batch"}, brand=brand, driver=driver, gpu=gpu,
            poll_s=poll_s, say=say, on_status=on_status, should_stop=should_stop,
            on_delivered=on_delivered, wait_capacity_s=wait_capacity_s,
            fallback_gpus=fallback_gpus,
        )

    files: dict[str, Path] = {}
    proj_jobs: list[dict] = []
    by_name: dict[str, tuple[Path, Project, dict]] = {}
    for pdir in dirs:
        p_job, p_files, p_meta = _prepare_task(pdir, {"task": "batch"}, brand=brand)
        proj = p_meta["project"]
        pname = proj.project
        prefixed = _prefix_job_paths(p_job, pname)
        prefixed["project"] = pname
        proj_jobs.append(prefixed)
        for arc, src in p_files.items():
            sub = arc[len("inputs/"):] if arc.startswith("inputs/") else arc
            files[f"inputs/{pname}/{sub}"] = src
        by_name[pname] = (pdir, proj, p_meta)

    if not proj_jobs:
        return {"task": "multi_batch", "done": [], "failed": [], "seconds": 0, "gpu": gpu}

    job = {
        "id": f"multi_batch_{len(proj_jobs)}",
        "task": "multi_batch",
        "label": f"Toplu Otomatik Son İşlem ({len(proj_jobs)} proje)",
        "deadman_s": min(7200, DEADMAN_S * len(proj_jobs)),
        "projects": proj_jobs,
    }

    driver = driver or CliDriver()
    KEEPER.release_if_needed(say=say)
    name = session_name("batch-media")
    t_start = time.time()

    def emit(phase: str, message: str) -> None:
        if on_status:
            on_status({"phase": phase, "message": message, "local": True})

    try:
        before = driver.usage()
        say(f"bakiye {before.balance:.2f} CU; tek T4 Colab oturumu aciliyor ({len(proj_jobs)} proje birlikte)...")
    except ColabError:
        before = None
        say(f"tek {gpu} Colab oturumu aciliyor ({len(proj_jobs)} proje birlikte)...")

    st: Optional[dict] = None
    session_open = session_tried = False
    actual_gpu = gpu
    t_open: Optional[float] = None
    delivered_names: list[str] = []

    try:
        session_tried = True
        info = open_session(driver, name, gpu, False, say, emit, should_stop, wait_capacity_s, fallback_gpus=fallback_gpus)
        actual_gpu = getattr(info, "requested_gpu", None) or gpu
        session_open = True
        register_open_session(name)
        t_open = time.time()
        gpu_rate = estimate_mod.rate_for(actual_gpu)
        if on_status:
            on_status({
                "phase": "session",
                "message": f"Toplu medya oturumu hazır ({actual_gpu})",
                "session_name": name,
                "session_started_at": t_open,
                "gpu_rate": gpu_rate,
                "cu_live": 0.0,
            })
        say(f"Colab oturumu hazir: {info.hardware} / {info.shape}; gorev={job['label']}")

        with tempfile.TemporaryDirectory(prefix="studio_cmb_") as td:
            bundle = _write_media_bundle(job, files, Path(td) / "media.tgz")
            say(f"toplu medya paketi Colab'a gonderiliyor ({bundle.stat().st_size / 1e6:.1f} MB, {len(files)} dosya)...")
            upload_tgz_chunked(driver, name, bundle, REMOTE_BUNDLE, say, emit, should_stop)

            launcher = Path(td) / "launcher.py"
            launcher.write_text(LAUNCHER, encoding="utf-8")

            def launch():
                h = driver.exec_file(name, launcher)
                t0 = time.time()
                while h.running and time.time() - t0 < 60:
                    time.sleep(0.5)
                getattr(h, "kill", lambda: None)()

            emit("starting", f"Colab'da '{job['label']}' başlatılıyor")
            launch()

            starts, misses, last_line = 1, 0, ""
            while True:
                _sleep_interruptible(poll_s, should_stop)
                if should_stop and should_stop():
                    raise RunError("kullanici iptal etti")
                fresh = driver.read_json(name, f"{REMOTE_ROOT}/status.json")
                misses = 0 if fresh else misses + 1
                st = fresh or st
                if fresh and on_status:
                    on_status(fresh)
                if st is None:
                    if misses >= 6 and starts < 3:
                        say(f"VM isi baslamadi; yeniden deneniyor ({starts + 1})")
                        launch()
                        starts, misses = starts + 1, 0
                    elif misses >= 6:
                        raise RunError("Colab toplu medya isi 3 denemede baslatilamadi")
                    continue
                if misses and misses % 12 == 0 and driver.status(name) is None:
                    raise RunError("Colab oturumu beklenmedik sekilde kapandi")
                line = f"[{st.get('phase')}] {st.get('message', '')}"
                if line != last_line:
                    say(line)
                    last_line = line
                if st.get("phase") in ("done", "error"):
                    break
                if time.time() - t_start > job["deadman_s"] + wait_capacity_s:
                    raise RunError("azami Colab oturum suresi asildi")

            if st.get("phase") == "error":
                raise RunError(f"Colab islem hatasi: {st.get('error') or 'bilinmeyen hata'}")

            vm_res = st.get("result") or {}
            emit("closing", "Toplu medya sonuçları Colab'dan indiriliyor")
            for fi in (vm_res.get("files") or []):
                pname = fi.get("project")
                if pname not in by_name:
                    continue
                pdir, project, pmeta = by_name[pname]
                kind = fi.get("kind")
                local_name = fi.get("local_name") or Path(fi["name"]).name
                if kind == "qc":
                    sid = fi["shot_id"]
                    qc_dst = qc_mod.qc_sidecar_path(pdir / RENDER_DIR / f"{sid}.mp4")
                    _download_verified(driver, name, f"{REMOTE_ROOT}/out/{fi['name']}", qc_dst, fi["bytes"], fi["sha256"])
                    delivered_names.append(f"{pname}:qc:{sid}")
                elif kind == "shot":
                    sid = fi["shot_id"]
                    mp4 = pdir / RENDER_DIR / f"{sid}.mp4"
                    if fi.get("composited"):
                        raw_bak = mp4.with_name(f"{sid}__raw.mp4")
                        if not raw_bak.is_file() and mp4.is_file():
                            shutil.copy2(mp4, raw_bak)
                    _download_verified(driver, name, f"{REMOTE_ROOT}/out/{fi['name']}", mp4, fi["bytes"], fi["sha256"])
                    lbl = "Otomatik Kilit + Post (Colab)" if (fi.get("composited") and fi.get("post")) else (
                        "Kategori B Kilit (Colab)" if fi.get("composited") else "Post-Prodüksiyon (Colab)"
                    )
                    history_mod.record_video_history(
                        pdir, project, sid, mp4,
                        run_id=f"colab_auto_{time.strftime('%Y%m%d_%H%M%S')}_{sid}",
                        model=project.model, profile="colab-auto",
                        digest=fi["sha256"][:16], sha256=fi["sha256"],
                        seconds=vm_res.get("seconds"), gpu=gpu, label=lbl,
                    )
                    say(f"indi: {pname}/{mp4.name} ({fi['bytes'] / 1e6:.1f} MB · {lbl})")
                    delivered_names.append(f"{pname}:{sid}")
                    if on_delivered:
                        on_delivered(pdir, mp4)
                elif kind in ("edit", "edit_index"):
                    out_dir = pmeta["out_dir"]
                    out_dir.mkdir(parents=True, exist_ok=True)
                    dst = out_dir / local_name
                    _download_verified(driver, name, f"{REMOTE_ROOT}/out/{fi['name']}", dst, fi["bytes"], fi["sha256"])
                    if kind == "edit":
                        say(f"indi: {pname}/05_outputs/final/{local_name} ({fi['bytes'] / 1e6:.1f} MB)")
                        delivered_names.append(f"{pname}:{local_name}")
                        if on_delivered:
                            on_delivered(pdir, dst)
    finally:
        if session_tried:
            ok = driver.stop(name)
            if session_open or not ok:
                say("Colab oturumu kapatildi." if ok else "UYARI: oturum kapatilamadi! `colab sessions` ile kontrol et.")
        peak_conc = unregister_open_session(name) if session_open else 1

    result = {
        "task": "multi_batch",
        "done": delivered_names,
        "failed": [],
        "projects": list(by_name.keys()),
        "seconds": round(time.time() - t_start),
        "gpu": actual_gpu,
    }
    elapsed_open = (time.time() - t_open) if (session_open and t_open is not None) else 0.0
    after = None
    try:
        after = driver.usage()
        result["active_assignments"] = after.active
    except ColabError:
        after = None
    used_cu, _, isolated = compute_session_cu(
        elapsed_open, actual_gpu, before, after, peak_concurrent=peak_conc,
    )
    if used_cu > 0 or (before is not None and after is not None):
        result["cu_spent"] = used_cu
    if isolated:
        result["cu_isolated"] = True
    return result
