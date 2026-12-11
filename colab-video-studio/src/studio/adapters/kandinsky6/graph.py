"""Kandinsky 6.0 Pro / Lite + VSR 2.0 ComfyUI API grafigi — deterministik uretici.

Resmi `kandinskylab/kandinsky-6/comfyui` (+ INT8 ConvRot `T8mars/Comfyui-Kandinsky-T8`)
ve `kandinskylab/kandinsky-video-sr/comfyui` (`kandinsky6-sr`) dugum sozlesmelerine %100 uyumludur:
  - T2VA (`first_frame=None`): Kandinsky6EmptyLatent -> Kandinsky6Sampler -> VAEDecode + Kandinsky6AudioVAEDecode
  - I2VA (`first_frame=...`):  LoadImage -> ImageScale -> VAEEncode -> Kandinsky6ImageToVideoAudio
                               -> Kandinsky6Sampler -> Kandinsky6RemoveReferenceLatent -> VAEDecode + AudioDecode
  - Opsiyonel Qwen3.5-9B Beautifier: CLIPLoader(qwen_image) -> Kandinsky6BeautifyPrompt -> Kandinsky6TextEncode
  - Opsiyonel MagCache (yalniz non-distilled Pro): UNETLoader -> Kandinsky6MagCache -> Kandinsky6Sampler
  - Opsiyonel VSR 2.0 (2-adim Full-HD 1080p): UNETLoader + Kandinsky6SRVAELoader + Kandinsky6LatentUpscalerLoader
                                              -> Kandinsky6VSRUpscale -> CreateVideo -> SaveVideo
"""
from __future__ import annotations

from pathlib import PurePosixPath


