"""0 CU Yerel & Açık Kaynak Seslendirme (TTS) Motoru — UGC Avatar ve Reklam Anlatımı İçin.

Öncelik sırası:
  1. `edge-tts` (kuruluysa yüksek kaliteli nöral Türkçe/İngilizce sesler: tr-TR-EmelNeural, en-US-AriaNeural)
  2. macOS yerel `say` + `ffmpeg` (sıfır kurulum, 0 CU, çevrimdışı çalışır; Türkçe Yelda / İngilizce Samantha vb.)
  3. 16 kHz mono WAV çıktı (InfiniteTalk / Wav2Vec2 dudak senkronu için doğrudan standart format)
"""
from __future__ import annotations

import array
import json
import os
import random
import re
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
import wave
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlsplit

from .project import ProjectError, ensure_layout

RECOMMENDED_VOICES: list[dict[str, str]] = [
    {"id": "Yelda", "label": "Yelda (Türkçe · Doğal Kadın)", "lang": "tr", "engine": "macos_say"},
    {"id": "Samantha", "label": "Samantha (English US · Warm)", "lang": "en", "engine": "macos_say"},
    {"id": "Daniel", "label": "Daniel (English UK · Editorial)", "lang": "en", "engine": "macos_say"},
    {"id": "Karen", "label": "Karen (English AU · Crisp)", "lang": "en", "engine": "macos_say"},
    {"id": "Moira", "label": "Moira (English IE · Friendly)", "lang": "en", "engine": "macos_say"},
    {"id": "tr-TR-EmelNeural", "label": "Emel Neural (Türkçe · Edge TTS)", "lang": "tr", "engine": "edge_tts"},
    {"id": "tr-TR-AhmetNeural", "label": "Ahmet Neural (Türkçe · Edge TTS)", "lang": "tr", "engine": "edge_tts"},
    {"id": "en-US-AriaNeural", "label": "Aria Neural (English US · Edge TTS)", "lang": "en", "engine": "edge_tts"},
    {"id": "en-US-GuyNeural", "label": "Guy Neural (English US · Edge TTS)", "lang": "en", "engine": "edge_tts"},
]

_SAFE_ID_RE = re.compile(r"[^A-Za-z0-9_\-]")
DEFAULT_VOICESTUDIO_URL = "http://127.0.0.1:3900"
DEFAULT_BREEZE_TTS_URL = "http://127.0.0.1:7860"
_FAKE_OPENAI_VOICE_ALIASES = frozenset({
    "alloy", "ash", "ballad", "cedar", "coral", "echo", "fable",
    "marin", "nova", "onyx", "sage", "shimmer", "verse",
})
_BREEZE_VOCAL_EVENTS = frozenset({"laugh", "sigh", "cough", "clears throat"})


def _voicestudio_base_url(url: Optional[str] = None) -> str:
    if url:
        return str(url).strip().rstrip("/")
    try:
        from . import settings as settings_mod
        cfg_u = settings_mod.load().get("voicestudio_url")
        if cfg_u:
            return str(cfg_u).strip().rstrip("/")
    except Exception:
        pass
    return DEFAULT_VOICESTUDIO_URL


def _voicestudio_headers(extra: Optional[dict[str, str]] = None) -> dict[str, str]:
    headers = dict(extra or {})
    key = os.environ.get("OMNIVOICE_API_KEY", "").strip()
    if key:
        headers["Authorization"] = f"Bearer {key}"
    return headers


def _extract_voicestudio_http_error(exc: urllib.error.HTTPError) -> str:
    """VoiceStudio OpenAI/FastAPI JSON hata gövdesini okunabilir Türkçe açıklamaya çevirir."""
    raw_body = ""
    try:
        raw_body = exc.read().decode("utf-8", errors="replace").strip()
    except Exception:
        pass
    msg = ""
    code = ""
    if raw_body:
        try:
            parsed = json.loads(raw_body)
            if isinstance(parsed, dict):
                err_obj = parsed.get("error")
                if isinstance(err_obj, dict):
                    msg = str(err_obj.get("message") or "").strip()
                    code = str(err_obj.get("code") or "").strip()
                if not msg:
                    det = parsed.get("detail")
                    if isinstance(det, dict):
                        msg = str(det.get("message") or det.get("detail") or "").strip()
                        code = code or str(det.get("code") or det.get("error") or "").strip()
                    elif isinstance(det, str):
                        msg = det.strip()
        except Exception:
            msg = raw_body[:300]
    lower = f"{code} {msg}".lower()
    if "clone_ref_too_long" in lower:
        return (
            "Seçilen ses profilinin referans kaydı 20 saniyeden uzun (veya transkriptsiz). "
            "VoiceStudio'da referans sesi 3–10 sn aralığına kırpıp transkript ekleyin veya "
            "Model Catalogue'dan bir Whisper (STT) modeli kurup seçin."
        )
    if "asr_model_missing" in lower or "speech-to-text model" in lower:
        return (
            "VoiceStudio'da kurulu Speech-to-Text (Whisper) modeli bulunamadı. "
            "Model Catalogue'dan MLX Whisper veya Faster-Whisper indirip seçin."
        )
    if "ambiguous_voice" in lower:
        return f"Aynı ada sahip birden fazla ses profili var: {msg}"
    if msg:
        return f"HTTP {exc.code}: {msg[:360]}"
    return f"HTTP {exc.code}: {exc.reason}"


_TURKISH_EMOTION_MAP: dict[str, str] = {
    "heyecanlı": "excited, energetic, lively delivery",
    "heyecanli": "excited, energetic, lively delivery",
    "heyecanla": "excited, energetic, lively delivery",
    "coşkulu": "enthusiastic, joyful, vibrant energy",
    "coskulu": "enthusiastic, joyful, vibrant energy",
    "coşkuyla": "enthusiastic, joyful, vibrant energy",
    "enerjik": "energetic, upbeat, dynamic commercial voice",
    "dinamik": "dynamic, punchy, expressive cadence",
    "samimi": "warm, friendly, conversational, approachable tone",
    "sıcak": "warm, heartfelt, comforting tone",
    "sicak": "warm, heartfelt, comforting tone",
    "arkadaşça": "friendly, relaxed, natural conversational style",
    "fısıldayarak": "soft whisper, intimate, close microphone, breathy",
    "fisildayarak": "soft whisper, intimate, close microphone, breathy",
    "fısıltı": "soft whisper, intimate, breathy",
    "fisilti": "soft whisper, intimate, breathy",
    "fısıltıyla": "soft whisper, intimate, breathy",
    "gizemli": "mysterious, hushed, intriguing suspenseful tone",
    "meraklı": "curious, intrigued, engaging questioning tone",
    "merakli": "curious, intrigued, engaging questioning tone",
    "sinematik": "deep, calm, cinematic documentary narrator, resonant",
    "belgesel": "calm, resonant documentary narration, measured pace",
    "epik": "deep, dramatic, epic cinematic narration",
    "dramatik": "dramatic, intense, expressive pauses",
    "ciddi": "serious, composed, authoritative tone",
    "otoriter": "confident, authoritative, trustworthy delivery",
    "güven veren": "warm, confident, trustworthy tone",
    "üzgün": "gentle, emotional, soft melancholic cadence",
    "uzgun": "gentle, emotional, soft melancholic cadence",
    "duygusal": "emotional, heartfelt, tender delivery",
    "hüzünlü": "soft, melancholic, slow emotional tone",
    "şaşkın": "amazed, surprised, expressive rising intonation",
    "saskin": "amazed, surprised, expressive rising intonation",
    "hayretle": "amazed, awe-struck, expressive delivery",
    "mutlu": "happy, bright, cheerful smiling voice",
    "gülümseyerek": "warm smiling voice, bright friendly energy",
    "neşeli": "cheerful, upbeat, joyful voice",
    "neseli": "cheerful, upbeat, joyful voice",
    "kızgın": "firm, intense, sharp emphatic delivery",
    "sert": "firm, direct, strong emphatic tone",
    "yavaş": "slow, calm, measured pace with clear pauses",
    "yavas": "slow, calm, measured pace with clear pauses",
    "sakin": "calm, soothing, relaxed steady pace",
    "hızlı": "slightly faster lively pace",
    "hizli": "slightly faster lively pace",
    "tempolu": "upbeat, brisk, engaging pace",
    "pes": "low resonant pitch",
    "kalın": "deep low pitch",
    "tiz": "higher bright pitch",
    "reklam": "engaging commercial announcer style, clear articulation",
    "vurgulu": "strong expressive emphasis on key words",
}

_NON_CUE_PAREN_RE = re.compile(r"^[\d\s.,:/%+\-×x]+(?:\s*(?:sn|s|dk|cu|khz|hz|db|mb|gb|px|tl|usd))?$", re.IGNORECASE)
_INLINE_CUE_RE = re.compile(r"\(([^()]{2,140})\)")

_TR_CIRCUMFLEX_STEMS: tuple[tuple[str, str, int, str], ...] = (
    # (prefix_lower, tail_pattern, replace_offset_in_match, circumflex_char_lower)
    ("hatıra", r"[a-zçğıöşüâîû]*", 1, "â"),
    ("hikaye", r"[a-zçğıöşüâîû]*", 3, "â"),
    ("mekan", r"[a-zçğıöşüâîû]*", 3, "â"),
    ("kağıt", r"[a-zçğıöşüâîû]*", 1, "â"),
    ("kağıd", r"[a-zçğıöşüâîû]*", 1, "â"),
    ("rüzgar", r"[a-zçğıöşüâîû]*", 4, "â"),
    ("kamil", r"[a-zçğıöşüâîû]*", 1, "â"),
    ("lazım", r"[a-zçğıöşüâîû]*", 1, "â"),
    ("mahkum", r"[a-zçğıöşüâîû]*", 4, "û"),
    ("sükun", r"[a-zçğıöşüâîû]*", 3, "û"),
    ("dükkan", r"[a-zçğıöşüâîû]*", 4, "â"),
    ("yadigar", r"[a-zçğıöşüâîû]*", 5, "â"),
)

_CIRCUMFLEX_PAIR = {"a": "â", "A": "Â", "u": "û", "U": "Û", "i": "î", "I": "Î"}
_TR_CIRCUMFLEX_RULES: list[tuple[re.Pattern[str], int]] = [
    (
        re.compile(rf"(?<![0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû]){stem}{tail}(?![0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû])", re.IGNORECASE),
        pos,
    )
    for stem, tail, pos, _ in _TR_CIRCUMFLEX_STEMS
]


