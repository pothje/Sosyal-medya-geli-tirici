"""MiniMax-H3 adaptoru: manifest (bildirimsel) + graf uretici.

Iki model ailesi: fl2va (kareden videoya: i2v / flf2v / l2v) ve ref2va (referanstan: ref; kontrol
videosu: control — ControlNet Union yamasi ref2va modelinin ustune eklenir).
"""
from __future__ import annotations

import copy
import re

from ...project import Project, ProjectError, Shot, _handle_boundary_pattern, prompt_mentions_handle
from .. import base
from .graph import build_graph

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]
PRESETS = tuple(MANIFEST["presets"]["*"])
FAMILIES: dict = MANIFEST["families"]
PICTURE_TAG = "<Picture 1>"
AUDIOLOCK_CUSTOM_NODE = {
    "url": "https://github.com/SveSop/ComfyUI-H3-NativeAudioLock",
    "requirements": False,
}
ANYFLOW2_CUSTOM_NODE = {
    "url": "https://github.com/NVlabs/AnyFlow",
    "branch": "anyflow2-comfyui",
    "name": "AnyFlow2",
    "requirements": False,
}

# Kontrol videosu, uretilecek kliple ayni fps / kare sayisi / boyutta olmali (bundle.py uydurur).
CONFORM_CONTROL = True


def snap_frames(n: int) -> int:
    return base.snap_frames(MANIFEST, n)


def _loras(profile: str | None = None) -> dict:
    prof = MANIFEST["profiles"][profile or MANIFEST["default_profile"]["40"]]
    return prof["weights"]["loras"]


# -- Resmi istem bicimi ---------------------------------------------------------------------------------------------
# Kaynak: MiniMax-AI/MiniMax-H3 `skills/h3-prompt-writing/references/base-en.txt` (2026-11-18). Model bu kalipla
# egitildi: ilk satir kare hizalama yonergesi, bos satir, sonra uc alan. Kullanici duz metin yazarsa burada sarilir.
BODY_FIELD = "integrated_multimodal_description"
SOUND_FIELD = "overall_soundscape"
MUSIC_FIELD = "non_diegetic_music"
DEFAULT_SOUND = "Quiet indoor room ambience with soft, natural sounds that match the on-screen action."
I2V_LINE = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced."
ALIGN = "How the reference pictures align with the target video \u2014 "
_FIELD_RE = re.compile(r"(?im)(?:^|(?<=[\s.]))(%s|%s|%s)\s*:\s*" % (BODY_FIELD, SOUND_FIELD, MUSIC_FIELD))
_SHOT_RE = re.compile(r"\[Shot (\d+)\]")
_NO_MUSIC_RE = re.compile(r"(?i)^(none|no music|no background music|silent|silence)\b")


def _instruction(mode: str, seconds: float, last_shot: int) -> str:
    if mode == "i2v":
        return I2V_LINE
    if mode == "flf2v":
        return (f"{ALIGN}Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; "
                f"Picture 2 (from Shot {last_shot}) aligns with the {seconds:.2f}-second mark of the target video.")
    return f"{ALIGN}<Picture 1> (from [Shot {last_shot}]) aligns with the {seconds:.2f}-second mark of the target video."


def format_prompt(prompt: str, mode: str, seconds: float) -> str:
    """Kareden videoya modlari (i2v / flf2v / l2v) icin istemi resmi kaliba sokar.

    Zaten kalipta yazilmis istem (yonerge satiriyla baslayan) oldugu gibi birakilir. Duz metinde `overall_soundscape:`
    ve `non_diegetic_music:` parcalari ayrilir, geri kalani `[Shot 1]` govdesi olur. Ses alani bossa notr bir ortam
    sesi, muzik alani bossa `N/A` yazilir: bos ses alani modeli istenmeyen konusma uretmeye iter.
    """
    text = prompt.strip()
    if mode not in ("i2v", "flf2v", "l2v") or text.startswith(("For the target video", "How the reference pictures")):
        return text
    parts = {BODY_FIELD: "", SOUND_FIELD: "", MUSIC_FIELD: ""}
    pieces = _FIELD_RE.split(text)                      # [on metin, alan, deger, alan, deger, ...]
    lead = pieces[0].strip()
    for name, value in zip(pieces[1::2], pieces[2::2]):
        parts[name.lower()] = (parts[name.lower()] + " " + value.strip()).strip()
    body = " ".join(x for x in (lead, parts[BODY_FIELD]) if x)
    if not _SHOT_RE.search(body):
        body = "[Shot 1] " + body
    last_shot = max(int(n) for n in _SHOT_RE.findall(body))
    return "\n\n".join([
        _instruction(mode, seconds, last_shot),
        f"{BODY_FIELD}: {body}",
        f"{SOUND_FIELD}: {parts[SOUND_FIELD] or DEFAULT_SOUND}",
        f"{MUSIC_FIELD}: {'N/A' if not parts[MUSIC_FIELD] or _NO_MUSIC_RE.match(parts[MUSIC_FIELD]) else parts[MUSIC_FIELD]}",
    ])


