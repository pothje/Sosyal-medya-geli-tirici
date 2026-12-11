"""Dosya adi sadelestirme (arayuzdeki safeName ile ayni kural)."""
from __future__ import annotations

import re

_TR = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")


def safe_name(name: str) -> str:
    """Sunucunun kabul ettigi dosya adina cevirir: Turkce harfler sadelesir, diger her sey '_' olur."""
    clean = re.sub(r"[^A-Za-z0-9_.\-]+", "_", name.translate(_TR))
    clean = re.sub(r"^[^A-Za-z0-9]+", "", clean)
    return clean or "dosya"
