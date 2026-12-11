"""InfiniteTalk (MeiGen-AI) adaptörü: tek portre + seslendirme ile dudak senkronlu konuşan UGC avatar."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from ... import director as director_mod
from ... import voiceover as vo_mod
from ...project import PROJECT_FILE, Project, ProjectError, Shot, ensure_layout, load_project
from .. import base
from .graph import build_graph

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]
PRESETS = ("fast", "full")


def settings_for(project: Project, shot: Shot) -> dict:
    user = project.resolved(shot)
    preset = user.get("preset") or MANIFEST["defaults"]["preset"]
    if preset not in PRESETS:
        raise ProjectError(f"{shot.id}: preset='{preset}' geçersiz ({', '.join(PRESETS)})")
    return {**MANIFEST["defaults"], **MANIFEST["presets"]["i2v"][preset], **user, "preset": preset}


def validate(project: Project) -> list[str]:
    errs = base.validate(MANIFEST, project)
    for s in project.shots:
        audio_ref = s.audio or (s.ref_audios[0] if s.ref_audios else None)
        if not audio_ref:
            errs.append(f"{s.id}: InfiniteTalk için seslendirme dosyası ('audio') gerekli (04_assets/audio/...)")
    return errs


def profile_for(bucket: str, requested: str | None = None) -> str:
    if requested:
        return base.profile_for(MANIFEST, bucket, requested)
    b = bucket if bucket in MANIFEST["default_profile"] else "40"
    return base.profile_for(MANIFEST, b, None)


def files_for(profile: str, project: Project, shots: list[Shot]) -> list[dict]:
    prof = MANIFEST["profiles"][profile]
    files = list(prof["files"])
    if any(settings_for(project, s).get("lora") for s in shots):
        files += prof.get("lora_files", [])
    return files


def build_job(project: Project, shot: Shot, profile: str, input_names: dict[str, str]) -> dict:
    r = settings_for(project, shot)
    w = MANIFEST["profiles"][profile]["weights"]
    audio_name = input_names.get("audio") or input_names.get("ref_audio_0")
    return build_graph(
        prompt=shot.prompt,
        negative=r["negative"],
        weights=w,
        first_frame=input_names.get("first") or "",
        audio_file=audio_name or "",
        width=project.width,
        height=project.height,
        length=base.length_of(MANIFEST, shot),
        steps=int(r["steps"]),
        cfg=float(r["cfg"]),
        shift=float(r["shift"]),
        seed=int(r["seed"]),
        fps=base.fps_of(MANIFEST, project),
        use_lora=bool(r.get("lora", True)),
        filename_prefix=shot.id,
    )


def create_talking_avatar_shot(
    project_dir: str | Path,
    *,
    avatar_image: str,
    audio_ref: str | None = None,
    script: str = "",
    voice: str | None = None,
    lang: str = "tr",
    rate: int = 180,
    shot_id: str | None = None,
    name: str | None = None,
    action_prompt: str = "",
    director: dict[str, Any] | None = None,
    switch_to_infinitetalk: bool = True,
) -> dict[str, Any]:
    """Sunucu fotoğrafı + konuşma metni (0 CU TTS) veya ses dosyasından InfiniteTalk UGC shot kurar."""
    root = Path(project_dir)
    ensure_layout(root)
    load_project(root)

    raw = json.loads((root / PROJECT_FILE).read_text(encoding="utf-8"))
    shots = list(raw.get("shots", []))
    existing = {s["id"] for s in shots}
    base_id = re.sub(r"[^A-Za-z0-9_\-]", "_", (shot_id or f"ugc_{len(shots) + 1}")).strip("_")[:50] or "ugc_1"
    if not base_id[0].isalnum():
        base_id = "u_" + base_id
    sid = base_id
    n = 2
    while sid in existing:
        sid = f"{base_id}_{n}"
        n += 1

    vo_info: dict[str, Any] | None = None
    final_audio = (audio_ref or "").strip()
    if not final_audio:
        if not (script or "").strip():
            raise ProjectError("Konuşan UGC avatar için ses dosyası veya konuşma metni (script) gerekli.")
        vo_info = vo_mod.synthesize_voiceover(root, script, output_id=f"{sid}_vo", voice=voice, lang=lang, rate=rate)
        final_audio = vo_info["path"]
        duration_s = float(vo_info["duration_s"])
    else:
        duration_s = vo_mod.probe_audio_duration(root / final_audio) if (root / final_audio).is_file() else 5.0

    fps = int(MANIFEST["constraints"]["fps"])
    raw_frames = max(17, min(481, round(max(1.5, duration_s + 0.35) * fps) + 1))
    frames = base.snap_frames(MANIFEST, raw_frames)

    base_prompt = (action_prompt or "").strip() or (
        "Authentic UGC creator speaking warmly and naturally directly to camera while presenting the handcrafted product, "
        "expressive natural lip synchronization, subtle blinking, realistic hand and head micro-gestures, soft natural window lighting."
    )
    dir_cfg = director_mod.normalize_director(director)
    final_prompt = director_mod.apply_director_prompt(base_prompt, dir_cfg, kind="video") if dir_cfg else base_prompt

    if switch_to_infinitetalk:
        raw["model"] = NAME
        raw.pop("fps", None)

    s_rec: dict[str, Any] = {
        "id": sid,
        "name": (name or f"UGC Avatar ({duration_s:.1f}s)")[:64],
        "mode": "i2v",
        "first": avatar_image,
        "audio": final_audio,
        "length": frames,
        "prompt": final_prompt,
        **({"director": dir_cfg} if dir_cfg else {}),
    }
    shots.append(s_rec)
    raw["shots"] = shots
    Project.model_validate(raw)
    tmp = root / (PROJECT_FILE + ".tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(root / PROJECT_FILE)

    return {
        "shot_id": sid,
        "audio": final_audio,
        "duration_s": duration_s,
        "frames": frames,
        "model": raw["model"],
        "voiceover": vo_info,
    }
