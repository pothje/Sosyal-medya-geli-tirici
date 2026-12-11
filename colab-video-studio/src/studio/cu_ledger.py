"""Proje bazli kalici Colab kredi (CU) defteri (05_outputs/.cu_ledger.json).

`jobs.json` yalnizca son 50 isi tutar; uzun vadede projelerin harcadigi toplam CU bilgisini
kaybetmemek icin her tamamlanan/hatali isin kredi harcamasi projenin kendi klasorune yazilir.
"""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Iterable

from .project import DELIVER_DIR

LEDGER_REL = Path(DELIVER_DIR).parent / ".cu_ledger.json"  # 05_outputs/.cu_ledger.json
_LOCK = threading.Lock()


def ledger_path(project_dir: Path) -> Path:
    return Path(project_dir) / LEDGER_REL


def _load_unlocked(path: Path) -> dict:
    if not path.is_file():
        return {"total_cu": 0.0, "runs": []}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"total_cu": 0.0, "runs": []}
    if not isinstance(data, dict):
        return {"total_cu": 0.0, "runs": []}
    runs = data.get("runs") if isinstance(data.get("runs"), list) else []
    total = round(sum(float(r.get("cu") or 0.0) for r in runs if isinstance(r, dict)), 2)
    return {"total_cu": total, "runs": runs}


def read_project_cu(project_dir: Path) -> float:
    """Projenin kayitli toplam kredi harcamasini dondurur (yoksa 0.0)."""
    p = ledger_path(project_dir)
    with _LOCK:
        return _load_unlocked(p)["total_cu"]


def record_project_cu(
    project_dir: Path,
    job_id: str,
    kind: str,
    cu: float,
    seconds: int = 0,
    gpu: str = "",
    ts: float | None = None,
) -> float:
    """Proje defterine job_id bazli tekil (idempotent) kredi kaydi ekler ve yeni toplami dondurur."""
    val = float(cu or 0.0)
    if val <= 0 or not job_id:
        return read_project_cu(project_dir)
    p = ledger_path(project_dir)
    with _LOCK:
        data = _load_unlocked(p)
        runs: list[dict] = data["runs"]
        if any(isinstance(r, dict) and r.get("job_id") == job_id for r in runs):
            return data["total_cu"]
        runs.append({
            "job_id": str(job_id),
            "kind": str(kind or ""),
            "cu": round(val, 3),
            "seconds": int(seconds or 0),
            "gpu": str(gpu or ""),
            "ts": round(float(ts if ts is not None else time.time()), 1),
        })
        total = round(sum(float(r.get("cu") or 0.0) for r in runs if isinstance(r, dict)), 2)
        payload = {"total_cu": total, "runs": runs}
        try:
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp = p.with_suffix(".tmp")
            tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            tmp.replace(p)
        except OSError:
            pass
        return total


def backfill_from_jobs(workspace_root: Path, jobs: Iterable[dict]) -> None:
    """Onceki `jobs.json` kayitlarindaki `cu_spent` degerlerini proje defterlerine aktarir."""
    root = Path(workspace_root)
    if not root.is_dir():
        return
    for j in jobs:
        if not isinstance(j, dict):
            continue
        job_id = str(j.get("id") or "")
        if not job_id:
            continue
        res = j.get("result") or {}
        if not isinstance(res, dict):
            continue
        cu = float(res.get("cu_spent") or 0.0)
        if cu <= 0:
            continue
        raw_projects = j.get("projects") or ([j["project"]] if j.get("project") else [])
        proj_names = [str(p) for p in raw_projects if p]
        if not proj_names:
            continue
        share = cu / len(proj_names)
        sec = int(res.get("seconds") or 0)
        gpu_val = j.get("gpu")
        gpu_name = (
            gpu_val.get("name", "") if isinstance(gpu_val, dict) else str(gpu_val or "")
        )
        ts_val = j.get("finished_at") or j.get("created_at")
        for pname in proj_names:
            pdir = root / pname
            if pdir.is_dir():
                record_project_cu(
                    pdir,
                    job_id=job_id,
                    kind=str(j.get("kind") or ""),
                    cu=share,
                    seconds=sec,
                    gpu=gpu_name,
                    ts=float(ts_val) if isinstance(ts_val, (int, float)) else None,
                )
