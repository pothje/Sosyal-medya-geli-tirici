"""Uretilen dosyalari bilgisayardaki bir yedek klasorune kopyalar (istege bagli).

"Drive'a yedekle" = Google Drive masaustu uygulamasinin esitledigi klasore kopyalama. Colab'in kendi
Drive baglamasi (colab drivemount) bilerek kullanilmiyor: her oturumda tarayicida yeniden onay istiyor
(2026-11-16'da olculdu), bu da gozetimsiz toplu uretimi durdurur. Yerel kopyalama onay gerektirmez,
Colab suresi harcamaz ve OneDrive/Dropbox gibi baska esitleme klasorleriyle de calisir.
"""
from __future__ import annotations

import os
import shutil
import string
import sys
from pathlib import Path
from typing import Optional


def detect_drive_folders() -> list[str]:
    """Bu bilgisayarda Google Drive'in esitledigi 'Drive'im' klasoru adaylari."""
    home = Path.home()
    cands: list[Path] = []
    if sys.platform == "win32":
        for letter in string.ascii_uppercase[3:]:                 # D: ... Z: (sanal Drive surucusu genelde G:)
            for name in ("My Drive", "Drive'ım", "Drive’ım", "Mi unidad"):
                cands.append(Path(f"{letter}:/") / name)
        cands += [home / "Google Drive", home / "My Drive"]
    elif sys.platform == "darwin":
        cloud = home / "Library" / "CloudStorage"
        if cloud.is_dir():
            for d in sorted(cloud.glob("GoogleDrive-*")):
                for name in ("My Drive", "Drive'ım", "Drive’ım", "Mi unidad"):
                    cands.append(d / name)
        cands.append(home / "Google Drive")
    else:
        cands += [home / "Google Drive", home / "gdrive"]
    out = []
    for c in cands:
        try:
            if c.is_dir() and str(c) not in out:
                out.append(str(c))
        except OSError:
            pass
    return out


def backup_file(settings: dict, project_dir: Path, path: Path) -> Optional[Path]:
    """Ayar aciksa dosyayi <yedek>/<klasor>/<proje>/<proje-ici yol> olarak kopyalar; kopyanin yolunu dondurur."""
    cfg = settings.get("drive_backup") or {}
    if not cfg.get("enabled") or not cfg.get("path"):
        return None
    root = Path(cfg["path"])
    if not root.is_dir():
        raise OSError(f"yedek klasörü bulunamadı: {root}")
    rel = Path(path).resolve().relative_to(Path(project_dir).resolve())
    dst = root / (cfg.get("folder") or "Colab Video Studio") / Path(project_dir).name / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".kopyalaniyor")
    shutil.copy2(path, tmp)
    os.replace(tmp, dst)
    return dst
