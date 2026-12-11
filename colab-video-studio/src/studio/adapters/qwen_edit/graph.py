"""Qwen-Image-Edit (2511 FP8) ComfyUI API grafigi: coklu kamera acisi + noral yeniden aydinlatma +
4-adim Lightning (5x hiz) + next-scene LoRA + VAEDecode sonrasi ImageCompositeMasked piksel kilidi.

Yalniz ComfyUI cekirdek dugumlerini kullanir:
  UNETLoader -> [Opsiyonel Lightning 4-step LoRA] -> [Opsiyonel multi_angle / relight / next_scene LoRA]
  -> [Opsiyonel Soul ID LoRA] -> ModelSamplingAuraFlow(shift=3.0) -> CFGNorm(strength=1.0)
  -> TextEncodeQwenImageEditPlus(clip, vae, image1..image3, prompt)
  -> KSampler -> VAEDecode -> [Opsiyonel ImageCompositeMasked piksel kilidi] -> [Opsiyonel Upscale] -> SaveImage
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
    steps: int = 20,
    cfg: float = 2.5,
    shift: float = 3.0,
    seed: int = 42,
    sampler: str = "euler",
    scheduler: str = "simple",
    filename_prefix: str = "qwen_edit",
    upscale: float = 1.0,
    edit_lora: str | None = None,
    edit_lora_strength: float = 0.9,
    lightning_lora: str | None = None,
    lightning_lora_strength: float = 1.0,
    extra_lora: str | None = None,
    extra_lora_strength: float = 0.85,
    lock: list[str] | None = None,
    base: str | None = None,
    area: list[str] | None = None,
    grow: float = 0.04,
    denoise: float = 1.0,
    paste_locked: bool = True,
    relight_in_place: bool = False,
    upscaler_kind: str = "realesrgan",
) -> dict:
    if not images:
        raise ValueError("Qwen-Image-Edit en az 1 girdi görseli (image1) gerektirir.")
    if len(images) > 3:
        raise ValueError("Qwen-Image-Edit en fazla 3 referans görsel (image1..image3) destekler.")
    if width % 16 or height % 16:
        raise ValueError("width ve height 16'nın katı olmalı.")

    w = weights
    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": w["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": w["clip"], "type": "qwen_image", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": w["vae"]}},
    }

    model_ref: list = ["1", 0]
    if lightning_lora:
        g["17"] = {
            "class_type": "LoraLoaderModelOnly",
            "inputs": {"model": model_ref, "lora_name": lightning_lora, "strength_model": float(lightning_lora_strength)},
        }
        model_ref = ["17", 0]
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

    g["10"] = {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": model_ref, "shift": float(shift)}}
    g["11"] = {"class_type": "CFGNorm", "inputs": {"model": ["10", 0], "strength": 1.0}}

    pos_in: dict = {"clip": ["2", 0], "vae": ["3", 0], "prompt": prompt}
    neg_in: dict = {"clip": ["2", 0], "vae": ["3", 0], "prompt": negative}
    for i, fname in enumerate(images, 1):
        nid = str(20 + i)
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": fname}}
        key = f"image{i}"
        pos_in[key] = [nid, 0]
        neg_in[key] = [nid, 0]

    g["4"] = {"class_type": "TextEncodeQwenImageEditPlus", "inputs": pos_in}
    g["5"] = {"class_type": "TextEncodeQwenImageEditPlus", "inputs": neg_in}

    # Gizil uzay: standart üretimde EmptySD3LatentImage; maske/kilit veya base varsa VAEEncode + SetLatentNoiseMask
    latent_ref: list = ["6", 0]
    has_masked_lock = False
    if (base or lock or area) and not relight_in_place:
        src_img = base or images[0]
        g["30"] = {"class_type": "LoadImage", "inputs": {"image": src_img}}
        g["31"] = {
            "class_type": "ImageScale",
            "inputs": {"image": ["30", 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "center"},
        }
        g["6"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["31", 0], "vae": ["3", 0]}}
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
                ld_id = f"32_{mi}"
                sc_id = f"32s_{mi}"
                im_id = f"33_{mi}"
                cmp_id = f"33c_{mi}"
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
                # lock: beyaz = koru -> noise mask için ters çevir (beyaz = üretilecek alan)
                g["34"] = {"class_type": "InvertMask", "inputs": {"mask": m_ref}}
                m_ref = ["34", 0]
            g["35"] = {
                "class_type": "GrowMask",
                "inputs": {"mask": m_ref, "expand": max(0, round(width * float(grow) * 0.25)), "tapered_corners": True},
            }
            g["36"] = {"class_type": "SetLatentNoiseMask", "inputs": {"samples": ["6", 0], "mask": ["35", 0]}}
            latent_ref = ["36", 0]
            has_masked_lock = True
    else:
        g["6"] = {"class_type": "EmptySD3LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}}

    g["7"] = {
        "class_type": "KSampler",
        "inputs": {
            "model": ["11", 0],
            "positive": ["4", 0],
            "negative": ["5", 0],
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
        # Mod A: degismeyen alani VAE'den gecmemis ham ["31", 0] piksellerinden birebir geri oturt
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