def settings_for(project: Project, shot: Shot, profile: str | None = None) -> dict:
    """Preset'in sablon degerleri (adim sayisi, LoRA); proje/shot ayarlari bunlari ezer."""
    user = project.resolved(shot)
    preset = user.get("preset") or MANIFEST["defaults"]["preset"]
    if preset not in PRESETS:
        raise ProjectError(f"{shot.id}: preset='{preset}' gecersiz ({', '.join(PRESETS)})")
    tpl = MANIFEST["presets"]["*"][preset]
    family = FAMILIES.get(shot.mode)
    loras_map = _loras(profile)
    if tpl["lora"] and family and preset not in loras_map[family]:
        ok = ", ".join(p for p in PRESETS if not MANIFEST["presets"]["*"][p]["lora"] or p in loras_map[family])
        raise ProjectError(f"{shot.id}: preset='{preset}' mode={shot.mode} icin yok (olanlar: {ok})")
    out = {**MANIFEST["defaults"], **tpl, **user, "preset": preset}
    if tpl["lora"]:                   # LoRA kendi adim sayisi ve ornekleyicisiyle egitildi: projenin genel ayari bozmasin
        if shot.steps is None:
            out["steps"] = tpl["steps"]
        if shot.sampler is None and tpl.get("sampler"):
            out["sampler"] = tpl["sampler"]
    return out


def remap_sticky_tags(prompt: str, shot: Shot) -> str:
    """Shot'taki yapiskan `<Picture K>` ve insansi `@etiket` anislarini ComfyUI `<Picture 1..N>` sirasina derler."""
    if FAMILIES.get(shot.mode) != "ref2va":
        return prompt
    pairs = shot.resolved_ref_tags()
    if not pairs:
        return prompt
    out = prompt
    mapping = {sticky: f"<Picture {slot}>" for slot, (_, sticky) in enumerate(pairs, 1)}
    if not all(k == v for k, v in mapping.items()):
        pattern = re.compile("|".join(re.escape(k) for k in sorted(mapping, key=len, reverse=True)))
        out = pattern.sub(lambda m: mapping[m.group(0)], out)

    handle_pairs = shot.resolved_ref_handles()
    path_to_slot = {ref_path: f"<Picture {slot}>" for slot, (ref_path, _) in enumerate(pairs, 1)}
    for ref_path, handle in sorted(handle_pairs, key=lambda item: len(item[1]), reverse=True):
        target_tag = path_to_slot.get(ref_path)
        if target_tag:
            out = _handle_boundary_pattern(handle).sub(target_tag, out)
    return out


def validate(project: Project, profile: str | None = None) -> list[str]:
    errs = base.validate(MANIFEST, project)
    eff_profile = effective_profile(project, "40", profile)
    for s in project.shots:
        if getattr(s, "audio_lock", False) and not s.audio:
            errs.append(f"{s.id}: audio_lock icin shot.audio (ses dosyasi) secilmeli")
        if s.mode not in FAMILIES:
            continue  # yetenek hatasi base.validate'te raporlandi
        try:
            settings_for(project, s, profile=eff_profile)
        except ProjectError as e:
            errs.append(str(e))
        if FAMILIES[s.mode] == "ref2va":
            ref_pairs = s.resolved_ref_tags()
            if ref_pairs:
                handle_by_path = dict(s.resolved_ref_handles())
                seen_tags: dict[str, str] = {}
                dup_tags: list[str] = []
                for ref_path, tag in ref_pairs:
                    if tag in seen_tags and seen_tags[tag] != ref_path:
                        dup_tags.append(tag)
                    seen_tags[tag] = ref_path
                if dup_tags:
                    errs.append(f"{s.id}: ayni etiket birden fazla referansa atanmis: {', '.join(sorted(set(dup_tags)))}")
                missing_labels = [
                    f"{handle_by_path.get(ref_path, tag)} ({tag})"
                    for ref_path, tag in ref_pairs
                    if tag not in s.prompt and not prompt_mentions_handle(s.prompt, handle_by_path.get(ref_path, ""))
                ]
                if missing_labels:
                    errs.append(f"{s.id}: prompt referans gorselleri {', '.join(missing_labels)} ile anmali; etiketsiz referans dikkate alinmaz")
            for i in range(1, len(s.ref_videos) + 1):
                if f"<Video {i}>" not in s.prompt:
                    errs.append(f"{s.id}: prompt referans videosunu '<Video {i}>' etiketiyle anmali")
            for i in range(1, len(s.ref_audios) + 1):
                if f"<Audio {i}>" not in s.prompt:
                    errs.append(f"{s.id}: prompt referans sesini '<Audio {i}>' etiketiyle anmali")
    return errs


