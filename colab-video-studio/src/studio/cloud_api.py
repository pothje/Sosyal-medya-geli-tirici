"""Faz 4: BYOK (Bring Your Own Key) Frontier API Köprüsü & Hibrit Üretim Motoru.

Kullanıcı kendi API anahtarlarını işletim sistemi anahtarlığında (macOS Keychain / keyring)
güvenle saklar; tek bir stüdyo ve tek zaman çizelgesi içinde:
  - Katalogdaki 50 fotoğrafı ve standart klipleri Colab GPU'da (FLUX 3 / LTX-2.5 / Wan 2.2) üretir,
  - Reklamın en kritik 5 saniyelik kahraman planını veya özel konsept karesini tek tıkla
    **Kling 4.0 / Kling 3.0 Pro (fal.ai)**, **Google Veo 3.1 (Gemini API / fal.ai)**,
    **OpenAI Sora 2**, veya **Nano Banana Pro (Gemini 3 Pro Image) / FLUX Kontext Pro**
    üzerinden geçirir.

Üretilen her video/fotoğraf doğrudan aynı proje klasörüne (`05_outputs/renders/<shot>.mp4` veya
`04_assets/keyframes/<photo>.png`), değişmez geçmişe (`history.py`), ürün geri-oturtma / Etsy
bindirme hattına (`photo.finish_photos`), SSIM QC'ye, SeedVR2 4K'ya ve Etsy Export'a akar.

Güvenlik: API anahtarları ASLA `project.json`, `settings.json`, günlükler veya HTTP yanıtlarına yazılmaz.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import mimetypes
import os
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Callable, Optional

from PIL import Image

from . import history as history_mod
from . import photo as photo_mod
from .accounts import KEYRING_SERVICE, AccountError
from .orchestrator import load_index, save_index
from .project import (
    KEYFRAME_DIR,
    RENDER_DIR,
    Photo,
    Project,
    ProjectError,
    Shot,
    ensure_layout,
    load_project,
    photo_target,
    resolve_frame,
)

# ── Sağlayıcı Tanımları (OS Keychain + ortam değişkeni yedeği) ────────────────

CLOUD_PROVIDERS: dict[str, dict[str, Any]] = {
    "fal": {
        "id": "fal",
        "label": "fal.ai (Tek Anahtar · Çoklu Frontier)",
        "subtitle": "Kling 4.0, Kling 3.0 Pro/4K, Veo 3.1, Sora 2, Nano Banana Pro, FLUX Kontext Pro",
        "key_page": "https://fal.ai/dashboard/keys",
        "env_vars": ("FAL_KEY",),
        "keyring_user": "byok-fal",
        "placeholder": "fal_key_id:fal_key_secret veya fal-…",
        "min_len": 12,
    },
    "gemini": {
        "id": "gemini",
        "label": "Google Gemini API (Veo 3.1 & Nano Banana)",
        "subtitle": "Doğrudan Google faturalandırmasıyla Veo 3.1, Veo 3.1 Fast ve Nano Banana Pro",
        "key_page": "https://aistudio.google.com/apikey",
        "env_vars": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
        "keyring_user": "byok-gemini",
        "placeholder": "AIzaSy…",
        "min_len": 20,
    },
    "openai": {
        "id": "openai",
        "label": "OpenAI Video API (Sora 2)",
        "subtitle": "Doğrudan OpenAI hesabıyla Sora 2 fizik & doğal sesli sinematik video",
        "key_page": "https://platform.openai.com/api-keys",
        "env_vars": ("OPENAI_API_KEY",),
        "keyring_user": "byok-openai",
        "placeholder": "sk-proj-… veya sk-…",
        "min_len": 20,
    },
}

# ── 2026 Frontier Model Kataloğu ──────────────────────────────────────────────

CLOUD_MODELS: dict[str, dict[str, Any]] = {
    # --- Video Motorları ---
    "fal_kling_v4": {
        "id": "fal_kling_v4",
        "name": "Kling 4.0 (fal.ai)",
        "provider": "fal",
        "kind": "video",
        "badge": "İnsan & El",
        "audio": True,
        "endpoint_i2v": "fal-ai/kling/v4/image-to-video",
        "endpoint_t2v": "fal-ai/kling/v4/text-to-video",
        "durations": [5, 10],
        "default_duration_s": 5,
        "est_usd_per_unit": 0.45,
        "unit_label": "5 sn klip",
        "note": "İnsan eli, ürün tutuşu, kumaş fiziği ve doğal yüz mimiklerinde en yüksek tutarlılık.",
    },
    "fal_kling_v3_pro": {
        "id": "fal_kling_v3_pro",
        "name": "Kling 3.0 Pro (fal.ai)",
        "provider": "fal",
        "kind": "video",
        "badge": "Sinema Pro",
        "audio": True,
        "endpoint_i2v": "fal-ai/kling-video/v3/pro/image-to-video",
        "endpoint_t2v": "fal-ai/kling-video/v3/pro/text-to-video",
        "durations": [5, 10],
        "default_duration_s": 5,
        "est_usd_per_unit": 0.35,
        "unit_label": "5 sn klip",
        "note": "Yüksek kontrollü ticari ürün kamera hareketi ve temiz ışık sürekliliği.",
    },
    "fal_kling_v3_4k": {
        "id": "fal_kling_v3_4k",
        "name": "Kling 3.0 4K (fal.ai)",
        "provider": "fal",
        "kind": "video",
        "badge": "Doğal 4K",
        "audio": True,
        "endpoint_i2v": "fal-ai/kling-video/v3/4k/image-to-video",
        "endpoint_t2v": "fal-ai/kling-video/v3/pro/text-to-video",
        "durations": [5, 10],
        "default_duration_s": 5,
        "est_usd_per_unit": 0.60,
        "unit_label": "5 sn 4K klip",
        "note": "Upscaler gerektirmeden doğrudan 4K vitrin keskinliğinde kahraman planlar.",
    },
    "fal_veo_3_1": {
        "id": "fal_veo_3_1",
        "name": "Google Veo 3.1 (fal.ai)",
        "provider": "fal",
        "kind": "video",
        "badge": "Sesli Sinema",
        "audio": True,
        "endpoint_i2v": "fal-ai/veo3.1/image-to-video",
        "endpoint_t2v": "fal-ai/veo3.1",
        "durations": [4, 6, 8],
        "default_duration_s": 6,
        "est_usd_per_unit": 0.50,
        "unit_label": "6 sn sesli klip",
        "note": "Senkron ortam sesi, diyalog ve fotogerçekçi aydınlatma (tek fal.ai anahtarıyla).",
    },
    "gemini_veo_3_1": {
        "id": "gemini_veo_3_1",
        "name": "Google Veo 3.1 (Direkt Gemini)",
        "provider": "gemini",
        "kind": "video",
        "badge": "Direkt Google",
        "audio": True,
        "api_model": "veo-3.1-generate-preview",
        "durations": [4, 6, 8],
        "default_duration_s": 6,
        "est_usd_per_unit": 0.50,
        "unit_label": "6 sn sesli klip",
        "note": "Doğrudan Google Gemini API (predictLongRunning) ile komisyonsuz Veo 3.1.",
    },
    "gemini_veo_3_1_fast": {
        "id": "gemini_veo_3_1_fast",
        "name": "Google Veo 3.1 Fast (Direkt Gemini)",
        "provider": "gemini",
        "kind": "video",
        "badge": "Hızlı & Sesli",
        "audio": True,
        "api_model": "veo-3.1-fast-generate-preview",
        "durations": [4, 6, 8],
        "default_duration_s": 6,
        "est_usd_per_unit": 0.20,
        "unit_label": "6 sn hızlı klip",
        "note": "Hızlı A/B reklam denemeleri ve sosyal medya kancaları için ekonomik Veo 3.1.",
    },
    "openai_sora_2": {
        "id": "openai_sora_2",
        "name": "OpenAI Sora 2 (Direkt API)",
        "provider": "openai",
        "kind": "video",
        "badge": "Fizik & Ses",
        "audio": True,
        "api_model": "sora-2",
        "durations": [4, 8, 12],
        "default_duration_s": 8,
        "est_usd_per_unit": 0.50,
        "unit_label": "8 sn klip",
        "note": "Doğrudan OpenAI /v1/videos ile güçlü sahne fiziği, kamera akışı ve doğal ses.",
    },
    "fal_sora_2": {
        "id": "fal_sora_2",
        "name": "OpenAI Sora 2 (fal.ai)",
        "provider": "fal",
        "kind": "video",
        "badge": "fal.ai Sora",
        "audio": True,
        "endpoint_i2v": "fal-ai/sora-2/image-to-video",
        "endpoint_t2v": "fal-ai/sora-2/text-to-video",
        "durations": [4, 8, 12],
        "default_duration_s": 8,
        "est_usd_per_unit": 0.50,
        "unit_label": "8 sn klip",
        "note": "Tek fal.ai anahtarı üzerinden Sora 2 video üretimi.",
    },
    # --- Fotoğraf Motorları ---
    "gemini_nano_banana_pro": {
        "id": "gemini_nano_banana_pro",
        "name": "Nano Banana Pro (Gemini 3 Pro Image)",
        "provider": "gemini",
        "kind": "photo",
        "badge": "Editoryal 4K",
        "audio": False,
        "api_model": "gemini-3-pro-image-preview",
        "est_usd_per_unit": 0.04,
        "unit_label": "kare",
        "note": "Çoklu referans + keskin tipografi + ürün sahneleme; iniş sonrası otomatik restore kilidi uygulanır.",
    },
    "gemini_nano_banana": {
        "id": "gemini_nano_banana",
        "name": "Nano Banana (Gemini 3.1 Flash Image · ~10 sn)",
        "provider": "gemini",
        "kind": "photo",
        "badge": "Ultra Hızlı",
        "audio": False,
        "api_model": "gemini-3.1-flash-image",
        "est_usd_per_unit": 0.02,
        "unit_label": "kare",
        "note": "Saniyeler içinde hızlı konsept ve ürün yaşam alanı fotoğraf varyasyonları.",
    },
    "fal_nano_banana_pro": {
        "id": "fal_nano_banana_pro",
        "name": "Nano Banana Pro (fal.ai)",
        "provider": "fal",
        "kind": "photo",
        "badge": "fal.ai Foto",
        "audio": False,
        "endpoint_i2i": "fal-ai/nano-banana-pro/edit",
        "endpoint_t2i": "fal-ai/nano-banana-pro",
        "est_usd_per_unit": 0.05,
        "unit_label": "kare",
        "note": "Tek fal.ai anahtarı ile Nano Banana Pro görsel üretimi ve düzenleme.",
    },
    "fal_flux_kontext_pro": {
        "id": "fal_flux_kontext_pro",
        "name": "FLUX Kontext Pro (fal.ai)",
        "provider": "fal",
        "kind": "photo",
        "badge": "Ürün Düzenle",
        "audio": False,
        "endpoint_i2i": "fal-ai/flux-pro/kontext",
        "endpoint_t2i": "fal-ai/flux-pro/v1.1-ultra",
        "est_usd_per_unit": 0.04,
        "unit_label": "kare",
        "note": "Ürünü koruyarak mekan, arka plan ve ışık dönüşümü yapan profesyonel FLUX Kontext.",
    },
}


class CloudApiError(ProjectError):
    """BYOK Frontier API çağrısı veya anahtar doğrulama hatası."""


def _keyring():
    import keyring
    return keyring


def _mask_key(key: str) -> str:
    k = (key or "").strip()
    if len(k) <= 8:
        return "••••"
    return f"{k[:4]}…{k[-4:]}"


def _file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(1 << 18):
            h.update(chunk)
    return h.hexdigest()


def _http_request(
    method: str,
    url: str,
    *,
    headers: Optional[dict[str, str]] = None,
    json_body: Optional[dict] = None,
    timeout: float = 60.0,
) -> tuple[int, bytes, dict[str, str]]:
    hdrs = {"User-Agent": "colab-video-studio", **(headers or {})}
    data = None
    if json_body is not None:
        data = json.dumps(json_body).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read(), dict(resp.headers.items())
    except urllib.error.HTTPError as e:
        return e.code, e.read(), dict(e.headers.items()) if e.headers else {}
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise CloudApiError(f"Bulut API bağlantısı kurulamadı ({url.split('/')[2]}): {e}") from None


def _http_json(
    http_fn: Callable[..., tuple[int, bytes, dict[str, str]]],
    method: str,
    url: str,
    *,
    headers: Optional[dict[str, str]] = None,
    json_body: Optional[dict] = None,
    timeout: float = 60.0,
) -> tuple[int, dict]:
    status, raw, _ = http_fn(method, url, headers=headers, json_body=json_body, timeout=timeout)
    try:
        body = json.loads(raw.decode("utf-8", "replace") or "{}")
    except ValueError:
        body = {"raw": raw.decode("utf-8", "replace")[:400]}
    return status, body if isinstance(body, dict) else {"data": body}


def _image_to_base64(path: Path, max_side: int = 1600) -> tuple[str, str]:
    """Yerel görseli bulut API'ye uygun boyutta JPEG/PNG base64'e çevirir (hızlı yükleme)."""
    with Image.open(path) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        if max(w, h) > max_side:
            scale = max_side / float(max(w, h))
            rgb = rgb.resize((max(16, int(round(w * scale))), max(16, int(round(h * scale)))), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        rgb.save(buf, format="JPEG", quality=92)
        return "image/jpeg", base64.b64encode(buf.getvalue()).decode("ascii")


def _image_data_uri(path: Path, max_side: int = 1600) -> str:
    mime, b64 = _image_to_base64(path, max_side=max_side)
    return f"data:{mime};base64,{b64}"


def _aspect_ratio_str(width: int, height: int) -> str:
    r = float(width) / max(1.0, float(height))
    cands = [("16:9", 16 / 9), ("9:16", 9 / 16), ("4:5", 4 / 5), ("1:1", 1.0), ("4:3", 4 / 3), ("3:4", 3 / 4)]
    return min(cands, key=lambda x: abs(x[1] - r))[0]


def _sora_size_str(width: int, height: int) -> str:
    r = float(width) / max(1.0, float(height))
    if r > 1.2:
        return "1280x720"
    if r < 0.85:
        return "720x1280"
    return "1024x1024"


# ── Şifreli Keychain Kasası (CloudVault) ─────────────────────────────────────

class CloudVault:
    """BYOK API anahtarlarını OS Keychain'de güvenle saklar; tek seferde belleğe önbellekler."""

    def __init__(self, store=None, http_fn: Callable = _http_request):
        self.store = store
        self.http_fn = http_fn
        self._lock = threading.Lock()
        self._cache: dict[str, Optional[str]] = {}
        self._loaded: set[str] = set()

    def _kr(self):
        return self.store or _keyring()

    def _check_provider(self, provider: str) -> dict[str, Any]:
        spec = CLOUD_PROVIDERS.get(provider)
        if spec is None:
            raise AccountError(f"bilinmeyen bulut sağlayıcısı: {provider!r}")
        return spec

    def get_key(self, provider: str) -> tuple[Optional[str], Optional[str]]:
        """(anahtar, kaynak: 'keychain' | 'env' | None) döndürür."""
        spec = self._check_provider(provider)
        with self._lock:
            if provider not in self._loaded:
                try:
                    val = self._kr().get_password(KEYRING_SERVICE, spec["keyring_user"]) or None
                    if not val and provider in ("gemini", "openai"):
                        # Ayni Gemini/OpenAI anahtari AI Yonetmen sekmesinden girildiyse paylasimli kullan
                        val = self._kr().get_password(KEYRING_SERVICE, f"ai-key-{provider}") or None
                    self._cache[provider] = val
                    self._loaded.add(provider)
                except Exception:  # noqa: BLE001
                    self._cache[provider] = None
            kc = self._cache.get(provider)
        if kc:
            return kc, "keychain"
        for env_name in spec["env_vars"]:
            ev = (os.environ.get(env_name) or "").strip()
            if ev:
                return ev, "env"
        return None, None

    def _verify_key(self, provider: str, key: str) -> None:
        if provider == "gemini":
            st, body = _http_json(
                self.http_fn, "GET",
                "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
                headers={"x-goog-api-key": key},
                timeout=15.0,
            )
            if st in (400, 401, 403):
                msg = ((body.get("error") or {}).get("message") if isinstance(body.get("error"), dict) else None) or f"HTTP {st}"
                raise AccountError(f"Gemini API anahtarı geçersiz: {msg}")
        elif provider == "openai":
            st, body = _http_json(
                self.http_fn, "GET",
                "https://api.openai.com/v1/models?limit=1",
                headers={"Authorization": f"Bearer {key}"},
                timeout=15.0,
            )
            if st in (401, 403):
                msg = ((body.get("error") or {}).get("message") if isinstance(body.get("error"), dict) else None) or f"HTTP {st}"
                raise AccountError(f"OpenAI API anahtarı geçersiz: {msg}")
        elif provider == "fal":
            # fal.ai anahtari genellikle 'key_id:key_secret' veya 'fal_...' bicimindedir; hafif auth kontrolu
            st, _ = _http_json(
                self.http_fn, "GET",
                "https://api.fal.ai/v1/models?limit=1",
                headers={"Authorization": f"Key {key}"},
                timeout=15.0,
            )
            if st in (401, 403):
                raise AccountError("fal.ai API anahtarı reddedildi (401/403). Anahtarı kontrol edin.")

    def connect(self, provider: str, key: str, *, verify: bool = True) -> dict[str, Any]:
        spec = self._check_provider(provider)
        clean = (key or "").strip()
        if len(clean) < int(spec["min_len"]):
            raise AccountError(f"{spec['label']} anahtarı çok kısa görünüyor.")
        if verify:
            self._verify_key(provider, clean)
        try:
            self._kr().set_password(KEYRING_SERVICE, spec["keyring_user"], clean)
        except Exception as e:  # noqa: BLE001
            raise AccountError(f"Anahtar sistem anahtarlığına kaydedilemedi: {e}") from None
        with self._lock:
            self._cache[provider] = clean
            self._loaded.add(provider)
        return self.provider_status(provider)

    def disconnect(self, provider: str) -> dict[str, Any]:
        spec = self._check_provider(provider)
        try:
            self._kr().delete_password(KEYRING_SERVICE, spec["keyring_user"])
        except Exception:  # noqa: BLE001
            pass
        with self._lock:
            self._cache[provider] = None
            self._loaded.add(provider)
        return self.provider_status(provider)

    def provider_status(self, provider: str) -> dict[str, Any]:
        spec = self._check_provider(provider)
        key, source = self.get_key(provider)
        m_count = sum(1 for m in CLOUD_MODELS.values() if m["provider"] == provider)
        return {
            "id": spec["id"],
            "label": spec["label"],
            "subtitle": spec["subtitle"],
            "key_page": spec["key_page"],
            "placeholder": spec["placeholder"],
            "connected": bool(key),
            "source": source,
            "hint": _mask_key(key) if key else None,
            "models_count": m_count,
        }

    def catalog(self) -> dict[str, Any]:
        providers = [self.provider_status(pid) for pid in CLOUD_PROVIDERS]
        connected_set = {p["id"] for p in providers if p["connected"]}
        videos = []
        photos = []
        for m in CLOUD_MODELS.values():
            row = {
                "id": m["id"],
                "name": m["name"],
                "provider": m["provider"],
                "kind": m["kind"],
                "badge": m["badge"],
                "audio": m["audio"],
                "est_usd_per_unit": m["est_usd_per_unit"],
                "unit_label": m["unit_label"],
                "note": m["note"],
                "durations": m.get("durations"),
                "default_duration_s": m.get("default_duration_s"),
                "ready": m["provider"] in connected_set,
            }
            if m["kind"] == "video":
                videos.append(row)
            else:
                photos.append(row)
        return {"providers": providers, "video_models": videos, "photo_models": photos}


