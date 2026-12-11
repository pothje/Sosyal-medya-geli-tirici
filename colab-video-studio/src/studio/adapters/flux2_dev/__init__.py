"""FLUX.2 dev adaptoru: fotograf modeli (`kind: photo`). Kayit bicimi FLUX 3 klein ile ayni.

Projenin `photos` listesindeki her kayit bir gorsel uretir: yerlesim karesi (graybox) + referanslar + tam sahne tarifi
-> 04_assets/keyframes/<id>.png. Shot'lar bu kareyi `first` / `last` / `ref` olarak kullanir.
"""
from __future__ import annotations

import hashlib
import math
import re

from ...project import Photo, Project
from ...photo import retouch_prompt
from .. import base
from .graph import build_graph

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]
_REF_RE = re.compile(r"<ref_image_(\d+)>")
_OBJ_RE = re.compile(r"<obj_(\d+)>")


def output_size(project: Project, megapixels: float) -> tuple[int, int]:
    """Projenin en-boy oraninda, yaklasik `megapixels` MP, 16'nin kati boyut (MP = 1024 x 1024 piksel)."""
    step = MANIFEST["constraints"]["dim_multiple"]
    scale = math.sqrt(megapixels * 1024 * 1024 / (project.width * project.height))
    return (max(step, round(project.width * scale / step) * step),
            max(step, round(project.height * scale / step) * step))


def megapixels_of(photo: Photo) -> float:
    return float(photo.megapixels or MANIFEST["constraints"]["default_megapixels"])


def validate(project: Project) -> list[str]:
    c = MANIFEST["constraints"]
    errs: list[str] = []
    for p in project.photos:
        mp = megapixels_of(p)
        if not c["min_megapixels"] <= mp <= c["max_megapixels"]:
            errs.append(f"{p.id}: megapixels {c['min_megapixels']}-{c['max_megapixels']} araliginda olmali")
        if (p.upscale or 1) > c.get("max_upscale", 4):
            errs.append(f"{p.id}: upscale en fazla {c.get('max_upscale', 4)}")
        if p.retouch is not None:
            n = 1 + len(p.retouch.refs)
            if n > c["max_refs"]:
                errs.append(f"{p.id}: rotus icin en fazla {c['max_refs'] - 1} ek referans verilebilir")
            continue
        has_layout = bool(p.layout)
        n = (1 if has_layout else 0) + len(p.refs)
        if n == 0:
            errs.append(f"{p.id}: FLUX.2 dev en az bir yerlesim veya referans gorseli gerektirir")
            continue
        if n > c["max_refs"]:
            errs.append(f"{p.id}: en fazla {c['max_refs']} gorsel (yerlesim + referanslar); {n} verildi")
        ref_pairs = p.resolved_ref_tags()
        valid_nums = {int(m.group(1)) for _, tag in ref_pairs if (m := _REF_RE.fullmatch(tag))}
        cited = {int(x) for x in _REF_RE.findall(p.prompt)}
        bad = sorted(x for x in cited if x not in valid_nums)
        if bad:
            expected_str = ", ".join(tag for _, tag in ref_pairs)
            errs.append(f"{p.id}: prompt <ref_image_{bad[0]}> diyor ama bagli referans etiketleri: {expected_str}")
        from ...project import prompt_mentions_handle
        handle_pairs = p.resolved_ref_handles()
        tag_by_path = dict(ref_pairs)
        cited_handles = {
            int(m_tag.group(1))
            for ref_path, handle in handle_pairs
            if prompt_mentions_handle(p.prompt, handle)
            and (m_tag := _REF_RE.fullmatch(tag_by_path.get(ref_path, "")))
        }
        if p.refs and not ((cited | cited_handles) & valid_nums):
            handle_str = ", ".join(f"{h} ({tag_by_path.get(rp, '')})" for rp, h in handle_pairs)
            errs.append(f"{p.id}: prompt referanslari {handle_str} ile anmali; anilmayan referans dikkate alinmayabilir")
        if p.boxes:
            errs.append(f"{p.id}: FLUX.2 dev kutu yerlesimini (boxes) desteklemiyor")
        objs = {int(x) for x in _OBJ_RE.findall(p.prompt)}
        bad = sorted(x for x in objs if not 1 <= x <= len(p.boxes))
        if bad:
            errs.append(f"{p.id}: prompt <obj_{bad[0]}> diyor ama {len(p.boxes)} kutu tanimli")
    return errs


def profile_for(bucket: str, requested: str | None = None) -> str:
    return base.profile_for(MANIFEST, bucket, requested)


def files_for(profile: str, project: Project, shots: list) -> list[dict]:
    """Ana agirliklar; projede buyutme isteyen fotograf varsa buyutme modeli de (64 MB)."""
    prof = MANIFEST["profiles"][profile]
    files = list(prof["files"])
    if project is not None and any((p.upscale or 1) > 1 for p in project.photos):
        files += prof["upscale_files"]
    return files


def model_prompt(text: str) -> str:
    """Kayitlar <ref_image_0>, <ref_image_1>... der; FLUX.2 dev referanslari "image 1", "image 2" diye tanir."""
    return _REF_RE.sub(lambda m: f"image {int(m.group(1)) + 1}", text)


def build_photo(project: Project, photo: Photo, profile: str, image_names: list[str], named: dict | None = None) -> dict:
    named = named or {}
    d = MANIFEST["defaults"]
    mp = megapixels_of(photo)
    width, height = output_size(project, mp)
    if photo.retouch is not None:
        r = photo.retouch
        base_seed = photo.seed if photo.seed is not None else d["seed"]
        bump = int(hashlib.sha1(f"{r.mask}|{r.instruction}".encode("utf-8")).hexdigest()[:6], 16)
        r_seed = (base_seed + bump) % (2**31 - 1)
        return build_graph(
            prompt=model_prompt(retouch_prompt(r)),
            weights=MANIFEST["profiles"][profile]["weights"],
            images=image_names,
            width=width,
            height=height,
            megapixels=mp,
            steps=d["steps"],
            guidance=d["cfg"],
            seed=r_seed,
            sampler=d["sampler"],
            filename_prefix=photo.id,
            upscale=float(photo.upscale or 1),
            lock=[],
            base=named.get("base"),
            lock_source=None,
            area=[named["area0"]] if "area0" in named else [],
            grow=float(r.grow),
        )
    return build_graph(
        prompt=model_prompt(photo.prompt),
        weights=MANIFEST["profiles"][profile]["weights"],
        images=image_names,
        width=width,
        height=height,
        megapixels=mp,
        steps=d["steps"],
        guidance=d["cfg"],
        seed=photo.seed if photo.seed is not None else d["seed"],
        sampler=d["sampler"],
        filename_prefix=photo.id,
        upscale=float(photo.upscale or 1),
        lock=[named[f"lock{i}"] for i in range(len(photo.lock))],
        base=named.get("base"),
        lock_source=named.get("locksrc"),
        area=[named[f"area{i}"] for i in range(len(photo.area))],
    )
