"""FLUX 3 Image Klein (damitilmis & base) uretim / duzenleme grafigi — deterministik uretici. Yalniz cekirdek dugumler.

Kaynak: Comfy-Org/workflow_templates `image_flux3_klein_distilled_image_edit.json`,
`image_flux3_klein_distilled_t2i.json`, `image_flux3_klein_image_edit.json`,
BFL `src/flux3/pup_prompts.json` (`table` + `reconcile`), `AInVFX/ainvfx-paintaplate`
ve `neuregex/freefield` (`ip_paste` + 5-dugumlu bulanik tuval outpaint).

Yukseltmeler:
  - BFL native `table` semasi (`id`, `from`, `src_bbox`, `tgt_bbox`, `desc`) + `reconcile_table_prompt()`
  - `KEEP_TOUCHED` kurali + `paint_boxes()` daginik maske bolucu (en fazla 4 siki kutu)
  - `ReferenceMultiLatent` edit/kilit modunda `resolution="keep resolution"`
  - `TextGenerateV2` varsayilan `sampling_mode="off"` (deterministik greedy) + `mtp="auto"` (~2x hiz)
  - Mod A (`paste_locked=True`): `VAEDecode` sonrasi `ImageCompositeMasked` (`ip_paste`) piksel kilidi
  - Mod B (`relight_in_place=True`): urunu latent'ta kilitlemeden AI ile aydinlatip CPU `compositing.py` ile oturtma
  - 2-asama keskin edit (`two_pass=True`: 768px 16 adim -> full 8 adim `denoise=0.35`)
  - Işık Planı (`light_plan`) ve 5-dugumlu bulanik tuval Outpaint (`ImageBlur(31, sigma=10.0)`)
"""
from __future__ import annotations

import json
import re

# Resmi Comfy-Org / BFL FLUX 3 Image Klein sistem istemleri (2026-11)
T2I_UPSAMPLER_SYSTEM_PROMPT = (
    "You are the prompt upsampler of a text-to-image model. Expand the user's short request into ONE detailed, "
    "self-contained caption: the exact text the image model receives. Output only the caption, with no greetings, "
    "explanations, refusals, questions, Markdown, headings, JSON, coordinates, ids or angle-bracket tokens, and no "
    "quotes around it. Keep every explicit subject, attribute, count, spatial constraint, style cue and piece of "
    "wording. Lead with medium and style, then scene, lighting and camera, then the subjects with concrete colors, "
    "materials and positions. Transcribe any rendered text verbatim inside double quotes. Typical length is 100 to "
    "250 words in continuous English prose. Output only the caption."
)

EDIT_UPSAMPLER_SYSTEM_PROMPT = (
    "You are the prompt upsampler of an image-editing model. You see the reference image(s), attached in order "
    "(the first image, the second image, ...), and the user's short request. Expand it into ONE detailed, "
    "self-contained instruction: the caption the editing model receives together with the same images. Output only "
    "the instruction as one continuous English prose block, with no greetings, explanations, Markdown, JSON, "
    "coordinates, ids or angle-bracket tokens. Keep every explicit edit, constraint, count, position, style cue and "
    "piece of wording. Ground everything in what is actually visible, use every attached image, preserve character "
    "identity and product artwork/text faithfully, cover lighting/shadows/reflections/scale, and close with a "
    "compact clause naming what stays unchanged. Typical length is 60 to 160 words. Output only the instruction."
)

TABLE_UPSAMPLER_SYSTEM_PROMPT = (
    "You are the prompt upsampler of an image-editing model trained on bounding-box table annotations. "
    "You receive reference image(s) and a request followed by LOCKED BOUNDING-BOX ANNOTATIONS. "
    "Write ONE concise English editing paragraph naming each locked id exactly once as <id> (and its source "
    "as <ref_image_N> when `from` is present), describing lighting, contact shadows, reflections, materials, "
    "and what stays unchanged. Immediately append the JSON array of rows keeping every locked `id`, `from`, "
    "`src_bbox`, and `tgt_bbox` EXACTLY unchanged while enriching `desc` and optionally adding cast-shadow "
    "or reflection side-effect rows. Output only the paragraph followed by the JSON array."
)

