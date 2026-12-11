"""Wan 2.2 14B adaptoru (Apache-2.0; bolge kisiti yok; senkron ses uretmez)."""
from __future__ import annotations

from ...project import Project, ProjectError, Shot
from .. import base
from .graph import build_graph

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]
PRESETS = ("full", "fast")


def settings_for(project: Project, shot: Shot) -> dict:
    """Mod + preset'e gore sablon degerleri; proje/shot ayarlari bunlari ezer."""
    user = project.resolved(shot)
    preset = user.get("preset") or MANIFEST["defaults"]["preset"]
    if preset not in PRESETS:
        raise ProjectError(f"{shot.id}: preset='{preset}' gecersiz ({', '.join(PRESETS)})")
    out = {**MANIFEST["defaults"], **MANIFEST["presets"][shot.mode][preset], **user, "preset": preset}
    if "steps" in user and "split_step" not in user:
        out["split_step"] = max(1, out["steps"] // 2)   # adim sayisi degistiyse gecisi ortala
    return out


def validate(project: Project) -> list[str]:
    errs = base.validate(MANIFEST, project)
    for s in project.shots:
        if s.mode not in MANIFEST["presets"]:
            continue  # yetenek hatasi base.validate'te raporlandi
        try:
            r = settings_for(project, s)
        except ProjectError as e:
            errs.append(str(e))
            continue
        if not 0 < r["split_step"] < r["steps"]:
            errs.append(f"{s.id}: split_step={r['split_step']} 1..{r['steps'] - 1} araliginda olmali")
        if s.mode == "control" and r["preset"] == "fast" and not s.ref:
            # 2026-11-16, A100: referanssiz + hizli ayarda model kontrol videosunun kendisini geri verdi.
            errs.append(f"{s.id}: kontrol modunda hizli ayar icin 'ref' (gorunum referans gorseli) gerekli; "
                        "referanssiz uretim kontrol videosunu aynen geri veriyor")
    return errs


def profile_for(bucket: str, requested: str | None = None) -> str:
    return base.profile_for(MANIFEST, bucket, requested)


def _resolve_camera_lora(profile: str, key: str | None) -> tuple[str | None, dict | None]:
    if not key:
        return None, None
    spec = MANIFEST["profiles"][profile].get("camera_loras", {}).get(key)
    if isinstance(spec, dict) and spec.get("file"):
        return str(spec["file"]), spec.get("download")
    clean = str(key).strip()
    if clean.lower().endswith(".safetensors"):
        return clean, None
    return None, None


def files_for(profile: str, project: Project, shots: list[Shot]) -> list[dict]:
    """Ortak agirliklar + kullanilan model aileleri (i2v / control) + hizli ayar / kamera LoRA'lari."""
    prof = MANIFEST["profiles"][profile]
    files = list(prof["files"])
    for family in sorted({MANIFEST["families"][s.mode] for s in shots}):
        files += prof["family_files"][family]
    if any(settings_for(project, s)["lora"] for s in shots):
        files += prof["lora_files"]
    seen_cam: set[str] = set()
    for s in shots:
        _, dl = _resolve_camera_lora(profile, getattr(s, "camera_lora", None))
        if dl and dl.get("path") not in seen_cam:
            seen_cam.add(dl["path"])
            files.append(dl)
    return files


# Kontrol videosu, uretilecek kliple ayni fps / kare sayisi / boyutta olmali (bundle.py uydurur).
CONFORM_CONTROL = True


def build_job(project: Project, shot: Shot, profile: str, input_names: dict[str, str]) -> dict:
    r = settings_for(project, shot)
    w = MANIFEST["profiles"][profile]["weights"]
    unet = w[MANIFEST["families"][shot.mode]]
    cam_lora, _ = _resolve_camera_lora(profile, getattr(shot, "camera_lora", None))
    cam_str = float(shot.camera_lora_strength) if getattr(shot, "camera_lora_strength", None) is not None else 0.85
    return build_graph(
        prompt=shot.prompt,
        negative=r["negative"],
        unet_high=unet["high"],
        unet_low=unet["low"],
        clip=w["clip"],
        vae=w["vae"],
        lora_high=w["lora_high"] if r["lora"] else None,
        lora_low=w["lora_low"] if r["lora"] else None,
        camera_lora=cam_lora,
        camera_lora_strength=cam_str,
        nag=float(r.get("nag") or 0.0),
        first_frame=input_names.get("first"),
        last_frame=input_names.get("last"),
        control_video=input_names.get("control"),
        ref_image=input_names.get("ref"),
        width=project.width,
        height=project.height,
        length=base.length_of(MANIFEST, shot),
        steps=r["steps"],
        cfg=r["cfg"],
        split_step=r["split_step"],
        shift=r["shift"],
        seed=r["seed"],
        sampler=r["sampler"],
        scheduler=r["scheduler"],
        fps=base.fps_of(MANIFEST, project),
        filename_prefix=shot.id,
    )
