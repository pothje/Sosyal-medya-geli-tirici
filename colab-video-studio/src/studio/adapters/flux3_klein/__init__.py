"""FLUX 3 Image Klein adaptoru: fotograf modeli (video adaptorlerinden ayri tur; `kind: photo`).

Projenin `photos` listesindeki her kayit bir gorsel uretir:
  - Saf metinden gorsele (0 referans)
  - Tek/coklu referansli kompozisyon ve duzenleme (1..10 referans: <ref_image_0>..<ref_image_9>)
  - Bounding-box yerlesim kontrolu (<obj_1>..) ve opsiyonel resmi Qwen3.5-9B prompt upsampler
  - Distilled (16 adim, CFG 1.0) ve Base (50 adim, CFG 3.5) varyantlari + BF16 (A100) / INT8 (L4/T4)
Cikti 04_assets/keyframes/<id>.png olur; shot'lar bu kareyi `first` / `last` / `ref` olarak kullanir.
"""
from __future__ import annotations

import hashlib
import math
import re

from ...project import Photo, Project
from ...photo import retouch_prompt
from .. import base
from .graph import (  # noqa: F401
    KEEP_TOUCHED,
    build_graph,
    layout_prompt,
    paint_boxes,
    reconcile_table_prompt,
)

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
        if n > c["max_refs"]:
            errs.append(f"{p.id}: en fazla {c['max_refs']} gorsel (yerlesim + referanslar); {n} verildi")
        ref_pairs = p.resolved_ref_tags()
        seen_tags: dict[str, str] = {}
        dup_tags: list[str] = []
        valid_nums: set[int] = set()
        for ref_path, tag in ref_pairs:
            if tag in seen_tags and seen_tags[tag] != ref_path:
                dup_tags.append(tag)
            seen_tags[tag] = ref_path
            m_tag = _REF_RE.fullmatch(tag)
            if m_tag:
                valid_nums.add(int(m_tag.group(1)))
        if dup_tags:
            errs.append(f"{p.id}: ayni etiket birden fazla referansa atanmis: {', '.join(sorted(set(dup_tags)))}")
        cited = {int(x) for x in _REF_RE.findall(p.prompt)}
        bad = sorted(x for x in cited if x not in valid_nums)
        if bad:
            if n == 0:
                errs.append(f"{p.id}: prompt <ref_image_{bad[0]}> diyor ama hic referans gorsel ekli degil")
            else:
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
        all_cited = cited | cited_handles
        if p.refs and not (all_cited & valid_nums):
            handle_str = ", ".join(f"{h} ({tag_by_path.get(rp, '')})" for rp, h in handle_pairs)
            errs.append(f"{p.id}: prompt referanslari {handle_str} ile anmali; anilmayan referans dikkate alinmayabilir")
        objs = {int(x) for x in _OBJ_RE.findall(p.prompt)}
        bad = sorted(x for x in objs if not 1 <= x <= len(p.boxes))
        if bad:
            errs.append(f"{p.id}: prompt <obj_{bad[0]}> diyor ama {len(p.boxes)} kutu tanimli")
    return errs


def profile_for(bucket: str, requested: str | None = None) -> str:
    if requested:
        return base.profile_for(MANIFEST, bucket, requested)
    b = bucket if bucket in MANIFEST["default_profile"] else "40"
    return base.profile_for(MANIFEST, b, None)


def files_for(profile: str, project: Project, shots: list) -> list[dict]:
    """Ana agirliklar + yalniz projede kullanilan opsiyonel bilesenler (base / upsampler / upscaler / SeedVR2)."""
    prof = MANIFEST["profiles"][profile]
    files = list(prof["files"])
    if project is not None and project.photos:
        prof_var = prof.get("variant") or "distilled"
        variants = {(p.variant or prof_var) for p in project.photos}
        if prof_var != "base" and "base" in variants:
            base_extra = prof.get("base_files", [])
            if variants == {"base"} and base_extra:
                # Tum kareler base ise kullanilmayan 11.1 GB distilled UNET'i bosuna indirme
                unet_name = prof.get("weights", {}).get("unet", "")
                files = [f for f in files if not (unet_name and f.get("path", "").endswith(unet_name))]
            files += base_extra
        if any(p.upsample_prompt for p in project.photos):
            files += prof.get("upsampler_files", [])
        if any((p.upscale or 1) > 1 and (p.upscaler or "realesrgan") != "seedvr2" for p in project.photos):
            files += prof.get("upscale_files", [])
        if any((p.upscale or 1) > 1 and p.upscaler == "seedvr2" for p in project.photos):
            files += prof.get("seedvr2_upscale_files", [])
    return files


