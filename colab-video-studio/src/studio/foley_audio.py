"""0 CU Yerel Video→Ses Foley Motoru (`hkchengrex/MMAudio` · Apple Silicon MPS).

Üretilmiş bir MP4 videonun karelerini izleyerek sahneye %100 senkron gerçek ortam ve foley sesleri
(karton kutu sesi, ahşap masa dokunuşu, puzzle parçası tıkırtısı, hafif şömine çıtırtısı, oda havası)
üretir ve mevcut konuşma kanalıyla (konuşma sırasında foley'i otomatik kısarak) birleştirir.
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
from pathlib import Path
from typing import Any, Optional

from .project import ProjectError, ensure_layout

MMAUDIO_REPO = "https://github.com/hkchengrex/MMAudio.git"
DEFAULT_VARIANT = "large_44k_v2"
_SAFE_ID_RE = re.compile(r"[^A-Za-z0-9_\-]")

_LOCK = threading.Lock()
_STATE: dict[str, Any] = {}


def _engines_root() -> Path:
    base = os.environ.get("STUDIO_HOME", "").strip()
    root = Path(base).expanduser() if base else (Path.home() / ".colab-video-studio")
    return root / "engines"


def mmaudio_dir() -> Path:
    return _engines_root() / "mmaudio"


def mmaudio_python() -> Path:
    if sys.platform == "win32":
        return mmaudio_dir() / ".venv" / "Scripts" / "python.exe"
    return mmaudio_dir() / ".venv" / "bin" / "python"


def _find_uv() -> Optional[str]:
    found = shutil.which("uv")
    if found:
        return found
    for cand in (Path.home() / ".local" / "bin" / "uv", Path("/opt/homebrew/bin/uv"), Path("/usr/local/bin/uv")):
        if cand.is_file():
            return str(cand)
    return None


def mmaudio_installed() -> bool:
    d = mmaudio_dir()
    py = mmaudio_python()
    if not (d / "demo.py").is_file() or not py.is_file():
        return False
    try:
        cp = subprocess.run([str(py), "-c", "import mmaudio, torch"], capture_output=True, text=True, timeout=15)
        return cp.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def mmaudio_status() -> dict[str, Any]:
    with _LOCK:
        st = dict(_STATE)
    ok = mmaudio_installed()
    return {
        "id": "mmaudio",
        "label": "MMAudio v2 (Video→Ses Otomatik Foley · 0 CU · MPS)",
        "installed": ok,
        "installing": bool(st.get("installing", False)),
        "message": st.get("message") or ("Hazır (0 CU · MPS)" if ok else "Kurulu değil (1 tıkla kurulur)"),
        "error": st.get("error"),
        "dir": str(mmaudio_dir()),
        "python": str(mmaudio_python()),
        "default_variant": DEFAULT_VARIANT,
        "repo": MMAUDIO_REPO,
    }


def _run_checked(cmd: list[str], cwd: Optional[Path] = None, timeout: int = 1200) -> str:
    cp = subprocess.run(
        cmd, cwd=str(cwd) if cwd else None, capture_output=True, text=True,
        encoding="utf-8", errors="replace", timeout=timeout,
    )
    if cp.returncode != 0:
        tail = ((cp.stdout or "") + "\n" + (cp.stderr or "")).strip()[-1000:]
        raise ProjectError(f"MMAudio komutu başarısız ({cmd[0]}): {tail}")
    return cp.stdout or ""


def install_mmaudio_sync() -> dict[str, Any]:
    uv = _find_uv()
    with _LOCK:
        _STATE.update(installing=True, error=None, message="MMAudio deposu hazırlanıyor…", started_at=time.time())
    try:
        d = mmaudio_dir()
        d.parent.mkdir(parents=True, exist_ok=True)
        if not (d / "demo.py").is_file():
            git = shutil.which("git")
            if not git:
                raise ProjectError("git bulunamadı.")
            if d.exists():
                shutil.rmtree(d)
            _run_checked([git, "clone", "--depth", "1", MMAUDIO_REPO, str(d)], timeout=300)
        py = mmaudio_python()
        if not py.is_file():
            with _LOCK:
                _STATE["message"] = "Python 3.11 sanal ortamı kuruluyor…"
            if uv:
                _run_checked([uv, "venv", str(d / ".venv"), "--python", "3.11"], cwd=d, timeout=180)
            else:
                _run_checked([sys.executable, "-m", "venv", str(d / ".venv")], cwd=d, timeout=180)
        with _LOCK:
            _STATE["message"] = "MMAudio + PyTorch MPS kuruluyor…"
        if uv:
            _run_checked([uv, "pip", "install", "--python", str(py), "torch", "torchvision", "torchaudio"], cwd=d, timeout=900)
            _run_checked([uv, "pip", "install", "--python", str(py), "-e", "."], cwd=d, timeout=900)
        else:
            _run_checked([str(py), "-m", "pip", "install", "torch", "torchvision", "torchaudio"], cwd=d, timeout=900)
            _run_checked([str(py), "-m", "pip", "install", "-e", "."], cwd=d, timeout=900)
        if not mmaudio_installed():
            raise ProjectError("MMAudio kuruldu ancak doğrulanamadı.")
        with _LOCK:
            _STATE.update(installing=False, error=None, message="Hazır (0 CU · MPS)")
    except Exception as e:
        with _LOCK:
            _STATE.update(installing=False, error=str(e), message=f"Kurulum hatası: {str(e)[:180]}")
        raise
    return mmaudio_status()


def start_install_mmaudio() -> dict[str, Any]:
    with _LOCK:
        if _STATE.get("installing"):
            return mmaudio_status()
        _STATE.update(installing=True, error=None, message="MMAudio kurulumu başlatılıyor…")

    def _w() -> None:
        try:
            install_mmaudio_sync()
        except Exception:
            pass

    threading.Thread(target=_w, name="install-mmaudio", daemon=True).start()
    return mmaudio_status()


def _probe_duration(media_path: Path) -> float:
    ffprobe = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
    cp = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(media_path)],
        capture_output=True, text=True, timeout=15, check=True,
    )
    return max(0.5, float(cp.stdout.strip()))


def generate_video_foley(
    project_dir: str | Path,
    video_path: str,
    *,
    prompt: str = "natural indoor room ambiance, subtle object handling foley",
    negative_prompt: str = "music, singing, speech, voice, loud noise, distortion",
    variant: str = DEFAULT_VARIANT,
    foley_volume: float = 0.28,
    mix_into_video: bool = True,
    output_id: Optional[str] = None,
) -> dict[str, Any]:
    """MMAudio ile videoya %100 senkron foley WAV üretir ve isteğe bağlı videodaki konuşmayla dengeli birleştirir (0 CU)."""
    if not mmaudio_installed():
        raise ProjectError("MMAudio kurulu değil. Önce 'MMAudio Kur' ile 1 tıkla kurun.")

    root = Path(project_dir)
    ensure_layout(root)
    vp = Path(video_path).expanduser()
    if not vp.is_absolute():
        vp = (root / video_path).resolve()
    if not vp.is_file():
        raise ProjectError(f"Video dosyası bulunamadı: {video_path}")

    dur = round(_probe_duration(vp), 2)
    cid = _SAFE_ID_RE.sub("_", (output_id or f"{vp.stem}_foley").strip()).strip("_")[:56] or "foley"
    foley_rel = f"04_assets/audio/{cid}.wav"
    foley_dest = root / foley_rel
    foley_dest.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"

    # Apple Silicon MPS destekli temiz MMAudio runner (demo.py'deki CUDA sabitlemesini asar)
    runner = r"""