def build_graph(
    video_caption: str,
    weights: dict,
    unet_name: str,
    audio_caption: str = "",
    negative_prompt: str = "",
    first_frame: str | None = None,
    width: int = 480,
    height: int = 864,
    length: int = 121,
    fps: int = 24,
    steps: int = 10,
    cfg: float = 1.0,
    seed: int = 42,
    sampler: str = "euler",
    scheduler: str = "simple",
    audio_scale: float = 0.417,
    filename_prefix: str = "k6_shot",
    use_magcache: bool = False,
    use_beautifier: bool = False,
    use_vsr: bool = False,
    vsr_scale: str = "2.25x",
    vsr_steps: int = 5,
    vsr_use_nabla: bool = False,
) -> dict:
    """ComfyUI /prompt icin API grafigi (node_id -> {class_type, inputs})."""
    w = weights
    if vsr_scale not in ("2x", "2.25x", "4x"):
        raise ValueError(f"gecersiz vsr_scale={vsr_scale!r} ('2x', '2.25x' veya '4x' olmali)")
    bigvgan_dir = str(PurePosixPath(w["bigvgan_generator"]).parent) or "bigvgan_vocoder"

    g: dict[str, dict] = {
        "1": {
            "class_type": "UNETLoader",
            "inputs": {"unet_name": unet_name, "weight_dtype": "default"},
        },
        "2": {
            "class_type": "DualCLIPLoader",
            "inputs": {
                "clip_name1": w["qwen25"],
                "clip_name2": w["clip_l"],
                "type": "kandinsky5",
                "device": "default",
            },
        },
        "3": {
            "class_type": "VAELoader",
            "inputs": {"vae_name": w["video_vae"]},
        },
        "4": {
            "class_type": "Kandinsky6AudioVAELoader",
            "inputs": {
                "tod_vae": w["audio_vae"],
                "bigvgan_dir": bigvgan_dir,
                "mode": "44k",
                "scaling_factor": float(audio_scale),
            },
        },
        "7": {
            "class_type": "Kandinsky6EmptyLatent",
            "inputs": {
                "width": int(width),
                "height": int(height),
                "length": int(length),
                "fps": float(fps),
                "batch_size": 1,
            },
        },
    }

    active_model: list = ["1", 0]
    if use_magcache:
        g["24"] = {
            "class_type": "Kandinsky6MagCache",
            "inputs": {
                "model": ["1", 0],
                "steps": int(steps),
                "threshold": 0.02,
                "max_skip_steps": 4,
                "retention_ratio": 0.1,
            },
        }
        active_model = ["24", 0]

    if first_frame:
        g["8"] = {
            "class_type": "LoadImage",
            "inputs": {"image": first_frame},
        }

    # Prompt kodlama (istege bagli Qwen3.5-9B Beautifier ile)
    if use_beautifier:
        g["26"] = {
            "class_type": "CLIPLoader",
            "inputs": {
                "clip_name": w["beautifier_clip"],
                "type": "qwen_image",
                "device": "default",
            },
        }
        b_inputs: dict = {
            "clip": ["26", 0],
            "video_caption": video_caption,
            "audio_caption": audio_caption,
            "enabled": True,
            "seed": int(seed),
            "max_tokens": 1500,
            "temperature": 0.3,
            "repetition_penalty": 1.1,
        }
        if first_frame:
            b_inputs["image"] = ["8", 0]
        g["27"] = {"class_type": "Kandinsky6BeautifyPrompt", "inputs": b_inputs}
        pos_video_in = ["27", 0]
        pos_audio_in = ["27", 1]
    else:
        pos_video_in = video_caption
        pos_audio_in = audio_caption

    g["5"] = {
        "class_type": "Kandinsky6TextEncode",
        "inputs": {
            "clip": ["2", 0],
            "video_caption": pos_video_in,
            "audio_caption": pos_audio_in,
        },
    }
    g["6"] = {
        "class_type": "Kandinsky6TextEncode",
        "inputs": {
            "clip": ["2", 0],
            "video_caption": negative_prompt,
            "audio_caption": "",
        },
    }

    if first_frame:
        g["9"] = {
            "class_type": "ImageScale",
            "inputs": {
                "image": ["8", 0],
                "upscale_method": "bilinear",
                "width": int(width),
                "height": int(height),
                "crop": "center",
            },
        }
        g["10"] = {
            "class_type": "VAEEncode",
            "inputs": {"pixels": ["9", 0], "vae": ["3", 0]},
        }
        g["11"] = {
            "class_type": "Kandinsky6ImageToVideoAudio",
            "inputs": {
                "positive": ["5", 0],
                "negative": ["6", 0],
                "empty_latent": ["7", 0],
                "reference_latent": ["10", 0],
            },
        }
        pos_cond = ["11", 0]
        neg_cond = ["11", 1]
        sampler_latent = ["11", 2]
    else:
        pos_cond = ["5", 0]
        neg_cond = ["6", 0]
        sampler_latent = ["7", 0]

    g["12"] = {
        "class_type": "Kandinsky6Sampler",
        "inputs": {
            "model": active_model,
            "seed": int(seed),
            "steps": int(steps),
            "cfg": float(cfg),
            "sampler_name": sampler,
            "scheduler": scheduler,
            "positive": pos_cond,
            "negative": neg_cond,
            "latent_image": sampler_latent,
            "denoise": 1.0,
        },
    }

    if first_frame:
        g["13"] = {
            "class_type": "Kandinsky6RemoveReferenceLatent",
            "inputs": {"joint_latent": ["12", 0]},
        }
        decoded_latent = ["13", 0]
    else:
        decoded_latent = ["12", 0]

    g["14"] = {
        "class_type": "VAEDecode",
        "inputs": {"samples": decoded_latent, "vae": ["3", 0]},
    }
    g["15"] = {
        "class_type": "Kandinsky6AudioVAEDecode",
        "inputs": {"audio_vae": ["4", 0], "joint_latent": decoded_latent},
    }

    if use_vsr:
        g["16"] = {
            "class_type": "UNETLoader",
            "inputs": {"unet_name": w["vsr_dit"], "weight_dtype": "default"},
        }
        g["20"] = {
            "class_type": "Kandinsky6SRVAELoader",
            "inputs": {"kvae_checkpoint": w["vsr_vae"]},
        }
        g["21"] = {
            "class_type": "Kandinsky6LatentUpscalerLoader",
            "inputs": {
                "latent_upscaler_checkpoint": w["vsr_latent_upscaler"],
                "target_scale": "4x" if vsr_scale == "4x" else "2x",
            },
        }
        g["17"] = {
            "class_type": "Kandinsky6VSRUpscale",
            "inputs": {
                "sr_model": ["16", 0],
                "sr_vae": ["20", 0],
                "images": ["14", 0],
                "seed": int(seed),
                "steps": int(vsr_steps),
                "tiles_batch_size": 1,
                "scale": vsr_scale,
                "overlap": 0.2,
                "frame_rate": ["7", 1],
                "target_resolution": "none",
                "latent_upscaler": ["21", 0],
                "audio": ["15", 0],
                "use_nabla": bool(vsr_use_nabla),
            },
        }
        final_images = ["17", 0]
        final_fps = ["17", 1]
        final_audio = ["17", 2]
    else:
        final_images = ["14", 0]
        final_fps = float(fps)
        final_audio = ["15", 0]

    g["18"] = {
        "class_type": "CreateVideo",
        "inputs": {
            "images": final_images,
            "audio": final_audio,
            "fps": final_fps,
        },
    }
    g["19"] = {
        "class_type": "SaveVideo",
        "inputs": {
            "video": ["18", 0],
            "filename_prefix": filename_prefix,
            "format": "mp4",
            "codec": "h264",
        },
    }
    return g
