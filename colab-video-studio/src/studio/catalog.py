"""Model katalogu ve VRAM kovasi."""
from __future__ import annotations

from importlib import import_module
from types import ModuleType

ADAPTERS = ("minimax_h3", "kandinsky6", "wan22", "wan_vace", "ltx25", "infinitetalk")   # video modelleri (proje `model` alani)
PHOTO_ADAPTERS = ("flux3_klein", "flux2_dev", "qwen_edit", "qwen_image21")   # fotograf modelleri (projenin `photos` listesi icin)


def vram_bucket(vram_gb: float) -> str | None:
    """GPU adina degil VRAM'e gore: >=75 -> '80', 38..75 -> '40', alti -> None (reddet)."""
    if vram_gb >= 75:
        return "80"
    if vram_gb >= 38:
        return "40"
    return None


def get_adapter(name: str) -> ModuleType:
    if name not in ADAPTERS + PHOTO_ADAPTERS:
        raise KeyError(f"bilinmeyen model: {name} (mevcut: {', '.join(ADAPTERS + PHOTO_ADAPTERS)})")
    return import_module(f"studio.adapters.{name}")