# ── Maliyet & Hazırlık Tahmini (0 USD, 0 CU) ─────────────────────────────────

def estimate_cloud_job(
    project_dir: str | Path,
    vault: CloudVault,
    *,
    kind: str,
    target_ids: list[str],
    engine: Optional[str] = None,
) -> dict[str, Any]:
    """BYOK üretimi başlatmadan önce tahmini USD maliyetini ve sağlayıcı hazırlığını hesaplar."""
    pdir = Path(project_dir).resolve()
    proj = load_project(pdir)
    if kind not in ("video", "photo"):
        raise CloudApiError("kind 'video' veya 'photo' olmalıdır")
    items = proj.shots if kind == "video" else proj.photos
    wanted = [x for x in items if (not target_ids or x.id in target_ids)]
    if not wanted:
        raise CloudApiError(f"Bulut API ile üretilecek {'shot' if kind == 'video' else 'fotoğraf'} bulunamadı")

    breakdown: list[dict[str, Any]] = []
    total_usd = 0.0
    missing_providers: list[str] = []

    for item in wanted:
        eng_id = engine or getattr(item, "cloud_engine", None)
        if not eng_id or eng_id not in CLOUD_MODELS:
            raise CloudApiError(f"'{item.id}' için geçerli bir Bulut API motoru seçilmemiş")
        spec = CLOUD_MODELS[eng_id]
        if spec["kind"] != kind:
            raise CloudApiError(f"'{eng_id}' bir {spec['kind']} motorudur; '{kind}' için kullanılamaz")
        prov = spec["provider"]
        key, _ = vault.get_key(prov)
        if not key and prov not in missing_providers:
            missing_providers.append(prov)
        usd = float(spec["est_usd_per_unit"])
        total_usd += usd
        breakdown.append({
            "id": item.id,
            "engine": eng_id,
            "engine_name": spec["name"],
            "provider": prov,
            "est_usd": round(usd, 2),
            "ready": bool(key),
        })

    return {
        "kind": kind,
        "count": len(breakdown),
        "est_usd_total": round(total_usd, 2),
        "ready": len(missing_providers) == 0,
        "missing_providers": missing_providers,
        "items": breakdown,
    }


