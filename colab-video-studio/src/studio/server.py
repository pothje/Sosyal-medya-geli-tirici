"""Arayuzun konustugu yerel motor servisi (yalniz 127.0.0.1).

  studio serve [--workspace KLASOR] [--port 8765] [--ui KLASOR] [--dev]

JSON API (/api/...), proje dosyalari (/files/<proje>/<yol>) ve derlenmis arayuz (/) ayni adresten
sunulur. Uretim/render isleri tek sirali bir kuyrukta calisir: ayni anda tek Colab oturumu.

Guvenlik: servis yalniz geri-dongu adresini dinler; Host basligi denetlenir (DNS rebinding),
her istek oturum cerezindeki ya da X-Studio-Token basligindaki anahtari tasimak zorundadir
(anahtar yalniz bu adresten sunulan sayfaya verilir), yazma isteklerinde Origin de denetlenir.
Aksi halde acik bir web sayfasi localhost'a istek atip kullanicinin kredisini harcatabilirdi.
"""
from __future__ import annotations

import base64
import io
import json
import mimetypes
import os

mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/avif", ".avif")
mimetypes.add_type("font/woff2", ".woff2")
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import parse_qs, unquote, urlsplit

from . import __version__ as VERSION
from . import cu_ledger
from . import edit as edit_mod
from . import estimate as estimate_mod
from .bundle import draft_project, make_plan, split_draft_id
from .catalog import ADAPTERS, PHOTO_ADAPTERS, get_adapter
from .colab import CliDriver, ColabError
from .orchestrator import (
    KEEPER,
    NO_CAPACITY,
    RunError,
    get_active_session,
    get_active_sessions,
    load_index,
    pending_jobs,
    resume_active_session,
    run_projects,
    save_index,
)
from .project import (DELIVER_DIR, DRAFT_DIR, KEYFRAME_DIR, MODE_INPUTS, PROJECT_FILE, RENDER_DIR, SEARCH_DIRS, Project, ProjectError,
                      ensure_layout, load_project, photo_final, photo_target, search_kind_for)
from . import photo as photo_mod
from . import product_catalog
from . import retouch_ai
from . import accounts, backup, feedback
from . import schedule as schedule_mod
from . import stats as stats_mod
from . import optimizer as optimizer_mod
from . import system_audit as system_audit_mod
from . import render as render_mod
from . import settings as settings_mod
from . import spec_store
from . import library as library_mod
from .library import AssetLibrary, LibraryError
from . import scene_builder as scene_builder_mod
from . import qc_check as qc_mod
from . import video_composite as vcomp_mod
from . import history as history_mod
from . import video_post as vpost_mod
from . import colab_media as colab_media_mod
from . import etsy_export as etsy_export_mod
from . import etsy_prep as etsy_prep_mod
from . import puzzle_specs as puzzle_specs_mod
from . import fs_native as fs_native_mod
from . import local_blender as local_blender_mod
from . import overlay_gen as overlay_gen_mod
from . import director as director_mod
from . import fabric_wrap as fabric_wrap_mod
from . import staging as staging_mod
from . import miniapps as miniapps_mod
from . import smart_mask as smart_mask_mod
from . import soul_id as soul_id_mod
from . import voiceover as voiceover_mod
from . import clip_chain as clip_chain_mod
from . import click_to_ad as click_to_ad_mod
from . import cloud_api as cloud_api_mod
from .ai import AIError, StudioAI
from .adapters import qwen_edit as qwen_edit_mod
from .adapters import infinitetalk as infinitetalk_mod
from .claude_link import (
    MCP_NAME,
    REVIEW_TIMEOUT_S,
    REVIEW_TOOLS,
    ClaudeLink,
    claude_exe,
    mcp_command,
    review_prompt,
    run_review as _run_review,
)
from .jobs import JobManager
from .lint import (
    ERROR_PATTERNS,
    GUIDE_FILE,
    ApiError,
    classify_error,
    is_photo_only,
    lint_project,
    profile_repos,
    project_errors,
    write_guide,
)

NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$")
FILE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-. ]{0,120}$")
ASSET_KINDS = {
    "designs": ("04_assets/designs", (".png", ".jpg", ".jpeg", ".webp")),
    "deliverables": (DELIVER_DIR, (".jpg", ".jpeg", ".png", ".webp")),
    "keyframes": ("04_assets/keyframes", (".png", ".jpg", ".jpeg", ".webp")),
    "references": ("04_assets/references", (".png", ".jpg", ".jpeg", ".webp")),
    "control": ("04_assets/blender_graybox", (".mp4", ".mov", ".webm")),
    "blender_videos": ("05_outputs/blender", (".mp4", ".mov", ".webm")),
    "scenes": ("04_assets/blender_scenes", (".blend",)),
    "audio": (edit_mod.AUDIO_DIR, edit_mod.AUDIO_EXT),
}
_INTERNAL_RETOUCH_RE = re.compile(r"^retouch_.+_(?:base|mask)_\d{8}_\d{6}_[a-f0-9]+\.png$", re.I)
_SHA_CACHE: dict[tuple[str, int, int], str] = {}


def _fast_sha256(path: Path) -> str:
    import hashlib
    st = path.stat()
    key = (str(path.resolve()), st.st_size, st.st_mtime_ns)
    hit = _SHA_CACHE.get(key)
    if hit:
        return hit
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(1 << 18):
            h.update(chunk)
    dig = h.hexdigest()
    if len(_SHA_CACHE) > 2048:
        _SHA_CACHE.clear()
    _SHA_CACHE[key] = dig
    return dig
MAX_UPLOAD = 500 * 1024 * 1024
MAX_JSON = 8 * 1024 * 1024