# BFL / PaintAPlate model karti altin cumlesi: yuzey ustune eklenen objenin altina fazladan altlik uydurmaz
KEEP_TOUCHED = (
    "Where the drawing touches an object, the new element acts on that object itself "
    "(it rests on it, lights it); add no props, fuel or supports that were not asked for."
)

OUTPAINT_DEFAULT_PROMPT = (
    "The outer part of this photo is blurred: redraw it sharp, continuing the scene, "
    "its objects, light and perspective naturally out to all four edges."
)


def is_table_boxes(boxes: list[dict] | None) -> bool:
    """Kutulardan herhangi biri BFL native `table` alanlarini (`from`/`source_ref`, `src_bbox`, `tgt_bbox`) tasiyor mu?"""
    for b in boxes or []:
        if not isinstance(b, dict):
            continue
        if any(k in b and b[k] is not None for k in ("from", "source_ref", "src_bbox", "tgt_bbox")):
            return True
    return False


def build_table_rows(boxes: list[dict] | None, *, force_table: bool = False) -> list[dict]:
    """Kutu listesini klasik `bbox` veya BFL native `table` (`id`, `from`, `src_bbox`, `tgt_bbox`, `desc`) satirlarina cevirir."""
    if not boxes:
        return []
    use_table = force_table or is_table_boxes(boxes)
    rows: list[dict] = []
    for i, b in enumerate(boxes):
        oid = str(b.get("id") or f"obj_{i + 1}")
        desc = str(b.get("desc") or "")
        if not use_table:
            rows.append({"id": oid, "bbox": list(b["bbox"]), "desc": desc})
            continue
        row: dict = {"id": oid}
        src_ref = b.get("from") or b.get("source_ref")
        if src_ref:
            row["from"] = str(src_ref)
        if b.get("src_bbox") is not None:
            row["src_bbox"] = [int(v) for v in b["src_bbox"]]
        if "tgt_bbox" in b:
            row["tgt_bbox"] = [int(v) for v in b["tgt_bbox"]] if b["tgt_bbox"] is not None else None
        elif b.get("bbox") is not None:
            row["tgt_bbox"] = [int(v) for v in b["bbox"]]
        row["desc"] = desc
        rows.append(row)
    return rows


def layout_prompt(
    prompt: str,
    boxes: list[dict] | None,
    *,
    table_mode: bool | None = None,
    keep_touched: bool = False,
) -> str:
    """Flux3LayoutPrompt / BFL native `table` biciminde istem + JSON tablo uretir."""
    use_table = bool(table_mode) if table_mode is not None else is_table_boxes(boxes)
    rows = build_table_rows(boxes, force_table=use_table)
    text = prompt.rstrip()
    if keep_touched and KEEP_TOUCHED not in text:
        text = f"{text} {KEEP_TOUCHED}".strip()
    if not rows:
        return text
    return f"{text} {json.dumps(rows, ensure_ascii=False)}"


