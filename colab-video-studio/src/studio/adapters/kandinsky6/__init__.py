"""Kandinsky 6.0 Pro / Lite + VSR 2.0 (MIT) adaptoru.

Tek projede sahne bazli kalite karmasini destekler:
  - `pro_distill` (varsayilan): 29B Pro Distill INT8 ConvRot · PiFlow 10 adim, CFG=1.0
  - `lite_distill`: 3B Lite Distill INT8 ConvRot · PiFlow 10 adim, CFG=1.0 (~3x hizli / ekonomik)
  - `lite_full`: 3B Lite Base INT8 ConvRot · 50 adim, CFG=5.0
  - `pro_full`: 29B Pro Base BF16 · 50 adim, CFG=5.0 + MagCache (opt-in `pro_full_bf16`)

Opsiyonel yan modeller:
  - `vsr2_fullhd`: Kandinsky 6.0 VSR 2.0 (2-adim 2.25x Full-HD 1080p, 44.1 kHz ses korumali)
  - `beautifier`: Qwen3.5-9B otomatik sahne/ses prompt zenginlestirici
"""
from __future__ import annotations

import math
import re

from ...project import Project, Shot
from .. import base
from .graph import build_graph

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]

_PRESET_FILE_KEYS = {
    "pro_distill": "pro_distill_files",
    "lite_distill": "lite_distill_files",
    "lite_full": "lite_full_files",
    "pro_full": "pro_full_files",
}
_AUDCAP_RE = re.compile(r"<AUDCAP>(.*?)<ENDAUDCAP>", re.IGNORECASE | re.DOTALL)
_SOUNDSCAPE_RE = re.compile(r"(?im)^overall_soundscape\s*:\s*(.+)$")


def snap_frames(n: int) -> int:
    return base.snap_frames(MANIFEST, n)


def native_base_size(width: int, height: int) -> tuple[int, int]:
    """Kandinsky 6.0 taban DiT cozunurlugunu resmi 480p egitim alanina (max_area=414720, max_side=864) uyarlar.

    Kandinsky 6.0 Pro/Lite resmi `core_contract.py` kontratinda `max_area=414720` (480x864 / 864x480 /
    576x720 / 640x640) ile egitilmistir. 768x1344 gibi daha buyuk bir proje boyutu taban DiT'e dogrudan
    verilirse 3B dikkat maliyeti karesel (~6x) patlar ve VRAM ~64 GB'a cikar; Full-HD (1080p) yalniz
    2-adim VSR 2.0 ile uretilmelidir.
    """
    c = MANIFEST["constraints"]
    mult = int(c.get("dim_multiple") or 16)
    min_side = int(c.get("min_side") or 256)
    max_side = int(c.get("max_side") or 864)
    max_pixels = int(c.get("max_pixels") or 414720)

    w = max(1, int(width))
    h = max(1, int(height))
    if (
        min_side <= w <= max_side
        and min_side <= h <= max_side
        and w * h <= max_pixels
        and w % mult == 0
        and h % mult == 0
    ):
        return w, h

    scale = min(1.0, max_side / max(w, h), math.sqrt(max_pixels / (w * h)))
    if scale == 1.0 and min(w, h) < min_side:
        scale = min_side / min(w, h)
    nw = max(min_side, min(max_side, int(round((w * scale) / mult)) * mult))
    nh = max(min_side, min(max_side, int(round((h * scale) / mult)) * mult))
    while nw * nh > max_pixels:
        if nw >= nh and nw - mult >= min_side:
            nw -= mult
        elif nh - mult >= min_side:
            nh -= mult
        else:
            break
    return nw, nh


def _preset_spec(preset: str | None) -> dict:
    p = preset or MANIFEST["defaults"]["preset"]
    specs = MANIFEST["presets"]["*"]
    return specs.get(p) or specs[MANIFEST["defaults"]["preset"]]


def settings_for(project: Project, shot: Shot) -> dict:
    """Varsayilanlar <- preset <- proje defaults <- shot ayarlari.

    PiFlow damitilmis on-ayarlari (`pro_distill`, `lite_distill`) kesin olarak 10 adim, CFG=1.0 ve
    euler/simple icin egitilmistir. Baska bir modelden (orn. MiniMax-H3 `steps=20`/`4`,
    `sampler="res_multistep"`) kalan degerlerin sureyi 2x sisirmemesi veya kaliteyi bozmamasi icin
    PiFlow sabitleri korunur.
    """
    user = project.resolved(shot)
    preset = user.get("preset") or MANIFEST["defaults"]["preset"]
    spec = _preset_spec(preset)
    out = {**MANIFEST["defaults"], **spec, **user, "preset": preset}
    if spec.get("piflow"):
        out["steps"] = int(spec["steps"])
        out["cfg"] = 1.0
        out["sampler"] = "euler"
        out["scheduler"] = "simple"
    return out