# ── Sağlayıcı Sürücüleri (fal.ai Queue, Gemini Veo / Nano Banana, OpenAI Sora 2) ─

def _download_binary(
    http_fn: Callable,
    url: str,
    dest: Path,
    *,
    headers: Optional[dict[str, str]] = None,
    timeout: float = 180.0,
) -> Path:
    st, raw, _ = http_fn("GET", url, headers=headers, timeout=timeout)
    if st != 200 or not raw:
        raise CloudApiError(f"Bulut çıktısı indirilemedi (HTTP {st})")
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".cloud_tmp")
    tmp.write_bytes(raw)
    os.replace(tmp, dest)
    return dest


def _extract_fal_media_url(resp: dict, kind: str) -> Optional[str]:
    if kind == "video":
        v = resp.get("video")
        if isinstance(v, dict) and v.get("url"):
            return str(v["url"])
        if isinstance(resp.get("videos"), list) and resp["videos"]:
            v0 = resp["videos"][0]
            if isinstance(v0, dict) and v0.get("url"):
                return str(v0["url"])
    else:
        imgs = resp.get("images")
        if isinstance(imgs, list) and imgs:
            i0 = imgs[0]
            if isinstance(i0, dict) and i0.get("url"):
                return str(i0["url"])
        im = resp.get("image")
        if isinstance(im, dict) and im.get("url"):
            return str(im["url"])
    return str(resp["url"]) if resp.get("url") else None