def normalize_turkish_tts_text(text: str) -> str:
    """Türkçe TTS telaffuzunu düzeltir (şapkalı uzun ünlüler: hatıra -> hâtıra vb.).

    Yalnızca anlam karışıklığı yaratmayan yerleşik kökleri büyük/küçük harfi koruyarak günceller;
    'hala', 'kar', 'adet', 'yar' gibi bağlama bağlı sözcüklere dokunmaz.
    """
    raw = str(text or "")
    if not raw.strip():
        return raw

    def _apply_rules(chunk: str) -> str:
        out = chunk
        for pat, pos in _TR_CIRCUMFLEX_RULES:
            def _repl(m: re.Match[str], p: int = pos) -> str:
                word = m.group(0)
                if len(word) <= p:
                    return word
                ch = word[p]
                rep = _CIRCUMFLEX_PAIR.get(ch)
                if not rep:
                    return word
                return word[:p] + rep + word[p + 1:]

            out = pat.sub(_repl, out)
        return out

    # Parantez içi (sigh) vb. direktiflere dokunmadan yalnızca konuşulan metni normalize et
    pieces: list[str] = []
    last_end = 0
    for m in _INLINE_CUE_RE.finditer(raw):
        if m.start() > last_end:
            pieces.append(_apply_rules(raw[last_end:m.start()]))
        pieces.append(m.group(0))
        last_end = m.end()
    if last_end < len(raw):
        pieces.append(_apply_rules(raw[last_end:]))
    return "".join(pieces)


_BREEZE_HATIRA_RE = re.compile(
    r"(?<![0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû])[hH][aâAÂ][tT][ıI][rR][aA][a-zçğıöşüâîû]*(?![0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû])"
)


def _breeze_phonetic_tr(text: str) -> str:
    """Breeze-TTS-2 şapkalı â yerine 'aa' ile uzun telaffuz verdiği kelimeleri yalnızca TTS girişi için uyarlar."""
    def _repl(m: re.Match[str]) -> str:
        w = m.group(0)
        if w[1] in ("Â", "A"):
            rep = "AA" if w.isupper() else "aa"
        else:
            rep = "aa"
        return w[0] + rep + w[2:]

    return _BREEZE_HATIRA_RE.sub(_repl, text)


def translate_emotion_cue(raw: Optional[str]) -> Optional[str]:
    """Türkçe sahne/duygu direktiflerini VoxCPM2'nin anladığı akustik İngilizce tarife çevirir."""
    if not raw or not str(raw).strip():
        return None
    parts = [p.strip() for p in re.split(r"[,;/+]+", str(raw)) if p.strip()]
    out: list[str] = []
    seen: set[str] = set()
    for part in parts:
        key = part.lower().strip()
        mapped = _TURKISH_EMOTION_MAP.get(key)
        if not mapped:
            # Çok kelimeli Türkçe ifade içinde bilinen anahtar kelimeleri çevir
            words = key.split()
            if len(words) > 1 and any(w in _TURKISH_EMOTION_MAP for w in words):
                sub = [_TURKISH_EMOTION_MAP.get(w, w) for w in words]
                mapped = ", ".join(sub)
            else:
                mapped = part
        if mapped.lower() not in seen:
            seen.add(mapped.lower())
            out.append(mapped)
    return ", ".join(out) or None


def _has_real_voice_profile(voice: Optional[str]) -> bool:
    """Seçilen sesin sahte OpenAI takma adı veya varsayılan değil, gerçek bir profil olup olmadığını kontrol eder."""
    v = str(voice or "").strip().lower()
    if not v or v in ("default", "design", "auto"):
        return False
    return v not in _FAKE_OPENAI_VOICE_ALIASES


def _strip_inline_cues(
    raw_text: str,
    default_instruct: Optional[str] = None,
    *,
    preserve_vocal_events: bool = False,
    translate_tr: bool = False,
) -> tuple[Optional[str], str]:
    """Parantez içi sahne/duygu direktiflerini seslendirilecek metinden çıkarır ve instruct alanına taşır."""
    raw = (raw_text or "").strip()
    if not raw:
        return (translate_emotion_cue(default_instruct) if translate_tr else (str(default_instruct).strip() or None), "")
    cues: list[str] = []
    if default_instruct and str(default_instruct).strip():
        cues.append(str(default_instruct).strip())

    def _repl(m: re.Match[str]) -> str:
        inner = m.group(1).strip()
        if _NON_CUE_PAREN_RE.match(inner):
            return m.group(0)
        if preserve_vocal_events and inner.lower() in _BREEZE_VOCAL_EVENTS:
            return f"({inner.lower()})"
        cues.append(inner)
        return " "

    cleaned = " ".join(_INLINE_CUE_RE.sub(_repl, raw).split()).strip()
    combined = ", ".join(dict.fromkeys(c for c in cues if c)) or None
    if translate_tr and combined:
        combined = translate_emotion_cue(combined)
    return (combined, cleaned)


def parse_breeze_segments(text: str, default_instruction: Optional[str] = None) -> list[tuple[Optional[str], str]]:
    """Breeze-TTS-2 için parantez içi duygu direktiflerini bölerken yerel vokal efektleri ((sigh), (laugh)...) metinde korur."""
    raw = (text or "").strip()
    if not raw:
        return []
    base_ins = str(default_instruction).strip() if default_instruction and str(default_instruction).strip() else None
    matches = [
        m for m in _INLINE_CUE_RE.finditer(raw)
        if not _NON_CUE_PAREN_RE.match(m.group(1).strip())
        and m.group(1).strip().lower() not in _BREEZE_VOCAL_EVENTS
    ]
    if not matches:
        clean = " ".join(raw.split()).strip()
        return [(base_ins, clean)] if clean else []

    segments: list[tuple[Optional[str], str]] = []
    prefix = " ".join(raw[: matches[0].start()].split()).strip()
    if prefix:
        segments.append((base_ins, prefix))
    for idx, m in enumerate(matches):
        cue_raw = m.group(1).strip()
        seg_start = m.end()
        seg_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(raw)
        spoken = " ".join(raw[seg_start:seg_end].split()).strip()
        if not spoken:
            continue
        combined = f"{base_ins}. {cue_raw}" if base_ins else cue_raw
        segments.append((combined, spoken))
    if not segments:
        clean = " ".join(raw.split()).strip()
        return [(base_ins, clean)] if clean else []
    return segments


def parse_directed_segments(text: str, default_instruct: Optional[str] = None) -> list[tuple[Optional[str], str]]:
    """Parantez içi duygu yönlendirmelerini `(heyecanlı) ... (fısıldayarak) ...` segmentlere böler."""
    raw = (text or "").strip()
    if not raw:
        return []
    matches = [m for m in _INLINE_CUE_RE.finditer(raw) if not _NON_CUE_PAREN_RE.match(m.group(1).strip())]
    if not matches:
        clean = " ".join(raw.split()).strip()
        return [(translate_emotion_cue(default_instruct), clean)] if clean else []

    segments: list[tuple[Optional[str], str]] = []
    # İlk parantezden önce normal metin varsa varsayılan yönlendirmeyle ekle
    prefix = " ".join(raw[: matches[0].start()].split()).strip()
    if prefix:
        segments.append((translate_emotion_cue(default_instruct), prefix))

    for idx, m in enumerate(matches):
        cue_raw = m.group(1).strip()
        seg_start = m.end()
        seg_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(raw)
        spoken = " ".join(raw[seg_start:seg_end].split()).strip()
        if not spoken:
            continue
        combined_cue = f"{default_instruct}, {cue_raw}" if default_instruct and default_instruct.strip() else cue_raw
        segments.append((translate_emotion_cue(combined_cue), spoken))

    if not segments:
        clean = " ".join(raw.split()).strip()
        return [(translate_emotion_cue(default_instruct), clean)] if clean else []
    return segments


def _pcm_speech_stats(pcm_bytes: bytes, *, sample_rate: int = 24000) -> tuple[float, float, int, int]:
    """PCM s16le mono veriden (total_s, active_s, max_abs, ptp) döndürür."""
    n_samples = len(pcm_bytes) // 2
    if n_samples <= 0 or sample_rate <= 0:
        return (0.0, 0.0, 0, 0)
    samples = array.array("h")
    samples.frombytes(pcm_bytes[: n_samples * 2])
    if sys.byteorder == "big":
        samples.byteswap()
    min_v = min(samples)
    max_v = max(samples)
    ptp = max_v - min_v
    max_abs = max(abs(min_v), abs(max_v))
    total_s = n_samples / float(sample_rate)
    if ptp < 64:
        return (total_s, total_s, max_abs, ptp)
    thr = max(180, int(max_abs * 0.02))
    first_idx = next((i for i, v in enumerate(samples) if abs(v) >= thr), None)
    if first_idx is None:
        return (total_s, 0.0, max_abs, ptp)
    last_idx = n_samples - 1 - next(i for i, v in enumerate(reversed(samples)) if abs(v) >= thr)
    active_s = max(0.0, (last_idx - first_idx + 1) / float(sample_rate))
    return (total_s, active_s, max_abs, ptp)


def _is_breeze_truncated(pcm_bytes: bytes, sample_rate: int, spoken_text: str) -> bool:
    """Breeze-TTS-2 çıktısında erken EOS / boş ses kesintisi olup olmadığını denetler."""
    total_s, active_s, max_abs, ptp = _pcm_speech_stats(pcm_bytes, sample_rate=sample_rate)
    if max_abs < 64:
        return True
    if ptp < 64:
        return False
    words = [w for w in re.findall(r"[0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû]+", spoken_text or "") if w]
    if len(words) >= 3 and active_s < max(0.65, len(words) * 0.24):
        return True
    return False


