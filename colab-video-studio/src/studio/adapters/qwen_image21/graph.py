"""Qwen-Image 2.1 (Full & Turbo) + QI2.1_AnyAngle + 360° Panorama Outpaint + BiRefNet + MoGe 3 ComfyUI API grafigi.

Dogrudan ComfyUI `comfy_extras/nodes_qwen.py` (`TextEncodeQwenImage21`), `nomadoor/ComfyUI-Panorama-Stickers`
(`qwen-image-2.1-360-erp-outpaint.json`, `qwen-image-2.1-moge3-anyangle.json`) ve `neuregex/freefield`
(`apps/remove-bg/workflow.api.json`) cekirdek dugum semalariyla %100 uyumludur (0 ozel dugum!).
"""
from __future__ import annotations


def build_graph(
    prompt: str,
    weights: dict,
    images: list[str],
    width: int,
    height: int,
    *,
    negative: str = "",
    steps: int = 40,
    cfg: float = 4.0,
    seed: int = 42,
    sampler: str = "euler",
    scheduler: str = "simple",
    filename_prefix: str = "qwen21",
    upscale: float = 1.0,
    turbo: bool = False,
    edit_lora: str | None = None,
    edit_lora_strength: float = 1.0,
    extra_lora: str | None = None,
    extra_lora_strength: float = 0.85,
    lock: list[str] | None = None,
    base: str | None = None,
    area: list[str] | None = None,
    grow: float = 0.04,
    denoise: float = 1.0,
    keep_resolution: bool = False,
    paste_locked: bool = True,
    relight_in_place: bool = False,
    upscaler_kind: str = "realesrgan",
) -> dict:
    """Qwen-Image 2.1 T2I / Multi-Ref Edit / AnyAngle / 360° Panorama Outpaint ComfyUI API grafigi."""
    if len(images) > 10:
        raise ValueError("Qwen-Image 2.1 en fazla 10 referans gorsel destekler.")
    if width % 32 or height % 32:
        raise ValueError("Qwen-Image 2.1: width ve height 32'nin kati olmali.")

    w = weights
    unet_name = (w.get("turbo_unet") or w["unet"]) if turbo else w["unet"]
    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": unet_name, "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": w["clip"], "type": "qwen_image", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": w["vae"]}},
    }

    model_ref: list = ["1", 0]
    if edit_lora:
        g["18"] = {
            "class_type": "LoraLoaderModelOnly",
            "inputs": {"model": model_ref, "lora_name": edit_lora, "strength_model": float(edit_lora_strength)},
        }
        model_ref = ["18", 0]
    if extra_lora:
        g["19"] = {
            "class_type": "LoraLoaderModelOnly",
            "inputs": {"model": model_ref, "lora_name": extra_lora, "strength_model": float(extra_lora_strength)},
        }
        model_ref = ["19", 0]

    # TextEncodeQwenImage21: resolution=0 her referansi kendi boyutunda (32 kati) korur; >0 yeniden olcekler.
    enc_res = 0 if (keep_resolution or lock or base) else max(512, min(2048, ((max(width, height) + 16) // 32) * 32))
    enc_inputs: dict = {
        "clip": ["2", 0],
        "prompt": prompt,
        "negative_prompt": negative,
        "vae": ["3", 0],
        "resolution": int(enc_res),
    }
    for i, fname in enumerate(images, 1):
        nid = str(20 + i)
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": fname}}
        enc_inputs[f"images.image_{i}"] = [nid, 0]

    g["4"] = {"class_type": "TextEncodeQwenImage21", "inputs": enc_inputs}

    latent_ref: list = ["4", 2] if (images and not (base or lock or area)) else ["6", 0]
    has_masked_lock = False
    if (base or lock or area) and not relight_in_place:
        src_img = base or (images[0] if images else None)
        if not src_img:
            raise ValueError("kilit/taban modu en az bir kaynak gorsel gerektirir.")
        g["30"] = {"class_type": "LoadImage", "inputs": {"image": src_img}}
        g["31"] = {
            "class_type": "ImageScale",
            "inputs": {"image": ["30", 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "disabled"},
        }
        g["6"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["31", 0], "vae": ["3", 0]}}
        latent_ref = ["6", 0]
        masks = list(area or []) if area else list(lock or [])
        if masks:
            g["32"] = {"class_type": "LoadImage", "inputs": {"image": masks[0]}}
            g["32s"] = {
                "class_type": "ImageScale",
                "inputs": {"image": ["32", 0], "upscale_method": "bilinear", "width": width, "height": height, "crop": "disabled"},
            }
            g["33"] = {"class_type": "ImageToMask", "inputs": {"image": ["32s", 0], "channel": "red"}}
            m_ref: list = ["33", 0]
            for mi, extra_mask in enumerate(masks[1:], 1):
                ld_id, sc_id, im_id, cmp_id = f"32_{mi}", f"32s_{mi}", f"33_{mi}", f"33c_{mi}"
                g[ld_id] = {"class_type": "LoadImage", "inputs": {"image": extra_mask}}
                g[sc_id] = {
                    "class_type": "ImageScale",
                    "inputs": {"image": [ld_id, 0], "upscale_method": "bilinear", "width": width, "height": height, "crop": "disabled"},
                }
                g[im_id] = {"class_type": "ImageToMask", "inputs": {"image": [sc_id, 0], "channel": "red"}}
                g[cmp_id] = {
                    "class_type": "MaskComposite",
                    "inputs": {"destination": m_ref, "source": [im_id, 0], "x": 0, "y": 0, "operation": "add"},
                }
                m_ref = [cmp_id, 0]
            if not area and lock:
                g["34"] = {"class_type": "InvertMask", "inputs": {"mask": m_ref}}
                m_ref = ["34", 0]
            g["35"] = {
                "class_type": "GrowMask",
                "inputs": {"mask": m_ref, "expand": max(0, round(width * float(grow) * 0.25)), "tapered_corners": True},
            }
            g["36"] = {"class_type": "SetLatentNoiseMask", "inputs": {"samples": ["6", 0], "mask": ["35", 0]}}
            latent_ref = ["36", 0]
            has_masked_lock = True
    elif not images:
        g["6"] = {"class_type": "EmptySD3LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}}
        latent_ref = ["6", 0]

    g["7"] = {
        "class_type": "KSampler",
        "inputs": {
            "model": model_ref,
            "positive": ["4", 0],
            "negative": ["4", 1],
            "latent_image": latent_ref,
            "seed": int(seed),
            "steps": int(steps),
            "cfg": float(cfg),
            "sampler_name": sampler,
            "scheduler": scheduler,
            "denoise": float(denoise),
        },
    }
    g["8"] = {"class_type": "VAEDecode", "inputs": {"samples": ["7", 0], "vae": ["3", 0]}}

    out_img: list = ["8", 0]
    if has_masked_lock and paste_locked:
        g["37"] = {
            "class_type": "ImageCompositeMasked",
            "inputs": {
                "destination": ["31", 0],
                "source": ["8", 0],
                "x": 0,
                "y": 0,
                "resize_source": False,
                "mask": ["35", 0],
            },
        }
        out_img = ["37", 0]

    if upscale > 1.01:
        if upscaler_kind == "seedvr2" and w.get("seedvr2_unet") and w.get("seedvr2_vae"):
            g["40"] = {"class_type": "SeedVR2LoadDiTModel", "inputs": {"model": w["seedvr2_unet"], "device": "cuda:0"}}
            g["40v"] = {"class_type": "SeedVR2LoadVAEModel", "inputs": {"model": w["seedvr2_vae"], "device": "cuda:0"}}
            g["41"] = {
                "class_type": "SeedVR2VideoUpscaler",
                "inputs": {
                    "image": out_img,
                    "dit": ["40", 0],
                    "vae": ["40v", 0],
                    "seed": int(seed),
                    "resolution": int(round(min(width, height) * upscale)),
                    "batch_size": 1,
                    "color_correction": "lab",
                },
            }
            out_img = ["41", 0]
        elif w.get("upscaler"):
            g["40"] = {"class_type": "UpscaleModelLoader", "inputs": {"model_name": w["upscaler"]}}
            g["41"] = {"class_type": "ImageUpscaleWithModel", "inputs": {"upscale_model": ["40", 0], "image": out_img}}
            out_img = ["41", 0]
            if upscale < 3.99:
                g["42"] = {
                    "class_type": "ImageScaleBy",
                    "inputs": {"image": out_img, "upscale_method": "lanczos", "scale_by": round(float(upscale) / 4.0, 4)},
                }
                out_img = ["42", 0]

    g["9"] = {"class_type": "SaveImage", "inputs": {"images": out_img, "filename_prefix": filename_prefix}}
    return g


def build_remove_bg_graph(
    image_name: str,
    *,
    birefnet_model: str = "birefnet.safetensors",
    filename_prefix: str = "cutout",
) -> dict:
    """BiRefNet (%100 ComfyUI cekirdek dugum) seffaf RGBA arka plan silme grafigi (`freefield/apps/remove-bg`)."""
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "2": {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": birefnet_model}},
        "3": {"class_type": "RemoveBackground", "inputs": {"image": ["1", 0], "bg_removal_model": ["2", 0]}},
        "4": {"class_type": "InvertMask", "inputs": {"mask": ["3", 0]}},
        "5": {"class_type": "JoinImageWithAlpha", "inputs": {"image": ["1", 0], "alpha": ["4", 0]}},
        "6": {"class_type": "SaveImage", "inputs": {"images": ["5", 0], "filename_prefix": filename_prefix}},
    }


def build_moge3_depth_graph(
    image_name: str,
    *,
    moge_model: str = "moge_3_vitg_fp16.safetensors",
    resolution_level: int = 9,
    refine_steps: int = 3,
    filename_prefix: str = "moge3_depth",
) -> dict:
    """MoGe 3 metrik 3D derinlik & normal haritasi cikarma grafigi (`nomadoor/ComfyUI-Panorama-Stickers`)."""
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "2": {"class_type": "LoadMoGeModel", "inputs": {"model_name": moge_model}},
        "3": {
            "class_type": "MoGeInference",
            "inputs": {
                "model": ["2", 0],
                "image": ["1", 0],
                "resolution_level": int(resolution_level),
                "refine_steps": int(refine_steps),
            },
        },
        "4": {"class_type": "SaveImage", "inputs": {"images": ["3", 0], "filename_prefix": filename_prefix}},
    }