def reconcile_table_prompt(upsampled_text: str, locked_rows: list[dict]) -> str:
    """9B VLM upsampler ciktisindaki JSON tablosunda kilitli id/from/src_bbox/tgt_bbox alanlarini zorla korur.

    VLM'in zenginlestirdigi `desc` metnini ve ekledigi golge/yansima yan-etki satirlarini korur;
    ancak koordinat veya kimlik kaymasina asla izin vermez (`paintaplate/web/logic.mjs` L148-200).
    """
    if not locked_rows:
        return upsampled_text.strip()

    raw = upsampled_text.strip()
    m = re.search(r"(\[\s*\{.*\}\s*\])\s*$", raw, re.DOTALL)
    prose = raw[:m.start()].strip() if m else raw
    parsed: list[dict] = []
    if m:
        try:
            cand = json.loads(m.group(1))
            if isinstance(cand, list):
                parsed = [x for x in cand if isinstance(x, dict)]
        except ValueError:
            parsed = []

    by_id = {str(r.get("id")): r for r in parsed if r.get("id")}
    locked_ids = {str(r["id"]) for r in locked_rows}
    merged: list[dict] = []
    for lock in locked_rows:
        lid = str(lock["id"])
        vlm_row = by_id.get(lid) or {}
        row = dict(lock)
        vlm_desc = str(vlm_row.get("desc") or "").strip()
        if vlm_desc:
            row["desc"] = vlm_desc
        merged.append(row)
    # VLM'in ekledigi yan-etki satirlari (golge, yansima) kilitli kimliklerle cakismiyorsa korunur
    for extra in parsed:
        eid = str(extra.get("id") or "")
        if eid and eid not in locked_ids:
            merged.append(extra)

    return f"{prose} {json.dumps(merged, ensure_ascii=False)}".strip()


def paint_boxes(
    rects: list[tuple[int, int, int, int] | list[int]],
    *,
    max_boxes: int = 4,
    empty_threshold: float = 0.60,
) -> list[list[int]]:
    """Daginik maskeleri tek dev kutuda birlestirmek yerine bos alani >%60 ise en fazla `max_boxes` siki kutuya boler.

    Her dikdortgen `[top, left, bottom, right]` (0..1000) bicimindedir.
    Arada kalan saglam nesnelerin yanlislikla silinmesini engeller (`paintaplate/web/logic.mjs` L206-235).
    """
    clean: list[list[int]] = []
    for r in rects or []:
        t, l, b, ri = (int(r[0]), int(r[1]), int(r[2]), int(r[3]))
        if 0 <= t < b <= 1000 and 0 <= l < ri <= 1000:
            clean.append([t, l, b, ri])
    if len(clean) <= 1:
        return clean

    def _area(box: list[int]) -> int:
        return max(0, box[2] - box[0]) * max(0, box[3] - box[1])

    def _union(a: list[int], b: list[int]) -> list[int]:
        return [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]

    enclosing = clean[0]
    total_area = 0
    for box in clean:
        enclosing = _union(enclosing, box)
        total_area += _area(box)

    enc_area = max(1, _area(enclosing))
    empty_ratio = 1.0 - min(1.0, total_area / float(enc_area))
    if empty_ratio <= float(empty_threshold):
        return [enclosing]

    # Bosluk > %60: en az bosluk artisi yaratan ciftleri birlestirerek <= max_boxes siki alt kutuya indir
    groups = [list(b) for b in clean]
    cap = max(1, int(max_boxes))
    while len(groups) > cap:
        best_pair = (0, 1)
        best_waste = 10**12
        for i in range(len(groups)):
            for j in range(i + 1, len(groups)):
                u = _union(groups[i], groups[j])
                waste = _area(u) - (_area(groups[i]) + _area(groups[j]))
                if waste < best_waste:
                    best_waste = waste
                    best_pair = (i, j)
        i, j = best_pair
        merged = _union(groups[i], groups[j])
        groups = [g for k, g in enumerate(groups) if k not in (i, j)] + [merged]
    return sorted(groups, key=lambda x: (x[0], x[1]))


def _snap16(v: float) -> int:
    return max(16, int(round(v / 16.0)) * 16)


