"""Qwen-Image 2.1 fotograf adaptoru: karakter turnaround sheet, tam kadraj portre, AnyAngle, 360° oda, BiRefNet & MoGe 3."""
from __future__ import annotations

import hashlib
import math
import re
from typing import Any

from ...photo import retouch_prompt
from ...project import Photo, Project
from .. import base
from .graph import build_graph, build_moge3_depth_graph, build_remove_bg_graph  # noqa: F401

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]
_REF_RE = re.compile(r"<ref_image_(\d+)>")

PANO_360_PROMPT = "Fill the green areas to complete a seamless 360° equirectangular panorama."
ANY_ANGLE_PROMPT = "Change the camera angle from <image2> to <image1>."

CHARACTER_SHEET_TEMPLATE = (
    "A three-panel studio character turnaround sheet on a flat dark neutral gray (#3a3a3c) seamless background, "
    "soft shadowless even studio lighting, zero background bleed. Left panel (40%): three-quarter chest-up portrait "
    "with natural skin texture and crisp eye catchlights. Center panel: full-body front relaxed A-pose. "
    "Right panel: full-body rear back A-pose. Simple solid neutral clothing with zero logos or text. Subject: {desc}"
)


def model_prompt(prompt: str) -> str:
    """<ref_image_0>, <ref_image_1> etiketlerini Qwen-Image 2.1'in native `<image1>`, `<image2>` bicimine cevirir."""
    return _REF_RE.sub(lambda m: f"<image{int(m.group(1)) + 1}>", prompt)


def output_size(project: Project, megapixels: float) -> tuple[int, int]:
    step = MANIFEST["constraints"]["dim_multiple"]
    scale = math.sqrt(megapixels * 1024 * 1024 / (project.width * project.height))
    return (
        max(step, round(project.width * scale / step) * step),
        max(step, round(project.height * scale / step) * step),
    )


def megapixels_of(photo: Photo) -> float:
    return float(photo.megapixels or MANIFEST["constraints"]["default_megapixels"])


def validate(project: Project) -> list[str]:
    c = MANIFEST["constraints"]
    errs: list[str] = []
    for p in project.photos:
        mp = megapixels_of(p)
        if not c["min_megapixels"] <= mp <= c["max_megapixels"]:
            errs.append(f"{p.id}: Qwen-Image 2.1 megapixels {c['min_megapixels']}-{c['max_megapixels']} aralığında olmalı")
        if (p.upscale or 1) > c.get("max_upscale", 4):
            errs.append(f"{p.id}: upscale en fazla {c.get('max_upscale', 4)}")
        n = (1 if p.layout else 0) + len(p.refs) if p.retouch is None else 1 + len(p.retouch.refs)
        if n > c["max_refs"]:
            errs.append(f"{p.id}: Qwen-Image 2.1 en fazla {c['max_refs']} görsel destekler ({n} verildi)")
        if p.edit_mode == "any_angle" and n < 2:
            errs.append(f"{p.id}: any_angle modu 2 görsel gerektirir (image1 = hedef 3D/MoGe projeksiyon, image2 = kaynak fotoğraf)")
        if p.edit_mode == "pano_360" and n < 1:
            errs.append(f"{p.id}: pano_360 modu en az 1 girdi görseli (#00ff00 yeşil dolgulu panorama) gerektirir")
    return errs


def profile_for(bucket: str, requested: str | None = None) -> str:
    if requested:
        return base.profile_for(MANIFEST, bucket, requested)
    b = bucket if bucket in MANIFEST["default_profile"] else "40"
    return base.profile_for(MANIFEST, b, None)


def files_for(profile: str, project: Project, shots: list) -> list[dict]:
    prof = MANIFEST["profiles"][profile]
    files = list(prof["files"])
    if project is not None:
        if any(getattr(p, "lightning", False) for p in project.photos):
            files += prof.get("turbo_files", [])
        if any(p.edit_mode == "any_angle" for p in project.photos):
            files += prof.get("any_angle_files", [])
        if any(p.edit_mode == "pano_360" for p in project.photos):
            files += prof.get("pano_360_files", [])
        if any((p.upscale or 1) > 1 and (p.upscaler or "realesrgan") != "seedvr2" for p in project.photos):
            files += prof.get("upscale_files", [])
        if any((p.upscale or 1) > 1 and p.upscaler == "seedvr2" for p in project.photos):
            files += prof.get("seedvr2_upscale_files", [])
    return files