import sys, os, torch, torchaudio
from pathlib import Path
from mmaudio.eval_utils import ModelConfig, all_model_cfg, generate, load_video, make_video, setup_eval_logging
from mmaudio.model.flow_matching import FlowMatching
from mmaudio.model.networks import MMAudio, get_my_mmaudio
from mmaudio.model.utils.features_utils import FeaturesUtils

video_p, prompt, neg_prompt, variant, dur_s, out_wav = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], float(sys.argv[5]), sys.argv[6]
device = "cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu")
dtype = torch.float32 if device == "mps" else torch.bfloat16

model_cfg: ModelConfig = all_model_cfg[variant]
model_cfg.download_if_needed()
net: MMAudio = get_my_mmaudio(model_cfg.model_name).to(device, dtype).eval()
net.load_weights(torch.load(model_cfg.model_path, map_location=device, weights_only=True))
fm = FlowMatching(min_sigma=0, inference_mode="euler", num_steps=25)
fu = FeaturesUtils(
    tod_vae_ckpt=model_cfg.vae_path,
    synchformer_ckpt=model_cfg.synchformer_ckpt,
    enable_conditions=True,
    mode=model_cfg.mode,
    bigvgan_vocoder_ckpt=model_cfg.bigvgan_16k_path,
    need_vae_encoder=False,
).to(device, dtype).eval()

