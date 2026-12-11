"""Qwen-Image-Edit 2511 fotoğraf adaptörü: tek 2D fotoğraftan çoklu kamera açısı (Multiple-Angles LoRA)
ve geometri-korumalı nöral yeniden aydınlatma (Relight LoRA). Tamamen Apache-2.0 açık kaynak.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from pathlib import Path
from typing import Any

from ...photo import retouch_prompt
from ...project import PROJECT_FILE, Photo, Project, ProjectError, ensure_layout, load_project
from .. import base
from .graph import build_graph

MANIFEST: dict = base.load_manifest(__package__)
NAME = MANIFEST["name"]
_REF_RE = re.compile(r"<ref_image_(\d+)>")

# Çoklu Kamera Açısı hazır ön-ayarları (Multiple-Angles LoRA uyumlu sözdizimi)
ANGLE_PRESETS: list[dict[str, str]] = [
    {
        "id": "left_45",
        "label": "Sol 45° Üç Çeyrek",
        "short": "Ürünü/özneyi soldan 45° açıyla gösterir",
        "prompt": "<mva> Rotate the camera 45 degrees to the left around the subject, three-quarter front-left view, eye-level perspective. Preserve exact subject design, colors, artwork, proportions, and materials faithfully.",
    },
    {
        "id": "right_45",
        "label": "Sağ 45° Üç Çeyrek",
        "short": "Ürünü/özneyi sağdan 45° açıyla gösterir",
        "prompt": "<mva> Rotate the camera 45 degrees to the right around the subject, three-quarter front-right view, eye-level perspective. Preserve exact subject design, colors, artwork, proportions, and materials faithfully.",
    },
    {
        "id": "side_left",
        "label": "Sol 90° Yan Profil",
        "short": "Tam yan profil görünümü",
        "prompt": "<mva> Rotate the camera 90 degrees to the left for a clean side profile view. Keep subject identity, geometry, proportions, and surface textures completely consistent.",
    },
    {
        "id": "side_right",
        "label": "Sağ 90° Yan Profil",
        "short": "Sağdan tam yan profil",
        "prompt": "<mva> Rotate the camera 90 degrees to the right for a clean right-side profile view. Keep subject identity, geometry, proportions, and surface textures completely consistent.",
    },
    {
        "id": "top_down",
        "label": "Tepeden Kuş Bakışı (Flat-Lay)",
        "short": "90° dikey üstten görünüm",
        "prompt": "<mva> Turn the camera to a crisp 90-degree top-down overhead flat-lay view directly above the subject. Keep all printed artwork, edges, and tabletop layout completely consistent.",
    },
    {
        "id": "low_hero",
        "label": "Alçak Açı Kahraman",
        "short": "Masa hizasından görkemli yukarı bakış",
        "prompt": "<mva> Lower the camera close to tabletop level and tilt gently upward for a commanding low-angle hero shot. Preserve exact subject geometry and natural lighting.",
    },
    {
        "id": "closeup_macro",
        "label": "Yakın Makro Detay",
        "short": "Baskı, kenar ve yüzey dokusu yakın planı",
        "prompt": "<mva> Move the camera forward into an intimate macro close-up shot highlighting fine surface grain, material edges, and crisp printed texture while preserving exact artwork fidelity.",
    },
    {
        "id": "back_view",
        "label": "Arka Görünüm (180°)",
        "short": "Tam arkadan görünüm (karakter / ambalaj)",
        "prompt": "<mva> Rotate the camera 180 degrees to show a clean rear back view matching the exact clothing, hair, materials, color palette, and studio lighting.",
    },
]

# Nöral Yeniden Aydınlatma hazır ön-ayarları (Relight LoRA uyumlu)
RELIGHT_PRESETS: list[dict[str, str]] = [
    {
        "id": "morning_window",
        "label": "Sabah Pencere Gün Işığı",
        "short": "Soldan yumuşak doğal sabah ışığı ve temiz gölgeler",
        "prompt": "Relight the scene with soft directional morning sunlight entering from a side window on the left, creating gentle natural fill, crisp grounded contact shadows, and authentic daylight color accuracy while keeping the subject completely identical.",
    },
    {
        "id": "golden_hour",
        "label": "Altın Saat (Golden Hour)",
        "short": "Sıcak kehribar güneş hüzmesi ve uzun gölgeler",
        "prompt": "Relight the entire scene with warm late-afternoon golden hour sunlight casting long diagonal amber shadows and subtle warm rim highlights across the edges while preserving exact subject geometry, print, and pose.",
    },
    {
        "id": "dark_luxury",
        "label": "Koyu Lüks Chiaroscuro",
        "short": "Dramatik yüksek kontrastlı lüks reklam ışığı",
        "prompt": "Relight with dramatic chiaroscuro studio key light and sculpted cool-warm rim illumination against rich moody shadows, giving a luxury commercial editorial look while keeping every subject detail untouched.",
    },
    {
        "id": "studio_softbox",
        "label": "Temiz Katalog Softbox",
        "short": "Parlamasız, dengeli ticari e-ticaret stüdyo ışığı",
        "prompt": "Relight under balanced commercial softbox studio lighting with clean neutral white balance, zero harsh glare, soft subtle underside shadow, and true-to-life product colors.",
    },
    {
        "id": "warm_lamp",
        "label": "Sıcak Akşam Lambası",
        "short": "Samimi tungsten abajur ışığı ve akşam atmosferi",
        "prompt": "Relight the scene into a cozy evening atmosphere illuminated by a warm amber tungsten table lamp from the right side with soft twilight ambient shadow fill, preserving exact object placement and details.",
    },
    {
        "id": "overcast_natural",
        "label": "Bulutlu Mat Doğal Işık",
        "short": "Sıfır parlama, yumuşak editoryal gölgesiz ton",
        "prompt": "Relight with soft diffused overcast daylight from above, eliminating harsh specular reflections and revealing pure matte surface colors and fine print texture.",
    },
]

_ANGLES_BY_ID = {a["id"]: a for a in ANGLE_PRESETS}
_RELIGHTS_BY_ID = {r["id"]: r for r in RELIGHT_PRESETS}


def presets_meta() -> dict[str, Any]:
    return {
        "model": NAME,
        "display_name": MANIFEST["display_name"],
        "angles": ANGLE_PRESETS,
        "relights": RELIGHT_PRESETS,
    }


def model_prompt(prompt: str) -> str:
    """<ref_image_0>, <ref_image_1> etiketlerini Qwen-Image-Edit'in doğal dil biçimine çevirir."""
    return _REF_RE.sub(lambda m: f"image {int(m.group(1)) + 1}", prompt)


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
            errs.append(f"{p.id}: Qwen-Image-Edit megapixels {c['min_megapixels']}-{c['max_megapixels']} aralığında olmalı")
        if (p.upscale or 1) > c.get("max_upscale", 4):
            errs.append(f"{p.id}: upscale en fazla {c.get('max_upscale', 4)}")
        n = (1 if p.layout else 0) + len(p.refs) if p.retouch is None else 1 + len(p.retouch.refs)
        if n == 0:
            errs.append(f"{p.id}: Qwen-Image-Edit düzenleme modelidir; en az 1 kaynak görsel (layout veya ref) gerekli")
        if n > c["max_refs"]:
            errs.append(f"{p.id}: Qwen-Image-Edit en fazla {c['max_refs']} görsel destekler ({n} verildi)")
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
        if any(p.edit_mode == "multi_angle" for p in project.photos):
            files += prof.get("multi_angle_files", [])
        if any(p.edit_mode == "relight" for p in project.photos):
            files += prof.get("relight_files", [])
        if any(p.edit_mode == "next_scene" for p in project.photos):
            files += prof.get("next_scene_files", [])
        if any(getattr(p, "lightning", False) for p in project.photos):
            files += prof.get("lightning_files", [])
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

    edit_lora = None
    if photo.edit_mode == "multi_angle":
        edit_lora = w.get("multi_angle_lora")
    elif photo.edit_mode == "relight":
        edit_lora = w.get("relight_lora")
    elif photo.edit_mode == "next_scene":
        edit_lora = w.get("next_scene_lora")

    use_lightning = bool(getattr(photo, "lightning", False))
    lightning_lora = w.get("lightning_lora") if use_lightning else None
    steps = 4 if use_lightning else int(d["steps"])
    cfg = 1.0 if use_lightning else float(d["cfg"])
    upscaler_kind = photo.upscaler or "realesrgan"

    if photo.retouch is not None:
        r = photo.retouch
        base_seed = photo.seed if photo.seed is not None else d["seed"]
        bump = int(hashlib.sha1(f"{r.mask}|{r.instruction}".encode("utf-8")).hexdigest()[:6], 16)
        r_seed = (base_seed + bump) % (2**31 - 1)
        return build_graph(
            prompt=model_prompt(retouch_prompt(r)),
            weights=w,
            images=image_names[:3],
            width=width,
            height=height,
            negative=d["negative"],
            steps=steps,
            cfg=cfg,
            shift=float(d["shift"]),
            seed=r_seed,
            sampler=d["sampler"],
            scheduler=d["scheduler"],
            filename_prefix=photo.id,
            upscale=float(photo.upscale or 1),
            edit_lora=edit_lora,
            lightning_lora=lightning_lora,
            extra_lora=photo.lora,
            extra_lora_strength=float(photo.lora_strength if photo.lora_strength is not None else 0.85),
            base=named.get("base"),
            area=[named["area0"]] if "area0" in named else [],
            grow=float(r.grow),
            denoise=float(r.denoise),
            paste_locked=True,
            upscaler_kind=upscaler_kind,
        )

    return build_graph(
        prompt=model_prompt(photo.prompt),
        weights=w,
        images=image_names[:3],
        width=width,
        height=height,
        negative=d["negative"],
        steps=steps,
        cfg=cfg,
        shift=float(d["shift"]),
        seed=photo.seed if photo.seed is not None else d["seed"],
        sampler=d["sampler"],
        scheduler=d["scheduler"],
        filename_prefix=photo.id,
        upscale=float(photo.upscale or 1),
        edit_lora=edit_lora,
        lightning_lora=lightning_lora,
        extra_lora=photo.lora,
        extra_lora_strength=float(photo.lora_strength if photo.lora_strength is not None else 0.85),
        lock=[named[f"lock{i}"] for i in range(len(photo.lock))],
        base=named.get("base"),
        area=[named[f"area{i}"] for i in range(len(photo.area))],
        denoise=float(photo.denoise) if photo.denoise is not None else 1.0,
        paste_locked=bool(photo.paste_locked),
        relight_in_place=bool(photo.relight_in_place),
        upscaler_kind=upscaler_kind,
    )


