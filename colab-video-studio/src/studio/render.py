"""Blender sahnelerini Colab'da render et: kare (PNG) ya da video (MP4), tek oturumda toplu.

Ciktilar project.json'daki `renders` listesinden gelir; liste bossa her .blend'in 1. karesi alinir:
  04_assets/blender_scenes/<ad>.blend  ->  04_assets/keyframes/<ad>.png

Tur/gecis -> hedef:
  kare (her gecis)             -> 04_assets/keyframes/<id>.png
  video, graybox / derinlik    -> 04_assets/blender_graybox/<id>.mp4   (kontrol videosu)
  video, sahnenin kendisi      -> 05_outputs/blender/<id>.mp4

Birden fazla projenin ciktilari tek oturumda sirayla render edilir (Blender bir kez kurulur).
Yeniden calistirma guvenlidir: sahnesi ve ayari degismemis, dosyasi duran ciktilar atlanir.
Oturum her cikis yolunda kapatilir; VM tarafinda ayrica olu-adam zamanlayicisi vardir.

Olculen (T4, 2026-11-16): kurulum ~35 sn, Cycles+OptiX 33-64 sn/kare (896x1120), 4 kare ~0,1 CU.
"""
from __future__ import annotations

import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
import time
from dataclasses import dataclass, field
from importlib import resources
from pathlib import Path
from typing import Callable, Optional

from . import estimate as estimate_mod
from .colab import CliDriver, ColabError
from .media import file_sha256
from .orchestrator import (
    KEEPER,
    RunError,
    _sleep_interruptible,
    compute_session_cu,
    driver_error,
    is_session_concurrent,
    open_session,
    register_open_session,
    session_name,
    unregister_open_session,
)
from .project import (KEYFRAME_DIR, LOG_DIR, PROJECT_FILE, SCENE_DIR, Project, ProjectError, Render, load_project,
                      render_target, resolve_frame)

INDEX_FILE = ".render_index.json"                 # keyframes klasorunde (tum render ciktilari icin)
REMOTE_ROOT = "content/studio_render"             # CLI yollari '/' kokune gore
REMOTE_BUNDLE = "content/studio_render.tgz"
DEFAULT_BLENDER = "5.3.0"
ENGINES = ("cycles", "scene")
# Ayni anda calisan Blender sureci sayisi (karta gore). VARSAYILAN 1: 2026-11-19'da RTX 3050'de olculdu, 2912 px'lik dort
# yerlesim karesi sirayla 214 sn, ikiser ikiser 239 sn surdu. Render kart-sinirli (sabit yuk ~3 sn, gerisi piksel sayisiyla
# buyuyor); ayni kartta paralel surec kazandirmiyor. Hizlanmanin yolu daha guclu kart (A100). Ozellik duruyor: bir kartta
# olculup yararli cikarsa buraya yazilir ya da is ayarinda `parallel` verilir.
PARALLEL: dict[str, int] = {}
RENDER_TIMEOUT_S, FRAME_TIMEOUT_S, DEADMAN_S, MAX_DEADMAN_S, DONE_GRACE_S = 600, 180, 3600, 14400, 600
VM_FILES = ("blender_render.py", "blender_setup.py", "telemetry.py")


def deadman_for(outputs: list["Output"], parallel: int = 1) -> int:
    """Cikti sayisina gore olu-adam suresi: en az 1 saat, buyuk kataloglarda 4 saate kadar."""
    workers = max(1, int(parallel or 1))
    est = 900 + sum(FRAME_TIMEOUT_S * 3 if o.spec.get("type") == "animation" else 90 for o in outputs) // workers
    return max(DEADMAN_S, min(MAX_DEADMAN_S, est))

