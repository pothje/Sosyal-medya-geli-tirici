"""Adaptorlerin ortak mantigi: manifest'teki kisitlara gore dogrulama ve yardimcilar.

Bir adaptor modulu sunlari sunar:
  MANIFEST, NAME, validate(project), profile_for(bucket, requested),
  files_for(profile, project, shots), build_job(project, shot, profile, input_names)
"""
from __future__ import annotations

import json
from importlib import resources

from ..project import Project, Shot


def load_manifest(package: str) -> dict:
    return json.loads(resources.files(package).joinpath("manifest.json").read_text(encoding="utf-8"))


def fps_of(manifest: dict, project: Project) -> int:
    return project.fps or manifest["constraints"]["fps"]


def length_of(manifest: dict, shot: Shot) -> int:
    return shot.length or manifest["constraints"]["default_frames"]


def snap_frames(manifest: dict, n: int) -> int:
    """n'i gecerli en yakin ust kare sayisina (step*k + base) yuvarlar, araliga kirpar."""
    c = manifest["constraints"]
    if n <= c["min_frames"]:
        return c["min_frames"]
    k = -(-(n - c["frame_base"]) // c["frame_step"])
    return min(c["frame_step"] * k + c["frame_base"], c["max_frames"])


def validate(manifest: dict, project: Project) -> list[str]:
    """Modele ozgu kisit ihlallerini dondurur (bos liste = gecerli)."""
    c = manifest["constraints"]
    name = manifest["display_name"]
    errs: list[str] = []
    for dim_name, dim in (("width", project.width), ("height", project.height)):
        if dim % c["dim_multiple"]:
            errs.append(f"{dim_name}={dim}: {c['dim_multiple']}'nin kati olmali")
    if project.fps is not None and project.fps != c["fps"]:
        errs.append(f"fps={project.fps}: {name} sabit {c['fps']} fps uretir")
    for s in project.shots:
        n = length_of(manifest, s)
        ok = c["min_frames"] <= n <= c["max_frames"] and (n - c["frame_base"]) % c["frame_step"] == 0
        if not ok:
            errs.append(
                f"{s.id}: length={n} gecersiz; {c['frame_step']}n+{c['frame_base']} ve "
                f"{c['min_frames']}..{c['max_frames']} olmali (en yakin: {snap_frames(manifest, n)})"
            )
        if s.mode not in manifest["capabilities"]:
            errs.append(f"{s.id}: mode={s.mode} {name} icin yok (olanlar: {', '.join(manifest['capabilities'])})")
    return errs + validate_components(manifest, project)


def enabled_components(manifest: dict, project: Project) -> set[str]:
    """Projede kullanilabilir yan modeller. Secim yoksa hazir olanlarin hepsi; cekirdek olanlar her zaman dahil.

    `opt_in` isaretli yan modeller ciktiyi degistirir (orn. 48 fps); yalniz acikca secilince devreye girer."""
    comps = manifest.get("components") or []
    if project.components is None:
        return {c["id"] for c in comps if c.get("ready") and not c.get("opt_in")}
    return set(project.components) | {c["id"] for c in comps if c.get("core")}


def validate_components(manifest: dict, project: Project) -> list[str]:
    comps = {c["id"]: c for c in manifest.get("components") or []}
    if not comps:
        return [] if not project.components else [f"{manifest['display_name']} icin secilebilir yan model yok"]
    errs: list[str] = []
    for cid in project.components or []:
        if cid not in comps:
            errs.append(f"bilinmeyen yan model: {cid} (olanlar: {', '.join(comps)})")
        elif not comps[cid].get("ready"):
            errs.append(f"yan model henuz desteklenmiyor: {cid} ({comps[cid]['label']})")
    if errs:
        return errs
    on = enabled_components(manifest, project)
    for cid in sorted(on & set(comps)):
        for need in comps[cid].get("requires", []):
            if need not in on:
                errs.append(f"yan model '{cid}' icin '{need}' de acik olmali ({comps[need]['label']})")
    modes = {m for c in comps.values() if c["id"] in on for m in c.get("modes", [])}
    off_presets = {p: c for c in comps.values() if c["id"] not in on for p in c.get("presets", [])}
    default_preset = (manifest.get("defaults") or {}).get("preset")
    for s in project.shots:
        if s.mode in manifest["capabilities"] and s.mode not in modes:
            need = next((c for c in comps.values() if s.mode in c.get("modes", [])), None)
            errs.append(f"{s.id}: mode={s.mode} icin '{need['id'] if need else '?'}' yan modeli projede kapali"
                        + (f" ({need['label']})" if need else ""))
        preset = project.resolved(s).get("preset") or default_preset
        if preset in off_presets:
            c = off_presets[preset]
            errs.append(f"{s.id}: preset={preset} icin '{c['id']}' yan modeli projede kapali ({c['label']})")
    return errs


def profile_for(manifest: dict, bucket: str, requested: str | None = None) -> str:
    name = requested or manifest["default_profile"][bucket]
    if name not in manifest["profiles"]:
        raise KeyError(f"bilinmeyen agirlik profili: {name}")
    return name