vi = load_video(Path(video_p), dur_s)
clip_frames = vi.clip_frames.unsqueeze(0)
sync_frames = vi.sync_frames.unsqueeze(0)
dur_actual = vi.duration_sec
net.update_seq_lengths(
    int(dur_actual * model_cfg.latent_seq_len / 8.0) if hasattr(model_cfg, "latent_seq_len") else model_cfg.seq_cfg.latent_seq_len,
    clip_frames.shape[1],
    sync_frames.shape[1],
)
audios = generate(
    clip_frames, sync_frames, [prompt], negative_text=[neg_prompt],
    feature_utils=fu, net=net, fm=fm, rng=torch.Generator(device=device).manual_seed(42),
    cfg_strength=4.5,
)
audio = audios.float().cpu()[0]
torchaudio.save(out_wav, audio.unsqueeze(0) if audio.ndim == 1 else audio, model_cfg.seq_cfg.sampling_rate)
print("MMAUDIO_OK:", out_wav)
"""
    with tempfile.TemporaryDirectory(prefix="mmaudio_") as td:
        raw_foley = Path(td) / "raw_foley.wav"
        _run_checked(
            [str(mmaudio_python()), "-c", runner, str(vp), prompt, negative_prompt, variant, str(dur), str(raw_foley)],
            cwd=mmaudio_dir(), timeout=600,
        )
        _run_checked(
            [ffmpeg, "-y", "-i", str(raw_foley), "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", str(foley_dest)],
            timeout=60,
        )

    out: dict[str, Any] = {
        "foley_audio": foley_rel,
        "abs_foley_audio": str(foley_dest),
        "duration_s": dur,
        "variant": variant,
        "prompt": prompt,
    }

    if mix_into_video:
        mixed_rel = f"05_outputs/renders/{vp.stem}_foley.mp4"
        mixed_dest = root / mixed_rel
        mixed_dest.parent.mkdir(parents=True, exist_ok=True)
        vol = max(0.05, min(1.0, float(foley_volume)))
        # Konusma aktifken foley'i yumusakca kisan sidechaincompress + temiz 48k AAC
        fc = (
            f"[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono,asplit=2[sp1][sp2];"
            f"[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono,volume={vol:.2f}[fol];"
            f"[fol][sp2]sidechaincompress=threshold=0.04:ratio=4:attack=15:release=220[fol_duck];"
            f"[sp1][fol_duck]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.90[aout]"
        )
        _run_checked(
            [
                ffmpeg, "-y", "-i", str(vp), "-i", str(foley_dest),
                "-filter_complex", fc, "-map", "0:v:0", "-map", "[aout]",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", str(mixed_dest),
            ],
            timeout=120,
        )
        out["mixed_video"] = mixed_rel
        out["abs_mixed_video"] = str(mixed_dest)
    return out
