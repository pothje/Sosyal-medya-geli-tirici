"""Uretim kayitlari: biten her isin ozeti (sure, harcanan kredi, kac cikti) ve proje bazinda ne uretildigi.

Kayitlar <ayar klasoru>/runs.jsonl dosyasinda durur (satir basina bir is). Yalniz yerelde tutulur.
"""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Optional

from . import settings as settings_mod

RUNS_FILE = "runs.jsonl"
MAX_RUNS = 400


def _path(path: Optional[Path] = None) -> Path:
    return path or settings_mod.config_dir() / RUNS_FILE


def summarize(job: dict) -> dict:
    """Bir is kaydindan (JobManager) kalici ozet cikarir."""
    res = job.get("result") or {}
    gpu = job.get("gpu")
    done = [str(x) for x in res.get("done") or []]
    renders = sum(1 for x in done if x.startswith("render:"))
    if job.get("kind") == "render":
        renders = len(done)
    started, finished = job.get("started_at"), job.get("finished_at")
    vram = [r[3] for r in job.get("history") or [] if len(r) > 3 and r[3] is not None]
    return {
        "id": job.get("id"), "kind": job.get("kind"), "projects": list(job.get("projects") or []),
        "state": job.get("state"), "started_at": started, "finished_at": finished,
        "seconds": round(finished - started) if started and finished else None,
        "cu_spent": res.get("cu_spent"),
        "gpu": gpu.get("name") if isinstance(gpu, dict) else gpu,
        "vram_gb": gpu.get("vram_gb") if isinstance(gpu, dict) else None,
        "peak_vram_gb": round(max(vram), 1) if vram else None,
        "clips": len(done) - renders, "renders": renders, "failed": len(res.get("failed") or []),
        "outputs": done[:60],
    }


def record(job: dict, path: Optional[Path] = None) -> Optional[dict]:
    if job.get("kind") == "review" or not job.get("started_at"):
        return None
    row = summarize(job)
    p = _path(path)
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        lines = p.read_text(encoding="utf-8").splitlines() if p.is_file() else []
        if any(f'"id": "{row["id"]}"' in ln for ln in lines[-20:]):
            return row
        lines.append(json.dumps(row, ensure_ascii=False))
        tmp = p.with_suffix(".tmp")
        tmp.write_text("\n".join(lines[-MAX_RUNS:]) + "\n", encoding="utf-8")
        tmp.replace(p)
    except OSError:
        pass
    return row


def runs(limit: int = 60, path: Optional[Path] = None) -> list[dict]:
    try:
        lines = _path(path).read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    out = []
    for ln in lines[-limit:]:
        try:
            row = json.loads(ln)
        except ValueError:
            continue
        if isinstance(row, dict) and row.get("id"):
            out.append(row)
    return out


def totals(rows: list[dict], now: Optional[float] = None) -> dict:
    now = now or time.time()

    def agg(rs: list[dict]) -> dict:
        return {"runs": len(rs), "clips": sum(r.get("clips") or 0 for r in rs), "renders": sum(r.get("renders") or 0 for r in rs),
                "seconds": sum(r.get("seconds") or 0 for r in rs), "cu": round(sum(r.get("cu_spent") or 0 for r in rs), 2)}

    return {"all": agg(rows), "week": agg([r for r in rows if (r.get("finished_at") or 0) > now - 7 * 86400])}


def production(ws) -> list[dict]:
    """Calisma alanindaki her projede diskte ne var: hazir klip/render sayisi, video suresi, uretim suresi."""
    out = []
    for name in ws.names():
        try:
            d = ws.detail(name)
        except Exception:  # noqa: BLE001 - bozuk proje listeyi dusurmesin
            continue
        shots, renders, photos = d.get("shots") or [], d.get("renders") or [], d.get("photos") or []
        ready = [s for s in shots if s.get("output") and not s["output"].get("stale")]
        gen = [s["output"]["gen_seconds"] for s in ready if s["output"].get("gen_seconds")]
        r_ready = [r for r in renders if r.get("state") == "fresh"]
        p_ready = [p for p in photos if p.get("state") == "fresh"]
        if not shots and not renders and not photos:
            continue
        model_name = (d.get("model") or {}).get("display_name") or (d.get("photo_model") or {}).get("name")
        out.append({
            "name": name, "model": model_name,
            "clips_ready": len(ready), "clips_total": len(shots),
            "photos_ready": len(p_ready), "photos_total": len(photos),
            "video_seconds": round(sum(s.get("seconds") or 0 for s in ready), 1),
            "gen_seconds": round(sum(gen)), "avg_gen_seconds": round(sum(gen) / len(gen)) if gen else None,
            "renders_ready": len(r_ready), "renders_total": len(renders),
            "render_seconds": round(sum(r.get("seconds") or 0 for r in r_ready)),
        })
    return out