def _ensure_wav_padding(wav_path: Path, *, lead_s: float = 0.08, tail_s: float = 0.14) -> None:
    """Konuşma dalgası 0. ms veya sona yapışıksa baş/son kırpmayı önlemek için güvenli dijital sessizlik ekler."""
    with wave.open(str(wav_path), "rb") as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        raw = wf.readframes(wf.getnframes())
    if ch != 1 or sw != 2 or sr <= 0 or not raw:
        return
    samples = array.array("h")
    samples.frombytes(raw)
    if sys.byteorder == "big":
        samples.byteswap()
    n = len(samples)
    if n == 0:
        return
    min_v = min(samples)
    max_v = max(samples)
    ptp = max_v - min_v
    if ptp < 200:
        return
    max_abs = max(abs(min_v), abs(max_v))
    thr = max(180, int(max_abs * 0.015))
    first_idx = next((i for i, v in enumerate(samples) if abs(v) >= thr), None)
    if first_idx is None:
        return
    last_idx = n - 1 - next(i for i, v in enumerate(reversed(samples)) if abs(v) >= thr)
    lead_cur_s = first_idx / float(sr)
    tail_cur_s = (n - 1 - last_idx) / float(sr)
    add_lead = max(0, int(round((lead_s - lead_cur_s) * sr))) if lead_cur_s < 0.04 else 0
    add_tail = max(0, int(round((tail_s - tail_cur_s) * sr))) if tail_cur_s < 0.06 else 0
    if add_lead == 0 and add_tail == 0:
        return
    padded = (b"\x00\x00" * add_lead) + raw + (b"\x00\x00" * add_tail)
    tmp = wav_path.with_suffix(".pad.wav")
    with wave.open(str(tmp), "wb") as out_wf:
        out_wf.setnchannels(1)
        out_wf.setsampwidth(2)
        out_wf.setframerate(sr)
        out_wf.writeframes(padded)
    tmp.replace(wav_path)


def _concat_mono_wavs(wav_paths: list[Path], dest: Path, *, sample_rate: int, pause_s: float = 0.16) -> None:
    """Aynı sample_rate mono 16-bit PCM WAV parçalarını kısa doğal durakla birleştirir."""
    silence_frames = b"\x00\x00" * max(0, int(round(sample_rate * pause_s)))
    with wave.open(str(dest), "wb") as out_wf:
        out_wf.setnchannels(1)
        out_wf.setsampwidth(2)
        out_wf.setframerate(sample_rate)
        for i, wp in enumerate(wav_paths):
            with wave.open(str(wp), "rb") as in_wf:
                out_wf.writeframes(in_wf.readframes(in_wf.getnframes()))
            if i + 1 < len(wav_paths) and silence_frames:
                out_wf.writeframes(silence_frames)


def _voicestudio_get_json(base: str, path: str, *, timeout: float = 1.2) -> Any:
    req = urllib.request.Request(f"{base}{path}", headers=_voicestudio_headers(), method="GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8") or "{}")


_TTS_MODEL_LABELS: dict[str, tuple[str, bool, int]] = {
    "omnivoice": ("OmniVoice (600+ dil · Hızlı)", False, 24000),
    "voxcpm2": ("VoxCPM2 (48 kHz · Duygu Kontrollü)", True, 48000),
    "moss-tts-nano": ("MOSS-TTS-Nano (48 kHz · Hafif)", True, 48000),
}


def voicestudio_status(url: Optional[str] = None, *, timeout: float = 1.5) -> dict[str, Any]:
    """Yerel VoiceStudio OpenAI uyumlu sunucusunu yoklar (0 CU)."""
    base = _voicestudio_base_url(url)
    try:
        raw = _voicestudio_get_json(base, "/v1/audio/voices", timeout=timeout)
    except urllib.error.HTTPError as exc:
        detail = _extract_voicestudio_http_error(exc)
        return {
            "running": False, "url": base,
            "reason": f"VoiceStudio hata döndürdü ({detail})",
            "voices": [], "active_tts": None, "active_asr": None, "asr_installed": False, "device": None,
            "tts_models": [],
        }
    except (urllib.error.URLError, OSError, ValueError) as exc:
        return {
            "running": False, "url": base,
            "reason": f"VoiceStudio kapalı ({exc})",
            "voices": [], "active_tts": None, "active_asr": None, "asr_installed": False, "device": None,
            "tts_models": [],
        }
    rows = raw.get("voices") if isinstance(raw, dict) else []
    profiles: list[dict[str, str]] = []
    presets: list[dict[str, str]] = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        vid = str(row.get("voice_id") or row.get("id") or "").strip()
        if not vid:
            continue
        vname = str(row.get("name") or vid).strip()
        vtype = str(row.get("type") or "").strip().lower()
        is_profile = vtype == "profile"
        # VoiceStudio OpenAI uyumlu takma adlari (alloy, ash, nova...) arka planda ref_audio=None doner
        # ve her istekte rastgele baska bir hoparlor uretir; gercek profil degilse gizle.
        if not is_profile and (vid.lower() in _FAKE_OPENAI_VOICE_ALIASES or vname.lower() in _FAKE_OPENAI_VOICE_ALIASES):
            continue
        lang_raw = str(row.get("language") or row.get("lang") or "tr").lower()
        vlang = "tr" if "tr" in lang_raw else ("en" if "en" in lang_raw else "tr")
        entry = {
            "id": vid,
            "label": f"{vname} (VoiceStudio · Profil)" if is_profile else f"{vname} (VoiceStudio)",
            "lang": vlang,
            "engine": "voicestudio",
            "kind": "profile" if is_profile else "preset",
        }
        if is_profile:
            profiles.append(entry)
        else:
            presets.append(entry)
    voices = profiles + presets

    active_tts: Optional[str] = None
    active_asr: Optional[str] = None
    asr_installed = False
    device: Optional[str] = None
    tts_models: list[dict[str, Any]] = []
    installed_repos: set[str] = set()
    try:
        health = _voicestudio_get_json(base, "/health", timeout=0.8)
        if isinstance(health, dict):
            device = str(health.get("device") or "") or None
    except Exception:
        pass
    try:
        mods = _voicestudio_get_json(base, "/models", timeout=0.8)
        if isinstance(mods, dict):
            for m in mods.get("models") or []:
                if not isinstance(m, dict):
                    continue
                if bool(m.get("installed")):
                    installed_repos.add(str(m.get("repo_id") or ""))
                    if str(m.get("role") or "").upper() == "ASR":
                        asr_installed = True
    except Exception:
        pass
    try:
        eng = _voicestudio_get_json(base, "/engines/tts", timeout=0.8)
        if isinstance(eng, dict):
            active_tts = str(eng.get("active") or "") or None
            for b in eng.get("backends") or []:
                if not isinstance(b, dict):
                    continue
                bid = str(b.get("id") or "").strip()
                if bid not in _TTS_MODEL_LABELS and bid != active_tts:
                    continue
                avail = bool(b.get("available"))
                # VoxCPM2: hem sidecar available hem openbmb/VoxCPM2 ağırlıkları inmiş olmalı
                weights_ok = True
                if bid == "voxcpm2" and installed_repos and "openbmb/VoxCPM2" not in installed_repos:
                    weights_ok = False
                if not (avail and weights_ok):
                    continue
                lbl, freeform, sr = _TTS_MODEL_LABELS.get(
                    bid,
                    (str(b.get("display_name") or bid), str(b.get("instruct_vocabulary") or "") == "freeform", int(b.get("output_sample_rate") or 24000)),
                )
                tts_models.append({
                    "id": bid,
                    "label": lbl,
                    "available": True,
                    "supports_cloning": bool(b.get("supports_cloning", True)),
                    "supports_freeform_instruct": freeform,
                    "sample_rate": sr,
                })
    except Exception:
        pass
    if not tts_models:
        tts_models = [{
            "id": active_tts or "omnivoice",
            "label": _TTS_MODEL_LABELS.get(active_tts or "omnivoice", ("OmniVoice (600+ dil · Hızlı)", False, 24000))[0],
            "available": True,
            "supports_cloning": True,
            "supports_freeform_instruct": (active_tts == "voxcpm2"),
            "sample_rate": 48000 if active_tts == "voxcpm2" else 24000,
        }]
    try:
        asr = _voicestudio_get_json(base, "/engines/asr", timeout=0.8)
        if isinstance(asr, dict):
            active_asr = str(asr.get("active") or "") or None
    except Exception:
        pass

    return {
        "running": True,
        "url": base,
        "reason": None,
        "voices": voices,
        "active_tts": active_tts,
        "active_asr": active_asr,
        "asr_installed": asr_installed,
        "device": device,
        "tts_models": tts_models,
    }


