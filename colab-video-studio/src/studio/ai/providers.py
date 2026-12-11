"""Coklu saglayicili Yapay Zeka (AI) motoru bagdastiricilari ve OS Anahtarlik (Keychain) kasasi.

Desteklenen saglayicilar:
- gemini : Google Gemini API (Multimodal gorsel QC + hizli/derin prompt muhendisligi)
- claude : Anthropic Messages API (Multimodal + editoryal/yonetmen promptlari)
- openai : OpenAI Chat Completions API (Multimodal GPT-4.1 / GPT-4o)
- ollama : Yerel Ollama sunucusu (yalniz loopback 127.0.0.1 / localhost — ucretsiz yerel)

Guvenlik:
- API anahtarlari ASLA settings.json'a yazilmaz; yalniz isletim sistemi anahtarliginda (keyring)
  veya ortam degiskenlerinde (GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY) tutulur.
- Ollama adresi SSRF korumasi icin yalniz http://127.0.0.1:<port> veya http://localhost:<port> olabilir.
- Hicbir zorunlu harici SDK bagimliligi yoktur (saf Python stdlib urllib + json).
"""
from __future__ import annotations

import base64
import json
import os
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import urlsplit

KEYRING_SERVICE = "colab-video-studio"


class AIError(Exception):
    """Yapay zeka motoru hatasi (HTTP durum kodu tasir)."""

    def __init__(self, message: str, status: int = 400, provider: str = ""):
        super().__init__(message)
        self.status = status
        self.provider = provider


@dataclass(frozen=True)
class ProviderSpec:
    id: str
    label: str
    short: str
    requires_key: bool
    supports_vision: bool
    env_vars: tuple[str, ...]
    default_model: str
    default_vision_model: str
    models: tuple[dict[str, Any], ...]
    key_url: str


PROVIDERS: dict[str, ProviderSpec] = {
    "gemini": ProviderSpec(
        id="gemini",
        label="Google Gemini",
        short="Multimodal görsel QC + hızlı & derin prompt yönetmeni",
        requires_key=True,
        supports_vision=True,
        env_vars=("GEMINI_API_KEY", "GOOGLE_API_KEY"),
        default_model="gemini-2.5-flash",
        default_vision_model="gemini-2.5-pro",
        models=(
            {"id": "gemini-2.5-pro", "label": "Gemini 2.5 Pro", "vision": True, "tier": "pro"},
            {"id": "gemini-2.5-flash", "label": "Gemini 2.5 Flash", "vision": True, "tier": "fast"},
            {"id": "gemini-2.5-flash-lite", "label": "Gemini 2.5 Flash-Lite", "vision": True, "tier": "lite"},
        ),
        key_url="https://aistudio.google.com/apikey",
    ),
    "claude": ProviderSpec(
        id="claude",
        label="Anthropic Claude",
        short="Sinema yönetmenliği, hikâye sürekliliği ve editoryal prompt",
        requires_key=True,
        supports_vision=True,
        env_vars=("ANTHROPIC_API_KEY",),
        default_model="claude-sonnet-4-20250514",
        default_vision_model="claude-sonnet-4-20250514",
        models=(
            {"id": "claude-sonnet-4-20250514", "label": "Claude Sonnet 4", "vision": True, "tier": "pro"},
            {"id": "claude-3-7-sonnet-20250219", "label": "Claude 3.7 Sonnet", "vision": True, "tier": "pro"},
            {"id": "claude-3-5-haiku-20241022", "label": "Claude 3.5 Haiku", "vision": True, "tier": "fast"},
        ),
        key_url="https://console.anthropic.com/settings/keys",
    ),
    "openai": ProviderSpec(
        id="openai",
        label="OpenAI GPT",
        short="Çok yönlü metin, JSON planlama ve görsel analiz",
        requires_key=True,
        supports_vision=True,
        env_vars=("OPENAI_API_KEY",),
        default_model="gpt-4.1",
        default_vision_model="gpt-4o",
        models=(
            {"id": "gpt-4.1", "label": "GPT-4.1", "vision": True, "tier": "pro"},
            {"id": "gpt-4o", "label": "GPT-4o", "vision": True, "tier": "pro"},
            {"id": "gpt-4o-mini", "label": "GPT-4o Mini", "vision": True, "tier": "fast"},
        ),
        key_url="https://platform.openai.com/api-keys",
    ),
    "ollama": ProviderSpec(
        id="ollama",
        label="Yerel Ollama",
        short="Ücretsiz, tamamen çevrimdışı yerel model sunucusu",
        requires_key=False,
        supports_vision=True,
        env_vars=(),
        default_model="qwen2.5:14b",
        default_vision_model="llama3.2-vision",
        models=(
            {"id": "qwen2.5:14b", "label": "Qwen 2.5 14B (Metin)", "vision": False, "tier": "local"},
            {"id": "gemma3:12b", "label": "Gemma 3 12B (Multimodal)", "vision": True, "tier": "local"},
            {"id": "llama3.2-vision", "label": "Llama 3.2 Vision", "vision": True, "tier": "local"},
        ),
        key_url="https://ollama.com/download",
    ),
}