def build_photo(project: Project, photo: Photo, profile: str, image_names: list[str], named: dict | None = None) -> dict:
    named = named or {}
    d = MANIFEST["defaults"]
    prof = MANIFEST["profiles"][profile]
    w = prof["weights"]
    mp = megapixels_of(photo)
    width, height = output_size(project, mp)

    use_turbo = bool(getattr(photo, "lightning", False))
    edit_lora = None
    edit_lora_str = 1.0
    steps = int(d["turbo_steps"] if use_turbo else d["steps"])
    cfg = float(d["turbo_cfg"] if use_turbo else d["cfg"])
    prompt_text = model_prompt(photo.prompt)

    if photo.edit_mode == "any_angle":
        edit_lora = w.get("any_angle_lora")
        edit_lora_str = 1.0
        steps, cfg = int(d["lora_steps"]), float(d["lora_cfg"])
        if "<image1>" not in prompt_text:
            prompt_text = f"{ANY_ANGLE_PROMPT} {prompt_text}".strip()
    elif photo.edit_mode == "pano_360":
        edit_lora = w.get("pano_360_lora")
        edit_lora_str = 0.8
        steps, cfg = int(d["lora_steps"]), float(d["lora_cfg"])
        if "360" not in prompt_text.lower():
            prompt_text = f"{PANO_360_PROMPT} {prompt_text}".strip()

    upscaler_kind = photo.upscaler or "realesrgan"

    if photo.retouch is not None:
        r = photo.retouch
        base_seed = photo.seed if photo.seed is not None else d["seed"]
        bump = int(hashlib.sha1(f"{r.mask}|{r.instruction}".encode("utf-8")).hexdigest()[:6], 16)
        r_seed = (base_seed + bump) % (2**31 - 1)
        return build_graph(
            prompt=model_prompt(retouch_prompt(r)),
            weights=w,
            images=image_names[:10],
            width=width,
            height=height,
            negative=d["negative"],
            steps=steps,
            cfg=cfg,
            seed=r_seed,
            sampler=d["sampler"],
            scheduler=d["scheduler"],
            filename_prefix=photo.id,
            upscale=float(photo.upscale or 1),
            turbo=use_turbo,
            edit_lora=edit_lora,
            edit_lora_strength=edit_lora_str,
            extra_lora=photo.lora,
            extra_lora_strength=float(photo.lora_strength if photo.lora_strength is not None else 0.85),
            base=named.get("base"),
            area=[named["area0"]] if "area0" in named else [],
            grow=float(r.grow),
            denoise=float(r.denoise),
            keep_resolution=True,
            paste_locked=True,
            upscaler_kind=upscaler_kind,
        )

    return build_graph(
        prompt=prompt_text,
        weights=w,
        images=image_names[:10],
        width=width,
        height=height,
        negative=d["negative"],
        steps=steps,
        cfg=cfg,
        seed=photo.seed if photo.seed is not None else d["seed"],
        sampler=d["sampler"],
        scheduler=d["scheduler"],
        filename_prefix=photo.id,
        upscale=float(photo.upscale or 1),
        turbo=use_turbo,
        edit_lora=edit_lora,
        edit_lora_strength=edit_lora_str,
        extra_lora=photo.lora,
        extra_lora_strength=float(photo.lora_strength if photo.lora_strength is not None else 0.85),
        lock=[named[f"lock{i}"] for i in range(len(photo.lock))],
        base=named.get("base"),
        area=[named[f"area{i}"] for i in range(len(photo.area))],
        denoise=float(photo.denoise) if photo.denoise is not None else 1.0,
        keep_resolution=bool(photo.keep_resolution) if photo.keep_resolution is not None else False,
        paste_locked=bool(photo.paste_locked),
        relight_in_place=bool(photo.relight_in_place),
        upscaler_kind=upscaler_kind,
    )


def presets_meta() -> dict[str, Any]:
    return {
        "model": NAME,
        "display_name": MANIFEST["display_name"],
        "modes": [
            {"id": "standard", "label": "Karakter Sheet / Portre (40 Adım Full)"},
            {"id": "turbo", "label": "Hızlı Taslak (8 Adım Turbo)"},
            {"id": "any_angle", "label": "Sıfır Kaymalı Açı Değişimi (QI2.1_AnyAngle + MoGe 3)"},
            {"id": "pano_360", "label": "360° Oda Outpaint (Seamless ERP)"},
        ],
    }