def profile_for(bucket: str, requested: str | None = None) -> str:
    return base.profile_for(MANIFEST, bucket, requested)


def effective_profile(project: Project, bucket: str = "40", requested: str | None = None) -> str:
    if requested:
        return profile_for(bucket, requested)
    if "hybrid_unet" in base.enabled_components(MANIFEST, project) and "hybrid-40" in MANIFEST["profiles"]:
        return "hybrid-40"
    return profile_for(bucket, None)


def _shot_uses_realism(project: Project, shot: Shot, resolved: dict, comps: set[str]) -> bool:
    """Shot bazli realism_people karari: 4-adimli AnyFlow2'ye acikca istenmedikce bulasmaz."""
    explicit = getattr(shot, "realism_people", None)
    if explicit is not None:
        return bool(explicit)
    if resolved.get("anyflow2"):
        return False
    return "realism_people" in comps


def _shot_uses_upscaler(project: Project, shot: Shot, comps: set[str]) -> tuple[bool, bool]:
    """(use_latent_upscaler, use_regenerate_2k) shot bazli karari."""
    explicit = getattr(shot, "upscale_2k", None)
    if explicit is True:
        return True, True
    if explicit is False:
        return False, False
    return ("latent_upscaler" in comps or "regenerate_2k" in comps), ("regenerate_2k" in comps)


def files_for(profile: str, project: Project, shots: list[Shot]) -> list[dict]:
    """Ortak agirliklar + kullanilan model aileleri + (varsa) LoRA'lar, Latent x2, Regenerate-2K, Realism ve ControlNet."""
    prof = MANIFEST["profiles"][profile]
    files = list(prof["files"])
    seen_dests = {f.get("dest", f["path"]) for f in files}

    def _add(entries: list[dict]) -> None:
        for f in entries:
            dest_key = f.get("dest", f["path"])
            if dest_key not in seen_dests:
                seen_dests.add(dest_key)
                files.append(f)

    for family in sorted({FAMILIES[s.mode] for s in shots}):
        _add(prof["family_files"][family])
    resolved_map = {s.id: settings_for(project, s, profile=profile) for s in shots}
    for key in sorted({(FAMILIES[s.mode], resolved_map[s.id]["preset"]) for s in shots
                       if resolved_map[s.id]["lora"]}):
        _add(prof["lora_files"][key[0]][key[1]])
    if any(s.mode == "control" for s in shots):
        _add(prof["patch_files"])
    comps = set(base.enabled_components(MANIFEST, project))
    needs_up = any(_shot_uses_upscaler(project, s, comps)[0] for s in shots)
    needs_reg = any(_shot_uses_upscaler(project, s, comps)[1] for s in shots)
    needs_real = any(_shot_uses_realism(project, s, resolved_map[s.id], comps) for s in shots)
    if (needs_up or "latent_upscaler" in comps or "regenerate_2k" in comps) and prof.get("upscaler_files"):
        _add(prof["upscaler_files"])
    if (needs_reg or "regenerate_2k" in comps) and prof.get("regenerate_files"):
        _add(prof["regenerate_files"])
    if (needs_real or ("realism_people" in comps and not shots)) and prof.get("realism_files"):
        _add(prof["realism_files"])
    return files