def validate_ollama_url(raw: Optional[str]) -> str:
    """SSRF korumasi: Ollama adresi yalniz loopback olabilir."""
    if not raw or not str(raw).strip():
        return "http://127.0.0.1:11434"
    clean = str(raw).strip().rstrip("/")
    sp = urlsplit(clean)
    if sp.scheme != "http" or sp.hostname not in ("127.0.0.1", "localhost") or sp.path not in ("", "/"):
        raise AIError("Ollama adresi yalnız http://127.0.0.1:<port> veya http://localhost:<port> olabilir", 400, "ollama")
    port = sp.port or 11434
    if not (1 <= port <= 65535):
        raise AIError("Geçersiz Ollama portu", 400, "ollama")
    return f"http://{sp.hostname}:{port}"


def mask_key(key: Optional[str]) -> Optional[str]:
    if not key:
        return None
    k = key.strip()
    if len(k) <= 8:
        return "••••"
    return f"{k[:4]}••••{k[-4:]}"


def _keyring():
    import keyring
    return keyring


class AIKeyStore:
    """OS anahtarligi (Keychain) + ortam degiskeni uzerinden saglayici anahtarlarini guvenle okur/yazar."""

    def __init__(self, store=None):
        self._store = store  # testlerde sahte kasa verilebilir
        self._cache: dict[str, Optional[str]] = {}
        self._loaded: set[str] = set()
        self._lock = threading.Lock()

    def _kr(self):
        return self._store or _keyring()

    @staticmethod
    def _account(provider: str) -> str:
        if provider not in PROVIDERS:
            raise AIError(f"Bilinmeyen AI sağlayıcısı: {provider}", 400, provider)
        return f"ai-key-{provider}"

    def get(self, provider: str) -> tuple[Optional[str], str]:
        """(anahtar, kaynak) dondurur; kaynak: 'keychain' | 'env' | 'local' | 'none'."""
        spec = PROVIDERS.get(provider)
        if not spec:
            raise AIError(f"Bilinmeyen AI sağlayıcısı: {provider}", 400, provider)
        if not spec.requires_key:
            return None, "local"
        with self._lock:
            if provider not in self._loaded:
                try:
                    val = self._kr().get_password(KEYRING_SERVICE, self._account(provider)) or None
                    if not val and provider in ("gemini", "openai"):
                        val = self._kr().get_password(KEYRING_SERVICE, f"byok-{provider}") or None
                    self._cache[provider] = val.strip() if isinstance(val, str) and val.strip() else None
                    self._loaded.add(provider)
                except Exception:  # noqa: BLE001
                    self._cache[provider] = None
            cached = self._cache.get(provider)
        if cached:
            return cached, "keychain"
        for env_name in spec.env_vars:
            v = (os.environ.get(env_name) or "").strip()
            if v:
                return v, "env"
        return None, "none"

    def set(self, provider: str, api_key: str) -> dict[str, Any]:
        spec = PROVIDERS.get(provider)
        if not spec or not spec.requires_key:
            raise AIError(f"'{provider}' sağlayıcısı API anahtarı kullanmaz.", 400, provider)
        cleaned = (api_key or "").strip()
        if len(cleaned) < 12 or any(ch.isspace() for ch in cleaned):
            raise AIError("Geçersiz API anahtarı biçimi (en az 12 karakter, boşluksuz olmalı).", 400, provider)
        try:
            self._kr().set_password(KEYRING_SERVICE, self._account(provider), cleaned)
        except Exception as e:  # noqa: BLE001
            raise AIError(f"Anahtar sistem anahtarlığına kaydedilemedi: {e}", 500, provider) from None
        with self._lock:
            self._cache[provider] = cleaned
            self._loaded.add(provider)
        return {"provider": provider, "configured": True, "source": "keychain", "hint": mask_key(cleaned)}

    def delete(self, provider: str) -> dict[str, Any]:
        acct = self._account(provider)
        try:
            self._kr().delete_password(KEYRING_SERVICE, acct)
        except Exception:  # noqa: BLE001
            pass
        with self._lock:
            self._cache[provider] = None
            self._loaded.add(provider)
        _, source = self.get(provider)
        return {"provider": provider, "configured": source != "none", "source": source, "hint": None}