def create_edit_variants(
    project_dir: str | Path,
    *,
    source_image: str,
    mode: str = "multi_angle",
    presets: list[str] | None = None,
    custom_note: str = "",
    switch_to_qwen: bool = False,
) -> dict[str, Any]:
    """Tek bir 2D fotoğraftan çoklu açı veya yeniden aydınlatma Photo kayıtları oluşturup projeye ekler."""
    root = Path(project_dir)
    ensure_layout(root)
    load_project(root)
    if mode not in ("multi_angle", "relight"):
        raise ProjectError(f"geçersiz düzenleme modu: {mode!r} ('multi_angle' veya 'relight' olmalı)")
    pool = _ANGLES_BY_ID if mode == "multi_angle" else _RELIGHTS_BY_ID
    chosen = list(presets or (["left_45", "right_45", "top_down", "closeup_macro"] if mode == "multi_angle" else ["morning_window", "golden_hour", "dark_luxury"]))
    bad = [x for x in chosen if x not in pool]
    if bad:
        raise ProjectError(f"bilinmeyen {mode} ön-ayarı: {', '.join(bad)}")

    raw = json.loads((root / PROJECT_FILE).read_text(encoding="utf-8"))
    if switch_to_qwen:
        raw["model"] = NAME
    photos = list(raw.get("photos", []))
    existing = {p["id"] for p in photos}
    stem = re.sub(r"[^A-Za-z0-9_\-]", "_", Path(source_image).stem)[:24] or "foto"
    created: list[str] = []
    extra = f" {custom_note.strip()}" if custom_note.strip() else ""

    for pid_key in chosen:
        meta = pool[pid_key]
        base_id = f"{stem}_{pid_key}"[:52]
        if not base_id[0].isalnum():
            base_id = "q_" + base_id
        cid = base_id
        n = 2
        while cid in existing:
            cid = f"{base_id}_{n}"
            n += 1
        existing.add(cid)
        photos.append({
            "id": cid,
            "name": f"{'Açı' if mode == 'multi_angle' else 'Işık'} · {meta['label']}"[:64],
            "layout": source_image,
            "refs": [],
            "edit_mode": mode,
            "prompt": f"{meta['prompt']}{extra}".strip(),
        })
        created.append(cid)

    raw["photos"] = photos
    Project.model_validate(raw)
    tmp = root / (PROJECT_FILE + ".tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(root / PROJECT_FILE)
    return {"created_photos": created, "mode": mode, "model": raw["model"]}
