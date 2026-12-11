"""Klip notlari: kullanici begenmedigi shot'a not duser, "Yeniden degerlendir" ile Claude'a devreder.

Dosya: <proje>/05_outputs/feedback_notes.json
  {"notes": [{"id", "shot", "text", "status", "created_at", "clip_sha256", "resolution", "resolved_at"}]}

Durumlar: open (not dusuldu) -> review_requested (Claude'un bakmasi istendi) -> resolved (ele alindi).
"""
from __future__ import annotations

import json
import time
import uuid
from pathlib import Path
from typing import Optional

from .project import ProjectError

NOTES_FILE = "05_outputs/feedback_notes.json"
STATUSES = ("open", "review_requested", "resolved")
SEVERITIES = ("low", "medium", "high")       # kucuk puruz / duzeltilmeli / klip kullanilamaz
MAX_TEXT = 4000


def _now() -> str:
    return time.strftime("%Y-%m-%d %H:%M:%S")


def load(project_dir: Path) -> list[dict]:
    try:
        data = json.loads((Path(project_dir) / NOTES_FILE).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return []
    notes = data.get("notes") if isinstance(data, dict) else None
    return [n for n in notes or [] if isinstance(n, dict) and n.get("id")]


def _save(project_dir: Path, notes: list[dict]) -> None:
    path = Path(project_dir) / NOTES_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"notes": notes}, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def add(project_dir: Path, shot: str, text: str, clip_sha256: Optional[str] = None, severity: str = "medium") -> dict:
    text = (text or "").strip()
    if not text:
        raise ProjectError("not bos olamaz")
    if len(text) > MAX_TEXT:
        raise ProjectError(f"not cok uzun (en fazla {MAX_TEXT} karakter)")
    if not shot:
        raise ProjectError("not bir shot'a ait olmali")
    if severity not in SEVERITIES:
        raise ProjectError(f"gecersiz onem: {severity!r} ({', '.join(SEVERITIES)})")
    note = {"id": uuid.uuid4().hex[:10], "shot": shot, "text": text, "status": "open", "severity": severity, "created_at": _now(),
            "clip_sha256": clip_sha256, "resolution": None, "resolved_at": None}
    notes = load(project_dir)
    notes.append(note)
    _save(project_dir, notes)
    return note


def update(project_dir: Path, note_id: str, status: Optional[str] = None, text: Optional[str] = None,
           resolution: Optional[str] = None) -> dict:
    if status is not None and status not in STATUSES:
        raise ProjectError(f"gecersiz not durumu: {status!r} ({', '.join(STATUSES)})")
    notes = load(project_dir)
    note = next((n for n in notes if n["id"] == note_id), None)
    if note is None:
        raise ProjectError(f"not yok: {note_id}")
    if text is not None:
        text = text.strip()
        if not text or len(text) > MAX_TEXT:
            raise ProjectError("not bos ya da cok uzun")
        note["text"] = text
    if resolution is not None:
        note["resolution"] = resolution.strip()[:MAX_TEXT] or None
    if status is not None:
        note["status"] = status
        note["resolved_at"] = _now() if status == "resolved" else None
    _save(project_dir, notes)
    return note


def request_review(project_dir: Path, shot: str) -> list[dict]:
    """Shot'in acik notlarini 'review_requested' yapar; degerlendirme bekleyen notlari dondurur."""
    notes = load(project_dir)
    for n in notes:
        if n["shot"] == shot and n["status"] == "open":
            n["status"] = "review_requested"
    _save(project_dir, notes)
    return [n for n in notes if n["shot"] == shot and n["status"] == "review_requested"]


def pending(project_dir: Path, shot: Optional[str] = None) -> list[dict]:
    return [n for n in load(project_dir) if n["status"] != "resolved" and (shot is None or n["shot"] == shot)]