LAUNCHER = '''\
import glob, os, shutil, subprocess, sys, tarfile
root = "/content/studio_render"
os.makedirs(root, exist_ok=True)
lock = os.path.join(root, "run.lock")
if os.path.exists(lock):
    print("STUDIO_RENDER_STARTED (zaten calisiyor)", flush=True)
else:
    with open(lock, "w") as f:
        f.write(str(os.getpid()))
    parts = sorted(glob.glob("/content/studio_render.tgz.part*"))
    if parts:
        with open("/content/studio_render.tgz", "wb") as out:
            for p in parts:
                with open(p, "rb") as src:
                    shutil.copyfileobj(src, out, 1 << 20)
                os.remove(p)
    with tarfile.open("/content/studio_render.tgz") as t:
        t.extractall(root, filter="data")
    log = open(os.path.join(root, "render.log"), "w")
    subprocess.Popen([sys.executable, "-u", root + "/blender_render.py", root], stdout=log,
                     stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
    print("STUDIO_RENDER_STARTED", flush=True)
'''


@dataclass
class Output:
    """Render edilecek tek cikti."""
    id: str
    scene: Path                    # .blend
    spec: dict                     # VM'e giden ayar (type, pass, frame, start, end, fps, samples, engine, width, height)
    target: str                    # proje icindeki hedef yol
    digest: str
    implicit: bool = False         # project.json'da tanimli degil: .blend'in 1. karesi
    vm_id: str = ""
    images: dict[str, Path] = field(default_factory=dict)      # Blender gorsel adi -> yerel dosya (sahneyle birlikte gider)

    def __post_init__(self):
        self.vm_id = self.vm_id or self.id


@dataclass
class RenderUnit:
    dir: Path
    name: str
    todo: list[Output]
    skipped: list[str]
    done: list[str] = field(default_factory=list)
    failed: list[dict] = field(default_factory=list)


def find_blender() -> str:
    cands = [os.environ.get("BLENDER_EXE"), shutil.which("blender")]
    cands += sorted(glob.glob(r"C:\Program Files\Blender Foundation\Blender *\blender.exe"), reverse=True)
    cands += [
        "/Applications/Blender.app/Contents/MacOS/Blender",
        str(Path.home() / "Applications" / "Blender.app" / "Contents" / "MacOS" / "Blender"),
    ]
    cands += sorted(glob.glob("/Applications/Blender*.app/Contents/MacOS/Blender"), reverse=True)
    for c in cands:
        if c and Path(c).is_file():
            return c
    raise ProjectError("Blender bulunamadi. BLENDER_EXE ortam degiskenine blender yolunu yaz.")


def local_blender_version() -> Optional[str]:
    """Yereldeki Blender'in surumu (orn. '5.3.0'); yoksa None. VM'de AYNI surum kurulur (.blend uyumu)."""
    try:
        cp = subprocess.run([find_blender(), "--version"], capture_output=True, text=True, timeout=60)
    except (ProjectError, OSError, subprocess.TimeoutExpired):
        return None
    m = re.search(r"Blender (\d+\.\d+\.\d+)", cp.stdout)
    return m.group(1) if m else None


def blender_url(version: str) -> str:
    m = re.fullmatch(r"(\d+\.\d+)\.\d+", version)
    if not m:
        raise ProjectError(f"gecersiz Blender surumu: {version!r} (ornek: 5.3.0)")
    return f"https://download.blender.org/release/Blender{m.group(1)}/blender-{version}-linux-x64.tar.xz"


def options(engine: str = "cycles", samples: Optional[int] = None, frame: int = 1,
            blender_version: Optional[str] = None) -> dict:
    """Oturum duzeyi ayarlar (+ project.json'da `renders` yokken kullanilan varsayilanlar)."""
    if engine not in ENGINES:
        raise ProjectError(f"gecersiz motor: {engine!r} ({', '.join(ENGINES)})")
    version = blender_version or local_blender_version() or DEFAULT_BLENDER
    return {"engine": engine, "samples": samples, "frame": frame, "blender_version": version,
            "url": blender_url(version)}


def _digest(scene: Path, spec: dict, version: str, images: Optional[dict[str, Path]] = None) -> str:
    h = hashlib.sha256(file_sha256(scene).encode())
    h.update(json.dumps({**spec, "blender": version}, sort_keys=True).encode())
    if images:                                          # degisen gorselin icerigi de ciktiyi degistirir
        h.update(json.dumps({k: file_sha256(p) for k, p in sorted(images.items())}, sort_keys=True).encode())
    return h.hexdigest()


def _try_project(project_dir: Path) -> Optional[Project]:
    return load_project(project_dir) if (project_dir / PROJECT_FILE).is_file() else None