def breeze_install_dir() -> Path:
    """Yerel Breeze-TTS-2 (TR+EN+ZH) kurulum dizini."""
    env_dir = os.environ.get("STUDIO_BREEZE_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser()
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "ColabVideoStudio" / "breeze-tts-tr"
    return Path.home() / ".local" / "share" / "ColabVideoStudio" / "breeze-tts-tr"


def _breeze_python() -> Path:
    base = breeze_install_dir()
    if sys.platform == "win32":
        return base / ".venv" / "Scripts" / "python.exe"
    return base / ".venv" / "bin" / "python"


def _breeze_model_dir() -> Path:
    return breeze_install_dir() / "model"


def _breeze_pid_file() -> Path:
    return breeze_install_dir() / "server.pid"


def _breeze_log_file() -> Path:
    return breeze_install_dir() / "server.log"


def breeze_installed() -> bool:
    """Breeze-TTS-2 venv'i ve tüm safetensors ağırlık dosyaları eksiksiz kurulu mu?"""
    py = _breeze_python()
    mdir = _breeze_model_dir()
    if not py.is_file() or not (mdir / "breeze_infer" / "api.py").is_file() or not (mdir / "config.json").is_file():
        return False
    idx_file = mdir / "model.safetensors.index.json"
    if idx_file.is_file():
        try:
            idx = json.loads(idx_file.read_text(encoding="utf-8"))
            shards = set((idx.get("weight_map") or {}).values())
            if shards and all((mdir / shard).is_file() and (mdir / shard).stat().st_size > 1_000_000 for shard in shards):
                return True
            return False
        except Exception:
            return False
    single = mdir / "model.safetensors"
    return single.is_file() and single.stat().st_size > 1_000_000


def _breeze_base_url(url: Optional[str] = None) -> str:
    if url:
        return str(url).strip().rstrip("/")
    try:
        from . import settings as settings_mod
        cfg_u = settings_mod.load().get("breeze_tts_url")
        if cfg_u:
            return str(cfg_u).strip().rstrip("/")
    except Exception:
        pass
    return DEFAULT_BREEZE_TTS_URL


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _read_breeze_pid() -> Optional[int]:
    pf = _breeze_pid_file()
    if not pf.is_file():
        return None
    try:
        pid = int(pf.read_text(encoding="utf-8").strip())
        if _pid_alive(pid):
            return pid
    except Exception:
        pass
    try:
        pf.unlink(missing_ok=True)
    except Exception:
        pass
    return None


def list_local_clone_profiles() -> list[dict[str, Any]]:
    """VoiceStudio / OmniVoice veritabanından yerel klonlanmış ses profillerini salt-okunur okur."""
    env_dir = os.environ.get("STUDIO_OMNIVOICE_DIR", "").strip()
    if env_dir:
        ov_dir = Path(env_dir).expanduser()
    elif sys.platform == "darwin":
        ov_dir = Path.home() / "Library" / "Application Support" / "OmniVoice"
    else:
        ov_dir = Path.home() / ".local" / "share" / "OmniVoice"
    db_path = ov_dir / "omnivoice.db"
    if not db_path.is_file():
        return []
    voices_dir = ov_dir / "voices"
    out: list[dict[str, Any]] = []
    try:
        con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        try:
            rows = con.execute(
                "SELECT id, name, ref_audio_path, ref_text, language, is_demo "
                "FROM voice_profiles ORDER BY is_demo ASC, created_at DESC"
            ).fetchall()
        finally:
            con.close()
    except Exception:
        return []

    for pid, name, ref_audio, ref_text, lang_raw, is_demo in rows:
        pid_s = str(pid or "").strip()
        name_s = str(name or pid_s).strip()
        if not pid_s or not ref_audio:
            continue
        raw_p = Path(str(ref_audio))
        audio_p = raw_p if raw_p.is_file() else (voices_dir / raw_p.name)
        if not audio_p.is_file():
            continue
        rt = str(ref_text or "").strip()
        lr = str(lang_raw or "tr").lower()
        vlang = "en" if "en" in lr else "tr"
        out.append({
            "id": pid_s,
            "name": name_s,
            "audio_path": str(audio_p),
            "ref_text": rt,
            "has_ref_text": bool(rt),
            "lang": vlang,
            "is_demo": bool(is_demo),
        })
    # Transkripti olan profiller her zaman once gelsin
    out.sort(key=lambda x: (0 if x["has_ref_text"] else 1, 1 if x["is_demo"] else 0))
    return out


def breeze_status(url: Optional[str] = None, *, timeout: float = 1.2) -> dict[str, Any]:
    """Yerel Breeze-TTS-2 (TR+EN+ZH) sunucusunun kurulum ve çalışma durumunu yoklar (0 CU)."""
    base = _breeze_base_url(url)
    installed = breeze_installed()
    pid = _read_breeze_pid()
    profiles = list_local_clone_profiles()
    public_profiles = [
        {
            "id": p["id"],
            "name": p["name"],
            "lang": p["lang"],
            "has_ref_text": p["has_ref_text"],
            "is_demo": p["is_demo"],
        }
        for p in profiles
    ]
    try:
        req = urllib.request.Request(f"{base}/health", method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            info = json.loads(resp.read().decode("utf-8") or "{}")
        return {
            "installed": installed,
            "running": True,
            "starting": False,
            "url": base,
            "reason": None,
            "device": str(info.get("device") or "") or None,
            "dtype": str(info.get("dtype") or "") or None,
            "sample_rate": int(info.get("sample_rate") or 24000),
            "pid": pid,
            "profiles": public_profiles,
        }
    except urllib.error.HTTPError as exc:
        if exc.code == 503:
            return {
                "installed": installed,
                "running": False,
                "starting": True,
                "url": base,
                "reason": "Breeze-TTS-2 modeli belleğe yükleniyor (~10–15 sn)...",
                "device": None,
                "dtype": None,
                "sample_rate": 24000,
                "pid": pid,
                "profiles": public_profiles,
            }
        return {
            "installed": installed,
            "running": False,
            "starting": False,
            "url": base,
            "reason": f"Breeze-TTS-2 HTTP {exc.code}",
            "device": None,
            "dtype": None,
            "sample_rate": 24000,
            "pid": pid,
            "profiles": public_profiles,
        }
    except (urllib.error.URLError, OSError, ValueError):
        starting = pid is not None
        if not installed:
            reason = "Breeze-TTS-2 modeli henüz kurulu değil."
        elif starting:
            reason = "Breeze-TTS-2 sunucusu başlatılıyor (~10–15 sn)..."
        else:
            reason = "Breeze-TTS-2 kapalı — Başlat düğmesine basın veya doğrudan ses üretin."
        return {
            "installed": installed,
            "running": False,
            "starting": starting,
            "url": base,
            "reason": reason,
            "device": None,
            "dtype": None,
            "sample_rate": 24000,
            "pid": pid,
            "profiles": public_profiles,
        }


def _parse_loopback_host_port(base_url: str, default_port: int = 7860) -> tuple[str, int]:
    sp = urlsplit(base_url)
    host = sp.hostname or "127.0.0.1"
    if host not in ("127.0.0.1", "localhost", "::1"):
        raise ProjectError(f"Güvenlik: yerel Breeze-TTS-2 yalnızca loopback adresinde başlatılabilir ({host}).")
    port = sp.port or default_port
    if not (1024 <= port <= 65535):
        raise ProjectError(f"Geçersiz port: {port}")
    return ("127.0.0.1" if host == "localhost" else host, int(port))


def start_breeze_server(url: Optional[str] = None, *, wait_timeout: float = 0.0) -> dict[str, Any]:
    """Yerel Breeze-TTS-2 FastAPI sunucusunu arka planda başlatır (0 CU)."""
    base = _breeze_base_url(url)
    st = breeze_status(base, timeout=1.0)
    if st.get("running"):
        return st
    if not breeze_installed():
        raise ProjectError(
            f"Breeze-TTS-2 kurulu değil ({breeze_install_dir()}). "
            "Model dosyalarının indirilmesi tamamlanmadan başlatılamaz."
        )
    host, port = _parse_loopback_host_port(base)
    pid = _read_breeze_pid()
    log_path = _breeze_log_file()
    if pid is None:
        py = _breeze_python()
        mdir = _breeze_model_dir()
        log_path.parent.mkdir(parents=True, exist_ok=True)
        env = dict(os.environ)
        env["PYTHONUNBUFFERED"] = "1"
        env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
        log_fh = open(log_path, "wb")
        try:
            kw: dict[str, Any] = {"cwd": str(mdir), "env": env, "stdout": log_fh, "stderr": subprocess.STDOUT}
            if sys.platform == "win32" and hasattr(subprocess, "CREATE_NO_WINDOW"):
                kw["creationflags"] = subprocess.CREATE_NO_WINDOW
            else:
                kw["start_new_session"] = True
            proc = subprocess.Popen(
                [str(py), "-m", "breeze_infer.api", str(mdir), "--host", host, "--port", str(port)],
                **kw,
            )
        finally:
            log_fh.close()
        _breeze_pid_file().write_text(str(proc.pid), encoding="utf-8")
        pid = proc.pid

    if wait_timeout and wait_timeout > 0:
        deadline = time.monotonic() + float(wait_timeout)
        while time.monotonic() < deadline:
            cur = breeze_status(base, timeout=1.0)
            if cur.get("running"):
                return cur
            if pid and not _pid_alive(pid):
                tail = ""
                try:
                    tail = log_path.read_text(encoding="utf-8", errors="replace")[-400:].strip()
                except Exception:
                    pass
                _breeze_pid_file().unlink(missing_ok=True)
                raise ProjectError(f"Breeze-TTS-2 sunucusu başlatılırken kapandı: {tail or 'log boş'}")
            time.sleep(0.6)
        raise ProjectError(
            f"Breeze-TTS-2 sunucusu {int(wait_timeout)} sn içinde hazır olmadı. "
            f"Log: {log_path}"
        )
    return breeze_status(base, timeout=1.0)


def stop_breeze_server(url: Optional[str] = None) -> dict[str, Any]:
    """Colab Video Studio tarafından başlatılan Breeze-TTS-2 sunucusunu durdurur (~7.5 GB RAM boşaltır)."""
    base = _breeze_base_url(url)
    pid = _read_breeze_pid()
    if pid is not None:
        try:
            if sys.platform != "win32":
                os.killpg(os.getpgid(pid), signal.SIGTERM)
            else:
                os.kill(pid, signal.SIGTERM)
        except Exception:
            try:
                os.kill(pid, signal.SIGTERM)
            except Exception:
                pass
        deadline = time.monotonic() + 5.0
        while time.monotonic() < deadline and _pid_alive(pid):
            time.sleep(0.2)
        if _pid_alive(pid):
            try:
                os.kill(pid, signal.SIGKILL)
            except Exception:
                pass
        _breeze_pid_file().unlink(missing_ok=True)
    return breeze_status(base, timeout=0.8)


def _has_edge_tts() -> bool:
    return shutil.which("edge-tts") is not None


def _installed_macos_voices() -> list[dict[str, str]]:
    if sys.platform != "darwin" or not shutil.which("say"):
        return []
    try:
        cp = subprocess.run(["say", "-v", "?"], capture_output=True, text=True, timeout=6, check=True)
    except Exception:
        return []
    out: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    for line in cp.stdout.splitlines():
        m = re.match(r"^(.+?)\s+([a-z]{2}_[A-Z]{2})\s+#", line)
        if not m:
            continue
        raw_name = m.group(1).strip()
        # macOS Sonoma/Sequoia 'Yelda (Türkçe (Türkiye))' seklinde yazar; 'say -v Yelda' kisa adini kullanir
        vname = raw_name.split(" (")[0].strip() or raw_name
        locale = m.group(2)
        lang = locale.split("_")[0]
        if lang in ("tr", "en") and vname not in seen_ids:
            seen_ids.add(vname)
            out.append({"id": vname, "label": f"{vname} ({locale})", "lang": lang, "engine": "macos_say"})
    # Turkce sesleri her zaman listenin basina al ki limit disinda kalmasin
    out.sort(key=lambda x: (0 if x["lang"] == "tr" else 1, x["id"]))
    return out


def _installed_windows_voices() -> list[dict[str, str]]:
    if sys.platform != "win32" or not shutil.which("powershell"):
        return []
    ps = (
        "Add-Type -AssemblyName System.Speech; "
        "(New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | "
        "ForEach-Object { $v = $_.VoiceInfo; \"$($v.Name)`t$($v.Culture.Name)`t$($v.Gender)\" }"
    )
    try:
        kw: dict[str, Any] = {}
        if hasattr(subprocess, "CREATE_NO_WINDOW"):
            kw["creationflags"] = subprocess.CREATE_NO_WINDOW
        cp = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps],
            capture_output=True, text=True, timeout=8, check=True, encoding="utf-8", errors="replace", **kw,
        )
    except Exception:
        return []
    out: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    for line in cp.stdout.splitlines():
        parts = [p.strip() for p in line.split("\t")]
        if len(parts) < 2 or not parts[0]:
            continue
        vname, locale = parts[0], parts[1]
        lang = locale.split("-")[0].lower() if locale else "en"
        if vname not in seen_ids:
            seen_ids.add(vname)
            out.append({
                "id": vname,
                "label": f"{vname} ({locale})",
                "lang": lang,
                "engine": "windows_sapi",
            })
    out.sort(key=lambda x: (0 if x["lang"] == "tr" else (1 if x["lang"] == "en" else 2), x["id"]))
    return out