def _run_fal_queue(
    http_fn: Callable,
    key: str,
    endpoint: str,
    payload: dict[str, Any],
    kind: str,
    dest: Path,
    *,
    say: Callable[[str], None],
    should_stop: Optional[Callable[[], bool]] = None,
    poll_s: float = 3.0,
    timeout_s: float = 900.0,
) -> dict[str, Any]:
    headers = {"Authorization": f"Key {key}"}
    submit_url = f"https://queue.fal.run/{endpoint.lstrip('/')}"
    say(f"fal.ai kuyruğuna gönderiliyor: {endpoint}")
    st, sub = _http_json(http_fn, "POST", submit_url, headers=headers, json_body=payload, timeout=60.0)
    if st not in (200, 201, 202):
        detail = sub.get("detail") or sub.get("message") or sub.get("raw") or f"HTTP {st}"
        raise CloudApiError(f"fal.ai isteği reddetti ({st}): {detail}")

    # Doğrudan senkron yanıt döndüyse (bazı hızlı görsel uçları)
    direct_url = _extract_fal_media_url(sub, kind)
    if direct_url:
        _download_binary(http_fn, direct_url, dest)
        return {"request_id": sub.get("request_id"), "media_url": direct_url}

    status_url = sub.get("status_url")
    response_url = sub.get("response_url")
    cancel_url = sub.get("cancel_url")
    if not status_url or not response_url:
        raise CloudApiError(f"fal.ai kuyruk yanıtı eksik: {sub}")

    t0 = time.time()
    while True:
        if should_stop and should_stop():
            if cancel_url:
                try:
                    _http_json(http_fn, "PUT", cancel_url, headers=headers, timeout=10.0)
                except Exception:
                    pass
            raise CloudApiError("kullanıcı iptal etti")
        if time.time() - t0 > timeout_s:
            raise CloudApiError("fal.ai zaman aşımına uğradı")

        st_p, poll = _http_json(http_fn, "GET", status_url, headers=headers, timeout=30.0)
        if st_p not in (200, 202):
            raise CloudApiError(f"fal.ai durum sorgusu hatası ({st_p})")
        state = str(poll.get("status") or "").upper()
        if state == "COMPLETED":
            break
        if state in ("FAILED", "ERROR", "CANCELLED"):
            raise CloudApiError(f"fal.ai üretim hatası: {poll.get('error') or state}")
        pos = poll.get("queue_position")
        say(f"fal.ai durumu: {state}" + (f" (sıra #{pos})" if pos is not None else ""))
        time.sleep(poll_s)

    st_r, res_body = _http_json(http_fn, "GET", response_url, headers=headers, timeout=60.0)
    if st_r != 200:
        raise CloudApiError(f"fal.ai sonuç indirilemedi ({st_r})")
    media_url = _extract_fal_media_url(res_body, kind)
    if not media_url:
        raise CloudApiError(f"fal.ai yanıtında çıktı URL'si bulunamadı: {list(res_body.keys())}")
    say("fal.ai çıktısı indiriliyor…")
    _download_binary(http_fn, media_url, dest)
    return {"request_id": sub.get("request_id"), "media_url": media_url}