def default_http_json(
    url: str,
    *,
    method: str = "POST",
    headers: Optional[dict[str, str]] = None,
    payload: Optional[dict[str, Any]] = None,
    timeout: float = 60.0,
) -> tuple[int, dict[str, Any]]:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    req_headers = {"User-Agent": "colab-video-studio/ai", "Accept": "application/json"}
    if data is not None:
        req_headers["Content-Type"] = "application/json"
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", "replace")
            try:
                parsed = json.loads(raw or "{}")
            except ValueError:
                parsed = {"raw": raw}
            return r.status, parsed if isinstance(parsed, dict) else {"data": parsed}
    except urllib.error.HTTPError as e:
        raw = ""
        try:
            raw = e.read().decode("utf-8", "replace")
            parsed = json.loads(raw or "{}")
        except (ValueError, OSError):
            parsed = {"raw": raw}
        return e.code, parsed if isinstance(parsed, dict) else {"raw": raw}
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise AIError(f"AI sunucusuna ulaşılamadı: {e}", 502) from None


def encode_image_b64(path: Path, max_dim: int = 1536) -> tuple[str, str]:
    """Gorseli vision API'leri icin hafifletilmis base64 (mime, b64) olarak kodlar."""
    suffix = path.suffix.lower()
    mime = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
    }.get(suffix)
    if not mime:
        raise AIError(f"Desteklenmeyen görsel biçimi: {path.name}", 400)
    raw = path.read_bytes()
    # Buyuk dosyalari (ornegin 4K sheet) vision token tasarrufu icin Pillow varsa olcekle
    if len(raw) > 1_500_000:
        try:
            import io
            from PIL import Image

            with Image.open(io.BytesIO(raw)) as img:
                img.thumbnail((max_dim, max_dim))
                buf = io.BytesIO()
                if img.mode in ("RGBA", "P"):
                    img = img.convert("RGB")
                img.save(buf, format="JPEG", quality=88)
                raw = buf.getvalue()
                mime = "image/jpeg"
        except Exception:  # noqa: BLE001
            pass
    return mime, base64.b64encode(raw).decode("ascii")


def _extract_error_msg(body: dict[str, Any], status: int, provider: str) -> str:
    err = body.get("error")
    if isinstance(err, dict):
        msg = err.get("message") or err.get("status") or json.dumps(err, ensure_ascii=False)[:240]
    elif isinstance(err, str):
        msg = err
    else:
        msg = str(body.get("message") or body.get("raw") or f"HTTP {status}")[:240]
    return f"{PROVIDERS[provider].label} hatası ({status}): {msg}"


