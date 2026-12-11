"""0 CU Fiziksel Mekân Akustiği V2 (Gerçek MIT Ölçülmüş Oda IR + De-ASMR + Kafa Hareketi + iPhone Stereo AGC).

Yapay yankı/ekodan farklı olarak 7 aşamalı gerçek akustik fizik zinciri uygular:
  1. Yakın-mikrofon ASMR nefes & ıslak sibilans sönümleme: Sesli harf/ünsüzlere dokunmadan yalnız
     >=110ms süren izole nefes çekişlerini (1/r³ aerodinamik sönümleme) ve 5-12 kHz yakın-mikrofon
     ıslaklığını yumuşatır.
  2. Ağız-Hava mesafe transfer eğrisi: Stüdyo mikrofonunun yakın göğüs bas şişmesini (`proximity`)
     alır, 1m oda projeksiyon gövdesini ve hava tiz emilimini uygular.
  3. Organik konuşmacı kafa hareketi (`head_motion`): Yalnızca doğrudan (`direct`) ses yolunda
     insan ağzı yönelimi (0°..30° off-axis) ve mikro-mesafe nefesi oluşturur; duvar yansımaları sabit kalır.
  4. Gerçek fiziksel MIT Oda IR Konvolüsyonu (CC-BY 4.0 · Traer & McDermott, MIT): Pakette gömülü
     8 gerçek fiziksel mekân ölçümünü (veya `~/.colab-video-studio/ir/` altındaki özel `.wav` IR'leri)
     Faz-Bozmasız Direct / Early (asimetrik pencere+koltuk stereo + ahşap masa yansıması) / Late
     olarak ayırıp tam FFT konvolüsyonla sesi fiziksel olarak odanın içine taşır.
  5. Mekâna özgü organik oda havası (`room_tone`): Statik beyaz gürültü/fan hışırtısı olmadan,
     doğal 1/f^1.7 oda basıncı ve yavaş atmosfer nefesi üretir ve kamera AGC'sinden ÖNCE miksler.
  6. iPhone 16 Pro / Kamera Stereo MEMS Mikrofon + Post-Oda Video AGC: Ses + gerçek oda yansımaları
     + oda havasını birlikte yumuşakça birbirine kaynaklar.
  7. Gerçek 160k AAC-LC Video Ses Cilası (çapraz korelasyonla 0-sample dudak senkronu hizalı!).
"""
from __future__ import annotations

import hashlib
import math
import os
import re
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path
from typing import Any, Optional

import numpy as np
from scipy import signal

from .project import ProjectError, ensure_layout

_SAFE_ID_RE = re.compile(r"[^A-Za-z0-9_\-]")
_BUNDLED_IR_DIR = Path(__file__).resolve().parent / "assets" / "ir"