def _run_gemini_veo(
    http_fn: Callable,
    key: str,
    api_model: str,
    prompt: str,
    *,
    aspect_ratio: str,
    duration_s: int,
    first_image: Optional[Path],
    dest: Path,
    say: Callable[[str], None],
    should_stop: Optional[Callable[[], bool]] = None,
    poll_s: float = 4.0,
    timeout_s: float = 900.0,
) -> dict[str, Any]:
    headers = {"x-goog-api-key": key}
    instance: dict[str, Any] = {"prompt": prompt}
    if first_image and first_image.is_file():
        mime, b64 = _image_to_base64(first_image)
        instance["image"] = {"bytesBase64Encoded": b64, "mimeType": mime}

    # Veo 3.1 API 16:9 ve 9:16 destekler (4:5/1:1 en yakın dikey/yatay orana oturur)
    veo_aspect = "9:16" if aspect_ratio in ("9:16", "4:5", "3:4") else "16:9"
    dur = min((4, 6, 8), key=lambda d: abs(d - duration_s))
    payload = {
        "instances": [instance],
        "parameters": {
            "sampleCount": 1,
            "aspectRatio": veo_aspect,
            "durationSeconds": dur,
        },
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{api_model}:predictLongRunning"
    say(f"Google Veo ({api_model}) başlatılıyor ({veo_aspect}, {dur}s)…")
    st, sub = _http_json(http_fn, "POST", url, headers=headers, json_body=payload, timeout=60.0)
    if st not in (200, 201, 202):
        err = (sub.get("error") or {}).get("message") if isinstance(sub.get("error"), dict) else sub.get("raw")
        raise CloudApiError(f"Google Veo reddetti ({st}): {err or st}")

    op_name = sub.get("name")
    if not op_name:
        raise CloudApiError("Google Veo işlem kimliği (name) döndürmedi")

    poll_url = f"https://generativelanguage.googleapis.com/v1beta/{op_name.lstrip('/')}"
    t0 = time.time()
    while True:
        if should_stop and should_stop():
            raise CloudApiError("kullanıcı iptal etti")
        if time.time() - t0 > timeout_s:
            raise CloudApiError("Google Veo zaman aşımına uğradı")
        st_p, poll = _http_json(http_fn, "GET", poll_url, headers=headers, timeout=30.0)
        if st_p != 200:
            raise CloudApiError(f"Google Veo durum hatası ({st_p})")
        if poll.get("done"):
            if poll.get("error"):
                raise CloudApiError(f"Google Veo hatası: {poll['error']}")
            break
        say("Google Veo işleniyor…")
        time.sleep(poll_s)

    resp = poll.get("response") or {}
    # İki olası Google yanıt şeması: generateVideoResponse.generatedSamples veya doğrudan generatedSamples
    gvr = resp.get("generateVideoResponse") or resp
    samples = gvr.get("generatedSamples") or resp.get("videos") or []
    uri = None
    if samples and isinstance(samples[0], dict):
        vid = samples[0].get("video") or samples[0]
        if isinstance(vid, dict):
            uri = vid.get("uri")
    if not uri:
        raise CloudApiError("Google Veo tamamlandı ancak video URI bulunamadı")
    say("Google Veo videosu indiriliyor…")
    _download_binary(http_fn, str(uri), dest, headers=headers)
    return {"operation": op_name, "media_url": str(uri)}


def _run_gemini_nano_banana(
    http_fn: Callable,
    key: str,
    api_model: str,
    prompt: str,
    *,
    ref_images: list[Path],
    dest: Path,
    say: Callable[[str], None],
) -> dict[str, Any]:
    headers = {"x-goog-api-key": key}
    parts: list[dict[str, Any]] = []
    for p in ref_images[:4]:
        if p.is_file():
            mime, b64 = _image_to_base64(p)
            parts.append({"inlineData": {"mimeType": mime, "data": b64}})
    parts.append({"text": prompt})
    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]},
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{api_model}:generateContent"
    say(f"Google Gemini ({api_model}) görsel üretiyor…")
    st, body = _http_json(http_fn, "POST", url, headers=headers, json_body=payload, timeout=120.0)
    if st == 404 and api_model != "gemini-3.1-flash-image":
        api_model = "gemini-3.1-flash-image"
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{api_model}:generateContent"
        st, body = _http_json(http_fn, "POST", url, headers=headers, json_body=payload, timeout=120.0)
    if st != 200:
        err = (body.get("error") or {}).get("message") if isinstance(body.get("error"), dict) else body.get("raw")
        raise CloudApiError(f"Nano Banana hatası ({st}): {err or st}")

    img_bytes: Optional[bytes] = None
    for cand in body.get("candidates") or []:
        for part in ((cand.get("content") or {}).get("parts") or []):
            inl = part.get("inlineData") or part.get("inline_data")
            if isinstance(inl, dict) and inl.get("data"):
                img_bytes = base64.b64decode(inl["data"])
                break
        if img_bytes:
            break
    if not img_bytes:
        raise CloudApiError("Nano Banana yanıtında görsel verisi bulunamadı (prompt güvenlik filtresine takılmış olabilir)")

    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".cloud_tmp.png")
    with Image.open(io.BytesIO(img_bytes)) as im:
        im.convert("RGB").save(tmp, format="PNG")
    os.replace(tmp, dest)
    return {"model": api_model, "bytes": dest.stat().st_size}


