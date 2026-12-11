"""Cross-platform locked project state, atomic index updates, and non-destructive trash pruning.

Provides:
  - `project_lock(project_dir)`: intra-process threading.Lock + OS-level sidecar file lock
    (`msvcrt.locking` on Windows, `fcntl.flock` on macOS/Linux) using `<project>/.studio.lock`.
  - `update_index(project_dir, out_dir, updates)`: atomic locked read-merge-replace on `index.json`.
  - `trash_move(project_dir, path, change_id)`: moves pruned/deleted outputs to
    `05_outputs/_trash/<change_id>/` instead of permanently unlinking.
  - `prune_deliverables(project_dir, project)`: moves stale `05_outputs/gorseller/<id>.jpg`
    deliverables to `_trash` when a photo no longer requires post-processing (`deliverable_needed`)
    or was removed from `project.json`.
"""
from __future__ import annotations

import contextlib
import json
import os
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Iterator, Optional

from .project import DELIVER_DIR, Project

INDEX_FILE = "index.json"
LOCK_FILE = ".studio.lock"
TRASH_DIR = "05_outputs/_trash"

_LOCKS_GUARD = threading.Lock()
_THREAD_LOCKS: dict[str, threading.Lock] = {}


def _thread_lock_for(key: str) -> threading.Lock:
    with _LOCKS_GUARD:
        lk = _THREAD_LOCKS.get(key)
        if lk is None:
            lk = threading.Lock()
            _THREAD_LOCKS[key] = lk
        return lk


@contextlib.contextmanager
def project_lock(project_dir: str | Path, timeout_s: float = 30.0) -> Iterator[None]:
    """Acquire an exclusive thread + OS file lock for a project directory."""
    root = Path(project_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    lock_path = root / LOCK_FILE
    tlock = _thread_lock_for(str(lock_path))
    if not tlock.acquire(timeout=timeout_s):
        raise TimeoutError(f"proje kilidi alinamadi (thread): {root.name}")
    fh = None
    locked_os = False
    try:
        fh = open(lock_path, "a+b")
        if os.name == "nt":
            import msvcrt

            deadline = time.monotonic() + timeout_s
            while True:
                try:
                    fh.seek(0)
                    msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
                    locked_os = True
                    break
                except OSError:
                    if time.monotonic() >= deadline:
                        raise TimeoutError(f"proje kilidi alinamadi (OS): {root.name}") from None
                    time.sleep(0.02)
        else:
            import fcntl

            deadline = time.monotonic() + timeout_s
            while True:
                try:
                    fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                    locked_os = True
                    break
                except OSError:
                    if time.monotonic() >= deadline:
                        raise TimeoutError(f"proje kilidi alinamadi (OS): {root.name}") from None
                    time.sleep(0.02)
        yield
    finally:
        if fh is not None:
            if locked_os:
                try:
                    if os.name == "nt":
                        import msvcrt

                        fh.seek(0)
                        msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
                    else:
                        import fcntl

                        fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
                except OSError:
                    pass
            try:
                fh.close()
            except OSError:
                pass
        tlock.release()


def atomic_write_json(path: Path, data: Any, *, indent: int = 2) -> None:
    """Write JSON atomically via sibling temp file and os.replace."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=indent) + "\n", encoding="utf-8")
    tmp.replace(path)


def read_index(project_dir: str | Path, out_dir: str) -> dict:
    p = Path(project_dir) / out_dir / INDEX_FILE
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return {}


def update_index(
    project_dir: str | Path,
    out_dir: str,
    updates: dict[str, Optional[dict]],
    *,
    indent: int = 1,
) -> dict:
    """Locked read-merge-replace on `<project>/<out_dir>/index.json`.

    Keys mapped to `None` are removed; dict values replace the entry.
    """
    root = Path(project_dir).resolve()
    p = root / out_dir / INDEX_FILE
    with project_lock(root):
        idx = read_index(root, out_dir)
        for k, v in updates.items():
            if v is None:
                idx.pop(k, None)
            else:
                idx[k] = v
        atomic_write_json(p, idx, indent=indent)
        return idx


def trash_move(project_dir: str | Path, path: str | Path, change_id: Optional[str] = None) -> Optional[Path]:
    """Move a file or directory safely into `05_outputs/_trash/<change_id>/`."""
    root = Path(project_dir).resolve()
    src = Path(path).resolve()
    if not src.exists():
        return None
    cid = change_id or f"{time.strftime('%Y%m%d-%H%M%S')}_{uuid.uuid4().hex[:6]}"
    try:
        rel = src.relative_to(root)
    except ValueError:
        rel = Path(src.name)
    dst = root / TRASH_DIR / cid / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        dst = dst.with_name(f"{dst.stem}_{uuid.uuid4().hex[:4]}{dst.suffix}")
    shutil.move(str(src), str(dst))
    return dst


def prune_deliverables(project_dir: str | Path, project: Project, change_id: Optional[str] = None) -> list[str]:
    """Move stale `05_outputs/gorseller/<id>.jpg` files to `_trash` (B36).

    A deliverable JPG is stale when:
      1. Its photo id exists in `project.photos`, AND `deliverable_needed(photo)` is False, OR
      2. Its photo id no longer exists in `project.photos` (deleted photo).
    """
    from . import photo as photo_mod

    root = Path(project_dir).resolve()
    gdir = root / DELIVER_DIR
    if not gdir.is_dir():
        return []
    needed_ids = {ph.id for ph in project.photos if photo_mod.deliverable_needed(ph)}
    pruned: list[str] = []
    cid = change_id or f"prune_{time.strftime('%Y%m%d-%H%M%S')}_{uuid.uuid4().hex[:4]}"
    for f in sorted(gdir.iterdir()):
        if not f.is_file():
            continue
        if f.suffix.lower() not in (".jpg", ".jpeg", ".png", ".webp"):
            continue
        if f.stem not in needed_ids:
            if trash_move(root, f, change_id=cid) is not None:
                pruned.append(f.name)
    return pruned