ROOM_PRESETS: dict[str, dict[str, Any]] = {
    "none": {
        "id": "none",
        "label": "Kuru / Stüdyo (Efekt Yok)",
        "desc": "Ham ses kaydı; mekan akustiği uygulanmaz.",
        "ir_file": None,
        "dims": None,
        "rt60": 0.0,
        "wet_default": 0.0,
        "room_tone_db": -90.0,
    },
    "living_room_phone": {
        "id": "living_room_phone",
        "label": "Oturma Odası · 1m Telefon (UGC Önerilen)",
        "desc": "Gerçek MIT oturma odası ölçümü + ahşap masa yansıması; mobilyalı doğal ev UGC akustiği.",
        "ir_file": "mit_h004_living_room.wav",
        "dims": (4.8, 4.1, 2.75),
        "src_pos": (2.2, 1.5, 1.18),
        "mic_pos": (2.3, 2.55, 1.24),
        "absorption": 0.44,
        "rt60": 0.38,
        "hf_damp": 0.58,
        "wet_default": 0.42,
        "direct_gain": 1.00,
        "early_gain": 0.42,
        "late_gain": 0.24,
        "early_lp_hz": 5200.0,
        "late_lp_hz": 3600.0,
        "table_bounce": 0.07,
        "room_tone_db": -56.0,
        "room_tone_mode": "apartment",
        "hpf_hz": 118,
        "prox_cut_db": -5.0,
        "body_hz": 620.0,
        "body_db": 1.4,
        "air_cut_db": -4.2,
    },
    "living_room_sunlit": {
        "id": "living_room_sunlit",
        "label": "Aydınlık Salon · Geniş Pencere (Doğal UGC)",
        "desc": "Biraz daha ferah ve parlak duvar yansımalı gerçek MIT salon akustiği.",
        "ir_file": "mit_h017_sunlit_living.wav",
        "dims": (5.4, 4.5, 2.85),
        "src_pos": (2.4, 1.6, 1.20),
        "mic_pos": (2.5, 2.70, 1.25),
        "absorption": 0.38,
        "rt60": 0.35,
        "hf_damp": 0.50,
        "wet_default": 0.46,
        "direct_gain": 1.00,
        "early_gain": 0.48,
        "late_gain": 0.28,
        "early_lp_hz": 5800.0,
        "late_lp_hz": 4100.0,
        "table_bounce": 0.07,
        "room_tone_db": -55.5,
        "room_tone_mode": "apartment",
        "hpf_hz": 120,
        "prox_cut_db": -5.0,
        "body_hz": 640.0,
        "body_db": 1.2,
        "air_cut_db": -3.8,
    },
    "bedroom_cozy": {
        "id": "bedroom_cozy",
        "label": "Yatak Odası / Yumuşak Ev Ortamı",
        "desc": "Halı, perde ve tekstil ağırlıklı sıcak, yumuşak ve sıkı gerçek MIT oda ölçümü.",
        "ir_file": "mit_h006_cozy_room.wav",
        "dims": (4.0, 3.6, 2.65),
        "src_pos": (1.8, 1.4, 1.15),
        "mic_pos": (2.0, 2.35, 1.20),
        "absorption": 0.52,
        "rt60": 0.26,
        "hf_damp": 0.65,
        "wet_default": 0.36,
        "direct_gain": 1.00,
        "early_gain": 0.36,
        "late_gain": 0.19,
        "early_lp_hz": 4400.0,
        "late_lp_hz": 3100.0,
        "table_bounce": 0.04,
        "room_tone_db": -58.0,
        "room_tone_mode": "apartment",
        "hpf_hz": 110,
        "prox_cut_db": -4.4,
        "body_hz": 580.0,
        "body_db": 1.1,
        "air_cut_db": -3.8,
    },
    "kitchen_bright": {
        "id": "kitchen_bright",
        "label": "Mutfak / Aydınlık Sert Yüzey",
        "desc": "Tezgâh ve cam/fayans erken yansımalı gerçek MIT mutfak ölçümü.",
        "ir_file": "mit_h012_kitchen_bright.wav",
        "dims": (4.2, 3.4, 2.65),
        "src_pos": (1.8, 1.3, 1.45),
        "mic_pos": (2.1, 2.35, 1.42),
        "absorption": 0.24,
        "rt60": 0.34,
        "hf_damp": 0.35,
        "wet_default": 0.48,
        "direct_gain": 1.00,
        "early_gain": 0.54,
        "late_gain": 0.32,
        "early_lp_hz": 6800.0,
        "late_lp_hz": 4800.0,
        "table_bounce": 0.09,
        "room_tone_db": -54.0,
        "room_tone_mode": "kitchen",
        "hpf_hz": 125,
        "prox_cut_db": -5.4,
        "body_hz": 700.0,
        "body_db": 1.3,
        "air_cut_db": -3.0,
    },
    "office_desk": {
        "id": "office_desk",
        "label": "Çalışma Odası / Masaüstü Vlog",
        "desc": "Stüdyo kuruluğu olmadan net ve dengeli gerçek MIT ofis/masa akustiği.",
        "ir_file": "mit_h009_office_desk.wav",
        "dims": (3.8, 3.3, 2.65),
        "src_pos": (1.6, 1.3, 1.15),
        "mic_pos": (1.7, 2.15, 1.18),
        "absorption": 0.50,
        "rt60": 0.20,
        "hf_damp": 0.55,
        "wet_default": 0.34,
        "direct_gain": 1.00,
        "early_gain": 0.35,
        "late_gain": 0.18,
        "early_lp_hz": 4800.0,
        "late_lp_hz": 3400.0,
        "table_bounce": 0.08,
        "room_tone_db": -58.5,
        "room_tone_mode": "apartment",
        "hpf_hz": 108,
        "prox_cut_db": -4.0,
        "body_hz": 600.0,
        "body_db": 0.9,
        "air_cut_db": -3.4,
    },
    "cafe_ambient": {
        "id": "cafe_ambient",
        "label": "Kafe / Geniş Ahşap Mekân",
        "desc": "Orta-büyük ahşap mekân yansımaları ve sıcak sosyal ortam havası (gerçek MIT ölçümü).",
        "ir_file": "mit_h077_cafe_lounge.wav",
        "dims": (8.5, 6.2, 3.4),
        "src_pos": (3.2, 2.4, 1.25),
        "mic_pos": (3.4, 3.55, 1.28),
        "absorption": 0.32,
        "rt60": 0.40,
        "hf_damp": 0.48,
        "wet_default": 0.50,
        "direct_gain": 1.00,
        "early_gain": 0.50,
        "late_gain": 0.36,
        "early_lp_hz": 5000.0,
        "late_lp_hz": 3500.0,
        "table_bounce": 0.06,
        "room_tone_db": -50.5,
        "room_tone_mode": "cafe",
        "hpf_hz": 128,
        "prox_cut_db": -4.8,
        "body_hz": 660.0,
        "body_db": 1.3,
        "air_cut_db": -3.8,
    },
    "car_interior": {
        "id": "car_interior",
        "label": "Araç İçi (Vlogger / Araba Çekimi)",
        "desc": "Gerçek MIT araç kabini ölçümü + hafif kabin alt frekans atmosferi.",
        "ir_file": "mit_h011_car_cabin.wav",
        "dims": (1.55, 2.1, 1.22),
        "src_pos": (0.45, 0.95, 0.92),
        "mic_pos": (0.78, 0.38, 0.96),
        "absorption": 0.56,
        "rt60": 0.06,
        "hf_damp": 0.65,
        "wet_default": 0.42,
        "direct_gain": 1.00,
        "early_gain": 0.44,
        "late_gain": 0.18,
        "early_lp_hz": 4000.0,
        "late_lp_hz": 2800.0,
        "table_bounce": 0.0,
        "room_tone_db": -48.5,
        "room_tone_mode": "car",
        "hpf_hz": 135,
        "prox_cut_db": -3.6,
        "body_hz": 520.0,
        "body_db": 1.1,
        "air_cut_db": -4.6,
    },
    "outdoor_street": {
        "id": "outdoor_street",
        "label": "Dış Mekân / Açık Hava",
        "desc": "Gerçek MIT açık hava sokak ölçümü; duvar yankısız doğal açık hava mesafe tınısı.",
        "ir_file": "mit_h059_outdoor_street.wav",
        "dims": (18.0, 14.0, 10.0),
        "src_pos": (6.0, 6.0, 1.6),
        "mic_pos": (6.0, 7.2, 1.55),
        "absorption": 0.88,
        "rt60": 0.13,
        "hf_damp": 0.72,
        "wet_default": 0.28,
        "direct_gain": 1.00,
        "early_gain": 0.24,
        "late_gain": 0.10,
        "early_lp_hz": 4200.0,
        "late_lp_hz": 3000.0,
        "table_bounce": 0.0,
        "room_tone_db": -51.0,
        "room_tone_mode": "outdoor",
        "hpf_hz": 145,
        "prox_cut_db": -5.8,
        "body_hz": 720.0,
        "body_db": 1.5,
        "air_cut_db": -4.5,
    },
}

MIC_DISTANCES: dict[str, dict[str, float]] = {
    "close": {
        "direct_mult": 1.05, "early_mult": 0.58, "late_mult": 0.45,
        "prox_mult": 0.45, "hpf_delta": -20.0, "breath_db": -7.0, "head_depth": 0.45,
    },
    "arm": {
        "direct_mult": 1.00, "early_mult": 1.00, "late_mult": 1.00,
        "prox_mult": 1.00, "hpf_delta": 0.0, "breath_db": -11.5, "head_depth": 0.75,
    },
    "room": {
        "direct_mult": 0.86, "early_mult": 1.42, "late_mult": 1.55,
        "prox_mult": 1.30, "hpf_delta": 22.0, "breath_db": -15.0, "head_depth": 0.95,
    },
}

