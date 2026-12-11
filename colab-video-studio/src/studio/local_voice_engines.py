"""0 CU Yerel Gerçekçi Ses Motorları (Apple Silicon MLX + MPS):
  1. `chatterbox` — Chatterbox Multilingual v3 (mlx-audio): Resmi Türkçe (`tr`) + 22 dil desteği,
                    3–15 sn referans ses ile sıfır-atış ses klonlama ve duygu (`exaggeration`) kontrolü.
  2. `seed_vc`    — Seed-VC v2 & v1 (Plachtaa/seed-vc): Speech-to-Speech (S2S) ses dönüştürme — gerçek
                    insan oyunculuğunu ve Türkçe telaffuzunu %100 koruyarak hedef ses kimliğine aktarır.
  3. `qwen3_tts`  — Qwen3-TTS (mlx-audio): İngilizce + 9 resmi dil (Çince, Almanca, Fransızca vb.)
                    için 3–15 sn referans ses ile hızlı MLX ses klonlama.

Tüm motorlar ana uygulama ortamını şişirmemek için izole `.venv` klasörlerinde kurulur
(`~/.colab-video-studio/engines/{qwen3-tts,seed-vc}` veya `$STUDIO_HOME/engines/...`).
`chatterbox` ve `qwen3_tts` aynı `mlx-audio` MLX ortamını paylaşır.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import wave
from pathlib import Path
from typing import Any, Optional

from .project import ProjectError, ensure_layout

_SAFE_ID_RE = re.compile(r"[^A-Za-z0-9_\-]")

CHATTERBOX_DEFAULT_MODEL = "mlx-community/chatterbox-multilingual-v3"
CHATTERBOX_MODELS: tuple[dict[str, str], ...] = (
    {
        "id": "mlx-community/chatterbox-multilingual-v3",
        "label": "Chatterbox Multilingual v3 (Resmi TR + 22 Dil · Önerilen)",
    },
    {
        "id": "litmudoc/Chatterbox-Multilingual-MLX-v2-fp16",
        "label": "Chatterbox Multilingual v2 FP16 (TR + 22 Dil)",
    },
)

QWEN3_DEFAULT_MODEL = "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16"
QWEN3_MODELS: tuple[dict[str, str], ...] = (
    {
        "id": "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16",
        "label": "Qwen3-TTS 1.7B Base (EN / 10 Resmi Dil · Klonlama)",
    },
    {
        "id": "mlx-community/Qwen3-TTS-12Hz-0.6B-Base-bf16",
        "label": "Qwen3-TTS 0.6B Base (Hızlı · EN / 10 Resmi Dil)",
    },
)

SEED_VC_REPO = "https://github.com/Plachtaa/seed-vc.git"
LOCAL_ENGINES = ("chatterbox", "qwen3_tts", "seed_vc")

_INSTALL_LOCK = threading.Lock()
_INSTALL_STATE: dict[str, dict[str, Any]] = {}


def _engines_root() -> Path:
    base = os.environ.get("STUDIO_HOME", "").strip()
    root = Path(base).expanduser() if base else (Path.home() / ".colab-video-studio")
    return root / "engines"


def qwen3_dir() -> Path:
    return _engines_root() / "qwen3-tts"


def qwen3_python() -> Path:
    if sys.platform == "win32":
        return qwen3_dir() / ".venv" / "Scripts" / "python.exe"
    return qwen3_dir() / ".venv" / "bin" / "python"


def seed_vc_dir() -> Path:
    return _engines_root() / "seed-vc"


def seed_vc_python() -> Path:
    if sys.platform == "win32":
        return seed_vc_dir() / ".venv" / "Scripts" / "python.exe"
    return seed_vc_dir() / ".venv" / "bin" / "python"


def _find_uv() -> Optional[str]:
    found = shutil.which("uv")
    if found:
        return found
    for cand in (Path.home() / ".local" / "bin" / "uv", Path("/opt/homebrew/bin/uv"), Path("/usr/local/bin/uv")):
        if cand.is_file():
            return str(cand)
    return None


def _check_python_import(py: Path, module: str) -> bool:
    if not py.is_file():
        return False
    try:
        cp = subprocess.run(
            [str(py), "-c", f"import {module}"],
            capture_output=True,
            text=True,
            timeout=15,
        )
        return cp.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def qwen3_installed() -> bool:
    return _check_python_import(qwen3_python(), "mlx_audio")


def chatterbox_installed() -> bool:
    return qwen3_installed()


def seed_vc_installed() -> bool:
    d = seed_vc_dir()
    return (d / "inference.py").is_file() and _check_python_import(seed_vc_python(), "torch")


def seed_vc_has_v2() -> bool:
    return (seed_vc_dir() / "inference_v2.py").is_file()


def local_engines_status() -> dict[str, Any]:
    with _INSTALL_LOCK:
        st_q = dict(_INSTALL_STATE.get("qwen3_tts") or _INSTALL_STATE.get("chatterbox") or {})
        st_s = dict(_INSTALL_STATE.get("seed_vc") or {})
    mlx_ok = qwen3_installed()
    s_ok = seed_vc_installed()
    return {
        "chatterbox": {
            "id": "chatterbox",
            "label": "Chatterbox Multilingual v3 (Resmi Türkçe · MLX Klonlama)",
            "installed": mlx_ok,
            "installing": bool(st_q.get("installing", False)),
            "message": st_q.get("message") or ("Hazır (0 CU · MLX · TR+22 Dil)" if mlx_ok else "Kurulu değil (1 tıkla kurulur)"),
            "error": st_q.get("error"),
            "dir": str(qwen3_dir()),
            "python": str(qwen3_python()),
            "default_model": CHATTERBOX_DEFAULT_MODEL,
            "models": list(CHATTERBOX_MODELS),
        },
        "qwen3_tts": {
            "id": "qwen3_tts",
            "label": "Qwen3-TTS (Apple Silicon MLX · EN / 10 Resmi Dil)",
            "installed": mlx_ok,
            "installing": bool(st_q.get("installing", False)),
            "message": st_q.get("message") or ("Hazır (0 CU · MLX)" if mlx_ok else "Kurulu değil (1 tıkla kurulur)"),
            "error": st_q.get("error"),
            "dir": str(qwen3_dir()),
            "python": str(qwen3_python()),
            "default_model": QWEN3_DEFAULT_MODEL,
            "models": list(QWEN3_MODELS),
        },
        "seed_vc": {
            "id": "seed_vc",
            "label": "Seed-VC v2 (Speech-to-Speech · Gerçek Oyunculuk)",
            "installed": s_ok,
            "v2_ready": bool(s_ok and seed_vc_has_v2()),
            "installing": bool(st_s.get("installing", False)),
            "message": st_s.get("message") or ("Hazır (0 CU · MPS · v2)" if (s_ok and seed_vc_has_v2()) else ("Hazır (0 CU · MPS)" if s_ok else "Kurulu değil (1 tıkla kurulur)")),
            "error": st_s.get("error"),
            "dir": str(seed_vc_dir()),
            "python": str(seed_vc_python()),
            "repo": SEED_VC_REPO,
        },
    }


def _set_install_state(engine: str, **fields: Any) -> None:
    with _INSTALL_LOCK:
        cur = _INSTALL_STATE.setdefault(engine, {})
        cur.update(fields)


def _run_checked(cmd: list[str], cwd: Optional[Path] = None, timeout: int = 1200) -> str:
    cp = subprocess.run(
        cmd,
        cwd=str(cwd) if cwd else None,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )
    if cp.returncode != 0:
        tail = ((cp.stdout or "") + "\n" + (cp.stderr or "")).strip()[-1000:]
        raise ProjectError(f"Komut başarısız ({cmd[0]}): {tail}")
    return cp.stdout or ""


def install_engine_sync(engine: str) -> dict[str, Any]:
    if engine not in LOCAL_ENGINES:
        raise ProjectError(f"Bilinmeyen yerel ses motoru: {engine} (desteklenenler: {', '.join(LOCAL_ENGINES)})")
    # chatterbox ve qwen3_tts ayni mlx-audio MLX sanal ortamini paylasir
    state_key = "qwen3_tts" if engine in ("qwen3_tts", "chatterbox") else engine
    uv = _find_uv()
    _set_install_state(state_key, installing=True, error=None, message="Sanal ortam hazırlanıyor…", started_at=time.time())
    try:
        if state_key == "qwen3_tts":
            d = qwen3_dir()
            d.mkdir(parents=True, exist_ok=True)
            py = qwen3_python()
            if not py.is_file():
                if uv:
                    _run_checked([uv, "venv", str(d / ".venv"), "--python", "3.12"], cwd=d, timeout=180)
                else:
                    _run_checked([sys.executable, "-m", "venv", str(d / ".venv")], cwd=d, timeout=180)
            _set_install_state(state_key, message="mlx-audio ve soundfile kuruluyor…")
            pkgs = ["mlx-audio", "soundfile", "numpy", "scipy"]
            if uv:
                _run_checked([uv, "pip", "install", "--python", str(py), *pkgs], cwd=d, timeout=900)
            else:
                _run_checked([str(py), "-m", "pip", "install", "-U", *pkgs], cwd=d, timeout=900)
            if not qwen3_installed():
                raise ProjectError("mlx-audio kuruldu ancak import edilemedi.")
            _set_install_state(state_key, installing=False, error=None, message="Hazır (0 CU · MLX)")
        elif state_key == "seed_vc":
            d = seed_vc_dir()
            d.parent.mkdir(parents=True, exist_ok=True)
            if not (d / "inference.py").is_file():
                _set_install_state(state_key, message="Plachtaa/seed-vc deposu indiriliyor…")
                git = shutil.which("git")
                if not git:
                    raise ProjectError("git bulunamadı. Xcode Command Line Tools kurulu olmalı.")
                if d.exists():
                    shutil.rmtree(d)
                _run_checked([git, "clone", "--depth", "1", SEED_VC_REPO, str(d)], timeout=300)
            py = seed_vc_python()
            if not py.is_file():
                _set_install_state(state_key, message="Seed-VC Python 3.10 ortamı kuruluyor…")
                if uv:
                    _run_checked([uv, "venv", str(d / ".venv"), "--python", "3.10"], cwd=d, timeout=180)
                else:
                    _run_checked([sys.executable, "-m", "venv", str(d / ".venv")], cwd=d, timeout=180)
            _set_install_state(state_key, message="Seed-VC bağımlılıkları (PyTorch MPS) kuruluyor…")
            req_file = d / ("requirements-mac.txt" if sys.platform == "darwin" else "requirements.txt")
            if not req_file.is_file():
                req_file = d / "requirements.txt"
            install_req = req_file
            if sys.platform == "darwin" and req_file.is_file():
                cleaned_lines: list[str] = []
                for raw_line in req_file.read_text(encoding="utf-8").splitlines():
                    s = raw_line.strip()
                    if not s or s.startswith("#") or s.startswith("--extra-index-url"):
                        continue
                    if s.startswith(("torch ", "torchvision ", "torchaudio ")):
                        cleaned_lines.append(s.split()[0])
                    else:
                        cleaned_lines.append(s)
                sanitized = d / "requirements-studio-mac.txt"
                sanitized.write_text("\n".join(cleaned_lines) + "\n", encoding="utf-8")
                install_req = sanitized
            if uv:
                _run_checked([uv, "pip", "install", "--python", str(py), "-r", str(install_req)], cwd=d, timeout=1200)
            else:
                _run_checked([str(py), "-m", "pip", "install", "-r", str(install_req)], cwd=d, timeout=1200)
            if not seed_vc_installed():
                raise ProjectError("Seed-VC kuruldu ancak torch/inference.py doğrulanamadı.")
            _set_install_state(state_key, installing=False, error=None, message="Hazır (0 CU · MPS · v2)")
    except Exception as e:
        _set_install_state(state_key, installing=False, error=str(e), message=f"Kurulum hatası: {str(e)[:180]}")
        raise
    return local_engines_status()[engine]


def start_install_engine(engine: str) -> dict[str, Any]:
    if engine not in LOCAL_ENGINES:
        raise ProjectError(f"Bilinmeyen yerel ses motoru: {engine}")
    state_key = "qwen3_tts" if engine in ("qwen3_tts", "chatterbox") else engine
    with _INSTALL_LOCK:
        if (_INSTALL_STATE.get(state_key) or {}).get("installing"):
            return local_engines_status()[engine]
        _INSTALL_STATE[state_key] = {"installing": True, "error": None, "message": "Kurulum başlatılıyor…"}

    def _worker() -> None:
        try:
            install_engine_sync(engine)
        except Exception:
            pass

    threading.Thread(target=_worker, name=f"install-{engine}", daemon=True).start()
    return local_engines_status()[engine]


def _resolve_audio_path(project_dir: Path, path_str: str, label: str) -> Path:
    raw = str(path_str or "").strip()
    if not raw:
        raise ProjectError(f"{label} yolu boş olamaz.")
    p = Path(raw).expanduser()
    if not p.is_absolute():
        p = (project_dir / raw).resolve()
    if not p.is_file():
        raise ProjectError(f"{label} bulunamadı: {raw}")
    return p


def _normalize_wav_ffmpeg(src: Path, dest: Path, sample_rate: int = 48000, *, pad_lead_s: float = 0.0) -> float:
    ffmpeg = shutil.which("ffmpeg") or ("/opt/homebrew/bin/ffmpeg" if Path("/opt/homebrew/bin/ffmpeg").is_file() else None)
    dest.parent.mkdir(parents=True, exist_ok=True)
    if ffmpeg:
        filters: list[str] = ["alimiter=limit=0.89:attack=2:release=40"]
        if pad_lead_s > 0.0:
            ms = int(round(pad_lead_s * 1000))
            filters.append(f"adelay={ms}|{ms}")
        _run_checked(
            [
                ffmpeg, "-y", "-i", str(src),
                "-af", ",".join(filters),
                "-vn", "-ac", "1", "-ar", str(sample_rate),
                "-c:a", "pcm_s16le", str(dest),
            ],
            timeout=120,
        )
    else:
        shutil.copy2(src, dest)
    with wave.open(str(dest), "rb") as wf:
        return round(wf.getnframes() / float(wf.getframerate() or sample_rate), 3)


def inspect_audio_quality(wav_path: Path) -> dict[str, Any]:
    """0 CU yerel ses ön-kontrolü: süre, başlangıç sessizliği, kırpma ve tahmini SNR uyarıları."""
    import numpy as np

    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        ch = wf.getnchannels()
        nf = wf.getnframes()
        raw = wf.readframes(nf)
    arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        arr = arr.reshape(-1, ch).mean(axis=1)
    dur = len(arr) / float(sr or 1)
    peak = float(np.max(np.abs(arr))) if len(arr) else 0.0
    win = max(1, int(sr * 0.05))
    rms_vals = [float(np.sqrt(np.mean(arr[i : i + win] ** 2))) for i in range(0, max(1, len(arr) - win + 1), win)]
    lead_silence_s = 0.0
    for r in rms_vals:
        if r > 0.015:
            break
        lead_silence_s += 0.05
    warnings: list[str] = []
    if dur < 1.0:
        warnings.append(f"Ses çok kısa ({dur:.1f} sn).")
    if peak >= 0.98:
        warnings.append("Seste kırpma (clipping) riski var (peak >= -0.2 dBFS).")
    if lead_silence_s < 0.20:
        warnings.append(f"Başlangıç sessizliği kısa ({lead_silence_s:.2f} sn); Video AudioLock'ta ilk hece kesilebilir.")
    return {
        "duration_s": round(dur, 3),
        "sample_rate": sr,
        "peak": round(peak, 4),
        "lead_silence_s": round(lead_silence_s, 2),
        "warnings": warnings,
    }


def synthesize_chatterbox(
    project_dir: str | Path,
    text: str,
    *,
    output_id: str = "chatterbox_voice",
    lang: str = "tr",
    ref_audio: Optional[str] = None,
    model: Optional[str] = None,
    exaggeration: float = 0.55,
    cfg_scale: float = 0.5,
    sample_rate: int = 48000,
    speed: Optional[float] = None,
    pad_lead_s: float = 0.30,
) -> dict[str, Any]:
    """Chatterbox Multilingual v3 (mlx-audio) ile Apple Silicon MLX üzerinde resmi Türkçe + 22 dil ses klonlama."""
    clean_text = " ".join((text or "").split()).strip()
    if not clean_text:
        raise ProjectError("Seslendirme metni boş olamaz.")
    if not chatterbox_installed():
        raise ProjectError(
            "Chatterbox Multilingual (mlx-audio) kurulu değil. Voice Studio'daki 'Kur' düğmesiyle 1 tıkla kurabilirsiniz."
        )
    root = Path(project_dir)
    ensure_layout(root)
    cid = _SAFE_ID_RE.sub("_", (output_id or "chatterbox_voice").strip()).strip("_")[:48] or "chatterbox_voice"
    rel = f"04_assets/audio/{cid}.wav"
    dest = root / rel
    model_id = (model or "").strip() or CHATTERBOX_DEFAULT_MODEL
    target_sr = 48000 if int(sample_rate or 48000) >= 44100 else 16000
    lang_code = (lang or "tr").strip().lower()[:2]
    if lang_code not in ("ar", "da", "de", "el", "en", "es", "fi", "fr", "he", "hi", "it", "ja", "ko", "ms", "nl", "no", "pl", "pt", "ru", "sv", "sw", "tr", "zh"):
        lang_code = "tr"

    if not ref_audio or not str(ref_audio).strip():
        raise ProjectError(
            "Chatterbox Multilingual v3 ses klonlama için 3–15 sn'lik bir referans ses dosyası (ref_audio) gerektirir."
        )
    ref_path = _resolve_audio_path(root, ref_audio, "Referans ses")

    with tempfile.TemporaryDirectory(prefix="chatterbox_mlx_") as td:
        td_path = Path(td)
        cmd = [
            str(qwen3_python()),
            "-m", "mlx_audio.tts.generate",
            "--model", model_id,
            "--text", clean_text,
            "--lang_code", lang_code,
            "--exaggeration", str(round(max(0.0, min(1.5, float(exaggeration))), 2)),
            "--cfg_scale", str(round(max(0.1, min(1.5, float(cfg_scale))), 2)),
            "--file_prefix", str(td_path / "out"),
            "--audio_format", "wav",
        ]
        if ref_path is not None:
            ref_wav = td_path / "ref_clean.wav"
            _normalize_wav_ffmpeg(ref_path, ref_wav, sample_rate=24000)
            cmd.extend(["--ref_audio", str(ref_wav)])
        if speed is not None and 0.5 <= float(speed) <= 2.0:
            cmd.extend(["--speed", str(round(float(speed), 2))])

        _run_checked(cmd, cwd=td_path, timeout=600)
        wavs = sorted(td_path.glob("out*.wav"))
        if not wavs:
            raise ProjectError("Chatterbox Multilingual çıktı WAV dosyası oluşturmadı.")
        dur = _normalize_wav_ffmpeg(wavs[0], dest, sample_rate=target_sr, pad_lead_s=max(0.0, float(pad_lead_s)))
    qc = inspect_audio_quality(dest)

    return {
        "path": rel,
        "abs_path": str(dest),
        "duration_s": dur,
        "sample_rate": target_sr,
        "bytes": dest.stat().st_size,
        "engine": "chatterbox",
        "model": model_id,
        "lang": lang_code,
        "voice": ref_path.name if ref_path else "default",
        "ref_audio": str(ref_audio) if ref_audio else None,
        "text": clean_text,
        "qc": qc,
    }


def synthesize_qwen3_tts(
    project_dir: str | Path,
    text: str,
    *,
    output_id: str = "qwen3_voice",
    ref_audio: Optional[str] = None,
    ref_text: Optional[str] = None,
    voice: Optional[str] = None,
    model: Optional[str] = None,
    sample_rate: int = 48000,
    speed: Optional[float] = None,
    pad_lead_s: float = 0.30,
) -> dict[str, Any]:
    """Qwen3-TTS (mlx-audio) ile Apple Silicon MLX üzerinde 0 CU ses klonlama / sentez (EN + 9 resmi dil)."""
    clean_text = " ".join((text or "").split()).strip()
    if not clean_text:
        raise ProjectError("Seslendirme metni boş olamaz.")
    if not qwen3_installed():
        raise ProjectError(
            "Qwen3-TTS (mlx-audio) kurulu değil. Voice Studio'daki 'Kur' düğmesiyle 1 tıkla kurabilirsiniz."
        )
    root = Path(project_dir)
    ensure_layout(root)
    cid = _SAFE_ID_RE.sub("_", (output_id or "qwen3_voice").strip()).strip("_")[:48] or "qwen3_voice"
    rel = f"04_assets/audio/{cid}.wav"
    dest = root / rel
    model_id = (model or "").strip() or QWEN3_DEFAULT_MODEL
    target_sr = 48000 if int(sample_rate or 48000) >= 44100 else 16000

    ref_path: Optional[Path] = None
    if ref_audio and str(ref_audio).strip():
        ref_path = _resolve_audio_path(root, ref_audio, "Referans ses")

    with tempfile.TemporaryDirectory(prefix="qwen3_tts_") as td:
        td_path = Path(td)
        cmd = [
            str(qwen3_python()),
            "-m", "mlx_audio.tts.generate",
            "--model", model_id,
            "--text", clean_text,
            "--file_prefix", str(td_path / "out"),
            "--audio_format", "wav",
        ]
        if ref_path is not None:
            ref_wav = td_path / "ref_clean.wav"
            _normalize_wav_ffmpeg(ref_path, ref_wav, sample_rate=24000)
            cmd.extend(["--ref_audio", str(ref_wav)])
            if ref_text and str(ref_text).strip():
                cmd.extend(["--ref_text", str(ref_text).strip()])
        elif voice and str(voice).strip() and str(voice).strip().lower() not in ("default", "__default__", "auto"):
            cmd.extend(["--voice", str(voice).strip()])
        if speed is not None and 0.5 <= float(speed) <= 2.0:
            cmd.extend(["--speed", str(round(float(speed), 2))])

        _run_checked(cmd, cwd=td_path, timeout=600)
        wavs = sorted(td_path.glob("out*.wav"))
        if not wavs:
            raise ProjectError("Qwen3-TTS çıktı WAV dosyası oluşturmadı.")
        dur = _normalize_wav_ffmpeg(wavs[0], dest, sample_rate=target_sr, pad_lead_s=max(0.0, float(pad_lead_s)))
    qc = inspect_audio_quality(dest)

    return {
        "path": rel,
        "abs_path": str(dest),
        "duration_s": dur,
        "sample_rate": target_sr,
        "bytes": dest.stat().st_size,
        "engine": "qwen3_tts",
        "model": model_id,
        "voice": ref_path.name if ref_path else (voice or "default"),
        "ref_audio": str(ref_audio) if ref_audio else None,
        "text": clean_text,
        "qc": qc,
    }


def convert_voice_seed_vc(
    project_dir: str | Path,
    source_audio: str,
    target_audio: str,
    *,
    output_id: str = "voice_converted",
    version: str = "v2",
    diffusion_steps: int = 25,
    length_adjust: float = 1.0,
    inference_cfg_rate: float = 0.7,
    intelligibility_cfg_rate: float = 0.7,
    similarity_cfg_rate: float = 0.7,
    convert_style: bool = False,
    f0_condition: bool = False,
    auto_f0_adjust: bool = True,
    semi_tone_shift: int = 0,
    sample_rate: int = 48000,
    pad_lead_s: float = 0.30,
) -> dict[str, Any]:
    """Seed-VC v2/v1 (Speech-to-Speech): gerçek insan konuşmasını hedef ses kimliğine dönüştürür (0 CU)."""
    if not seed_vc_installed():
        raise ProjectError(
            "Seed-VC kurulu değil. Voice Studio'daki 'Seed-VC Kur' düğmesiyle 1 tıkla kurabilirsiniz."
        )
    root = Path(project_dir)
    ensure_layout(root)
    src_path = _resolve_audio_path(root, source_audio, "Kaynak konuşma kaydı")
    tgt_path = _resolve_audio_path(root, target_audio, "Hedef ses örneği")

    cid = _SAFE_ID_RE.sub("_", (output_id or "voice_converted").strip()).strip("_")[:48] or "voice_converted"
    rel = f"04_assets/audio/{cid}.wav"
    dest = root / rel
    target_sr = 48000 if int(sample_rate or 48000) >= 44100 else 16000
    steps = max(5, min(100, int(diffusion_steps or 25)))
    shift = max(-24, min(24, int(semi_tone_shift or 0)))

    # v2 en dogal sonucu verir; ancak kullanici explicit yarim-ton kaydirma (semi_tone_shift != 0)
    # veya f0_condition isterse bu parametreleri destekleyen v1 (inference.py) kullanilir.
    use_v2 = (str(version or "v2").lower() != "v1") and seed_vc_has_v2() and shift == 0 and not f0_condition

    with tempfile.TemporaryDirectory(prefix="seed_vc_") as td:
        td_path = Path(td)
        src_wav = td_path / "source.wav"
        tgt_wav = td_path / "target.wav"
        out_dir = td_path / "out"
        out_dir.mkdir(parents=True, exist_ok=True)
        _normalize_wav_ffmpeg(src_path, src_wav, sample_rate=24000)
        _normalize_wav_ffmpeg(tgt_path, tgt_wav, sample_rate=24000)

        if use_v2:
            cmd = [
                str(seed_vc_python()),
                str(seed_vc_dir() / "inference_v2.py"),
                "--source", str(src_wav),
                "--target", str(tgt_wav),
                "--output", str(out_dir),
                "--diffusion-steps", str(steps),
                "--length-adjust", str(round(float(length_adjust or 1.0), 2)),
                "--intelligibility-cfg-rate", str(round(float(intelligibility_cfg_rate or 0.7), 2)),
                "--similarity-cfg-rate", str(round(float(similarity_cfg_rate or 0.7), 2)),
                "--convert-style", "True" if convert_style else "False",
            ]
        else:
            cmd = [
                str(seed_vc_python()),
                str(seed_vc_dir() / "inference.py"),
                "--source", str(src_wav),
                "--target", str(tgt_wav),
                "--output", str(out_dir),
                "--diffusion-steps", str(steps),
                "--length-adjust", str(round(float(length_adjust or 1.0), 2)),
                "--inference-cfg-rate", str(round(float(inference_cfg_rate or 0.7), 2)),
                "--f0-condition", "True" if f0_condition else "False",
                "--auto-f0-adjust", "True" if auto_f0_adjust else "False",
                "--semi-tone-shift", str(shift),
            ]
        _run_checked(cmd, cwd=seed_vc_dir(), timeout=600)
        wavs = sorted(out_dir.glob("*.wav"))
        if not wavs:
            raise ProjectError("Seed-VC çıktı WAV dosyası oluşturmadı.")
        dur = _normalize_wav_ffmpeg(wavs[0], dest, sample_rate=target_sr, pad_lead_s=max(0.0, float(pad_lead_s)))
    qc = inspect_audio_quality(dest)

    return {
        "path": rel,
        "abs_path": str(dest),
        "duration_s": dur,
        "sample_rate": target_sr,
        "bytes": dest.stat().st_size,
        "engine": "seed_vc",
        "version": "v2" if use_v2 else "v1",
        "source_audio": str(source_audio),
        "target_audio": str(target_audio),
        "diffusion_steps": steps,
        "semi_tone_shift": shift,
        "convert_style": bool(convert_style),
        "qc": qc,
    }