def _run_openai_sora(
    http_fn: Callable,
    key: str,
    api_model: str,
    prompt: str,
    *,
    width: int,
    height: int,
    duration_s: int,
    dest: Path,
    first_image: Optional[Path] = None,
    say: Callable[[str], None],
    should_stop: Optional[Callable[[], bool]] = None,
    poll_s: float = 4.0,
    timeout_s: float = 900.0,
) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {key}"}
    dur = min((4, 8, 12), key=lambda d: abs(d - duration_s))
    size = _sora_size_str(width, height)
    payload: dict[str, Any] = {
        "model": api_model,
        "prompt": prompt,
        "seconds": str(dur),
        "size": size,
    }
    if first_image and first_image.is_file():
        payload["input_reference"] = _image_data_uri(first_image)
    say(f"OpenAI Sora 2 başlatılıyor ({size}, {dur}s)…")
    st, sub = _http_json(http_fn, "POST", "https://api.openai.com/v1/videos", headers=headers, json_body=payload, timeout=60.0)
    if st not in (200, 201, 202):
        err = (sub.get("error") or {}).get("message") if isinstance(sub.get("error"), dict) else sub.get("raw")
        raise CloudApiError(f"OpenAI Sora 2 reddetti ({st}): {err or st}")

    vid_id = sub.get("id")
    if not vid_id:
        raise CloudApiError("OpenAI Sora 2 video kimliği (id) döndürmedi")

    status_url = f"https://api.openai.com/v1/videos/{vid_id}"
    t0 = time.time()
    while True:
        if should_stop and should_stop():
            raise CloudApiError("kullanıcı iptal etti")
        if time.time() - t0 > timeout_s:
            raise CloudApiError("OpenAI Sora 2 zaman aşımına uğradı")
        st_p, poll = _http_json(http_fn, "GET", status_url, headers=headers, timeout=30.0)
        if st_p != 200:
            raise CloudApiError(f"OpenAI Sora 2 durum hatası ({st_p})")
        state = str(poll.get("status") or "").lower()
        if state == "completed":
            break
        if state in ("failed", "cancelled"):
            raise CloudApiError(f"OpenAI Sora 2 hatası: {poll.get('error') or state}")
        prog = poll.get("progress")
        say(f"OpenAI Sora 2: {state}" + (f" ({prog}%)" if prog is not None else ""))
        time.sleep(poll_s)

    content_url = f"https://api.openai.com/v1/videos/{vid_id}/content"
    say("OpenAI Sora 2 videosu indiriliyor…")
    _download_binary(http_fn, content_url, dest, headers={**headers, "Accept": "video/mp4"})
    return {"video_id": vid_id, "media_url": content_url}