MIC_PROFILES: dict[str, dict[str, Any]] = {
    "iphone_video": {
        "id": "iphone_video",
        "label": "iPhone 16 Pro Video (Stereo · Doğal UGC · Önerilen)",
        "desc": "Modern telefon stereo MEMS karakteri + doğal video AGC + 160k AAC kamera cilası.",
        "hpf_hz": 100,
        "mid_hz": 2000,
        "mid_db": 0.5,
        "hs_hz": 10500,
        "hs_db": -3.5,
        "comp_thresh": -15,
        "comp_ratio": 1.45,
        "comp_makeup": 1.12,
        "tanh_drive": 1.08,
        "aac_kbps": 160,
    },
    "camera_shotgun": {
        "id": "camera_shotgun",
        "label": "Kamera Üstü Mikrofon (Sony ZV-1 / Rode)",
        "desc": "Daha dolgun ve kayıpsız kamera üstü mikrofon tınısı.",
        "hpf_hz": 85,
        "mid_hz": 2800,
        "mid_db": 0.4,
        "hs_hz": 12500,
        "hs_db": -2.0,
        "comp_thresh": -14,
        "comp_ratio": 1.35,
        "comp_makeup": 1.06,
        "tanh_drive": 1.04,
        "aac_kbps": 0,
    },
    "natural_room": {
        "id": "natural_room",
        "label": "Saf Oda Akustiği (Sadece Gerçek IR · Ham)",
        "desc": "Telefon rengi veya AGC olmadan saf gerçek oda konvolüsyonu.",
        "hpf_hz": 75,
        "mid_hz": 2400,
        "mid_db": 0.0,
        "hs_hz": 14000,
        "hs_db": -1.0,
        "comp_thresh": -10,
        "comp_ratio": 1.10,
        "comp_makeup": 1.00,
        "tanh_drive": 1.00,
        "aac_kbps": 0,
    },
}


def _studio_home() -> Path:
    base = os.environ.get("STUDIO_HOME", "").strip()
    return Path(base).expanduser() if base else (Path.home() / ".colab-video-studio")


def custom_ir_dir() -> Path:
    return _studio_home() / "ir"


def _ir_cache_dir() -> Path:
    d = _studio_home() / "ir_cache"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _bundled_ir_path(ir_filename: Optional[str]) -> Optional[Path]:
    if not ir_filename:
        return None
    cand = _BUNDLED_IR_DIR / ir_filename
    return cand if cand.is_file() else None


def list_room_presets() -> dict[str, Any]:
    """Gerçek MIT fiziksel mekan ön-ayarlarını, mikrofon profillerini ve özel IR dosyalarını listeler."""
    presets = [
        {
            "id": v["id"],
            "label": v["label"],
            "desc": v["desc"],
            "rt60": v["rt60"],
            "wet_default": v["wet_default"],
            "real_ir": bool(_bundled_ir_path(v.get("ir_file"))),
        }
        for v in ROOM_PRESETS.values()
    ]
    custom_irs: list[dict[str, str]] = []
    cdir = custom_ir_dir()
    if cdir.is_dir():
        for wav in sorted(cdir.glob("*.wav")):
            custom_irs.append({"id": f"custom:{wav.name}", "label": f"Özel IR · {wav.stem}", "path": str(wav)})
    return {
        "presets": presets,
        "custom_irs": custom_irs,
        "custom_ir_dir": str(cdir),
        "distances": [
            {"id": "close", "label": "Yakın (~40 cm · Yaka / Yakın Vlog)"},
            {"id": "arm", "label": "Normal (~1 m · Telefon Tripod · Önerilen)"},
            {"id": "room", "label": "Uzak (~2 m · Oda İçi Kamera)"},
        ],
        "mic_profiles": [
            {"id": v["id"], "label": v["label"], "desc": v["desc"]}
            for v in MIC_PROFILES.values()
        ],
    }


def _load_wav_mono(path: Path, target_sr: int = 48000, ffmpeg: Optional[str] = None) -> np.ndarray:
    """WAV (veya ffmpeg destekli MP3/M4A/FLAC) sesini float64 mono diziye okur ve target_sr'ye çevirir."""
    if path.suffix.lower() != ".wav":
        ff = ffmpeg or shutil.which("ffmpeg") or ("/opt/homebrew/bin/ffmpeg" if Path("/opt/homebrew/bin/ffmpeg").is_file() else None)
        if not ff:
            raise ProjectError("WAV dışı ses dosyası için ffmpeg gerekli.")
        with tempfile.TemporaryDirectory(prefix="room_dec_") as td:
            tmp_wav = Path(td) / "dec.wav"
            subprocess.run(
                [ff, "-y", "-i", str(path), "-ac", "1", "-ar", str(target_sr), "-c:a", "pcm_s16le", str(tmp_wav)],
                check=True, capture_output=True, timeout=60,
            )
            return _load_wav_mono(tmp_wav, target_sr=target_sr)

    with wave.open(str(path), "rb") as wf:
        sr, ch, n, sw = wf.getframerate(), wf.getnchannels(), wf.getnframes(), wf.getsampwidth()
        raw = wf.readframes(n)
    if sw == 2:
        x = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
    elif sw == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
        v = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        v = np.where(v >= 0x800000, v - 0x1000000, v)
        x = v.astype(np.float64) / 8388608.0
    elif sw == 4:
        x = np.frombuffer(raw, dtype=np.int32).astype(np.float64) / 2147483648.0
    else:
        raise ProjectError(f"Desteklenmeyen WAV bit derinliği: {sw * 8}-bit")
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    if sr != target_sr and len(x) > 0:
        g = math.gcd(sr, target_sr)
        x = signal.resample_poly(x, target_sr // g, sr // g)
    return x


def _save_wav(path: Path, x: np.ndarray, sr: int = 48000) -> None:
    ch = 1 if x.ndim == 1 else int(x.shape[1])
    pcm = (np.clip(x, -0.99, 0.99) * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(ch)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


def _biquad_peak(sig: np.ndarray, sr: int, fc: float, q: float, gain_db: float) -> np.ndarray:
    if abs(gain_db) < 0.05 or fc >= sr * 0.48:
        return sig
    a_amp = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * fc / sr
    alpha = math.sin(w0) / (2.0 * max(0.1, q))
    b = np.array([1.0 + alpha * a_amp, -2.0 * math.cos(w0), 1.0 - alpha * a_amp])
    a = np.array([1.0 + alpha / a_amp, -2.0 * math.cos(w0), 1.0 - alpha / a_amp])
    return signal.lfilter(b / a[0], a / a[0], sig)


def _biquad_highshelf(sig: np.ndarray, sr: int, fc: float, gain_db: float, slope: float = 0.7) -> np.ndarray:
    if abs(gain_db) < 0.05 or fc >= sr * 0.48:
        return sig
    a_amp = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * fc / sr
    alpha = math.sin(w0) / 2.0 * math.sqrt(max(0.01, (a_amp + 1.0 / a_amp) * (1.0 / slope - 1.0) + 2.0))
    c = math.cos(w0)
    sq = 2.0 * math.sqrt(a_amp) * alpha
    b = np.array([
        a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * c + sq),
        -2.0 * a_amp * ((a_amp - 1.0) + (a_amp + 1.0) * c),
        a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * c - sq),
    ])
    a = np.array([
        (a_amp + 1.0) - (a_amp - 1.0) * c + sq,
        2.0 * ((a_amp - 1.0) - (a_amp + 1.0) * c),
        (a_amp + 1.0) - (a_amp - 1.0) * c - sq,
    ])
    return signal.lfilter(b / a[0], a / a[0], sig)