def project_fps(project: Optional[Project]) -> int:
    if project is None:
        return 24
    if project.fps:
        return project.fps
    try:
        from .catalog import get_adapter
        return get_adapter(project.model).MANIFEST["constraints"]["fps"]
    except KeyError:
        return 24


def planned_outputs(project_dir: Path, opts: dict, project: Optional[Project] = None) -> list[Output]:
    """Projenin butun render ciktilari (tanimli ya da ortuk)."""
    scenes = {f.stem: f for f in sorted((project_dir / SCENE_DIR).glob("*.blend"))}
    project = project if project is not None else _try_project(project_dir)
    outs: list[Output] = []
    if project and project.renders:
        for r in project.renders:
            if r.scene not in scenes:
                raise ProjectError(f"render '{r.id}': sahne dosyasi yok: {SCENE_DIR}/{r.scene}.blend")
            spec = {"type": r.type, "pass": r.render_pass, "engine": r.engine,
                    "samples": r.samples or (opts.get("samples") if r.render_pass == "beauty" else None)}
            if r.type == "still":
                spec["frame"] = r.frame if r.frame is not None else 1
            else:
                spec.update(start=r.start, end=r.end, fps=r.fps or project_fps(project))
            if r.resolution == "project":
                spec.update(width=project.width, height=project.height)
            if r.width and r.height:
                spec.update(width=r.width, height=r.height)
            if r.protect:
                spec["protect"] = list(r.protect)
            if r.camera:
                spec["camera"] = r.camera
            if r.camera_preset and r.camera_preset != "scene":
                spec["camera_preset"] = r.camera_preset
            if r.show:
                spec["show"] = list(r.show)
            if r.hide:
                spec["hide"] = list(r.hide)
            images = {slot: resolve_frame(project_dir, ref, "ref") for slot, ref in sorted(r.images.items())}
            outs.append(Output(r.id, scenes[r.scene], spec, render_target(r),
                               _digest(scenes[r.scene], spec, opts["blender_version"], images), images=images))
        return outs
    for stem, f in scenes.items():                     # ortuk: her sahnenin tek karesi, sahnenin kendi cozunurlugu
        spec = {"type": "still", "pass": "beauty", "engine": opts["engine"], "samples": opts.get("samples"),
                "frame": opts.get("frame", 1)}
        outs.append(Output(stem, f, spec, f"{KEYFRAME_DIR}/{stem}.png", _digest(f, spec, opts["blender_version"]), True))
    return outs