# -- calisma alani -------------------------------------------------------------
class Workspace:
    """Projelerin durdugu klasor: <kok>/<proje>/project.json"""

    def __init__(self, root: str | Path):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def dir(self, name: str) -> Path:
        if not NAME_RE.match(name or ""):
            raise ApiError(400, f"gecersiz proje adi: {name!r}")
        d = self.root / name
        if not (d / PROJECT_FILE).is_file() and not (d / render_mod.SCENE_DIR).is_dir():
            raise ApiError(404, f"proje yok: {name}")
        return d

    def url(self, name: str, path: Path) -> str:
        rel = path.resolve().relative_to((self.root / name).resolve()).as_posix()
        return f"/files/{name}/{rel}?v={int(path.stat().st_mtime)}"

    def names(self) -> list[str]:
        return sorted(d.name for d in self.root.iterdir()
                      if d.is_dir() and NAME_RE.match(d.name) and (d / PROJECT_FILE).is_file())

    def summary(self, name: str) -> dict:
        d = self.root / name
        out = {"name": name, "valid": True, "model": None, "width": None, "height": None,
               "shots": 0, "rendered": 0, "thumb": None, "updated_at": (d / PROJECT_FILE).stat().st_mtime}
        try:
            raw = json.loads((d / PROJECT_FILE).read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {**out, "valid": False}
        index = load_index(d)
        shots = raw.get("shots") or []
        out.update(model=raw.get("model", "minimax_h3"), width=raw.get("width"), height=raw.get("height"),
                   shots=len(shots),
                   rendered=sum(1 for s in shots if isinstance(s, dict) and (d / RENDER_DIR / f"{s.get('id')}.mp4").is_file()))
        if index:
            out["updated_at"] = max(out["updated_at"], (d / RENDER_DIR / "index.json").stat().st_mtime)
        frames = sorted((d / KEYFRAME_DIR).glob("*.png")) + sorted((d / KEYFRAME_DIR).glob("*.jpg")) + sorted((d / KEYFRAME_DIR).glob("*.webp"))
        deliver_dir = d / DELIVER_DIR
        delivers = (sorted(deliver_dir.glob("*.jpg")) + sorted(deliver_dir.glob("*.png")) + sorted(deliver_dir.glob("*.webp"))) if deliver_dir.is_dir() else []
        refs_dir = d / "04_assets" / "references"
        refs = (sorted(f for f in refs_dir.glob("*") if f.is_file() and f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and not _INTERNAL_RETOUCH_RE.match(f.name))) if refs_dir.is_dir() else []
        visual_pool = delivers or frames or refs
        if visual_pool:
            out["thumb"] = self.url(name, visual_pool[0])
            if len(visual_pool) <= 4:
                picked = visual_pool
            else:
                step = (len(visual_pool) - 1) / 3.0
                picked = [visual_pool[round(i * step)] for i in range(4)]
            out["thumbs"] = [self.url(name, p) for p in picked]
        else:
            out["thumbs"] = []
        model_id = str(raw.get("model") or "")
        if model_id in ADAPTERS:
            out["model_label"] = get_adapter(model_id).MANIFEST.get("display_name") or model_id
        elif is_photo_only(model_id):
            try:
                out["model_label"] = photo_info(model_id).get("name") or model_id
            except Exception:
                out["model_label"] = model_id
        else:
            out["model_label"] = model_id
        # Kart katmanlari: final klip, kare, graybox/derinlik videosu
        clips = [d / RENDER_DIR / f"{s.get('id')}.mp4" for s in shots if isinstance(s, dict)]
        clips = [c for c in clips if c.is_file()]
        gray = sorted((d / "04_assets" / "blender_graybox").glob("*.mp4")) if (d / "04_assets" / "blender_graybox").is_dir() else []
        out["layers"] = {"final": self.url(name, clips[0]) if clips else None, "frame": out["thumb"],
                         "graybox": self.url(name, gray[0]) if gray else None}
        out["purpose"] = raw.get("delivery") or None
        out["pending_shots"] = out["pending_renders"] = out["pending_photos"] = 0
        out["photos"] = len(raw.get("photos") or [])
        out["ready_photos"] = 0
        out["photo_only"] = is_photo_only(str(raw.get("model")))
        out["scenes"] = len(list((d / render_mod.SCENE_DIR).glob("*.blend"))) if (d / render_mod.SCENE_DIR).is_dir() else 0
        out["renders"] = 0
        out["cu_spent_total"] = cu_ledger.read_project_cu(d)
        try:
            project = load_project(d)
            if out["scenes"]:
                outs = render_mod.planned_outputs(d, render_options(), project)
                rindex = render_mod.load_index(d)
                out["renders"] = len(outs)
                out["pending_renders"] = sum(1 for o in outs if not render_mod.is_fresh(d, o, rindex))
            if project.photos:
                fresh = photo_mod.photo_freshness(d, project, load_index(d, photo_mod.OUT_DIR))
                out["pending_photos"] = sum(1 for info in fresh.values() if not info["fresh"])
                out["ready_photos"] = max(0, len(project.photos) - out["pending_photos"])
            if out["photo_only"]:                    # fotograf projesi: video plani yok, bu bir hata degil
                return out
            try:
                plan = make_plan(d, project)
                out["pending_shots"] = len(pending_jobs(d, plan))
            except ProjectError:
                out["pending_shots"] = sum(1 for s in project.shots if not (d / RENDER_DIR / f"{s.id}.mp4").is_file())
        except (ProjectError, KeyError):
            out["valid"] = False
        return out

    def _assets(self, name: str, d: Path) -> dict:
        res = {}
        for kind, (rel, exts) in ASSET_KINDS.items():
            folder = d / rel
            files = sorted(
                f for f in folder.glob("*")
                if f.is_file() and f.suffix.lower() in exts
                and not (kind == "references" and _INTERNAL_RETOUCH_RE.match(f.name))
            ) if folder.is_dir() else []
            items = []
            for f in files:
                entry: dict = {"name": f.name, "path": f"{rel}/{f.name}", "url": self.url(name, f), "bytes": f.stat().st_size}
                if kind == "audio":
                    dur_s = voiceover_mod.fast_audio_duration(f)
                    if dur_s is not None:
                        entry["duration_s"] = dur_s
                items.append(entry)
            res[kind] = items
        return res

    def list_all_videos(self) -> list[dict]:
        """Çalışma alanındaki TÜM projelerdeki hazır klipleri, taslakları ve sürüm geçmişi videolarını listeler (0 CU)."""
        items: list[dict] = []
        for pname in self.names():
            d = self.root / pname
            try:
                raw = json.loads((d / PROJECT_FILE).read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            model_id = str(raw.get("model") or "")
            shots_meta: dict[str, dict] = {}
            for s in raw.get("shots") or []:
                if isinstance(s, dict) and s.get("id"):
                    shots_meta[str(s["id"])] = s

            # 1) Her shot icin degismez surum gecmisi + aktif cikti
            seen_sids: set[str] = set()
            renders_dir = d / RENDER_DIR
            render_files = (
                sorted(f for f in renders_dir.glob("*.mp4") if f.is_file() and not f.name.endswith("__raw.mp4"))
                if renders_dir.is_dir()
                else []
            )
            all_sids = list(shots_meta.keys()) + [f.stem for f in render_files if f.stem not in shots_meta]
            for sid in all_sids:
                if sid in seen_sids:
                    continue
                seen_sids.add(sid)
                smeta = shots_meta.get(sid) or {}
                sname = str(smeta.get("name") or sid)
                hist = history_mod.list_shot_history(d, sid, url_fn=lambda p, _pn=pname: self.url(_pn, p))
                total_h = len(hist)
                if hist:
                    for idx, h in enumerate(hist):
                        if not h.get("url"):
                            continue
                        v_num = total_h - idx
                        items.append({
                            "id": f"{pname}::{sid}::{h['run_id']}",
                            "project": pname,
                            "shot_id": sid,
                            "shot_name": sname,
                            "run_id": h["run_id"],
                            "version_label": f"v{v_num}",
                            "kind": "version",
                            "active": bool(h.get("active")),
                            "model": h.get("model") or model_id,
                            "preset": h.get("preset") or smeta.get("preset"),
                            "steps": h.get("steps") or smeta.get("steps"),
                            "seed": h.get("seed") if h.get("seed") is not None else smeta.get("seed"),
                            "realism_people": h.get("realism_people"),
                            "upscale_2k": h.get("upscale_2k"),
                            "audio_lock": bool(h.get("audio_lock")),
                            "note": str(h.get("note") or ""),
                            "prompt": str(h.get("full_prompt") or h.get("prompt") or smeta.get("prompt") or ""),
                            "created_at": h.get("created_at"),
                            "mtime": (d / RENDER_DIR / f"{sid}.mp4").stat().st_mtime if h.get("active") and (d / RENDER_DIR / f"{sid}.mp4").is_file() else 0.0,
                            "url": h["url"],
                        })
                else:
                    clip = renders_dir / f"{sid}.mp4"
                    if clip.is_file():
                        st = clip.stat()
                        items.append({
                            "id": f"{pname}::{sid}::current",
                            "project": pname,
                            "shot_id": sid,
                            "shot_name": sname,
                            "run_id": None,
                            "version_label": "Aktif",
                            "kind": "current",
                            "active": True,
                            "model": model_id,
                            "preset": smeta.get("preset"),
                            "steps": smeta.get("steps"),
                            "seed": smeta.get("seed"),
                            "realism_people": smeta.get("realism_people"),
                            "upscale_2k": smeta.get("upscale_2k"),
                            "audio_lock": bool(smeta.get("audio_lock")),
                            "note": "",
                            "prompt": str(smeta.get("prompt") or ""),
                            "created_at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(st.st_mtime)),
                            "mtime": st.st_mtime,
                            "url": self.url(pname, clip),
                        })

            # 2) Taslaklar (05_outputs/drafts/*.mp4)
            drafts_dir = d / DRAFT_DIR
            if drafts_dir.is_dir():
                for df in sorted(drafts_dir.glob("*.mp4")):
                    if not df.is_file():
                        continue
                    st = df.stat()
                    parsed = split_draft_id(df.stem)
                    sid = parsed[0] if parsed else df.stem
                    dseed = parsed[1] if parsed else None
                    smeta = shots_meta.get(sid) or {}
                    items.append({
                        "id": f"{pname}::draft::{df.stem}",
                        "project": pname,
                        "shot_id": sid,
                        "shot_name": str(smeta.get("name") or sid),
                        "run_id": None,
                        "version_label": f"Taslak #{dseed}" if dseed is not None else "Taslak",
                        "kind": "draft",
                        "active": False,
                        "model": model_id,
                        "preset": "draft",
                        "steps": None,
                        "seed": dseed,
                        "realism_people": False,
                        "upscale_2k": False,
                        "audio_lock": False,
                        "note": "",
                        "prompt": str(smeta.get("prompt") or ""),
                        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(st.st_mtime)),
                        "mtime": st.st_mtime,
                        "url": self.url(pname, df),
                    })
        items.sort(key=lambda x: (str(x.get("created_at") or ""), float(x.get("mtime") or 0.0)), reverse=True)
        return items

    def detail(self, name: str) -> dict:
        d = self.dir(name)
        out: dict = {"name": name, "dir": str(d), "valid": False, "errors": [], "project": None, "model": None,
                     "shots": [], "photos": [], "scenes": [], "assets": self._assets(name, d), "notes": feedback.load(d),
                     "cu_spent_total": cu_ledger.read_project_cu(d)}
        scene_dir = d / render_mod.SCENE_DIR
        out["scenes"] = [{"name": f.stem, "bytes": f.stat().st_size}
                         for f in (sorted(scene_dir.glob("*.blend")) if scene_dir.is_dir() else [])]
        out["renders"] = []
        try:
            out["project"] = json.loads((d / PROJECT_FILE).read_text(encoding="utf-8"))
        except FileNotFoundError:
            out["errors"] = ["project.json yok (yalniz Blender sahneleri var)"]
            try:
                out["renders"] = self._renders(name, d, None)
            except ProjectError:
                pass
            return out
        except json.JSONDecodeError as e:
            out["errors"] = [f"project.json gecerli JSON degil: {e}"]
            return out
        raw_model = str((out["project"] or {}).get("model") or "").strip()
        if raw_model and raw_model in ADAPTERS:
            out["model"] = model_info(raw_model)
        try:
            project = load_project(d)
        except ProjectError as e:
            out["errors"] = str(e).splitlines()
            return out
        try:
            out["renders"] = self._renders(name, d, project)
        except ProjectError as e:
            out["errors"] += str(e).splitlines()
        out["photos"] = self._photos(name, d, project, {r["target"] for r in out["renders"]})
        active_photo_ad = photo_mod.photo_adapter(project)
        out["photo_model"] = photo_info(active_photo_ad.NAME)
        if project.photos or is_photo_only(project.model):
            out["errors"] += active_photo_ad.validate(project)
        if is_photo_only(project.model):
            out["photo_only"] = True
            if project.shots:
                out["errors"] += project_errors(project)[:1]
            out.update(valid=not out["errors"], awaiting_render=[], final=None)
            return out
        adapter = get_adapter(project.model) if project.model in ADAPTERS else None
        if adapter is None:
            out["errors"] = [f"bilinmeyen model: {project.model}"]
            return out
        m = adapter.MANIFEST
        out["model"] = model_info(project.model)
        fps = project.fps or m["constraints"]["fps"]
        index = load_index(d)
        pending: set[str] = set()
        # Henuz render edilmemis Blender ciktisindan gelecek girdiler eksik sayilmaz: once render alinir.
        targets = {r["target"]: r["id"] for r in out["renders"]}
        targets.update({photo_target(p): p.id for p in project.photos})      # fotograf modelinden gelecek kareler de
        targets.update({photo_final(p): p.id for p in project.photos if photo_mod.deliverable_needed(p)})
        shot_inputs_view: dict[str, dict] = {}
        awaiting: set[str] = set()
        blocked = False
        for s in project.shots:
            inputs = {}
            for key, ref in s.frames().items():
                if not ref:
                    continue
                cands = [ref] + [f"{sd}/{ref}" for sd in SEARCH_DIRS[search_kind_for(key)]]
                path = next((d / c for c in cands if (d / c).is_file()), None)
                inputs[key] = {"ref": ref, "exists": path is not None, "url": self.url(name, path) if path else None,
                               "render": None if path else next((targets[c] for c in cands if c in targets), None)}
            shot_inputs_view[s.id] = inputs
            missing = [i for i in inputs.values() if not i["exists"]]
            if missing and all(i["render"] for i in missing):
                awaiting.add(s.id)
            elif missing:
                blocked = True
        try:
            plan = make_plan(d, project)
            pending = {j.id for j in pending_jobs(d, plan)}
            out["valid"] = True
            out["download"] = download_sizes(adapter, plan.profile, project, pending)
            out["estimate"] = run_estimates(adapter, plan.profile, project, pending, index)
        except ProjectError as e:
            errs = adapter.validate(project) if awaiting and not blocked else None
            if errs == []:
                # Tek engel render: hata degil. Tahminler, render'dan sonra uretilecek shot'lar icin verilir.
                eff_fn = getattr(adapter, "effective_profile", None)
                profile = eff_fn(project, "40", None) if callable(eff_fn) else adapter.profile_for("40", None)
                todo = awaiting | {s.id for s in project.shots if s.id not in index}
                out["download"] = download_sizes(adapter, profile, project, todo)
                out["estimate"] = run_estimates(adapter, profile, project, todo, index)
            else:
                out["errors"] += str(e).splitlines()
        out["awaiting_render"] = sorted(awaiting)
        drafts = draft_views(self, name, d, project)
        out["final"] = final_view(self, name, d)
        for s in project.shots:
            inputs = shot_inputs_view[s.id]
            mp4 = d / RENDER_DIR / f"{s.id}.mp4"
            n = s.length or m["constraints"]["default_frames"]
            state = "awaiting_render" if s.id in awaiting else \
                    "missing_input" if any(not i["exists"] for i in inputs.values()) else \
                    "pending" if (not out["valid"] or s.id in pending) else "fresh"
            rec = index.get(s.id) or {}
            raw_mp4 = d / RENDER_DIR / f"{s.id}__raw.mp4"
            out["shots"].append({
                "id": s.id, "state": state, "frames": n, "seconds": round(n / fps, 2),
                "settings": {**adapter_settings(adapter, project, s)}, "inputs": inputs,
                "output": {
                    "url": self.url(name, mp4),
                    "bytes": mp4.stat().st_size,
                    "created_at": rec.get("created_at"),
                    "gen_seconds": rec.get("seconds"),
                    "stale": s.id in pending,
                    "raw_url": self.url(name, raw_mp4) if raw_mp4.is_file() else None,
                    "qc": qc_mod.load_qc_report(mp4),
                } if mp4.is_file() else None,
                "drafts": drafts.get(s.id, []),
            })
        return out

    def _photos(self, name: str, d: Path, project: Project, render_targets: set[str]) -> list[dict]:
        """Fotograf kayitlari ve durumlari. Salt-okunur: .cache yazmaz, L4/A100 profil uyumlu, girdi sha denetimli."""
        res = []
        index = load_index(d, photo_mod.OUT_DIR)
        photo_drafts = photo_draft_views(self, name, d, project)
        fresh_map = photo_mod.photo_freshness(d, project, index)
        for p in project.photos:
            inputs = []
            for key, ref, kind in photo_mod.entries(p):
                cands = [ref] + [f"{sd}/{ref}" for sd in SEARCH_DIRS[kind]]
                path = next((d / c for c in cands if (d / c).is_file()), None)
                inputs.append({"key": key, "ref": ref, "exists": path is not None,
                               "url": self.url(name, path) if path else None,
                               "render": path is None and any(c in render_targets for c in cands),
                               "photo": photo_mod.chain_source(project, p, ref)})       # onceki kareden gelir (zincir)
            missing = [i for i in inputs if not i["exists"] and not i["photo"]]
            target = d / photo_target(p)
            finfo = fresh_map.get(p.id) or {}
            state, error = "pending", None
            stale_reason: Optional[str] = None
            if missing:
                state = "awaiting_render" if all(i["render"] for i in missing) else "missing_input"
                stale_reason = "Blender render bekliyor" if state == "awaiting_render" else "Girdi dosyası eksik"
            else:
                state = "fresh" if finfo.get("fresh") else "pending"
                if state != "fresh":
                    stale_reason = finfo.get("reason")
                    if finfo.get("error") and not any(q for q in res if q["state"] in ("awaiting_render", "missing_input")):
                        error = finfo.get("error")
            rec = index.get(p.id) or {}
            final = d / photo_final(p)
            retouch_view = None
            if p.retouch is not None:
                bp = next((d / c for c in [p.retouch.base, *(f"{sd}/{p.retouch.base}" for sd in SEARCH_DIRS["first"])] if (d / c).is_file()), None)
                mp = next((d / c for c in [p.retouch.mask, *(f"{sd}/{p.retouch.mask}" for sd in SEARCH_DIRS["first"])] if (d / c).is_file()), None)
                retouch_view = {
                    "queued": state == "pending",
                    "instruction": p.retouch.instruction,
                    "base": p.retouch.base,
                    "mask": p.retouch.mask,
                    "base_url": self.url(name, bp) if bp else None,
                    "mask_url": self.url(name, mp) if mp else None,
                    "grow": p.retouch.grow,
                    "denoise": p.retouch.denoise,
                    "refs": list(p.retouch.refs),
                }
            res.append({"id": p.id, "name": p.name, "state": state, "stale_reason": stale_reason,
                        "profile": finfo.get("profile") or rec.get("profile"), "error": error, "inputs": inputs,
                        "target": photo_target(p), "boxes": len(p.boxes), "overlays": len(p.overlays),
                        "restore": bool(p.restore), "retouch": retouch_view,
                        "final_url": self.url(name, final) if photo_mod.deliverable_needed(p) and final.is_file() else None,
                        "url": self.url(name, target) if target.is_file() else None,
                        "versions": self._photo_versions(name, d, p, rec, retouch_view),
                        "drafts": photo_drafts.get(p.id, []),
                        "created_at": rec.get("created_at"), "gen_seconds": rec.get("seconds")})
        return res

    def _retouch_history_path(self, d: Path) -> Path:
        return d / KEYFRAME_DIR / ".retouch_history.json"

    def _load_retouch_history(self, d: Path) -> dict[str, list[dict]]:
        p = self._retouch_history_path(d)
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            return raw if isinstance(raw, dict) else {}
        except (OSError, json.JSONDecodeError):
            return {}

    def _record_retouch_history(self, d: Path, photo_id: str, entry: dict) -> None:
        hist = self._load_retouch_history(d)
        rows = hist.setdefault(photo_id, [])
        key = (entry.get("base"), entry.get("mask"), entry.get("instruction"))
        if not any((r.get("base"), r.get("mask"), r.get("instruction")) == key for r in rows):
            rows.append(entry)
            hist[photo_id] = rows[-25:]
            p = self._retouch_history_path(d)
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp = p.with_suffix(".tmp")
            tmp.write_text(json.dumps(hist, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(p)

    def _photo_versions(self, name: str, d: Path, p, rec: dict, retouch_view: Optional[dict]) -> list[dict]:
        """Bir fotografin tum surumlerini (aktif + _old arsivi + rotus oncesi) yinelenmeden listeler."""
        target = d / photo_target(p)
        if not target.is_file():
            return []
        hist = self._load_retouch_history(d).get(p.id, [])
        # Maske ve talimat bilgisini base dosyasinin ozetiyle iliskilendir
        meta_by_base_sha: dict[str, dict] = {}
        meta_by_res_sha: dict[str, dict] = {}
        all_meta = list(hist)
        if retouch_view and not retouch_view.get("queued"):
            all_meta.append({
                "base": retouch_view.get("base"),
                "mask": retouch_view.get("mask"),
                "instruction": retouch_view.get("instruction"),
                "result_sha": _fast_sha256(target),
            })
        for h in all_meta:
            bp = d / str(h.get("base") or "") if h.get("base") else None
            if bp and bp.is_file():
                meta_by_base_sha[_fast_sha256(bp)] = h
            if h.get("result_sha"):
                meta_by_res_sha[str(h["result_sha"])] = h

        def _fmt_ts(ts: float) -> str:
            return time.strftime("%d.%m %H:%M", time.localtime(ts))

        seen_sha: set[str] = set()
        versions: list[dict] = []

        # 1) Aktif surum
        cur_sha = _fast_sha256(target)
        seen_sha.add(cur_sha)
        cur_st = target.stat()
        cur_meta = meta_by_res_sha.get(cur_sha)
        final = d / photo_final(p)
        cur_display = final if (photo_mod.deliverable_needed(p) and final.is_file()) else target
        cur_mask = (d / cur_meta["mask"]) if (cur_meta and cur_meta.get("mask") and (d / cur_meta["mask"]).is_file()) else None
        versions.append({
            "id": "current",
            "label": "Aktif · Rötuş sonrası" if (retouch_view and not retouch_view.get("queued")) else "Aktif sürüm",
            "kind": "current",
            "path": photo_target(p),
            "url": self.url(name, cur_display),
            "raw_url": self.url(name, target),
            "mask_url": self.url(name, cur_mask) if cur_mask else None,
            "instruction": cur_meta.get("instruction") if cur_meta else None,
            "created_at": rec.get("created_at") or _fmt_ts(cur_st.st_mtime),
            "mtime": cur_st.st_mtime,
            "bytes": cur_st.st_size,
            "active": True,
        })

        # 2) _old klasorundeki eski uretimler + rotus taban kopyalari (en yenisi once)
        cands: list[tuple[float, str, Path, str]] = []
        old_dir = d / KEYFRAME_DIR / "_old"
        if old_dir.is_dir():
            prefix = f"{p.id}_"
            for f in old_dir.glob(f"{p.id}_*"):
                if f.is_file() and f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and f.name.startswith(prefix):
                    st = f.stat()
                    rel = f"{KEYFRAME_DIR}/_old/{f.name}"
                    cands.append((st.st_mtime, "old", f, rel))
        if p.retouch and p.retouch.base:
            bp = d / p.retouch.base
            if bp.is_file():
                cands.append((bp.stat().st_mtime, "retouch_base", bp, p.retouch.base))
        for h in hist:
            if h.get("base"):
                bp = d / str(h["base"])
                if bp.is_file():
                    cands.append((bp.stat().st_mtime, "retouch_base", bp, str(h["base"])))

        # Eski surumleri zaman damgasina gore yeninden eskiye sirala, sha256 ile tekillestir
        cands.sort(key=lambda x: x[0], reverse=True)
        for mtime, kind, fpath, rel in cands:
            sha = _fast_sha256(fpath)
            if sha in seen_sha:
                continue
            seen_sha.add(sha)
            is_rbase = bool(p.retouch and p.retouch.base and (d / p.retouch.base).is_file() and _fast_sha256(d / p.retouch.base) == sha)
            rmeta = meta_by_res_sha.get(sha) or meta_by_base_sha.get(sha)
            mpath = (d / rmeta["mask"]) if (rmeta and rmeta.get("mask") and (d / rmeta["mask"]).is_file()) else None
            if is_rbase:
                label = f"Rötuş öncesi ({_fmt_ts(mtime)})"
            elif sha in meta_by_res_sha:
                label = f"Rötuş sürümü ({_fmt_ts(mtime)})"
            else:
                label = f"Önceki sürüm ({_fmt_ts(mtime)})"
            versions.append({
                "id": sha[:10],
                "label": label,
                "kind": "retouch_base" if is_rbase else kind,
                "path": rel,
                "url": self.url(name, fpath),
                "raw_url": self.url(name, fpath),
                "mask_url": self.url(name, mpath) if (mpath and sha in meta_by_res_sha) else None,
                "instruction": rmeta.get("instruction") if (rmeta and sha in meta_by_res_sha) else None,
                "created_at": _fmt_ts(mtime),
                "mtime": mtime,
                "bytes": fpath.stat().st_size,
                "active": False,
            })
        return versions

    def _renders(self, name: str, d: Path, project: Optional[Project]) -> list[dict]:
        """Blender ciktilari: tanimli (project.json `renders`) ya da ortuk (her sahnenin 1. karesi)."""
        if not (d / render_mod.SCENE_DIR).is_dir():
            return []
        outs = render_mod.planned_outputs(d, render_options(), project)
        index = render_mod.load_index(d)
        res = []
        for o in outs:
            path = d / o.target
            rec = index.get(o.id) or {}
            res.append({
                "id": o.id, "scene": o.scene.stem, "implicit": o.implicit, "type": o.spec["type"], "pass": o.spec["pass"],
                "frame": o.spec.get("frame"), "start": o.spec.get("start"), "end": o.spec.get("end"),
                "fps": o.spec.get("fps"), "samples": o.spec.get("samples"), "target": o.target,
                "state": "fresh" if render_mod.is_fresh(d, o, index) else "pending",
                "url": self.url(name, path) if path.is_file() else None,
                "bytes": path.stat().st_size if path.is_file() else None,
                "seconds": rec.get("seconds"), "frames": rec.get("frames"), "rendered_at": rec.get("created_at"),
            })
        return res

    def duplicate(self, name: str, new_name: str, width: int, height: int, delivery: Optional[str] = None) -> dict:
        """Projeyi baska bir oranda kopyalar: sahneler, kareler, shot tarifleri gelir; uretilen klipler gelmez.

        Blender ciktilari proje boyutunda render edildigi icin yeni oranda yeniden render edilir."""
        src = self.dir(name)
        if not NAME_RE.match(new_name or ""):
            raise ApiError(400, "geçersiz proje adı")
        dst = self.root / new_name
        if dst.exists():
            raise ApiError(409, f"bu adda bir proje zaten var: {new_name}")
        data = self._raw(name)
        data.update(project=new_name, width=int(width), height=int(height))
        if delivery:
            data["delivery"] = re.sub(r"[^a-z0-9_]", "", str(delivery).lower())[:32]
        try:
            project = Project.model_validate(data)
        except Exception as e:  # noqa: BLE001
            raise ApiError(422, "kopya geçersiz", [str(e)[:300]]) from None
        errs = project_errors(project)
        if errs:
            raise ApiError(422, "yeni boyut bu model için geçersiz", errs)
        shutil.copytree(src, dst, ignore=shutil.ignore_patterns("05_outputs", ".cache", "_old", "*.blend1", "*.incoming", "*.part",
                                                                 ".render_index.json"))
        ensure_layout(dst)
        (dst / PROJECT_FILE).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        # Render'la uretilmis kareler eski boyuttadir: yeni projede yeniden render edilsin diye kaldir.
        if project.renders:
            from .project import render_target
            for r in project.renders:
                if r.resolution == "project":
                    (dst / render_target(r)).unlink(missing_ok=True)
        return self.detail(new_name)

    def apply_catalog(self, source: str, only: Optional[list[str]] = None) -> dict:
        """Urun katalogunu (katalog.json) uygular: her urun icin fotograf projesi acar ya da gunceller."""
        try:
            return product_catalog.apply(Path(str(source or "")).expanduser(), self.root, self.save, only)
        except ProjectError as e:
            raise ApiError(422, "katalog uygulanamadı", str(e).splitlines()) from None

    def import_many(self, source: str, update: bool = False) -> dict:
        """Klasorden ekle: katalog klasoru, tek proje klasoru ya da icinde bircok proje klasoru olan ust klasor."""
        src = Path(str(source or "")).expanduser()
        if not src.is_dir():
            raise ApiError(404, f"klasör bulunamadı: {source}")
        if (src / product_catalog.CATALOG_FILE).is_file():
            rep = self.apply_catalog(str(src))
            return {"kind": "catalog", "projects": rep["created"] + rep["updated"] + rep["unchanged"], **rep}

        def is_project(d: Path) -> bool:
            return (d / PROJECT_FILE).is_file() or (d / render_mod.SCENE_DIR).is_dir()

        if is_project(src):
            det = self.import_folder(str(src), update=update)
            chk = self.check_ready(det["name"])
            return {"kind": "project", "projects": [det["name"]], "errors": [], "warnings": chk["warnings"]}
        subs = [d for d in sorted(src.iterdir()) if d.is_dir() and not d.name.startswith(("_", ".")) and is_project(d)]
        if not subs:
            raise ApiError(422, "bu klasörde proje yok: katalog.json, project.json ya da proje alt klasörleri bulunamadı")
        done, errors, warnings = [], [], []
        for d in subs:
            try:
                nm = self.import_folder(str(d), update=update)["name"]
                done.append(nm)
                warnings += [f"{nm}: {w}" for w in self.check_ready(nm)["warnings"]]
            except ApiError as e:
                errors.append({"product": d.name, "error": str(e)})
        return {"kind": "folder", "projects": done, "errors": errors, "warnings": warnings}

    def import_folder(self, source: str, name: Optional[str] = None, update: bool = False) -> dict:
        """Baska bir yerde (orn. Claude'un hazirladigi) proje klasorunu calisma alanina kopyalar ya da gunceller."""
        src = Path(str(source or "")).expanduser()
        if not src.is_dir():
            raise ApiError(404, f"klasör bulunamadı: {source}")
        raw: dict = {}
        if (src / PROJECT_FILE).is_file():
            try:
                raw = json.loads((src / PROJECT_FILE).read_text(encoding="utf-8"))
            except json.JSONDecodeError as e:
                raise ApiError(422, "project.json geçerli JSON değil", [str(e)]) from None
        elif not (src / render_mod.SCENE_DIR).is_dir():
            raise ApiError(422, "bu klasör bir proje değil: project.json ya da 04_assets/blender_scenes yok")
        from .ui_names import safe_name
        name = re.sub(r"[^A-Za-z0-9_\-]+", "_", safe_name(name or raw.get("project") or src.name)).strip("_")
        if not NAME_RE.match(name or ""):
            raise ApiError(400, "geçersiz proje adı")
        dst = self.root / name
        if dst.resolve() == src.resolve() or self.root.resolve() in src.resolve().parents:
            raise ApiError(400, "klasör zaten çalışma alanının içinde")
        existed = dst.exists()
        if existed and not update:
            raise ApiError(409, f"bu adda bir proje zaten var: {name}")
        size = sum(f.stat().st_size for f in src.rglob("*") if f.is_file())
        if size > 20 * 1024 ** 3:
            raise ApiError(413, "klasör çok büyük (20 GB üstü)")
        ignore = shutil.ignore_patterns(".cache", "__pycache__", "*.blend1", "*.incoming", "*.part")
        if not existed:
            shutil.copytree(src, dst, ignore=ignore)
        else:
            # Guncelleme: 05_outputs/ korunur (mevcut klipler/render'lar kaybolmaz), yalniz girdiler ve proje dosyasi yenilenir.
            assets_src = src / "04_assets"
            if assets_src.is_dir():
                for f in assets_src.rglob("*"):
                    if f.is_file() and f.suffix not in (".blend1", ".incoming", ".part") and ".cache" not in f.parts:
                        rel = f.relative_to(src)
                        target = dst / rel
                        if not target.is_file() or target.stat().st_size != f.stat().st_size or int(target.stat().st_mtime) != int(f.stat().st_mtime):
                            target.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(f, target)
            if (dst / PROJECT_FILE).is_file() and raw:
                backup = dst / "05_outputs" / "logs" / "project_backups"
                backup.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dst / PROJECT_FILE, backup / f"project_{time.strftime('%Y%m%d-%H%M%S')}.json")
        ensure_layout(dst)
        if raw:
            raw["project"] = name
            (dst / PROJECT_FILE).write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            if raw.get("model") in ADAPTERS and not (dst / GUIDE_FILE).is_file():
                write_guide(dst, raw["model"])
        return self.detail(name)

    def check_ready(self, name: str) -> dict:
        """Projenin uretim oncesi tam hazirlik raporu: sema hatalari, eksik dosyalar, prompt uyarilari ve bekleyen isler."""
        det = self.detail(name)
        warnings: list[str] = []
        try:
            proj = load_project(self.dir(name))
            warnings = lint_project(proj)
        except ProjectError:
            pass
        missing: list[str] = []
        for s in det.get("shots") or []:
            if s.get("state") == "missing_input":
                missing.append(f"shot:{s['id']}")
        for ph in det.get("photos") or []:
            if ph.get("state") == "missing_input":
                missing.append(f"photo:{ph['id']}")
        pending = {
            "renders": sum(1 for r in det.get("renders") or [] if r.get("state") == "pending"),
            "photos": sum(1 for ph in det.get("photos") or [] if ph.get("state") in ("pending", "awaiting_render")),
            "shots": sum(1 for s in det.get("shots") or [] if s.get("state") in ("pending", "awaiting_render")),
        }
        return {
            "project": name,
            "valid": bool(det["valid"]),
            "ready": bool(det["valid"]) and not missing and not det["errors"],
            "errors": list(det["errors"]),
            "warnings": warnings,
            "missing_inputs": missing,
            "pending": pending,
        }

    def setup_project(self, name: str, payload: dict, assets: Optional[list[dict]] = None, update: bool = True) -> dict:
        """Tek seferde proje olusturma/guncelleme: dosyalar kopyalanir, project.json dogrulanip yazilir, hazirlik raporu doner."""
        if not NAME_RE.match(name or ""):
            raise ApiError(400, "proje adi harf/rakam ile baslamali; yalniz harf, rakam, '-' ve '_' icerebilir")
        if not isinstance(payload, dict):
            raise ApiError(400, "proje verisi bir nesne olmali")
        model = str(payload.get("model") or "")
        if model not in ADAPTERS + PHOTO_ADAPTERS:
            raise ApiError(400, f"bilinmeyen model: {model}")
        d = self.root / name
        fresh = not d.exists()
        if not fresh and not update:
            raise ApiError(409, f"bu adda bir proje zaten var: {name}")
        try:
            ensure_layout(d)
            (d / render_mod.SCENE_DIR).mkdir(parents=True, exist_ok=True)
            copied = []
            for item in assets or []:
                if not isinstance(item, dict):
                    raise ApiError(400, "assets listesi {kind, source_path, filename?} nesneleri icermeli")
                kind = str(item.get("kind") or "")
                src = str(item.get("source_path") or "")
                from .ui_names import safe_name
                fname = safe_name(item.get("filename") or Path(src).name)
                copied.append(self.add_asset_from_path(name, kind, src, fname)["path"])
            data = {**payload, "project": name}
            data.setdefault("shots", [])
            data.setdefault("defaults", {"seed": 42})
            self.save(name, data)
            if model in ADAPTERS and not (d / GUIDE_FILE).is_file():
                write_guide(d, model)
        except Exception:
            if fresh and d.exists():
                shutil.rmtree(d, ignore_errors=True)
            raise
        rep = self.check_ready(name)
        rep["assets_copied"] = copied
        return rep

    def save(self, name: str, data: dict) -> dict:
        d = self.dir(name)
        if not isinstance(data, dict):
            raise ApiError(400, "project.json bir nesne olmali")
        data = {**data, "project": name}
        try:
            project = Project.model_validate(data)
        except Exception as e:  # pydantic.ValidationError
            errs = [f"{'.'.join(str(p) for p in err['loc']) or '(kok)'}: {err['msg']}" for err in getattr(e, "errors", lambda: [])()]
            raise ApiError(422, "proje gecersiz", errs or [str(e)]) from None
        errs = project_errors(project)
        if errs:
            raise ApiError(422, "proje bu model icin gecersiz", errs)
        path = d / PROJECT_FILE
        with spec_store.project_lock(d):
            if path.is_file():
                backup = d / "05_outputs" / "logs" / "project_backups"
                backup.mkdir(parents=True, exist_ok=True)
                bname = f"project_{time.strftime('%Y%m%d-%H%M%S')}.json"
                bdst = backup / bname
                if bdst.exists():
                    bdst = backup / f"project_{time.strftime('%Y%m%d-%H%M%S')}_{secrets.token_hex(2)}.json"
                shutil.copy2(path, bdst)
            spec_store.atomic_write_json(path, data, indent=2)
        try:
            spec_store.prune_deliverables(d, project)
        except OSError:
            pass
        return self.detail(name)

    def create(self, name: str, model: str, width: int, height: int, delivery: Optional[str] = None,
               components: Optional[list] = None) -> dict:
        if not NAME_RE.match(name or ""):
            raise ApiError(400, "proje adi harf/rakam ile baslamali; yalniz harf, rakam, '-' ve '_' icerebilir")
        if model not in ADAPTERS + PHOTO_ADAPTERS:
            raise ApiError(400, f"bilinmeyen model: {model}")
        d = self.root / name
        if d.exists():
            raise ApiError(409, f"bu adda bir klasor zaten var: {name}")
        ensure_layout(d)
        (d / render_mod.SCENE_DIR).mkdir(parents=True, exist_ok=True)
        data = {"project": name, "model": model, "width": width, "height": height,
                "defaults": {"seed": 42}, "shots": []}
        if delivery:
            data["delivery"] = re.sub(r"[^a-z0-9_]", "", str(delivery).lower())[:32]     # teslim bicimi (etsy_4_5, reels_9_16 ...)
        if components is not None:
            if not (isinstance(components, list) and all(isinstance(x, str) for x in components)):
                shutil.rmtree(d, ignore_errors=True)
                raise ApiError(400, "'components' bir kimlik listesi olmali")
            data["components"] = list(dict.fromkeys(components))
        errs = project_errors(Project.model_validate(data))
        if errs:
            shutil.rmtree(d, ignore_errors=True)
            raise ApiError(422, "bu model icin gecersiz proje ayari", errs)
        (d / PROJECT_FILE).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        if not is_photo_only(model):
            write_guide(d, model)
        return self.detail(name)

    # -- tek shot / proje alani duzenleme (Claude araclari ve arayuz ortak kullanir) --------------
    def _raw(self, name: str) -> dict:
        d = self.dir(name)
        try:
            return json.loads((d / PROJECT_FILE).read_text(encoding="utf-8"))
        except FileNotFoundError:
            raise ApiError(404, f"{name}: project.json yok") from None
        except json.JSONDecodeError as e:
            raise ApiError(422, f"{name}: project.json gecerli JSON degil", [str(e)]) from None

    def update_shot(self, name: str, shot_id: str, fields: dict) -> dict:
        """Shot'i gunceller; yoksa ekler. Deger None ise alan silinir. Kimlik degistirilemez."""
        if not isinstance(fields, dict):
            raise ApiError(400, "'fields' bir nesne olmali")
        if "id" in fields and fields["id"] != shot_id:
            raise ApiError(400, "shot kimligi degistirilemez (eski klip sahipsiz kalir); yeni shot ekleyip eskisini cikar")
        data = self._raw(name)
        shots = data.setdefault("shots", [])
        shot = next((s for s in shots if isinstance(s, dict) and s.get("id") == shot_id), None)
        if shot is None:
            shot = {"id": shot_id}
            shots.append(shot)
        for k, v in fields.items():
            if v is None:
                shot.pop(k, None)
            else:
                shot[k] = v
        detail = self.save(name, data)
        return {"shot": next(s for s in detail["project"]["shots"] if s["id"] == shot_id),
                "state": next(s for s in detail["shots"] if s["id"] == shot_id), "errors": detail["errors"]}

    def remove_shot(self, name: str, shot_id: str) -> dict:
        data = self._raw(name)
        before = len(data.get("shots") or [])
        data["shots"] = [s for s in data.get("shots") or [] if not (isinstance(s, dict) and s.get("id") == shot_id)]
        if len(data["shots"]) == before:
            raise ApiError(404, f"shot yok: {shot_id}")
        self.save(name, data)
        return {"removed": shot_id, "shots": [s["id"] for s in data["shots"]]}

    def update_render(self, name: str, render_id: str, fields: dict) -> dict:
        """Blender render ciktisini gunceller; yoksa ekler. Deger None ise alan silinir."""
        if not isinstance(fields, dict):
            raise ApiError(400, "'fields' bir nesne olmali")
        if "id" in fields and fields["id"] != render_id:
            raise ApiError(400, "render kimligi degistirilemez; yeni cikti ekleyip eskisini cikar")
        data = self._raw(name)
        renders = data.setdefault("renders", [])
        item = next((r for r in renders if isinstance(r, dict) and r.get("id") == render_id), None)
        if item is None:
            item = {"id": render_id}
            renders.append(item)
        for k, v in fields.items():
            if v is None:
                item.pop(k, None)
            else:
                item[k] = v
        detail = self.save(name, data)
        view = next((r for r in detail["renders"] if r["id"] == render_id), None)
        return {"render": next(r for r in detail["project"]["renders"] if r["id"] == render_id), "state": view,
                "errors": detail["errors"]}

    def remove_render(self, name: str, render_id: str) -> dict:
        data = self._raw(name)
        before = len(data.get("renders") or [])
        data["renders"] = [r for r in data.get("renders") or [] if not (isinstance(r, dict) and r.get("id") == render_id)]
        if len(data["renders"]) == before:
            raise ApiError(404, f"render ciktisi yok: {render_id}")
        self.save(name, data)
        return {"removed": render_id, "renders": [r["id"] for r in data["renders"]]}

    def update_photo(self, name: str, photo_id: str, fields: dict) -> dict:
        """Fotograf kaydini gunceller; yoksa ekler. Deger None ise alan silinir."""
        if not isinstance(fields, dict):
            raise ApiError(400, "'fields' bir nesne olmali")
        if "id" in fields and fields["id"] != photo_id:
            raise ApiError(400, "fotograf kimligi degistirilemez; yeni kayit ekleyip eskisini cikar")
        data = self._raw(name)
        photos = data.setdefault("photos", [])
        item = next((p for p in photos if isinstance(p, dict) and p.get("id") == photo_id), None)
        if item is None:
            item = {"id": photo_id}
            photos.append(item)
        for k, v in fields.items():
            if v is None:
                item.pop(k, None)
            else:
                item[k] = v
        detail = self.save(name, data)
        return {"photo": next(p for p in detail["project"]["photos"] if p["id"] == photo_id),
                "state": next((p for p in detail["photos"] if p["id"] == photo_id), None), "errors": detail["errors"]}

    def remove_photo(self, name: str, photo_id: str) -> dict:
        data = self._raw(name)
        before = len(data.get("photos") or [])
        data["photos"] = [p for p in data.get("photos") or [] if not (isinstance(p, dict) and p.get("id") == photo_id)]
        if len(data["photos"]) == before:
            raise ApiError(404, f"fotograf kaydi yok: {photo_id}")
        self.save(name, data)
        return {"removed": photo_id, "photos": [p["id"] for p in data["photos"]]}

    def add_shot_flexible(self, name: str, shot_id: Optional[str], fields: dict, video_model: Optional[str] = None) -> dict:
        """Video shot ekler; proje fotograf modelindeyse hibrit projeye (video + korunmus photo_model) yukseltir."""
        if not isinstance(fields, dict):
            raise ApiError(400, "'fields' bir nesne olmali")
        data = self._raw(name)
        shots = data.setdefault("shots", [])
        existing = {s.get("id") for s in shots if isinstance(s, dict) and s.get("id")}
        sid = (shot_id or fields.get("id") or "").strip()
        if not sid:
            n = 1
            while f"shot_{n:02d}" in existing:
                n += 1
            sid = f"shot_{n:02d}"
        cur_model = str(data.get("model") or "")
        upgraded_from: Optional[str] = None
        if is_photo_only(cur_model):
            vmodel = video_model if video_model in ADAPTERS else "ltx25"
            upgraded_from = cur_model
            data.setdefault("photo_model", cur_model)
            data["model"] = vmodel
            # Video modeli boyut katlariyla uyumlu kalsin (LTX2.5/Wan 32 veya 16 kati)
            m = get_adapter(vmodel).MANIFEST["constraints"]
            mult = int(m.get("dim_multiple") or 32)
            w = int(data.get("width") or 1024)
            h = int(data.get("height") or 1024)
            max_side = int(m.get("max_side") or 1280)
            if max(w, h) > max_side:
                scale = max_side / max(w, h)
                w = max(mult, int(round(w * scale / mult)) * mult)
                h = max(mult, int(round(h * scale / mult)) * mult)
            else:
                w = max(mult, int(round(w / mult)) * mult)
                h = max(mult, int(round(h / mult)) * mult)
            data["width"], data["height"] = w, h
        item = next((s for s in shots if isinstance(s, dict) and s.get("id") == sid), None)
        if item is None:
            item = {"id": sid}
            shots.append(item)
        for k, v in fields.items():
            if k in ("id", "video_model"):
                continue
            if v is None:
                item.pop(k, None)
            else:
                item[k] = v
        item.setdefault("mode", "i2v")
        if item.get("mode") in ("i2v", "flf2v") and not item.get("first"):
            photos_list = data.get("photos") or []
            if photos_list and isinstance(photos_list[0], dict) and photos_list[0].get("id"):
                item["first"] = f"{KEYFRAME_DIR}/{photos_list[0]['id']}.png"
            else:
                kf_dir = self.dir(name) / KEYFRAME_DIR
                first_img = next((f.name for f in sorted(kf_dir.glob("*")) if f.is_file() and f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp")), None) if kf_dir.is_dir() else None
                item["first"] = f"{KEYFRAME_DIR}/{first_img}" if first_img else f"{KEYFRAME_DIR}/first_frame.png"
        if item.get("mode") == "ref" and not item.get("ref") and not item.get("refs"):
            ref_dir = self.dir(name) / "04_assets" / "references"
            first_ref = next((f.name for f in sorted(ref_dir.glob("*")) if f.is_file() and f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp")), None) if ref_dir.is_dir() else None
            if first_ref:
                item["ref"] = f"04_assets/references/{first_ref}"
            else:
                photos_list = data.get("photos") or []
                if photos_list and isinstance(photos_list[0], dict) and photos_list[0].get("id"):
                    item["ref"] = f"{KEYFRAME_DIR}/{photos_list[0]['id']}.png"
                else:
                    item["ref"] = f"{KEYFRAME_DIR}/first_frame.png"
        if not str(item.get("prompt") or "").strip():
            item["prompt"] = "Slow natural editorial camera motion with warm diffused daylight."
        if data.get("model") == "minimax_h3" and item.get("mode") in ("ref", "control"):
            all_r = ([item["ref"]] if item.get("ref") else []) + list(item.get("refs") or [])
            if all_r:
                rtags = item.get("ref_tags") if isinstance(item.get("ref_tags"), dict) else {}
                first_tag = rtags.get(all_r[0]) or "<Picture 1>"
                if first_tag not in str(item.get("prompt") or ""):
                    item["prompt"] = f"The subject from {first_tag} — {str(item['prompt']).strip()}"
        detail = self.save(name, data)
        if upgraded_from and not (self.dir(name) / GUIDE_FILE).is_file():
            write_guide(self.dir(name), data["model"])
        return {
            "shot": next(s for s in detail["project"]["shots"] if s["id"] == sid),
            "state": next((s for s in detail["shots"] if s["id"] == sid), None),
            "upgraded_from": upgraded_from,
            "detail": detail,
        }

    def set_models(
        self,
        name: str,
        *,
        video_model: Optional[str] = None,
        photo_model: Optional[str] = None,
    ) -> dict:
        """Projenin fotograf ve/veya video modelini proje icindeyken guvenle degistirir.

        Yeni video modeline gecerken cozunurluk katlarini, fps'i, sahne modlarini, kare uzunlugunu ve
        uyumsuz on-ayarlari otomatik uyarlar; degisiklik oncesi project_backups altina yedek alir.
        """
        if not video_model and not photo_model:
            raise ApiError(400, "'video_model' veya 'photo_model' belirtilmeli")
        if video_model is not None and video_model not in ADAPTERS:
            raise ApiError(400, f"bilinmeyen video modeli: {video_model}")
        if photo_model is not None and photo_model not in PHOTO_ADAPTERS:
            raise ApiError(400, f"bilinmeyen fotograf modeli: {photo_model}")

        data = self._raw(name)
        cur_model = str(data.get("model") or "")
        cur_photo_only = is_photo_only(cur_model)

        if photo_model is not None:
            if cur_photo_only and not video_model:
                data["model"] = photo_model
            else:
                data["photo_model"] = photo_model

        if video_model is not None:
            if cur_photo_only and not data.get("photo_model"):
                data["photo_model"] = cur_model
            prev_video_model = None if cur_photo_only else cur_model
            data["model"] = video_model

            adapter = get_adapter(video_model)
            m = adapter.MANIFEST
            c = m.get("constraints") or {}
            mult = int(c.get("dim_multiple") or 16)
            min_side = int(c.get("min_side") or mult)
            max_side = int(c.get("max_side") or 1920)
            w = int(data.get("width") or 1024)
            h = int(data.get("height") or 1024)
            native_size_fn = getattr(adapter, "native_base_size", None)
            if callable(native_size_fn):
                w, h = native_size_fn(w, h)
            else:
                if max(w, h) > max_side:
                    scale = max_side / max(w, h)
                    w, h = int(round(w * scale)), int(round(h * scale))
                if min(w, h) < min_side:
                    scale = min_side / max(1, min(w, h))
                    w, h = int(round(w * scale)), int(round(h * scale))
                w = max(min_side, min(max_side, int(round(w / mult)) * mult))
                h = max(min_side, min(max_side, int(round(h / mult)) * mult))
            data["width"], data["height"] = w, h

            # Sabit FPS farkliysa (orn. 24 -> 16) proje fps gecersiz kalmasin
            model_fps = c.get("fps")
            if model_fps and data.get("fps") is not None and int(data["fps"]) != int(model_fps):
                data.pop("fps", None)

            presets_map = m.get("presets") or {}

            def _valid_presets_for(mode_name: str) -> set[str]:
                p_all = presets_map.get("*") if isinstance(presets_map.get("*"), dict) else {}
                p_mode = presets_map.get(mode_name) if isinstance(presets_map.get(mode_name), dict) else {}
                return set(p_all.keys()) | set(p_mode.keys())

            # Farkli bir video motoruna gecerken onceki motorun adim/CFG/sampler/shift/nag ayarlarini temizle
            # (orn. MiniMax-H3'ten kalan steps=20 veya steps=4 + res_multistep yeni motoru yavaslatmasin/bozmasin).
            _MODEL_SPECIFIC_KEYS = (
                "steps",
                "cfg",
                "sampler",
                "scheduler",
                "shift",
                "nag",
                "realism_people",
            )
            switched_video_model = prev_video_model != video_model
            if switched_video_model:
                data.pop("components", None)
                defaults = dict(data.get("defaults") or {})
                all_presets = set()
                for pk, pv in presets_map.items():
                    if pk != "_comment" and isinstance(pv, dict):
                        all_presets.update(pv.keys())
                if defaults.get("preset") and (not all_presets or defaults["preset"] not in all_presets):
                    defaults.pop("preset", None)
                for k in _MODEL_SPECIFIC_KEYS:
                    defaults.pop(k, None)
                data["defaults"] = defaults

            caps = m.get("capabilities")
            raw_modes = caps if isinstance(caps, list) else (caps.get("modes") if isinstance(caps, dict) else m.get("modes") or [])
            allowed_modes = [x for x in raw_modes if x in ("i2v", "t2v", "flf2v", "l2v", "ref", "control")] or ["i2v"]
            min_f = int(c.get("min_frames") or 1)
            max_f = int(c.get("max_frames") or 9999)
            step_f = int(c.get("frame_step") or 1)
            base_f = int(c.get("frame_base") or 0)

            for sh in data.get("shots") or []:
                if not isinstance(sh, dict):
                    continue
                if switched_video_model:
                    for k in _MODEL_SPECIFIC_KEYS:
                        sh.pop(k, None)
                if sh.get("mode") not in allowed_modes:
                    new_mode = "i2v" if "i2v" in allowed_modes else allowed_modes[0]
                    sh["mode"] = new_mode
                    if new_mode in ("i2v", "flf2v") and not sh.get("first"):
                        sh["first"] = sh.get("ref") or (sh.get("refs") or [None])[0] or f"{KEYFRAME_DIR}/first_frame.png"
                    if new_mode == "flf2v" and not sh.get("last"):
                        sh["last"] = sh.get("first") or f"{KEYFRAME_DIR}/first_frame.png"
                    if new_mode == "ref" and not sh.get("ref") and not sh.get("refs"):
                        sh["ref"] = sh.get("first") or f"{KEYFRAME_DIR}/first_frame.png"
                    if new_mode == "control" and not sh.get("control"):
                        sh["control"] = f"{CONTROL_DIR}/graybox.mp4"
                mode_presets = _valid_presets_for(str(sh.get("mode") or "i2v"))
                if sh.get("preset") and (not mode_presets or sh["preset"] not in mode_presets):
                    sh.pop("preset", None)
                if sh.get("length") is not None:
                    try:
                        ln = int(sh["length"])
                        if ln < min_f or ln > max_f or (step_f > 1 and (ln - base_f) % step_f != 0):
                            sh.pop("length", None)
                    except (TypeError, ValueError):
                        sh.pop("length", None)
                if video_model == "minimax_h3" and sh.get("mode") in ("ref", "control"):
                    all_r = ([sh["ref"]] if sh.get("ref") else []) + list(sh.get("refs") or [])
                    if all_r:
                        rtags = sh.get("ref_tags") if isinstance(sh.get("ref_tags"), dict) else {}
                        prompt_str = str(sh.get("prompt") or "")
                        missing = [
                            (rtags.get(rp) or f"<Picture {i}>")
                            for i, rp in enumerate(all_r, 1)
                            if (rtags.get(rp) or f"<Picture {i}>") not in prompt_str
                        ]
                        if missing:
                            sh["prompt"] = f"{' '.join(missing)} — {prompt_str.strip()}"

        detail = self.save(name, data)
        if video_model is not None:
            try:
                write_guide(self.dir(name), video_model)
            except OSError:
                pass
        return detail

    def archive_project(self, name: str) -> dict:
        """Projeyi kalici silmez; calisma alanindaki `_trash/<proje>_<zaman>` klasorune guvenle tasir."""
        d = self.dir(name)
        trash_root = self.root / "_trash"
        trash_root.mkdir(parents=True, exist_ok=True)
        stamp = f"{time.strftime('%Y%m%d-%H%M%S')}_{secrets.token_hex(2)}"
        dst = trash_root / f"{name}_{stamp}"
        shutil.move(str(d), str(dst))
        return {"archived": name, "trash_id": dst.name, "trash_path": str(dst)}

    def rename_project(self, name: str, new_name: str) -> dict:
        """Proje klasorunu ve project.json icindeki adini guvenle degistirir."""
        clean = str(new_name or "").strip()
        if not NAME_RE.match(clean):
            raise ApiError(400, "proje adi harf/rakam ile baslamali; yalniz harf, rakam, '-' ve '_' icerebilir")
        if clean == name:
            return self.detail(name)
        src = self.dir(name)
        dst = self.root / clean
        if dst.exists():
            raise ApiError(409, f"bu adda bir proje zaten var: {clean}")
        shutil.move(str(src), str(dst))
        pf = dst / PROJECT_FILE
        if pf.is_file():
            raw = json.loads(pf.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                raw["project"] = clean
                spec_store.atomic_write_json(pf, raw, indent=2)
        return self.detail(clean)

    def list_trash(self) -> list[dict]:
        """`_trash/` altindaki silinmis projeleri yeniden eskiye listeler."""
        trash_root = self.root / "_trash"
        if not trash_root.is_dir():
            return []
        rows: list[dict] = []
        for d in sorted(trash_root.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
            if not d.is_dir() or d.name.startswith("."):
                continue
            orig_name = re.sub(r"_\d{8}-\d{6}_[a-f0-9]{4}$", "", d.name) or d.name
            model = None
            shots_n = 0
            photos_n = 0
            pf = d / PROJECT_FILE
            if pf.is_file():
                try:
                    raw = json.loads(pf.read_text(encoding="utf-8"))
                    orig_name = str(raw.get("project") or orig_name)
                    model = raw.get("model")
                    shots_n = len(raw.get("shots") or [])
                    photos_n = len(raw.get("photos") or [])
                except (OSError, json.JSONDecodeError):
                    pass
            ts = d.stat().st_mtime
            rows.append({
                "trash_id": d.name,
                "name": orig_name,
                "model": model,
                "shots": shots_n,
                "photos": photos_n,
                "deleted_ts": ts,
                "deleted_at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(ts)),
            })
        return rows

    def restore_trash_project(self, trash_id: str, new_name: Optional[str] = None) -> dict:
        """`_trash/` klasorundeki bir projeyi calisma alanina geri alir."""
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_\-]{0,120}", trash_id or ""):
            raise ApiError(400, f"gecersiz cop kimligi: {trash_id!r}")
        src = self.root / "_trash" / trash_id
        if not src.is_dir():
            raise ApiError(404, f"cop kutusunda bulunamadi: {trash_id}")
        orig = re.sub(r"_\d{8}-\d{6}_[a-f0-9]{4}$", "", trash_id) or trash_id
        pf = src / PROJECT_FILE
        if pf.is_file():
            try:
                raw = json.loads(pf.read_text(encoding="utf-8"))
                if isinstance(raw, dict) and raw.get("project"):
                    orig = str(raw["project"])
            except (OSError, json.JSONDecodeError):
                pass
        target_name = str(new_name or orig).strip()
        if not NAME_RE.match(target_name):
            target_name = re.sub(r"[^A-Za-z0-9_\-]", "_", target_name)[:56] or "restored_project"
        dst = self.root / target_name
        suffix = 2
        while dst.exists():
            cand = f"{target_name[:58]}_{suffix}"
            dst = self.root / cand
            if not dst.exists():
                target_name = cand
                break
            suffix += 1
        shutil.move(str(src), str(dst))
        dst_pf = dst / PROJECT_FILE
        if dst_pf.is_file():
            try:
                raw = json.loads(dst_pf.read_text(encoding="utf-8"))
                if isinstance(raw, dict) and raw.get("project") != target_name:
                    raw["project"] = target_name
                    spec_store.atomic_write_json(dst_pf, raw, indent=2)
            except (OSError, json.JSONDecodeError):
                pass
        return {"restored": target_name, "detail": self.detail(target_name)}

    def purge_trash_project(self, trash_id: str) -> dict:
        """`_trash/` altindaki tek bir projeyi kalici olarak siler."""
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_\-]{0,120}", trash_id or ""):
            raise ApiError(400, f"gecersiz cop kimligi: {trash_id!r}")
        src = self.root / "_trash" / trash_id
        if not src.is_dir():
            raise ApiError(404, f"cop kutusunda bulunamadi: {trash_id}")
        shutil.rmtree(src)
        return {"purged": trash_id}

    def empty_trash(self) -> dict:
        """`_trash/` klasorundeki tum projeleri kalici olarak temizler."""
        trash_root = self.root / "_trash"
        count = 0
        if trash_root.is_dir():
            for d in list(trash_root.iterdir()):
                if d.is_dir() and not d.name.startswith("."):
                    shutil.rmtree(d)
                    count += 1
        return {"purged_count": count}

    def save_photo_retouch(self, name: str, photo_id: str, body: dict) -> dict:
        """Gorsel uzerinde isaretlenen maske + degisiklik aciklamasini bir sonraki oturum icin siraya alir."""
        from PIL import Image

        d = self.dir(name)
        data = self._raw(name)
        photos = data.get("photos") or []
        item = next((p for p in photos if isinstance(p, dict) and p.get("id") == photo_id), None)
        if item is None:
            raise ApiError(404, f"fotograf kaydi yok: {photo_id}")
        target = d / KEYFRAME_DIR / f"{photo_id}.png"
        if not target.is_file():
            raise ApiError(400, "Önce bu fotoğraf üretilmeli; üretilmemiş görsel üzerinde bölge düzenlemesi yapılamaz.")
        instruction = str(body.get("instruction") or "").strip()
        if not instruction:
            raise ApiError(400, "İşaretli alanda ne değişeceğini kısaca yaz.")
        raw_mask = str(body.get("mask_png_b64") or "").strip()
        if not raw_mask:
            raise ApiError(400, "Maske verisi eksik.")
        if "," in raw_mask and raw_mask.startswith("data:"):
            raw_mask = raw_mask.split(",", 1)[1]
        try:
            mask_bytes = base64.b64decode(raw_mask, validate=True)
            mask_img = Image.open(io.BytesIO(mask_bytes))
            mask_img.load()
        except Exception:  # noqa: BLE001
            raise ApiError(400, "Geçersiz maske PNG verisi.") from None

        refs_dir = d / "04_assets" / "references"
        refs_dir.mkdir(parents=True, exist_ok=True)
        stamp = f"{time.strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(2)}"

        old_r = item.get("retouch") if isinstance(item.get("retouch"), dict) else None
        keep_base = bool(body.get("keep_base"))
        base_rel: Optional[str] = None
        if keep_base and old_r and isinstance(old_r.get("base"), str) and (d / old_r["base"]).is_file():
            base_rel = old_r["base"]
            base_path = d / base_rel
        else:
            base_name = f"retouch_{photo_id}_base_{stamp}.png"
            base_rel = f"04_assets/references/{base_name}"
            base_path = refs_dir / base_name
            # Onceki bir rotus uygulanip tamamlandiysa (fresh) yeni turu harmanlanmis temiz kareden baslat
            blended_prev = False
            if old_r and isinstance(old_r.get("base"), str) and isinstance(old_r.get("mask"), str):
                ob, om = d / old_r["base"], d / old_r["mask"]
                if ob.is_file() and om.is_file():
                    try:
                        proj_now = load_project(d)
                        fmap = photo_mod.photo_freshness(d, proj_now, load_index(d, photo_mod.OUT_DIR))
                        is_applied = bool((fmap.get(photo_id) or {}).get("fresh"))
                    except ProjectError:
                        is_applied = False
                    if is_applied:
                        self._record_retouch_history(d, photo_id, {
                            "base": old_r.get("base"),
                            "mask": old_r.get("mask"),
                            "instruction": old_r.get("instruction"),
                            "result_sha": _fast_sha256(target),
                            "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                        })
                        cur_im = Image.open(target).convert("RGB")
                        old_im = Image.open(ob).convert("RGB")
                        if old_im.size != cur_im.size:
                            old_im = old_im.resize(cur_im.size, Image.LANCZOS)
                        om_im = Image.open(om).convert("L")
                        margin = max(0.008, min(0.03, float(old_r.get("grow", 0.018)) * 0.75))
                        photo_mod._same_room(cur_im, old_im, [om_im], margin=margin).save(base_path)
                        blended_prev = True
            if not blended_prev:
                shutil.copy2(target, base_path)

        with Image.open(base_path) as bim:
            bw, bh = bim.size
        mask_l = mask_img.convert("L")
        if mask_l.size != (bw, bh):
            mask_l = mask_l.resize((bw, bh), Image.BILINEAR)
        mask_l = mask_l.point(lambda v: 255 if v >= 64 else 0)
        if mask_l.getbbox() is None:
            raise ApiError(400, "Görsel üzerinde değişecek alanı fırçayla veya kutuyla işaretle.")
        # Morfolojik kapama (MaxFilter -> MinFilter): akilli fircadan kalabilecek 1-4 px igne deliklerini temizler
        from PIL import ImageFilter
        close_k = 7 if max(bw, bh) >= 1600 else 5
        mask_l = mask_l.filter(ImageFilter.MaxFilter(close_k)).filter(ImageFilter.MinFilter(close_k))
        mask_l = mask_l.point(lambda v: 255 if v >= 128 else 0)

        mask_name = f"retouch_{photo_id}_mask_{stamp}.png"
        mask_rel = f"04_assets/references/{mask_name}"
        mask_l.save(refs_dir / mask_name)

        grow = float(body.get("grow", 0.018))
        denoise = float(body.get("denoise", 1.0))
        extra_refs = [str(r).strip() for r in (body.get("refs") or []) if str(r).strip()][:4]

        item["retouch"] = {
            "base": base_rel,
            "mask": mask_rel,
            "instruction": instruction,
            "grow": max(0.0, min(0.15, grow)),
            "denoise": max(0.1, min(1.0, denoise)),
            "refs": extra_refs,
        }
        return self.save(name, data)

    def _archive_active_keyframe(self, d: Path, photo_id: str) -> None:
        """Aktif kareyi ustune yazmadan once _old klasorune yedekler (ayni sha256 zaten varsa tekrar kopyalamaz)."""
        target = d / KEYFRAME_DIR / f"{photo_id}.png"
        if not target.is_file():
            return
        cur_sha = _fast_sha256(target)
        old_dir = d / KEYFRAME_DIR / "_old"
        old_dir.mkdir(parents=True, exist_ok=True)
        for existing in old_dir.glob(f"{photo_id}_*"):
            if existing.is_file() and _fast_sha256(existing) == cur_sha:
                return
        stamp = int(target.stat().st_mtime)
        dst = old_dir / f"{photo_id}_{stamp}.png"
        while dst.exists():
            stamp += 1
            dst = old_dir / f"{photo_id}_{stamp}.png"
        shutil.copy2(target, dst)

    def _sync_photo_fresh(self, d: Path, photo_id: str) -> None:
        """Diskteki aktif kareyi guncel (fresh) olarak isaretler ve teslimlik gorseli (overlay/blend) yerelde yeniler."""
        try:
            proj = load_project(d)
            idx = load_index(d, photo_mod.OUT_DIR)
            rec = dict(idx.get(photo_id) or {"file": f"{photo_id}.png"})
            ad = photo_mod.photo_adapter(proj)
            cfg_gpu = (settings_mod.load().get("photo_gpu") or "A100").upper()
            default_prof = ad.profile_for(photo_mod.bucket_for_gpu(cfg_gpu), None)

            def _resolve(ph):
                r = idx.get(ph.id)
                rp = r.get("profile") if isinstance(r, dict) else None
                return ad, (rp if isinstance(rp, str) and rp in ad.MANIFEST["profiles"] else default_prof)

            plan = photo_mod.make_plan(d, proj, only=[photo_id], resolve=_resolve, write_cache=False)
            target = d / KEYFRAME_DIR / f"{photo_id}.png"
            if plan.jobs and target.is_file():
                _, used_prof = _resolve(next(x for x in proj.photos if x.id == photo_id))
                rec["file"] = f"{photo_id}.png"
                rec["profile"] = used_prof
                rec["digest"] = plan.jobs[0].digest
                rec["sha256"] = _fast_sha256(target)
                rec["bytes"] = target.stat().st_size
                ph_obj = next((x for x in proj.photos if x.id == photo_id), None)
                if ph_obj is not None:
                    dep_shas = photo_mod.current_dep_shas(d, proj, ph_obj, idx)
                    if dep_shas:
                        rec["input_shas"] = dep_shas
                    else:
                        rec.pop("input_shas", None)
                spec_store.update_index(d, photo_mod.OUT_DIR, {photo_id: rec})
            photo_mod.finish_photos(d, proj, say=lambda *_: None, force=True)
        except ProjectError:
            pass

    def clear_photo_retouch(self, name: str, photo_id: str, revert: bool = False) -> dict:
        """Siradaki rotusu iptal eder; revert=True ise rotus oncesi dondurulmus kareyi geri yukler (yikici degil)."""
        d = self.dir(name)
        data = self._raw(name)
        photos = data.get("photos") or []
        item = next((p for p in photos if isinstance(p, dict) and p.get("id") == photo_id), None)
        if item is None:
            raise ApiError(404, f"fotograf kaydi yok: {photo_id}")
        old_r = item.pop("retouch", None)
        reverted = False
        if revert and isinstance(old_r, dict) and isinstance(old_r.get("base"), str):
            bp = d / old_r["base"]
            target = d / KEYFRAME_DIR / f"{photo_id}.png"
            if bp.is_file():
                if target.is_file():
                    self._record_retouch_history(d, photo_id, {
                        "base": old_r.get("base"),
                        "mask": old_r.get("mask"),
                        "instruction": old_r.get("instruction"),
                        "result_sha": _fast_sha256(target),
                        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                    })
                    self._archive_active_keyframe(d, photo_id)
                shutil.copy2(bp, target)
                reverted = True
        detail = self.save(name, data)
        if reverted:
            self._sync_photo_fresh(d, photo_id)
            detail = self.detail(name)
        return detail

    def select_photo_version(self, name: str, photo_id: str, version_path: str) -> dict:
        """Bir fotografin gecmis surumlerinden birini aktif yapar (onceki aktif surum _old'a yedeklenir)."""
        d = self.dir(name).resolve()
        data = self._raw(name)
        photos = data.get("photos") or []
        item = next((p for p in photos if isinstance(p, dict) and p.get("id") == photo_id), None)
        if item is None:
            raise ApiError(404, f"fotograf kaydi yok: {photo_id}")
        rel = str(version_path or "").strip().replace("\\", "/")
        if not rel or not rel.startswith("04_assets/"):
            raise ApiError(400, "Geçersiz sürüm yolu.")
        src = (d / rel).resolve()
        if d not in src.parents or not src.is_file() or src.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
            raise ApiError(404, "Seçilen sürüm dosyası bulunamadı.")
        target = (d / KEYFRAME_DIR / f"{photo_id}.png").resolve()
        if src == target:
            return self.detail(name)

        # Mevcut aktif rotus uygulanmissa gecmise kaydet ve aktif kareyi _old'a sakla (geri donulebilir!)
        old_r = item.get("retouch") if isinstance(item.get("retouch"), dict) else None
        if target.is_file():
            if old_r:
                self._record_retouch_history(d, photo_id, {
                    "base": old_r.get("base"),
                    "mask": old_r.get("mask"),
                    "instruction": old_r.get("instruction"),
                    "result_sha": _fast_sha256(target),
                    "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                })
            self._archive_active_keyframe(d, photo_id)

        # Uygulanmis (sirada olmayan) rotus varsa temizle ki secilen surum dogrudan teslimlik gorsele yansisin
        if old_r:
            try:
                proj_now = load_project(d)
                fmap = photo_mod.photo_freshness(d, proj_now, load_index(d, photo_mod.OUT_DIR))
                is_queued = not bool((fmap.get(photo_id) or {}).get("fresh"))
            except ProjectError:
                is_queued = False
            if not is_queued:
                item.pop("retouch", None)

        shutil.copy2(src, target)
        # self.save() ve finish_photos() gereksiz eski teslimlik JPG'leri guvenle _trash altina tasir (B36)
        self.save(name, data)
        self._sync_photo_fresh(d, photo_id)
        return self.detail(name)

    def enhance_photo_retouch(self, name: str, photo_id: str, body: dict) -> dict:
        """Isaretli maskeyi ve kullanici notunu gorsel olarak inceleyip FLUX 3 icin iyilestirilmis prompt onerir."""
        from PIL import Image

        d = self.dir(name)
        data = self._raw(name)
        photos = data.get("photos") or []
        item = next((p for p in photos if isinstance(p, dict) and p.get("id") == photo_id), None)
        if item is None:
            raise ApiError(404, f"fotograf kaydi yok: {photo_id}")
        instruction = str(body.get("instruction") or "").strip()
        if not instruction:
            raise ApiError(400, "Önce işaretli alanda ne değişeceğini kısaca yaz.")
        raw_mask = str(body.get("mask_png_b64") or "").strip()
        if not raw_mask:
            raise ApiError(400, "Maske verisi eksik.")
        if "," in raw_mask and raw_mask.startswith("data:"):
            raw_mask = raw_mask.split(",", 1)[1]
        try:
            mask_img = Image.open(io.BytesIO(base64.b64decode(raw_mask, validate=True)))
            mask_img.load()
        except Exception:  # noqa: BLE001
            raise ApiError(400, "Geçersiz maske PNG verisi.") from None

        old_r = item.get("retouch") if isinstance(item.get("retouch"), dict) else None
        keep_base = bool(body.get("keep_base"))
        if keep_base and old_r and isinstance(old_r.get("base"), str) and (d / old_r["base"]).is_file():
            base_path = d / old_r["base"]
        else:
            base_path = d / KEYFRAME_DIR / f"{photo_id}.png"
        if not base_path.is_file():
            raise ApiError(400, "İncelenecek fotoğraf dosyası bulunamadı.")

        assets = self._assets(name, d)
        available = [a["path"] for a in assets.get("designs", [])] + [a["path"] for a in assets.get("references", [])]
        attached = [str(r).strip() for r in (body.get("refs") or []) if str(r).strip()]
        return retouch_ai.enhance_retouch(
            base_path=base_path,
            mask_l=mask_img.convert("L"),
            instruction=instruction,
            scene_prompt=str(item.get("prompt") or ""),
            attached_refs=attached,
            available_assets=available,
        )

    def update_project(self, name: str, fields: dict) -> dict:
        allowed = {"notes", "defaults", "width", "height", "fps", "components"}
        if not isinstance(fields, dict):
            raise ApiError(400, "'fields' bir nesne olmali")
        bad = sorted(set(fields) - allowed)
        if bad:
            raise ApiError(400, f"degistirilemeyen alan: {', '.join(bad)} (izinli: {', '.join(sorted(allowed))})")
        data = self._raw(name)
        for k, v in fields.items():
            if v is None:
                data.pop(k, None)
            else:
                data[k] = v
        detail = self.save(name, data)
        return {"project": {k: detail["project"].get(k) for k in ("project", "model", "width", "height", "fps", "defaults", "notes", "components")}}

    def add_asset_from_path(self, name: str, kind: str, source: str, filename: Optional[str] = None) -> dict:
        src = Path(source).expanduser()
        if not src.is_file():
            raise ApiError(404, f"kaynak dosya yok: {source}")
        with open(src, "rb") as fh:
            return self.add_asset(name, kind, filename or src.name, fh, src.stat().st_size)

    def add_asset(self, name: str, kind: str, filename: str, stream, length: int) -> dict:
        d = self.dir(name)
        if kind not in ASSET_KINDS:
            raise ApiError(400, f"bilinmeyen dosya turu: {kind}")
        rel, exts = ASSET_KINDS[kind]
        filename = Path(filename).name
        if not FILE_RE.match(filename) or Path(filename).suffix.lower() not in exts:
            raise ApiError(400, f"gecersiz dosya adi/uzantisi: {filename!r} (izinli: {', '.join(exts)})")
        if length <= 0 or length > MAX_UPLOAD:
            raise ApiError(413, "dosya bos ya da cok buyuk (en fazla 500 MB)")
        folder = d / rel
        folder.mkdir(parents=True, exist_ok=True)
        tmp = folder / (filename + ".upload")
        left = length
        with open(tmp, "wb") as fh:
            while left > 0:
                chunk = stream.read(min(1 << 20, left))
                if not chunk:
                    break
                fh.write(chunk)
                left -= len(chunk)
        if left:
            tmp.unlink(missing_ok=True)
            raise ApiError(400, "yukleme yarida kesildi")
        tmp.replace(folder / filename)
        out = {"name": filename, "path": f"{rel}/{filename}", "url": self.url(name, folder / filename), "bytes": length}
        if kind == "audio":
            dur_s = voiceover_mod.fast_audio_duration(folder / filename)
            if dur_s is not None:
                out["duration_s"] = dur_s
        return out

    def file(self, name: str, rel: str) -> Path:
        d = self.dir(name).resolve()
        path = (d / rel).resolve()
        if d not in path.parents or not path.is_file():
            raise ApiError(404, "dosya yok")
        if path.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp", ".mp4", ".mov", ".webm", ".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac", ".json", ".log", ".txt", ".zip"):
            raise ApiError(403, "bu dosya turu sunulmuyor")
        return path


_BLENDER_VERSION: list = []


def render_options() -> dict:
    """Render plani icin ayarlar; yerel Blender surumu bir kez sorulur (cagri ~1 sn surer)."""
    if not _BLENDER_VERSION:
        _BLENDER_VERSION.append(render_mod.local_blender_version() or render_mod.DEFAULT_BLENDER)
    return render_mod.options(blender_version=_BLENDER_VERSION[0])


def adapter_settings(adapter, project: Project, shot) -> dict:
    fn = getattr(adapter, "settings_for", None)
    r = fn(project, shot) if fn else {**adapter.MANIFEST.get("defaults", {}), **project.resolved(shot)}
    return {k: v for k, v in r.items() if k != "negative"}


MAX_SWEEP = 6          # bir seed taramasinda shot basina en cok taslak


def final_view(ws, name: str, d: Path) -> Optional[dict]:
    """Son kurgu kaydi (05_outputs/final/index.json) + dosya adresleri; dosyasi silinmis ciktilar atlanir."""
    rec = edit_mod.load_final(d)
    if not rec:
        return None
    outs = []
    for o in rec.get("outputs") or []:
        f = d / edit_mod.FINAL_DIR / str(o.get("file", ""))
        if f.is_file():
            outs.append({**o, "url": ws.url(name, f), "bytes": f.stat().st_size})
    return {**rec, "outputs": outs} if outs else None


def draft_views(ws, name: str, d: Path, project) -> dict[str, list[dict]]:
    """Shot basina diskteki taslaklar (05_outputs/drafts): seed, dosya ve guncellik."""
    index = load_index(d, DRAFT_DIR)
    current: dict[str, str] = {}
    try:                                   # ayarlar degistiyse taslak 'eski' isaretlenir
        seeds_by_shot: dict[str, list[int]] = {}
        for key in index:
            sp = split_draft_id(key)
            if sp:
                seeds_by_shot.setdefault(sp[0], []).append(sp[1])
        for sid, seeds in seeds_by_shot.items():
            if any(s.id == sid for s in project.shots):
                for j in make_plan(d, draft_project(project, [sid], sorted(set(seeds)))).jobs:
                    current[j.id] = j.digest
    except ProjectError:
        pass
    out: dict[str, list[dict]] = {}
    for key, rec in index.items():
        sp = split_draft_id(key)
        f = d / DRAFT_DIR / str(rec.get("file", "")) if isinstance(rec, dict) else None
        if not sp or f is None or not f.is_file():
            continue
        out.setdefault(sp[0], []).append({
            "seed": sp[1], "url": ws.url(name, f), "bytes": f.stat().st_size, "created_at": rec.get("created_at"),
            "gen_seconds": rec.get("seconds"), "stale": current.get(key) != rec.get("digest"),
        })
    for rows in out.values():
        rows.sort(key=lambda r: (r["created_at"] or "", r["seed"]))
    return out


def photo_draft_views(ws, name: str, d: Path, project) -> dict[str, list[dict]]:
    """Fotograf basina diskteki taslaklar (05_outputs/drafts/<id>__s<seed>.png): seed, dosya ve guncellik."""
    if not project.photos:
        return {}
    index = load_index(d, DRAFT_DIR)
    photo_ids = {p.id for p in project.photos}
    current: dict[str, str] = {}
    try:
        seeds_by_photo: dict[str, list[int]] = {}
        for key in index:
            sp = split_draft_id(key)
            if sp and sp[0] in photo_ids:
                seeds_by_photo.setdefault(sp[0], []).append(sp[1])
        for pid, seeds in seeds_by_photo.items():
            for j in photo_mod.make_plan(d, photo_mod.draft_photos(project, [pid], sorted(set(seeds))), write_cache=False).jobs:
                current[j.id] = j.digest
    except ProjectError:
        pass
    out: dict[str, list[dict]] = {}
    for key, rec in index.items():
        sp = split_draft_id(key)
        f = d / DRAFT_DIR / str(rec.get("file", "")) if isinstance(rec, dict) else None
        if not sp or sp[0] not in photo_ids or f is None or not f.is_file():
            continue
        out.setdefault(sp[0], []).append({
            "seed": sp[1], "url": ws.url(name, f), "bytes": f.stat().st_size, "created_at": rec.get("created_at"),
            "gen_seconds": rec.get("seconds"), "stale": current.get(key) != rec.get("digest"),
        })
    for rows in out.values():
        rows.sort(key=lambda r: (r["created_at"] or "", r["seed"]))
    return out


def download_sizes(adapter, profile: str, project, pending: set[str]) -> dict:
    """Oturumda inecek agirlik (GB): bekleyen butun shot'lar icin ve her shot tek basina uretilirse.

    Yan modeller (ikinci ana model, LoRA, yama) shot'in moduna ve kalitesine gore eklenir; onay penceresi bunu gosterir.
    """
    def gb(shots) -> float:
        return round(sum(f["bytes"] for f in adapter.files_for(profile, project, shots)) / 1e9, 1) if shots else 0.0

    return {"pending_gb": gb([s for s in project.shots if s.id in pending]),
            "by_shot": {s.id: gb([s]) for s in project.shots}}


def run_estimates(adapter, profile: str, project, pending: set[str], index: dict) -> dict:
    """Onay penceresi icin tahmini sure ve kredi: bekleyen butun shot'lar ve her shot tek basina."""
    cfg = settings_mod.load()
    gpu = cfg["generate_gpu"]
    measured = {sid: rec["seconds"] for sid, rec in index.items() if isinstance(rec, dict) and rec.get("seconds")}
    todo = [s for s in project.shots if s.id in pending]
    return {"gpu": gpu, "rate": estimate_mod.rate_for(gpu), "budget_cu": cfg.get("max_cu_per_job") or 0,
            "pending": estimate_mod.estimate(adapter, profile, project, todo, gpu, measured),
            "by_shot": {s.id: estimate_mod.estimate(adapter, profile, project, [s], gpu, measured) for s in project.shots}}


def model_info(name: str) -> dict:
    m = get_adapter(name).MANIFEST
    profile = m["profiles"][m["default_profile"]["40"]]
    files = list(profile.get("files", []))
    families = [sum(f["bytes"] for f in fam) for fam in profile.get("family_files", {}).values()]
    base = sum(f["bytes"] for f in files) + (min(families) if families else 0)   # en kucuk kullanilabilir set
    return {
        "id": name, "display_name": m["display_name"], "license": m["license"], "audio": bool(m.get("audio")),
        "modes": m["capabilities"], "constraints": m["constraints"], "defaults": m.get("defaults", {}),
        "presets": sorted({p for mode in m.get("presets", {}).values() if isinstance(mode, dict) for p in mode}),
        "min_vram_gb": m.get("require", {}).get("min_vram_gb"),
        "base_weights_gb": round(base / 1e9, 1),
        "components": [dict(c) for c in m.get("components", [])],
        "gated": bool(m.get("gated")), "repo": profile.get("repo"), "draft_preset": m.get("draft_preset"),
        "shared_gb": m.get("shared_gb"),
        "mode_inputs": {mode: {"required": list(MODE_INPUTS[mode][0]), "optional": list(MODE_INPUTS[mode][1])}
                        for mode in m["capabilities"]},
    }


# -- is kuyrugu ----------------------------------------------------------------
def _dirs(project_dir: Path, params: dict, ctx) -> list[Path]:
    names = params.get("projects") or [project_dir.name]
    return [ctx.ws.dir(n) if ctx else project_dir.parent / n for n in names]


def _common(params: dict, ctx) -> dict:
    cfg = settings_mod.load() if ctx else dict(settings_mod.DEFAULTS)
    wait = params.get("wait_capacity_min")
    kw: dict = {"wait_capacity_s": 60 * int(cfg["wait_capacity_min"] if wait is None else wait)}
    if ctx:
        def _on_delivered(d: Path, p: Path) -> None:
            ctx.jobs.record_delivered(d, p)
            backup.backup_file(settings_mod.load(), d, p)
        kw["on_delivered"] = _on_delivered
    # Kredi siniri yalniz video uretimine uygulanir (render ucuz kartta calisir ve kendi sure sinirina sahiptir).
    return {"cfg": cfg, "kw": kw, "max_cu": float(cfg.get("max_cu_per_job") or 0)}


def _resolve_fallback_gpus(params: dict, cfg: dict, primary_gpu: str) -> list[str]:
    """Yogunlukta otomatik denenecek yedek GPU listesi.

    - params icinde `fallback_gpu` acikca verildiyse (None/""/"none" dahil) o tercih gecerlidir.
    - Yoksa genel ayarlardaki `fallback_gpu` kullanilir; ancak ucuz T4/L4 islerinin sessizce
      >2x pahali karta sicramamasi icin maliyet orani denetlenir (A100 <-> G4 her zaman aciktir).
    """
    if "fallback_gpu" in params:
        raw = params.get("fallback_gpu")
        if raw in (None, "", "none", "NONE", "off", "OFF"):
            return []
        return [str(raw).strip().upper()]
    fb = cfg.get("fallback_gpu")
    if not fb:
        return []
    fb_s = str(fb).strip().upper()
    if estimate_mod.rate_for(fb_s) > estimate_mod.rate_for(primary_gpu) * 2.0:
        return []
    return [fb_s]


def _parse_fallback_gpu_param(body: dict) -> Optional[str]:
    raw = body.get("fallback_gpu")
    if raw in (None, "", "none", "NONE", "off", "OFF"):
        return None
    g = str(raw).strip().upper()
    if g not in ("T4", "L4", "A100", "G4", "H100"):
        raise ApiError(400, f"gecersiz yedek GPU: {raw}")
    return g


HANDOFF_S = 120          # sirada is varken oturumun el degistirmesi icin guvenlik payi (is hemen baslar)


def _keep_decider(ctx, cfg: dict, gpu: str):
    """Is bittigi anda cagrilir: oturum acik birakilsin mi, kac saniye? Sirada ayni kart + modelle, once render
    gerektirmeyen bir video isi varsa evet (o is oturumu hemen devralir). Yoksa ayardaki bos bekleme suresi."""
    idle = 60 * int(cfg.get("keep_session_min") or 0)
    if not ctx:
        return idle

    def decide(model: str) -> float:
        nxt = ctx.jobs.next_queued()
        if not nxt or nxt["kind"] not in ("generate", "pipeline", "photo"):
            return idle
        p = nxt.get("params") or {}
        if (p.get("gpu") or cfg["generate_gpu"]) != gpu:
            return idle
        try:
            dirs = [ctx.ws.dir(n) for n in (p.get("projects") or [nxt["project"]])]
            if nxt["kind"] == "photo":                       # fotograf isi yalniz AYNI fotograf modelinin oturumunu devralir
                next_models = {photo_mod.photo_adapter(load_project(d)).NAME for d in dirs}
                return max(idle, HANDOFF_S) if next_models == {model} else idle
            if nxt["kind"] == "pipeline":                    # once render gerekiyorsa oturum zaten kapanacak
                opts = render_options()
                for d in dirs:
                    if not (d / render_mod.SCENE_DIR).is_dir():
                        continue
                    try:
                        todo, _ = render_mod.plan_renders(d, opts, force=False)
                    except ProjectError:
                        todo = []
                    if todo:
                        return idle
                with_photos = [d for d in dirs if photos_pending(d)]
                if with_photos:                              # siradaki oturum fotograf oturumu olacak
                    next_models = {photo_mod.photo_adapter(load_project(d)).NAME for d in with_photos}
                    return max(idle, HANDOFF_S) if next_models == {model} else idle
                with_shots = [d for d in dirs if (d / PROJECT_FILE).is_file() and load_project(d).shots]
                if not with_shots or any(load_project(d).model != model for d in with_shots):
                    return idle
                return max(idle, HANDOFF_S)
            if any(load_project(d).model != model for d in dirs):
                return idle
        except (ProjectError, ApiError, OSError):
            return idle
        return max(idle, HANDOFF_S)

    return decide


def _effective_max_cu(params: dict, c: dict) -> float:
    override = params.get("max_cu")
    if override is not None:
        return max(0.0, float(override))
    return float(c["max_cu"])


def _run_generate(project_dir: Path, params: dict, say, on_status, should_stop, ctx=None) -> dict:
    """Bir ya da birden fazla projeyi uretir (ayni modeldekiler tek oturumda)."""
    c = _common(params, ctx)
    token = ctx.hf.token() if ctx else None
    gpu = params.get("gpu") or c["cfg"]["generate_gpu"]
    return run_projects(_dirs(project_dir, params, ctx),
                        only={project_dir.name: params["only"]} if params.get("only") else None,
                        force=bool(params.get("force")), gpu=gpu,
                        say=say, on_status=on_status, should_stop=should_stop,
                        secrets={"HF_TOKEN": token} if token else None, max_cu=_effective_max_cu(params, c),
                        draft=bool(params.get("draft")), seeds=params.get("seeds"),
                        keep_session_s=_keep_decider(ctx, c["cfg"], gpu),
                        fallback_gpus=_resolve_fallback_gpus(params, c["cfg"], gpu),
                        **c["kw"])


def _run_photo(project_dir: Path, params: dict, say, on_status, should_stop, ctx=None) -> dict:
    """Projelerin fotograf kayitlarini uretir (fotograf modeli; kareler 04_assets/keyframes altina iner)."""
    c = _common(params, ctx)
    token = ctx.hf.token() if ctx else None
    dirs = _dirs(project_dir, params, ctx)
    is_draft = bool(params.get("draft"))
    # Akilli GPU yonlendirmesi: fotograf taslaklarinda kullanici acik kart secmediyse ekonomik L4 INT8 kullan (~4x ucuz)
    if params.get("gpu"):
        gpu = params["gpu"]
    elif is_draft and all(photo_mod.photo_adapter(load_project(d)).NAME == "flux3_klein" for d in dirs if (d / PROJECT_FILE).is_file()):
        gpu = c["cfg"].get("photo_draft_gpu") or c["cfg"].get("photo_gpu") or "L4"
    else:
        gpu = c["cfg"].get("photo_gpu") or c["cfg"]["generate_gpu"]
    try:
        return run_projects(dirs,
                            only={project_dir.name: params["only"]} if params.get("only") else None,
                            force=bool(params.get("force")), gpu=gpu,
                            say=say, on_status=on_status, should_stop=should_stop,
                            secrets={"HF_TOKEN": token} if token else None, max_cu=_effective_max_cu(params, c),
                            draft=is_draft, seeds=params.get("seeds"),
                            keep_session_s=_keep_decider(ctx, c["cfg"], gpu), kind="photo",
                            fallback_gpus=_resolve_fallback_gpus(params, c["cfg"], gpu), **c["kw"])
    finally:                                   # inen kareler icin bindirmeli gorseller (yerelde); taslakta atlanir
        if not is_draft:
            for d in dirs:
                try:
                    photo_mod.finish_photos(d, load_project(d), say=say)
                except Exception as e:  # noqa: BLE001
                    say(f"bindirme adimi atlandi ({d.name}): {e}")


def photos_pending(d: Path) -> bool:
    """Bu projede uretilmeyi bekleyen fotograf var mi? (Salt-okunur, L4/A100 profil uyumlu.)"""
    try:
        project = load_project(d)
        if not project.photos:
            return False
        fresh = photo_mod.photo_freshness(d, project, load_index(d, photo_mod.OUT_DIR))
        return any(not info["fresh"] for info in fresh.values())
    except ProjectError:
        return bool((d / PROJECT_FILE).is_file() and load_project(d).photos)     # girdi eksik: asama hatayi gostersin


def photo_info(model: str | None = None) -> dict:
    m = photo_mod.adapter_for(model).MANIFEST
    prof = m["profiles"][m["default_profile"]["40"]]
    profiles = {
        pid: {
            "gb": round(sum(f["bytes"] for f in pdata["files"]) / 1e9, 1),
            "min_vram_gb": (pdata.get("require") or m["require"]).get("min_vram_gb", 38),
            "variant": pdata.get("variant") or "distilled",
            "note": pdata.get("note", ""),
        }
        for pid, pdata in m["profiles"].items()
    }
    return {"id": m["name"], "name": m["display_name"], "license": m["license"], "gated": bool(m.get("gated")),
            "repo": prof["repo"], "gb": round(sum(f["bytes"] for f in prof["files"]) / 1e9, 1),
            "constraints": m["constraints"], "profiles": profiles,
            "supports_t2i": m["name"] == "flux3_klein",
            "supports_boxes": m["name"] == "flux3_klein",
            "supports_upsampler": bool(prof.get("upsampler_files"))}


def _run_render(project_dir: Path, params: dict, say, on_status, should_stop, ctx=None) -> dict:
    c = _common(params, ctx)
    gpu = params.get("gpu") or c["cfg"]["render_gpu"]
    return render_mod.render_projects(_dirs(project_dir, params, ctx),
                                      only={project_dir.name: params["only"]} if params.get("only") else None,
                                      force=bool(params.get("force")), gpu=gpu,
                                      samples=params.get("samples"), blender_version=render_options()["blender_version"],
                                      say=say, on_status=on_status, should_stop=should_stop,
                                      max_cu=_effective_max_cu(params, c),
                                      fallback_gpus=_resolve_fallback_gpus(params, c["cfg"], gpu), **c["kw"])


PIPELINE_STAGE_LABEL = {"render": "Blender render", "photo": "Fotoğraf", "video": "Video", "media": "Son işlem & kurgu"}


def _run_pipeline(project_dir: Path, params: dict, say, on_status, should_stop, ctx=None) -> dict:
    """Projeleri uctan uca hazirlar: Blender render'lari -> fotograflar -> videolar -> otomatik son-islem.

    Kalan kredi sinirini (max_cu_per_job) asamalar arasi tasir ve hata/kapasite kesintisinde
    `completed_stages` + `remaining_stages` alanlarini donerek kalinan yerden devam etmeyi saglar.
    """
    dirs = _dirs(project_dir, params, ctx)
    c_base = _common(params, ctx)
    total_cap = _effective_max_cu(params, c_base)
    allowed_stages = set(params.get("stages") or ("render", "photo", "video", "media"))
    opts = render_options()
    need = []
    if "render" in allowed_stages:
        for d in dirs:
            if not (d / render_mod.SCENE_DIR).is_dir():
                continue
            try:
                todo, _ = render_mod.plan_renders(d, opts, force=False)
            except ProjectError:
                todo = []
            if todo:
                need.append(d)
    has_photos_stage = "photo" in allowed_stages and any(photos_pending(d) for d in dirs)
    has_video_stage = "video" in allowed_stages and any((d / PROJECT_FILE).is_file() and load_project(d).shots for d in dirs)
    planned_stages: list[str] = []
    if need:
        planned_stages.append("render")
    if has_photos_stage:
        planned_stages.append("photo")
    if has_video_stage:
        planned_stages.append("video")

    result: dict = {
        "done": [], "failed": [], "skipped": [], "stages": [],
        "planned_stages": planned_stages, "completed_stages": [], "remaining_stages": list(planned_stages),
    }

    def _remaining_cu() -> Optional[float]:
        if total_cap <= 0:
            return None
        return max(0.0, total_cap - float(result.get("cu_spent") or 0.0))

    def _set_remaining(failed_stage: str) -> None:
        if failed_stage in planned_stages:
            idx = planned_stages.index(failed_stage)
            result["remaining_stages"] = planned_stages[idx:]
        else:
            result["remaining_stages"] = [s for s in planned_stages if s not in result["completed_stages"]]

    def merge(res: dict, prefix: str) -> None:
        result["stages"].append(prefix)
        result["done"] += [f"{prefix}:{x}" for x in res.get("done", [])]
        result["skipped"] += res.get("skipped", [])
        result["failed"] += [{**f, "id": f"{prefix}:{f.get('id') or f.get('name')}"} for f in res.get("failed", [])]
        result["cu_spent"] = round(result.get("cu_spent", 0) + (res.get("cu_spent") or 0), 2)
        result["seconds"] = result.get("seconds", 0) + (res.get("seconds") or 0)
        if res.get("error"):
            result["error"] = res["error"]
        elif not res.get("failed"):
            result["completed_stages"].append(prefix)
            result["remaining_stages"] = [s for s in planned_stages if s not in result["completed_stages"]]

    def run_stage(prefix: str, fn: Callable[[Optional[float]], dict]) -> None:
        """Asama hatasi onceki asamalarin ciktisini ve harcanan CU'yu silmesin diye hatayi sonuca yazar."""
        rem = _remaining_cu()
        if total_cap > 0 and rem is not None and rem <= 0.0:
            msg = (f"butce asildi: toplam sinir {total_cap:g} CU, onceki asamalarda harcanan "
                   f"~{result.get('cu_spent', 0):.2f} CU. {PIPELINE_STAGE_LABEL[prefix]} asamasi baslatilmadi.")
            say(f"HATA ({PIPELINE_STAGE_LABEL[prefix]} aşaması): {msg}")
            _set_remaining(prefix)
            merge({"error": msg}, prefix)
            return
        try:
            res = fn(rem)
        except (ProjectError, ColabError, RunError) as e:
            _set_remaining(prefix)
            if should_stop() or not (result["done"] or result.get("cu_spent")):
                raise                                   # iptal ya da henuz is yok: eski davranis (iptal/hata durumu)
            say(f"HATA ({PIPELINE_STAGE_LABEL[prefix]} aşaması): {e}")
            prior_note = f"önceki aşamalarda {result.get('cu_spent', 0):.2f} CU harcandı" if result.get("cu_spent") else "önceki aşamalar tamamlandı"
            res = {"error": f"{PIPELINE_STAGE_LABEL[prefix]} aşaması başarısız ({prior_note}): {e}"}
        merge(res, prefix)
        if result["failed"] or result.get("error"):
            _set_remaining(prefix)

    if need:
        say(f"Blender render'ları: {', '.join(d.name for d in need)}")
        run_stage("render", lambda rem: _run_render(need[0], {**params, "projects": [d.name for d in need], "only": None, "gpu": None, "max_cu": rem},
                                                    say, on_status, should_stop, ctx))
        if result["failed"] or result.get("error"):
            say("Render aşamasında hata var; sonraki aşamalara geçilmedi.")
            return result
    else:
        say("Render edilecek Blender çıktısı yok.")
    with_photos = [d for d in dirs if "photo" in allowed_stages and photos_pending(d)]
    if with_photos:
        if "photo" not in planned_stages:
            planned_stages.append("photo")
        say(f"Fotoğraf üretimi: {', '.join(d.name for d in with_photos)}")
        run_stage("photo", lambda rem: _run_photo(with_photos[0], {**params, "projects": [d.name for d in with_photos], "only": None, "max_cu": rem},
                                                  say, on_status, should_stop, ctx))
        if result["failed"] or result.get("error"):
            say("Fotoğraf aşamasında hata var; video üretimine geçilmedi.")
            return result
    with_shots = [d for d in dirs if "video" in allowed_stages and (d / PROJECT_FILE).is_file() and load_project(d).shots]
    if not with_shots:
        say("Üretilecek shot yok.")
        result["remaining_stages"] = []
        return result
    if "video" not in planned_stages:
        planned_stages.append("video")
    say(f"Video üretimi: {', '.join(d.name for d in with_shots)}")
    run_stage("video", lambda rem: _run_generate(with_shots[0], {**params, "projects": [d.name for d in with_shots], "only": None, "max_cu": rem},
                                                 say, on_status, should_stop, ctx))
    if result["failed"] or result.get("error"):
        say("Video aşamasında hata var; otomatik son-işlem / kurguya geçilmedi.")
        return result
    media_dirs = [d for d in with_shots if "media" in allowed_stages and colab_media_mod.has_auto_post_stages(load_project(d))]
    if len(media_dirs) == 1:
        say(f"Otomatik Colab Son İşlem & Kurgu: {media_dirs[0].name}")
        run_stage("media", lambda _rem: _run_media(media_dirs[0], {**params, "task": "batch", "gpu": None}, say, on_status, should_stop, ctx))
    elif len(media_dirs) > 1:
        say(f"Otomatik Toplu Colab Son İşlem & Kurgu (tek T4 oturumu, {len(media_dirs)} proje): {', '.join(d.name for d in media_dirs)}")
        c = _common(params, ctx)
        gpu = params.get("gpu") or c["cfg"]["render_gpu"]
        run_stage("media", lambda _rem: colab_media_mod.run_colab_media_batch_projects(
            media_dirs,
            brand=c["cfg"].get("brand"),
            gpu=gpu,
            say=say,
            on_status=on_status,
            should_stop=should_stop,
            on_delivered=c["kw"].get("on_delivered"),
            wait_capacity_s=c["kw"].get("wait_capacity_s", 0),
            fallback_gpus=_resolve_fallback_gpus(params, c["cfg"], gpu),
        ))
    if not result["failed"] and not result.get("error"):
        result["remaining_stages"] = []
    return result


def _run_media(project_dir: Path, params: dict, say, on_status, should_stop, ctx=None) -> dict:
    """QC, Kategori B Kompozitleme, Post-Produksiyon ve FFmpeg Kurguyu %100 Colab'da calistirir."""
    c = _common(params, ctx)
    gpu = params.get("gpu") or c["cfg"]["render_gpu"]
    return colab_media_mod.run_colab_media(
        project_dir,
        params,
        brand=c["cfg"].get("brand"),
        gpu=gpu,
        say=say,
        on_status=on_status,
        should_stop=should_stop,
        on_delivered=c["kw"].get("on_delivered"),
        wait_capacity_s=c["kw"].get("wait_capacity_s", 0),
        fallback_gpus=_resolve_fallback_gpus(params, c["cfg"], gpu),
    )


def _run_resume(project_dir: Path, params: dict, say, on_status, should_stop, ctx=None) -> dict:
    """Yarida kalmis acik Colab oturumuna yeniden baglanir, hazir ciktilari kurtarir ve oturumu kapatir."""
    c = _common(params, ctx)
    return resume_active_session(
        session_name=params.get("session"),
        say=say,
        on_status=on_status,
        should_stop=should_stop,
        on_delivered=c["kw"].get("on_delivered"),
        stop_when_done=bool(params.get("stop_when_done", True)),
    )


def _run_cloud(project_dir: Path, params: dict, say, on_status, should_stop, ctx=None) -> dict:
    """BYOK Frontier API (fal.ai / Gemini Veo 3.1 & Nano Banana / OpenAI Sora 2) uretim iscisi."""
    c = _common(params, ctx)
    vault = ctx.cloud if ctx is not None else cloud_api_mod.CloudVault()
    return cloud_api_mod.run_cloud_job(
        project_dir,
        params,
        vault=vault,
        say=say,
        on_status=on_status,
        should_stop=should_stop,
        on_delivered=c["kw"].get("on_delivered"),
    )


RUNNERS: dict[str, Callable] = {"generate": _run_generate, "render": _run_render, "photo": _run_photo,
                                "media": _run_media, "cloud": _run_cloud, "resume": _run_resume, "review": _run_review}


# -- ortam denetimi --------------------------------------------------------------
class Doctor:
    """Colab CLI / hesap / Blender / ffmpeg durumu (CLI cagrilari yavas: kisa sure onbelleklenir)."""

    def __init__(self, driver_factory: Callable[[], CliDriver] = CliDriver, ttl: float = 20.0):
        self.factory, self.ttl = driver_factory, ttl
        self.cache: Optional[tuple[float, dict]] = None
        self.lock = threading.Lock()
        self.refreshing = False

    def report(self, fresh: bool = False) -> dict:
        """fresh=False: onbellekteki rapor hemen doner; eskimisse arka planda yenilenir (sayfa beklemez)."""
        cached = self.cache
        if cached and not fresh:
            if time.time() - cached[0] >= self.ttl and not self.refreshing:
                self.refreshing = True
                threading.Thread(target=self._refresh, name="studio-doctor", daemon=True).start()
            return cached[1]
        return self._refresh()

    def _refresh(self) -> dict:
        try:
            with self.lock:
                out = self._collect()
                self.cache = (time.time(), out)
                return out
        finally:
            self.refreshing = False

    def _collect(self) -> dict:
        colab: dict = {"found": False, "logged_in": False, "exe": None, "error": None}
        try:
            d = self.factory()
            colab.update(found=True, exe=d.exe)
            u = d.usage()
            colab.update(logged_in=True, balance=u.balance, rate_per_hour=u.rate_per_hour, active=u.active)
            colab["sessions"] = [s.raw for s in d.sessions()] if u.active else []
        except ColabError as e:
            colab["error"] = str(e)
        blender = {"found": False, "version": None}
        try:
            blender.update(found=True, exe=render_mod.find_blender(), version=render_mod.local_blender_version())
        except ProjectError:
            pass
        return {"colab": colab, "blender": blender, "ffmpeg": {"found": bool(shutil.which("ffmpeg")), "install": " ".join(accounts.ffmpeg_install_command() or []) or None},
                "checked_at": time.time()}


# -- HTTP ------------------------------------------------------------------------
class App:
    def __init__(self, workspace: str | Path, ui_dir: Optional[str | Path] = None, dev: bool = False,
                 runners: Optional[dict[str, Callable]] = None, doctor: Optional[Doctor] = None,
                 claude: Optional["ClaudeLink"] = None, hf: Optional[accounts.HuggingFace] = None,
                 colab_login: Optional[accounts.ColabLogin] = None, scheduler: bool = False,
                 library_dir: Optional[str | Path] = None,
                 cloud: Optional[cloud_api_mod.CloudVault] = None,
                 ai: Optional[StudioAI] = None,
                 persist_jobs: Optional[bool] = None,
                 enforce_run_gate: Optional[bool] = None):
        self.ws = Workspace(workspace)
        self._explicit_library_dir = Path(library_dir).expanduser().resolve() if library_dir else None
        self._library: Optional[AssetLibrary] = None
        self.doctor = doctor or Doctor()
        self.hf = hf or accounts.HuggingFace()
        self.cloud = cloud or cloud_api_mod.CloudVault()
        self.ai = ai or StudioAI(self.ws.root, lambda: self.library)
        self.colab_login = colab_login or accounts.ColabLogin()
        self.enforce_run_gate: bool = (runners is None) if enforce_run_gate is None else bool(enforce_run_gate)
        self._run_plans: dict[str, dict] = {}
        self._run_plans_lock = threading.Lock()
        if runners is None:                    # gercek calistiricilar uygulama baglamini (ayarlar, anahtar) gorur
            runners = {"generate": lambda *a: _run_generate(*a, ctx=self), "render": lambda *a: _run_render(*a, ctx=self),
                       "pipeline": lambda *a: _run_pipeline(*a, ctx=self), "photo": lambda *a: _run_photo(*a, ctx=self),
                       "media": lambda *a: _run_media(*a, ctx=self), "cloud": lambda *a: _run_cloud(*a, ctx=self),
                       "resume": lambda *a: _run_resume(*a, ctx=self), "review": _run_review}
        keep_history = scheduler if persist_jobs is None else bool(persist_jobs)
        # Is bitince hesap raporu eskimistir (bakiye dustu, oturum kapandi): arka planda yenile.
        self.jobs = JobManager(
            self.ws,
            runners,
            on_finish=self._job_finished,
            path=(settings_mod.config_dir() / "jobs.json") if keep_history else None,
            max_concurrent=lambda: int(settings_mod.load().get("max_concurrent_sessions") or 1),
        )
        self.scheduler = schedule_mod.Scheduler(
            lambda kind, projects: self.jobs.submit(kind, projects[0], {"projects": projects, "force": False, "only": None,
                                                                         "gpu": None, "samples": None}),
            start=scheduler)
        self.claude = claude or ClaudeLink(self.ws.root)
        self.ui_dir = Path(ui_dir).resolve() if ui_dir else None
        self.dev = dev
        self.token = os.environ.get("STUDIO_TOKEN") or secrets.token_urlsafe(24)
        self.allowed_hosts: set[str] = set()
        self.allowed_origins: set[str] = set()
        self._server: Optional[ThreadingHTTPServer] = None

    @property
    def library(self) -> AssetLibrary:
        """Yerel kalici varlik kutuphanesi (ayar degisirse yeni klasore baglanir)."""
        cfg = self._explicit_library_dir
        if cfg is None:
            raw = settings_mod.load().get("library_dir")
            cfg = Path(raw).expanduser().resolve() if raw else (self.ws.root / "_library").resolve()
        if self._library is None or self._library.root != cfg:
            self._library = AssetLibrary(cfg)
        return self._library

    def register_run_plan(self, plan: dict) -> None:
        now = time.time()
        with self._run_plans_lock:
            stale = [k for k, v in self._run_plans.items() if v["expires_at"] < now]
            for k in stale:
                self._run_plans.pop(k, None)
            self._run_plans[str(plan["plan_id"])] = {
                "kind": str(plan["kind"]),
                "projects": list(plan["projects"]),
                "expires_at": float(plan["expires_at"]),
            }

    def consume_run_plan(self, plan_id: Optional[str], kind: str, projects: list[str]) -> None:
        if not self.enforce_run_gate:
            return
        pid = str(plan_id or "").strip()
        now = time.time()
        with self._run_plans_lock:
            stale = [k for k, v in self._run_plans.items() if v["expires_at"] < now]
            for k in stale:
                self._run_plans.pop(k, None)
            rec = self._run_plans.get(pid)
            if (
                not rec
                or now > rec["expires_at"]
                or rec["kind"] != kind
                or rec["projects"] != list(projects)
            ):
                raise ApiError(428, "Colab üretimi başlatmak için geçerli bir ön onay planı (plan_id) gerekir.")
            self._run_plans.pop(pid, None)

    def prepare_shutdown(self, wait_s: float = 4.0) -> dict:
        """Temiz kapanis: siradaki/calisan isleri durdurur, acik Colab oturumlarini kapatir."""
        cancelled = self.jobs.cancel_all()
        if wait_s > 0:
            end = time.time() + wait_s
            while self.jobs.busy() and time.time() < end:
                time.sleep(0.05)
        released = KEEPER.release()
        return {"ok": True, "cancelled": cancelled, "released": released, "busy": self.jobs.busy()}

    def _job_finished(self) -> None:
        # Hesap raporu eskidi (bakiye dustu, oturum kapandi): arka planda yenile; istenirse bildirim gonder.
        threading.Thread(target=self.doctor.report, kwargs={"fresh": True}, name="studio-doctor", daemon=True).start()
        with self.jobs.lock:
            done = [j for j in self.jobs.jobs if j["finished_at"] and not j.get("recorded")]
            for j in done:
                j["recorded"] = True
            rows = [dict(j) for j in done]
        for row in rows:                                    # uretim kayitlari (Uretim sayfasi)
            stats_mod.record(row)
        url = settings_mod.load().get("webhook_url")
        if not url:
            return
        with self.jobs.lock:
            job = next((j for j in reversed(self.jobs.jobs) if j["finished_at"]), None)
            if job is None or job["kind"] == "review":
                return
            res = job.get("result") or {}
            text = (f"Colab Video Studio — {', '.join(job['projects'])}: "
                    + ("tamamlandı" if job["state"] == "done" else "durduruldu" if job["state"] == "cancelled" else "HATA")
                    + f" · {len(res.get('done') or [])} çıktı"
                    + (f" · {res['cu_spent']} CU" if res.get("cu_spent") is not None else "")
                    + (f" · {str(job.get('error'))[:160]}" if job["state"] == "error" and job.get("error") else ""))
        threading.Thread(target=schedule_mod.notify, args=(url, text), name="studio-notify", daemon=True).start()

    def bind(self, port: int) -> None:
        self.allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        self.allowed_origins = {f"http://{h}" for h in self.allowed_hosts}
        if self.dev:
            self.allowed_origins |= {"http://localhost:5173", "http://127.0.0.1:5173"}

    # Her yol: (metot, desen) -> islev(app, eslesme, govde, istek)
    def route(self, method: str, path: str, body, handler) -> tuple[int, object]:
        for (m, pattern), fn in ROUTES.items():
            match = re.fullmatch(pattern, path)
            if m == method and match:
                return 200, fn(self, match, body, handler)
        raise ApiError(404, f"yol yok: {method} {path}")


def _json_body(body) -> dict:
    if not isinstance(body, dict):
        raise ApiError(400, "JSON govdesi gerekli")
    return body


def r_state(app: App, m, body, h):
    return {"version": VERSION, "workspace": str(app.ws.root), "dev": app.dev, "busy": app.jobs.busy()}


def r_shutdown(app: App, m, body, h):
    """Masaustu kabugu kapanirken cagirir: oturumlari temizce kapatip HTTP servisini durdurur."""
    wait_s = 4.0
    if isinstance(body, dict) and body.get("wait_s") is not None:
        try:
            wait_s = max(0.0, min(15.0, float(body["wait_s"])))
        except (TypeError, ValueError):
            wait_s = 4.0
    res = app.prepare_shutdown(wait_s=wait_s)
    srv = app._server
    if srv is not None:
        def _stop():
            time.sleep(0.05)
            srv.shutdown()
        threading.Thread(target=_stop, name="studio-shutdown", daemon=True).start()
    return res


def r_doctor(app: App, m, body, h):
    return app.doctor.report(fresh="fresh=1" in (urlsplit(h.path).query or ""))


def shot_templates() -> list[dict]:
    """Hazir shot tarifleri (kutu acilisi, el yerlestirme, makro...). {product} yer tutucusu arayuzde doldurulur."""
    try:
        data = json.loads((Path(__file__).resolve().parent / "shot_templates.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [t for t in data if isinstance(t, dict) and t.get("id") and t.get("mode") and "{product}" in str(t.get("prompt", ""))]


def r_catalog(app: App, m, body, h):
    return {"models": [model_info(n) for n in ADAPTERS], "photo_models": [photo_info(n) for n in PHOTO_ADAPTERS], "shot_templates": shot_templates()}


def r_projects(app: App, m, body, h):
    return {"projects": [app.ws.summary(n) for n in app.ws.names()]}


def r_project_create(app: App, m, body, h):
    b = _json_body(body)
    try:
        width, height = int(b.get("width", 0)), int(b.get("height", 0))
    except (TypeError, ValueError):
        raise ApiError(400, "genislik/yukseklik sayi olmali") from None
    return app.ws.create(str(b.get("name", "")), str(b.get("model", "")), width, height, b.get("delivery"), b.get("components"))


def r_project(app: App, m, body, h):
    return app.ws.detail(m["name"])


def r_project_save(app: App, m, body, h):
    return app.ws.save(m["name"], _json_body(body))


def r_project_models(app: App, m, body, h):
    b = _json_body(body)
    vm = str(b["video_model"]).strip() if b.get("video_model") else None
    pm = str(b["photo_model"]).strip() if b.get("photo_model") else None
    return app.ws.set_models(m["name"], video_model=vm, photo_model=pm)


def build_run_plan(app: App, project_names: list[str], body: Optional[dict] = None) -> dict:
    """0 CU / 0 disk yazimi ile uretim oncesi gercekci asama, sure ve kredi (CU) plani uretir."""
    b = body if isinstance(body, dict) else {}
    kind = str(b.get("kind") or "pipeline").strip()
    if kind not in ("render", "photo", "generate", "pipeline", "media"):
        raise ApiError(400, "kind 'render', 'photo', 'generate', 'pipeline' veya 'media' olmali")
    only = b.get("only")
    if only is not None and not (isinstance(only, list) and all(isinstance(x, str) for x in only)):
        raise ApiError(400, "'only' metin listesi olmali")
    force = bool(b.get("force"))
    draft = bool(b.get("draft"))
    seeds = b.get("seeds")
    gpu_override = b.get("gpu") or None
    stages_filter = set(b.get("stages") or ("render", "photo", "video"))
    cfg = settings_mod.load()
    dirs = [app.ws.dir(n) for n in project_names]
    multi = len(dirs) > 1

    stages: list[dict] = []
    warnings: list[str] = []

    # 1) Blender Render asamasi
    if kind in ("render", "pipeline") and "render" in stages_filter:
        r_gpu = (gpu_override if kind == "render" else None) or cfg.get("render_gpu") or "T4"
        opts = render_options()
        todo_outs: list = []
        skipped_cnt = 0
        for d in dirs:
            if not (d / render_mod.SCENE_DIR).is_dir():
                continue
            try:
                todo, skipped = render_mod.plan_renders(d, opts, only if not multi else None, force=force)
                todo_outs.extend(todo)
                skipped_cnt += len(skipped)
            except ProjectError as e:
                if kind == "render":
                    warnings.append(f"{d.name} render: {e}")
        if todo_outs or kind == "render":
            est = estimate_mod.estimate_renders(todo_outs, r_gpu)
            stages.append({
                "stage": "render",
                "label": PIPELINE_STAGE_LABEL["render"],
                "items": [o.id for o in todo_outs],
                "skipped": skipped_cnt,
                "gpu": r_gpu,
                "rate_per_hour": estimate_mod.rate_for(r_gpu),
                "model": "blender",
                "profile": None,
                "gb": est["gb"],
                "est_seconds": est["seconds"],
                "est_cu": est["cu"],
                "blocked": False,
                "block_reason": None,
            })

    # 2) Fotograf asamasi
    if kind in ("photo", "pipeline") and "photo" in stages_filter:
        p_items: list[str] = []
        p_skipped = 0
        total_sec = 0
        total_cu = 0.0
        max_gb = 0.0
        used_gpu = gpu_override or (cfg.get("photo_draft_gpu") if draft else cfg.get("photo_gpu")) or cfg.get("generate_gpu") or "A100"
        used_model: Optional[str] = None
        used_profile: Optional[str] = None
        blocked_reason: Optional[str] = None
        for d in dirs:
            if not (d / PROJECT_FILE).is_file():
                continue
            try:
                proj = load_project(d)
            except ProjectError as e:
                blocked_reason = str(e)
                continue
            if not proj.photos:
                continue
            ad = photo_mod.photo_adapter(proj)
            used_model = used_model or ad.NAME
            if not gpu_override and draft and ad.NAME == "flux3_klein":
                eff_gpu = cfg.get("photo_draft_gpu") or cfg.get("photo_gpu") or "L4"
            else:
                eff_gpu = gpu_override or cfg.get("photo_gpu") or cfg.get("generate_gpu") or "A100"
            used_gpu = eff_gpu
            bkt = photo_mod.bucket_for_gpu(eff_gpu)
            try:
                prof = ad.profile_for(bkt, None)
            except ProjectError as e:
                blocked_reason = str(e)
                prof = ad.profile_for("40", None)
            used_profile = used_profile or prof
            idx = load_index(d, photo_mod.OUT_DIR)
            if draft:
                req = [p for p in proj.photos if not only or p.id in only]
                mult_n = max(1, len(seeds)) if isinstance(seeds, list) and seeds else 1
                todo_photos = [p for p in req for _ in range(mult_n)]
            else:
                fresh = photo_mod.photo_freshness(d, proj, idx, default_gpu=eff_gpu)
                req = [p for p in proj.photos if not only or p.id in only]
                todo_photos = [p for p in req if force or not (fresh.get(p.id) or {}).get("fresh")]
                p_skipped += len(req) - len(todo_photos)
                # Eksik girdi uyarisi (render asamasindan gelmiyorsa)
                for p in todo_photos:
                    finfo = fresh.get(p.id) or {}
                    if finfo.get("error") and kind == "photo":
                        warnings.append(f"{p.id}: {finfo['error']}")
            if todo_photos:
                measured = {pid: rec["seconds"] for pid, rec in idx.items() if isinstance(rec, dict) and rec.get("seconds")}
                est = estimate_mod.estimate_photos(ad, prof, proj, todo_photos, eff_gpu, measured=measured, draft=draft)
                p_items.extend([f"{d.name}/{p.id}" if multi else p.id for p in todo_photos])
                total_sec += est["seconds"]
                total_cu += est["cu"]
                max_gb = max(max_gb, est["gb"])
        if p_items or kind == "photo":
            stages.append({
                "stage": "photo",
                "label": "Fotoğraf (Taslak)" if draft else PIPELINE_STAGE_LABEL["photo"],
                "items": p_items,
                "skipped": p_skipped,
                "gpu": used_gpu,
                "rate_per_hour": estimate_mod.rate_for(used_gpu),
                "model": used_model,
                "profile": used_profile,
                "gb": round(max_gb, 1),
                "est_seconds": int(total_sec),
                "est_cu": round(total_cu, 2),
                "blocked": bool(blocked_reason),
                "block_reason": blocked_reason,
            })

    # 3) Video asamasi
    if kind in ("generate", "pipeline") and "video" in stages_filter:
        v_items: list[str] = []
        v_skipped = 0
        total_sec = 0
        total_cu = 0.0
        max_gb = 0.0
        v_gpu = gpu_override or cfg.get("generate_gpu") or "A100"
        used_model = None
        used_profile = None
        blocked_reason = None
        for d in dirs:
            if not (d / PROJECT_FILE).is_file():
                continue
            try:
                proj = load_project(d)
            except ProjectError as e:
                blocked_reason = str(e)
                continue
            if is_photo_only(proj.model) or not proj.shots:
                continue
            if proj.model not in ADAPTERS:
                blocked_reason = f"bilinmeyen model: {proj.model}"
                continue
            ad = get_adapter(proj.model)
            used_model = used_model or ad.NAME
            eff_fn = getattr(ad, "effective_profile", None)
            prof = eff_fn(proj, "40", None) if callable(eff_fn) else ad.profile_for("40", None)
            used_profile = used_profile or prof
            idx = load_index(d)
            measured = {sid: rec["seconds"] for sid, rec in idx.items() if isinstance(rec, dict) and rec.get("seconds")}
            if draft:
                req_shots = [s for s in proj.shots if not only or s.id in only]
                mult_n = max(1, len(seeds)) if isinstance(seeds, list) and seeds else 1
                todo_shots = [s for s in req_shots for _ in range(mult_n)]
            else:
                try:
                    plan = make_plan(d, proj, only=only if not multi else None)
                    todo_ids = {j.id for j in pending_jobs(d, plan, force=force)}
                    todo_shots = [s for s in proj.shots if s.id in todo_ids]
                    v_skipped += len(plan.jobs) - len(todo_shots)
                except ProjectError:
                    req_shots = [s for s in proj.shots if not only or s.id in only]
                    todo_shots = [s for s in req_shots if force or not (d / RENDER_DIR / f"{s.id}.mp4").is_file()]
                    v_skipped += len(req_shots) - len(todo_shots)
            if todo_shots:
                est = estimate_mod.estimate(ad, prof, proj, todo_shots, v_gpu, measured=measured)
                v_items.extend([f"{d.name}/{s.id}" if multi else s.id for s in todo_shots])
                total_sec += est["seconds"]
                total_cu += est["cu"]
                max_gb = max(max_gb, est["gb"])
            if proj.model == "minimax_h3":
                warnings.append("MiniMax-H3 ticari lisans kisitlidir (ABD/AB/BK); Etsy icin ltx25 veya wan22 onerilir.")
        if v_items or kind == "generate":
            stages.append({
                "stage": "video",
                "label": "Video (Taslak)" if draft else PIPELINE_STAGE_LABEL["video"],
                "items": v_items,
                "skipped": v_skipped,
                "gpu": v_gpu,
                "rate_per_hour": estimate_mod.rate_for(v_gpu),
                "model": used_model,
                "profile": used_profile,
                "gb": round(max_gb, 1),
                "est_seconds": int(total_sec),
                "est_cu": round(total_cu, 2),
                "blocked": bool(blocked_reason),
                "block_reason": blocked_reason,
            })

    if kind == "media":
        task = str(b.get("task") or "post").strip()
        upscaler = str(b.get("upscaler") or "").strip().lower()
        m_gpu = gpu_override or ("A100" if upscaler == "seedvr2" else cfg.get("generate_gpu") or "L4")
        est_sec = 180
        est_cu = round(estimate_mod.rate_for(m_gpu) * (est_sec / 3600.0), 2)
        stages.append({
            "stage": "media",
            "label": f"Bulut Medya ({task})",
            "items": [str(b.get("shot_id") or task)],
            "skipped": 0,
            "gpu": m_gpu,
            "rate_per_hour": estimate_mod.rate_for(m_gpu),
            "model": upscaler or task,
            "profile": None,
            "gb": 6.0 if upscaler == "seedvr2" else 2.0,
            "est_seconds": est_sec,
            "est_cu": est_cu,
            "blocked": False,
            "block_reason": None,
        })

    total_cu_all = round(sum(s["est_cu"] for s in stages), 2)
    total_sec_all = sum(s["est_seconds"] for s in stages)
    doc = app.doctor.report(fresh=False)
    colab_info = doc.get("colab") if isinstance(doc, dict) else {}
    balance_cu = colab_info.get("balance") if isinstance(colab_info, dict) and colab_info.get("logged_in") else None
    max_cu_cap = float(cfg.get("max_cu_per_job") or 0.0)
    exceeds_cap = bool(max_cu_cap > 0 and total_cu_all > max_cu_cap)
    insufficient_balance = bool(balance_cu is not None and total_cu_all > float(balance_cu))
    if exceeds_cap:
        warnings.append(f"Tahmini harcama (~{total_cu_all:.2f} CU) iş başı kredi sınırını ({max_cu_cap:g} CU) aşıyor.")
    if insufficient_balance:
        warnings.append(f"Colab bakiyesi ({balance_cu:.2f} CU) tahmini harcamanın (~{total_cu_all:.2f} CU) altında.")

    plan = {
        "plan_id": uuid.uuid4().hex[:16],
        "expires_at": round(time.time() + 600, 1),
        "kind": kind,
        "projects": list(project_names),
        "draft": draft,
        "force": force,
        "stages": stages,
        "total_items": sum(len(s["items"]) for s in stages),
        "total_seconds": total_sec_all,
        "total_cu": total_cu_all,
        "balance_cu": balance_cu,
        "max_cu_per_job": max_cu_cap,
        "exceeds_cap": exceeds_cap,
        "insufficient_balance": insufficient_balance,
        "nothing_to_do": sum(len(s["items"]) for s in stages) == 0,
        "warnings": list(dict.fromkeys(warnings)),
        "fallback_gpu": cfg.get("fallback_gpu"),
        "gpu_options": [
            {"id": g, "rate_per_hour": estimate_mod.rate_for(g)}
            for g in ("T4", "L4", "A100", "G4")
        ],
    }
    reg = getattr(app, "register_run_plan", None)
    if callable(reg):
        reg(plan)
    return plan


def r_run_plan(app: App, m, body, h):
    return build_run_plan(app, [m["name"]], body)


def r_batch_run_plan(app: App, m, body, h):
    b = _json_body(body)
    projects = b.get("projects")
    if not (isinstance(projects, list) and projects and all(isinstance(x, str) for x in projects)):
        raise ApiError(400, "'projects' bos olmayan bir ad listesi olmali")
    return build_run_plan(app, list(dict.fromkeys(projects)), b)


def r_project_archive(app: App, m, body, h):
    name = m["name"]
    for j in app.jobs.list():
        if j.get("state") in ("queued", "running") and name in (j.get("projects") or [j.get("project")]):
            raise ApiError(409, f"'{name}' projesi şu an çalışan/kuyruktaki bir işte; önce işi durdurun.")
    return app.ws.archive_project(name)


def r_photo_create(app: App, m, body, h):
    b = _json_body(body)
    name = m["name"]
    data = app.ws._raw(name)
    existing = {p.get("id") for p in (data.get("photos") or []) if isinstance(p, dict) and p.get("id")}
    pid = str(b.get("id") or "").strip()
    if not pid:
        n = 1
        while f"photo_{n:02d}" in existing:
            n += 1
        pid = f"photo_{n:02d}"
    fields = {k: v for k, v in b.items() if k != "id"}
    if not str(fields.get("prompt") or "").strip():
        fields["prompt"] = "Natural editorial studio photograph with soft diffused daylight."
    return app.ws.update_photo(name, pid, fields)


def r_photo_patch(app: App, m, body, h):
    return app.ws.update_photo(m["name"], m["pid"], _json_body(body))


def r_photo_delete(app: App, m, body, h):
    return app.ws.remove_photo(m["name"], m["pid"])


def r_shot_create(app: App, m, body, h):
    b = _json_body(body)
    return app.ws.add_shot_flexible(m["name"], b.get("id"), b, video_model=b.get("video_model"))


def r_shot_patch(app: App, m, body, h):
    return app.ws.update_shot(m["name"], m["pid"], _json_body(body))


def r_shot_delete(app: App, m, body, h):
    return app.ws.remove_shot(m["name"], m["pid"])


def r_render_create(app: App, m, body, h):
    b = _json_body(body)
    rid = str(b.get("id") or "").strip()
    if not rid:
        raise ApiError(400, "'id' gerekli")
    fields = {k: v for k, v in b.items() if k != "id"}
    return app.ws.update_render(m["name"], rid, fields)


def r_render_delete(app: App, m, body, h):
    return app.ws.remove_render(m["name"], m["pid"])


def r_job_start(app: App, m, body, h):
    b = body if isinstance(body, dict) else {}
    only = b.get("only")
    if only is not None and not (isinstance(only, list) and all(isinstance(x, str) for x in only)):
        raise ApiError(400, "'only' metin listesi olmali")
    params = {"only": only, "force": bool(b.get("force")), "gpu": b.get("gpu"), "samples": b.get("samples")}
    if "fallback_gpu" in b:
        params["fallback_gpu"] = _parse_fallback_gpu_param(b)
    if m["kind"] == "pipeline" and isinstance(b.get("stages"), list):
        valid_stages = [s for s in b["stages"] if s in ("render", "photo", "video", "media")]
        if valid_stages:
            params["stages"] = valid_stages
    if m["kind"] == "media":
        task = str(b.get("task") or "").strip()
        if task not in ("qc", "composite", "post", "edit", "sam2_track"):
            raise ApiError(400, "media gorevi 'qc', 'composite', 'post', 'edit' veya 'sam2_track' olmali")
        params["task"] = task
        for k in (
            "shot_id", "beauty", "mask", "shadow", "occluder_mask", "shadow_strength", "grain", "temporal_smooth", "relight",
            "deflicker", "upscale", "upscaler", "seedvr2_model", "seedvr2_batch",
            "target_fps", "color_grade", "sharpen", "edit_options", "options",
            "video", "points", "frame_idx", "model_id", "output_name", "attach_to_shot",
        ):
            if k in b and b[k] is not None:
                params[k] = b[k]
    if m["kind"] == "cloud":
        ckind = str(b.get("kind") or "video").strip().lower()
        if ckind not in ("video", "photo"):
            raise ApiError(400, "cloud gorevi 'kind' olarak 'video' veya 'photo' ister")
        params["kind"] = ckind
        if b.get("engine"):
            params["engine"] = str(b["engine"]).strip()
    if b.get("wait_capacity_min") is not None:
        params["wait_capacity_min"] = max(0, min(180, int(b["wait_capacity_min"])))
    if b.get("draft") or b.get("seeds") is not None:
        # Taslak: video ('generate') veya fotograf ('photo') taslak kalitesinde 05_outputs/drafts altina.
        if m["kind"] not in ("generate", "photo"):
            raise ApiError(400, "taslak yalniz video ('generate') veya fotograf ('photo') uretiminde gecerlidir")
        seeds = b.get("seeds")
        if seeds is not None:
            ok = isinstance(seeds, list) and 1 <= len(seeds) <= MAX_SWEEP and len(set(seeds)) == len(seeds) \
                and all(isinstance(x, int) and not isinstance(x, bool) and 0 <= x < 2**31 for x in seeds)
            if not ok:
                raise ApiError(400, f"'seeds' 1-{MAX_SWEEP} farkli tam sayi olmali")
        params.update(draft=True, seeds=seeds)
    if m["kind"] in ("generate", "photo", "render", "pipeline", "media"):
        consume = getattr(app, "consume_run_plan", None)
        if callable(consume):
            consume(b.get("plan_id"), m["kind"], [m["name"]])
    return app.jobs.submit(m["kind"], m["name"], params)


def r_batch(app: App, m, body, h):
    """Birden fazla projeyi tek ise koyar: ayni modeldekiler tek oturumda sirayla calisir."""
    b = _json_body(body)
    kind, projects = b.get("kind"), b.get("projects")
    if kind not in ("generate", "render", "pipeline", "photo"):
        raise ApiError(400, "kind 'generate', 'render', 'photo' ya da 'pipeline' olmali")
    if not (isinstance(projects, list) and projects and all(isinstance(x, str) for x in projects)):
        raise ApiError(400, "'projects' bos olmayan bir ad listesi olmali")
    if len(set(projects)) != len(projects):
        raise ApiError(400, "ayni proje iki kez verilmis")
    params = {"projects": projects, "force": bool(b.get("force")), "only": None, "gpu": b.get("gpu"), "samples": None}
    if "fallback_gpu" in b:
        params["fallback_gpu"] = _parse_fallback_gpu_param(b)
    if b.get("wait_capacity_min") is not None:
        params["wait_capacity_min"] = max(0, min(180, int(b["wait_capacity_min"])))
    consume = getattr(app, "consume_run_plan", None)
    if callable(consume):
        consume(b.get("plan_id"), kind, projects)
    return app.jobs.submit(kind, projects[0], params)


def r_batch_patch(app: App, m, body, h):
    """Secili birden fazla projenin ortak fotograf/video ayarlarini dogrulayarak ve yedekleyerek topluca gunceller."""
    import random as _rnd

    b = _json_body(body)
    projects = b.get("projects")
    if not (isinstance(projects, list) and projects and all(isinstance(x, str) for x in projects)):
        raise ApiError(400, "'projects' bos olmayan bir ad listesi olmali")
    updated, failed = [], []
    photo_model = b.get("photo_model")
    if photo_model is not None and photo_model not in PHOTO_ADAPTERS:
        raise ApiError(400, f"gecersiz fotograf modeli: {photo_model}")
    mp = float(b["megapixels"]) if b.get("megapixels") is not None else None
    upscale = float(b["upscale"]) if b.get("upscale") is not None else None
    seed_mode = b.get("seed_mode") or "keep"
    fixed_seed = int(b["seed"]) if b.get("seed") is not None else None
    preset = b.get("preset")
    length = int(b["length"]) if b.get("length") is not None else None
    nag = float(b["nag"]) if b.get("nag") is not None else None
    steps = int(b["steps"]) if b.get("steps") is not None else None
    cfg = float(b["cfg"]) if b.get("cfg") is not None else None
    shift = float(b["shift"]) if b.get("shift") is not None else None
    rng = _rnd.Random()

    for name in dict.fromkeys(projects):
        try:
            d = app.ws.dir(name)
            data = json.loads((d / PROJECT_FILE).read_text(encoding="utf-8"))
            is_po = is_photo_only(str(data.get("model")))
            if is_po and photo_model:
                data["model"] = photo_model
            photos = data.get("photos") or []
            if photos:
                for i, ph in enumerate(photos):
                    if mp is not None:
                        ph["megapixels"] = mp
                    if upscale is not None:
                        if upscale <= 1.0:
                            ph.pop("upscale", None)
                        else:
                            ph["upscale"] = upscale
                    if seed_mode == "fixed" and fixed_seed is not None:
                        ph["seed"] = fixed_seed
                    elif seed_mode == "sequential" and fixed_seed is not None:
                        ph["seed"] = fixed_seed + i
                    elif seed_mode == "random":
                        ph["seed"] = rng.randint(1, 999999)
            shots = data.get("shots") or []
            if shots and not is_po:
                defaults = dict(data.get("defaults") or {})
                if preset:
                    defaults["preset"] = preset
                    for sh in shots:
                        sh.pop("preset", None)
                if nag is not None and data.get("model") == "wan22":
                    if nag <= 0:
                        defaults.pop("nag", None)
                    else:
                        defaults["nag"] = nag
                if steps is not None:
                    defaults["steps"] = steps
                if cfg is not None:
                    defaults["cfg"] = cfg
                if shift is not None:
                    defaults["shift"] = shift
                data["defaults"] = defaults
                for i, sh in enumerate(shots):
                    if length is not None:
                        sh["length"] = length
                    if seed_mode == "fixed" and fixed_seed is not None:
                        sh["seed"] = fixed_seed
                    elif seed_mode == "sequential" and fixed_seed is not None:
                        sh["seed"] = fixed_seed + i
                    elif seed_mode == "random":
                        sh["seed"] = rng.randint(1, 999999)
            app.ws.save(name, data)
            updated.append(name)
        except (ApiError, ProjectError, OSError, ValueError, json.JSONDecodeError) as e:
            failed.append({"project": name, "error": str(e)})
    return {"updated": updated, "failed": failed}


def r_import_many(app: App, m, body, h):
    b = _json_body(body)
    return app.ws.import_many(str(b.get("path") or ""), update=bool(b.get("update")))


def r_import(app: App, m, body, h):
    b = _json_body(body)
    return app.ws.import_folder(str(b.get("path") or ""), b.get("name") or None, update=bool(b.get("update")))


def _query(h) -> dict:
    return dict(p.split("=", 1) for p in (urlsplit(h.path).query or "").split("&") if "=" in p)


def r_accounts(app: App, m, body, h):
    fresh = _query(h).get("fresh") == "1"
    colab = dict(app.doctor.report(fresh=fresh)["colab"])
    colab["login"] = app.colab_login.snapshot()
    repos = sorted({r for n in ADAPTERS + PHOTO_ADAPTERS for r in profile_repos(
        get_adapter(n).MANIFEST["profiles"][get_adapter(n).MANIFEST["default_profile"]["40"]])})
    claude = accounts.claude_account()
    link = app.claude.status(fresh=fresh)
    claude.update(registered=link["registered"], skill_installed=link["skill_installed"], manual_command=link["manual_command"])
    return {"colab": colab, "hf": app.hf.status(repos=repos, fresh=fresh), "claude": claude}


def r_colab_login(app: App, m, body, h):
    snap = app.colab_login.start()
    if snap["state"] == "done":
        app.doctor.report(fresh=True)
    return snap


def r_colab_login_state(app: App, m, body, h):
    return app.colab_login.snapshot()


def r_colab_login_code(app: App, m, body, h):
    snap = app.colab_login.submit(str(_json_body(body).get("code") or ""))
    if snap["state"] == "done":
        app.doctor.report(fresh=True)
    return snap


def r_colab_login_cancel(app: App, m, body, h):
    return app.colab_login.cancel()


def r_hf_connect(app: App, m, body, h):
    return app.hf.connect(str(_json_body(body).get("token") or ""))


def r_colab_logout(app: App, m, body, h):
    """Colab girisini siler. Acik oturum ya da calisan is varken reddedilir: kapatilamayan oturum kredi harcar."""
    report = app.doctor.report(fresh=True)
    if report["colab"].get("active"):
        raise ApiError(409, "Açık Colab oturumu var: önce onu kapat, sonra çıkış yap.")
    if app.jobs.busy():
        raise ApiError(409, "Çalışan ya da sırada bekleyen iş var: bitince çıkış yap.")
    app.colab_login.cancel()
    removed = accounts.colab_logout()
    return {"removed": removed, "colab": app.doctor.report(fresh=True)["colab"]}


def r_hf_clear(app: App, m, body, h):
    return app.hf.disconnect()


def r_claude_login(app: App, m, body, h):
    return accounts.claude_login_terminal()


def r_open(app: App, m, body, h):
    return {"opened": bool(accounts.open_in_browser(str(_json_body(body).get("url") or "")))}


_TELEMETRY_CACHE: dict[str, dict[str, Any]] = {}
_TELEMETRY_LOCK = threading.Lock()


def _probe_session_cached(app: App, sess_name: str, want_probe: bool) -> Optional[dict]:
    now = time.time()
    with _TELEMETRY_LOCK:
        entry = _TELEMETRY_CACHE.get(sess_name)
        if entry and (now - float(entry.get("ts") or 0.0)) < 5.0:
            return entry.get("data")
    if not want_probe:
        return None
    telem = None
    try:
        telem = app.doctor.factory().probe_telemetry(sess_name, allow_exec=True)
    except Exception:  # noqa: BLE001
        telem = None
    with _TELEMETRY_LOCK:
        _TELEMETRY_CACHE[sess_name] = {"ts": time.time(), "data": telem}
    return telem


def r_session_telemetry(app: App, m, body, h):
    """Tum aktif Colab GPU oturumlarinin canli donanim olcumlerini (sessions: [...]) dondurur.

    ASLA yeni Colab oturumu acmaz (0 ek CU). Calisan her isin canli telemetrisini sifir gecikmeyle
    dondurur; bosta/bekletilen acik oturumlar icin `?probe=1` ile oturum basina en fazla 5 sn
    aralikla hafif olcum yapar.
    """
    q = urlsplit(h.path).query or ""
    want_probe = "probe=1" in q

    all_jobs = app.jobs.list()
    running_jobs = [j for j in all_jobs if j.get("state") == "running"]
    kept_all = KEEPER.peek_all()
    kept_by_name = {k["name"]: k for k in kept_all if k.get("name")}
    kept_first = kept_all[0] if kept_all else None
    max_conc = int(settings_mod.load().get("max_concurrent_sessions") or 1)

    doc = app.doctor.report(fresh=False)
    colab = doc.get("colab") if isinstance(doc, dict) else {}
    colab_sessions = list(colab.get("sessions") or []) if isinstance(colab, dict) else []

    entries: list[dict[str, Any]] = []
    seen_sessions: set[str] = set()

    # 1) Paralel veya tekil calisan tum islerin oturumlari
    unmatched_running = 0
    for r in running_jobs:
        sname = r.get("session_name")
        if not sname and len(running_jobs) == 1:
            if kept_first:
                sname = kept_first.get("name")
            elif len(colab_sessions) == 1:
                raw_only = str(colab_sessions[0] or "").strip()
                m_only = re.match(r"^\[([^\]]+)\]", raw_only)
                sname = m_only.group(1) if m_only else (raw_only.split()[0] if raw_only else None)
        if sname:
            seen_sessions.add(str(sname))
        else:
            unmatched_running += 1
        gpu_obj = r.get("gpu")
        gpu_label = (
            gpu_obj.get("name")
            if isinstance(gpu_obj, dict) and gpu_obj.get("name")
            else (r.get("params") or {}).get("gpu") or None
        )
        entries.append({
            "source": "job",
            "job_id": r.get("id"),
            "project": r.get("project"),
            "projects": r.get("projects") or ([r.get("project")] if r.get("project") else []),
            "kind": r.get("kind"),
            "session": sname,
            "gpu_label": gpu_label,
            "gpu_info": gpu_obj,
            "telemetry": r.get("telemetry"),
            "session_started_at": r.get("session_started_at"),
            "gpu_rate": r.get("gpu_rate"),
            "cu_live": r.get("cu_live") or 0.0,
            "phase": (r.get("status") or {}).get("phase"),
            "kept": kept_by_name.get(str(sname)) if sname else None,
        })

    # 2) Sicak bekletilen (SessionKeeper) oturumlar
    for k in kept_all:
        sname = str(k.get("name") or "")
        if not sname or sname in seen_sessions:
            continue
        seen_sessions.add(sname)
        telem = _probe_session_cached(app, sname, want_probe)
        entries.append({
            "source": "kept",
            "job_id": None,
            "project": None,
            "projects": [],
            "kind": None,
            "session": sname,
            "gpu_label": k.get("gpu"),
            "gpu_info": None,
            "telemetry": telem,
            "session_started_at": None,
            "gpu_rate": estimate_mod.rate_for(k.get("gpu")),
            "cu_live": 0.0,
            "phase": "idle",
            "kept": k,
        })

    # 3) Colab hesabinda acik baska/harici oturumlar
    allow_external_probe = want_probe and unmatched_running == 0
    for raw_s in colab_sessions:
        raw_str = str(raw_s or "").strip()
        m_id = re.match(r"^\[([^\]]+)\]", raw_str)
        sname = m_id.group(1) if m_id else (raw_str.split()[0] if raw_str else "")
        if not sname or sname in seen_sessions or raw_str in seen_sessions:
            continue
        seen_sessions.add(sname)
        telem = _probe_session_cached(app, raw_str if m_id is None else sname, allow_external_probe)
        entries.append({
            "source": "session",
            "job_id": None,
            "project": None,
            "projects": [],
            "kind": None,
            "session": raw_str,
            "gpu_label": None,
            "gpu_info": None,
            "telemetry": telem,
            "session_started_at": None,
            "gpu_rate": None,
            "cu_live": 0.0,
            "phase": "idle",
            "kept": kept_by_name.get(sname),
        })

    if not entries:
        return {
            "connected": False,
            "source": None,
            "job_id": None,
            "session": None,
            "gpu_info": None,
            "telemetry": None,
            "kept": None,
            "kept_sessions": [],
            "max_concurrent_sessions": max_conc,
            "sessions": [],
        }

    primary = entries[0]
    return {
        "connected": True,
        "source": "session" if primary["source"] == "kept" else primary["source"],
        "job_id": primary["job_id"],
        "session": primary["session"],
        "gpu_info": primary["gpu_info"],
        "telemetry": primary["telemetry"],
        "kept": primary["kept"] or kept_first,
        "kept_sessions": kept_all,
        "max_concurrent_sessions": max_conc,
        "sessions": entries,
    }


def r_session_stop(app: App, m, body, h):
    """Acik kalmis bir Colab oturumunu kapatir (kredi korumasi). Calisan bir isin kendi oturumu buradan kapatilmaz."""
    name = str(_json_body(body).get("name") or "")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_\-]{0,80}", name):
        raise ApiError(400, "geçersiz oturum adı")
    running = app.jobs.running_jobs()
    if any(r.get("session_name") in (None, name) for r in running):
        raise ApiError(409, "Bu oturumda bir iş çalışıyor; önce onu canlı izleme panelinden durdur.")
    ok = KEEPER.release(name=name) or app.doctor.factory().stop(name)
    report = app.doctor.report(fresh=True)
    return {"stopped": ok, "colab": report["colab"]}


def r_duplicate(app: App, m, body, h):
    b = _json_body(body)
    try:
        return app.ws.duplicate(m["name"], str(b.get("name") or ""), int(b.get("width", 0)), int(b.get("height", 0)), b.get("delivery"))
    except (TypeError, ValueError):
        raise ApiError(400, "genişlik/yükseklik sayı olmalı") from None


def r_stats(app: App, m, body, h):
    rows = stats_mod.runs(80)
    return {"runs": rows, "totals": stats_mod.totals(stats_mod.runs(stats_mod.MAX_RUNS)), "projects": stats_mod.production(app.ws)}


def r_schedule_list(app: App, m, body, h):
    return {"items": app.scheduler.list()}


def r_schedule_add(app: App, m, body, h):
    b = _json_body(body)
    kind, projects = b.get("kind"), b.get("projects")
    if kind not in ("generate", "render", "pipeline", "photo"):
        raise ApiError(400, "geçersiz iş türü")
    if not (isinstance(projects, list) and projects and all(isinstance(x, str) for x in projects)):
        raise ApiError(400, "'projects' boş olmayan bir ad listesi olmalı")
    for n in projects:
        app.ws.dir(n)
    try:
        return app.scheduler.add(kind, projects, str(b.get("at") or ""))
    except ValueError as e:
        raise ApiError(422, str(e)) from None


def r_schedule_cancel(app: App, m, body, h):
    try:
        return app.scheduler.cancel(m["sid"])
    except KeyError:
        raise ApiError(404, "zamanlama yok") from None


def r_webhook_test(app: App, m, body, h):
    url = settings_mod.load().get("webhook_url")
    if not url:
        raise ApiError(400, "önce bir bildirim adresi kaydet")
    return {"sent": schedule_mod.notify(url, "Colab Video Studio — deneme bildirimi. Bağlantı çalışıyor.")}


def r_edit(app: App, m, body, h):
    """Projeyi yerelde kurgular (ffmpeg). Colab kullanmaz, kredi harcamaz; istek kurgu bitene kadar bekler."""
    d = app.ws.dir(m["name"])
    try:
        project = load_project(d)
        lines: list[str] = []
        edit_mod.edit_project(d, project, _json_body(body), settings_mod.load().get("brand"), say=lines.append)
    except ProjectError as e:
        raise ApiError(422, str(e)) from None
    return {"final": final_view(app.ws, m["name"], d), "lines": lines}


def r_ffmpeg_install(app: App, m, body, h):
    out = accounts.ffmpeg_install_terminal()
    return out


def r_settings(app: App, m, body, h):
    return {"settings": settings_mod.load(), "drive_candidates": backup.detect_drive_folders()}


def r_settings_save(app: App, m, body, h):
    try:
        data = settings_mod.update(_json_body(body))
    except (ValueError, TypeError) as e:
        raise ApiError(422, str(e)) from None
    app.jobs.notify_concurrency_changed()
    return {"settings": data, "drive_candidates": backup.detect_drive_folders()}


def r_jobs(app: App, m, body, h):
    return {"jobs": app.jobs.list()}


def r_job(app: App, m, body, h):
    q = dict(p.split("=", 1) for p in (urlsplit(h.path).query or "").split("&") if "=" in p)
    return app.jobs.get(m["id"], int(q.get("since", 0) or 0))


def r_job_cancel(app: App, m, body, h):
    return app.jobs.cancel(m["id"])


def r_note_add(app: App, m, body, h):
    b = _json_body(body)
    d = app.ws.dir(m["name"])
    shot = str(b.get("shot") or "")
    clip = (load_index(d).get(shot) or {}).get("sha256")
    return feedback.add(d, shot, str(b.get("text") or ""), clip, str(b.get("severity") or "medium"))


def r_note_update(app: App, m, body, h):
    b = _json_body(body)
    return feedback.update(app.ws.dir(m["name"]), m["note"], status=b.get("status"), text=b.get("text"),
                           resolution=b.get("resolution"))


def r_review(app: App, m, body, h):
    """Shot'in acik notlarini Claude'a devreder. run=true ve Claude kuruluysa hemen calistirir."""
    b = _json_body(body)
    shot = str(b.get("shot") or "")
    d = app.ws.dir(m["name"])
    notes = feedback.request_review(d, shot)
    if not notes:
        raise ApiError(400, f"'{shot}' için değerlendirilecek not yok")
    found = bool(claude_exe())
    job = app.jobs.submit("review", m["name"], {"shot": shot}) if b.get("run") and found else None
    return {"notes": notes, "claude_found": found, "job": job, "prompt": review_prompt(m["name"], shot)}


def r_claude(app: App, m, body, h):
    return app.claude.status(fresh="fresh=1" in (urlsplit(h.path).query or ""))


def r_claude_connect(app: App, m, body, h):
    return app.claude.connect()


def r_photo_retouch(app: App, m, body, h):
    return app.ws.save_photo_retouch(m["name"], m["pid"], _json_body(body))


def r_photo_retouch_clear(app: App, m, body, h):
    b = _json_body(body) if body else {}
    return app.ws.clear_photo_retouch(m["name"], m["pid"], revert=bool(b.get("revert")))


def r_photo_version_select(app: App, m, body, h):
    b = _json_body(body)
    return app.ws.select_photo_version(m["name"], m["pid"], str(b.get("path") or ""))


def r_photo_retouch_enhance(app: App, m, body, h):
    return app.ws.enhance_photo_retouch(m["name"], m["pid"], _json_body(body))


def r_photo_history(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    pid = m["pid"]
    rows = history_mod.list_photo_history(pdir, pid, url_fn=lambda p: app.ws.url(m["name"], p))
    return {"photo_id": pid, "history": rows}


def r_photo_history_restore(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body) if body else {}
    res = history_mod.restore_photo_history_version(pdir, m["pid"], m["hid"], restore_settings=bool(b.get("restore_settings")))
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_photo_comfy_graph(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    gpu = settings_mod.load().get("photo_gpu") or "A100"
    bucket = photo_mod.bucket_for_gpu(gpu)
    return history_mod.export_photo_comfy_graph(pdir, m["pid"], bucket=bucket)


def r_photo_save_to_library(app: App, m, body, h):
    """Uretilen/teslimlik fotografi kalici ortak Varlik Kutuphanesine kaydeder (yeni varlik veya mevcut varliga referans)."""
    pdir = app.ws.dir(m["name"])
    pid = m["pid"]
    b = _json_body(body)
    proj = load_project(pdir)
    ph = next((x for x in proj.photos if x.id == pid), None)
    if ph is None:
        raise ApiError(404, f"fotoğraf bulunamadı: {pid}")
    use_final = bool(b.get("use_final", True))
    src = pdir / photo_final(ph) if (use_final and (pdir / photo_final(ph)).is_file()) else (pdir / photo_target(ph))
    if not src.is_file():
        raise ApiError(404, f"'{pid}' için henüz üretilmiş görsel dosyası yok")

    asset_id = str(b.get("asset_id") or "").strip()
    slot = str(b.get("slot") or "other").strip() or "other"
    caption = str(b.get("caption") or f"FLUX 3 · {m['name']}/{pid}").strip()[:300]

    if asset_id:
        asset = app.library.add_reference_from_path(asset_id, src, slot=slot, caption=caption, dedupe_sha=False)
        existing_projs = list(asset.get("associated_projects") or [])
        if m["name"] not in existing_projs:
            asset = app.library.update_asset(asset_id, {"associated_projects": existing_projs + [m["name"]]})
        return {"asset": asset, "created": False}

    category = str(b.get("category") or "environments").strip()
    if category not in library_mod.CATEGORY_META:
        raise ApiError(400, f"bilinmeyen kütüphane kategorisi: {category}")
    name = str(b.get("name") or ph.name or pid).strip() or pid
    desc = str(b.get("description") or ph.prompt[:400]).strip()
    tags = b.get("tags") if isinstance(b.get("tags"), list) else ["flux3", m["name"]]
    created = app.library.create_asset(
        category=category,
        name=name,
        description=desc,
        tags=tags,
        associated_projects=[m["name"]],
    )
    asset = app.library.add_reference_from_path(created["id"], src, slot=slot, caption=caption, dedupe_sha=False)
    return {"asset": asset, "created": True}


def _qparam(h, key: str) -> Optional[str]:
    vals = parse_qs(urlsplit(h.path).query or "", keep_blank_values=False).get(key)
    return vals[0] if vals else None


def r_library_list(app: App, m, body, h):
    return app.library.list_assets(
        category=_qparam(h, "category"),
        q=_qparam(h, "q"),
        tag=_qparam(h, "tag"),
        project=_qparam(h, "project"),
        scope=_qparam(h, "scope"),
    )


def r_library_create(app: App, m, body, h):
    b = _json_body(body)
    return app.library.create_asset(
        category=str(b.get("category") or ""),
        name=str(b.get("name") or ""),
        description=str(b.get("description") or ""),
        tags=b.get("tags") if isinstance(b.get("tags"), list) else None,
        visual_characteristics=b.get("visual_characteristics") if isinstance(b.get("visual_characteristics"), dict) else None,
        deterministic_protection=b.get("deterministic_protection") if isinstance(b.get("deterministic_protection"), dict) else None,
        associated_projects=b.get("associated_projects") if isinstance(b.get("associated_projects"), list) else None,
        scope=str(b.get("scope") or "").strip() or None,
        soul_identity=b.get("soul_identity") if isinstance(b.get("soul_identity"), dict) else None,
    )


def r_library_project_schema(app: App, m, body, h):
    app.ws.dir(m["name"])
    return app.library.project_schema(m["name"])


def r_library_project_link(app: App, m, body, h):
    b = _json_body(body)
    proj = str(b.get("project") or "").strip()
    if not proj:
        raise ApiError(400, "proje adı gerekli")
    app.ws.dir(proj)
    assign = bool(b.get("assign", True))
    asset = app.library.assign_project(m["aid"], proj, assign=assign)
    return {"asset": asset, "schema": app.library.project_schema(proj)}


def r_library_sync_brand_kit(app: App, m, body, h):
    b = _json_body(body)
    proj = str(b.get("project") or "").strip()
    if proj:
        pdir = app.ws.dir(proj)
        return app.library.sync_brand_kit_from_project(pdir, proj)
    # Proje belirtilmediyse hem Karakter/Obje Sheet'leri hem Villa Solhus lokasyon projelerini birlikte senkronla
    cands = [c for c in ("library_brand_kit_sheets", "villa_solhus_locations", "library_brand_kit")
             if (app.ws.root / c / "project.json").is_file()]
    if not cands:
        raise ApiError(404, "Brand Kit veya Villa Solhus projesi bulunamadı")
    all_synced: list[dict] = []
    all_missing: list[dict] = []
    seen_synced_keys: set[tuple[str, str]] = set()
    for c in cands:
        res = app.library.sync_brand_kit_from_project(app.ws.dir(c), c)
        for it in res["synced"]:
            all_synced.append(it)
            seen_synced_keys.add((it["asset_id"], it["photo_id"]))
        for mi in res["missing"]:
            all_missing.append(mi)
    # Bir projede senkronlanan foto diger projede eksik gorunmesin
    dedup_missing = [m for m in all_missing if (m["asset_id"], m["photo_id"]) not in seen_synced_keys]
    return {
        "project": ", ".join(cands),
        "synced": all_synced,
        "missing": dedup_missing,
        "synced_count": len(all_synced),
        "missing_count": len(dedup_missing),
    }


def r_library_get(app: App, m, body, h):
    return app.library.get_asset(m["aid"])


def r_library_update(app: App, m, body, h):
    return app.library.update_asset(m["aid"], _json_body(body))


def r_library_delete(app: App, m, body, h):
    return app.library.delete_asset(m["aid"])


def r_library_ref_update(app: App, m, body, h):
    b = _json_body(body)
    return app.library.update_reference(
        m["aid"],
        m["rid"],
        slot=b.get("slot"),
        caption=b.get("caption"),
        variation=b.get("variation"),
        clear_variation=bool(b.get("clear_variation")),
        set_default=bool(b.get("set_default")),
    )


def r_library_ref_delete(app: App, m, body, h):
    return app.library.delete_reference(m["aid"], m["rid"])


def r_library_ref_use(app: App, m, body, h):
    b = _json_body(body)
    proj = str(b.get("project") or "")
    kind = str(b.get("kind") or "references")
    if kind not in ASSET_KINDS:
        raise ApiError(400, f"bilinmeyen varlik turu: {kind}")
    rel_dir, _ = ASSET_KINDS[kind]
    pdir = app.ws.dir(proj)
    res = app.library.copy_ref_to_project(m["aid"], m["rid"], pdir, proj, target_rel_dir=rel_dir)
    res["url"] = app.ws.url(proj, pdir / res["path"])
    return res


def r_library_ref_import_project(app: App, m, body, h):
    """Bir projedeki gorsel veya videoyu surukle-birak ile dogrudan kutuphane varligina referans olarak ekler."""
    b = _json_body(body)
    proj = str(b.get("project") or "").strip()
    rel = str(b.get("rel_path") or "").strip().lstrip("/")
    if not proj or not rel:
        raise ApiError(400, "proje ve dosya yolu (rel_path) gerekli")
    pdir = app.ws.dir(proj).resolve()
    src = (pdir / rel).resolve()
    try:
        src.relative_to(pdir)
    except ValueError:
        raise ApiError(400, "gecersiz kaynak dosya yolu") from None
    if not src.is_file():
        raise ApiError(404, f"kaynak dosya bulunamadi: {rel}")
    slot = str(b.get("slot") or "main").strip() or "main"
    caption = str(b.get("caption") or f"{proj}/{src.name}").strip()
    return app.library.add_reference_from_path(m["aid"], src, slot=slot, caption=caption)


def r_asset_copy_from(app: App, m, body, h):
    """Bir projedeki medya dosyasini surukle-birak ile baska bir projeye guvenle kopyalar."""
    b = _json_body(body)
    src_proj = str(b.get("source_project") or "").strip()
    rel = str(b.get("rel_path") or "").strip().lstrip("/")
    if not src_proj or not rel:
        raise ApiError(400, "source_project ve rel_path gerekli")
    src_root = app.ws.dir(src_proj).resolve()
    src = (src_root / rel).resolve()
    try:
        src.relative_to(src_root)
    except ValueError:
        raise ApiError(400, "gecersiz kaynak dosya yolu") from None
    if not src.is_file():
        raise ApiError(404, f"kaynak dosya bulunamadi: {rel}")
    ext = src.suffix.lower()
    kind = str(b.get("kind") or "").strip()
    if not kind:
        if ext in (".mp4", ".mov", ".webm"):
            kind = "control"
        elif ext in edit_mod.AUDIO_EXT:
            kind = "audio"
        elif ext == ".blend":
            kind = "scenes"
        else:
            kind = "references"
    if kind not in ASSET_KINDS:
        raise ApiError(400, f"bilinmeyen varlik turu: {kind}")
    rel_dir, allowed_exts = ASSET_KINDS[kind]
    if ext not in allowed_exts:
        raise ApiError(400, f"dosya uzantisi ({ext}) bu klasore uygun degil ({kind})")
    dst_proj = m["name"]
    dst_root = app.ws.dir(dst_proj).resolve()
    dst_dir = dst_root / rel_dir
    dst_dir.mkdir(parents=True, exist_ok=True)
    raw_name = str(b.get("as_name") or src.name).strip()
    stem = re.sub(r"[^A-Za-z0-9_\-]+", "_", Path(raw_name).stem).strip("_") or "medya"
    fname = f"{stem}{ext}"
    dst = dst_dir / fname
    if dst.exists() and dst.resolve() != src:
        idx = 2
        while dst.exists():
            dst = dst_dir / f"{stem}_{idx}{ext}"
            idx += 1
    if dst.resolve() != src:
        shutil.copy2(src, dst)
    out_rel = dst.resolve().relative_to(dst_root).as_posix()
    return {
        "name": dst.name,
        "path": out_rel,
        "url": app.ws.url(dst_proj, dst),
        "bytes": dst.stat().st_size,
        "kind": kind,
        "project": dst_proj,
    }


def r_library_var_add(app: App, m, body, h):
    b = _json_body(body)
    return app.library.add_variation(m["aid"], str(b.get("name") or ""), str(b.get("notes") or ""))


def r_library_var_delete(app: App, m, body, h):
    return app.library.delete_variation(m["aid"], m["vid"])


def r_library_import_project(app: App, m, body, h):
    b = _json_body(body)
    proj = str(b.get("project") or "")
    pdir = app.ws.dir(proj)
    cat = str(b.get("category") or "products")
    if cat not in library_mod.CATEGORY_META:
        raise ApiError(400, f"bilinmeyen kategori: {cat}")
    return app.library.import_from_project(pdir, proj, name=b.get("name"), category=cat)  # type: ignore[arg-type]


def r_scene_builder_meta(app: App, m, body, h):
    return scene_builder_mod.builder_meta()


def r_scene_preview(app: App, m, body, h):
    app.ws.dir(m["name"])
    b = _json_body(body)
    try:
        spec = scene_builder_mod.SceneSpec.model_validate(b.get("scene") if isinstance(b.get("scene"), dict) else b)
    except Exception as e:
        raise ApiError(422, f"geçersiz sahne verisi: {e}") from None
    return scene_builder_mod.compile_scene(spec, app.library)


def r_scene_apply(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    raw_scene = b.get("scene") if isinstance(b.get("scene"), dict) else b
    switch_model = bool(b.get("switch_project_model", True))
    enforce_prot = not bool(b.get("allow_unprotected_ref", False))
    try:
        spec = scene_builder_mod.SceneSpec.model_validate(raw_scene)
    except Exception as e:
        raise ApiError(422, f"geçersiz sahne verisi: {e}") from None
    try:
        res = scene_builder_mod.apply_scene_to_project(
            spec,
            app.library,
            pdir,
            m["name"],
            switch_project_model=switch_model,
            enforce_protection=enforce_prot,
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_scene_delete(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    pf = pdir / PROJECT_FILE
    if not pf.is_file():
        raise ApiError(404, "project.json yok")
    raw = json.loads(pf.read_text(encoding="utf-8"))
    raw["scenes"] = [s for s in (raw.get("scenes") or []) if not (isinstance(s, dict) and s.get("id") == m["scid"])]
    tmp = pf.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(pf)
    return app.ws.detail(m["name"])


def _resolve_proj_media(pdir: Path, rel: str, label: str) -> Path:
    if not rel:
        raise ApiError(400, f"{label} yolu gerekli")
    base = pdir.resolve()
    cands = [base / rel] + [base / d / rel for d in ("05_outputs/blender", "04_assets/blender_graybox", "04_assets/keyframes", DELIVER_DIR, "04_assets/references")]
    for c in cands:
        res = c.resolve()
        if base in res.parents and res.is_file():
            return res
    raise ApiError(404, f"{label} bulunamadi: {rel}")


def r_render_video_pack(app: App, m, body, h):
    """Tek bir .blend sahnesinden 4 senkron animasyon gecisi ekler: depth, mask, shadow, beauty."""
    pdir = app.ws.dir(m["name"])
    pf = pdir / PROJECT_FILE
    if not pf.is_file():
        raise ApiError(404, "project.json yok")
    b = _json_body(body)
    scene = str(b.get("scene") or "").strip()
    if not scene or not (pdir / render_mod.SCENE_DIR / f"{scene}.blend").is_file():
        raise ApiError(404, f"Blender sahnesi bulunamadi: {scene}")
    protect = [str(x).strip() for x in (b.get("protect") or []) if str(x).strip()]
    if not protect:
        raise ApiError(400, "en az bir korunacak nesne adi ('protect', orn. PuzzleBoard) gerekli")
    prefix = re.sub(r"[^A-Za-z0-9_\-]+", "_", str(b.get("prefix") or scene)).strip("_")[:32] or "pack"
    start = int(b.get("start") or 1)
    end = int(b.get("end") or 81)
    fps = int(b["fps"]) if b.get("fps") else None
    camera = str(b.get("camera") or "").strip() or None
    camera_preset = str(b.get("camera_preset") or "").strip() or None
    if camera_preset == "scene":
        camera_preset = None
    beauty_samples = max(8, min(512, int(b.get("samples") or 48)))
    include_shadow = bool(b.get("include_shadow", True))

    common = {"scene": scene, "type": "animation", "start": start, "end": end}
    if fps:
        common["fps"] = fps
    if camera:
        common["camera"] = camera
    if camera_preset:
        common["camera_preset"] = camera_preset

    pack = [
        {**common, "id": f"{prefix}_depth", "pass": "depth", "samples": 4},
        {**common, "id": f"{prefix}_mask", "pass": "mask", "samples": 8, "protect": protect},
        {**common, "id": f"{prefix}_beauty", "pass": "beauty", "samples": beauty_samples},
    ]
    if include_shadow:
        pack.append({**common, "id": f"{prefix}_shadow", "pass": "shadow", "samples": 24, "protect": protect})

    raw = json.loads(pf.read_text(encoding="utf-8"))
    new_ids = {r["id"] for r in pack}
    existing = [r for r in (raw.get("renders") or []) if not (isinstance(r, dict) and r.get("id") in new_ids)]
    raw["renders"] = existing + pack
    try:
        Project.model_validate(raw)
    except Exception as e:
        raise ApiError(422, f"geçersiz render paketi: {e}") from None
    tmp = pf.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(pf)
    return {"added": [r["id"] for r in pack], "detail": app.ws.detail(m["name"])}


def r_shot_qc(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    sid = m["pid"]
    mp4 = pdir / RENDER_DIR / f"{sid}.mp4"
    if not mp4.is_file():
        raise ApiError(404, f"video çıktısı yok: {sid}.mp4")
    b = _json_body(body)
    beauty = _resolve_proj_media(pdir, str(b.get("beauty") or ""), "Blender beauty kaynağı")
    mask_rel = str(b.get("mask") or "").strip()
    mask = _resolve_proj_media(pdir, mask_rel, "Blender maske kaynağı") if mask_rel else None
    samples = max(1, min(15, int(b.get("samples") or 7)))
    report = qc_mod.run_video_qc(mp4, beauty, mask, samples=samples)
    qc_mod.save_qc_report(mp4, report)
    return {"qc": report, "detail": app.ws.detail(m["name"])}


def r_shot_composite(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    sid = m["pid"]
    b = _json_body(body)
    beauty = _resolve_proj_media(pdir, str(b.get("beauty") or ""), "Blender beauty kaynağı")
    mask = _resolve_proj_media(pdir, str(b.get("mask") or ""), "Blender maske kaynağı")
    shadow_rel = str(b.get("shadow") or "").strip()
    shadow = _resolve_proj_media(pdir, shadow_rel, "Blender gölge kaynağı") if shadow_rel else None
    occ_rel = str(b.get("occluder_mask") or "").strip()
    occluder = _resolve_proj_media(pdir, occ_rel, "SAM2 tıkanma maskesi") if occ_rel else None
    res = vcomp_mod.composite_project_shot(
        pdir,
        sid,
        beauty,
        mask,
        shadow_path=shadow,
        occluder_path=occluder,
        shadow_strength=float(b.get("shadow_strength", 0.65)),
        grain=float(b.get("grain", 0.35)),
        temporal_smooth=float(b.get("temporal_smooth", 0.72)),
        relight=bool(b.get("relight", True)),
    )
    return {"composite": res, "detail": app.ws.detail(m["name"])}


def r_shot_composite_revert(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    sid = m["pid"]
    ok = vcomp_mod.revert_project_shot_composite(pdir, sid)
    if not ok:
        raise ApiError(404, f"'{sid}' için ham AI yedeği (__raw.mp4) bulunamadı")
    return {"reverted": True, "detail": app.ws.detail(m["name"])}


def r_media_videos(app: App, m, body, h):
    return {"videos": app.ws.list_all_videos()}


def r_shot_history(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    sid = m["pid"]
    rows = history_mod.list_shot_history(pdir, sid, url_fn=lambda p: app.ws.url(m["name"], p))
    return {"shot_id": sid, "history": rows}


def r_shot_history_restore(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body) if body else {}
    res = history_mod.restore_history_version(pdir, m["pid"], m["hid"], restore_settings=bool(b.get("restore_settings")))
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_shot_history_vary(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body) if body else {}
    new_seed = int(b["seed"]) if b.get("seed") is not None else None
    res = history_mod.vary_history_seed(pdir, m["pid"], m["hid"], new_seed=new_seed)
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_shot_history_note(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body) if body else {}
    return history_mod.update_shot_history_note(pdir, m["pid"], m["hid"], str(b.get("note") or ""))


def r_shot_history_delete(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    res = history_mod.delete_shot_history_version(pdir, m["pid"], m["hid"])
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_photo_history_note(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body) if body else {}
    return history_mod.update_photo_history_note(pdir, m["pid"], m["hid"], str(b.get("note") or ""))


def r_photo_history_delete(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    res = history_mod.delete_photo_history_version(pdir, m["pid"], m["hid"])
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_project_history(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    rows = history_mod.list_project_history(pdir)
    return {"project": m["name"], "history": rows}


def r_project_history_restore(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    res = history_mod.restore_project_revision(pdir, m["rev"])
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_project_history_fork(app: App, m, body, h):
    b = _json_body(body) if body else {}
    new_name = str(b.get("name") or "").strip()
    if not new_name:
        raise ApiError(400, "'name' gerekli")
    res = history_mod.fork_project_revision(app.ws.root, m["name"], m["rev"], new_name)
    return {"result": res, "detail": app.ws.detail(new_name)}


def r_project_rename(app: App, m, body, h):
    name = m["name"]
    for j in app.jobs.list():
        if j.get("state") in ("queued", "running") and name in (j.get("projects") or [j.get("project")]):
            raise ApiError(409, f"'{name}' projesi şu an çalışan/kuyruktaki bir işte; önce işi durdurun.")
    b = _json_body(body) if body else {}
    return app.ws.rename_project(name, str(b.get("name") or ""))


def r_trash_list(app: App, m, body, h):
    return {"items": app.ws.list_trash()}


def r_trash_restore(app: App, m, body, h):
    b = _json_body(body) if body else {}
    return app.ws.restore_trash_project(m["tid"], b.get("name"))


def r_trash_delete(app: App, m, body, h):
    return app.ws.purge_trash_project(m["tid"])


def r_trash_empty(app: App, m, body, h):
    return app.ws.empty_trash()


def r_shot_comfy_graph(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    return history_mod.export_shot_comfy_graph(pdir, m["pid"])


def r_local_comfy_status(app: App, m, body, h):
    url = _qparam(h, "url") or settings_mod.load().get("local_comfy_url") or "http://127.0.0.1:8188"
    return history_mod.ping_local_comfy(url)


def r_shot_send_local_comfy(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body) if body else {}
    url = str(b.get("url") or "").strip() or settings_mod.load().get("local_comfy_url") or "http://127.0.0.1:8188"
    return history_mod.submit_shot_to_local_comfy(pdir, m["pid"], url=url)


def r_shot_post(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    tfps = int(b["target_fps"]) if b.get("target_fps") else None
    res = vpost_mod.post_process_project_shot(
        pdir,
        m["pid"],
        deflicker=bool(b.get("deflicker")),
        upscale=float(b.get("upscale") or 1.0),
        target_fps=tfps,
        color_grade=str(b.get("color_grade") or "none"),  # type: ignore[arg-type]
        sharpen=float(b.get("sharpen") or 0.0),
    )
    return {"post": res, "detail": app.ws.detail(m["name"])}


def r_fs_reveal(app: App, m, body, h):
    """Proje klasoru, cikti dosyasi veya kutuphane ogesini macOS Finder / Windows Explorer'da gosterir."""
    b = _json_body(body)
    cfg = settings_mod.load()
    allowed = [app.ws.root, app.library.root, settings_mod.config_dir()]
    bp = (cfg.get("drive_backup") or {}).get("path")
    if bp:
        allowed.append(Path(str(bp)).expanduser())
    if b.get("project"):
        pdir = app.ws.dir(str(b["project"]))
        rel = str(b.get("rel") or "").strip()
        target = (pdir / rel) if rel else pdir
    elif b.get("library"):
        target = app.library.root
    elif b.get("path"):
        target = Path(str(b["path"])).expanduser()
    else:
        target = app.ws.root
    try:
        return fs_native_mod.reveal_in_file_manager(target, allowed_roots=allowed)
    except fs_native_mod.NativeFsError as e:
        raise ApiError(400, str(e)) from None


def r_fs_pick(app: App, m, body, h):
    """Yerel isletim sistemi klasor/gorsel secim penceresini acar."""
    b = _json_body(body)
    kind = str(b.get("kind") or "folder")
    if kind not in ("folder", "image", "file"):
        raise ApiError(400, f"gecersiz secim turu: {kind}")
    title = str(b.get("title") or "Seç")
    try:
        picked = fs_native_mod.pick_path(kind=kind, title=title)
    except fs_native_mod.NativeFsError as e:
        raise ApiError(500, str(e)) from None
    return {"path": picked, "cancelled": picked is None}


def r_session_active(app: App, m, body, h):
    """Yarida kalmis acik Colab oturum kayitlarini (tekil + coklu liste) dondurur."""
    rows = get_active_sessions()
    return {"active": rows[0] if rows else None, "sessions": rows}


def r_session_resume(app: App, m, body, h):
    """Yarida kalmis acik Colab oturumuna yeniden baglanip hazir ciktilari kurtarir."""
    b = _json_body(body) if body else {}
    target_name = str(b.get("session") or "").strip() or None
    rec = get_active_session(target_name)
    if not rec:
        raise ApiError(404, "Yeniden bağlanılacak yarıda kalmış Colab oturumu yok.")
    first_proj = (rec.get("projects") or [""])[0]
    proj_name = first_proj if (first_proj and (app.ws.root / first_proj).is_dir()) else ""
    return app.jobs.submit(
        "resume",
        proj_name,
        {"session": rec["session"], "stop_when_done": bool(b.get("stop_when_done", True))},
    )


def r_puzzle_blueprints(app: App, m, body, h):
    """Printify BP 1149 / 1155 / 532 ve PrintKK doğrulanmış fiziksel ölçü ve V3 sahne kataloğu."""
    return puzzle_specs_mod.list_blueprints_summary()


def r_blender_puzzle(app: App, m, body, h):
    """Tasarim gorselinden yerel Blender ile V3 veya klasik 3D puzzle .blend sahneleri uretir (0 CU)."""
    b = _json_body(body)
    pdir = app.ws.dir(m["name"])
    artwork = str(b.get("artwork") or "").strip()
    if not artwork:
        raise ApiError(400, "tasarım görseli (artwork) gerekli")
    try:
        res = local_blender_mod.build_puzzle_scenes(
            pdir,
            artwork,
            preset=str(b.get("preset") or b.get("pieces") or "252"),
            cols=int(b["cols"]) if b.get("cols") is not None else None,
            rows=int(b["rows"]) if b.get("rows") is not None else None,
            width=int(b["width"]) if b.get("width") is not None else None,
            height=int(b["height"]) if b.get("height") is not None else None,
            gap_row=int(b["gap_row"]) if b.get("gap_row") is not None else None,
            gap_col=int(b["gap_col"]) if b.get("gap_col") is not None else None,
            only=str(b["only"]) if b.get("only") else None,
            samples=int(b.get("samples") or 64),
            seed=int(b.get("seed") or 7),
            render_local_preview=bool(b.get("render_local_preview", False)),
            register_renders=bool(b.get("register_renders", True)),
            engine=str(b["engine"]) if b.get("engine") else None,
            blueprint=str(b["blueprint"]) if b.get("blueprint") else None,
            orientation=str(b.get("orientation") or "auto"),
            scene_pack=str(b["scene_pack"]) if b.get("scene_pack") else None,
            scenes=list(b["scenes"]) if isinstance(b.get("scenes"), list) else None,
            include_box=bool(b.get("include_box", True)),
            box_label=str(b["box_label"]) if b.get("box_label") else None,
            box_title=str(b["box_title"]) if b.get("box_title") else None,
            register_lock_passes=bool(b.get("register_lock_passes", True)),
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    return {"puzzle": res, "detail": app.ws.detail(m["name"])}


def r_box_label_create(app: App, m, body, h):
    """Printify m8 (1330x1000 RGBA) yuvarlak koseli mat siyah kutu kapagi etiketi uretir (0 CU)."""
    b = _json_body(body)
    pdir = app.ws.dir(m["name"])
    artwork = str(b.get("artwork") or "").strip()
    if not artwork:
        raise ApiError(400, "tasarım görseli (artwork) gerekli")
    try:
        res = etsy_prep_mod.create_box_label(
            pdir,
            artwork,
            title=str(b["title"]) if b.get("title") else None,
            pieces=b.get("pieces"),
            blueprint=str(b.get("blueprint") or "bp1149"),
            label_id=str(b.get("label_id") or "kutu_etiket"),
            bg_hex=str(b.get("bg_hex") or "#141416"),
            text_color=str(b.get("text_color") or "#FAF6EF"),
        )
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"label": res, "detail": app.ws.detail(m["name"])}


def r_print_file_prepare(app: App, m, body, h):
    """Blueprint'e gore 300 DPI + Lab L CLAHE baski dosyasi hazirlar (0 CU)."""
    b = _json_body(body)
    pdir = app.ws.dir(m["name"])
    artwork = str(b.get("artwork") or "").strip()
    if not artwork:
        raise ApiError(400, "tasarım görseli (artwork) gerekli")
    try:
        res = etsy_prep_mod.prepare_print_file(
            pdir,
            artwork,
            blueprint=str(b.get("blueprint") or "bp1149"),
            pieces=str(b.get("pieces") or "252"),
            orientation=str(b.get("orientation") or "auto"),
            apply_clahe=bool(b.get("apply_clahe", True)),
            clahe_clip=float(b.get("clahe_clip") or 3.0),
            out_name=str(b["out_name"]) if b.get("out_name") else None,
        )
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"print_file": res}


def r_etsy_mobile_qc(app: App, m, body, h):
    """Projenin hazir fotograflarini 230 px Etsy mobil karti ve durustluk kapisinda denetler (0 CU)."""
    b = _json_body(body) if body else {}
    pdir = app.ws.dir(m["name"])
    try:
        res = etsy_prep_mod.etsy_mobile_qc(
            pdir,
            photo_id=str(b["photo_id"]) if b.get("photo_id") else None,
            image_path=str(b["image_path"]) if b.get("image_path") else None,
            thumb_px=int(b.get("thumb_px") or 230),
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    res["sheet_url"] = app.ws.url(m["name"], pdir / res["sheet_path"])
    return {"mobile_qc": res}


def r_render_preview_local(app: App, m, body, h):
    """Bir Blender Render kaydinin 0 CU yerel hizli onizlemesini alir."""
    b = _json_body(body) if body else {}
    pdir = app.ws.dir(m["name"])
    try:
        res = local_blender_mod.preview_render_local(
            pdir,
            m["pid"],
            samples=int(b.get("samples") or 16),
            max_dim=int(b.get("max_dim") or 640),
            frame=int(b["frame"]) if b.get("frame") is not None else None,
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"preview": res}


def r_overlay_create(app: App, m, body, h):
    """Parametrik Etsy infografik / rozet seffaf PNG katmani olusturur."""
    b = _json_body(body)
    pdir = app.ws.dir(m["name"])
    try:
        res = overlay_gen_mod.create_project_overlay(
            pdir,
            str(b.get("id") or "etsy_badge"),
            style=str(b.get("style") or "etsy_badge"),
            title=str(b.get("title") or ""),
            subtitle=str(b.get("subtitle") or ""),
            ribbon=str(b.get("ribbon") or ""),
            badges=list(b.get("badges") or []),
            accent=str(b.get("accent") or "#0A84FF"),
            surface=str(b.get("surface") or "#111114"),
            text_color=str(b.get("text_color") or "#F5F5F7"),
            position=str(b.get("position") or "bottom"),
            width=int(b["width"]) if b.get("width") is not None else None,
            height=int(b["height"]) if b.get("height") is not None else None,
            attach_photo_id=str(b["attach_photo_id"]) if b.get("attach_photo_id") else None,
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"overlay": res, "detail": app.ws.detail(m["name"])}


def r_export_etsy(app: App, m, body, h):
    """Projenin hazir fotograf ve videolarini Etsy ilan standartlarinda teslim paketine cikarir."""
    b = _json_body(body) if body else {}
    pdir = app.ws.dir(m["name"])
    try:
        res = etsy_export_mod.export_etsy_pack(
            pdir,
            include_square=bool(b.get("include_square", True)),
            include_video=bool(b.get("include_video", True)),
            make_zip=bool(b.get("make_zip", True)),
            max_video_s=float(b.get("max_video_s") or 15.0),
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    if res.get("zip"):
        res["zip_url"] = app.ws.url(m["name"], pdir / res["zip"])
    return {"export": res}


def r_director_catalog(app: App, m, body, h):
    """Sinema Yönetmeni Kontrol Merkezi kataloğu (gövde, lens, diyafram, ışık, 20 kamera hareketi, 16 3D rig, paketler)."""
    return director_mod.director_catalog()


def r_director_compose(app: App, m, body, h):
    b = _json_body(body) if body else {}
    kind = "photo" if b.get("kind") == "photo" else "video"
    cfg = director_mod.normalize_director(b.get("director"))
    prompt = director_mod.apply_director_prompt(str(b.get("prompt") or ""), cfg, kind=kind)
    return {
        "director": cfg,
        "clause": director_mod.compose_director_clause(cfg, kind=kind),
        "prompt": prompt,
        "blender_preset": director_mod.blender_preset_for_motion(cfg.get("motion")),
    }


def r_staging_meta(app: App, m, body, h):
    return staging_mod.staging_meta()


def r_staging_cutout(app: App, m, body, h):
    b = _json_body(body)
    src = str(b.get("source_ref") or "").strip()
    if not src:
        raise ApiError(400, "source_ref gerekli")
    pdir = app.ws.dir(m["name"])
    try:
        res = staging_mod.make_cutout_asset(
            pdir,
            src,
            mode=str(b.get("mode") or "auto"),
            tolerance=int(b.get("tolerance") if b.get("tolerance") is not None else 36),
            feather=float(b.get("feather") if b.get("feather") is not None else 1.0),
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"cutout": res, "detail": app.ws.detail(m["name"])}


def r_staging_apply(app: App, m, body, h):
    b = _json_body(body)
    prod = str(b.get("product_ref") or "").strip()
    if not prod:
        raise ApiError(400, "product_ref gerekli")
    pdir = app.ws.dir(m["name"])
    try:
        res = staging_mod.stage_product_2d(
            pdir,
            product_ref=prod,
            photo_id=str(b.get("photo_id") or "").strip() or None,
            name=str(b.get("name") or "").strip() or None,
            width=int(b["width"]) if b.get("width") else None,
            height=int(b["height"]) if b.get("height") else None,
            x=float(b.get("x") if b.get("x") is not None else 0.5),
            y=float(b.get("y") if b.get("y") is not None else 0.56),
            scale=float(b.get("scale") if b.get("scale") is not None else 0.58),
            rotation=float(b.get("rotation") or 0.0),
            flip_x=bool(b.get("flip_x", False)),
            cutout_mode=str(b.get("cutout_mode") or "auto"),
            cutout_tolerance=int(b.get("cutout_tolerance") if b.get("cutout_tolerance") is not None else 36),
            backdrop=str(b.get("backdrop") or "warm_oak"),
            backdrop_image=str(b.get("backdrop_image") or "").strip() or None,
            shadow_angle=float(b.get("shadow_angle") if b.get("shadow_angle") is not None else 135.0),
            shadow_distance=float(b.get("shadow_distance") if b.get("shadow_distance") is not None else 18.0),
            shadow_blur=float(b.get("shadow_blur") if b.get("shadow_blur") is not None else 22.0),
            shadow_opacity=float(b.get("shadow_opacity") if b.get("shadow_opacity") is not None else 0.45),
            scene_prompt=str(b.get("scene_prompt") or ""),
            product_desc=str(b.get("product_desc") or "the staged product"),
            director=b.get("director") if isinstance(b.get("director"), dict) else None,
            lock_product=bool(b.get("lock_product", True)),
            add_to_project=bool(b.get("add_to_project", True)),
        )
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    res["layout_url"] = app.ws.url(m["name"], pdir / res["layout"])
    res["mask_url"] = app.ws.url(m["name"], pdir / res["mask"])
    res["shadow_url"] = app.ws.url(m["name"], pdir / res["shadow"])
    return {"staged": res, "detail": app.ws.detail(m["name"])}


def r_fabric_wrap_templates(app: App, m, body, h):
    return {"templates": fabric_wrap_mod.list_templates(app.ws.root)}


def r_project_fabric_wrap(app: App, m, body, h):
    b = _json_body(body)
    design_rel = str(b.get("design") or "").strip()
    if not design_rel:
        raise ApiError(400, "tasarım dosya yolu ('design') gerekli")

    raw_templates = b.get("templates")
    if not isinstance(raw_templates, list) or not raw_templates or not all(
        isinstance(t, str) and t.strip() for t in raw_templates
    ):
        raise ApiError(400, "en az bir şablon ('templates') seçilmeli")
    template_ids = [t.strip() for t in raw_templates]

    material_raw = b.get("material")
    material = str(material_raw).strip().lower() if material_raw is not None else None
    if material in ("", "auto", "default"):
        material = None

    pdir = app.ws.dir(m["name"])
    pdir_resolved = pdir.resolve()
    design_path = (pdir / design_rel).resolve()
    try:
        design_path.relative_to(pdir_resolved)
    except ValueError:
        raise ApiError(400, "tasarım dosyası proje klasörü dışında olamaz") from None
    if not design_path.is_file():
        raise ApiError(400, f"tasarım dosyası bulunamadı: {design_rel}")

    raw_prefix = str(b.get("prefix") or design_path.stem or "mockup").strip()
    safe_prefix = re.sub(r"[^A-Za-z0-9_\-]+", "_", raw_prefix).strip("_") or "mockup"

    outputs: list[dict] = []
    for tid in template_ids:
        rel_out = f"05_outputs/gorseller/{safe_prefix}_{tid}.jpg"
        out_path = pdir / rel_out
        try:
            res = fabric_wrap_mod.render_template(
                app.ws.root,
                tid,
                design_path,
                out_path,
                material=material,
            )
        except (ValueError, FileNotFoundError) as e:
            raise ApiError(400, str(e)) from None
        outputs.append(
            {
                "id": f"{safe_prefix}_{tid}",
                "template": tid,
                "label": res["label"],
                "material": res["material"],
                "path": rel_out,
                "url": app.ws.url(m["name"], out_path),
                "width": res["width"],
                "height": res["height"],
                "bytes": res["bytes"],
                "seconds": res["seconds"],
            }
        )
    return {"outputs": outputs, "detail": app.ws.detail(m["name"])}


def r_miniapps_list(app: App, m, body, h):
    qs = parse_qs(urlsplit(h.path).query)
    cat = (qs.get("category") or [None])[0]
    return {
        "categories": miniapps_mod.MINIAPP_CATEGORIES,
        "apps": miniapps_mod.list_miniapps(app.ws.root, category=cat),
        "custom_dir": str((app.ws.root / "_workflows").resolve()),
    }


def r_miniapp_apply(app: App, m, body, h):
    b = _json_body(body) if body else {}
    pdir = app.ws.dir(m["name"])
    try:
        res = miniapps_mod.apply_miniapp(
            pdir,
            m["appid"],
            inputs=b.get("inputs") if isinstance(b.get("inputs"), dict) else b,
            workspace_dir=app.ws.root,
        )
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    return {"applied": res, "detail": app.ws.detail(m["name"])}


def r_qwen_edit_meta(app: App, m, body, h):
    return qwen_edit_mod.presets_meta()


def r_qwen_variants(app: App, m, body, h):
    b = _json_body(body)
    src = str(b.get("source_image") or "").strip()
    if not src:
        raise ApiError(400, "source_image gerekli")
    pdir = app.ws.dir(m["name"])
    try:
        res = qwen_edit_mod.create_edit_variants(
            pdir,
            source_image=src,
            mode=str(b.get("mode") or "multi_angle"),
            presets=list(b.get("presets") or []) or None,
            custom_note=str(b.get("custom_note") or ""),
            switch_to_qwen=bool(b.get("switch_to_qwen", False)),
        )
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_smart_mask(app: App, m, body, h):
    b = _json_body(body)
    src = str(b.get("source_ref") or "").strip()
    if not src:
        raise ApiError(400, "source_ref gerekli")
    pdir = app.ws.dir(m["name"])
    try:
        res = smart_mask_mod.smart_segment_photo(
            pdir,
            src,
            mode=str(b.get("mode") or "points"),
            points=list(b.get("points") or []),
            sensitivity=int(b.get("sensitivity") if b.get("sensitivity") is not None else 50),
            tolerance=int(b.get("tolerance") if b.get("tolerance") is not None else 36),
            feather=float(b.get("feather") if b.get("feather") is not None else 1.0),
            fill_holes=bool(b.get("fill_holes", True)),
            save_as=str(b.get("save_as") or "").strip() or None,
        )
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    if res.get("saved_path"):
        res["saved_url"] = app.ws.url(m["name"], pdir / res["saved_path"])
    return {"mask": res}


def r_soul_turnaround(app: App, m, body, h):
    b = _json_body(body) if body else {}
    try:
        res = soul_id_mod.prepare_turnaround_sheet(
            app.library,
            app.ws.root,
            m["aid"],
            project_name=str(b.get("project_name") or "").strip() or None,
            ref_id=str(b.get("ref_id") or "").strip() or None,
            model=str(b.get("model") or "flux3_klein"),
            trigger_word=str(b.get("trigger_word") or "").strip() or None,
        )
    except (LibraryError, ProjectError, ValueError) as e:
        raise ApiError(getattr(e, "status", 400), str(e)) from None
    return res


def r_soul_import_turnaround(app: App, m, body, h):
    b = _json_body(body) if body else {}
    try:
        res = soul_id_mod.import_turnaround_to_library(
            app.library,
            app.ws.root,
            m["aid"],
            project_name=str(b.get("project_name") or "").strip() or None,
        )
    except (LibraryError, ProjectError, ValueError) as e:
        raise ApiError(getattr(e, "status", 400), str(e)) from None
    return res


def r_soul_lora_kit(app: App, m, body, h):
    b = _json_body(body) if body else {}
    try:
        res = soul_id_mod.prepare_lora_training_kit(
            app.library,
            m["aid"],
            trigger_word=str(b.get("trigger_word") or "").strip() or None,
            target=str(b.get("target") or "flux3_klein"),
            steps=int(b.get("steps") or 800),
            rank=int(b.get("rank") or 16),
            lr=float(b.get("lr") or 1e-4),
        )
    except (LibraryError, ProjectError, ValueError) as e:
        raise ApiError(getattr(e, "status", 400), str(e)) from None
    return res


def r_soul_attach_lora(app: App, m, body, h):
    b = _json_body(body)
    try:
        res = soul_id_mod.attach_lora_to_asset(
            app.library,
            m["aid"],
            lora_file=str(b.get("lora_file") or ""),
            trigger_word=str(b.get("trigger_word")) if b.get("trigger_word") is not None else None,
            strength=float(b.get("strength") if b.get("strength") is not None else 0.85),
            target=str(b.get("target") or "").strip() or None,
        )
    except (LibraryError, ProjectError, ValueError) as e:
        raise ApiError(getattr(e, "status", 400), str(e)) from None
    return res


# -- Faz 3: Konusan UGC Avatar (InfiniteTalk + 0 CU TTS), Klip Zincirleme & Click-to-Ad --

def r_vo_voices(app: App, m, body, h):
    cfg = settings_mod.load()
    return voiceover_mod.list_voices(
        voicestudio_url=cfg.get("voicestudio_url"),
        breeze_tts_url=cfg.get("breeze_tts_url"),
    )


def r_breeze_start(app: App, m, body, h):
    cfg = settings_mod.load()
    b = _json_body(body) if body else {}
    wait_s = float(b.get("wait_timeout") or 0.0)
    if bool(b.get("wait")) and wait_s <= 0:
        wait_s = 120.0
    wait_s = max(0.0, min(180.0, wait_s))
    try:
        st = voiceover_mod.start_breeze_server(cfg.get("breeze_tts_url"), wait_timeout=wait_s)
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    return {"breeze_tts": st}


def r_breeze_stop(app: App, m, body, h):
    cfg = settings_mod.load()
    st = voiceover_mod.stop_breeze_server(cfg.get("breeze_tts_url"))
    return {"breeze_tts": st}


def r_vo_local_engines(app: App, m, body, h):
    from . import local_voice_engines as lve
    return {"local_engines": lve.local_engines_status()}


def r_vo_local_engine_install(app: App, m, body, h):
    from . import local_voice_engines as lve
    b = _json_body(body) if body else {}
    eng = str(b.get("engine") or "").strip()
    try:
        st = lve.start_install_engine(eng)
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    return {"engine": st, "local_engines": lve.local_engines_status()}


def r_vo_convert(app: App, m, body, h):
    from . import local_voice_engines as lve
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    try:
        res = lve.convert_voice_seed_vc(
            pdir,
            str(b.get("source_audio") or ""),
            str(b.get("target_audio") or ""),
            output_id=str(b.get("output_id") or "voice_converted").strip() or "voice_converted",
            version=str(b.get("version") or "v2").strip() or "v2",
            diffusion_steps=int(b.get("diffusion_steps") or 25),
            length_adjust=float(b.get("length_adjust") or 1.0),
            inference_cfg_rate=float(b.get("inference_cfg_rate") or 0.7),
            intelligibility_cfg_rate=float(b.get("intelligibility_cfg_rate") or 0.7),
            similarity_cfg_rate=float(b.get("similarity_cfg_rate") or 0.7),
            convert_style=bool(b.get("convert_style", False)),
            f0_condition=bool(b.get("f0_condition", False)),
            auto_f0_adjust=bool(b.get("auto_f0_adjust", True)),
            semi_tone_shift=int(b.get("semi_tone_shift") or 0),
            sample_rate=int(b.get("sample_rate") or 48000),
        )
    except (ProjectError, ValueError, TypeError) as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"voiceover": res, "detail": app.ws.detail(m["name"])}


def r_vo_room_presets(app: App, m, body, h):
    from . import foley_audio, room_acoustics
    return {**room_acoustics.list_room_presets(), "mmaudio": foley_audio.mmaudio_status()}


def r_vo_room_apply(app: App, m, body, h):
    from . import room_acoustics
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    try:
        res = room_acoustics.apply_room_acoustics(
            pdir,
            str(b.get("source_audio") or ""),
            preset=str(b.get("preset") or "living_room_phone"),
            distance=str(b.get("distance") or "arm"),
            mic_profile=str(b.get("mic_profile") or "iphone_video"),
            room_amount=float(b["room_amount"]) if b.get("room_amount") is not None else None,
            add_room_tone=bool(b.get("add_room_tone", True)),
            tame_breaths=bool(b.get("tame_breaths", True)),
            head_motion=bool(b.get("head_motion", True)),
            stereo=bool(b.get("stereo", True)),
            output_id=str(b.get("output_id") or "").strip() or None,
            sample_rate=int(b.get("sample_rate") or 48000),
        )
    except (ProjectError, ValueError, TypeError) as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"voiceover": res, "detail": app.ws.detail(m["name"])}


def r_vo_mmaudio_install(app: App, m, body, h):
    from . import foley_audio
    try:
        st = foley_audio.start_install_mmaudio()
    except (ProjectError, ValueError) as e:
        raise ApiError(400, str(e)) from None
    return {"mmaudio": st}


def r_vo_foley(app: App, m, body, h):
    from . import foley_audio
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    try:
        res = foley_audio.generate_video_foley(
            pdir,
            str(b.get("video_path") or ""),
            prompt=str(b.get("prompt") or "natural indoor room ambiance, subtle object handling foley"),
            negative_prompt=str(b.get("negative_prompt") or "music, singing, speech, voice, loud noise, distortion"),
            variant=str(b.get("variant") or foley_audio.DEFAULT_VARIANT),
            foley_volume=float(b.get("foley_volume") or 0.28),
            mix_into_video=bool(b.get("mix_into_video", True)),
            output_id=str(b.get("output_id") or "").strip() or None,
        )
    except (ProjectError, ValueError, TypeError) as e:
        raise ApiError(400, str(e)) from None
    res["foley_url"] = app.ws.url(m["name"], pdir / res["foley_audio"])
    if res.get("mixed_video"):
        res["mixed_video_url"] = app.ws.url(m["name"], pdir / res["mixed_video"])
    return {"foley": res, "detail": app.ws.detail(m["name"])}


def r_vo_synthesize(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    cfg = settings_mod.load()
    try:
        wpm = voiceover_mod.parse_voice_rate(b.get("rate"), 180)
        speed_val = float(b["speed"]) if b.get("speed") is not None and str(b.get("speed")).strip() != "" else None
        num_step_val = int(b["num_step"]) if b.get("num_step") is not None and str(b.get("num_step")).strip() != "" else None
        guidance_val = float(b["guidance_scale"]) if b.get("guidance_scale") is not None and str(b.get("guidance_scale")).strip() != "" else None
        duration_val = float(b["duration"]) if b.get("duration") is not None and str(b.get("duration")).strip() != "" else None
        seed_val = int(b["seed"]) if b.get("seed") is not None and str(b.get("seed")).strip() != "" else None
        res = voiceover_mod.synthesize_voiceover(
            pdir,
            str(b.get("text") or ""),
            output_id=str(b.get("output_id") or "voiceover").strip() or "voiceover",
            voice=str(b.get("voice") or "").strip() or None,
            lang=str(b.get("lang") or "tr"),
            rate=wpm,
            engine=str(b.get("engine") or "auto").strip() or "auto",
            sample_rate=int(b.get("sample_rate") or 16000),
            voicestudio_url=cfg.get("voicestudio_url"),
            breeze_tts_url=cfg.get("breeze_tts_url"),
            speed=speed_val,
            num_step=num_step_val,
            guidance_scale=guidance_val,
            instruct=str(b.get("instruct") or "").strip() or None,
            description=str(b.get("description") or "").strip() or None,
            duration=duration_val,
            seed=seed_val,
            denoise=bool(b.get("denoise", True)),
            preprocess_prompt=bool(b.get("preprocess_prompt", True)),
            model=str(b.get("model") or "").strip() or None,
            ref_audio=str(b.get("ref_audio") or "").strip() or None,
            ref_text=str(b.get("ref_text") or "").strip() or None,
        )
    except (ProjectError, ValueError, TypeError) as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"voiceover": res, "detail": app.ws.detail(m["name"])}


def r_vo_timeline(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    cfg = settings_mod.load()
    try:
        wpm = voiceover_mod.parse_voice_rate(b.get("rate"), 180)
        speed_val = float(b["speed"]) if b.get("speed") is not None and str(b.get("speed")).strip() != "" else None
        num_step_val = int(b["num_step"]) if b.get("num_step") is not None and str(b.get("num_step")).strip() != "" else None
        guidance_val = float(b["guidance_scale"]) if b.get("guidance_scale") is not None and str(b.get("guidance_scale")).strip() != "" else None
        total_dur_val = float(b["total_duration_s"]) if b.get("total_duration_s") is not None and str(b.get("total_duration_s")).strip() != "" else None
        seed_val = int(b["seed"]) if b.get("seed") is not None and str(b.get("seed")).strip() != "" else None
        cues = b.get("cues") if isinstance(b.get("cues"), list) else []
        res = voiceover_mod.synthesize_voiceover_timeline(
            pdir,
            cues,
            output_id=str(b.get("output_id") or "timeline").strip() or "timeline",
            total_duration_s=total_dur_val,
            voice=str(b.get("voice") or "").strip() or None,
            lang=str(b.get("lang") or "tr"),
            rate=wpm,
            engine=str(b.get("engine") or "auto").strip() or "auto",
            sample_rate=int(b.get("sample_rate") or 48000),
            voicestudio_url=cfg.get("voicestudio_url"),
            breeze_tts_url=cfg.get("breeze_tts_url"),
            speed=speed_val,
            num_step=num_step_val,
            guidance_scale=guidance_val,
            instruct=str(b.get("instruct") or "").strip() or None,
            description=str(b.get("description") or "").strip() or None,
            seed=seed_val,
            denoise=bool(b.get("denoise", True)),
            preprocess_prompt=bool(b.get("preprocess_prompt", True)),
            model=str(b.get("model") or "").strip() or None,
            ref_audio=str(b.get("ref_audio") or "").strip() or None,
            ref_text=str(b.get("ref_text") or "").strip() or None,
        )
    except (ProjectError, ValueError, TypeError) as e:
        raise ApiError(400, str(e)) from None
    res["url"] = app.ws.url(m["name"], pdir / res["path"])
    return {"voiceover": res, "detail": app.ws.detail(m["name"])}


def r_talking_avatar(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    try:
        wpm = voiceover_mod.parse_voice_rate(b.get("rate"), 180)
        res = infinitetalk_mod.create_talking_avatar_shot(
            pdir,
            avatar_image=str(b.get("portrait_ref") or b.get("avatar_image") or ""),
            audio_ref=str(b.get("audio_ref") or "").strip() or None,
            script=str(b.get("speech_text") or b.get("script") or ""),
            voice=str(b.get("voice") or "").strip() or None,
            lang=str(b.get("lang") or "tr"),
            rate=wpm,
            shot_id=str(b.get("shot_id") or "").strip() or None,
            name=str(b.get("name") or "").strip() or None,
            action_prompt=str(b.get("prompt") or b.get("action_prompt") or ""),
            director=b.get("director") if isinstance(b.get("director"), dict) else None,
            switch_to_infinitetalk=bool(b.get("switch_model", True)),
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    if res.get("audio"):
        aud_p = pdir / res["audio"]
        if aud_p.is_file():
            res["audio_url"] = app.ws.url(m["name"], aud_p)
    return {"result": res, "detail": app.ws.detail(m["name"])}


def r_shot_extend(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body) if body else {}
    try:
        res = clip_chain_mod.extend_shot_from_clip(
            pdir,
            m["pid"],
            continuation_prompt=str(b.get("continuation_prompt") or b.get("prompt") or "").strip(),
            new_shot_id=str(b.get("new_shot_id") or "").strip() or None,
            duration_s=float(b["duration_s"]) if b.get("duration_s") is not None else 5.0,
            director=b.get("director") if isinstance(b.get("director"), dict) else None,
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    kf = pdir / res["first"]
    if kf.is_file():
        res["first_url"] = app.ws.url(m["name"], kf)
    return {"extension": res, "detail": app.ws.detail(m["name"])}


def r_shots_stitch_chain(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    shot_ids = list(b.get("shot_ids") or [])
    try:
        res = clip_chain_mod.stitch_chained_shots(
            pdir,
            shot_ids,
            output_name=str(b.get("output_name") or "chained_master.mp4").strip() or "chained_master.mp4",
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    out_p = pdir / res["path"]
    if out_p.is_file():
        res["url"] = app.ws.url(m["name"], out_p)
    return {"stitched": res, "detail": app.ws.detail(m["name"])}


def r_click_to_ad_meta(app: App, m, body, h):
    cfg = settings_mod.load()
    vo = voiceover_mod.list_voices(
        voicestudio_url=cfg.get("voicestudio_url"),
        breeze_tts_url=cfg.get("breeze_tts_url"),
    )
    return {
        "presets": click_to_ad_mod.list_campaign_presets(),
        "aspects": list(click_to_ad_mod.ASPECT_DIMENSIONS.keys()),
        "voices": vo["voices"],
        "engines": vo["engines"],
    }


def r_click_to_ad_preview(app: App, m, body, h):
    b = _json_body(body)
    try:
        campaign = click_to_ad_mod.preview_campaign(
            product_name=str(b.get("product_name") or ""),
            description=str(b.get("description") or ""),
            url=str(b.get("url") or "").strip() or None,
            goal=str(b.get("goal") or "etsy_listing_15s"),
            aspect=str(b.get("aspect") or "").strip() or None,
            lang=str(b.get("lang") or "tr"),
            product_image=str(b.get("product_image") or "").strip() or None,
            avatar_image=str(b.get("avatar_image") or "").strip() or None,
            brand_name=str(b.get("brand_name") or ""),
            price_tag=str(b.get("price_tag") or ""),
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    return {"campaign": campaign}


def r_click_to_ad_apply(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    campaign = b.get("campaign")
    if not isinstance(campaign, dict):
        raise ApiError(400, "'campaign' nesnesi gerekli")
    try:
        res = click_to_ad_mod.apply_campaign(
            pdir,
            campaign,
            selected_hook=str(b.get("selected_hook") or campaign.get("selected_hook") or "hook_a"),
            product_image=str(b["product_image"]) if b.get("product_image") is not None else None,
            avatar_image=str(b["avatar_image"]) if b.get("avatar_image") is not None else None,
            synthesize_vo=bool(b.get("synthesize_vo", False)),
            voice=str(b.get("voice") or "").strip() or None,
            create_overlay=bool(b.get("create_overlay", True)),
            enable_auto_edit=bool(b.get("enable_auto_edit", True)),
            seedvr2_4k=bool(b.get("seedvr2_4k", False)),
            replace_existing=bool(b.get("replace_existing", False)),
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    return {"applied": res, "detail": app.ws.detail(m["name"])}


# -- Faz 4: BYOK Frontier API Köprüsü (fal.ai / Google Veo & Nano Banana / OpenAI Sora 2) --

def r_cloud_catalog(app: App, m, body, h):
    return app.cloud.catalog()


def r_cloud_connect(app: App, m, body, h):
    b = _json_body(body)
    try:
        prov = app.cloud.connect(
            m["prov"],
            str(b.get("api_key") or b.get("key") or ""),
            verify=bool(b.get("verify", True)),
        )
    except accounts.AccountError as e:
        raise ApiError(400, str(e)) from None
    return {"provider": prov, "catalog": app.cloud.catalog()}


def r_cloud_clear(app: App, m, body, h):
    try:
        prov = app.cloud.disconnect(m["prov"])
    except accounts.AccountError as e:
        raise ApiError(400, str(e)) from None
    return {"provider": prov, "catalog": app.cloud.catalog()}


def r_cloud_estimate(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    try:
        est = cloud_api_mod.estimate_cloud_job(
            pdir,
            app.cloud,
            kind=str(b.get("kind") or "video"),
            target_ids=list(b.get("only") or []),
            engine=str(b.get("engine") or "").strip() or None,
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    return {"estimate": est}


def r_cloud_assign(app: App, m, body, h):
    pdir = app.ws.dir(m["name"])
    b = _json_body(body)
    try:
        res = cloud_api_mod.assign_cloud_engine(
            pdir,
            kind=str(b.get("kind") or "video"),
            target_id=str(b.get("target_id") or ""),
            engine=str(b.get("engine") or "").strip() or None,
        )
    except ProjectError as e:
        raise ApiError(400, str(e)) from None
    return {"assigned": res, "detail": app.ws.detail(m["name"])}


def r_system_optimization(app: App, m, body, h):
    st = settings_mod.load()
    opt = optimizer_mod.normalize_optimization(st.get("optimization"))
    return {
        "optimization": opt,
        "modes": optimizer_mod.MODE_META,
        "engines": optimizer_mod.engine_matrix(opt),
        "gpu_tiers": optimizer_mod.GPU_TIERS,
        "studio_theme": st.get("studio_theme") or "cinema_blue",
    }


def r_system_optimization_save(app: App, m, body, h):
    b = _json_body(body)
    patch: dict = {}
    if "optimization" in b and isinstance(b["optimization"], dict):
        patch["optimization"] = b["optimization"]
    else:
        opt_keys = set(optimizer_mod.DEFAULT_OPTIMIZATION.keys())
        direct = {k: v for k, v in b.items() if k in opt_keys}
        if direct:
            patch["optimization"] = direct
    if "studio_theme" in b:
        patch["studio_theme"] = b["studio_theme"]
    if not patch:
        raise ApiError(400, "guncellenecek optimizasyon alani verilmedi")
    try:
        st = settings_mod.update(patch)
    except ValueError as e:
        raise ApiError(400, str(e)) from None
    opt = optimizer_mod.normalize_optimization(st.get("optimization"))
    return {
        "optimization": opt,
        "modes": optimizer_mod.MODE_META,
        "engines": optimizer_mod.engine_matrix(opt),
        "gpu_tiers": optimizer_mod.GPU_TIERS,
        "studio_theme": st.get("studio_theme") or "cinema_blue",
    }


def r_system_optimization_advise(app: App, m, body, h):
    b = _json_body(body)
    opt = optimizer_mod.normalize_optimization(settings_mod.load().get("optimization"))
    return optimizer_mod.hardware_advisor(
        kind=str(b.get("kind") or "video"),
        model=str(b.get("model") or "").strip() or None,
        item_count=int(b.get("item_count") or 1),
        opt=opt,
    )


def r_system_audit(app: App, m, body, h):
    return system_audit_mod.run_system_audit()


# ------------------------------------------------------------------ Gomulu Yapay Zeka (Lumina Director AI)
def r_ai_status(app: App, m, body, h):
    q = parse_qs(urlsplit(h.path).query or "")
    probe = (q.get("probe", ["0"])[0] or "0").lower() in ("1", "true", "yes")
    return app.ai.status(probe_ollama=probe)


def r_ai_config_save(app: App, m, body, h):
    b = _json_body(body)
    try:
        st = settings_mod.update({"ai": b})
    except ValueError as e:
        raise ApiError(400, str(e)) from None
    return {"config": st.get("ai"), "status": app.ai.status(probe_ollama=False)}


def r_ai_key_set(app: App, m, body, h):
    b = _json_body(body)
    prov = m["prov"]
    res = app.ai.keys.set(prov, str(b.get("api_key") or ""))
    if b.get("verify"):
        res["test"] = app.ai.test_provider(provider=prov)
    return res


def r_ai_key_delete(app: App, m, body, h):
    return app.ai.keys.delete(m["prov"])


def r_ai_test(app: App, m, body, h):
    b = body if isinstance(body, dict) else {}
    return app.ai.test_provider(provider=b.get("provider"), model=b.get("model"))


def r_ai_refine_prompt(app: App, m, body, h):
    b = _json_body(body)
    return app.ai.refine_prompt(
        prompt=str(b.get("prompt") or ""),
        instruction=str(b.get("instruction") or ""),
        project_name=b.get("project"),
        target_model=str(b.get("target_model") or "flux3_klein"),
        media_type=str(b.get("media_type") or "photo"),
        asset_handles=b.get("asset_handles") if isinstance(b.get("asset_handles"), list) else None,
        provider=b.get("provider"),
        model=b.get("model"),
    )


def r_ai_compile_schematic(app: App, m, body, h):
    b = _json_body(body)
    return app.ai.compile_schematic(
        room_handle=str(b.get("room_handle") or ""),
        pins=b.get("pins") if isinstance(b.get("pins"), list) else [],
        camera_lens=str(b.get("camera_lens") or "35mm f/2.8"),
        lighting_kelvin=int(b.get("lighting_kelvin") or 5200),
        mood=str(b.get("mood") or ""),
        project_name=b.get("project"),
        video_cuts=int(b.get("video_cuts") or 0),
        prefer_ai=bool(b.get("prefer_ai", True)),
        provider=b.get("provider"),
        model=b.get("model"),
    )


def r_ai_vision_qc(app: App, m, body, h):
    b = _json_body(body)
    imgs = b.get("image_paths") if isinstance(b.get("image_paths"), list) else []
    return app.ai.vision_qc(
        image_paths=[str(x) for x in imgs],
        target_prompt=str(b.get("target_prompt") or ""),
        criteria=b.get("criteria") if isinstance(b.get("criteria"), list) else None,
        project_name=b.get("project"),
        provider=b.get("provider"),
        model=b.get("model"),
    )


def r_ai_chat(app: App, m, body, h):
    b = _json_body(body)
    return app.ai.chat(
        messages=b.get("messages") if isinstance(b.get("messages"), list) else [],
        project_name=b.get("project"),
        provider=b.get("provider"),
        model=b.get("model"),
    )


NAME = r"(?P<name>[A-Za-z0-9][A-Za-z0-9_\-]{0,63})"
PID = r"(?P<pid>[A-Za-z0-9][A-Za-z0-9_\-]{0,63})"
HID = r"(?P<hid>[A-Za-z0-9][A-Za-z0-9_\-]{0,80})"
SCID = r"(?P<scid>[A-Za-z0-9][A-Za-z0-9_\-]{0,48})"
AID = r"(?P<aid>[a-z]{3}_[a-z0-9][a-z0-9_\-]{0,60})"
RID = r"(?P<rid>[a-z0-9][a-z0-9_\-]{0,40})"
VID = r"(?P<vid>[a-z0-9][a-z0-9_\-]{0,40})"
APPID = r"(?P<appid>[A-Za-z0-9][A-Za-z0-9_\-]{0,63})"
TID = r"(?P<tid>[A-Za-z0-9][A-Za-z0-9_\-]{0,120})"
REVID = r"(?P<rev>[A-Za-z0-9][A-Za-z0-9_\-\.]{0,96})"
ROUTES: dict[tuple[str, str], Callable] = {
    ("GET", r"/api/state"): r_state,
    ("POST", r"/api/shutdown"): r_shutdown,
    ("GET", r"/api/doctor"): r_doctor,
    ("GET", r"/api/catalog"): r_catalog,
    ("GET", r"/api/projects"): r_projects,
    ("POST", r"/api/projects"): r_project_create,
    ("GET", r"/api/media/videos"): r_media_videos,
    ("GET", r"/api/trash"): r_trash_list,
    ("DELETE", r"/api/trash"): r_trash_empty,
    ("POST", rf"/api/trash/{TID}/restore"): r_trash_restore,
    ("DELETE", rf"/api/trash/{TID}"): r_trash_delete,
    ("GET", rf"/api/projects/{NAME}"): r_project,
    ("PUT", rf"/api/projects/{NAME}"): r_project_save,
    ("POST", rf"/api/projects/{NAME}/models"): r_project_models,
    ("POST", rf"/api/projects/{NAME}/rename"): r_project_rename,
    ("GET", rf"/api/projects/{NAME}/history"): r_project_history,
    ("POST", rf"/api/projects/{NAME}/history/{REVID}/restore"): r_project_history_restore,
    ("POST", rf"/api/projects/{NAME}/history/{REVID}/fork"): r_project_history_fork,
    ("DELETE", rf"/api/projects/{NAME}"): r_project_archive,
    ("POST", rf"/api/projects/{NAME}/run-plan"): r_run_plan,
    ("POST", rf"/api/projects/{NAME}/photos"): r_photo_create,
    ("PATCH", rf"/api/projects/{NAME}/photos/{PID}"): r_photo_patch,
    ("DELETE", rf"/api/projects/{NAME}/photos/{PID}"): r_photo_delete,
    ("POST", rf"/api/projects/{NAME}/shots"): r_shot_create,
    ("PATCH", rf"/api/projects/{NAME}/shots/{PID}"): r_shot_patch,
    ("DELETE", rf"/api/projects/{NAME}/shots/{PID}"): r_shot_delete,
    ("POST", rf"/api/projects/{NAME}/renders"): r_render_create,
    ("DELETE", rf"/api/projects/{NAME}/renders/{PID}"): r_render_delete,
    ("POST", rf"/api/projects/{NAME}/(?P<kind>generate|render|pipeline|photo|media|cloud)"): r_job_start,
    ("POST", rf"/api/projects/{NAME}/photos/{PID}/retouch"): r_photo_retouch,
    ("POST", rf"/api/projects/{NAME}/photos/{PID}/retouch/clear"): r_photo_retouch_clear,
    ("POST", rf"/api/projects/{NAME}/photos/{PID}/retouch/enhance"): r_photo_retouch_enhance,
    ("POST", rf"/api/projects/{NAME}/photos/{PID}/versions/select"): r_photo_version_select,
    ("GET", rf"/api/projects/{NAME}/photos/{PID}/history"): r_photo_history,
    ("POST", rf"/api/projects/{NAME}/photos/{PID}/history/{HID}/restore"): r_photo_history_restore,
    ("PATCH", rf"/api/projects/{NAME}/photos/{PID}/history/{HID}"): r_photo_history_note,
    ("DELETE", rf"/api/projects/{NAME}/photos/{PID}/history/{HID}"): r_photo_history_delete,
    ("GET", rf"/api/projects/{NAME}/photos/{PID}/comfy-graph"): r_photo_comfy_graph,
    ("POST", rf"/api/projects/{NAME}/photos/{PID}/save-to-library"): r_photo_save_to_library,
    ("POST", rf"/api/projects/{NAME}/notes"): r_note_add,
    ("POST", rf"/api/projects/{NAME}/notes/(?P<note>[a-f0-9]{{10}})"): r_note_update,
    ("POST", rf"/api/projects/{NAME}/review"): r_review,
    ("POST", rf"/api/projects/{NAME}/edit"): r_edit,
    ("POST", r"/api/tools/ffmpeg/install"): r_ffmpeg_install,
    ("GET", r"/api/claude"): r_claude,
    ("POST", r"/api/claude/connect"): r_claude_connect,
    ("POST", r"/api/batch"): r_batch,
    ("POST", r"/api/batch/run-plan"): r_batch_run_plan,
    ("POST", r"/api/batch/patch"): r_batch_patch,
    ("POST", r"/api/projects/import"): r_import,
    ("POST", r"/api/projects/import-many"): r_import_many,
    ("GET", r"/api/accounts"): r_accounts,
    ("POST", r"/api/accounts/colab/login"): r_colab_login,
    ("GET", r"/api/accounts/colab/login"): r_colab_login_state,
    ("POST", r"/api/accounts/colab/login/code"): r_colab_login_code,
    ("POST", r"/api/accounts/colab/login/cancel"): r_colab_login_cancel,
    ("POST", r"/api/accounts/colab/logout"): r_colab_logout,
    ("POST", r"/api/accounts/hf"): r_hf_connect,
    ("POST", r"/api/accounts/hf/clear"): r_hf_clear,
    ("POST", r"/api/accounts/claude/login"): r_claude_login,
    ("POST", r"/api/open"): r_open,
    ("POST", rf"/api/projects/{NAME}/duplicate"): r_duplicate,
    ("GET", r"/api/stats"): r_stats,
    ("GET", r"/api/schedule"): r_schedule_list,
    ("POST", r"/api/schedule"): r_schedule_add,
    ("POST", r"/api/schedule/(?P<sid>[a-f0-9]{10})/cancel"): r_schedule_cancel,
    ("POST", r"/api/settings/webhook-test"): r_webhook_test,
    ("POST", r"/api/sessions/stop"): r_session_stop,
    ("GET", r"/api/sessions/active"): r_session_active,
    ("POST", r"/api/sessions/resume"): r_session_resume,
    ("GET", r"/api/sessions/telemetry"): r_session_telemetry,
    ("POST", r"/api/fs/reveal"): r_fs_reveal,
    ("POST", r"/api/fs/pick"): r_fs_pick,
    ("GET", r"/api/puzzle/blueprints"): r_puzzle_blueprints,
    ("POST", rf"/api/projects/{NAME}/blender/puzzle"): r_blender_puzzle,
    ("POST", rf"/api/projects/{NAME}/etsy/box-label"): r_box_label_create,
    ("POST", rf"/api/projects/{NAME}/etsy/print-file"): r_print_file_prepare,
    ("POST", rf"/api/projects/{NAME}/etsy/mobile-qc"): r_etsy_mobile_qc,
    ("POST", rf"/api/projects/{NAME}/renders/{PID}/preview-local"): r_render_preview_local,
    ("POST", rf"/api/projects/{NAME}/overlays/create"): r_overlay_create,
    ("POST", rf"/api/projects/{NAME}/export/etsy"): r_export_etsy,
    ("GET", r"/api/director/catalog"): r_director_catalog,
    ("POST", r"/api/director/compose"): r_director_compose,
    ("GET", r"/api/staging/meta"): r_staging_meta,
    ("POST", rf"/api/projects/{NAME}/staging/cutout"): r_staging_cutout,
    ("POST", rf"/api/projects/{NAME}/staging/apply"): r_staging_apply,
    ("GET", r"/api/fabric-wrap/templates"): r_fabric_wrap_templates,
    ("POST", rf"/api/projects/{NAME}/fabric-wrap"): r_project_fabric_wrap,
    ("GET", r"/api/miniapps"): r_miniapps_list,
    ("POST", rf"/api/projects/{NAME}/miniapps/{APPID}/apply"): r_miniapp_apply,
    ("GET", r"/api/qwen-edit/meta"): r_qwen_edit_meta,
    ("POST", rf"/api/projects/{NAME}/photos/qwen-variants"): r_qwen_variants,
    ("POST", rf"/api/projects/{NAME}/smart-mask"): r_smart_mask,
    ("POST", rf"/api/library/{AID}/soul/turnaround"): r_soul_turnaround,
    ("POST", rf"/api/library/{AID}/soul/import-turnaround"): r_soul_import_turnaround,
    ("POST", rf"/api/library/{AID}/soul/lora-kit"): r_soul_lora_kit,
    ("POST", rf"/api/library/{AID}/soul/attach-lora"): r_soul_attach_lora,
    ("GET", r"/api/voiceover/voices"): r_vo_voices,
    ("GET", r"/api/voiceover/local-engines"): r_vo_local_engines,
    ("POST", r"/api/voiceover/local-engines/install"): r_vo_local_engine_install,
    ("GET", r"/api/voiceover/room-presets"): r_vo_room_presets,
    ("POST", r"/api/voiceover/mmaudio/install"): r_vo_mmaudio_install,
    ("POST", r"/api/voiceover/breeze/start"): r_breeze_start,
    ("POST", r"/api/voiceover/breeze/stop"): r_breeze_stop,
    ("POST", rf"/api/projects/{NAME}/voiceover/synthesize"): r_vo_synthesize,
    ("POST", rf"/api/projects/{NAME}/voiceover/convert"): r_vo_convert,
    ("POST", rf"/api/projects/{NAME}/voiceover/room-acoustics"): r_vo_room_apply,
    ("POST", rf"/api/projects/{NAME}/voiceover/foley"): r_vo_foley,
    ("POST", rf"/api/projects/{NAME}/voiceover/timeline"): r_vo_timeline,
    ("POST", rf"/api/projects/{NAME}/shots/talking-avatar"): r_talking_avatar,
    ("POST", rf"/api/projects/{NAME}/shots/{PID}/extend"): r_shot_extend,
    ("POST", rf"/api/projects/{NAME}/shots/stitch-chain"): r_shots_stitch_chain,
    ("GET", r"/api/click-to-ad/meta"): r_click_to_ad_meta,
    ("POST", r"/api/click-to-ad/preview"): r_click_to_ad_preview,
    ("POST", rf"/api/projects/{NAME}/click-to-ad/apply"): r_click_to_ad_apply,
    ("GET", r"/api/cloud/catalog"): r_cloud_catalog,
    ("POST", r"/api/cloud/providers/(?P<prov>[a-z0-9_]+)/connect"): r_cloud_connect,
    ("POST", r"/api/cloud/providers/(?P<prov>[a-z0-9_]+)/clear"): r_cloud_clear,
    ("POST", rf"/api/projects/{NAME}/cloud/estimate"): r_cloud_estimate,
    ("POST", rf"/api/projects/{NAME}/cloud/assign"): r_cloud_assign,
    ("GET", r"/api/system/optimization"): r_system_optimization,
    ("PUT", r"/api/system/optimization"): r_system_optimization_save,
    ("POST", r"/api/system/optimization/advise"): r_system_optimization_advise,
    ("GET", r"/api/system/audit"): r_system_audit,
    ("GET", r"/api/settings"): r_settings,
    ("PUT", r"/api/settings"): r_settings_save,
    ("GET", r"/api/jobs"): r_jobs,
    ("GET", r"/api/jobs/(?P<id>[a-f0-9]{12})"): r_job,
    ("POST", r"/api/jobs/(?P<id>[a-f0-9]{12})/cancel"): r_job_cancel,
    ("GET", r"/api/library"): r_library_list,
    ("POST", r"/api/library"): r_library_create,
    ("POST", r"/api/library/import-project"): r_library_import_project,
    ("POST", r"/api/library/sync-brand-kit"): r_library_sync_brand_kit,
    ("GET", rf"/api/library/project-schema/{NAME}"): r_library_project_schema,
    ("GET", rf"/api/library/{AID}"): r_library_get,
    ("PATCH", rf"/api/library/{AID}"): r_library_update,
    ("DELETE", rf"/api/library/{AID}"): r_library_delete,
    ("POST", rf"/api/library/{AID}/projects"): r_library_project_link,
    ("PATCH", rf"/api/library/{AID}/refs/{RID}"): r_library_ref_update,
    ("DELETE", rf"/api/library/{AID}/refs/{RID}"): r_library_ref_delete,
    ("POST", rf"/api/library/{AID}/refs/{RID}/use-in-project"): r_library_ref_use,
    ("POST", rf"/api/library/{AID}/import-ref"): r_library_ref_import_project,
    ("POST", rf"/api/projects/{NAME}/assets/copy-from"): r_asset_copy_from,
    ("POST", rf"/api/library/{AID}/variations"): r_library_var_add,
    ("DELETE", rf"/api/library/{AID}/variations/{VID}"): r_library_var_delete,
    ("GET", r"/api/scene-builder/meta"): r_scene_builder_meta,
    ("POST", rf"/api/projects/{NAME}/scenes/preview"): r_scene_preview,
    ("POST", rf"/api/projects/{NAME}/scenes/apply"): r_scene_apply,
    ("DELETE", rf"/api/projects/{NAME}/scenes/{SCID}"): r_scene_delete,
    ("POST", rf"/api/projects/{NAME}/renders/video-pack"): r_render_video_pack,
    ("POST", rf"/api/projects/{NAME}/shots/{PID}/qc"): r_shot_qc,
    ("POST", rf"/api/projects/{NAME}/shots/{PID}/composite"): r_shot_composite,
    ("POST", rf"/api/projects/{NAME}/shots/{PID}/composite/revert"): r_shot_composite_revert,
    ("GET", rf"/api/projects/{NAME}/shots/{PID}/history"): r_shot_history,
    ("POST", rf"/api/projects/{NAME}/shots/{PID}/history/{HID}/restore"): r_shot_history_restore,
    ("POST", rf"/api/projects/{NAME}/shots/{PID}/history/{HID}/vary"): r_shot_history_vary,
    ("PATCH", rf"/api/projects/{NAME}/shots/{PID}/history/{HID}"): r_shot_history_note,
    ("DELETE", rf"/api/projects/{NAME}/shots/{PID}/history/{HID}"): r_shot_history_delete,
    ("GET", rf"/api/projects/{NAME}/shots/{PID}/comfy-graph"): r_shot_comfy_graph,
    ("POST", rf"/api/projects/{NAME}/shots/{PID}/send-local-comfy"): r_shot_send_local_comfy,
    ("POST", rf"/api/projects/{NAME}/shots/{PID}/post"): r_shot_post,
    ("GET", r"/api/local-comfy/status"): r_local_comfy_status,
    ("GET", r"/api/ai/status"): r_ai_status,
    ("PUT", r"/api/ai/config"): r_ai_config_save,
    ("POST", r"/api/ai/config"): r_ai_config_save,
    ("POST", r"/api/ai/keys/(?P<prov>[a-z0-9_]+)"): r_ai_key_set,
    ("DELETE", r"/api/ai/keys/(?P<prov>[a-z0-9_]+)"): r_ai_key_delete,
    ("POST", r"/api/ai/test"): r_ai_test,
    ("POST", r"/api/ai/refine-prompt"): r_ai_refine_prompt,
    ("POST", r"/api/ai/compile-schematic"): r_ai_compile_schematic,
    ("POST", r"/api/ai/vision-qc"): r_ai_vision_qc,
    ("POST", r"/api/ai/chat"): r_ai_chat,
}
UPLOAD_RE = re.compile(rf"/api/projects/{NAME}/assets/(?P<kind>[a-z]+)/(?P<file>[^/]+)")
FILES_RE = re.compile(rf"/files/{NAME}/(?P<rel>.+)")
LIB_UPLOAD_RE = re.compile(rf"/api/library/{AID}/refs/(?P<file>[^/]+)")
LIB_FILES_RE = re.compile(rf"/library-files/(?P<cat>[a-z_]+)/{AID}/(?P<rel>.+)")


def make_handler(app: App):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "ColabVideoStudio"

        def log_message(self, fmt, *args):  # sessiz
            pass

        # -- yardimcilar
        def _send(self, status: int, body: bytes, ctype: str, extra: Optional[dict] = None) -> None:
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _json(self, status: int, data) -> None:
            if status >= 400:
                self.close_connection = True        # okunmamis govde kalmis olabilir
            self._send(status, json.dumps(data, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

        def _cookie_token(self) -> Optional[str]:
            for part in (self.headers.get("Cookie") or "").split(";"):
                k, _, v = part.strip().partition("=")
                if k == "studio_token":
                    return v
            return None

        def _guard(self, path: str) -> None:
            if (self.headers.get("Host") or "") not in app.allowed_hosts:
                raise ApiError(403, "gecersiz Host")
            origin = self.headers.get("Origin")
            if origin and origin not in app.allowed_origins:
                raise ApiError(403, "gecersiz Origin")
            if path.startswith(("/api/", "/files/", "/library-files/")) and not app.dev:
                given = self.headers.get("X-Studio-Token") or self._cookie_token() or ""
                if not secrets.compare_digest(given, app.token):
                    raise ApiError(401, "yetkisiz")

        def _dispatch(self) -> None:
            path = unquote(urlsplit(self.path).path)
            try:
                self._guard(path)
                if self.command == "GET" and (m := FILES_RE.fullmatch(path)):
                    return self._file(app.ws.file(m["name"], m["rel"]))
                if self.command == "GET" and (m := LIB_FILES_RE.fullmatch(path)):
                    return self._file(app.library.file_path(m["cat"], m["aid"], m["rel"]))
                if self.command == "POST" and (m := UPLOAD_RE.fullmatch(path)):
                    length = int(self.headers.get("Content-Length") or 0)
                    return self._json(200, app.ws.add_asset(m["name"], m["kind"], m["file"], self.rfile, length))
                if self.command == "POST" and (m := LIB_UPLOAD_RE.fullmatch(path)):
                    length = int(self.headers.get("Content-Length") or 0)
                    qs = parse_qs(urlsplit(self.path).query or "", keep_blank_values=False)
                    slot = (qs.get("slot") or ["other"])[0]
                    caption = (qs.get("caption") or [""])[0]
                    variation = (qs.get("variation") or [None])[0]
                    return self._json(
                        200,
                        app.library.add_reference(
                            m["aid"], m["file"], self.rfile, length,
                            slot=slot, caption=caption, variation=variation,
                        ),
                    )
                if path.startswith("/api/"):
                    body = None
                    length = int(self.headers.get("Content-Length") or 0)
                    if length:
                        if length > MAX_JSON:
                            raise ApiError(413, "istek cok buyuk")
                        try:
                            body = json.loads(self.rfile.read(length).decode("utf-8"))
                        except (UnicodeDecodeError, json.JSONDecodeError):
                            raise ApiError(400, "govde gecerli JSON degil") from None
                    status, data = app.route(self.command, path, body, self)
                    return self._json(status, data)
                if self.command == "GET":
                    return self._ui(path)
                raise ApiError(404, "yol yok")
            except ApiError as e:
                self._json(e.status, {"error": e.message, "details": e.details})
            except LibraryError as e:
                self._json(e.status, {"error": str(e), "details": []})
            except AIError as e:
                self._json(e.status, {"error": str(e), "provider": e.provider, "details": []})
            except (ProjectError, ColabError, RunError, accounts.AccountError, qc_mod.QcError, vcomp_mod.CompositeError, vpost_mod.PostError) as e:
                self._json(400, {"error": str(e), "details": []})
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception as e:  # noqa: BLE001
                self._json(500, {"error": f"sunucu hatasi: {e!r}", "details": []})

        do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = _dispatch

        def _ui(self, path: str) -> None:
            if app.ui_dir is None or not app.ui_dir.is_dir():
                return self._send(200, b"Colab Video Studio motoru calisiyor. Arayuz derlenmemis (ui/dist yok).",
                                  "text/plain; charset=utf-8")
            target = (app.ui_dir / path.lstrip("/")).resolve()
            if app.ui_dir not in target.parents or not target.is_file():
                target = app.ui_dir / "index.html"             # SPA: bilinmeyen yol -> index
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            extra = {}
            if target.name == "index.html":
                extra["Set-Cookie"] = f"studio_token={app.token}; Path=/; HttpOnly; SameSite=Strict"
            self._send(200, target.read_bytes(), ctype, extra)

        def _file(self, path: Path) -> None:
            size = path.stat().st_size
            ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            start, end, status = 0, size - 1, 200
            rng = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
            if rng and (rng[1] or rng[2]):
                if rng[1]:
                    start = int(rng[1])
                    end = min(int(rng[2]), size - 1) if rng[2] else size - 1
                else:
                    start = max(0, size - int(rng[2]))
                if start > end or start >= size:
                    self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                status = 206
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(end - start + 1))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", "private, max-age=3600")
            self.send_header("X-Content-Type-Options", "nosniff")
            if status == 206:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            with open(path, "rb") as fh:
                fh.seek(start)
                left = end - start + 1
                while left > 0:
                    chunk = fh.read(min(1 << 18, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)

    return Handler


def make_server(app: App, port: int = 8765) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(app))
    server.daemon_threads = True
    app.bind(server.server_address[1])
    app._server = server
    return server


def default_ui_dir() -> Optional[Path]:
    here = Path(__file__).resolve()
    for cand in (here.parent / "ui_dist", here.parents[2] / "ui" / "dist"):
        if (cand / "index.html").is_file():
            return cand
    return None


def serve(workspace: str | Path, port: int = 8765, ui_dir: Optional[str] = None, dev: bool = False,
          open_browser: bool = False) -> None:
    app = App(workspace, ui_dir or default_ui_dir(), dev=dev, scheduler=False, persist_jobs=True)
    server = make_server(app, port)
    threading.Thread(target=app.doctor.report, kwargs={"fresh": True}, name="studio-doctor", daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"Colab Video Studio motoru: {url}")
    print(f"calisma alani: {app.ws.root}")
    if app.ui_dir is None:
        print("not: derlenmis arayuz bulunamadi (ui/dist). `npm run build` ya da gelistirme icin `npm run dev`.")
    if open_browser:
        import webbrowser
        webbrowser.open(url)
    if threading.current_thread() is threading.main_thread() and hasattr(signal, "SIGTERM"):
        def _on_sigterm(_signum, _frame):
            threading.Thread(target=server.shutdown, name="studio-sigterm", daemon=True).start()
        signal.signal(signal.SIGTERM, _on_sigterm)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("kapatiliyor...")
    finally:
        app.prepare_shutdown(wait_s=4.0)
        server.server_close()