def list_voices(voicestudio_url: Optional[str] = None, breeze_tts_url: Optional[str] = None) -> dict[str, Any]:
    """Kullanılabilir Breeze-TTS-2, VoiceStudio, yerel OS (macOS say / Windows SAPI) ve Edge-TTS seslerini döndürür."""
    bz_stat = breeze_status(breeze_tts_url)
    vs_stat = voicestudio_status(voicestudio_url)
    has_say = sys.platform == "darwin" and shutil.which("say") is not None
    has_edge = _has_edge_tts()
    mac_installed = _installed_macos_voices()
    win_installed = _installed_windows_voices()
    has_win_sapi = bool(win_installed)
    mac_ids = {v["id"] for v in mac_installed}

    voices: list[dict[str, Any]] = []
    seen: set[str] = set()
    if bz_stat.get("installed") or bz_stat.get("running"):
        voices.append({
            "id": "design",
            "label": "Metinden Ses Tasarla (Referanssız · TR+EN)",
            "lang": "tr",
            "engine": "breeze_tts",
            "kind": "design",
            "has_ref_text": True,
        })
        for bp in bz_stat.get("profiles") or []:
            b_label = f"{bp['name']} (Klon · Breeze)" if bp.get("has_ref_text") else f"{bp['name']} (Transkript eksik)"
            voices.append({
                "id": bp["id"],
                "label": b_label,
                "lang": bp.get("lang") or "tr",
                "engine": "breeze_tts",
                "kind": "profile",
                "has_ref_text": bool(bp.get("has_ref_text")),
            })
    for vv in vs_stat.get("voices") or []:
        key = f"vs:{vv['id']}"
        if key not in seen:
            voices.append(vv)
            seen.add(key)
    for v in RECOMMENDED_VOICES:
        if v["engine"] == "edge_tts" and not has_edge:
            continue
        if v["engine"] == "macos_say" and has_say and mac_ids and v["id"] not in mac_ids:
            continue
        if v["engine"] == "macos_say" and not has_say:
            continue
        voices.append(v)
        seen.add(v["id"])

    for mv in mac_installed:
        if mv["id"] not in seen and len(voices) < 36:
            voices.append(mv)
            seen.add(mv["id"])

    for wv in win_installed:
        if wv["id"] not in seen and len(voices) < 36:
            voices.append(wv)
            seen.add(wv["id"])

    # Windows/Linux'ta yerel sesler eksikse (orn. TR sesi kurulu degilse) Edge-TTS katalogunu da onerilen olarak sun
    if len(voices) < 4 or not any(v["lang"] == "tr" for v in voices) or not any(v["lang"] == "en" for v in voices):
        for v in RECOMMENDED_VOICES:
            if v["engine"] == "edge_tts" and v["id"] not in seen:
                voices.append({**v, "requires_install": not has_edge})
                seen.add(v["id"])

    from . import local_voice_engines as lve
    local_eng = lve.local_engines_status()

    return {
        "engines": {
            "breeze_tts": bool(bz_stat.get("running")),
            "breeze_tts_installed": bool(bz_stat.get("installed")),
            "voicestudio": bool(vs_stat.get("running")),
            "chatterbox": bool(local_eng["chatterbox"]["installed"]),
            "qwen3_tts": bool(local_eng["qwen3_tts"]["installed"]),
            "seed_vc": bool(local_eng["seed_vc"]["installed"]),
            "macos_say": has_say,
            "windows_sapi": has_win_sapi,
            "edge_tts": has_edge,
            "ffmpeg": shutil.which("ffmpeg") is not None,
        },
        "local_engines": local_eng,
        "breeze_tts": bz_stat,
        "voicestudio": {
            "running": bool(vs_stat.get("running")),
            "url": vs_stat.get("url"),
            "reason": vs_stat.get("reason"),
            "active_tts": vs_stat.get("active_tts"),
            "active_asr": vs_stat.get("active_asr"),
            "asr_installed": bool(vs_stat.get("asr_installed")),
            "device": vs_stat.get("device"),
            "tts_models": vs_stat.get("tts_models") or [],
        },
        "voices": voices,
    }


def parse_voice_rate(raw: Any, default: int = 180) -> int:
    """Kullanıcı/API'den gelen sayısal veya '%±' konuşma hızını [110, 280] WPM aralığına çevirir."""
    if raw is None or isinstance(raw, bool):
        return default
    if isinstance(raw, (int, float)):
        val = int(round(float(raw)))
    elif isinstance(raw, str):
        s = raw.strip()
        if not s:
            return default
        try:
            if s.endswith("%"):
                val = int(round(default * (1.0 + float(s[:-1].strip()) / 100.0)))
            else:
                val = int(round(float(s)))
        except ValueError:
            return default
    else:
        return default
    return max(110, min(280, val))