def complete(
    *,
    provider: str,
    model: str,
    system_prompt: str,
    messages: list[dict[str, Any]],
    images: Optional[list[tuple[str, str]]] = None,
    api_key: Optional[str] = None,
    ollama_url: str = "http://127.0.0.1:11434",
    temperature: float = 0.35,
    max_tokens: int = 2048,
    json_mode: bool = False,
    http_call: Callable[..., tuple[int, dict[str, Any]]] = default_http_json,
) -> dict[str, Any]:
    """Saglayicidan bagimsiz tek tip metin/multimodal tamamlama cagrisi."""
    if provider not in PROVIDERS:
        raise AIError(f"Bilinmeyen AI sağlayıcısı: {provider}", 400, provider)
    spec = PROVIDERS[provider]
    if spec.requires_key and not api_key:
        raise AIError(
            f"{spec.label} için API anahtarı tanımlı değil. Ayarlardan veya AI panelinden anahtar ekle.",
            401,
            provider,
        )
    model_id = (model or (spec.default_vision_model if images else spec.default_model)).strip()
    imgs = images or []
    t0 = time.monotonic()

    if provider == "gemini":
        contents = []
        for idx, msg in enumerate(messages):
            role = "model" if msg.get("role") == "assistant" else "user"
            parts: list[dict[str, Any]] = []
            text = str(msg.get("content") or "")
            if text:
                parts.append({"text": text})
            # Gorselleri son kullanici mesajina ekle
            if imgs and role == "user" and idx == len(messages) - 1:
                for mime, b64 in imgs:
                    parts.append({"inline_data": {"mime_type": mime, "data": b64}})
            contents.append({"role": role, "parts": parts})
        gen_cfg: dict[str, Any] = {"temperature": temperature, "maxOutputTokens": max_tokens}
        if json_mode:
            gen_cfg["responseMimeType"] = "application/json"
        payload: dict[str, Any] = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "generationConfig": gen_cfg,
        }
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent"
        status, body = http_call(url, method="POST", headers={"x-goog-api-key": api_key or ""}, payload=payload)
        if status >= 400:
            raise AIError(_extract_error_msg(body, status, provider), status, provider)
        cands = body.get("candidates") or []
        parts_out = ((cands[0].get("content") or {}).get("parts") or []) if cands else []
        text_out = "\n".join(str(p.get("text") or "") for p in parts_out if isinstance(p, dict) and p.get("text")).strip()
        usage_raw = body.get("usageMetadata") or {}
        usage = {
            "input_tokens": int(usage_raw.get("promptTokenCount") or 0),
            "output_tokens": int(usage_raw.get("candidatesTokenCount") or 0),
        }

    elif provider == "claude":
        c_msgs = []
        for idx, msg in enumerate(messages):
            role = "assistant" if msg.get("role") == "assistant" else "user"
            text = str(msg.get("content") or "")
            if imgs and role == "user" and idx == len(messages) - 1:
                blocks: list[dict[str, Any]] = [
                    {"type": "image", "source": {"type": "base64", "media_type": mime, "data": b64}}
                    for mime, b64 in imgs
                ]
                if text:
                    blocks.append({"type": "text", "text": text})
                c_msgs.append({"role": role, "content": blocks})
            else:
                c_msgs.append({"role": role, "content": text})
        payload = {
            "model": model_id,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "system": system_prompt,
            "messages": c_msgs,
        }
        status, body = http_call(
            "https://api.anthropic.com/v1/messages",
            method="POST",
            headers={"x-api-key": api_key or "", "anthropic-version": "2023-06-01"},
            payload=payload,
        )
        if status >= 400:
            raise AIError(_extract_error_msg(body, status, provider), status, provider)
        blocks_out = body.get("content") or []
        text_out = "\n".join(str(b.get("text") or "") for b in blocks_out if isinstance(b, dict) and b.get("type") == "text").strip()
        usage_raw = body.get("usage") or {}
        usage = {
            "input_tokens": int(usage_raw.get("input_tokens") or 0),
            "output_tokens": int(usage_raw.get("output_tokens") or 0),
        }

    elif provider == "openai":
        o_msgs: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
        for idx, msg in enumerate(messages):
            role = "assistant" if msg.get("role") == "assistant" else "user"
            text = str(msg.get("content") or "")
            if imgs and role == "user" and idx == len(messages) - 1:
                content_arr: list[dict[str, Any]] = []
                if text:
                    content_arr.append({"type": "text", "text": text})
                for mime, b64 in imgs:
                    content_arr.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}})
                o_msgs.append({"role": role, "content": content_arr})
            else:
                o_msgs.append({"role": role, "content": text})
        payload = {
            "model": model_id,
            "messages": o_msgs,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        status, body = http_call(
            "https://api.openai.com/v1/chat/completions",
            method="POST",
            headers={"Authorization": f"Bearer {api_key}"},
            payload=payload,
        )
        if status >= 400:
            raise AIError(_extract_error_msg(body, status, provider), status, provider)
        choices = body.get("choices") or []
        text_out = str(((choices[0].get("message") or {}).get("content") or "") if choices else "").strip()
        usage_raw = body.get("usage") or {}
        usage = {
            "input_tokens": int(usage_raw.get("prompt_tokens") or 0),
            "output_tokens": int(usage_raw.get("completion_tokens") or 0),
        }

    else:  # ollama
        base = validate_ollama_url(ollama_url)
        ol_msgs: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
        for idx, msg in enumerate(messages):
            role = "assistant" if msg.get("role") == "assistant" else "user"
            entry: dict[str, Any] = {"role": role, "content": str(msg.get("content") or "")}
            if imgs and role == "user" and idx == len(messages) - 1:
                entry["images"] = [b64 for _, b64 in imgs]
            ol_msgs.append(entry)
        payload = {
            "model": model_id,
            "messages": ol_msgs,
            "stream": False,
            "options": {"temperature": temperature, "num_predict": max_tokens},
        }
        if json_mode:
            payload["format"] = "json"
        status, body = http_call(f"{base}/api/chat", method="POST", payload=payload, timeout=120.0)
        if status >= 400:
            raise AIError(_extract_error_msg(body, status, provider), status, provider)
        text_out = str(((body.get("message") or {}).get("content") or "")).strip()
        usage = {
            "input_tokens": int(body.get("prompt_eval_count") or 0),
            "output_tokens": int(body.get("eval_count") or 0),
        }

    return {
        "text": text_out,
        "provider": provider,
        "model": model_id,
        "latency_ms": int((time.monotonic() - t0) * 1000),
        "usage": usage,
    }


def list_ollama_models(
    ollama_url: str = "http://127.0.0.1:11434",
    http_call: Callable[..., tuple[int, dict[str, Any]]] = default_http_json,
) -> tuple[bool, list[dict[str, Any]], Optional[str]]:
    """Yerel Ollama sunucusunun erisilebilirligini ve yuklu modellerini sorgular."""
    try:
        base = validate_ollama_url(ollama_url)
        status, body = http_call(f"{base}/api/tags", method="GET", timeout=3.0)
        if status != 200:
            return False, [], f"Ollama HTTP {status}"
        raw_models = body.get("models") or []
        out = []
        for m in raw_models:
            name = str(m.get("name") or "").strip()
            if not name:
                continue
            low = name.lower()
            is_vis = any(k in low for k in ("vision", "llava", "gemma3", "qwen2.5vl", "qwen3-vl", "minicpm-v"))
            out.append({"id": name, "label": name, "vision": is_vis, "tier": "local"})
        return True, out, None
    except AIError as e:
        return False, [], str(e)
