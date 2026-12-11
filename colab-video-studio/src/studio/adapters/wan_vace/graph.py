"""Wan VACE 14B ComfyUI API grafigi — Apache-2.0 ticari referans + kontrol + maske video motoru.

Dogrulanan ComfyUI cekirdek dugumleri (`comfy_extras/nodes_wan.py`):
  UNETLoader -> ModelSamplingSD3 -> WanVaceToVideo(positive, negative, vae, width, height, length,
    batch_size, strength, [control_video], [control_masks], [reference_image])
  -> KSampler -> TrimVideoLatent(samples, trim_amount=["9", 3]) -> VAEDecode -> CreateVideo -> SaveVideo.
"""
from __future__ import annotations

VIDEO_EXTS = (".mp4", ".mov", ".webm", ".mkv")


def build_graph(
    prompt: str,
    negative: str,
    unet: str,
    clip: str,
    vae: str,
    weight_dtype: str = "fp8_e4m3fn",
    reference_image: str | None = None,
    control_video: str | None = None,
    control_mask: str | None = None,
    width: int = 720,
    height: int = 1280,
    length: int = 81,
    steps: int = 25,
    cfg: float = 5.0,
    shift: float = 8.0,
    strength: float = 1.0,
    seed: int = 42,
    sampler: str = "uni_pc",
    scheduler: str = "simple",
    fps: int = 16,
    filename_prefix: str = "vace_shot",
) -> dict:
    if not reference_image and not control_video:
        raise ValueError("Wan VACE icin en az bir reference_image ya da control_video gerekli.")

    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": weight_dtype}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": clip, "type": "wan", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": vae}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": negative, "clip": ["2", 0]}},
    }
    cond: dict = {
        "positive": ["4", 0],
        "negative": ["5", 0],
        "vae": ["3", 0],
        "width": width,
        "height": height,
        "length": length,
        "batch_size": 1,
        "strength": float(strength),
    }
    if reference_image:
        g["7"] = {"class_type": "LoadImage", "inputs": {"image": reference_image}}
        cond["reference_image"] = ["7", 0]
    if control_video:
        g["30"] = {"class_type": "LoadVideo", "inputs": {"file": control_video}}
        g["31"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["30", 0]}}
        cond["control_video"] = ["31", 0]
    if control_mask:
        if control_mask.lower().endswith(VIDEO_EXTS):
            g["35"] = {"class_type": "LoadVideo", "inputs": {"file": control_mask}}
            g["36"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["35", 0]}}
            g["37"] = {"class_type": "ImageToMask", "inputs": {"image": ["36", 0], "channel": "red"}}
            cond["control_masks"] = ["37", 0]
        else:
            g["35"] = {"class_type": "LoadImage", "inputs": {"image": control_mask}}
            g["37"] = {"class_type": "ImageToMask", "inputs": {"image": ["35", 0], "channel": "red"}}
            cond["control_masks"] = ["37", 0]

    g.update({
        "9": {"class_type": "WanVaceToVideo", "inputs": cond},
        "10": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": float(shift)}},
        "11": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["10", 0],
                "seed": seed,
                "steps": steps,
                "cfg": cfg,
                "sampler_name": sampler,
                "scheduler": scheduler,
                "positive": ["9", 0],
                "negative": ["9", 1],
                "latent_image": ["9", 2],
                "denoise": 1.0,
            },
        },
        "12": {"class_type": "TrimVideoLatent", "inputs": {"samples": ["11", 0], "trim_amount": ["9", 3]}},
        "13": {"class_type": "VAEDecode", "inputs": {"samples": ["12", 0], "vae": ["3", 0]}},
        "14": {"class_type": "CreateVideo", "inputs": {"images": ["13", 0], "fps": fps}},
        "15": {
            "class_type": "SaveVideo",
            "inputs": {"video": ["14", 0], "filename_prefix": filename_prefix, "format": "auto", "codec": "auto"},
        },
    })
    return g
