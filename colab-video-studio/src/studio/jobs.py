"""Kalici is kuyrugu (JobManager): ayarlanabilir 1-3 paralel Colab oturumu ve proje cakisma kilidi."""
from __future__ import annotations

import json
import threading
import time
import traceback
import uuid
import zlib
from pathlib import Path
from typing import Callable, Optional, Union

from .colab import ColabError
from . import cu_ledger
from .lint import ApiError, classify_error
from .orchestrator import RunError
from .project import ProjectError

_CURRENT_JOB_ID = threading.local()


def current_job_id() -> Optional[str]:
    """Bu is parcaciginda calisan JobManager isinin kimligi; yoksa None."""
    return getattr(_CURRENT_JOB_ID, "id", None)


def _job_projects(job: dict) -> set[str]:
    """Isin dokundugu tum proje adlari (ayni projede paralel cakismayi engellemek icin)."""
    raw = job.get("projects") or ([job["project"]] if job.get("project") else [])
    return {str(p) for p in raw if p}


def _summarize_failed_error(raw: Optional[str]) -> str:
    """ComfyUI ham execution_error JSON metninden kullanıcıya okunaklı tek satırlık özet çıkarır."""
    if not raw:
        return "bazi isler basarisiz"
    text = str(raw).strip()
    if text.startswith("execution_error:"):
        payload = text.split(":", 1)[1].strip()
        try:
            d = json.loads(payload)
        except ValueError:
            # Kesilmiş JSON'dan node_type ve exception_message alanlarını regex olmadan güvenli ayıkla
            import re
            nt = re.search(r'"node_type"\s*:\s*"([^"]+)"', payload)
            em = re.search(r'"exception_message"\s*:\s*"([^"]+)"', payload)
            if nt or em:
                msg = (em.group(1).replace("\\n", " ").strip() if em else "çalıştırma hatası")
                return f"{nt.group(1)}: {msg}" if nt else msg
            return text[:240]
        if isinstance(d, dict):
            nt = str(d.get("node_type") or "").strip()
            em = str(d.get("exception_message") or "").strip().splitlines()[0] if d.get("exception_message") else ""
            if nt and em:
                return f"{nt}: {em}"
            if em:
                return em
    return text.splitlines()[0][:240]


_PHASE_TO_STAGE: dict[str, str] = {
    "queued": "session",
    "session": "session",
    "waiting_capacity": "session",
    "connect": "session",
    "preflight": "session",
    "upload": "upload",
    "starting": "upload",
    "install": "install",
    "bootstrap": "install",
    "weights": "weights",
    "load": "weights",
    "starting_comfy": "running",
    "running": "running",
    "render": "running",
    "generate": "running",
    "photo": "running",
    "post": "running",
    "download": "done",
    "closing": "done",
    "done": "done",
}


def _record_stage(job: dict, phase: Optional[str], info: Optional[dict] = None, now: Optional[float] = None) -> None:
    """Asamalar arasi gecisleri ve gercek sureleri (sn) is kaydina yazar (kilit altinda cagrilir)."""
    ts = time.time() if now is None else float(now)
    times = job.setdefault("stage_times", {})

    if isinstance(info, dict):
        for info_key, stage_id in (("install_seconds", "install"), ("weights_seconds", "weights")):
            val = info.get(info_key)
            if isinstance(val, (int, float)) and val >= 0:
                entry = times.setdefault(stage_id, {})
                if "started_at" not in entry:
                    entry["started_at"] = ts
                entry["seconds"] = round(float(val), 1)

    stage = _PHASE_TO_STAGE.get(str(phase or "").strip().lower())
    if not stage:
        return

    for s_id, entry in list(times.items()):
        if s_id != stage and "started_at" in entry and "seconds" not in entry:
            entry["seconds"] = max(0.0, round(ts - float(entry["started_at"]), 1))

    cur = times.get(stage)
    if cur is None:
        times[stage] = {"started_at": ts}
    elif "started_at" not in cur:
        cur["started_at"] = ts