def build_graph(
    prompt: str,
    weights: dict,
    images: list[str],
    width: int,
    height: int,
    megapixels: float = 2.0,
    boxes: list[dict] | None = None,
    steps: int = 16,
    cfg: float = 1.0,
    seed: int = 42,
    sampler: str = "euler",
    scheduler: str = "simple",
    filename_prefix: str = "photo",
    upscale: float = 1.0,
    lock: list[str] | None = None,
    base: str | None = None,
    area: list[str] | None = None,
    grow: float = 0.05,
    lock_source: str | None = None,
    denoise: float = 1.0,
    variant: str = "distilled",
    upsample_prompt: bool = False,
    lora: str | None = None,
    lora_strength: float = 0.85,
    keep_resolution: bool | None = None,
    paste_locked: bool = True,
    relight_in_place: bool = False,
    two_pass: bool = False,
    light_plan: str | None = None,
    outpaint: dict | None = None,
    keep_touched: bool = False,
    upscaler_kind: str = "realesrgan",
    ref_megapixels: float | None = None,
) -> dict:
    """ComfyUI /prompt icin API grafigi. images: ComfyUI/input/ altindaki dosya adlari (0..10 gorsel).

    weights: {'unet', 'clip', 'vae', opsiyonel 'base_unet', 'upscaler', 'upsampler', 'seedvr2_unet', 'seedvr2_vae'}.
    """
    all_images = list(images)
    if light_plan:
        all_images.append(light_plan)
    if len(all_images) > 10:
        raise ValueError("en fazla 10 referans gorsel.")
    if width % 16 or height % 16:
        raise ValueError("width ve height 16'nin kati olmali")
    if (lock or base) and not relight_in_place and not all_images and not base:
        raise ValueError("kilit/taban modu en az bir gorsel gerektirir.")
    if outpaint and not all_images:
        raise ValueError("outpaint en az bir kaynak gorsel gerektirir.")

    w = weights
    is_base = variant == "base"
    unet_name = (w.get("base_unet") or w["unet"]) if is_base else w["unet"]
    table_mode = is_table_boxes(boxes)
    eff_prompt = prompt
    if outpaint and "blur" not in prompt.lower() and "outpaint" not in prompt.lower():
        eff_prompt = f"{OUTPAINT_DEFAULT_PROMPT} {prompt}".strip()
    full_prompt = layout_prompt(eff_prompt, boxes, table_mode=table_mode, keep_touched=keep_touched)

    neg_node = (
        {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["2", 0]}}
        if is_base or float(cfg) > 1.01
        else {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["4", 0]}}
    )

    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": unet_name, "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": w["clip"], "type": "flux3", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": w["vae"]}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": full_prompt, "clip": ["2", 0]}},
        "5": neg_node,
    }

    has_lock_or_base = bool((lock or base) and not relight_in_place)
    use_keep_res = bool(keep_resolution) if keep_resolution is not None else has_lock_or_base

    if all_images:
        ref_inputs: dict = {
            "positive": ["4", 0],
            "negative": ["5", 0],
            "vae": ["3", 0],
            "resolution": "keep resolution" if use_keep_res else "resize",
        }
        if not use_keep_res:
            # 3+ coklu referansta her referansi 2.0 MP kodlamak self-attention token sayisini 40k+ seviyesine
            # sisirip O(N^2) yuzunden adim basina ~5x yavaslatir; cikti tam cozunurlukte kalirken 3+ referansta
            # toplam referans latent butcesi ~2.5 MP icinde tutulur (en az 0.5 MP / referans).
            if ref_megapixels is not None:
                eff_ref_mp = float(ref_megapixels)
            elif len(all_images) >= 3:
                eff_ref_mp = min(float(megapixels), max(0.5, round(2.5 / len(all_images), 2)))
            else:
                eff_ref_mp = float(megapixels)
            ref_inputs["resolution.megapixels"] = eff_ref_mp
        g["6"] = {"class_type": "ReferenceMultiLatent", "inputs": ref_inputs}
        pos_link, neg_link = ["6", 0], ["6", 1]
    else:
        pos_link, neg_link = ["4", 0], ["5", 0]

    model_link: list = ["1", 0]
    if lora:
        g["19"] = {
            "class_type": "LoraLoaderModelOnly",
            "inputs": {"model": model_link, "lora_name": lora, "strength_model": float(lora_strength)},
        }
        model_link = ["19", 0]

    if two_pass and not has_lock_or_base and not outpaint:
        # 2 asamali keskin edit: 768px 16 adim yapisal gecis -> tam cozunurlukte 8 adim denoise=0.35 aritma
        scale_s1 = min(1.0, 768.0 / float(max(width, height)))
        s1w, s1h = _snap16(width * scale_s1), _snap16(height * scale_s1)
        g.update({
            "7": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": s1w, "height": s1h, "batch_size": 1}},
            "8_s1": {
                "class_type": "KSampler",
                "inputs": {
                    "model": model_link,
                    "positive": pos_link,
                    "negative": neg_link,
                    "latent_image": ["7", 0],
                    "seed": seed,
                    "steps": steps,
                    "cfg": float(cfg),
                    "sampler_name": sampler,
                    "scheduler": scheduler,
                    "denoise": float(denoise),
                },
            },
            "9_s1": {"class_type": "VAEDecode", "inputs": {"samples": ["8_s1", 0], "vae": ["3", 0]}},
            "9_s1_up": {
                "class_type": "ImageScale",
                "inputs": {
                    "image": ["9_s1", 0],
                    "upscale_method": "lanczos",
                    "width": width,
                    "height": height,
                    "crop": "disabled",
                },
            },
            "9_s2_lat": {"class_type": "VAEEncode", "inputs": {"pixels": ["9_s1_up", 0], "vae": ["3", 0]}},
            "8": {
                "class_type": "KSampler",
                "inputs": {
                    "model": model_link,
                    "positive": pos_link,
                    "negative": neg_link,
                    "latent_image": ["9_s2_lat", 0],
                    "seed": int(seed) + 1,
                    "steps": 8,
                    "cfg": float(cfg),
                    "sampler_name": sampler,
                    "scheduler": scheduler,
                    "denoise": 0.35,
                },
            },
            "9": {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["3", 0]}},
            "20": {"class_type": "SaveImage", "inputs": {"images": ["9", 0], "filename_prefix": filename_prefix}},
        })
    else:
        g.update({
            "7": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
            "8": {
                "class_type": "KSampler",
                "inputs": {
                    "model": model_link,
                    "positive": pos_link,
                    "negative": neg_link,
                    "latent_image": ["7", 0],
                    "seed": seed,
                    "steps": steps,
                    "cfg": float(cfg),
                    "sampler_name": sampler,
                    "scheduler": scheduler,
                    "denoise": float(denoise),
                },
            },
            "9": {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["3", 0]}},
            "20": {"class_type": "SaveImage", "inputs": {"images": ["9", 0], "filename_prefix": filename_prefix}},
        })

    for i, name in enumerate(all_images):
        nid = str(30 + i)
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": name}}
        g["6"]["inputs"][f"images.image{i}"] = [nid, 0]          # Autogrow girdisi: sablondaki adla

    if upsample_prompt:
        if not w.get("upsampler"):
            raise ValueError("prompt upsampler icin weights['upsampler'] gerekli.")
        if table_mode:
            sys_prompt = TABLE_UPSAMPLER_SYSTEM_PROMPT
            pup_prompt = f"{prompt.rstrip()}\n\nLOCKED BOUNDING-BOX ANNOTATIONS:\n{json.dumps(build_table_rows(boxes, force_table=True), ensure_ascii=False)}"
        else:
            sys_prompt = EDIT_UPSAMPLER_SYSTEM_PROMPT if all_images else T2I_UPSAMPLER_SYSTEM_PROMPT
            pup_prompt = full_prompt
        gen_inputs: dict = {
            "clip": ["pup_clip", 0],
            "prompt": pup_prompt,
            "max_length": 1024,
            "sampling_mode": "off",           # deterministik greedy (her calismada birebir ayni prompt)
            "sampling_mode.seed": int(seed),
            "thinking": False,
            "use_default_template": True,
            "mtp": "auto",                    # multi-token prediction acik (~2x daha hizli upsampler)
            "system_prompt": ["pup_sys", 0],
        }
        # TextGenerateV2 Autogrow gorselleri 1-indeksli (image1..imageN)
        for i in range(len(all_images)):
            gen_inputs[f"images.image{i + 1}"] = [str(30 + i), 0]
        g["pup_clip"] = {
            "class_type": "CLIPLoader",
            "inputs": {"clip_name": w["upsampler"], "type": "flux3", "device": "default"},
        }
        g["pup_sys"] = {
            "class_type": "PrimitiveStringMultiline",
            "inputs": {"value": sys_prompt},
        }
        g["pup_gen"] = {
            "class_type": "TextGenerateV2",
            "inputs": gen_inputs,
        }
        g["4"]["inputs"]["text"] = ["pup_gen", 0]

    final_img: list = ["9", 0]
    if outpaint:
        final_img = _build_blurred_outpaint(g, width, height, outpaint, paste_locked=paste_locked)
    elif has_lock_or_base:
        final_img = _lock_product(
            g, width, height, lock or [], base, area or [], grow, lock_source,
            denoise=float(denoise), paste_locked=paste_locked,
        )
    elif all_images and float(denoise) < 0.999 and not two_pass:
        g["start"] = {
            "class_type": "ImageScale",
            "inputs": {"image": ["30", 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "disabled"},
        }
        g["start_l"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["start", 0], "vae": ["3", 0]}}
        g["8"]["inputs"]["latent_image"] = ["start_l", 0]
        del g["7"]

    g["20"]["inputs"]["images"] = final_img

    if upscale and upscale > 1:
        if upscaler_kind == "seedvr2" and w.get("seedvr2_unet") and w.get("seedvr2_vae"):
            g.update({
                "10": {"class_type": "SeedVR2LoadDiTModel", "inputs": {"model": w["seedvr2_unet"], "device": "cuda:0"}},
                "10v": {"class_type": "SeedVR2LoadVAEModel", "inputs": {"model": w["seedvr2_vae"], "device": "cuda:0"}},
                "11": {
                    "class_type": "SeedVR2VideoUpscaler",
                    "inputs": {
                        "image": final_img,
                        "dit": ["10", 0],
                        "vae": ["10v", 0],
                        "seed": int(seed),
                        "resolution": int(round(min(width, height) * upscale)),
                        "batch_size": 1,
                        "color_correction": "lab",
                    },
                },
            })
            g["20"]["inputs"]["images"] = ["11", 0]
        else:
            if not w.get("upscaler"):
                raise ValueError("upscale icin weights['upscaler'] gerekli.")
            g.update({
                "10": {"class_type": "UpscaleModelLoader", "inputs": {"model_name": w["upscaler"]}},
                "11": {"class_type": "ImageUpscaleWithModel", "inputs": {"upscale_model": ["10", 0], "image": final_img}},
                "12": {
                    "class_type": "ImageScale",
                    "inputs": {
                        "image": ["11", 0],
                        "upscale_method": "lanczos",
                        "width": int(round(width * upscale)),
                        "height": int(round(height * upscale)),
                        "crop": "disabled",
                    },
                },
            })
            g["20"]["inputs"]["images"] = ["12", 0]

    return g