# ── Hibrit Proje Çalıştırıcısı (JobManager Runner) ────────────────────────────

def run_cloud_job(
    project_dir: str | Path,
    params: dict[str, Any],
    *,
    vault: CloudVault,
    say: Callable[[str], None] = print,
    on_status: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    on_delivered: Optional[Callable[[Path, Path], None]] = None,
    poll_s: float = 3.0,
) -> dict[str, Any]:
    """Seçili shot veya fotoğrafları BYOK Frontier API ile üretip aynı proje hattına teslim eder."""
    pdir = Path(project_dir).resolve()
    ensure_layout(pdir)
    proj = load_project(pdir)

    kind = str(params.get("kind") or "video").strip().lower()
    if kind not in ("video", "photo"):
        raise CloudApiError("Bulut işi türü 'video' veya 'photo' olmalıdır")
    only = list(params.get("only") or [])
    override_engine = str(params.get("engine") or "").strip() or None

    targets = [x for x in (proj.shots if kind == "video" else proj.photos) if (not only or x.id in only)]
    if not targets:
        raise CloudApiError("Bulut API ile üretilecek öğe bulunamadı")

    done: list[str] = []
    failed: list[dict[str, Any]] = []
    est_usd_spent = 0.0
    t_start = time.time()
    out_dir_rel = RENDER_DIR if kind == "video" else photo_mod.OUT_DIR
    out_dir = pdir / out_dir_rel
    out_dir.mkdir(parents=True, exist_ok=True)
    idx = load_index(pdir, out_dir_rel)

    def emit(phase: str, msg: str, active_id: Optional[str] = None, progress: float = 0.0) -> None:
        if on_status:
            item_rows = []
            for t in targets:
                if t.id in done:
                    item_rows.append({"id": t.id, "state": "done", "progress": 1.0})
                elif any(f.get("id") == t.id for f in failed):
                    item_rows.append({"id": t.id, "state": "error", "progress": 0.0})
                elif t.id == active_id:
                    item_rows.append({"id": t.id, "state": "running", "progress": progress})
                else:
                    item_rows.append({"id": t.id, "state": "queued", "progress": 0.0})
            on_status({"phase": phase, "message": msg, "local": True, "jobs": item_rows, "outputs": item_rows})

    for i, item in enumerate(targets, 1):
        if should_stop and should_stop():
            raise CloudApiError("kullanıcı iptal etti")
        eng_id = override_engine or getattr(item, "cloud_engine", None)
        if not eng_id or eng_id not in CLOUD_MODELS:
            failed.append({"id": item.id, "error": f"geçerli bulut motoru yok: {eng_id!r}"})
            continue
        spec = CLOUD_MODELS[eng_id]
        if spec["kind"] != kind:
            failed.append({"id": item.id, "error": f"'{eng_id}' bir {spec['kind']} motorudur"})
            continue

        prov = spec["provider"]
        key, _ = vault.get_key(prov)
        if not key:
            failed.append({"id": item.id, "error": f"'{CLOUD_PROVIDERS[prov]['label']}' API anahtarı bağlı değil"})
            continue

        emit("photo" if kind == "photo" else "generate", f"[{i}/{len(targets)}] {spec['name']} · {item.id}", item.id, 0.35)
        t_item = time.time()
        run_id = f"byok_{uuid.uuid4().hex[:8]}"

        try:
            if kind == "video":
                assert isinstance(item, Shot)
                dest = out_dir / f"{item.id}.mp4"
                first_p = resolve_frame(pdir, item.first, "first") if item.first else None
                last_p = resolve_frame(pdir, item.last, "last") if item.last else None
                aspect = _aspect_ratio_str(proj.width, proj.height)
                fps = int(proj.fps or 24)
                dur_s = max(4, min(12, int(round((item.length or 121) / float(max(1, fps))))))

                if prov == "fal":
                    ep = spec["endpoint_i2v"] if first_p else spec["endpoint_t2v"]
                    fal_payload: dict[str, Any] = {
                        "prompt": item.prompt,
                        "aspect_ratio": aspect,
                        "duration": str(min(spec["durations"], key=lambda d: abs(d - dur_s))),
                    }
                    if first_p:
                        first_uri = _image_data_uri(first_p)
                        fal_payload["image_url"] = first_uri
                        if "/kling-video/v3/" in ep:
                            fal_payload["start_image_url"] = first_uri
                    if last_p:
                        last_uri = _image_data_uri(last_p)
                        fal_payload["tail_image_url"] = last_uri
                        if "/kling-video/v3/" in ep:
                            fal_payload["end_image_url"] = last_uri
                    _run_fal_queue(vault.http_fn, key, ep, fal_payload, "video", dest, say=say, should_stop=should_stop, poll_s=poll_s)
                elif prov == "gemini":
                    _run_gemini_veo(
                        vault.http_fn, key, spec["api_model"], item.prompt,
                        aspect_ratio=aspect, duration_s=dur_s, first_image=first_p, dest=dest,
                        say=say, should_stop=should_stop, poll_s=poll_s,
                    )
                elif prov == "openai":
                    _run_openai_sora(
                        vault.http_fn, key, spec["api_model"], item.prompt,
                        width=proj.width, height=proj.height, duration_s=dur_s,
                        first_image=first_p, dest=dest,
                        say=say, should_stop=should_stop, poll_s=poll_s,
                    )

                sha = _file_sha256(dest)
                secs = round(time.time() - t_item, 1)
                digest = hashlib.sha256(f"{eng_id}:{item.prompt}:{sha[:16]}".encode("utf-8")).hexdigest()[:16]
                idx[item.id] = {
                    "digest": digest, "model": eng_id, "profile": f"byok:{prov}", "byok": True,
                    "cloud_engine": eng_id, "file": dest.name, "sha256": sha, "bytes": dest.stat().st_size,
                    "seconds": secs, "gpu": f"BYOK · {spec['name']}", "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                    "updated_at": time.time(),
                }
                save_index(pdir, idx, out_dir_rel)
                history_mod.record_video_history(
                    pdir, proj, item.id, dest,
                    run_id=run_id, model=eng_id, profile=f"byok:{prov}",
                    digest=digest, sha256=sha, seconds=secs,
                    gpu=f"BYOK · {spec['name']}", label=f"BYOK · {spec['name']}",
                )
            else:
                assert isinstance(item, Photo)
                dest = pdir / photo_target(item)
                refs: list[Path] = []
                if item.layout:
                    refs.append(resolve_frame(pdir, item.layout, "layout"))
                for r in item.refs:
                    refs.append(resolve_frame(pdir, r, "ref"))

                if prov == "gemini":
                    _run_gemini_nano_banana(vault.http_fn, key, spec["api_model"], item.prompt, ref_images=refs, dest=dest, say=say)
                elif prov == "fal":
                    ep = spec["endpoint_i2i"] if refs else spec["endpoint_t2i"]
                    fal_payload = {
                        "prompt": item.prompt,
                        "aspect_ratio": _aspect_ratio_str(proj.width, proj.height),
                    }
                    if refs:
                        fal_payload["image_url"] = _image_data_uri(refs[0])
                        if len(refs) > 1:
                            fal_payload["image_urls"] = [_image_data_uri(r) for r in refs[:4]]
                    _run_fal_queue(vault.http_fn, key, ep, fal_payload, "photo", dest, say=say, should_stop=should_stop, poll_s=poll_s)

                # İnen BYOK fotoğrafını standart PNG'ye normalize et + restore ürün kilidi / Etsy rozetleri uygula!
                sha = _file_sha256(dest)
                secs = round(time.time() - t_item, 1)
                digest = hashlib.sha256(f"{eng_id}:{item.prompt}:{sha[:16]}".encode("utf-8")).hexdigest()[:16]
                idx[item.id] = {
                    "digest": digest, "model": eng_id, "profile": f"byok:{prov}", "byok": True,
                    "cloud_engine": eng_id, "file": dest.name, "sha256": sha, "bytes": dest.stat().st_size,
                    "seconds": secs, "gpu": f"BYOK · {spec['name']}", "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                    "updated_at": time.time(),
                }
                save_index(pdir, idx, out_dir_rel)
                history_mod.record_photo_history(
                    pdir, proj, item.id, dest,
                    run_id=run_id, model=eng_id, profile=f"byok:{prov}",
                    digest=digest, sha256=sha, seconds=secs,
                    gpu=f"BYOK · {spec['name']}", label=f"BYOK · {spec['name']}",
                )

            est_usd_spent += float(spec["est_usd_per_unit"])
            done.append(item.id)
            if on_delivered:
                try:
                    on_delivered(pdir, dest)
                except Exception:  # noqa: BLE001
                    pass
            say(f"indi: {item.id} ({spec['name']}, {secs} sn)")
        except Exception as exc:  # noqa: BLE001
            say(f"HATA ({item.id}): {exc}")
            failed.append({"id": item.id, "error": str(exc)})

    if kind == "photo" and done:
        try:
            photo_mod.finish_photos(pdir, proj, say=say, force=True)
        except Exception as fe:  # noqa: BLE001
            say(f"ürün kilidi / bindirme atlandı: {fe}")

    emit("done" if not failed else "error", "Tamamlandı" if not failed else "Bazı bulut işleri başarısız", None, 1.0)
    return {
        "done": done,
        "failed": failed,
        "skipped": [],
        "cu_spent": 0.0,
        "est_usd_spent": round(est_usd_spent, 2),
        "seconds": round(time.time() - t_start, 1),
    }