def probe_audio_duration(path: str | Path) -> float:
    """Ses dosyasının süresini saniye cinsinden döndürür (önce wave, sonra ffprobe)."""
    p = Path(path)
    if not p.is_file():
        raise ProjectError(f"Ses dosyası bulunamadı: {p.name}")
    if p.suffix.lower() == ".wav":
        try:
            with wave.open(str(p), "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate > 0:
                    return round(frames / float(rate), 2)
        except Exception:
            pass
    if shutil.which("ffprobe"):
        try:
            cp = subprocess.run(
                [
                    "ffprobe", "-v", "error", "-show_entries", "format=duration",
                    "-of", "default=noprint_wrappers=1:nokey=1", str(p),
                ],
                capture_output=True, text=True, timeout=10, check=True,
            )
            return round(float(cp.stdout.strip()), 2)
        except Exception:
            pass
    raise ProjectError(f"Ses dosyası süresi okunamadı: {p.name}")


def _write_pcm_s16le_wav(pcm_bytes: bytes, dest: Path, *, sample_rate: int = 24000) -> None:
    """Ham 16-bit signed little-endian mono PCM verisini standart WAV dosyasına yazar."""
    if len(pcm_bytes) % 2 == 1:
        pcm_bytes = pcm_bytes[:-1]
    if len(pcm_bytes) < 400:
        raise ProjectError("Breeze-TTS-2 boş veya çok kısa ses döndürdü.")
    with wave.open(str(dest), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)


def _find_local_clone_profile(voice: Optional[str]) -> Optional[dict[str, Any]]:
    target = str(voice or "").strip()
    if not target:
        return None
    low = target.lower()
    for p in list_local_clone_profiles():
        if p["id"].lower() == low or p["name"].lower() == low:
            return p
    return None


def synthesize_voiceover(
    project_dir: str | Path,
    text: str,
    *,
    output_id: str = "voiceover",
    voice: str | None = None,
    lang: str = "tr",
    rate: int | str = 180,
    engine: str = "auto",
    sample_rate: int = 16000,
    voicestudio_url: Optional[str] = None,
    breeze_tts_url: Optional[str] = None,
    speed: float | None = None,
    num_step: int | None = None,
    guidance_scale: float | None = None,
    instruct: str | None = None,
    description: str | None = None,
    duration: float | None = None,
    seed: int | None = None,
    denoise: bool = True,
    preprocess_prompt: bool = True,
    model: str | None = None,
    ref_audio: str | None = None,
    ref_text: str | None = None,
) -> dict[str, Any]:
    """Metinden 16 kHz mono (InfiniteTalk) veya 48 kHz WAV (Kurgu) seslendirme üretir (0 CU)."""
    wpm = parse_voice_rate(rate, 180)
    target_sr = 48000 if int(sample_rate or 16000) >= 44100 else 16000
    clean_lang = str(lang or "tr").strip().lower()
    raw_text = (text or "").strip()
    if clean_lang.startswith("tr"):
        raw_text = normalize_turkish_tts_text(raw_text)
    clean_text = " ".join(raw_text.split()).strip()
    if not clean_text:
        raise ProjectError("Seslendirme metni boş olamaz.")

    if engine == "chatterbox":
        from . import local_voice_engines as lve
        return lve.synthesize_chatterbox(
            project_dir,
            clean_text,
            output_id=output_id,
            lang=clean_lang or "tr",
            ref_audio=ref_audio,
            model=model,
            exaggeration=float(guidance_scale) if guidance_scale is not None else 0.55,
            sample_rate=target_sr,
            speed=speed,
        )

    if engine == "qwen3_tts":
        from . import local_voice_engines as lve
        return lve.synthesize_qwen3_tts(
            project_dir,
            clean_text,
            output_id=output_id,
            ref_audio=ref_audio,
            ref_text=ref_text,
            voice=voice,
            model=model,
            sample_rate=target_sr,
            speed=speed,
        )

    root = Path(project_dir)
    ensure_layout(root)
    cid = _SAFE_ID_RE.sub("_", (output_id or "voiceover").strip()).strip("_")[:48] or "voiceover"
    rel = f"04_assets/audio/{cid}.wav"
    dest = root / rel
    dest.parent.mkdir(parents=True, exist_ok=True)

    if engine == "breeze_tts":
        base = _breeze_base_url(breeze_tts_url)
        st = breeze_status(base, timeout=1.2)
        if not st.get("running"):
            if st.get("installed"):
                st = start_breeze_server(base, wait_timeout=120.0)
            else:
                raise ProjectError(
                    f"Breeze-TTS-2 ({base}) çalışmıyor ve yerel model kurulu değil."
                )

        raw_voice = str(voice or "").strip()
        use_profile = raw_voice.lower() not in ("", "default", "design", "auto")
        profile: Optional[dict[str, Any]] = None
        if use_profile:
            profile = _find_local_clone_profile(raw_voice)
            if not profile:
                raise ProjectError(f"Breeze-TTS-2 için seçilen ses profili bulunamadı: {raw_voice}")
            if not profile.get("has_ref_text"):
                raise ProjectError(
                    f"'{profile['name']}' profilinin transkripti (ref_text) boş. "
                    "Breeze-TTS-2 ses klonlama için referans metni gerektirir — "
                    "VoiceStudio'da bu profile transkript ekleyin veya transkriptli bir profil (Soner, Belgesel1, Çağrı) seçin."
                )

        # Native Turkce/Ingilizce instruction olustur (ceviri yapma!)
        ins_parts: list[str] = []
        if description and str(description).strip():
            ins_parts.append(str(description).strip())
        if instruct and str(instruct).strip():
            ins_parts.append(str(instruct).strip())
        base_instruction = ". ".join(dict.fromkeys(ins_parts)) or None

        if profile is not None:
            segments = parse_breeze_segments(raw_text, base_instruction)
        else:
            # Referanssiz Voice Design'da tek istekte kal ki ses kimligi satirlar arasi degismesin
            merged_ins, cleaned_spoken = _strip_inline_cues(
                raw_text,
                base_instruction,
                preserve_vocal_events=True,
                translate_tr=False,
            )
            segments = [(merged_ins, cleaned_spoken)] if cleaned_spoken else []
        if not segments:
            raise ProjectError("Seslendirme metni boş olamaz.")

        eff_speed = round(max(0.65, min(1.5, float(speed) if speed is not None else (wpm / 180.0))), 2)
        eff_seed = int(seed) if seed is not None else random.randint(1, 999999)
        ref_audio_bytes = Path(profile["audio_path"]).read_bytes() if profile is not None else None
        ref_audio_name = Path(profile["audio_path"]).name if profile is not None else ""
        ref_text_val = str(profile["ref_text"]) if profile is not None else ""

        def _post_breeze(seg_ins: Optional[str], seg_txt: str, seg_seed: int) -> tuple[bytes, int]:
            # Breeze-TTS-2 ref_clone_tata sablonu negativ prompt tanımlamaz: instruction yoksa cfg_scale=1.0 olmali
            has_ins = bool(seg_ins and seg_ins.strip())
            if guidance_scale is not None:
                eff_cfg = round(max(0.5, min(6.0, float(guidance_scale))), 2)
                if not has_ins and profile is not None:
                    eff_cfg = 1.0
            else:
                eff_cfg = 4.0 if has_ins else 1.0

            spoken_txt = _breeze_phonetic_tr(seg_txt) if clean_lang.startswith("tr") else seg_txt
            boundary = f"----StudioBreeze{uuid.uuid4().hex}"
            fields: list[tuple[str, str]] = [
                ("text", spoken_txt),
                ("cfg_scale", f"{eff_cfg:.2f}"),
                ("seed", str(seg_seed)),
            ]
            if seg_ins and seg_ins.strip():
                fields.append(("instruction", seg_ins.strip()))
            if profile is not None and ref_audio_bytes is not None:
                fields.append(("ref_text", ref_text_val))

            parts: list[bytes] = []
            for k, v in fields:
                parts.append(
                    f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8")
                )
            if profile is not None and ref_audio_bytes is not None:
                parts.append(
                    f'--{boundary}\r\nContent-Disposition: form-data; name="ref_audio"; filename="{ref_audio_name}"\r\n'
                    "Content-Type: audio/wav\r\n\r\n".encode("utf-8")
                )
                parts.append(ref_audio_bytes)
                parts.append(b"\r\n")
            parts.append(f"--{boundary}--\r\n".encode("utf-8"))
            payload = b"".join(parts)

            req = urllib.request.Request(
                f"{base}/v1/audio/speech",
                data=payload,
                headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=300) as resp:
                    pcm = resp.read()
                    sr_hdr = resp.headers.get("X-Sample-Rate")
                    sr_val = int(sr_hdr) if sr_hdr and sr_hdr.isdigit() else 24000
            except urllib.error.HTTPError as exc:
                detail = _extract_voicestudio_http_error(exc)
                raise ProjectError(f"Breeze-TTS-2 ses üretemedi — {detail}") from None
            except (urllib.error.URLError, OSError) as exc:
                raise ProjectError(f"Breeze-TTS-2 ({base}) yanıt vermiyor: {exc}") from None
            return pcm, sr_val

        def _post_breeze_guarded(seg_ins: Optional[str], seg_txt: str, seg_seed: int) -> tuple[bytes, int]:
            best_pcm, best_sr = _post_breeze(seg_ins, seg_txt, seg_seed)
            if not _is_breeze_truncated(best_pcm, best_sr, seg_txt):
                return best_pcm, best_sr
            best_score = _pcm_speech_stats(best_pcm, sample_rate=best_sr)[1]
            for attempt in range(1, 3):
                cand_pcm, cand_sr = _post_breeze(seg_ins, seg_txt, seg_seed + 101 * attempt)
                cand_score = _pcm_speech_stats(cand_pcm, sample_rate=cand_sr)[1]
                cand_max = _pcm_speech_stats(cand_pcm, sample_rate=cand_sr)[2]
                if cand_max >= 64 and cand_score > best_score:
                    best_pcm, best_sr, best_score = cand_pcm, cand_sr, cand_score
                if not _is_breeze_truncated(cand_pcm, cand_sr, seg_txt):
                    return cand_pcm, cand_sr
            return best_pcm, best_sr

        with tempfile.TemporaryDirectory(prefix="studio_breeze_") as td:
            td_p = Path(td)
            if len(segments) == 1:
                pcm_bytes, native_sr = _post_breeze_guarded(segments[0][0], segments[0][1], eff_seed)
                raw_wav = td_p / "breeze.wav"
                _write_pcm_s16le_wav(pcm_bytes, raw_wav, sample_rate=native_sr)
                _to_wav_sr(raw_wav, dest, sample_rate=target_sr, speed=eff_speed)
                _ensure_wav_padding(dest)
            else:
                norm_parts: list[Path] = []
                for idx, (seg_ins, seg_txt) in enumerate(segments):
                    pcm_bytes, native_sr = _post_breeze_guarded(seg_ins, seg_txt, eff_seed + idx)
                    raw_part = td_p / f"seg_{idx:02d}_raw.wav"
                    norm_part = td_p / f"seg_{idx:02d}.wav"
                    _write_pcm_s16le_wav(pcm_bytes, raw_part, sample_rate=native_sr)
                    _to_wav_sr(raw_part, norm_part, sample_rate=target_sr, speed=eff_speed)
                    norm_parts.append(norm_part)
                _concat_mono_wavs(norm_parts, dest, sample_rate=target_sr, pause_s=0.14)
                _ensure_wav_padding(dest)
        dur = probe_audio_duration(dest)
        used_cfg = (
            round(max(0.5, min(6.0, float(guidance_scale))), 2)
            if (guidance_scale is not None and not (profile is not None and not (segments[0][0] and segments[0][0].strip())))
            else (4.0 if (segments[0][0] and segments[0][0].strip()) else 1.0)
        )
        return {
            "path": rel,
            "duration_s": dur,
            "bytes": dest.stat().st_size,
            "voice": profile["name"] if profile is not None else "design",
            "engine": "breeze_tts",
            "model": "breeze-tts-2-tr",
            "segments": len(segments),
            "sample_rate": target_sr,
            "params": {
                "model": "breeze-tts-2-tr",
                "profile_id": profile["id"] if profile is not None else None,
                "speed": eff_speed,
                "guidance_scale": used_cfg,
                "instruct": segments[0][0] if len(segments) == 1 else base_instruction,
                "seed": eff_seed,
            },
        }

    if engine == "voicestudio":
        base = _voicestudio_base_url(voicestudio_url)
        eff_model = str(model).strip() if model else "omnivoice"
        eff_speed = round(max(0.5, min(2.0, float(speed) if speed is not None else (wpm / 180.0))), 2)
        clean_lang = str(lang or "tr").strip().lower()
        is_voxcpm2 = eff_model.lower() == "voxcpm2"
        real_profile = _has_real_voice_profile(voice)
        if is_voxcpm2 and real_profile:
            segments = parse_directed_segments(raw_text, instruct)
        elif is_voxcpm2:
            # Gercek profil secili degilken coklu istek yapma (her istek farkli ses uretir);
            # parantez ici yonlendirmeleri seslendirmeden instruct alanina tasi.
            merged_ins, cleaned_spoken = _strip_inline_cues(raw_text, instruct, translate_tr=True)
            segments = [(merged_ins, cleaned_spoken)] if cleaned_spoken else []
        else:
            _, cleaned_spoken = _strip_inline_cues(raw_text, None, translate_tr=False)
            segments = [(str(instruct).strip() if instruct and str(instruct).strip() else None, cleaned_spoken or clean_text)]
        if not segments:
            raise ProjectError("Seslendirme metni boş olamaz.")

        def _post_one(seg_instruct: Optional[str], seg_text: str, seg_duration: Optional[float]) -> bytes:
            body_obj: dict[str, Any] = {
                "model": eff_model,
                "input": seg_text,
                "voice": voice or "default",
                "speed": eff_speed,
                "response_format": "wav",
                "denoise": bool(denoise),
                "preprocess_prompt": bool(preprocess_prompt),
            }
            if clean_lang and clean_lang != "auto":
                body_obj["language"] = clean_lang
            if num_step is not None:
                body_obj["num_step"] = max(4, min(64, int(num_step)))
            if guidance_scale is not None:
                body_obj["guidance_scale"] = round(max(0.5, min(6.0, float(guidance_scale))), 2)
            if seg_instruct and str(seg_instruct).strip():
                body_obj["instruct"] = str(seg_instruct).strip()
            if description and str(description).strip():
                body_obj["description"] = translate_emotion_cue(description) or str(description).strip()
            if seg_duration is not None and float(seg_duration) > 0:
                body_obj["duration"] = round(max(0.5, min(120.0, float(seg_duration))), 2)
            if seed is not None:
                body_obj["seed"] = int(seed)
            payload = json.dumps(body_obj).encode("utf-8")
            req = urllib.request.Request(
                f"{base}/v1/audio/speech",
                data=payload,
                headers=_voicestudio_headers({"Content-Type": "application/json"}),
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=180) as resp:
                    audio_bytes = resp.read()
            except urllib.error.HTTPError as exc:
                detail = _extract_voicestudio_http_error(exc)
                raise ProjectError(f"VoiceStudio ses üretemedi — {detail}") from None
            except (urllib.error.URLError, OSError) as exc:
                raise ProjectError(f"VoiceStudio ({base}) yanıt vermiyor veya kapalı: {exc}") from None
            if not audio_bytes:
                raise ProjectError("VoiceStudio boş ses yanıtı döndürdü.")
            return audio_bytes

        with tempfile.TemporaryDirectory(prefix="studio_vs_") as td:
            td_p = Path(td)
            if len(segments) == 1:
                raw_wav = td_p / "vs.wav"
                raw_wav.write_bytes(_post_one(segments[0][0], segments[0][1], duration))
                _to_wav_sr(raw_wav, dest, sample_rate=target_sr)
                _ensure_wav_padding(dest)
            else:
                norm_parts: list[Path] = []
                for idx, (seg_ins, seg_txt) in enumerate(segments):
                    raw_part = td_p / f"seg_{idx:02d}_raw.wav"
                    norm_part = td_p / f"seg_{idx:02d}.wav"
                    raw_part.write_bytes(_post_one(seg_ins, seg_txt, None))
                    _to_wav_sr(raw_part, norm_part, sample_rate=target_sr)
                    norm_parts.append(norm_part)
                _concat_mono_wavs(norm_parts, dest, sample_rate=target_sr, pause_s=0.16)
        _ensure_wav_padding(dest)
        dur = probe_audio_duration(dest)
        return {
            "path": rel,
            "duration_s": dur,
            "bytes": dest.stat().st_size,
            "voice": voice or "default",
            "engine": "voicestudio",
            "model": eff_model,
            "segments": len(segments),
            "sample_rate": target_sr,
            "params": {
                "model": eff_model,
                "speed": eff_speed,
                "num_step": max(4, min(64, int(num_step))) if num_step is not None else None,
                "guidance_scale": round(max(0.5, min(6.0, float(guidance_scale))), 2) if guidance_scale is not None else None,
                "instruct": segments[0][0] if len(segments) == 1 else instruct,
                "description": description,
                "duration": round(max(0.5, min(120.0, float(duration))), 2) if duration is not None and float(duration) > 0 else None,
                "seed": int(seed) if seed is not None else None,
                "denoise": bool(denoise),
                "preprocess_prompt": bool(preprocess_prompt),
            },
        }

    use_edge = engine == "edge_tts" or (engine == "auto" and _has_edge_tts() and bool(voice and "Neural" in voice))
    if use_edge:
        if not _has_edge_tts():
            raise ProjectError("edge-tts kurulu değil (macOS yerel sesler için engine='auto' kullanın).")
        v = voice or ("tr-TR-EmelNeural" if lang == "tr" else "en-US-AriaNeural")
        with tempfile.TemporaryDirectory(prefix="studio_tts_") as td:
            mp3 = Path(td) / "out.mp3"
            subprocess.run(["edge-tts", "--voice", v, "--text", clean_text, "--write-media", str(mp3)], check=True, timeout=45)
            _to_wav_sr(mp3, dest, sample_rate=target_sr)
            _ensure_wav_padding(dest)
        dur = probe_audio_duration(dest)
        return {"path": rel, "duration_s": dur, "bytes": dest.stat().st_size, "voice": v, "engine": "edge_tts", "sample_rate": target_sr}

    if sys.platform == "darwin" and shutil.which("say"):
        installed = {x["id"] for x in _installed_macos_voices()}
        if voice and (not installed or voice in installed):
            chosen_voice = voice
        elif lang == "tr" and "Yelda" in installed:
            chosen_voice = "Yelda"
        elif "Samantha" in installed:
            chosen_voice = "Samantha"
        else:
            chosen_voice = next(iter(installed), "")

        with tempfile.TemporaryDirectory(prefix="studio_say_") as td:
            aiff = Path(td) / "speech.aiff"
            cmd = ["say"]
            if chosen_voice:
                cmd += ["-v", chosen_voice]
            cmd += ["-r", str(wpm), "-o", str(aiff), "--", clean_text]
            cp = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
            if cp.returncode != 0 or not aiff.is_file():
                raise ProjectError(f"macOS seslendirme hatası: {(cp.stderr or '').strip()[:240]}")
            _to_wav_sr(aiff, dest, sample_rate=target_sr)
            _ensure_wav_padding(dest)
        dur = probe_audio_duration(dest)
        return {
            "path": rel,
            "duration_s": dur,
            "bytes": dest.stat().st_size,
            "voice": chosen_voice or "system",
            "engine": "macos_say",
            "sample_rate": target_sr,
        }

    if sys.platform == "win32" and shutil.which("powershell"):
        win_voices = _installed_windows_voices()
        chosen_voice = ""
        if voice and any(v["id"] == voice for v in win_voices):
            chosen_voice = voice
        else:
            lang_match = next((v["id"] for v in win_voices if v["lang"] == lang), None)
            chosen_voice = lang_match or (win_voices[0]["id"] if win_voices else "")
        sapi_rate = max(-10, min(10, round((wpm - 180) / 18)))
        with tempfile.TemporaryDirectory(prefix="studio_sapi_") as td:
            raw_wav = Path(td) / "speech.wav"
            txt_file = Path(td) / "speech.txt"
            txt_file.write_text(clean_text, encoding="utf-8")
            sel_line = f"$s.SelectVoice({chosen_voice!r}); " if chosen_voice else ""
            ps = (
                "Add-Type -AssemblyName System.Speech; "
                "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                f"{sel_line}"
                f"$s.Rate = {sapi_rate}; "
                f"$s.SetOutputToWaveFile({str(raw_wav)!r}); "
                f"$t = Get-Content -Raw -Encoding UTF8 {str(txt_file)!r}; "
                "$s.Speak($t); $s.Dispose()"
            )
            kw: dict[str, Any] = {}
            if hasattr(subprocess, "CREATE_NO_WINDOW"):
                kw["creationflags"] = subprocess.CREATE_NO_WINDOW
            cp = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps],
                capture_output=True, text=True, timeout=60, encoding="utf-8", errors="replace", **kw,
            )
            if cp.returncode != 0 or not raw_wav.is_file():
                raise ProjectError(f"Windows SAPI seslendirme hatası: {(cp.stderr or '').strip()[:240]}")
            _to_wav_sr(raw_wav, dest, sample_rate=target_sr)
            _ensure_wav_padding(dest)
        dur = probe_audio_duration(dest)
        return {
            "path": rel,
            "duration_s": dur,
            "bytes": dest.stat().st_size,
            "voice": chosen_voice or "system",
            "engine": "windows_sapi",
            "sample_rate": target_sr,
        }

    raise ProjectError("Yerel TTS motoru bulunamadı (macOS `say`, Windows SAPI veya `edge-tts` gerekli; kendi .wav/.mp3 dosyanı yükleyebilirsin).")


