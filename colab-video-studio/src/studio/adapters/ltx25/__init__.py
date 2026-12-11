"""LTX-2.5 adaptoru (Lightricks; LTX-2.x Community License; sesli uretir; 8 IC-LoRA + taeltx2_3 canli onizleme)."""
from __future__ import annotations

from ...project import Project, Shot
from .. import base
from .graph import GUIDE_STRENGTH, IC_LORA_DEFAULT_STRENGTHS, build_graph

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]

# Damitilmis model sabit zamanlama ve CFG 1 ile calisir; bu ayarlarin hicbiri grafa baglanmaz.
FIXED_KEYS = ("steps", "cfg", "shift", "split_step", "sampler", "scheduler", "preset", "nag")
# Kontrol videosu klibin fps / kare sayisi / boyutuna yerelde uydurulur (Wan ve H3'teki gibi).
CONFORM_CONTROL = True

# IC-LoRA bilesen id -> manifest weights/files anahtarlari eslemesi
_IC_LORA_MAP: dict[str, tuple[str, str]] = {
    "ic_layout": ("control_lora", "control_files"),
    "ic_ingredients": ("ingredients_lora", "ingredients_files"),
    "ic_ripple": ("ripple_lora", "ripple_files"),
    "ic_union_control": ("union_control_lora", "union_control_files"),
    "ic_in_outpaint": ("in_outpaint_lora", "in_outpaint_files"),
    "ic_clean_plate": ("clean_plate_lora", "clean_plate_files"),
    "ic_day_to_night": ("day_to_night_lora", "day_to_night_files"),
    "ic_sdr_to_hdr": ("sdr_to_hdr_lora", "sdr_to_hdr_files"),
}


def snap_frames(n: int) -> int:
    return base.snap_frames(MANIFEST, n)


def settings_for(project: Project, shot: Shot) -> dict:
    return {**MANIFEST["defaults"], **project.resolved(shot)}


def _shot_ic_key(shot: Shot) -> str | None:
    explicit = getattr(shot, "ic_lora", None)
    if explicit and explicit in _IC_LORA_MAP:
        return explicit
    if shot.mode == "ref":
        return "ic_ingredients"
    if shot.mode == "control":
        return "ic_layout"
    return None


def validate(project: Project) -> list[str]:
    errs = base.validate(MANIFEST, project)
    fixed = [k for k in FIXED_KEYS if getattr(project.defaults, k, None) is not None] if project.defaults else []
    if fixed:
        errs.append(f"defaults: {', '.join(fixed)} LTX-2.5'te ayarlanamaz (damitilmis model sabit 8 adim, CFG 1)")
    enabled = set(base.enabled_components(MANIFEST, project))
    for s in project.shots:
        fixed = [k for k in FIXED_KEYS if getattr(s, k, None) is not None]
        if fixed:
            errs.append(f"{s.id}: {', '.join(fixed)} LTX-2.5'te ayarlanamaz (damitilmis model sabit 8 adim, CFG 1)")
        ic_key = _shot_ic_key(s)
        if getattr(s, "ic_lora", None) and s.ic_lora not in _IC_LORA_MAP:
            errs.append(f"{s.id}: bilinmeyen LTX-2.5 ic_lora={s.ic_lora!r} (gecerli: {', '.join(sorted(_IC_LORA_MAP))})")
        if s.mode == "control":
            # Layout-To-Render ve Ripple ilk kare referansi ister; Clean-Plate/Day-to-Night/In-Outpaint/SDR-HDR videodan calisir
            if ic_key in ("ic_layout", "ic_ripple") and not s.ref:
                errs.append(f"{s.id}: LTX-2.5 kontrol modunda 'ref' gerekli (kontrol videosunun ilk karesiyle ayni kadrajda, "
                            "dokulu bir gorsel; klibin ilk karesi olur)")
            if ic_key and ic_key not in enabled and project.components is not None:
                errs.append(f"{s.id}: '{ic_key}' yan modeli projede kapali")
        elif s.mode == "ref" and "ic_ingredients" not in enabled and project.components is not None:
            errs.append(f"{s.id}: 'ic_ingredients' yan modeli projede kapali")
    return errs


def smooth_enabled(project: Project) -> bool:
    """Zamansal buyutucu yalniz projede ACIKCA secildiyse devreye girer (secim yoksa i2v ciktisi degismez)."""
    return "temporal_upscaler" in base.enabled_components(MANIFEST, project)