def _build_blurred_outpaint(g: dict, width: int, height: int, spec: dict, *, paste_locked: bool = True) -> list:
    """5-dugumlu bulanik tuval Outpaint (`freefield/apps/expand-image/workflow.api.json`).

    Duz gri dolgu kenara resim cercevesi cizdirdigi icin orijinali hedef tuvale gerip
    `ImageBlur(blur_radius=31, sigma=10.0)` ile bulaniklastirir ve keskin orijinali merkeze oturtur.
    """
    left = max(0, int(spec.get("left", 0)))
    top = max(0, int(spec.get("top", 0)))
    right = max(0, int(spec.get("right", 0)))
    bottom = max(0, int(spec.get("bottom", 0)))
    feathering = max(0, int(spec.get("feathering", 40)))
    src_w = max(16, width - left - right)
    src_h = max(16, height - top - bottom)

    g["op_src"] = {
        "class_type": "ImageScale",
        "inputs": {"image": ["30", 0], "upscale_method": "lanczos", "width": src_w, "height": src_h, "crop": "disabled"},
    }
    g["op_pad"] = {
        "class_type": "ImagePadForOutpaint",
        "inputs": {"image": ["op_src", 0], "left": left, "top": top, "right": right, "bottom": bottom, "feathering": feathering},
    }
    g["op_stretch"] = {
        "class_type": "ImageScale",
        "inputs": {"image": ["op_src", 0], "upscale_method": "bilinear", "width": width, "height": height, "crop": "disabled"},
    }
    g["op_blur"] = {
        "class_type": "ImageBlur",
        "inputs": {"image": ["op_stretch", 0], "blur_radius": 31, "sigma": 10.0},
    }
    g["op_inv"] = {"class_type": "InvertMask", "inputs": {"mask": ["op_pad", 1]}}
    g["op_comp"] = {
        "class_type": "ImageCompositeMasked",
        "inputs": {
            "destination": ["op_blur", 0],
            "source": ["op_pad", 0],
            "x": 0,
            "y": 0,
            "resize_source": False,
            "mask": ["op_inv", 0],
        },
    }
    g["start_l"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["op_comp", 0], "vae": ["3", 0]}}
    g["start_m"] = {"class_type": "SetLatentNoiseMask", "inputs": {"samples": ["start_l", 0], "mask": ["op_pad", 1]}}
    g["8"]["inputs"]["latent_image"] = ["start_m", 0]
    if "7" in g:
        del g["7"]
    if paste_locked:
        g["ip_paste"] = {
            "class_type": "ImageCompositeMasked",
            "inputs": {
                "destination": ["op_comp", 0],
                "source": ["9", 0],
                "x": 0,
                "y": 0,
                "resize_source": False,
                "mask": ["op_pad", 1],
            },
        }
        return ["ip_paste", 0]
    return ["9", 0]