_AUDIO_DUR_CACHE: dict[tuple[str, int, int], float] = {}


def fast_audio_duration(path: str | Path) -> Optional[float]:
    """Ses dosyasının süresini önbellekli ve hızlı biçimde döndürür; okunamazsa None."""
    p = Path(path)
    try:
        st = p.stat()
    except OSError:
        return None
    key = (str(p.resolve()), st.st_size, st.st_mtime_ns)
    hit = _AUDIO_DUR_CACHE.get(key)
    if hit is not None:
        return hit
    try:
        dur = probe_audio_duration(p)
    except Exception:
        return None
    if len(_AUDIO_DUR_CACHE) > 2048:
        _AUDIO_DUR_CACHE.clear()
    _AUDIO_DUR_CACHE[key] = dur
    return dur


def _mix_timed_mono_wavs(
    placed: list[tuple[Path, float]],
    dest: Path,
    *,
    sample_rate: int,
    total_duration_s: float,
) -> None:
    """Aynı sample_rate mono 16-bit PCM WAV parçalarını tam saniye konumlarına (örnek hassasiyetinde) yerleştirir."""
    n_total = max(1, int(round(max(0.1, float(total_duration_s)) * sample_rate)))
    acc = array.array("i", [0]) * n_total
    for wav_path, start_s in placed:
        offset = max(0, int(round(max(0.0, float(start_s)) * sample_rate)))
        with wave.open(str(wav_path), "rb") as wf:
            raw = wf.readframes(wf.getnframes())
        samples = array.array("h")
        samples.frombytes(raw)
        if sys.byteorder == "big":
            samples.byteswap()
        limit = min(len(samples), n_total - offset)
        for i in range(limit):
            acc[offset + i] += samples[i]

    out_pcm = array.array("h", [0]) * n_total
    for i, val in enumerate(acc):
        if val > 32767:
            out_pcm[i] = 32767
        elif val < -32768:
            out_pcm[i] = -32768
        else:
            out_pcm[i] = val
    if sys.byteorder == "big":
        out_pcm.byteswap()

    dest.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dest), "wb") as out_wf:
        out_wf.setnchannels(1)
        out_wf.setsampwidth(2)
        out_wf.setframerate(sample_rate)
        out_wf.writeframes(out_pcm.tobytes())