def build_photo(project: Project, photo: Photo, profile: str, image_names: list[str], named: dict | None = None) -> dict:
    """Bir fotograf icin ComfyUI API grafigi. image_names: [yerlesim/ref0, ref1, ...] (0..10 ComfyUI/input adlari).
    named: kilit girdilerinin adlari {'lock0': ..., 'base': ..., 'area0': ..., 'light_plan': ...}."""
    named = named or {}
    d = MANIFEST["defaults"]
    prof = MANIFEST["profiles"][profile]
    mp = megapixels_of(photo)
    width, height = output_size(project, mp)
    variant = photo.variant or prof.get("variant") or "distilled"
    steps = int(d.get("base_steps", 50) if variant == "base" else d["steps"])
    cfg = float(d.get("base_cfg", 3.5) if variant == "base" else d["cfg"])
    upscaler_kind = photo.upscaler or "realesrgan"

    if photo.retouch is not None:
        r = photo.retouch
        base_seed = photo.seed if photo.seed is not None else d["seed"]
        bump = int(hashlib.sha1(f"{r.mask}|{r.instruction}".encode("utf-8")).hexdigest()[:6], 16)
        r_seed = (base_seed + bump) % (2**31 - 1)
        return build_graph(
            prompt=retouch_prompt(r),
            weights=prof["weights"],
            images=image_names,
            width=width,
            height=height,
            megapixels=mp,
            boxes=None,
            steps=steps,
            cfg=cfg,
            seed=r_seed,
            sampler=d["sampler"],
            scheduler=d["scheduler"],
            filename_prefix=photo.id,
            upscale=float(photo.upscale or 1),
            lock=[],
            base=named.get("base"),
            lock_source=None,
            area=[named["area0"]] if "area0" in named else [],
            grow=float(r.grow),
            denoise=float(r.denoise),
            variant=variant,
            upsample_prompt=False,
            lora=photo.lora,
            lora_strength=float(photo.lora_strength if photo.lora_strength is not None else 0.85),
            keep_resolution=True,
            paste_locked=True,
            upscaler_kind=upscaler_kind,
        )
    return build_graph(
        prompt=photo.prompt,
        weights=prof["weights"],
        images=image_names,
        width=width,
        height=height,
        megapixels=mp,
        boxes=[b.model_dump(by_alias=True, exclude_none=True) for b in photo.boxes],
        steps=steps,
        cfg=cfg,
        seed=photo.seed if photo.seed is not None else d["seed"],
        sampler=d["sampler"],
        scheduler=d["scheduler"],
        filename_prefix=photo.id,
        upscale=float(photo.upscale or 1),
        lock=[named[f"lock{i}"] for i in range(len(photo.lock))],
        base=named.get("base"),
        lock_source=named.get("locksrc"),
        area=[named[f"area{i}"] for i in range(len(photo.area))],
        denoise=float(photo.denoise) if photo.denoise is not None else 1.0,
        variant=variant,
        upsample_prompt=bool(photo.upsample_prompt),
        lora=photo.lora,
        lora_strength=float(photo.lora_strength if photo.lora_strength is not None else 0.85),
        keep_resolution=photo.keep_resolution,
        paste_locked=bool(photo.paste_locked),
        relight_in_place=bool(photo.relight_in_place),
        two_pass=bool(photo.two_pass),
        light_plan=named.get("light_plan"),
        outpaint=photo.outpaint,
        upscaler_kind=upscaler_kind,
    )
