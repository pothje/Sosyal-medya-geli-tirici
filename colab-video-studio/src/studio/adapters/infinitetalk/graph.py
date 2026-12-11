"""InfiniteTalk (MeiGen-AI + Kijai/ComfyUI-WanVideoWrapper) ComfyUI API grafigi.

Tek bir portre/UGC sunucu fotoğrafı (`first_frame`) + ses kaydından (`audio_file`) doğal mimikli,
baş hareketli ve dudak senkronlu (30 saniyeye kadar kesintisiz) konuşan avatar videosu üretir.
"""
from __future__ import annotations


def build_graph(
    prompt: str,
    negative: str,
    weights: dict,
    *,
    first_frame: str,
    audio_file: str,
    width: int = 512,
    height: int = 896,
    length: int = 81,
    steps: int = 6,
    cfg: float = 1.0,
    shift: float = 5.0,
    seed: int = 42,
    fps: int = 16,
    use_lora: bool = True,
    filename_prefix: str = "ugc_avatar",
) -> dict:
    if not first_frame:
        raise ValueError("InfiniteTalk için ilk kare sunucu/avatar fotoğrafı (first) gerekli.")
    if not audio_file:
        raise ValueError("InfiniteTalk için seslendirme dosyası (audio) gerekli.")

    w = weights
    g: dict = {
        "1": {
            "class_type": "MultiTalkModelLoader",
            "inputs": {"model": w["multitalk"]},
        },
        "2": {
            "class_type": "WanVideoModelLoader",
            "inputs": {
                "model": w["unet"],
                "base_precision": "bf16",
                "quantization": "fp8_e4m3fn",
                "load_device": "offload_device",
                "attention_mode": "sdpa",
                "multitalk_model": ["1", 0],
            },
        },
        "3": {
            "class_type": "WanVideoVAELoader",
            "inputs": {"model_name": w["vae"], "precision": "bf16"},
        },
        "4": {
            "class_type": "LoadWanVideoT5TextEncoder",
            "inputs": {"model_name": w["clip"], "precision": "bf16", "load_device": "offload_device", "quantization": "disabled"},
        },
        "5": {
            "class_type": "CLIPVisionLoader",
            "inputs": {"clip_name": w["clip_vision"]},
        },
        "6": {
            "class_type": "DownloadAndLoadWav2VecModel",
            "inputs": {"model": "TencentGameMate/chinese-wav2vec2-base", "base_precision": "fp16", "load_device": "main_device"},
        },
        "7": {"class_type": "LoadImage", "inputs": {"image": first_frame}},
        "8": {"class_type": "LoadAudio", "inputs": {"audio": audio_file}},
        "9": {
            "class_type": "ImageResizeKJv2",
            "inputs": {"image": ["7", 0], "width": int(width), "height": int(height), "upscale_method": "lanczos", "keep_proportion": "crop", "divisible_by": 16},
        },
        "10": {
            "class_type": "MultiTalkWav2VecEmbeds",
            "inputs": {
                "wav2vec_model": ["6", 0],
                "audio_1": ["8", 0],
                "normalize_loudness": True,
                "num_frames": int(length),
                "fps": float(fps),
                "audio_scale": 1.0,
                "audio_cfg_scale": 1.0,
                "multi_audio_type": "para",
            },
        },
        "11": {
            "class_type": "WanVideoClipVisionEncode",
            "inputs": {"clip_vision": ["5", 0], "image_1": ["9", 0], "strength_1": 1.0, "crop": "center", "combine_embeds": "average", "force_offload": True},
        },
        "12": {
            "class_type": "WanVideoImageToVideoMultiTalk",
            "inputs": {
                "vae": ["3", 0],
                "start_image": ["9", 0],
                "clip_embeds": ["11", 0],
                "width": int(width),
                "height": int(height),
                "frame_window_size": 81,
                "motion_frame": 9,
                "force_offload": True,
                "colormatch": "mkl",
                "mode": "infinitetalk",
            },
        },
        "13": {
            "class_type": "WanVideoTextEncode",
            "inputs": {"t5": ["4", 0], "positive_prompt": prompt, "negative_prompt": negative, "force_offload": True},
        },
    }

    model_ref: list = ["2", 0]
    if use_lora and w.get("lora"):
        g["14"] = {
            "class_type": "WanVideoLoraSelect",
            "inputs": {"lora": w["lora"], "strength": 1.0, "low_mem_load": False},
        }
        g["15"] = {
            "class_type": "WanVideoSetLoRAs",
            "inputs": {"model": model_ref, "lora": ["14", 0]},
        }
        model_ref = ["15", 0]

    g.update({
        "16": {
            "class_type": "WanVideoSampler",
            "inputs": {
                "model": model_ref,
                "image_embeds": ["12", 0],
                "text_embeds": ["13", 0],
                "multitalk_embeds": ["10", 0],
                "steps": int(steps),
                "cfg": float(cfg),
                "shift": float(shift),
                "seed": int(seed),
                "force_offload": True,
                "scheduler": "dpm++_sde",
                "riflex_freq_index": 0,
            },
        },
        "17": {
            "class_type": "WanVideoDecode",
            "inputs": {"vae": ["3", 0], "samples": ["16", 0], "enable_vae_tiling": True, "tile_x": 272, "tile_y": 272, "tile_stride_x": 144, "tile_stride_y": 128},
        },
        "18": {
            "class_type": "CreateVideo",
            "inputs": {"images": ["17", 0], "fps": int(fps), "audio": ["8", 0]},
        },
        "19": {
            "class_type": "SaveVideo",
            "inputs": {"video": ["18", 0], "filename_prefix": filename_prefix, "format": "auto", "codec": "auto"},
        },
    })
    return g