def assign_cloud_engine(
    project_dir: str | Path,
    *,
    kind: str,
    target_id: str,
    engine: Optional[str] = None,
) -> dict[str, Any]:
    """Bir shot veya fotoğraf kaydına BYOK Bulut API motoru atar (None/boş = Colab GPU'ya dön, 0 maliyet)."""
    from .project import PROJECT_FILE

    pdir = Path(project_dir).resolve()
    ensure_layout(pdir)
    load_project(pdir)
    if kind not in ("video", "photo"):
        raise ProjectError("kind 'video' veya 'photo' olmalıdır")
    clean_eng = (engine or "").strip() or None
    if clean_eng is not None:
        spec = CLOUD_MODELS.get(clean_eng)
        if spec is None:
            raise ProjectError(f"bilinmeyen bulut motoru: {clean_eng!r}")
        if spec["kind"] != kind:
            raise ProjectError(f"'{clean_eng}' bir {spec['kind']} motorudur; '{kind}' için atanamaz")

    raw = json.loads((pdir / PROJECT_FILE).read_text(encoding="utf-8"))
    key = "shots" if kind == "video" else "photos"
    rows = list(raw.get(key) or [])
    target = next((r for r in rows if isinstance(r, dict) and r.get("id") == target_id), None)
    if target is None:
        raise ProjectError(f"{'shot' if kind == 'video' else 'fotoğraf'} bulunamadı: {target_id!r}")

    if clean_eng:
        target["cloud_engine"] = clean_eng
    else:
        target.pop("cloud_engine", None)
    raw[key] = rows
    Project.model_validate(raw)
    tmp = pdir / (PROJECT_FILE + ".tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(pdir / PROJECT_FILE)
    return {"kind": kind, "target_id": target_id, "cloud_engine": clean_eng}
