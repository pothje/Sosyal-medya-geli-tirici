"""Is baslamadan once kaba sure ve kredi tahmini.

Rakamlar 2026-11-16/17'de A100 (yuksek RAM) uzerinde olculen degerlerden gelir; kesin degildir, ust sinira yakin tutulur.
Colab'in kendi `usage` ciktisi gecikmeli guncellendigi icin harcama, oturum suresi x saatlik hizdan hesaplanir.
"""
from __future__ import annotations

from typing import Optional

# Saatlik kredi (CU). A100 yuksek RAM olculen; T4 olculen; G4 = RTX PRO 6000 Blackwell (96 GB, ~6.4-10.05 CU/sa).
RATES = {"A100": 9.0, "G4": 9.0, "H100": 18.0, "T4": 1.2, "L4": 3.0}
DEFAULT_RATE = 9.0

SETUP_S = 200            # oturum acma + ComfyUI kurulumu + baslatma
CLOSE_S = 45             # gunlukleri alma + oturumu kapatma
DOWNLOAD_S_PER_GB = 6    # 85 GB / 8 dk ve 41 GB / 2 dk olculdu; yavas olan esas alindi
MODEL_LOAD_S = 60        # oturumdaki ilk klipte model yukleme payi

# Klip basina uretim suresi (sn), modelin varsayilan kare sayisinda.
SHOT_S = {
    "minimax_h3": {"draft": 140, "fast": 180, "anyflow2": 135, "full": 380},     # full: 20 adim; anyflow2: 4 adim NVIDIA DTR (cfg=1.0)
    "kandinsky6": {"lite_distill": 85, "pro_distill": 240, "lite_full": 340, "pro_full": 680},  # A100 olculen 121 kare (480x864); VSR2 +140 sn
    "wan22": {"fast": 150, "full": 420},
    "wan_vace": {"fast": 220, "full": 420},
    "ltx25": {None: 80},
}
DEFAULT_SHOT_S = 240


def rate_for(gpu: Optional[str]) -> float:
    return RATES.get(str(gpu or "A100"), DEFAULT_RATE)


def shot_seconds(adapter, project, shot, measured: Optional[float] = None) -> float:
    """Tek klibin uretim suresi. measured: ayni shot daha once uretildiyse o surenin kendisi."""
    if measured:
        return float(measured)
    m = adapter.MANIFEST
    table = SHOT_S.get(m["name"], {})
    fn = getattr(adapter, "settings_for", None)
    preset = (fn(project, shot) if fn else project.resolved(shot)).get("preset")
    base = table.get(preset, table.get(None, max(table.values()) if table else DEFAULT_SHOT_S))
    c = m["constraints"]
    frames = shot.length or c["default_frames"]
    sec = base * frames / c["default_frames"]
    if m["name"] == "kandinsky6":
        vsr_fn = getattr(adapter, "_shot_uses_vsr", None)
        if callable(vsr_fn) and vsr_fn(project, shot):
            sec += 140.0 * frames / c["default_frames"]
    return sec


def estimate(adapter, profile: str, project, shots: list, gpu: str = "A100",
             measured: Optional[dict[str, float]] = None) -> dict:
    """{'gb', 'seconds', 'cu'}: bu shot'lar tek oturumda uretilirse inecek agirlik, toplam sure ve kredi."""
    if not shots:
        return {"gb": 0.0, "seconds": 0, "cu": 0.0}
    gb = sum(f["bytes"] for f in adapter.files_for(profile, project, shots)) / 1e9
    gen = sum(shot_seconds(adapter, project, s, (measured or {}).get(s.id)) for s in shots)
    seconds = SETUP_S + gb * DOWNLOAD_S_PER_GB + MODEL_LOAD_S + gen + CLOSE_S
    return {"gb": round(gb, 1), "seconds": round(seconds), "cu": round(seconds / 3600 * rate_for(gpu), 2)}


PHOTO_S = {
    "flux3_klein": {"distilled": 38, "base": 95},
    "flux2_dev": {"distilled": 75, "base": 95},
    "qwen_edit": {"distilled": 58, "base": 75},
}
PHOTO_GPU_FACTOR = {"A100": 1.0, "G4": 0.85, "H100": 0.75, "L4": 1.45, "T4": 2.4}
RENDER_STILL_S = {"T4": 45, "L4": 24, "A100": 16, "G4": 12, "H100": 14}


def estimate_photos(adapter, profile: str, project, photos: list, gpu: str = "A100",
                    measured: Optional[dict[str, float]] = None, draft: bool = False) -> dict:
    """{'gb', 'seconds', 'cu'}: secilen fotograflar tek oturumda uretilirse tahmini boyut, sure ve kredi."""
    if not photos:
        return {"gb": 0.0, "seconds": 0, "cu": 0.0}
    m = adapter.MANIFEST
    prof = m["profiles"].get(profile) or next(iter(m["profiles"].values()))
    gb = sum(f.get("bytes", 0) for f in prof.get("files", [])) / 1e9
    g_key = str(gpu or "A100").upper()
    factor = PHOTO_GPU_FACTOR.get(g_key, 1.0)
    table = PHOTO_S.get(m["name"], {"distilled": 45, "base": 95})
    gen = 0.0
    for ph in photos:
        if measured and measured.get(ph.id):
            gen += float(measured[ph.id])
            continue
        variant = getattr(ph, "variant", None) or "distilled"
        base_s = table.get(variant, table["distilled"]) * factor
        if draft:
            base_s *= 0.65
        elif float(getattr(ph, "upscale", None) or 1.0) > 1.01:
            base_s += 12.0
        gen += base_s
    seconds = SETUP_S + gb * DOWNLOAD_S_PER_GB + MODEL_LOAD_S + gen + CLOSE_S
    return {"gb": round(gb, 1), "seconds": round(seconds), "cu": round(seconds / 3600 * rate_for(g_key), 2)}


def estimate_renders(outputs: list, gpu: str = "T4") -> dict:
    """{'gb', 'seconds', 'cu'}: Blender render ciktilari icin tahmini sure ve kredi."""
    if not outputs:
        return {"gb": 0.0, "seconds": 0, "cu": 0.0}
    g_key = str(gpu or "T4").upper()
    still_s = RENDER_STILL_S.get(g_key, 45)
    gen = 0.0
    for o in outputs:
        spec = getattr(o, "spec", {}) if not isinstance(o, dict) else o
        if spec.get("type") == "animation":
            start = int(spec.get("start") or 1)
            end = int(spec.get("end") or start + 48)
            frames = max(1, end - start + 1)
            gen += min(600.0, max(60.0, frames * (still_s / 30.0)))
        else:
            gen += still_s
    seconds = 110 + gen + CLOSE_S
    return {"gb": 0.4, "seconds": round(seconds), "cu": round(seconds / 3600 * rate_for(g_key), 2)}


def spent(elapsed_s: float, gpu: Optional[str], live_rate: Optional[float] = None) -> float:
    """Oturum acildigindan beri harcanan kredi (sure x hiz). live_rate: Colab'in bildirdigi anlik hiz, varsa."""
    rate = live_rate if live_rate and live_rate > 0 else rate_for(gpu)
    return elapsed_s / 3600 * rate