def two_stage_enabled(project: Project) -> bool:
    """flf2v, control ve ref (ingredients) modlarinda iki asamali HD gizil buyutucu (opt-in)."""
    return "two_stage_hd" in base.enabled_components(MANIFEST, project)


def preview_enabled(project: Project, shots: list[Shot]) -> bool:
    """50 MB taeltx2_3 canli adim onizleme cozucusu."""
    return "taeltx2_3" in base.enabled_components(MANIFEST, project) or any(getattr(s, "live_preview", False) for s in shots)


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
    """Ana set + yalniz bu calistirmada gercekten kullanilan upscaler / IC-LoRA / taeltx2_3 / kamera LoRA dosyalari."""
    prof = MANIFEST["profiles"][profile]
    files = list(prof["files"])
    need_up = any(s.mode == "i2v" for s in shots) or (
        two_stage_enabled(project) and any(s.mode in ("flf2v", "control", "ref") for s in shots)
    )
    if need_up:
        files += prof["upscale_files"]

    seen_ic_groups: set[str] = set()
    for s in shots:
        ic_key = _shot_ic_key(s)
        if ic_key and ic_key not in seen_ic_groups:
            seen_ic_groups.add(ic_key)
            _, files_key = _IC_LORA_MAP[ic_key]
            files += prof.get(files_key, [])

    if smooth_enabled(project) and any(s.mode == "i2v" for s in shots):
        files += prof["temporal_files"]
    if preview_enabled(project, shots):
        files += prof.get("preview_files", [])

    seen_cam: set[str] = set()
    for s in shots:
        _, dl = _resolve_camera_lora(profile, getattr(s, "camera_lora", None))
        if dl and dl.get("path") not in seen_cam:
            seen_cam.add(dl["path"])
            files.append(dl)
    return files


def build_job(project: Project, shot: Shot, profile: str, input_names: dict[str, str]) -> dict:
    r = settings_for(project, shot)
    weights = MANIFEST["profiles"][profile]["weights"]
    cam_lora, _ = _resolve_camera_lora(profile, getattr(shot, "camera_lora", None))
    cam_str = float(shot.camera_lora_strength) if getattr(shot, "camera_lora_strength", None) is not None else 0.85

    ic_key = _shot_ic_key(shot)
    ctrl_lora = None
    default_lora_str = 1.0
    if ic_key:
        w_key, _ = _IC_LORA_MAP[ic_key]
        ctrl_lora = weights.get(w_key)
        default_lora_str = IC_LORA_DEFAULT_STRENGTHS.get(ic_key, 1.0)

    lora_str = float(shot.control_lora_strength) if getattr(shot, "control_lora_strength", None) is not None else default_lora_str
    guide_str = float(shot.control_guide_strength) if getattr(shot, "control_guide_strength", None) is not None else 1.0
    end_str = float(shot.end_guide_strength) if getattr(shot, "end_guide_strength", None) is not None else GUIDE_STRENGTH

    kfs: list[dict] = []
    for ki, kf in enumerate(getattr(shot, "keyframes", None) or []):
        if isinstance(kf, dict) and f"kf_{ki}" in input_names:
            kfs.append({
                "frame_idx": int(kf.get("frame_idx", 0)),
                "image": input_names[f"kf_{ki}"],
                "strength": float(kf.get("strength", 1.0)),
            })

    return build_graph(
        prompt=shot.prompt,
        negative=r["negative"],
        weights=weights,
        first_frame=(
            input_names.get("ref")
            if shot.mode == "control"
            else (None if shot.mode == "ref" else input_names.get("first"))
        ),
        last_frame=input_names.get("last"),
        control_video=input_names.get("control"),
        ingredients_sheet=input_names.get("ref") if shot.mode == "ref" else None,
        control_lora=ctrl_lora,
        control_lora_strength=lora_str,
        control_guide_strength=guide_str,
        end_guide_strength=end_str,
        keyframes=kfs or None,
        camera_lora=cam_lora,
        camera_lora_strength=cam_str,
        smooth=smooth_enabled(project) and shot.mode == "i2v",
        two_stage=two_stage_enabled(project) and shot.mode in ("flf2v", "control", "ref"),
        width=project.width,
        height=project.height,
        length=base.length_of(MANIFEST, shot),
        seed=r["seed"],
        fps=base.fps_of(MANIFEST, project),
        filename_prefix=shot.id,
    )