def synthesize_room_ir_wav(preset_id: str, sample_rate: int = 48000) -> Path:
    """Önce gömülü gerçek MIT IR dosyasını döndürür; yoksa 3D Image-Source Method ile 48 kHz IR üretir."""
    cfg = ROOM_PRESETS.get(preset_id)
    if not cfg or not cfg.get("dims"):
        raise ProjectError(f"Geçersiz mekan ön-ayarı: {preset_id}")

    bundled = _bundled_ir_path(cfg.get("ir_file"))
    if bundled is not None and sample_rate == 48000:
        return bundled

    key = hashlib.sha1(f"{preset_id}:{sample_rate}:v2".encode()).hexdigest()[:12]
    out_wav = _ir_cache_dir() / f"ir_{preset_id}_{sample_rate}_{key}.wav"
    if out_wav.is_file() and out_wav.stat().st_size > 1000:
        return out_wav

    if bundled is not None:
        x = _load_wav_mono(bundled, target_sr=sample_rate)
        _save_wav(out_wav, x, sr=sample_rate)
        return out_wav

    lx, ly, lz = cfg["dims"]
    sx, sy, sz = cfg["src_pos"]
    mx, my, mz = cfg["mic_pos"]
    alpha = float(cfg["absorption"])
    rt60 = float(cfg["rt60"])
    hf_damp = float(cfg["hf_damp"])
    refl = math.sqrt(max(0.05, 1.0 - alpha))
    c_sound = 343.0

    ir_len = max(int(sample_rate * max(0.25, rt60 * 1.35)), 4096)
    ir = np.zeros(ir_len, dtype=np.float64)
    ir[0] = 1.0  # direct impulse at t=0

    d0 = math.dist((sx, sy, sz), (mx, my, mz))
    t0 = d0 / c_sound
    order = 3
    for nx in range(-order, order + 1):
        ix = nx * lx + (sx if nx % 2 == 0 else (lx - sx))
        for ny in range(-order, order + 1):
            iy = ny * ly + (sy if ny % 2 == 0 else (ly - sy))
            for nz in range(-order, order + 1):
                if nx == 0 and ny == 0 and nz == 0:
                    continue
                bounces = abs(nx) + abs(ny) + abs(nz)
                if bounces > order:
                    continue
                iz = nz * lz + (sz if nz % 2 == 0 else (lz - sz))
                dist = math.dist((ix, iy, iz), (mx, my, mz))
                delay_s = max(0.0005, (dist / c_sound) - t0)
                idx = int(round(delay_s * sample_rate))
                if 1 <= idx < ir_len:
                    gain = (refl ** bounces) * (d0 / max(dist, 0.25))
                    sign = -1.0 if (bounces % 2 == 1) else 1.0
                    ir[idx] += sign * gain

    rng = np.random.default_rng(int(key[:8], 16))
    t = np.arange(ir_len, dtype=np.float64) / float(sample_rate)
    decay = np.exp(-6.907755 * t / max(0.06, rt60))
    onset = np.clip((t - 0.010) / 0.025, 0.0, 1.0)
    noise = rng.standard_normal(ir_len) * decay * onset * (0.14 if rt60 > 0.15 else 0.05)
    cutoff_hz = max(1800.0, min(sample_rate * 0.42, 9500.0 * (1.0 - 0.65 * hf_damp)))
    b_lp, a_lp = signal.butter(2, cutoff_hz / (sample_rate * 0.5), btype="low")
    tail = signal.lfilter(b_lp, a_lp, noise)

    wet_ir = ir + tail
    pk = float(np.max(np.abs(wet_ir))) or 1.0
    wet_ir = wet_ir / pk * 0.92
    _save_wav(out_wav, wet_ir, sr=sample_rate)
    return out_wav


