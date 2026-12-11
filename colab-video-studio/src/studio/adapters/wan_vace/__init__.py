"""Wan VACE 14B adaptoru (Apache-2.0; ABD/AB/BK ticari Etsy uyumlu; referans + kontrol + maske)."""
from __future__ import annotations

from ...project import Project, ProjectError, Shot
from .. import base
from .graph import build_graph

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]
PRESETS = ("full", "fast")
CONFORM_CONTROL = True


def settings_for(project: Project, shot: Shot) -> dict:
    user = project.resolved(shot)
    preset = user.get("preset") or MANIFEST["defaults"]["preset"]
    if preset not in PRESETS:
        raise ProjectError(f"{shot.id}: preset='{preset}' gecersiz ({', '.join(PRESETS)})")
    mode_presets = MANIFEST["presets"].get(shot.mode, MANIFEST["presets"]["ref"])
    return {**MANIFEST["defaults"], **mode_presets[preset], **user, "preset": preset}


def validate(project: Project) -> list[str]:
    errs = base.validate(MANIFEST, project)
    for s in project.shots:
        if s.mode not in MANIFEST["capabilities"]:
            continue
        try:
            settings_for(project, s)
        except ProjectError as e:
            errs.append(str(e))
    return errs


def profile_for(bucket: str, requested: str | None = None) -> str:
    return base.profile_for(MANIFEST, bucket, requested)


def files_for(profile: str, project: Project, shots: list[Shot]) -> list[dict]:
    return list(MANIFEST["profiles"][profile]["files"])


def build_job(project: Project, shot: Shot, profile: str, input_names: dict[str, str]) -> dict:
    r = settings_for(project, shot)
    prof = MANIFEST["profiles"][profile]
    w = prof["weights"]
    return build_graph(
        prompt=shot.prompt,
        negative=r["negative"],
        unet=w["unet"],
        clip=w["clip"],
        vae=w["vae"],
        weight_dtype=prof.get("weight_dtype", "fp8_e4m3fn"),
        reference_image=input_names.get("ref"),
        control_video=input_names.get("control"),
        control_mask=input_names.get("mask"),
        width=project.width,
        height=project.height,
        length=base.length_of(MANIFEST, shot),
        steps=r["steps"],
        cfg=r["cfg"],
        shift=r["shift"],
        strength=float(r.get("strength", 1.0)),
        seed=r["seed"],
        sampler=r["sampler"],
        scheduler=r["scheduler"],
        fps=base.fps_of(MANIFEST, project),
        filename_prefix=shot.id,
    )
