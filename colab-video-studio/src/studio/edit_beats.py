"""C13b — Şarkıya Senkron Kurgu (Vuruş Tespiti & Klip Kesimi Hizalama, 0 CU).

`librosa` kuruluysa librosa.beat.beat_track kullanılır; aksi hâlde ek paket gerektirmeden
yerleşik `ffmpeg` + `numpy` + `scipy.signal` spektral akı (spectral flux) & otokorelasyon
vuruş takipçisi çalışır.
"""
from __future__ import annotations

import importlib.util
import shutil
import subprocess
from pathlib import Path
from typing import Iterable

from .project import ProjectError


def _builtin_dsp_available() -> bool:
    return (
        importlib.util.find_spec("numpy") is not None
        and importlib.util.find_spec("scipy.signal") is not None
        and shutil.which("ffmpeg") is not None
    )


def beats_available() -> bool:
    """`librosa` veya yerleşik (numpy + scipy + ffmpeg) vuruş tespiti kullanılabilir mi."""
    return importlib.util.find_spec("librosa") is not None or _builtin_dsp_available()


def _detect_beats_builtin(audio_path: Path) -> list[float]:
    import numpy as np  # type: ignore
    from scipy.signal import find_peaks  # type: ignore

    sr = 22050
    hop = 512
    win = 1024
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise ProjectError("Vuruş tespiti için 'ffmpeg' kurulu ve PATH'te olmalı.")

    cp = subprocess.run(
        [ffmpeg, "-v", "error", "-i", str(audio_path), "-ac", "1", "-ar", str(sr), "-f", "f32le", "pipe:1"],
        capture_output=True,
        timeout=60,
    )
    if cp.returncode != 0:
        err = (cp.stderr or b"").decode("utf-8", "replace").strip()[-240:]
        raise ProjectError(f"Müzik okunamadı ({audio_path.name}): {err}")
    y = np.frombuffer(cp.stdout, dtype=np.float32)
    if y.size < win * 2 or float(np.max(np.abs(y))) < 1e-6:
        return []

    n_frames = 1 + (y.size - win) // hop
    if n_frames < 8:
        return []
    strides = (y.strides[0] * hop, y.strides[0])
    frames = np.lib.stride_tricks.as_strided(y, shape=(n_frames, win), strides=strides)
    window = np.hanning(win).astype(np.float32)
    mag = np.abs(np.fft.rfft(frames * window, axis=1))
    log_mag = np.log1p(10.0 * mag)
    flux = np.maximum(0.0, np.diff(log_mag, axis=0)).mean(axis=1)
    if flux.size < 6 or float(np.std(flux)) < 1e-7:
        return []

    # Hafif 3-noktalı yumuşatma + merkezleme
    kernel = np.array([0.25, 0.5, 0.25], dtype=np.float64)
    onset = np.convolve(flux.astype(np.float64), kernel, mode="same")
    std = float(np.std(onset))
    if std < 1e-7:
        return []
    onset_z = (onset - float(np.mean(onset))) / std

    # 60..180 BPM aralığında otokorelasyon ile baskın vuruş periyodunu bul
    fps_env = sr / hop
    min_lag = max(2, int(round(fps_env * 60.0 / 180.0)))
    max_lag = min(onset_z.size // 2, int(round(fps_env * 60.0 / 60.0)))
    if max_lag > min_lag:
        ac = np.correlate(onset_z, onset_z, mode="full")[onset_z.size - 1 :]
        best_lag = int(min_lag + np.argmax(ac[min_lag : max_lag + 1]))
    else:
        best_lag = max(2, int(round(fps_env * 0.5)))  # ~120 BPM varsayılanı

    min_dist = max(2, int(round(best_lag * 0.72)))
    peaks, _ = find_peaks(onset_z, distance=min_dist, prominence=0.35)
    # Eğer çok az peak çıkarsa prominence'i biraz düşür
    if peaks.size < 2:
        peaks, _ = find_peaks(onset_z, distance=min_dist, height=0.25)
    times = ((peaks + 1) * hop) / float(sr)
    return [round(float(t), 3) for t in times if float(t) >= 0.0]


def detect_beats(audio_path: str | Path) -> list[float]:
    """Ses dosyasındaki müzik vuruş zamanlarını saniye cinsinden listeler."""
    p = Path(audio_path)
    if not p.is_file():
        raise ProjectError(f"Müzik dosyası bulunamadı: {p.name}")
    if importlib.util.find_spec("librosa") is not None:
        import librosa  # type: ignore

        y, sr = librosa.load(str(p), mono=True)
        _, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
        times = librosa.frames_to_time(beat_frames, sr=sr)
        return [round(float(t), 3) for t in times if float(t) >= 0.0]
    if _builtin_dsp_available():
        return _detect_beats_builtin(p)
    raise ProjectError("Şarkıya senkron vuruş tespiti için 'librosa' veya 'numpy + scipy + ffmpeg' kurulu olmalı.")


def align_clip_durations_to_beats(
    durations: Iterable[float],
    beats: Iterable[float],
    *,
    min_clip_s: float = 1.0,
    max_snap_s: float = 0.45,
) -> list[float]:
    """Klip sürelerini yalnızca kısaltarak (uzatmadan) kümülatif kesim noktalarını en yakın vuruşa oturtur."""
    durs = [max(0.1, float(d)) for d in durations]
    beat_list = sorted(float(b) for b in beats if float(b) >= 0.0)
    if len(durs) <= 1 or not beat_list:
        return durs

    aligned: list[float] = []
    elapsed = 0.0
    for idx, orig in enumerate(durs):
        if idx == len(durs) - 1:
            aligned.append(round(orig, 3))
            break
        orig_end = elapsed + orig
        # Klibi uzatamayacagimiz icin yalniz <= orig_end ve [min_clip_s, orig] araligindaki vuruslara hizala
        candidates = [
            b
            for b in beat_list
            if (elapsed + min_clip_s) <= b <= orig_end and (orig_end - b) <= max_snap_s
        ]
        if candidates:
            best_end = max(candidates)
            new_dur = round(best_end - elapsed, 3)
        else:
            new_dur = round(orig, 3)
        aligned.append(new_dur)
        elapsed += new_dur
    return aligned