def _finalize_stages(job: dict, now: Optional[float] = None) -> None:
    """Is bittiginde veya durdugunda acik kalan asama sayacini kapatir (kilit altinda cagrilir)."""
    ts = time.time() if now is None else float(now)
    times = job.setdefault("stage_times", {})
    for entry in times.values():
        if isinstance(entry, dict) and "started_at" in entry and "seconds" not in entry:
            entry["seconds"] = max(0.0, round(ts - float(entry["started_at"]), 1))


class JobManager:
    """Kalici is kuyrugu: 1-3 paralel Colab oturumu + ayni proje cakisma kilidi."""

    KEEP = 50                # diskte tutulan son is sayisi
    KEEP_LINES = 200         # is basina saklanan son gunluk satiri
    MAX_WORKERS = 3          # ust sinir: en fazla 3 paralel Colab oturumu

    def __init__(self, workspace, runners: Optional[dict[str, Callable]] = None,
                 on_finish: Optional[Callable[[], None]] = None, path: Optional[Path] = None,
                 max_concurrent: Union[int, Callable[[], int]] = 1):
        self.ws = workspace
        self.runners = runners or {}
        self.on_finish = on_finish          # is bitince (orn. bakiye/oturum bilgisini tazelemek icin)
        self.path = path                    # is gecmisi dosyasi; None ise yalniz bellekte (testler)
        self._max_concurrent = max_concurrent
        self.lock = threading.Lock()
        self._cond = threading.Condition(self.lock)
        self.jobs: list[dict] = self._load()
        if getattr(workspace, "root", None):
            try:
                cu_ledger.backfill_from_jobs(Path(workspace.root), self.jobs)
            except Exception:  # noqa: BLE001
                pass
        self.threads: list[threading.Thread] = []
        for idx in range(self.MAX_WORKERS):
            t = threading.Thread(target=self._loop, name=f"studio-jobs-{idx + 1}", daemon=True)
            t.start()
            self.threads.append(t)
        self.thread = self.threads[0]

    def max_concurrent(self) -> int:
        try:
            raw = self._max_concurrent() if callable(self._max_concurrent) else self._max_concurrent
            val = int(raw or 1)
        except Exception:  # noqa: BLE001
            val = 1
        return max(1, min(self.MAX_WORKERS, val))

    def notify_concurrency_changed(self) -> None:
        """Ayarlarda `max_concurrent_sessions` artirildiginda siradaki isleri aninda uyandirir."""
        with self._cond:
            self._cond.notify_all()

    def _load(self) -> list[dict]:
        """Onceki calistirmanin is gecmisi. O sirada calisan / bekleyen isler 'yarida kaldi' olarak isaretlenir:
        program kapaninca yerel izleme durur; sanal makinedeki is kendi sure sinirina kadar surebilir."""
        if not self.path:
            return []
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        jobs = [j for j in data if isinstance(j, dict) and j.get("id") and j.get("kind")] if isinstance(data, list) else []
        now = time.time()
        for j in jobs:
            j.setdefault("lines", [])
            j.setdefault("history", [])
            j.setdefault("delivered", [])
            j.setdefault("stage_times", {})
            j.setdefault("session_started_at", None)
            j.setdefault("session_name", None)
            j.setdefault("gpu_rate", None)
            j.setdefault("cu_live", 0.0)
            j["cancel"] = False
            if j.get("state") in ("running", "queued"):
                was_running = j["state"] == "running"
                j.update(state="error", error_code="interrupted", finished_at=j.get("finished_at") or now, recorded=True,
                         error="Program kapandığında bu iş çalışıyordu." if was_running else "Program kapandığında bu iş sıradaydı; başlatılmadı.")
                j["lines"].append("HATA: program kapandi; is yarida kaldi" if was_running else "program kapandi; is baslatilmadi")
        return jobs[-self.KEEP:]

    def _save(self) -> None:
        """Kilit ALTINDA cagrilir. Yazma hatasi kuyrugu durdurmaz."""
        if not self.path:
            return
        rows = [{**{k: v for k, v in j.items() if k != "cancel"}, "lines": j["lines"][-self.KEEP_LINES:]}
                for j in self.jobs[-self.KEEP:]]
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
            tmp.replace(self.path)
        except (OSError, TypeError, ValueError):
            pass

    def submit(self, kind: str, project: str, params: dict) -> dict:
        if kind not in self.runners:
            raise ApiError(400, f"bilinmeyen is turu: {kind}")
        if project:
            self.ws.dir(project)
        for extra in params.get("projects") or []:
            self.ws.dir(extra)
        job = {"id": uuid.uuid4().hex[:12], "kind": kind, "project": project, "params": params,
               "projects": params.get("projects") or ([project] if project else []),
               "state": "queued", "lines": [], "status": None, "result": None, "error": None, "error_code": None,
               "gpu": None, "telemetry": None, "history": [], "delivered": [], "stage_times": {},
               "session_started_at": None, "session_name": None, "gpu_rate": None, "cu_live": 0.0,
               "created_at": time.time(), "started_at": None, "finished_at": None, "cancel": False}
        with self._cond:
            self.jobs.append(job)
            self._save()
            self._cond.notify_all()
        return self.public(job)

    def cancel(self, job_id: str) -> dict:
        with self.lock:
            job = next((j for j in self.jobs if j["id"] == job_id), None)
            if job is None:
                raise ApiError(404, "is yok")
            if job["state"] == "queued":
                job.update(state="cancelled", finished_at=time.time())
                self._save()
            elif job["state"] == "running":
                job["cancel"] = True       # dongu bir sonraki yoklamada oturumu kapatip cikar
        return self.public(job)

    def cancel_all(self) -> int:
        """Kapanis sirasinda siradaki tum isleri iptal eder, calisana durma isareti verir."""
        count = 0
        now = time.time()
        with self.lock:
            for job in self.jobs:
                if job["state"] == "queued":
                    job.update(state="cancelled", finished_at=now)
                    count += 1
                elif job["state"] == "running":
                    job["cancel"] = True
                    count += 1
            if count:
                self._save()
        return count

    def public(self, job: dict, since: int = 0) -> dict:
        out = {k: v for k, v in job.items() if k not in ("lines", "cancel", "recorded")}
        out["cancelling"] = bool(job["cancel"] and job["state"] == "running")
        out["line_count"] = len(job["lines"])
        out["lines"] = job["lines"][since:][-400:]
        return out

    def list(self) -> list[dict]:
        with self.lock:
            return [self.public(j, since=max(0, len(j["lines"]) - 30)) for j in self.jobs[-50:]]

    def get(self, job_id: str, since: int = 0) -> dict:
        with self.lock:
            job = next((j for j in self.jobs if j["id"] == job_id), None)
            if job is None:
                raise ApiError(404, "is yok")
            return self.public(job, since)

    def next_queued(self) -> Optional[dict]:
        """Siradaki (henuz baslamamis) ilk is; yoksa None."""
        with self.lock:
            j = next((j for j in self.jobs if j["state"] == "queued"), None)
            return {"kind": j["kind"], "project": j["project"], "params": dict(j["params"])} if j else None

    def running_count(self) -> int:
        with self.lock:
            return sum(1 for j in self.jobs if j["state"] == "running")

    def running_jobs(self) -> list[dict]:
        with self.lock:
            return [self.public(j, since=max(0, len(j["lines"]) - 30)) for j in self.jobs if j["state"] == "running"]

    def busy(self) -> bool:
        with self.lock:
            return any(j["state"] in ("queued", "running") for j in self.jobs)

    def record_delivered(self, project_dir: Path, path: Path, job_id: Optional[str] = None) -> None:
        """Uretim surerken inen her gorsel/video ciktisini ilgili aktif ise (job_id) canli onizleme olarak kaydeder."""
        if not path or not path.is_file():
            return
        ext = path.suffix.lower()
        if ext in (".mp4", ".mov", ".webm"):
            media_kind = "video"
        elif ext in (".png", ".jpg", ".jpeg", ".webp"):
            media_kind = "image"
        else:
            return
        proj_name = project_dir.name
        try:
            rel = path.resolve().relative_to(project_dir.resolve()).as_posix()
        except ValueError:
            rel = path.name
        try:
            url = self.ws.url(proj_name, path)
        except Exception:
            return
        item = {
            "id": path.stem,
            "project": proj_name,
            "name": path.name,
            "rel": rel,
            "url": url,
            "kind": media_kind,
            "bytes": path.stat().st_size,
            "ts": time.time(),
        }
        target_id = job_id or current_job_id()
        with self.lock:
            running = None
            if target_id:
                running = next((j for j in self.jobs if j["id"] == target_id), None)
            if running is None:
                running = next(
                    (j for j in reversed(self.jobs) if j["state"] == "running" and proj_name in _job_projects(j)),
                    None,
                )
            if running is None:
                running = next((j for j in reversed(self.jobs) if j["state"] == "running"), None)
            if running is None:
                return
            arr = running.setdefault("delivered", [])
            arr[:] = [x for x in arr if not (x.get("project") == proj_name and x.get("rel") == rel)]
            arr.append(item)
            if len(arr) > 120:
                del arr[:-120]

    def _pick_next_unlocked(self) -> Optional[dict]:
        """Kilit ALTINDA: kapasite ve proje cakisma kilidine uygun ilk siradaki isi secer."""
        running = [j for j in self.jobs if j["state"] == "running"]
        if len(running) >= self.max_concurrent():
            return None
        busy_projects: set[str] = set()
        has_projectless_running = False
        for r in running:
            rp = _job_projects(r)
            if rp:
                busy_projects.update(rp)
            else:
                has_projectless_running = True
        for j in self.jobs:
            if j["state"] != "queued":
                continue
            jp = _job_projects(j)
            if jp:
                if jp & busy_projects:
                    continue
            elif has_projectless_running:
                continue
            return j
        return None

    def _loop(self) -> None:
        while True:
            with self._cond:
                while True:
                    job = self._pick_next_unlocked()
                    if job is not None:
                        now = time.time()
                        job.update(state="running", started_at=now)
                        job.setdefault("stage_times", {})["session"] = {"started_at": now}
                        self._save()
                        break
                    self._cond.wait()
            self._run(job)

    def _run(self, job: dict) -> None:
        def say(line: str) -> None:
            with self.lock:
                job["lines"].append(str(line))

        def on_status(st: dict) -> None:
            with self.lock:
                job["status"] = {
                    k: v
                    for k, v in st.items()
                    if k not in ("telemetry", "info", "session_started_at", "session_name", "gpu_rate", "cu_live")
                }
                _record_stage(job, st.get("phase"), st.get("info"))
                if isinstance(st.get("session_started_at"), (int, float)):
                    job["session_started_at"] = float(st["session_started_at"])
                if isinstance(st.get("session_name"), str) and st["session_name"].strip():
                    job["session_name"] = st["session_name"].strip()
                if isinstance(st.get("gpu_rate"), (int, float)):
                    job["gpu_rate"] = float(st["gpu_rate"])
                if isinstance(st.get("cu_live"), (int, float)):
                    job["cu_live"] = round(float(st["cu_live"]), 3)
                if st.get("gpu"):
                    job["gpu"] = st["gpu"]
                t = st.get("telemetry")
                if t and t.get("t") != (job["telemetry"] or {}).get("t"):
                    job["telemetry"] = t
                    g = t.get("gpu") or {}
                    job["history"].append([t.get("t"), t.get("cpu"), t.get("ram_used"), g.get("vram_used"), g.get("util")])
                    del job["history"][:-90]

        final_patch: dict = {}
        prev_job_id = getattr(_CURRENT_JOB_ID, "id", None)
        _CURRENT_JOB_ID.id = job["id"]
        try:
            pdir = self.ws.dir(job["project"]) if job["project"] else self.ws.root
            res = self.runners[job["kind"]](pdir, job["params"], say, on_status, lambda: job["cancel"])
            failed = bool(res.get("failed") or res.get("error"))
            first = (res.get("failed") or [{}])[0].get("error") if res.get("failed") else None
            final_patch = dict(
                result=res, state="error" if failed else "done",
                error=res.get("error") or (_summarize_failed_error(first) if failed else None),
                error_code=classify_error(res.get("error") or first) if failed else None,
            )
        except (ProjectError, ColabError, RunError, ApiError) as e:
            final_patch = dict(
                state="cancelled" if job["cancel"] else "error", error=str(e),
                error_code="cancelled" if job["cancel"] else classify_error(str(e)),
            )
            say(f"HATA: {e}")
        except zlib.error as e:
            msg = (
                "Uygulama açıkken arka planda güncellendiği için motor ikilisi eski paketle uyumsuz kaldı "
                f"({e}). Lütfen Colab Video Studio'yu kapatıp (⌘Q) yeniden açın ve tekrar deneyin."
            )
            final_patch = dict(state="error", error=msg, error_code="restart_required")
            say(f"HATA: {msg}")
        except Exception as e:  # noqa: BLE001 - kuyruk hic durmamali
            tb_tail = traceback.format_exc().strip().splitlines()[-3:]
            final_patch = dict(state="error", error=f"beklenmeyen hata: {e!r}", error_code="unknown")
            say(f"HATA: {e!r}")
            for tb_line in tb_tail:
                say(f"  {tb_line}")
        finally:
            now = time.time()
            with self.lock:
                res_obj = final_patch.get("result") or job.get("result") or {}
                final_cu = float(res_obj.get("cu_spent") or 0.0) if isinstance(res_obj, dict) else 0.0
                if final_cu <= 0 and job.get("session_started_at") and job.get("gpu_rate"):
                    elapsed_open = max(0.0, now - float(job["session_started_at"]))
                    final_cu = round(max(float(job.get("cu_live") or 0.0), elapsed_open / 3600.0 * float(job["gpu_rate"])), 2)
                ledger_entries: list[tuple[str, float, int, str]] = []
                if final_cu > 0:
                    proj_list = job.get("projects") or ([job["project"]] if job.get("project") else [])
                    if proj_list:
                        share = final_cu / len(proj_list)
                        sec = int(res_obj.get("seconds") or 0) if isinstance(res_obj, dict) else 0
                        if sec <= 0 and job.get("started_at"):
                            sec = int(max(0, now - float(job["started_at"])))
                        gpu_val = job.get("gpu")
                        gpu_name = gpu_val.get("name", "") if isinstance(gpu_val, dict) else str(gpu_val or "")
                        for pname in proj_list:
                            ledger_entries.append((str(pname), share, sec, gpu_name))
            for pname, share, sec, gpu_name in ledger_entries:
                try:
                    cu_ledger.record_project_cu(
                        self.ws.dir(pname),
                        job_id=job["id"],
                        kind=job["kind"],
                        cu=share,
                        seconds=sec,
                        gpu=gpu_name,
                        ts=now,
                    )
                except Exception:  # noqa: BLE001
                    pass
            with self._cond:
                if final_patch:
                    job.update(final_patch)
                _finalize_stages(job, now)
                job["finished_at"] = now
                if final_cu > 0:
                    job["cu_live"] = round(final_cu, 2)
                self._save()
                self._cond.notify_all()
            _CURRENT_JOB_ID.id = prev_job_id
            if self.on_finish:
                try:
                    self.on_finish()
                except Exception:  # noqa: BLE001
                    pass
