"""FLUX.2 dev duzenleme grafigi — deterministik uretici. Yalniz cekirdek dugumler.

Kaynak: Comfy-Org/workflow_templates `image_flux2.json` ("Image Edit (FLUX.2 Dev)" alt grafigi), 2026-11-19:
  CLIPTextEncode -> FluxGuidance(4) -> ReferenceLatent(VAEEncode(referans)) [her referans icin zincir] -> BasicGuider
  RandomNoise + KSamplerSelect(euler) + Flux2Scheduler(20 adim, en, boy) -> SamplerCustomAdvanced -> VAEDecode
Sablondan farklar: Turbo LoRA yok (tam kalite, 20 adim). Referanslar en-boy oranini koruyan
ImageScaleToTotalPixels ile hedef megapiksele olceklenir. Henuz A100'de calistirilmadi.

Dugum kimlikleri FLUX 3 klein grafigiyle ortak (3 = VAE, 7 = bos latent, 8 = ornekleyici, 30+ = gorseller): urun kilidi
(`_lock_product`) iki modelde ayni kodu kullanir.
"""
from __future__ import annotations

from ..flux3_klein.graph import _lock_product


def build_graph(prompt: str, weights: dict, images: list[str], width: int, height: int, megapixels: float = 2.0,
                steps: int = 20, guidance: float = 4.0, seed: int = 42, sampler: str = "euler",
                filename_prefix: str = "photo", upscale: float = 1.0, lock: list[str] | None = None,
                base: str | None = None, area: list[str] | None = None, grow: float = 0.05,
                lock_source: str | None = None) -> dict:
    if not images:
        raise ValueError("en az bir referans gorsel gerekli (yerlesim karesi).")
    if width % 16 or height % 16:
        raise ValueError("width ve height 16'nin kati olmali")
    w = weights
    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": w["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": w["clip"], "type": "flux2", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": w["vae"]}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}},
        "5": {"class_type": "FluxGuidance", "inputs": {"conditioning": ["4", 0], "guidance": float(guidance)}},
        "7": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "13": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "14": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": sampler}},
        "15": {"class_type": "Flux2Scheduler", "inputs": {"steps": steps, "width": width, "height": height}},
    }
    cond = ["5", 0]
    for i, name in enumerate(images):
        nid = str(30 + i)
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": name}}
        g[f"r{i}s"] = {"class_type": "ImageScaleToTotalPixels",
                       "inputs": {"image": [nid, 0], "upscale_method": "lanczos", "megapixels": float(megapixels)}}
        g[f"r{i}e"] = {"class_type": "VAEEncode", "inputs": {"pixels": [f"r{i}s", 0], "vae": ["3", 0]}}
        g[f"r{i}"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": cond, "latent": [f"r{i}e", 0]}}
        cond = [f"r{i}", 0]
    g["6"] = {"class_type": "BasicGuider", "inputs": {"model": ["1", 0], "conditioning": cond}}
    g["8"] = {"class_type": "SamplerCustomAdvanced",
              "inputs": {"noise": ["13", 0], "guider": ["6", 0], "sampler": ["14", 0], "sigmas": ["15", 0],
                         "latent_image": ["7", 0]}}
    g["9"] = {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["3", 0]}}
    g["20"] = {"class_type": "SaveImage", "inputs": {"images": ["9", 0], "filename_prefix": filename_prefix}}
    if upscale and upscale > 1:
        if not w.get("upscaler"):
            raise ValueError("upscale icin weights['upscaler'] gerekli.")
        g.update({
            "10": {"class_type": "UpscaleModelLoader", "inputs": {"model_name": w["upscaler"]}},
            "11": {"class_type": "ImageUpscaleWithModel", "inputs": {"upscale_model": ["10", 0], "image": ["9", 0]}},
            "12": {"class_type": "ImageScale",
                   "inputs": {"image": ["11", 0], "upscale_method": "lanczos", "width": int(round(width * upscale)),
                              "height": int(round(height * upscale)), "crop": "disabled"}},
        })
        g["20"]["inputs"]["images"] = ["12", 0]
    if lock or base:
        _lock_product(g, width, height, lock or [], base, area or [], grow, lock_source)
    return g