def load_index(project_dir: Path) -> dict:
    try:
        return json.loads((project_dir / KEYFRAME_DIR / INDEX_FILE).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def save_index(project_dir: Path, index: dict) -> None:
    from . import spec_store
    root = Path(project_dir).resolve()
    p = root / KEYFRAME_DIR / INDEX_FILE
    with spec_store.project_lock(root):
        spec_store.atomic_write_json(p, index, indent=1)


def is_fresh(project_dir: Path, out: Output, index: Optional[dict] = None) -> bool:
    rec = (index if index is not None else load_index(project_dir)).get(out.id)
    exists = (project_dir / out.target).is_file()
    if rec is None:
        # Kayit yok ama dosya var: kullanici (ya da Claude) hazir render'i kendisi koymus -> dogrudan kullanilir.
        return exists
    return bool(rec.get("digest") == out.digest and exists)


def plan_renders(project_dir: Path, opts: dict, only: Optional[list[str]] = None,
                 force: bool = False) -> tuple[list[Output], list[str]]:
    """(render edilecek ciktilar, atlananlarin kimlikleri)."""
    outs = planned_outputs(project_dir, opts)
    if not outs:
        raise ProjectError(f"sahne yok: {project_dir / SCENE_DIR} altinda .blend dosyasi bulunamadi")
    unknown = sorted(set(only or []) - {o.id for o in outs})
    if unknown:
        raise ProjectError(f"bilinmeyen sahne: {', '.join(unknown)} (var olanlar: {', '.join(o.id for o in outs)})")
    index = load_index(project_dir)
    todo, skipped = [], []
    for o in outs:
        if only and o.id not in only:
            continue
        (skipped.append(o.id) if is_fresh(project_dir, o, index) and not force else todo.append(o))
    return todo, skipped


def write_bundle(outputs: list[Output], opts: dict, dest: Path, limits: Optional[dict] = None) -> Path:
    """Paket: job.json + VM betikleri + sahneler. Ayni .blend birden fazla ciktida kullanilsa da bir kez gider."""
    files: dict[str, Path] = {}
    items = []
    for o in outputs:
        arc = f"scenes/{hashlib.sha1(str(o.scene.resolve()).encode()).hexdigest()[:10]}_{o.scene.name}"
        files[arc] = o.scene
        swaps = {}
        for slot, path in o.images.items():             # ayni gorsel bircok ciktida kullanilsa da bir kez gider
            img = f"images/{file_sha256(path)[:12]}{path.suffix.lower()}"
            files[img] = path
            swaps[slot] = img
        items.append({"id": o.vm_id, "file": arc, **o.spec, **({"images": swaps} if swaps else {})})
    parallel = int(opts.get("parallel") or 1)
    deadman_s = (limits or {}).get("deadman_s") or deadman_for(outputs, parallel)
    from . import optimizer as optimizer_mod, settings as settings_mod
    opt_cfg = optimizer_mod.normalize_optimization(settings_mod.load().get("optimization"))
    job = {"blender_version": opts["blender_version"], "url": opts["url"], "render_timeout_s": RENDER_TIMEOUT_S,
           "frame_timeout_s": FRAME_TIMEOUT_S, "deadman_s": deadman_s, "done_grace_s": DONE_GRACE_S,
           "parallel": parallel, "optimization": opt_cfg, **(limits or {}), "outputs": items}
    with tempfile.TemporaryDirectory(prefix="studio_") as td:
        job_file = Path(td) / "job.json"
        job_file.write_text(json.dumps(job, indent=1), encoding="utf-8")
        with tarfile.open(dest, "w:gz") as t:
            t.add(job_file, "job.json")
            for name in VM_FILES:
                with resources.as_file(resources.files("studio").joinpath(f"remote/{name}")) as script:
                    t.add(script, name)
            for arc, path in sorted(files.items()):
                t.add(path, arc)
    return dest


def _record_delivered(dst: Path, unit: RenderUnit, out: Output, rec: dict, opts: dict) -> None:
    info = rec["output"]
    index = load_index(unit.dir)
    index[out.id] = {"file": dst.name, "path": out.target, "digest": out.digest, "sha256": info["sha256"],
                     "bytes": info["bytes"], "seconds": rec.get("seconds"), "frames": rec.get("frames_done"),
                     "type": out.spec["type"], "pass": out.spec["pass"], "engine": out.spec["engine"],
                     "device": rec.get("device"), "blender": opts["blender_version"],
                     "created_at": time.strftime("%Y-%m-%d %H:%M:%S")}
    save_index(unit.dir, index)


def _place_file(src_tmp: Path, dst: Path) -> None:
    if dst.exists():
        old = dst.parent / "_old"
        old.mkdir(exist_ok=True)
        shutil.move(str(dst), str(old / f"{dst.stem}_{int(dst.stat().st_mtime)}{dst.suffix}"))
    src_tmp.replace(dst)


def _deliver(driver, name: str, unit: RenderUnit, out: Output, rec: dict, opts: dict, say, multi: bool) -> Path:
    info = rec["output"]
    dst = unit.dir / out.target
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".incoming")
    if not driver.download(name, f"{REMOTE_ROOT}/out/{info['name']}", tmp, timeout=600, retries=0):
        raise RunError(f"render indirilemedi: {info['name']} ({driver_error(driver)})")
    if tmp.stat().st_size != info["bytes"] or file_sha256(tmp) != info["sha256"]:
        tmp.unlink(missing_ok=True)
        raise RunError(f"render bozuk indi (boyut/hash uyusmuyor): {info['name']}")
    _place_file(tmp, dst)
    _record_delivered(dst, unit, out, rec, opts)
    say(f"indi: {(unit.name + '/') if multi else ''}{out.target} ({info['bytes'] / 1e6:.1f} MB, render {rec.get('seconds')} sn)")
    return dst