def _tame_close_mic_breaths(x: np.ndarray, sr: int, atten_db: float = -11.5) -> tuple[np.ndarray, int]:
    """Yalnızca cümleler arası uzun (>=230ms) ve düşük enerjili ASMR nefes çekişlerini yumuşatır.
    Cümle içi kelime sonu t/s/th/k ünsüz kümelerine (40-190ms) KESİNLİKLE dokunmaz.
    """
    if atten_db >= -0.5 or len(x) < int(sr * 0.25):
        return x, 0
    hop = max(1, int(sr * 0.010))
    win = max(4, int(sr * 0.024))
    n_frames = max(1, (len(x) - win) // hop + 1)

    lo_hi = min(850.0, sr * 0.35)
    hi_lo = min(1400.0, sr * 0.36)
    hi_hi = min(11000.0, sr * 0.46)
    x_lo = signal.sosfiltfilt(signal.butter(2, [110.0 / (sr * 0.5), lo_hi / (sr * 0.5)], btype="band", output="sos"), x)
    x_hi = signal.sosfiltfilt(signal.butter(2, [hi_lo / (sr * 0.5), hi_hi / (sr * 0.5)], btype="band", output="sos"), x)

    rms_tot = np.zeros(n_frames, dtype=np.float64)
    rms_lo = np.zeros(n_frames, dtype=np.float64)
    rms_hi = np.zeros(n_frames, dtype=np.float64)
    for i in range(n_frames):
        s = i * hop
        e = s + win
        rms_tot[i] = math.sqrt(float(np.mean(x[s:e] ** 2)) + 1e-12)
        rms_lo[i] = math.sqrt(float(np.mean(x_lo[s:e] ** 2)) + 1e-12)
        rms_hi[i] = math.sqrt(float(np.mean(x_hi[s:e] ** 2)) + 1e-12)

    active = rms_tot[rms_tot > 1e-4]
    if len(active) == 0:
        return x, 0
    speech_ref = float(np.percentile(active, 85))
    rel_db = 20.0 * np.log10(rms_tot / (speech_ref + 1e-12) + 1e-12)
    hi_lo_db = 20.0 * np.log10((rms_hi + 1e-9) / (rms_lo + 1e-9))

    voiced = rms_lo > (speech_ref * 0.12)
    # Yalnız gerçek sessiz/nefes aralıkları: cümle içi yüksek enerjili ünsüzleri dışlar (rel_db < -13.5 dB)
    is_breath = (rel_db > -52.0) & (rel_db < -13.5) & (~voiced) & (hi_lo_db > -5.5)

    mask = np.zeros(n_frames, dtype=np.float64)
    count = 0
    i = 0
    while i < n_frames:
        if is_breath[i]:
            j = i
            while j < n_frames and is_breath[j]:
                j += 1
            # >=230ms: kelime içi t/th/s kümeleri asla kesilmez; yalnızca uzun nefes araları yakalanır
            if (j - i) * 10 >= 230:
                count += 1
                # Kenarlarda 30ms koruma bırak (komşu kelime baş/son harflerine değmesin)
                for idx in range(i + 2, max(i + 2, j - 2)):
                    mask[idx] = 1.0
            i = j
        else:
            i += 1

    if count == 0:
        return x, 0
    k = signal.windows.hann(11)
    k /= k.sum()
    smooth = np.clip(np.convolve(mask, k, mode="same"), 0.0, 1.0)
    centers = np.arange(n_frames) * hop + win // 2
    sample_mask = np.interp(np.arange(len(x)), centers, smooth)
    return x * (10.0 ** ((atten_db * sample_mask) / 20.0)), count


def _de_ess_and_de_wet(x: np.ndarray, sr: int) -> np.ndarray:
    """Yakın-mikrofon ıslak dudak şapırtısı ve aşırı sibilansı (4.8-12 kHz) dinamik olarak yumuşatır."""
    if sr < 24000 or len(x) < 64:
        return x
    sos = signal.butter(2, [4800.0 / (sr * 0.5), min(12000.0, sr * 0.46) / (sr * 0.5)], btype="band", output="sos")
    sib = signal.sosfiltfilt(sos, x)
    env = np.abs(sib)
    b_e, a_e = signal.butter(1, 40.0 / (sr * 0.5), btype="low")
    env = np.maximum(signal.lfilter(b_e, a_e, env), 1e-9)
    over = np.maximum(0.0, 20.0 * np.log10(env) - (-24.0))
    cut_db = np.minimum(5.5, over * 0.48)
    return x - sib * (1.0 - 10.0 ** (-cut_db / 20.0))


def _apply_head_motion(direct: np.ndarray, sr: int, depth: float = 0.75) -> tuple[np.ndarray, np.ndarray]:
    """Doğal konuşmacı kafa çevirme/eğilme hareketi (yalnızca doğrudan ses yolunda off-axis tiz & mikro-mesafe)."""
    n = len(direct)
    if depth <= 0.01 or n < 32:
        return direct, np.zeros(n, dtype=np.float64)
    t = np.arange(n, dtype=np.float64) / float(sr)
    angle = np.clip(
        0.45 + 0.30 * np.sin(2.0 * math.pi * 0.19 * t + 0.5) + 0.22 * np.sin(2.0 * math.pi * 0.43 * t + 2.0),
        0.0,
        1.0,
    ) * depth
    off_fc = min(2600.0, sr * 0.42)
    sos_off = signal.butter(1, off_fc / (sr * 0.5), btype="low", output="sos")
    off_axis = signal.sosfilt(sos_off, direct)
    moved = direct * (1.0 - 0.28 * angle) + off_axis * (0.28 * angle)
    vol_mod = 10.0 ** ((-0.45 * angle + 0.20) / 20.0)
    pan = 0.042 * np.sin(2.0 * math.pi * 0.16 * t + 0.8) * depth
    return moved * vol_mod, pan


def _build_physical_stereo_ir(
    ir_path: Path,
    sr: int,
    *,
    early_gain: float,
    late_gain: float,
    early_lp_hz: float,
    late_lp_hz: float,
    table_bounce: float,
) -> tuple[np.ndarray, np.ndarray]:
    """Gerçek MIT IR'den balon-patlaması doğrudan tiz dikenini (`0..2.2ms`) çıkarır; yalnızca saf fiziksel
    oda yansımalarını (Early + Late) RMS-kalibreli, doğal duvar HF sönümlü stereo IR olarak döndürür.
    (Doğrudan ses saf flat unit impulse ile verilir -> sıfır yapay t/s üfleme renklenmesi!)
    """
    ir = _load_wav_mono(ir_path, target_sr=sr)
    if len(ir) < 8:
        ir = np.zeros(max(128, int(sr * 0.05)), dtype=np.float64)
    pk = int(np.argmax(np.abs(ir)))
    ir = ir[pk : min(len(ir), pk + int(sr * 0.85))].copy()
    fade_n = min(len(ir) // 4, int(sr * 0.030))
    if fade_n > 8:
        ir[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)

    n = len(ir)
    t_ms = np.arange(n, dtype=np.float64) / float(sr) * 1000.0
    # 0..2.2ms doğrudan ölçüm dikenini temizce ayır; yalnız t >= 2.2ms gerçek oda yansımaları kalsın
    w_direct = 0.5 - 0.5 * np.cos(math.pi * np.clip((2.4 - t_ms) / 1.0, 0.0, 1.0))
    w_late = 0.5 - 0.5 * np.cos(math.pi * np.clip((t_ms - 32.0) / 14.0, 0.0, 1.0))
    w_early = np.clip(1.0 - w_direct - w_late, 0.0, 1.0)

    ir_early = ir * w_early
    ir_late = ir * w_late

    # Doğal alçıpan/ahşap/mobilya HF emilimi (duvarlar asla t/s tizini artırmaz, yumuşatır!)
    if 1200.0 < early_lp_hz < sr * 0.46:
        ir_early = signal.sosfilt(signal.butter(1, early_lp_hz / (sr * 0.5), btype="low", output="sos"), ir_early)
    if 1000.0 < late_lp_hz < sr * 0.46:
        ir_late = signal.sosfilt(signal.butter(1, late_lp_hz / (sr * 0.5), btype="low", output="sos"), ir_late)

    # Her gerçek IR'yi kendi gerçek yansıma enerjisine göre normalize et (balon tepe noktasından bağımsız!)
    early_e = math.sqrt(float(np.sum(ir_early ** 2)) + 1e-12)
    late_e = math.sqrt(float(np.sum(ir_late ** 2)) + 1e-12)
    ir_early = (ir_early / early_e) * early_gain
    ir_late = (ir_late / late_e) * late_gain

    # Ahşap masa üstü UGC çekimi için sıcak ahşap emilimli 2.3ms ilk masa yansıması (2.8 kHz LPF -> 0 sibilans!)
    if table_bounce > 0.001:
        tbl_idx = int(sr * 0.0023)
        if tbl_idx + 12 < n:
            tbl = np.zeros(n, dtype=np.float64)
            tbl[tbl_idx] = table_bounce
            sos_w = signal.butter(1, min(2800.0, sr * 0.44) / (sr * 0.5), btype="low", output="sos")
            ir_early = ir_early + signal.sosfilt(sos_w, tbl)

    # Faz-bozmasız asimetrik gerçek stereo duvarlar (tiz yükseltmesi YOK; sadece doğal sol/sağ orta-sıcaklık + 0.18ms ITD)
    shift = max(1, int(round(sr * 0.00018)))
    early_l = _biquad_highshelf(ir_early, sr, 3200.0, -0.4)
    early_r = _biquad_highshelf(np.pad(ir_early, (shift, 0))[:n], sr, 2600.0, -1.6)

    late_shift = max(1, int(round(sr * 0.00055)))
    late_l = _biquad_peak(ir_late, sr, 950.0, 0.9, +0.5)
    late_r = _biquad_peak(np.pad(ir_late, (late_shift, 0))[:n], sr, 1350.0, 0.9, -0.6)

    return early_l + late_l, early_r + late_r


def _organic_room_air(n: int, sr: int, level_db: float, mode: str = "apartment", seed: int = 777) -> np.ndarray:
    """Mekâna özel, sıfır fan-hışırtılı organik stereo oda havası (AGC öncesi mikslenir)."""
    if level_db <= -72.0 or n < 16:
        return np.zeros((n, 2), dtype=np.float64)
    rng = np.random.default_rng(seed)
    out = np.zeros((n, 2), dtype=np.float64)
    freqs = np.fft.rfftfreq(n, 1.0 / float(sr))

    if mode == "car":
        # Gerçek araç kabini: 55-150 Hz sıcak motor/kabin tabanı + çok yumuşak kabin havası
        shape = 1.0 / np.maximum(freqs, 24.0) ** 1.15
        shape *= np.clip((freqs - 35.0) / 25.0, 0.0, 1.0)
        shape *= 1.0 / (1.0 + (freqs / 420.0) ** 2.6)
        shape += 0.35 * np.exp(-0.5 * ((freqs - 72.0) / 14.0) ** 2)
    elif mode == "kitchen":
        # Mutfak: sıcak oda havası + çok hafif 115 Hz uzak buzdolabı/tesisat tınısı
        shape = 1.0 / np.maximum(freqs, 24.0) ** 0.85
        shape *= np.clip((freqs - 32.0) / 30.0, 0.0, 1.0)
        shape *= 1.0 / (1.0 + (freqs / 1500.0) ** 2.4)
        shape += 0.12 * np.exp(-0.5 * ((freqs - 118.0) / 6.0) ** 2)
    elif mode == "cafe":
        # Kafe: geniş ahşap salon sıcak alt-orta atmosfer (0 hışırtı)
        shape = 1.0 / np.maximum(freqs, 28.0) ** 0.72
        shape *= np.clip((freqs - 45.0) / 45.0, 0.0, 1.0)
        shape *= 1.0 / (1.0 + (freqs / 1100.0) ** 2.5)
    elif mode == "outdoor":
        # Açık hava: yumuşak esinti tabanı (yüksek frekans hışırtısı yok)
        shape = 1.0 / np.maximum(freqs, 20.0) ** 0.92
        shape *= np.clip((freqs - 25.0) / 30.0, 0.0, 1.0)
        shape *= 1.0 / (1.0 + (freqs / 950.0) ** 2.6)
    else:
        # Sessiz ev / apartman salonu: sıcak 1/f^1.7 oda basıncı, 1.35 kHz üstü sıfır hışırtı
        shape = 1.0 / np.maximum(freqs, 22.0) ** 0.85
        shape *= np.clip((freqs - 30.0) / 35.0, 0.0, 1.0)
        shape *= 1.0 / (1.0 + (freqs / 1350.0) ** 2.4)

    shape[0] = 0.0
    t = np.arange(n, dtype=np.float64) / float(sr)
    if mode == "outdoor":
        drift_l = 1.0 + 0.24 * np.sin(2.0 * math.pi * 0.14 * t + 0.3) + 0.15 * np.sin(2.0 * math.pi * 0.33 * t + 1.9)
        drift_r = 1.0 + 0.24 * np.sin(2.0 * math.pi * 0.16 * t + 1.4) + 0.15 * np.sin(2.0 * math.pi * 0.29 * t + 0.5)
    else:
        drift_l = 1.0 + 0.10 * np.sin(2.0 * math.pi * 0.10 * t + 0.2) + 0.06 * np.sin(2.0 * math.pi * 0.27 * t + 1.8)
        drift_r = 1.0 + 0.10 * np.sin(2.0 * math.pi * 0.12 * t + 1.5) + 0.06 * np.sin(2.0 * math.pi * 0.23 * t + 0.7)

    common = rng.standard_normal(n)
    target_amp = 10.0 ** (level_db / 20.0)
    for ch, drift in enumerate((drift_l, drift_r)):
        indep = rng.standard_normal(n)
        spec = np.fft.rfft(0.70 * common + 0.71 * indep) * shape
        sig = np.fft.irfft(spec, n=n) * drift
        rms = math.sqrt(float(np.mean(sig ** 2)) + 1e-18)
        out[:, ch] = sig / rms * target_amp
    return out


def _align_to_reference(ref_mono: np.ndarray, target: np.ndarray, max_shift: int = 4096) -> np.ndarray:
    """AAC kodlayıcı ön-gecikmesini çapraz korelasyonla bulup 0-sample dudak senkronu hizalaması yapar."""
    n = len(ref_mono)
    if len(target) == 0 or n < 256:
        return target[:n]
    tgt_mono = target.mean(axis=1) if target.ndim == 2 else target
    probe = min(n, len(tgt_mono), 48000 * 3)
    # Check small positive lags (AAC always delays slightly by ~1024-2112 samples)
    a = ref_mono[:probe]
    b = tgt_mono[: min(len(tgt_mono), probe + max_shift)]
    corr = signal.correlate(b, a, mode="valid", method="fft")
    lag = int(np.argmax(corr)) if len(corr) > 0 else 0
    lag = max(0, min(lag, max_shift))
    aligned = target[lag:]
    if len(aligned) >= n:
        return aligned[:n]
    pad_shape = (n - len(aligned), target.shape[1]) if target.ndim == 2 else (n - len(aligned),)
    return np.concatenate([aligned, np.zeros(pad_shape, dtype=aligned.dtype)], axis=0)


def apply_room_acoustics(
    project_dir: str | Path,
    source_audio: str,
    *,
    preset: str = "living_room_phone",
    distance: str = "arm",
    mic_profile: str = "iphone_video",
    room_amount: Optional[float] = None,
    add_room_tone: bool = True,
    tame_breaths: bool = True,
    head_motion: bool = True,
    stereo: bool = True,
    output_id: Optional[str] = None,
    sample_rate: int = 48000,
) -> dict[str, Any]:
    """Kuru sesi 7 aşamalı gerçek MIT Oda IR + De-ASMR + Stereo iPhone Video AGC motoruyla mekana taşır (0 CU)."""
    root = Path(project_dir)
    ensure_layout(root)
    raw_src = str(source_audio or "").strip()
    if not raw_src:
        raise ProjectError("Kaynak ses dosyası boş olamaz.")
    src_path = Path(raw_src).expanduser()
    if not src_path.is_absolute():
        src_path = (root / raw_src).resolve()
    if not src_path.is_file():
        raise ProjectError(f"Kaynak ses dosyası bulunamadı: {raw_src}")

    preset_key = str(preset or "living_room_phone").strip()
    custom_ir_path: Optional[Path] = None
    if preset_key.startswith("custom:"):
        cand = (custom_ir_dir() / preset_key[len("custom:") :]).resolve()
        if not cand.is_file():
            raise ProjectError(f"Özel IR dosyası bulunamadı: {cand}")
        custom_ir_path = cand
        cfg = ROOM_PRESETS["living_room_phone"]
    else:
        if preset_key not in ROOM_PRESETS:
            raise ProjectError(f"Bilinmeyen mekan ön-ayarı: {preset_key}")
        cfg = ROOM_PRESETS[preset_key]

    cid = _SAFE_ID_RE.sub("_", (output_id or f"{src_path.stem}_{preset_key.replace(':', '_')}").strip()).strip("_")[:56] or "room_audio"
    rel = f"04_assets/audio/{cid}.wav"
    dest = root / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    target_sr = 48000 if int(sample_rate or 48000) >= 44100 else 16000

    ffmpeg = shutil.which("ffmpeg") or ("/opt/homebrew/bin/ffmpeg" if Path("/opt/homebrew/bin/ffmpeg").is_file() else None)
    if not ffmpeg:
        raise ProjectError("ffmpeg bulunamadı.")

    if preset_key == "none" and custom_ir_path is None:
        shutil.copy2(src_path, dest)
        with wave.open(str(dest), "rb") as wf:
            dur = round(wf.getnframes() / float(wf.getframerate() or target_sr), 3)
        return {
            "path": rel,
            "abs_path": str(dest),
            "preset": "none",
            "distance": distance,
            "mic_profile": mic_profile,
            "channels": 1,
            "duration_s": dur,
            "sample_rate": target_sr,
            "bytes": dest.stat().st_size,
            "ir_source": "none",
        }

    dist_key = distance if distance in MIC_DISTANCES else "arm"
    dist_cfg = MIC_DISTANCES[dist_key]
    mic_key = mic_profile if mic_profile in MIC_PROFILES else "iphone_video"
    mic_cfg = MIC_PROFILES[mic_key]

    # Kullanici room_amount verirse (0.05..0.95) varsayilan wet_default'a gore orantila
    base_wet = float(cfg.get("wet_default", 0.45)) or 0.45
    wet_scale = 1.0
    if room_amount is not None:
        wet_scale = max(0.25, min(2.0, float(room_amount) / base_wet))
    wet_effective = round(max(0.05, min(0.95, base_wet * wet_scale * dist_cfg["early_mult"])), 3)

    # 1) Kaynak sesi oku & De-ASMR (izole yakin nefes + islak sibilans yumusatma)
    x = _load_wav_mono(src_path, target_sr=target_sr, ffmpeg=ffmpeg)
    orig_n = len(x)
    breaths_tamed = 0
    if tame_breaths:
        x, breaths_tamed = _tame_close_mic_breaths(x, target_sr, atten_db=dist_cfg["breath_db"])
        x = _de_ess_and_de_wet(x, target_sr)

    # 2) Agiz-Hava mesafe transfer egrisi (proximity temizligi + oda govdesi + hava tiz emilimi)
    hpf_hz = max(70.0, min(target_sr * 0.3, float(cfg.get("hpf_hz", 118)) + dist_cfg["hpf_delta"]))
    x = signal.sosfilt(signal.butter(2, hpf_hz / (target_sr * 0.5), btype="high", output="sos"), x)
    x = _biquad_peak(x, target_sr, 188.0, 0.95, float(cfg.get("prox_cut_db", -5.2)) * dist_cfg["prox_mult"])
    x = _biquad_peak(x, target_sr, float(cfg.get("body_hz", 620.0)), 0.85, float(cfg.get("body_db", 1.4)))
    x = _biquad_highshelf(x, target_sr, 7200.0, float(cfg.get("air_cut_db", -4.5)) * dist_cfg["prox_mult"])

    # 3) Dogal kafa hareketi (sadece dogrudan ses yolunda) + Gercek MIT Fiziksel Stereo Yansimalar
    x_dir_moved, pan = _apply_head_motion(x, target_sr, depth=(dist_cfg["head_depth"] if head_motion else 0.0))
    ir_wav = custom_ir_path or synthesize_room_ir_wav(preset_key, sample_rate=target_sr)
    direct_g = float(cfg.get("direct_gain", 1.00)) * dist_cfg["direct_mult"]
    early_g = float(cfg.get("early_gain", 0.42)) * dist_cfg["early_mult"] * wet_scale
    late_g = float(cfg.get("late_gain", 0.24)) * dist_cfg["late_mult"] * wet_scale
    ir_rl, ir_rr = _build_physical_stereo_ir(
        ir_wav,
        target_sr,
        early_gain=early_g,
        late_gain=late_g,
        early_lp_hz=float(cfg.get("early_lp_hz", 5200.0)),
        late_lp_hz=float(cfg.get("late_lp_hz", 3800.0)),
        table_bounce=float(cfg.get("table_bounce", 0.07)),
    )

    # 4) Saf Direct (balon-patlamasi tiz renklenmesi SIFIR!) + Gercek MIT Stereo Oda Konvolusyonu
    c_dir = x_dir_moved * direct_g
    c_rl = signal.fftconvolve(x, ir_rl, mode="full")[:orig_n]
    c_rr = signal.fftconvolve(x, ir_rr, mode="full")[:orig_n]

    if stereo:
        sig_out = np.stack([c_dir * (1.0 - pan) + c_rl, c_dir * (1.0 + pan) + c_rr], axis=1)
    else:
        sig_out = (c_dir + 0.5 * (c_rl + c_rr))[:, None]

    # Konusma RMS'ini kalibreli -21 dBFS referansina oturt (oda havasi her kayitta tutarli olsun)
    cur_rms = math.sqrt(float(np.mean(sig_out ** 2)) + 1e-12)
    if cur_rms > 1e-6:
        sig_out = sig_out * ((10.0 ** (-21.0 / 20.0)) / cur_rms)

    # 5) Organik oda havasi (kamera AGC'sinden ONCE mikslenir -> dogal nefes + sifir statik hisirti)
    if add_room_tone and float(cfg.get("room_tone_db", -90.0)) > -70.0:
        air = _organic_room_air(
            orig_n,
            target_sr,
            level_db=float(cfg["room_tone_db"]),
            mode=str(cfg.get("room_tone_mode", "apartment")),
        )
        sig_out = sig_out + (air if stereo else air.mean(axis=1, keepdims=True))

    # Mikrofon kapsulu yumusak analog dogrusalsizligi
    drive = float(mic_cfg.get("tanh_drive", 1.15))
    if drive > 1.001:
        sig_out = np.tanh(sig_out * drive) / drive

    out_channels = 2 if stereo else 1
    ref_mono_for_align = sig_out.mean(axis=1) if out_channels == 2 else sig_out[:, 0]

    # 6) iPhone / Kamera MEMS Konturu + Post-Oda Video AGC + 7) Opsiyonel 160k AAC Video Cilasi (0-sample senkron!)
    with tempfile.TemporaryDirectory(prefix="room_ir_") as td:
        tdp = Path(td)
        pre_mic = tdp / "pre_mic.wav"
        post_mic = tdp / "post_mic.wav"
        _save_wav(pre_mic, sig_out if out_channels == 2 else sig_out[:, 0], sr=target_sr)

        af_parts = [f"highpass=f={int(mic_cfg['hpf_hz'])}"]
        if abs(float(mic_cfg["mid_db"])) >= 0.1:
            af_parts.append(f"equalizer=f={int(mic_cfg['mid_hz'])}:t=q:w=1.2:g={float(mic_cfg['mid_db']):.1f}")
        if abs(float(mic_cfg["hs_db"])) >= 0.1 and int(mic_cfg["hs_hz"]) < target_sr * 0.48:
            af_parts.append(f"highshelf=f={int(mic_cfg['hs_hz'])}:g={float(mic_cfg['hs_db']):.1f}")
        af_parts.append(
            f"acompressor=threshold={int(mic_cfg['comp_thresh'])}dB:ratio={float(mic_cfg['comp_ratio']):.2f}"
            f":attack=24:release=340:makeup={max(1.0, float(mic_cfg['comp_makeup'])):.2f}:knee=6"
        )
        af_parts.append("alimiter=limit=0.89:attack=2:release=45")
        cp = subprocess.run(
            [
                ffmpeg, "-y", "-i", str(pre_mic),
                "-af", ",".join(af_parts),
                "-ac", str(out_channels), "-ar", str(target_sr), "-c:a", "pcm_s16le", str(post_mic),
            ],
            capture_output=True, text=True, timeout=120,
        )
        if cp.returncode != 0:
            raise ProjectError(f"Oda akustiği mikrofon/AGC aşaması başarısız: {(cp.stderr or '')[-400:]}")

        aac_kbps = int(mic_cfg.get("aac_kbps", 0))
        if aac_kbps > 0 and target_sr >= 44100:
            m4a = tdp / "cam_aac.m4a"
            dec = tdp / "cam_dec.wav"
            cp1 = subprocess.run(
                [ffmpeg, "-y", "-i", str(post_mic), "-c:a", "aac", "-b:a", f"{aac_kbps}k", "-ar", str(target_sr), str(m4a)],
                capture_output=True, text=True, timeout=120,
            )
            cp2 = subprocess.run(
                [ffmpeg, "-y", "-i", str(m4a), "-ac", str(out_channels), "-ar", str(target_sr), "-c:a", "pcm_s16le", str(dec)],
                capture_output=True, text=True, timeout=120,
            )
            if cp1.returncode == 0 and cp2.returncode == 0 and dec.is_file():
                with wave.open(str(dec), "rb") as wf:
                    raw_dec = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0
                arr_dec = raw_dec.reshape(-1, out_channels) if out_channels == 2 else raw_dec
                aligned = _align_to_reference(ref_mono_for_align, arr_dec)
                _save_wav(dest, aligned, sr=target_sr)
            else:
                shutil.copy2(post_mic, dest)
        else:
            shutil.copy2(post_mic, dest)

    with wave.open(str(dest), "rb") as wf:
        dur = round(wf.getnframes() / float(wf.getframerate() or target_sr), 3)
        ch_final = wf.getnchannels()

    ir_label = (
        str(custom_ir_path)
        if custom_ir_path
        else (f"mit_real:{ir_wav.name}" if ir_wav.parent == _BUNDLED_IR_DIR else f"ism_3d:{preset_key}")
    )
    return {
        "path": rel,
        "abs_path": str(dest),
        "preset": preset_key,
        "distance": dist_key,
        "mic_profile": mic_key,
        "channels": ch_final,
        "wet": wet_effective,
        "breaths_tamed": breaths_tamed,
        "duration_s": dur,
        "sample_rate": target_sr,
        "bytes": dest.stat().st_size,
        "ir_source": ir_label,
    }