def install_for(profile: str, project: Project, shots: list[Shot]) -> dict:
    """Projeye/sahnelere gore ihtiyac duyulan ComfyUI ozel node listesini dondurur."""
    ins = copy.deepcopy(MANIFEST["install"])
    nodes = list(ins.get("custom_nodes") or [])
    urls = {str(n.get("url") or n.get("repo") or "").rstrip("/") for n in nodes}
    if any(getattr(s, "audio_lock", False) for s in shots):
        if AUDIOLOCK_CUSTOM_NODE["url"] not in urls:
            nodes.append(dict(AUDIOLOCK_CUSTOM_NODE))
            urls.add(AUDIOLOCK_CUSTOM_NODE["url"])
    comps = base.enabled_components(MANIFEST, project)
    uses_anyflow2 = ("anyflow2_4step" in comps) or any(
        settings_for(project, s, profile=profile).get("anyflow2") for s in shots
    )
    if uses_anyflow2 and ANYFLOW2_CUSTOM_NODE["url"] not in urls:
        nodes.append(dict(ANYFLOW2_CUSTOM_NODE))
    ins["custom_nodes"] = nodes
    return ins


def build_job(project: Project, shot: Shot, profile: str, input_names: dict[str, str]) -> dict:
    """Bir shot icin ComfyUI API grafigi. input_names: {'first', 'last', 'ref', 'ref_1'..'ref_8', 'ref_video_0'.., 'ref_audio_0'.., 'control', 'audio'}."""
    r = settings_for(project, shot, profile=profile)
    w = MANIFEST["profiles"][profile]["weights"]
    family = FAMILIES[shot.mode]
    lora = w["loras"][family][r["preset"]] if r["lora"] else None
    length = base.length_of(MANIFEST, shot)
    fps = base.fps_of(MANIFEST, project)
    comps = set(base.enabled_components(MANIFEST, project))

    use_upscaler, use_regenerate = _shot_uses_upscaler(project, shot, comps)
    latent_upscaler = w.get("latent_upscaler") if use_upscaler else None
    regenerate_lora = w.get("regenerate_lora") if use_regenerate else None
    audio_lock_file = input_names.get("audio") if getattr(shot, "audio_lock", False) else None
    extra_loras: list[tuple[str, float]] = []
    prompt_raw = remap_sticky_tags(shot.prompt, shot)
    if _shot_uses_realism(project, shot, r, comps) and w.get("realism_lora"):
        extra_loras.append((w["realism_lora"], 0.7))
        if "r34l1sm" not in prompt_raw:
            prompt_raw = f"r34l1sm, {prompt_raw}"

    ref_images = [input_names["ref"]] if input_names.get("ref") else []
    for i in range(1, 9):
        if input_names.get(f"ref_{i}"):
            ref_images.append(input_names[f"ref_{i}"])
    ref_videos = [input_names[f"ref_video_{i}"] for i in range(3) if input_names.get(f"ref_video_{i}")]
    ref_audios = [input_names[f"ref_audio_{i}"] for i in range(3) if input_names.get(f"ref_audio_{i}")]
    return build_graph(
        prompt=format_prompt(prompt_raw, shot.mode, length / fps),
        weights={"unet": w[family]["unet"], "clip": w["clip"], "video_vae": w["video_vae"], "audio_vae": w["audio_vae"]},
        lora=lora,
        lora_shift=w.get("lora_shifts", {}).get(lora) if lora else None,
        anyflow2_mode=("ref2va" if family == "ref2va" else "t2va") if r.get("anyflow2") else None,
        extra_loras=extra_loras or None,
        latent_upscaler=latent_upscaler,
        regenerate_lora=regenerate_lora,
        audio_lock_file=audio_lock_file,
        reference=family == "ref2va",
        ref_image=ref_images[0] if ref_images else None,
        ref_images=ref_images[1:] if len(ref_images) > 1 else None,
        ref_videos=ref_videos or None,
        ref_audios=ref_audios or None,
        ref_image_size=shot.ref_image_size or "match",
        control_video=input_names.get("control"),
        control_patch=w["control_patch"] if shot.mode == "control" else None,
        first_frame=input_names.get("first"),
        last_frame=input_names.get("last"),
        width=project.width,
        height=project.height,
        length=length,
        steps=r["steps"],
        seed=r["seed"],
        sampler=r["sampler"],
        scheduler=r["scheduler"],
        fps=fps,
        filename_prefix=shot.id,
    )