def _copy_peer(src: Path, unit: RenderUnit, out: Output, rec: dict, opts: dict, say, multi: bool) -> Path:
    dst = unit.dir / out.target
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".incoming")
    shutil.copy2(src, tmp)
    _place_file(tmp, dst)
    _record_delivered(dst, unit, out, rec, opts)
    say(f"kopyalandi (ortak render): {(unit.name + '/') if multi else ''}{out.target}")
    return dst


def render_projects(
    project_dirs: list[str | Path],
    driver: Optional[CliDriver] = None,
    only: Optional[dict[str, list[str]]] = None,
    force: bool = False,
    gpu: str = "T4",
    engine: str = "cycles",
    samples: Optional[int] = None,
    frame: int = 1,
    blender_version: Optional[str] = None,
    limits: Optional[dict] = None,
    poll_s: float = 10.0,
    say: Callable[[str], None] = print,
    on_status: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    on_delivered: Optional[Callable[[Path, Path], None]] = None,
    wait_capacity_s: float = 0,
    max_cu: float = 0,
    budget_every_s: float = 120.0,
    fallback_gpus: Optional[list[str]] = None,
) -> dict:
    """Bir ya da birden fazla projenin Blender ciktilarini TEK oturumda render eder. only: {proje: [kimlikler]}."""
    dirs = [Path(d).resolve() for d in project_dirs]
    multi = len(dirs) > 1
    opts = options(engine, samples, frame, blender_version)
    opts["parallel"] = int((limits or {}).get("parallel") or PARALLEL.get(str(gpu), 1))
    units: list[RenderUnit] = []
    for d in dirs:
        todo, skipped = plan_renders(d, opts, (only or {}).get(d.name), force)
        for o in todo:
            o.vm_id = f"{d.name}__{o.id}" if multi else o.id
        if skipped:
            say(f"atlandi (render'i guncel): {', '.join((d.name + '/' if multi else '') + s for s in skipped)}")
        units.append(RenderUnit(d, d.name, todo, skipped))

    def label(u: RenderUnit, i: str) -> str:
        return f"{u.name}/{i}" if multi else i

    result: dict = {"done": [], "failed": [], "skipped": [label(u, s) for u in units for s in u.skipped]}
    active = [u for u in units if u.todo]
    if not active:
        say("yapilacak is yok.")
        return result
    if engine == "scene":
        say("UYARI: sahnenin kendi motoru kullanilacak; EEVEE Colab'da ekransiz calismiyor (Cycles onerilir).")

    driver = driver or CliDriver()
    # Ozdes ciktilar (ayni .blend + ayar + gorseller; orn. katalogdaki bos oda `b_...` ve maske `m0_...`)
    # VM'de tek sefer render edilir; indirilen dosya ayni ozetteki diger projelere yerelde kopyalanir.
    primary_by_digest: dict[str, str] = {}
    peers_by_vm: dict[str, list[tuple[RenderUnit, Output]]] = {}
    unique_todo: list[Output] = []
    for u in active:
        for o in u.todo:
            existing_vm = primary_by_digest.get(o.digest)
            if existing_vm is None:
                primary_by_digest[o.digest] = o.vm_id
                peers_by_vm[o.vm_id] = [(u, o)]
                unique_todo.append(o)
            else:
                peers_by_vm[existing_vm].append((u, o))
    deduped = sum(len(v) - 1 for v in peers_by_vm.values())
    if deduped:
        say(f"ortak render paylasimi: {deduped} ozdes cikti tek sefer render edilip diger projelere kopyalanacak.")
    by_vm = {vm_id: peers[0] for vm_id, peers in peers_by_vm.items()}
    KEEPER.release_if_needed(say=say)                # es zamanli sinir asiliyorsa bekleyen oturumu kapatir
    name = session_name((active[0].name if len(active) == 1 else "batch") + "-render")
    t_start = time.time()
    deadman = (limits or {}).get("deadman_s") or deadman_for(unique_todo, opts["parallel"])

    def emit(phase: str, message: str) -> None:
        if on_status:
            on_status({"phase": phase, "message": message, "local": True})

    try:
        before = driver.usage()
        say(f"bakiye {before.balance:.2f} CU; oturum aciliyor ({gpu})...")
    except ColabError:
        before = None
        say(f"oturum aciliyor ({gpu})...")

    st: Optional[dict] = None
    session_open = session_tried = False
    actual_gpu = gpu
    t_open: Optional[float] = None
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
                "message": f"Render oturumu hazır ({actual_gpu})",
                "session_name": name,
                "session_started_at": t_open,
                "gpu_rate": gpu_rate,
                "cu_live": 0.0,
            })
        next_budget = t_open + budget_every_s
        say(f"oturum hazir: {info.hardware} / {info.shape}; Blender {opts['blender_version']}, motor {engine}"
            + (f" (kredi siniri {max_cu:g} CU)" if max_cu else ""))
        with tempfile.TemporaryDirectory(prefix="studio_") as td:
            from .colab_media import upload_tgz_chunked
            bundle = write_bundle(unique_todo, opts, Path(td) / "render.tgz", limits)
            say(f"paket gonderiliyor ({bundle.stat().st_size / 1e6:.1f} MB, {len(by_vm)} sahne"
                + (f", {len(active)} proje" if len(active) > 1 else "") + ")...")
            upload_tgz_chunked(driver, name, bundle, REMOTE_BUNDLE, say, emit, should_stop)
            launcher = Path(td) / "launcher.py"
            launcher.write_text(LAUNCHER, encoding="utf-8")

            def launch():
                h = driver.exec_file(name, launcher)
                t = time.time()
                while h.running and time.time() - t < 90:
                    time.sleep(1)
                getattr(h, "kill", lambda: None)()           # VM isi arka planda; exec'in asili kalmasina gerek yok

            emit("starting", "Sanal makinede Blender kurulumu başlatılıyor")
            launch()
            starts, misses, last_line = 1, 0, ""
            delivered: set[str] = set()
            attempts: dict[str, int] = {}
            while True:
                _sleep_interruptible(poll_s, should_stop)
                if should_stop and should_stop():
                    raise RunError("kullanici iptal etti")
                fresh = driver.read_json(name, f"{REMOTE_ROOT}/status.json")
                misses = 0 if fresh else misses + 1
                st = fresh or st
                if fresh and on_status:
                    payload = dict(fresh)
                    payload["session_name"] = name
                    payload["session_started_at"] = t_open
                    payload["gpu_rate"] = gpu_rate
                    payload["cu_live"] = round(estimate_mod.spent(time.time() - t_open, actual_gpu, 0.0), 3)
                    on_status(payload)
                if should_stop and should_stop():
                    raise RunError("kullanici iptal etti")
                if max_cu and time.time() >= next_budget:
                    from .orchestrator import _session_spend
                    used = _session_spend(driver, before, time.time() - t_open, actual_gpu, isolated=is_session_concurrent(name))
                    to_limit_s = max(0.0, max_cu - used) / estimate_mod.rate_for(actual_gpu) * 3600
                    next_budget = time.time() + min(budget_every_s, max(min(20.0, budget_every_s), to_limit_s))
                    if used >= max_cu:
                        raise RunError(f"butce asildi: render icin sinir {max_cu:g} CU, harcama ~{used:.2f} CU. Oturum kapatiliyor.")
                if st is None:
                    # exec baglantisi kopmus, is hic baslamamis olabilir: kilit cift calismayi onler.
                    if misses >= 6 and starts < 3:
                        say(f"VM isi baslamadi; yeniden deneniyor ({starts + 1})")
                        launch()
                        starts, misses = starts + 1, 0
                    elif misses >= 6:
                        raise RunError("VM'deki render isi 3 denemede baslatilamadi")
                else:
                    if misses and misses % 12 == 0 and driver.status(name) is None:
                        raise RunError("oturum beklenmedik sekilde kapandi")
                    recs = st.get("outputs", [])
                    running = next((r for r in recs if r["state"] == "running"), None)
                    line = f"[{st['phase']}] {st.get('message', '')}"
                    if running and running.get("frames_total") and running.get("type") == "animation":
                        line += f" | kare {running.get('frames_done', 0)}/{running['frames_total']}"
                    if line != last_line:
                        say(line)
                        last_line = line
                    for rec in recs:
                        if rec["state"] == "done" and rec["id"] not in delivered and rec["id"] in by_vm:
                            unit, out = by_vm[rec["id"]]
                            try:
                                dst = _deliver(driver, name, unit, out, rec, opts, say, multi)
                            except RunError as e:
                                attempts[rec["id"]] = attempts.get(rec["id"], 0) + 1
                                say(f"indirme basarisiz ({label(unit, out.id)}, deneme {attempts[rec['id']]}): {e}")
                                continue
                            delivered.add(rec["id"])
                            unit.done.append(out.id)
                            if on_delivered:
                                try:
                                    on_delivered(unit.dir, dst)
                                except Exception as e:  # noqa: BLE001
                                    say(f"yedekleme basarisiz ({dst.name}): {e}")
                            for peer_u, peer_o in peers_by_vm[rec["id"]][1:]:
                                peer_dst = _copy_peer(dst, peer_u, peer_o, rec, opts, say, multi)
                                peer_u.done.append(peer_o.id)
                                if on_delivered:
                                    try:
                                        on_delivered(peer_u.dir, peer_dst)
                                    except Exception as e:  # noqa: BLE001
                                        say(f"yedekleme basarisiz ({peer_dst.name}): {e}")
                    if st["phase"] in ("done", "error"):
                        waiting = [r["id"] for r in recs if r["state"] == "done" and r["id"] not in delivered and r["id"] in by_vm]
                        if not waiting or all(attempts.get(n, 0) >= 3 for n in waiting):
                            for r in recs:
                                if r["id"] in by_vm and r["state"] != "done":
                                    err = r.get("error") or st.get("error") or "render edilmedi"
                                    for peer_u, peer_o in peers_by_vm[r["id"]]:
                                        peer_u.failed.append({"name": peer_o.id, "error": err})
                            for n in waiting:
                                err = f"render edildi ama indirilemedi: {driver_error(driver)}"
                                for peer_u, peer_o in peers_by_vm[n]:
                                    peer_u.failed.append({"name": peer_o.id, "error": err})
                            break
                if time.time() - t_start > deadman + wait_capacity_s:
                    raise RunError("azami oturum suresi asildi")

            emit("closing", "Günlük alınıyor, oturum kapatılıyor")
            for u in active:
                log_dir = u.dir / LOG_DIR / time.strftime("render-%Y%m%d-%H%M%S")
                log_dir.mkdir(parents=True, exist_ok=True)
                (log_dir / "status.json").write_text(json.dumps(st, indent=1), encoding="utf-8")
                if u is active[0]:
                    driver.download(name, f"{REMOTE_ROOT}/render.log", log_dir / "render.log", timeout=120, retries=0)
            if st["phase"] == "error":
                result["error"] = st.get("error")
                say(f"VM hatasi: {st.get('error')}")
            for u in active:
                for f in u.failed:
                    say(f"HATA {label(u, f['name'])}: {str(f['error'])[-300:]}")
    finally:
        if session_tried:
            # Acma hata verse bile oturum olusmus olabilir: kredi korumasi icin her durumda kapatmayi dene.
            ok = driver.stop(name)
            if session_open or not ok:
                say("oturum kapatildi." if ok else "UYARI: oturum kapatilamadi! `colab sessions` ile kontrol et.")
        peak_conc = unregister_open_session(name) if session_open else 1
        for u in units:
            result["done"] += [label(u, i) for i in u.done]
            result["failed"] += [{**f, "name": label(u, f["name"])} for f in u.failed]
        if multi:
            result["projects"] = {u.name: {"done": u.done, "failed": u.failed, "skipped": u.skipped} for u in units}
        result["seconds"] = round(time.time() - t_start)
        result["gpu"] = (st or {}).get("gpu")
        result["steps"] = (st or {}).get("steps")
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


def render_project(project_dir: str | Path, driver: Optional[CliDriver] = None, only: Optional[list[str]] = None,
                   **kw) -> dict:
    """Tek proje (render_projects'in ince sarmalayicisi)."""
    d = Path(project_dir).resolve()
    return render_projects([d], driver=driver, only={d.name: only} if only else None, **kw)