def synthesize_voiceover_timeline(
    project_dir: str | Path,
    cues: list[dict[str, Any]],
    *,
    output_id: str = "timeline",
    total_duration_s: float | None = None,
    voice: str | None = None,
    lang: str = "tr",
    rate: int | str = 180,
    engine: str = "auto",
    sample_rate: int = 48000,
    voicestudio_url: Optional[str] = None,
    breeze_tts_url: Optional[str] = None,
    speed: float | None = None,
    num_step: int | None = None,
    guidance_scale: float | None = None,
    instruct: str | None = None,
    description: str | None = None,
    seed: int | None = None,
    denoise: bool = True,
    preprocess_prompt: bool = True,
    model: str | None = None,
    ref_audio: str | None = None,
    ref_text: str | None = None,
) -> dict[str, Any]:
    """Zaman damgalı çok-satırlı konuşmaları (aralarında sessizlikle) tek master WAV dosyasında birleştirir (0 CU)."""
    if not isinstance(cues, list) or not cues:
        raise ProjectError("Zaman çizelgesinde en az bir konuşma satırı olmalı.")

    cleaned_cues: list[dict[str, Any]] = []
    for idx, raw_cue in enumerate(cues):
        if not isinstance(raw_cue, dict):
            continue
        txt = str(raw_cue.get("text") or "").strip()
        file_ref = str(raw_cue.get("file") or "").strip()
        if not txt and not file_ref:
            continue
        try:
            st_val = max(0.0, round(float(raw_cue.get("start_s") or 0.0), 3))
        except (TypeError, ValueError):
            st_val = 0.0
        if st_val > 300.0:
            raise ProjectError(f"Satır {idx + 1} başlangıç saniyesi çok büyük ({st_val} sn, en fazla 300 sn).")
        cleaned_cues.append({
            "orig_idx": idx,
            "id": str(raw_cue.get("id") or f"cue_{idx + 1}").strip() or f"cue_{idx + 1}",
            "start_s": st_val,
            "text": txt,
            "file": file_ref or None,
            "instruct": str(raw_cue.get("instruct") or "").strip() or None,
            "voice": str(raw_cue.get("voice") or "").strip() or None,
        })

    if not cleaned_cues:
        raise ProjectError("Zaman çizelgesinde metni veya ses dosyası olan en az bir satır gerekli.")
    cleaned_cues.sort(key=lambda c: (c["start_s"], c["orig_idx"]))

    req_total: Optional[float] = None
    if total_duration_s is not None and str(total_duration_s).strip() != "":
        req_total = round(max(0.5, min(300.0, float(total_duration_s))), 2)

    target_sr = 48000 if int(sample_rate or 48000) >= 44100 else 16000
    root = Path(project_dir).resolve()
    ensure_layout(root)
    audio_root = (root / "04_assets" / "audio").resolve()
    cid = _SAFE_ID_RE.sub("_", (output_id or "timeline").strip()).strip("_")[:48] or "timeline"
    rel = f"04_assets/audio/{cid}.wav"
    dest = root / rel
    dest.parent.mkdir(parents=True, exist_ok=True)

    base_seed = int(seed) if seed is not None else random.randint(1, 999999)
    placed_wavs: list[tuple[Path, float]] = []
    timeline_meta: list[dict[str, Any]] = []
    actual_engine = engine
    actual_model = model
    actual_voice = voice

    with tempfile.TemporaryDirectory(prefix="studio_timeline_") as td:
        td_root = Path(td)
        for idx, cue in enumerate(cleaned_cues):
            if cue["file"]:
                cand = (root / cue["file"]).resolve()
                if audio_root not in cand.parents and cand != audio_root:
                    cand = (audio_root / Path(cue["file"]).name).resolve()
                if not cand.is_file() or (audio_root not in cand.parents):
                    raise ProjectError(f"Satır {idx + 1} ses dosyası bulunamadı: {cue['file']}")
                norm_wav = td_root / f"cue_{idx:02d}.wav"
                _to_wav_sr(cand, norm_wav, sample_rate=target_sr)
                dur_s = probe_audio_duration(norm_wav)
            else:
                cue_ins = cue["instruct"] or instruct
                cue_voice = cue["voice"] or voice
                resolved_ref_audio = ref_audio
                if resolved_ref_audio and not Path(resolved_ref_audio).expanduser().is_absolute():
                    cand_ref = (root / resolved_ref_audio).resolve()
                    if cand_ref.is_file():
                        resolved_ref_audio = str(cand_ref)
                syn = synthesize_voiceover(
                    td_root,
                    cue["text"],
                    output_id=f"cue_{idx:02d}",
                    voice=cue_voice,
                    lang=lang,
                    rate=rate,
                    engine=engine,
                    sample_rate=target_sr,
                    voicestudio_url=voicestudio_url,
                    breeze_tts_url=breeze_tts_url,
                    speed=speed,
                    num_step=num_step,
                    guidance_scale=guidance_scale,
                    instruct=cue_ins,
                    description=description,
                    seed=base_seed + idx,
                    denoise=denoise,
                    preprocess_prompt=preprocess_prompt,
                    model=model,
                    ref_audio=resolved_ref_audio,
                    ref_text=ref_text,
                )
                norm_wav = td_root / syn["path"]
                dur_s = float(syn["duration_s"])
                actual_engine = str(syn.get("engine") or actual_engine)
                actual_model = syn.get("model") or actual_model
                actual_voice = str(syn.get("voice") or actual_voice or "")

            start_s = float(cue["start_s"])
            end_s = round(start_s + dur_s, 2)
            placed_wavs.append((norm_wav, start_s))
            timeline_meta.append({
                "id": cue["id"],
                "text": cue["text"],
                "start_s": round(start_s, 2),
                "end_s": end_s,
                "duration_s": round(dur_s, 2),
                "instruct": cue["instruct"],
            })

        overlaps: list[str] = []
        for i in range(1, len(timeline_meta)):
            prev_c = timeline_meta[i - 1]
            cur_c = timeline_meta[i]
            if prev_c["end_s"] > cur_c["start_s"] + 0.04:
                overlaps.append(
                    f"Satır {i + 1} ({cur_c['start_s']:.1f} sn) önceki satırla ({prev_c['end_s']:.1f} sn) çakışıyor."
                )

        natural_end = round(max(item["end_s"] for item in timeline_meta) + 0.2, 2)
        warnings: list[str] = list(overlaps)
        if req_total is not None:
            if natural_end > req_total + 0.05:
                final_dur = natural_end
                warnings.append(
                    f"Konuşmalar {natural_end:.1f} sn sürdü; söz kesilmemesi için hedef {req_total:.1f} sn yerine {final_dur:.1f} sn üretildi."
                )
            else:
                final_dur = req_total
        else:
            final_dur = natural_end

        _mix_timed_mono_wavs(placed_wavs, dest, sample_rate=target_sr, total_duration_s=final_dur)

    out_dur = probe_audio_duration(dest)
    return {
        "path": rel,
        "duration_s": out_dur,
        "bytes": dest.stat().st_size,
        "voice": actual_voice or ("design" if actual_engine == "breeze_tts" else "default"),
        "engine": actual_engine,
        "model": actual_model,
        "segments": len(timeline_meta),
        "sample_rate": target_sr,
        "timeline": timeline_meta,
        "overlaps": overlaps,
        "warnings": warnings,
        "params": {
            "mode": "timeline",
            "total_duration_s": req_total,
            "seed": base_seed,
            "speed": speed,
            "guidance_scale": guidance_scale,
            "instruct": instruct,
        },
    }


def transcribe_audio(
    audio_path: str | Path,
    *,
    lang: str = "tr",
    voicestudio_url: Optional[str] = None,
    timeout: float = 90.0,
) -> list[dict[str, Any]]:
    """VoiceStudio /v1/audio/transcriptions üzerinden zaman damgalı altyazı parçaları çıkarır (0 CU)."""
    p = Path(audio_path)
    if not p.is_file():
        raise ProjectError(f"Transkripsiyon ses dosyası bulunamadı: {p.name}")
    base = _voicestudio_base_url(voicestudio_url)
    boundary = f"----StudioForm{uuid.uuid4().hex}"
    fields = [
        ("response_format", "verbose_json"),
        ("timestamp_granularities[]", "word"),
        ("timestamp_granularities[]", "segment"),
        ("language", lang),
    ]
    parts: list[bytes] = []
    for k, v in fields:
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode("utf-8"))
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{p.name}\"\r\n"
        "Content-Type: audio/wav\r\n\r\n".encode("utf-8")
    )
    parts.append(p.read_bytes())
    parts.append(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(parts)

    req = urllib.request.Request(
        f"{base}/v1/audio/transcriptions",
        data=body,
        headers=_voicestudio_headers({"Content-Type": f"multipart/form-data; boundary={boundary}"}),
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as exc:
        detail = _extract_voicestudio_http_error(exc)
        raise ProjectError(f"VoiceStudio transkripsiyon hatası — {detail}") from None
    except (urllib.error.URLError, OSError, ValueError) as exc:
        raise ProjectError(f"VoiceStudio transkripsiyon başarısız ({base}): {exc}") from None

    segs = data.get("segments") or []
    words = data.get("words") or []
    cues: list[dict[str, Any]] = []
    if segs:
        for s in segs:
            txt = str(s.get("text") or "").strip()
            if txt:
                cues.append({"text": txt, "start": float(s.get("start") or 0.0), "end": float(s.get("end") or 0.0)})
    elif words:
        # 5 kelimelik okunakli gruplar olustur
        chunk: list[dict[str, Any]] = []
        for w_item in words:
            chunk.append(w_item)
            if len(chunk) >= 5:
                cues.append({
                    "text": " ".join(str(x.get("word") or "").strip() for x in chunk).strip(),
                    "start": float(chunk[0].get("start") or 0.0),
                    "end": float(chunk[-1].get("end") or 0.0),
                })
                chunk = []
        if chunk:
            cues.append({
                "text": " ".join(str(x.get("word") or "").strip() for x in chunk).strip(),
                "start": float(chunk[0].get("start") or 0.0),
                "end": float(chunk[-1].get("end") or 0.0),
            })
    return cues


def _to_wav_sr(src: Path, dst: Path, *, sample_rate: int = 16000, speed: Optional[float] = None) -> None:
    tmp = dst.with_suffix(".tmp.wav")
    if shutil.which("ffmpeg"):
        cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(src)]
        if speed is not None and abs(float(speed) - 1.0) >= 0.02:
            atempo = max(0.5, min(2.0, float(speed)))
            cmd += ["-af", f"atempo={atempo:.2f}"]
        cmd += ["-ar", str(sample_rate), "-ac", "1", "-c:a", "pcm_s16le", str(tmp)]
        cp = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if cp.returncode == 0 and tmp.is_file():
            tmp.replace(dst)
            return
    if sys.platform == "darwin" and shutil.which("afconvert"):
        cp = subprocess.run(
            ["afconvert", "-f", "WAVE", "-d", f"LEI16@{sample_rate}", "-c", "1", str(src), str(tmp)],
            capture_output=True, text=True, timeout=60,
        )
        if cp.returncode == 0 and tmp.is_file():
            tmp.replace(dst)
            return
    raise ProjectError(f"Ses {sample_rate} Hz WAV formatına çevrilemedi (ffmpeg veya afconvert gerekli).")


def _to_wav_16k(src: Path, dst: Path) -> None:
    _to_wav_sr(src, dst, sample_rate=16000)
