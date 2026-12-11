"""Kullanici duzeyi ayarlar (projeye degil, bilgisayara ait): <ev>/.colab-video-studio/settings.json

Gizli hicbir sey burada tutulmaz; anahtarlar isletim sisteminin anahtarliginda durur (accounts.py).
Not: %APPDATA% bilerek kullanilmiyor -- paketli (MSIX) uygulamalarin icinden yazilanlar sanallastirilip
kullanicinin gormedigi bir yere dusuyor.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

DEFAULTS: dict = {
    "onboarded": False,                 # ilk acilis sihirbazi tamamlandi mi
    "drive_backup": {"enabled": False, "path": None, "folder": "Colab Video Studio"},   # path: esitlenen yerel klasor
    "wait_capacity_min": 0,             # bos kart yoksa kac dakika boyunca yeniden denensin (0 = deneme)
    "webhook_url": None,                # is bitince bildirim (Discord/Slack uyumlu, yalniz https)
    "render_gpu": "T4",
    "photo_gpu": "A100",
    "photo_draft_gpu": "L4",            # fotograf taslak ve hizli rotuslar icin ekonomik INT8 karti (~4x ucuz)
    "generate_gpu": "A100",
    "fallback_gpu": "G4",               # secili yuksek VRAM kart (orn. A100) yogunsa otomatik denenecek yedek kart (None = kapali)
    # Marka kiti: kurgudaki son kartta kullanilir. logo: bu bilgisayardaki bir PNG/JPG yolu.
    "brand": {"name": "", "tagline": "", "cta": "", "color": "#0A84FF", "background": "#09090B", "logo": None},
    "max_cu_per_job": 0,                # is basina kredi siniri (CU); 0 = sinir yok. Asilirsa oturum kapatilir.
    # Ayni anda acilabilecek en fazla paralel Colab oturumu (1 = sirali, 2-3 = paralel; ayni proje asla cakismaz).
    "max_concurrent_sessions": 1,
    # Sirada ayni modelle is varsa oturum HER ZAMAN yeniden kullanilir (bekleme yok). Bu ayar, sira BOSKEN
    # oturumun kac dakika daha acik bekleyecegidir: 0 = sirada is yoksa hemen kapat. Beklerken kredi harcanir.
    "keep_session_min": 0,
    # Yerel kalici varlik kutuphanesi klasoru. None = calisma alani altinda `_library`.
    "library_dir": None,
    # Opsiyonel yerel ComfyUI adresi (yalniz loopback: http://127.0.0.1:8188 veya http://localhost:8188).
    "local_comfy_url": None,
    # Opsiyonel yerel VoiceStudio (OpenAI uyumlu) adresi (varsayilan http://127.0.0.1:3900).
    "voicestudio_url": "http://127.0.0.1:3900",
    # Opsiyonel yerel Breeze-TTS-2-Turkish-Base (TR+EN, 0 CU) sunucu adresi (varsayilan http://127.0.0.1:7860).
    "breeze_tts_url": "http://127.0.0.1:7860",
    # Kayipsiz (Zero-Degradation) optimizasyon motoru tercihleri (optimizer.py)
    "optimization": {
        "mode": "pure",
        "hardware_fast_flags": True,
        "sage_attention": True,
        "regional_compile": True,
        "compile_min_batch": 3,
        "batch_sort": True,
        "parallel_bootstrap": True,
        "seedvr2_dynamic_vram": True,
        "sam2_autocast": True,
        "nvenc_encode": True,
        "blender_adaptive": True,
        "lora_cache_io": True,
        "persistent_cache_dir": None,
    },
    # Sanal Stüdyo & Atelier OS arayüz atmosferi (anthracite_glass | atelier_darkroom | apple_pro | cinema_blue | golden_hour | neon_set | quiet_night)
    "studio_theme": "anthracite_glass",
    # Arayüz deneyimi: "simple" (Basit Sürüm - mobil uygulama sadeliği) veya "pro" (Profesyonel Stüdyo)
    "ui_mode": "simple",
    # Gömülü Yapay Zeka Yönetmeni (Lumina Director AI) tercihleri (anahtarlar burada değil, OS anahtarlığında!)
    "ai": {
        "provider": "gemini",
        "model": "gemini-2.5-flash",
        "vision_provider": "gemini",
        "vision_model": "gemini-2.5-pro",
        "ollama_url": "http://127.0.0.1:11434",
        "language": "tr",
        "auto_lint": True,
    },
}


def config_dir() -> Path:
    return Path(os.environ.get("STUDIO_HOME") or Path.home() / ".colab-video-studio")


def _merge(base: dict, over: dict) -> dict:
    out = dict(base)
    for k, v in over.items():
        out[k] = _merge(base[k], v) if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return out


def load() -> dict:
    try:
        data = json.loads((config_dir() / "settings.json").read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        data = {}
    return _merge(DEFAULTS, data if isinstance(data, dict) else {})


def validate(patch: dict) -> dict:
    """Yalniz bilinen anahtarlar ve dogru turler; gerisi atilir/reddedilir."""
    if not isinstance(patch, dict):
        raise ValueError("ayarlar bir nesne olmali")
    out: dict = {}
    for k, v in patch.items():
        if k not in DEFAULTS:
            raise ValueError(f"bilinmeyen ayar: {k}")
        if k == "drive_backup":
            if not isinstance(v, dict):
                raise ValueError("drive_backup bir nesne olmali")
            d: dict = {}
            if "enabled" in v:
                d["enabled"] = bool(v["enabled"])
            if "path" in v:
                if v["path"] in (None, ""):
                    d["path"] = None
                else:
                    path = Path(str(v["path"])).expanduser()
                    if not path.is_dir():
                        raise ValueError(f"yedek klasörü bulunamadı: {path}")
                    d["path"] = str(path)
            if "folder" in v:
                folder = str(v["folder"]).strip().strip("/\\")
                if not folder or any(c in folder for c in '<>:"|?*') or ".." in folder:
                    raise ValueError("gecersiz Drive klasor adi")
                d["folder"] = folder[:80]
            out[k] = d
        elif k == "webhook_url":
            if v in (None, ""):
                out[k] = None
            else:
                from .schedule import allowed_webhook
                if not allowed_webhook(str(v)):
                    raise ValueError("bildirim adresi herkese açık bir https adresi olmalı")
                out[k] = str(v).strip()
        elif k == "wait_capacity_min":
            n = int(v)
            if not 0 <= n <= 180:
                raise ValueError("bekleme suresi 0-180 dakika olmali")
            out[k] = n
        elif k == "brand":
            if not isinstance(v, dict):
                raise ValueError("brand bir nesne olmali")
            b: dict = {}
            for key in ("name", "tagline", "cta"):
                if key in v:
                    b[key] = " ".join(str(v[key] or "").split())[:80]
            for key in ("color", "background"):
                if key in v:
                    c = str(v[key] or "").strip()
                    if not re.fullmatch(r"#[0-9a-fA-F]{6}", c):
                        raise ValueError(f"{key}: renk '#RRGGBB' biciminde olmali")
                    b[key] = c.upper()
            if "logo" in v:
                if v["logo"] in (None, ""):
                    b["logo"] = None
                else:
                    logo = Path(str(v["logo"])).expanduser()
                    if not logo.is_file() or logo.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
                        raise ValueError(f"logo bulunamadı ya da görsel değil: {logo}")
                    b["logo"] = str(logo)
            out[k] = b
        elif k == "keep_session_min":
            n = int(v or 0)
            if not 0 <= n <= 15:
                raise ValueError("oturumu acik tutma suresi 0-15 dk olmali (0 = hemen kapat)")
            out[k] = n
        elif k == "max_cu_per_job":
            n = float(v or 0)
            if not 0 <= n <= 500:
                raise ValueError("kredi siniri 0-500 CU olmali (0 = sinir yok)")
            out[k] = round(n, 1)
        elif k == "max_concurrent_sessions":
            n = int(v if v is not None else 1)
            if not 1 <= n <= 3:
                raise ValueError("es zamanli oturum sayisi 1-3 arasinda olmali")
            out[k] = n
        elif k in ("render_gpu", "photo_gpu", "photo_draft_gpu", "generate_gpu"):
            g = str(v).strip().upper()
            if g not in ("T4", "L4", "A100", "G4", "H100"):
                raise ValueError(f"gecersiz kart: {v}")
            out[k] = g
        elif k == "fallback_gpu":
            if v in (None, "", "none", "NONE", "off", "OFF"):
                out[k] = None
            else:
                g = str(v).strip().upper()
                if g not in ("T4", "L4", "A100", "G4", "H100"):
                    raise ValueError(f"gecersiz yedek kart: {v}")
                out[k] = g
        elif k == "library_dir":
            if v in (None, ""):
                out[k] = None
            else:
                lp = Path(str(v)).expanduser()
                if lp.exists() and not lp.is_dir():
                    raise ValueError(f"kutuphane yolu bir klasor olmali: {lp}")
                out[k] = str(lp)
        elif k in ("local_comfy_url", "voicestudio_url", "breeze_tts_url"):
            if v in (None, ""):
                out[k] = None
            else:
                from urllib.parse import urlsplit
                raw_u = str(v).strip().rstrip("/")
                sp = urlsplit(raw_u)
                if sp.scheme != "http" or sp.hostname not in ("127.0.0.1", "localhost") or sp.path not in ("", "/"):
                    raise ValueError(f"{k}: adres yalnızca http://127.0.0.1:<port> veya http://localhost:<port> olabilir")
                default_port = 3900 if k == "voicestudio_url" else (7860 if k == "breeze_tts_url" else 8188)
                port = sp.port or default_port
                if not (1 <= port <= 65535):
                    raise ValueError(f"{k}: geçersiz port")
                out[k] = f"http://{sp.hostname}:{port}"
        elif k == "optimization":
            if not isinstance(v, dict):
                raise ValueError("optimization bir nesne olmali")
            from .optimizer import normalize_optimization
            # Kismi guncellemeleri destekle: mevcut ayarlarla birlestirip dogrula
            cur_opt = load().get("optimization") if isinstance(load().get("optimization"), dict) else {}
            merged_opt = {**cur_opt, **v}
            out[k] = normalize_optimization(merged_opt)
        elif k == "studio_theme":
            th = str(v or "anthracite_glass").strip().lower()
            if th not in ("anthracite_glass", "atelier_darkroom", "apple_pro", "cinema_blue", "golden_hour", "neon_set", "quiet_night"):
                raise ValueError(f"gecersiz studyo atmosferi: {v}")
            out[k] = th
        elif k == "ui_mode":
            m = str(v or "simple").strip().lower()
            if m not in ("simple", "pro"):
                raise ValueError(f"ui_mode yalniz 'simple' veya 'pro' olabilir: {v}")
            out[k] = m
        elif k == "ai":
            if not isinstance(v, dict):
                raise ValueError("ai ayarlari bir nesne olmali")
            from .ai.providers import PROVIDERS, AIError, validate_ollama_url
            a_out: dict = {}
            for key in ("provider", "vision_provider"):
                if key in v:
                    pv = str(v[key] or "gemini").strip().lower()
                    if pv not in PROVIDERS:
                        raise ValueError(f"gecersiz AI saglayicisi: {pv}")
                    a_out[key] = pv
            for key in ("model", "vision_model"):
                if key in v:
                    m = str(v[key] or "").strip()
                    if not m or len(m) > 120:
                        raise ValueError(f"gecersiz AI model adi: {key}")
                    a_out[key] = m
            if "ollama_url" in v:
                try:
                    a_out["ollama_url"] = validate_ollama_url(v["ollama_url"])
                except AIError as e:
                    raise ValueError(str(e)) from None
            if "language" in v:
                lang = str(v["language"] or "tr").strip().lower()
                if lang not in ("tr", "en"):
                    raise ValueError("AI dili yalniz 'tr' veya 'en' olabilir")
                a_out["language"] = lang
            if "auto_lint" in v:
                a_out["auto_lint"] = bool(v["auto_lint"])
            out[k] = a_out
        else:
            out[k] = bool(v)
    return out


def update(patch: dict) -> dict:
    data = _merge(load(), validate(patch))
    path = config_dir() / "settings.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)
    return data