def _lock_product(
    g: dict,
    width: int,
    height: int,
    lock: list[str],
    base: str | None,
    area: list[str],
    grow: float,
    lock_source: str | None = None,
    feather: int = 4,
    denoise: float = 1.0,
    paste_locked: bool = True,
) -> list:
    """Urunu / degismeyen alani yerine kilitler (VAEEncode + SetLatentNoiseMask + VAEDecode sonrasi ImageCompositeMasked).

    `paste_locked=True` (Mod A): `VAEDecode` sonrasinda degismeyen pikseller VAE'den HIC gecmemis ham `start`
    gorselinden `ImageCompositeMasked` (`ip_paste`) ile birebir geri yapistirilir -> sifir VAE bulanikligi!
    """
    if base and not (lock or area):
        raise ValueError("base verildiyse en az bir lock ya da area maskesi gerekli.")
    if not base and not lock:
        raise ValueError("kilit icin en az bir lock maskesi gerekli.")

    def scaled(nid: str, image: list, method: str = "lanczos") -> list:
        g[nid] = {"class_type": "ImageScale", "inputs": {"image": image, "upscale_method": method, "width": width,
                                                         "height": height, "crop": "disabled"}}
        return [nid, 0]

    def union(tag: str, names: list[str]) -> list | None:
        out = None
        for i, name in enumerate(names):
            g[f"{tag}{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
            pix = scaled(f"{tag}{i}s", [f"{tag}{i}", 0], method="bilinear")
            g[f"{tag}{i}m"] = {"class_type": "ImageToMask", "inputs": {"image": pix, "channel": "red"}}
            cur = [f"{tag}{i}m", 0]
            if out is not None:
                g[f"{tag}{i}u"] = {"class_type": "MaskComposite", "inputs": {"destination": out, "source": cur, "x": 0,
                                                                              "y": 0, "operation": "add"}}
                cur = [f"{tag}{i}u", 0]
            out = cur
        return out

    locked = union("lock", lock)
    first = ["30", 0]
    if lock_source:                                   # referans urunsuz: kilitli pikseller urunlu kareden alinir
        g["locksrc"] = {"class_type": "LoadImage", "inputs": {"image": lock_source}}
        first = ["locksrc", 0]
    start = scaled("start", first)
    if lock_source and not base and locked is not None and float(denoise) < 0.999:
        # denoise < 1.0 iken kilit disindaki arka plan yerlesim karesinden (b_*) gelir: sehpa/masa perspektifi kaymaz!
        bg_s = scaled("layout_s", ["30", 0])
        g["start_bg"] = {"class_type": "ImageCompositeMasked",
                         "inputs": {"destination": bg_s, "source": start, "x": 0, "y": 0, "resize_source": False,
                                    "mask": locked}}
        start = ["start_bg", 0]
    if base:
        g["base"] = {"class_type": "LoadImage", "inputs": {"image": base}}
        room = scaled("base_s", ["base", 0])
        zone = union("area", area)
        if locked is not None:
            g["start_c"] = {"class_type": "ImageCompositeMasked",
                            "inputs": {"destination": room, "source": start, "x": 0, "y": 0, "resize_source": False,
                                       "mask": locked}}
            start = ["start_c", 0]
            if zone is not None:
                g["zone_u"] = {"class_type": "MaskComposite", "inputs": {"destination": zone, "source": locked, "x": 0,
                                                                         "y": 0, "operation": "add"}}
                zone = ["zone_u", 0]
            else:
                zone = locked
        else:
            start = room
        g["zone_g"] = {"class_type": "GrowMask", "inputs": {"mask": zone, "expand": max(1, round(width * grow)),
                                                            "tapered_corners": True}}
        noise = ["zone_g", 0]
        if locked is not None:
            g["noise_raw"] = {"class_type": "MaskComposite", "inputs": {"destination": noise, "source": locked, "x": 0,
                                                                        "y": 0, "operation": "subtract"}}
            noise = ["noise_raw", 0]
    else:
        src_lock = locked
        if feather > 0:
            # Dis kenari `feather` px iceri cek: yumusatma yalniz urunun ic sinirinda kalir, fonun ustune renk halesi sizmaz.
            g["lock_in"] = {"class_type": "GrowMask",
                            "inputs": {"mask": locked, "expand": -int(feather), "tapered_corners": True}}
            src_lock = ["lock_in", 0]
        g["noise_raw"] = {"class_type": "InvertMask", "inputs": {"mask": src_lock}}
        noise = ["noise_raw", 0]
    if feather > 0:
        g["noise_img"] = {"class_type": "MaskToImage", "inputs": {"mask": noise}}
        g["noise_blur"] = {"class_type": "ImageBlur",
                           "inputs": {"image": ["noise_img", 0], "blur_radius": int(feather),
                                      "sigma": round(max(0.5, feather / 2.0), 2)}}
        g["noise"] = {"class_type": "ImageToMask", "inputs": {"image": ["noise_blur", 0], "channel": "red"}}
    else:
        g["noise"] = g.pop("noise_raw") if "noise_raw" in g else g["zone_g"]
    g["start_l"] = {"class_type": "VAEEncode", "inputs": {"pixels": start, "vae": ["3", 0]}}
    g["start_m"] = {"class_type": "SetLatentNoiseMask", "inputs": {"samples": ["start_l", 0], "mask": ["noise", 0]}}
    g["8"]["inputs"]["latent_image"] = ["start_m", 0]
    del g["7"]

    if paste_locked:
        # Degismeyen (noise=0) alani VAE'den gecmemis ham `start` pikselleriyle geri oturt (`freefield/inpaint`)
        g["ip_paste"] = {
            "class_type": "ImageCompositeMasked",
            "inputs": {
                "destination": start,
                "source": ["9", 0],
                "x": 0,
                "y": 0,
                "resize_source": False,
                "mask": ["noise", 0],
            },
        }
        return ["ip_paste", 0]
    return ["9", 0]