def _shot_uses_vsr(project: Project, shot: Shot) -> bool:
    if shot.upscale_2k is not None:
        return bool(shot.upscale_2k)
    return "vsr2_fullhd" in base.enabled_components(MANIFEST, project)


def _beautifier_enabled(project: Project) -> bool:
    return "beautifier" in base.enabled_components(MANIFEST, project)


def split_prompt_audio(prompt: str, explicit_audio: str | None = None) -> tuple[str, str]:
    """Video tarifinden varsa <AUDCAP>...</AUDCAP> veya overall_soundscape satirini ayirir."""
    video = (prompt or "").strip()
    audio = (explicit_audio or "").strip()
    m_tag = _AUDCAP_RE.search(video)
    if m_tag:
        if not audio:
            audio = m_tag.group(1).strip()
        video = _AUDCAP_RE.sub("", video).strip()
    m_sc = _SOUNDSCAPE_RE.search(video)
    if m_sc:
        if not audio:
            audio = m_sc.group(1).strip()
        video = _SOUNDSCAPE_RE.sub("", video).strip()
    return video, audio


def validate(project: Project) -> list[str]:
    errs = base.validate(MANIFEST, project)
    valid_presets = set(MANIFEST["presets"]["*"].keys())
    for s in project.shots:
        user = project.resolved(s)
        preset = user.get("preset") or MANIFEST["defaults"]["preset"]
        if preset not in valid_presets:
            errs.append(f"{s.id}: preset={preset!r} gecersiz (gecerliler: {', '.join(sorted(valid_presets))})")
        video_text, _ = split_prompt_audio(s.prompt, getattr(s, "audio_caption", None))
        if video_text.count("<S>") != video_text.count("<E>"):
            errs.append(f"{s.id}: Kandinsky 6 konusma etiketleri (<S>...<E>) eslesmiyor")
    return errs


def profile_for(bucket: str, requested: str | None = None) -> str:
    return base.profile_for(MANIFEST, bucket, requested)


def files_for(profile: str, project: Project, shots: list[Shot]) -> list[dict]:
    """Paylasilan kodlayicilar + yalniz bu calistirmadaki shot'larin kullandigi DiT / VSR 2.0 / Beautifier dosyalari."""
    prof = MANIFEST["profiles"][profile]
    files = list(prof["files"])
    seen: set[str] = {str(f.get("dest") or f["path"]) for f in files}

    def _add(items: list[dict]) -> None:
        for item in items:
            key = str(item.get("dest") or item["path"])
            if key not in seen:
                seen.add(key)
                files.append(item)

    used_presets = {settings_for(project, s)["preset"] for s in shots} or {MANIFEST["defaults"]["preset"]}
    for preset in sorted(used_presets):
        fk = _PRESET_FILE_KEYS.get(preset)
        if fk:
            _add(prof.get(fk, []))

    if any(_shot_uses_vsr(project, s) for s in shots):
        _add(prof.get("vsr2_files", []))

    if _beautifier_enabled(project):
        _add(prof.get("beautifier_files", []))

    return files


def install_for(profile: str, project: Project, shots: list[Shot]) -> dict:
    """VSR 2.0 kullanilmiyorsa kandinsky6-sr ozel dugumunu klonlamayi atlar (hizli acilis)."""
    ins = dict(MANIFEST["install"])
    need_vsr = any(_shot_uses_vsr(project, s) for s in shots)
    nodes = list(ins.get("custom_nodes") or [])
    if not need_vsr:
        nodes = [n for n in nodes if n.get("name") != "kandinsky6-sr"]
    ins["custom_nodes"] = nodes
    return ins


def build_job(project: Project, shot: Shot, profile: str, input_names: dict[str, str]) -> dict:
    r = settings_for(project, shot)
    spec = _preset_spec(r["preset"])
    weights = MANIFEST["profiles"][profile]["weights"]
    unet_name = weights[spec["weight_key"]]
    video_caption, audio_caption = split_prompt_audio(shot.prompt, getattr(shot, "audio_caption", None))
    use_vsr = _shot_uses_vsr(project, shot)
    gen_w, gen_h = native_base_size(project.width, project.height)
    return build_graph(
        video_caption=video_caption,
        audio_caption=audio_caption,
        negative_prompt=str(r.get("negative") or ""),
        weights=weights,
        unet_name=unet_name,
        first_frame=input_names.get("first") if shot.mode == "i2v" else None,
        width=gen_w,
        height=gen_h,
        length=base.length_of(MANIFEST, shot),
        fps=base.fps_of(MANIFEST, project),
        steps=int(r["steps"]),
        cfg=float(r["cfg"]),
        seed=int(r["seed"]),
        sampler=str(r["sampler"]),
        scheduler=str(r["scheduler"]),
        audio_scale=float(spec["audio_scale"]),
        filename_prefix=shot.id,
        use_magcache=bool(spec.get("magcache", False)),
        use_beautifier=_beautifier_enabled(project),
        use_vsr=use_vsr,
        vsr_scale="2.25x",
        vsr_steps=5,
    )
