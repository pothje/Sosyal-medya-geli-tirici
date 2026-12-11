"""Kurgu: uretilmis klipleri shot sirasina gore tek videoda birlestirir (yerel ffmpeg; Colab kullanmaz).

- Gecis: duz kesme ya da kisa cozulme (xfade + acrossfade).
- Ses: kliplerin kendi sesi (istenirse kapatilir) + istege bagli muzik; sonuc EBU R128'e gore dengelenir.
- Son kart: marka kitinden (ad, slogan, cagri, renk, logo) ffmpeg ile cizilir; metinler dosyadan okunur
  (drawtext `textfile`), boylece Turkce karakter ve ozel isaretler kacis gerektirmez.
- Oran: kaynak boyut ya da 9:16 / 4:5 / 1:1 / 16:9; ortadan kirparak ya da bulanik arka planla sigdirarak.

Cikti: 05_outputs/final/<proje>__<oran>.mp4 ve final/index.json.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from .project import RENDER_DIR, Project, ProjectError

FINAL_DIR = "05_outputs/final"
AUDIO_DIR = "04_assets/audio"
AUDIO_EXT = (".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac")
ASPECTS = {"source": None, "9:16": 9 / 16, "4:5": 4 / 5, "1:1": 1.0, "16:9": 16 / 9}
TRANSITIONS = ("cut", "fade")
FITS = ("crop", "blur")
DEFAULTS: dict = {
    "transition": "cut", "transition_s": 0.4, "keep_audio": True, "music": None, "music_volume": 0.25,
    "end_card": False, "end_card_s": 2.5, "aspects": ["source"], "fit": "crop",
}
BRAND_DEFAULTS: dict = {"name": "", "tagline": "", "cta": "", "color": "#0A84FF", "background": "#09090B", "logo": None}
SAMPLE_RATE = 48000


@dataclass
class Clip:
    path: Optional[Path]          # None: son kart (ffmpeg uretir)
    seconds: float
    has_audio: bool
    label: str = ""


def tool(name: str) -> str:
    exe = shutil.which(name)
    if not exe:
        raise ProjectError(f"{name} bulunamadi. Kurgu icin ffmpeg kurulu ve PATH'te olmali.")
    return exe


def even(x: float) -> int:
    return max(2, int(round(x / 2)) * 2)


def target_size(width: int, height: int, aspect: str, fit: str = "crop") -> tuple[int, int]:
    """Kaynak boyuttan hedef kadraj. crop: kaynagin icinden kesilir; blur: kaynak sigar, bosluk bulanik arka planla dolar."""
    if aspect not in ASPECTS:
        raise ProjectError(f"bilinmeyen oran: {aspect} (olanlar: {', '.join(ASPECTS)})")
    r = ASPECTS[aspect]
    # Model boyutlari oranlara tam oturmaz (768x1344 = 0,571; 9:16 = 0,5625): %3'e kadar fark ayni oran sayilir.
    if r is None or abs(r - width / height) / r < 0.03:
        return width, height
    wider = r > width / height
    if fit == "blur":
        return (even(height * r), height) if wider else (width, even(width / r))
    return (width, even(width / r)) if wider else (even(height * r), height)


def normalize_options(raw: Optional[dict]) -> dict:
    o = {**DEFAULTS, **{k: v for k, v in (raw or {}).items() if k in DEFAULTS and v is not None}}
    if o["transition"] not in TRANSITIONS:
        raise ProjectError(f"gecis '{o['transition']}' olamaz (olanlar: {', '.join(TRANSITIONS)})")
    if o["fit"] not in FITS:
        raise ProjectError(f"sigdirma '{o['fit']}' olamaz (olanlar: {', '.join(FITS)})")
    o["transition_s"] = min(1.5, max(0.1, float(o["transition_s"])))
    o["music_volume"] = min(1.0, max(0.0, float(o["music_volume"])))
    o["end_card_s"] = min(8.0, max(1.0, float(o["end_card_s"])))
    aspects = list(dict.fromkeys(o["aspects"] or ["source"]))
    bad = [a for a in aspects if a not in ASPECTS]
    if bad:
        raise ProjectError(f"bilinmeyen oran: {', '.join(bad)}")
    o["aspects"] = aspects
    o["keep_audio"], o["end_card"] = bool(o["keep_audio"]), bool(o["end_card"])

    # Opsiyonel C13a alanlari: yalniz verilmis/dolu ise eklenir (eski esitlik testleri korunur).
    r = raw or {}
    if r.get("music_duck_db") is not None:
        o["music_duck_db"] = max(-30.0, min(0.0, float(r["music_duck_db"])))
    if r.get("clip_audio_volume") is not None:
        o["clip_audio_volume"] = max(0.0, min(1.0, float(r["clip_audio_volume"])))
    if isinstance(r.get("voiceover"), dict):
        o["voiceover"] = dict(r["voiceover"])
    if isinstance(r.get("captions"), dict):
        o["captions"] = dict(r["captions"])
    if isinstance(r.get("targets"), list):
        valid_t = [t for t in r["targets"] if t in ("etsy", "social")]
        if valid_t:
            o["targets"] = list(dict.fromkeys(valid_t))
    if r.get("beat_sync") is not None:
        o["beat_sync"] = bool(r["beat_sync"])
    return o


def probe(path: Path) -> tuple[float, bool]:
    """(sure sn, ses var mi)."""
    out = subprocess.run([tool("ffprobe"), "-v", "error", "-show_entries", "format=duration:stream=codec_type",
                          "-of", "json", str(path)], capture_output=True, text=True, timeout=120)
    try:
        data = json.loads(out.stdout)
        return float(data["format"]["duration"]), any(s.get("codec_type") == "audio" for s in data.get("streams", []))
    except (KeyError, ValueError):
        raise ProjectError(f"klip okunamadi: {path.name} ({out.stderr.strip()[-200:]})") from None


def clip_fps(path: Path) -> Optional[float]:
    """Klibin kare hizi; okunamazsa None."""
    try:
        out = subprocess.run([tool("ffprobe"), "-v", "error", "-select_streams", "v:0", "-show_entries",
                              "stream=r_frame_rate", "-of", "csv=p=0", str(path)], capture_output=True, text=True, timeout=60)
        num, _, den = out.stdout.strip().partition("/")
        return float(num) / float(den or 1)
    except (ValueError, ZeroDivisionError, OSError, subprocess.SubprocessError, ProjectError):
        return None


def system_font(bold: bool = True) -> Optional[Path]:
    cands: list[str]
    if sys.platform == "win32":
        cands = ["C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/arial.ttf"]
    elif sys.platform == "darwin":
        cands = ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf", "/Library/Fonts/Arial.ttf"]
    else:
        cands = ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]
    return next((Path(c) for c in cands if Path(c).is_file()), None)


def ff_path(p: Path) -> str:
    """Filtre grafigi icinde dosya yolu: ters bolu yok, iki nokta kacisli."""
    return str(p).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


def hex_color(value: str, fallback: str) -> str:
    v = (value or "").strip().lstrip("#")
    return "0x" + (v if len(v) == 6 and all(c in "0123456789abcdefABCDEF" for c in v) else fallback.lstrip("#"))


def end_card_filter(brand: dict, width: int, height: int, seconds: float, text_dir: Path, logo_index: Optional[int],
                    font: Optional[Path], out_label: str) -> list[str]:
    """Son kart icin filtre zinciri parcalari (video). Metinler text_dir altina yazilir."""
    b = {**BRAND_DEFAULTS, **(brand or {})}
    bg, accent = hex_color(b["background"], BRAND_DEFAULTS["background"]), hex_color(b["color"], BRAND_DEFAULTS["color"])
    parts = [f"color=c={bg}:s={width}x{height}:r=30:d={seconds:.3f}[card0]"]
    cur = "card0"
    short = min(width, height)
    y = 0.36 if logo_index is None else 0.46
    if logo_index is not None:
        size = even(short * 0.22)
        parts.append(f"[{logo_index}:v]scale={size}:{size}:force_original_aspect_ratio=decrease,format=rgba[logo]")
        parts.append(f"[{cur}][logo]overlay=(W-w)/2:H*0.20:shortest=0[card1]")
        cur = "card1"
    fontopt = f"fontfile='{ff_path(font)}':" if font else ""
    lines = [("name", b["name"], 0.085, "white", y), ("tagline", b["tagline"], 0.042, "white@0.72", y + 0.10),
             ("cta", b["cta"], 0.046, accent, y + 0.22)]
    n = 0
    for key, text, scale, color, ypos in lines:
        text = (text or "").strip()
        if not text:
            continue
        f = text_dir / f"card_{key}.txt"
        f.write_text(text, encoding="utf-8")
        n += 1
        nxt = f"cardt{n}"
        parts.append(f"[{cur}]drawtext={fontopt}expansion=none:textfile='{ff_path(f)}':fontsize={even(short * scale)}:fontcolor={color}:"
                     f"x=(w-text_w)/2:y=h*{ypos:.3f}[{nxt}]")
        cur = nxt
    fade = min(0.5, seconds / 3)
    parts.append(f"[{cur}]fade=t=in:st=0:d={fade:.2f},format=yuv420p,setsar=1[{out_label}]")
    return parts


def _ass_ts(seconds: float) -> str:
    sec = max(0.0, float(seconds))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60.0
    cs = min(99, int(round((s - int(s)) * 100)))
    return f"{h}:{m:02d}:{int(s):02d}.{cs:02d}"


def build_ass_subtitles(cues: list[dict], out_ass: Path, width: int, height: int) -> Path:
    """Monokrom beyaz-grafit kutu altyazı (.ass) dosyasını 9:16 sosyal güvenli alana yazar."""
    font_name = "Arial"
    f = system_font(bold=True)
    if f and "DejaVu" in f.name:
        font_name = "DejaVu Sans"
    font_size = even(max(24, min(width, height) * 0.044))
    margin_v = max(72, int(round(height * 0.14)))
    margin_lr = max(44, int(round(width * 0.07)))
    header = "\n".join([
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {width}",
        f"PlayResY: {height}",
        "WrapStyle: 2",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Default,{font_name},{font_size},&H00FFFFFF,&H00FFFFFF,&H9914161A,&H9914161A,1,0,0,0,100,100,0,0,3,12,0,2,{margin_lr},{margin_lr},{margin_v},1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ])
    lines = [header]
    for c in cues:
        txt = " ".join(str(c.get("text") or "").split()).strip()
        if not txt:
            continue
        start = float(c.get("start") or 0.0)
        end = max(start + 0.35, float(c.get("end") or (start + 2.0)))
        safe_txt = txt.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}")
        lines.append(f"Dialogue: 0,{_ass_ts(start)},{_ass_ts(end)},Default,,0,0,0,,{safe_txt}")
    out_ass.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out_ass


def find_audio_asset(project_dir: Path, ref: str) -> Path:
    """Proje içindeki ses dosyasını (AUDIO_DIR veya göreceli yol) güvenli çözer."""
    for cand in (project_dir / ref, project_dir / AUDIO_DIR / ref):
        if cand.is_file() and cand.suffix.lower() in AUDIO_EXT and project_dir.resolve() in cand.resolve().parents:
            return cand
    raise ProjectError(f"ses dosyasi bulunamadi: {ref} ({AUDIO_DIR} altina koy)")


def resolve_voiceover_track(
    project_dir: Path,
    vo_cfg: Optional[dict],
    captions_cfg: Optional[dict],
    work_dir: Path,
    *,
    ffmpeg: str,
    run=subprocess.run,
    say=lambda s: None,
) -> tuple[Optional[Path], list[dict]]:
    """Dış ses kanalını (tek dosya ya da satır zamanlamalı birleştirme) ve altyazı satırlarını hazırlar."""
    from . import voiceover as vo_mod

    if not vo_cfg:
        return None, []
    engine = str(vo_cfg.get("engine") or "auto").strip() or "auto"
    default_voice = str(vo_cfg.get("voice") or "").strip() or None
    lang = str(vo_cfg.get("lang") or "tr").strip() or "tr"
    lines = [ln for ln in (vo_cfg.get("lines") or []) if isinstance(ln, dict)]

    cues: list[dict] = []
    voice_mix: Optional[Path] = None

    if lines:
        resolved_segments: list[tuple[Path, float, float, str]] = []
        cursor = 0.0
        for idx, ln in enumerate(lines, 1):
            lid = str(ln.get("id") or f"line_{idx}").strip()
            txt = str(ln.get("text") or "").strip()
            f_rel = str(ln.get("file") or "").strip()
            if f_rel:
                src_p = find_audio_asset(project_dir, f_rel)
            elif txt:
                use_eng = "auto" if engine == "file" else engine
                say(f"seslendirme satiri hazirlaniyor: {lid}")
                syn = vo_mod.synthesize_voiceover(
                    project_dir,
                    txt,
                    output_id=f"vo_{lid}",
                    voice=str(ln.get("voice") or "").strip() or default_voice,
                    lang=lang,
                    engine=use_eng,
                    sample_rate=SAMPLE_RATE,
                )
                src_p = project_dir / syn["path"]
            else:
                continue
            dur = vo_mod.probe_audio_duration(src_p)
            start_s = float(ln["start_s"]) if ln.get("start_s") is not None else cursor
            resolved_segments.append((src_p, start_s, dur, txt))
            cursor = max(cursor, start_s + dur + 0.15)
            if txt:
                cues.append({"text": txt, "start": round(start_s, 2), "end": round(start_s + dur, 2)})

        if resolved_segments:
            if len(resolved_segments) == 1 and resolved_segments[0][1] == 0.0:
                voice_mix = resolved_segments[0][0]
            else:
                voice_mix = work_dir / "voiceover_mix.wav"
                cmd = [ffmpeg, "-y", "-v", "error"]
                fc_parts: list[str] = []
                labels: list[str] = []
                for idx, (sp, st_s, _, _) in enumerate(resolved_segments):
                    cmd += ["-i", str(sp)]
                    delay_ms = max(0, int(round(st_s * 1000)))
                    lbl = f"vl{idx}"
                    fc_parts.append(
                        f"[{idx}:a]aresample={SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,"
                        f"adelay={delay_ms}:all=1[{lbl}]"
                    )
                    labels.append(f"[{lbl}]")
                fc_parts.append(f"{''.join(labels)}amix=inputs={len(labels)}:duration=longest:normalize=0[vout]")
                cmd += ["-filter_complex", ";".join(fc_parts), "-map", "[vout]", "-c:a", "pcm_s16le", str(voice_mix)]
                cp = run(cmd, capture_output=True, text=True, timeout=180)
                if cp.returncode != 0 or not voice_mix.is_file():
                    raise ProjectError(f"seslendirme satirlari birlestirilemedi: {(cp.stderr or '').strip()[-240:]}")
    elif vo_cfg.get("file"):
        voice_mix = find_audio_asset(project_dir, str(vo_cfg["file"]))

    cap_enabled = bool((captions_cfg or {}).get("enabled"))
    cap_timing = str((captions_cfg or {}).get("timing") or "lines")
    if voice_mix is not None and cap_enabled and (cap_timing == "transcribe" or not cues):
        if cap_timing == "transcribe":
            cues = vo_mod.transcribe_audio(voice_mix, lang=lang)
    return voice_mix, cues


def build_command(clips: list[Clip], out: Path, width: int, height: int, fps: int, options: dict,
                  music: Optional[Path] = None, brand: Optional[dict] = None, logo: Optional[Path] = None,
                  text_dir: Optional[Path] = None, font: Optional[Path] = None, ffmpeg: str = "ffmpeg",
                  voice_track: Optional[Path] = None, subtitle_ass: Optional[Path] = None,
                  strip_all_audio: bool = False, clip_audio_volume: Optional[float] = None,
                  music_duck_db: float = -12.0, loudnorm_lufs: float = -16.0,
                  max_duration_s: Optional[float] = None) -> list[str]:
    """Tek ffmpeg komutu. clips icinde path=None olan oge son karttir."""
    if not clips or not any(c.path for c in clips):
        raise ProjectError("kurgulanacak klip yok")
    o = options
    cmd: list[str] = [ffmpeg, "-v", "error", "-y"]
    inputs: dict[int, int] = {}
    n_in = 0
    for i, c in enumerate(clips):
        if c.path:
            cmd += ["-i", str(c.path)]
            inputs[i] = n_in
            n_in += 1
    music_index = voice_index = logo_index = None
    if music and not strip_all_audio:
        cmd += ["-stream_loop", "-1", "-i", str(music)]
        music_index, n_in = n_in, n_in + 1
    if voice_track and not strip_all_audio:
        cmd += ["-i", str(voice_track)]
        voice_index, n_in = n_in, n_in + 1
    if logo and any(c.path is None for c in clips):
        cmd += ["-loop", "1", "-i", str(logo)]
        logo_index, n_in = n_in, n_in + 1

    fc: list[str] = []
    blur = o["fit"] == "blur"
    for i, c in enumerate(clips):
        if c.path is None:
            fc += end_card_filter(brand or {}, width, height, c.seconds, text_dir or Path(tempfile.gettempdir()),
                                  logo_index, font, f"v{i}")
            fc.append(f"[v{i}]fps={fps}[vv{i}]")
            fc.append(f"anullsrc=r={SAMPLE_RATE}:cl=stereo,atrim=0:{c.seconds:.3f}[a{i}]")
            continue
        k = inputs[i]
        if blur:
            fc.append(f"[{k}:v]fps={fps},split[fg{i}][bg{i}]")
            fc.append(f"[bg{i}]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},"
                      f"boxblur=luma_radius=24:luma_power=2,eq=brightness=-0.08[bgb{i}]")
            fc.append(f"[fg{i}]scale={width}:{height}:force_original_aspect_ratio=decrease[fgs{i}]")
            fc.append(f"[bgb{i}][fgs{i}]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[vv{i}]")
        else:
            fc.append(f"[{k}:v]fps={fps},scale={width}:{height}:force_original_aspect_ratio=increase,"
                      f"crop={width}:{height},setsar=1,format=yuv420p[vv{i}]")
        if c.has_audio and o["keep_audio"] and not strip_all_audio:
            fc.append(f"[{k}:a]aresample={SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,"
                      f"apad,atrim=0:{c.seconds:.3f}[a{i}]")
        else:
            fc.append(f"anullsrc=r={SAMPLE_RATE}:cl=stereo,atrim=0:{c.seconds:.3f}[a{i}]")

    n = len(clips)
    t = o["transition_s"] if o["transition"] == "fade" and n > 1 else 0.0
    t = min(t, min(c.seconds for c in clips) / 2.5) if t else 0.0
    if t:
        v, a, offset = "vv0", "a0", clips[0].seconds - t
        for i in range(1, n):
            fc.append(f"[{v}][vv{i}]xfade=transition=fade:duration={t:.3f}:offset={offset:.3f}[xv{i}]")
            fc.append(f"[{a}][a{i}]acrossfade=d={t:.3f}:c1=tri:c2=tri[xa{i}]")
            v, a = f"xv{i}", f"xa{i}"
            offset += clips[i].seconds - t
        total = sum(c.seconds for c in clips) - t * (n - 1)
    else:
        fc.append("".join(f"[vv{i}][a{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[cv][ca]")
        v, a, total = "cv", "ca", sum(c.seconds for c in clips)

    if max_duration_s is not None and total > float(max_duration_s):
        total = float(max_duration_s)

    if subtitle_ass is not None:
        fc.append(f"[{v}]ass='{ff_path(subtitle_ass)}'[vsub]")
        v = "vsub"

    if strip_all_audio:
        fc.append(f"[{a}]anullsink")
        cmd += ["-filter_complex", ";".join(fc), "-map", f"[{v}]", "-an", "-t", f"{total:.3f}",
                "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p",
                "-movflags", "+faststart", str(out)]
        return cmd

    eff_clip_vol = clip_audio_volume if clip_audio_volume is not None else (0.3 if voice_index is not None else 1.0)
    if o["keep_audio"] and any(c.has_audio for c in clips) and eff_clip_vol < 0.999:
        fc.append(f"[{a}]volume={eff_clip_vol:.3f}[aclip]")
        a = "aclip"

    if voice_index is not None:
        fc.append(f"[{voice_index}:a]aresample={SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,"
                  f"apad=whole_dur={total:.3f},atrim=0:{total:.3f}[vo_base]")
        if music_index is not None:
            fc.append("[vo_base]asplit=2[vo_mix][vo_sc]")
            vo_label = "vo_mix"
        else:
            vo_label = "vo_base"
        fc.append(f"[{a}][{vo_label}]amix=inputs=2:duration=first:normalize=0[avo]")
        a = "avo"

    if music_index is not None:
        fade_out = min(1.5, total / 4)
        fc.append(f"[{music_index}:a]aresample={SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,"
                  f"atrim=0:{total:.3f},volume={o['music_volume']:.3f},afade=t=out:st={total - fade_out:.3f}:d={fade_out:.3f}[mus]")
        mus_label = "mus"
        if voice_index is not None:
            ratio = max(2.0, min(16.0, abs(float(music_duck_db)) / 1.5))
            fc.append(f"[mus][vo_sc]sidechaincompress=threshold=0.02:ratio={ratio:.2f}:attack=25:release=250[mus_duck]")
            mus_label = "mus_duck"
        fc.append(f"[{a}][{mus_label}]amix=inputs=2:duration=first:normalize=0[mixed]")
        a = "mixed"

    has_sound = voice_index is not None or music_index is not None or (o["keep_audio"] and any(c.has_audio for c in clips))
    if has_sound:
        lufs_str = f"{int(round(loudnorm_lufs))}" if abs(loudnorm_lufs - round(loudnorm_lufs)) < 1e-6 else f"{loudnorm_lufs:.1f}"
        fc.append(f"[{a}]loudnorm=I={lufs_str}:TP=-1.5:LRA=11,aresample={SAMPLE_RATE}[aout]")
        a = "aout"
    cmd += ["-filter_complex", ";".join(fc), "-map", f"[{v}]", "-map", f"[{a}]", "-t", f"{total:.3f}",
            "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(out)]
    return cmd


def find_music(project_dir: Path, ref: Optional[str]) -> Optional[Path]:
    if not ref:
        return None
    for cand in (project_dir / ref, project_dir / AUDIO_DIR / ref):
        if cand.is_file() and cand.suffix.lower() in AUDIO_EXT and project_dir.resolve() in cand.resolve().parents:
            return cand
    raise ProjectError(f"muzik dosyasi bulunamadi: {ref} ({AUDIO_DIR} altina koy)")


def ready_clips(project_dir: Path, project: Project) -> tuple[list[Path], list[str]]:
    """(sirayla hazir klipler, eksik shot kimlikleri)."""
    have, missing = [], []
    for s in project.shots:
        p = project_dir / RENDER_DIR / f"{s.id}.mp4"
        (have if p.is_file() else missing).append(p if p.is_file() else s.id)
    return have, missing


def edit_project(project_dir: str | Path, project: Project, options: Optional[dict] = None, brand: Optional[dict] = None,
                 fps: Optional[int] = None, run=subprocess.run, probe_fn=probe, say=lambda s: None) -> dict:
    """Projeyi kurgular; her istenen oran icin bir dosya uretir. Eksik shot varsa hazir olanlarla devam eder."""
    d = Path(project_dir)
    proj_edit = project.edit.model_dump(exclude_none=True) if getattr(project, "edit", None) is not None else {}
    merged = {**proj_edit, **{k: v for k, v in (options or {}).items() if v is not None}}
    o = normalize_options(merged)
    paths, missing = ready_clips(d, project)
    if not paths:
        raise ProjectError("kurgulanacak klip yok: once shot'lari uret")
    ffmpeg = tool("ffmpeg")
    clips = []
    for p in paths:
        seconds, has_audio = probe_fn(p)
        clips.append(Clip(p, seconds, has_audio, p.stem))
    b = {**BRAND_DEFAULTS, **(brand or {})}
    card = o["end_card"] and any((b.get(k) or "").strip() for k in ("name", "tagline", "cta"))
    if o["end_card"] and not card:
        say("son kart atlandi: marka kitinde ad, slogan ya da cagri yok (Ayarlar)")
    logo = Path(b["logo"]) if card and b.get("logo") and Path(str(b["logo"])).is_file() else None
    if card:
        clips.append(Clip(None, o["end_card_s"], False, "son_kart"))
    music = find_music(d, o["music"])
    if o.get("beat_sync") and music is not None and len([c for c in clips if c.path]) > 1:
        from . import edit_beats
        beats = edit_beats.detect_beats(music)
        vid_indices = [idx for idx, c in enumerate(clips) if c.path]
        aligned = edit_beats.align_clip_durations_to_beats([clips[idx].seconds for idx in vid_indices], beats)
        for idx, new_s in zip(vid_indices, aligned):
            clips[idx].seconds = new_s
        say(f"vurus hizalama: {len(beats)} vurus tespit edildi")
    # Kare hizi: en akici klibinki (orn. LTX zamansal buyutucuyle 48 fps); okunamazsa projenin hizi.
    rates = [r for r in (clip_fps(c.path) for c in clips if c.path) if r] if fps is None and probe_fn is probe else []
    rate = fps or (min(60, round(max(rates))) if rates else None) or project.fps or 24
    out_dir = d / FINAL_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    results = []
    targets = o.get("targets")
    with tempfile.TemporaryDirectory(prefix="studio_edit_") as td:
        td_path = Path(td)
        voice_track, cues = resolve_voiceover_track(
            d,
            o.get("voiceover"),
            o.get("captions"),
            td_path,
            ffmpeg=ffmpeg,
            run=run,
            say=say,
        )
        cap_cfg = o.get("captions") or {}
        cap_enabled = bool(cap_cfg.get("enabled") and cap_cfg.get("burn_in", True) and cues)
        duck_db = float(o.get("music_duck_db") if o.get("music_duck_db") is not None else -12.0)
        clip_vol = o.get("clip_audio_volume")

        render_jobs: list[tuple[Optional[str], str]] = []
        if targets:
            for tgt in targets:
                if tgt == "etsy":
                    etsy_aspects = [a for a in o["aspects"] if a in ("4:5", "1:1")] or ["4:5"]
                    for a in etsy_aspects:
                        render_jobs.append(("etsy", a))
                elif tgt == "social":
                    render_jobs.append(("social", "9:16"))
        else:
            for a in o["aspects"]:
                render_jobs.append((None, a))

        for tgt, aspect in render_jobs:
            w, h = target_size(project.width, project.height, aspect, o["fit"])
            tag = "kaynak" if aspect == "source" else aspect.replace(":", "x")
            fname = f"{project.project}__{tgt}__{tag}.mp4" if tgt else f"{project.project}__{tag}.mp4"
            dst = out_dir / fname
            tmp = out_dir / f"{dst.stem}.tmp.mp4"
            is_etsy = tgt == "etsy"
            is_social = tgt == "social"
            sub_ass = (
                build_ass_subtitles(cues, td_path / f"sub_{tgt or 'all'}_{tag}.ass", w, h)
                if (cap_enabled and not is_etsy)
                else None
            )
            cmd = build_command(
                clips,
                tmp,
                w,
                h,
                rate,
                o,
                music=None if is_etsy else music,
                brand=b,
                logo=logo,
                text_dir=td_path,
                font=system_font(),
                ffmpeg=ffmpeg,
                voice_track=None if is_etsy else voice_track,
                subtitle_ass=sub_ass,
                strip_all_audio=is_etsy,
                clip_audio_volume=clip_vol,
                music_duck_db=duck_db,
                loudnorm_lufs=-14.0 if is_social else -16.0,
                max_duration_s=15.0 if is_etsy else None,
            )
            say(f"kurgu ({tgt or 'genel'}): {aspect} ({w}x{h})")
            cp = run(cmd, capture_output=True, text=True, timeout=1800)
            if cp.returncode != 0 or not tmp.is_file():
                tmp.unlink(missing_ok=True)
                raise ProjectError(f"kurgu basarisiz ({aspect}): {(cp.stderr or '').strip()[-400:]}")
            tmp.replace(dst)
            raw_sec = sum(c.seconds for c in clips) - (o["transition_s"] * (len(clips) - 1) if o["transition"] == "fade" else 0)
            out_entry: dict = {
                "aspect": aspect,
                "file": dst.name,
                "width": w,
                "height": h,
                "bytes": dst.stat().st_size,
                "seconds": round(min(15.0, raw_sec) if is_etsy else raw_sec, 2),
            }
            if tgt:
                out_entry["target"] = tgt
            results.append(out_entry)
    record = {"created_at": time.strftime("%Y-%m-%d %H:%M:%S"), "options": o, "clips": [c.label for c in clips],
              "missing": missing, "outputs": results}
    (out_dir / "index.json").write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
    return record


def load_final(project_dir: Path) -> Optional[dict]:
    try:
        rec = json.loads((project_dir / FINAL_DIR / "index.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return rec if isinstance(rec, dict) else None
