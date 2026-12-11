"""Isletim sistemi yerel dosya yoneticisi ("Finder'da Goster") ve yerel dosya/klasor secici."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from typing import Callable, Literal, Optional


class NativeFsError(RuntimeError):
    pass


def _is_within(path: Path, roots: list[Path]) -> bool:
    res = path.resolve()
    for r in roots:
        try:
            rr = r.resolve()
            if res == rr or rr in res.parents:
                return True
        except OSError:
            continue
    return False


def reveal_in_file_manager(
    path: str | Path,
    allowed_roots: Optional[list[Path]] = None,
    *,
    popen: Callable = subprocess.Popen,
    platform: Optional[str] = None,
) -> dict:
    """Dosya veya klasoru isletim sisteminin dosya yoneticisinde (macOS Finder / Windows Explorer) gosterir."""
    p = Path(path).expanduser().resolve()
    if allowed_roots is not None and not _is_within(p, allowed_roots):
        raise NativeFsError(f"bu konum guvenlik siniri disinda: {p}")
    if not p.exists():
        # Dosya yoksa ama ust klasor varsa ve izinli kokteyse ust klasoru ac
        if p.parent.is_dir() and (allowed_roots is None or _is_within(p.parent, allowed_roots)):
            p = p.parent
        else:
            raise NativeFsError(f"yol bulunamadi: {p}")

    plat = platform or sys.platform
    if plat == "darwin":
        cmd = ["open", "-R", str(p)] if p.is_file() else ["open", str(p)]
    elif plat == "win32":
        cmd = ["explorer", f"/select,{p}"] if p.is_file() else ["explorer", str(p)]
    else:
        target = p.parent if p.is_file() else p
        cmd = ["xdg-open", str(target)]
    try:
        popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError as e:
        raise NativeFsError(f"dosya yoneticisi acilamadi: {e}") from None
    return {"opened": True, "path": str(p), "command": cmd}


def _as_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace('"', '\\"')


def pick_path(
    kind: Literal["folder", "image", "file"] = "folder",
    title: str = "Klasör veya dosya seç",
    *,
    run: Optional[Callable] = None,
    platform: Optional[str] = None,
) -> Optional[str]:
    """Yerel isletim sistemi secim penceresini acar (macOS NSOpenPanel via osascript). Iptalde None doner."""
    plat = platform or sys.platform
    runner = run or (lambda cmd: subprocess.run(cmd, capture_output=True, text=True, timeout=180,
                                                encoding="utf-8", errors="replace"))
    prompt = _as_escape((title or "Seç").strip()[:120])

    if plat == "darwin":
        if kind == "folder":
            script = f'POSIX path of (choose folder with prompt "{prompt}")'
        elif kind == "image":
            script = (
                f'POSIX path of (choose file with prompt "{prompt}" '
                'of type {"public.png", "public.jpeg", "org.webmproject.webp"})'
            )
        else:
            script = f'POSIX path of (choose file with prompt "{prompt}")'
        cp = runner(["osascript", "-e", script])
        if cp.returncode != 0:
            err = (cp.stderr or "").strip()
            if "-128" in err or "User canceled" in err or "canceled" in err.lower():
                return None
            raise NativeFsError(f"macOS secim penceresi acilamadi: {err or cp.returncode}")
        picked = (cp.stdout or "").strip().rstrip("/")
        return picked or None

    if plat == "win32":
        ps_title = prompt.replace("'", "''")
        if kind == "folder":
            ps = (
                "Add-Type -AssemblyName System.Windows.Forms;"
                "$d = New-Object System.Windows.Forms.FolderBrowserDialog;"
                f"$d.Description = '{ps_title}';"
                "if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }"
            )
        else:
            filt = "Images|*.png;*.jpg;*.jpeg;*.webp|All|*.*" if kind == "image" else "All|*.*"
            ps = (
                "Add-Type -AssemblyName System.Windows.Forms;"
                "$d = New-Object System.Windows.Forms.OpenFileDialog;"
                f"$d.Title = '{ps_title}'; $d.Filter = '{filt}';"
                "if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }"
            )
        kw = {}
        if os.name == "nt":
            kw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        cp = runner(["powershell", "-NoProfile", "-STA", "-Command", ps])
        if cp.returncode != 0:
            return None
        picked = (cp.stdout or "").strip()
        return picked or None

    # Linux fallback (zenity)
    args = ["zenity", "--file-selection", f"--title={title}"]
    if kind == "folder":
        args.append("--directory")
    elif kind == "image":
        args.append("--file-filter=Images | *.png *.jpg *.jpeg *.webp")
    try:
        cp = runner(args)
    except OSError as e:
        raise NativeFsError(f"dosya secici bulunamadi: {e}") from None
    if cp.returncode != 0:
        return None
    return (cp.stdout or "").strip() or None
