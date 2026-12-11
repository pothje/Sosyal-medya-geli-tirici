"""Wan 2.2 14B ComfyUI API grafigi: i2v, ilk+son kare ve kontrol videosu.

Kaynak: ComfyUI resmi sablonlari `video_wan2_2_14B_i2v.json`, `video_wan2_2_14B_flf2v.json`,
`video_wan2_2_14B_fun_control.json` (Comfy-Org/workflow_templates) ve `comfy_extras/nodes_wan.py`,
`nodes_video.py` node imzalari, 2026-11-16.

Yapi: yuksek-gurultu modeli ilk `split_step` adimi, dusuk-gurultu modeli kalanini orneklemler
(iki KSamplerAdvanced). `lora=True` iken lightx2v 4-adim LoRA'lari iki modele de eklenir.
Girdi gorselleri ve kontrol videosu node icinde width x height'a (ortadan kirparak) olceklenir;
kontrol videosunun ilk `length` karesi kullanilir.

Kosullandirma (node "9"):
  first_frame                -> WanImageToVideo
  first_frame + last_frame   -> WanFirstLastFrameToVideo
  control_video [+ ref_image] -> Wan22FunControlToVideo  (Fun Control model cifti gerekir)
"""
from __future__ import annotations


def build_graph(
    prompt: str,
    negative: str,
    unet_high: str,
    unet_low: str,
    clip: str,
    vae: str,
    first_frame: str | None = None,
    last_frame: str | None = None,
    control_video: str | None = None,
    ref_image: str | None = None,
    width: int = 720,
    height: int = 1280,
    length: int = 81,
    steps: int = 20,
    cfg: float = 3.5,
    split_step: int = 10,
    shift: float = 5.0,
    seed: int = 42,
    sampler: str = "euler",
    scheduler: str = "simple",
    lora_high: str | None = None,
    lora_low: str | None = None,
    camera_lora: str | None = None,
    camera_lora_strength: float = 0.85,
    nag: float = 0.0,
    nag_alpha: float = 0.5,
    nag_tau: float = 1.5,
    fps: int = 16,
    filename_prefix: str = "wan_shot",
) -> dict:
    if control_video and (first_frame or last_frame):
        raise ValueError("control_video, first_frame/last_frame ile birlikte kullanilamaz.")
    if not control_video and not first_frame:
        raise ValueError("first_frame (i2v / flf2v) ya da control_video gerekli.")
    if not 0 < split_step < steps:
        raise ValueError(f"split_step={split_step}: 0 ile steps={steps} arasinda olmali")
    if bool(lora_high) != bool(lora_low):
        raise ValueError("lora_high ve lora_low birlikte verilmeli.")
    high, low = ["1", 0], ["2", 0]

    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": unet_high, "weight_dtype": "default"}},
        "2": {"class_type": "UNETLoader", "inputs": {"unet_name": unet_low, "weight_dtype": "default"}},
        "3": {"class_type": "CLIPLoader", "inputs": {"clip_name": clip, "type": "wan", "device": "default"}},
        "4": {"class_type": "VAELoader", "inputs": {"vae_name": vae}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["3", 0]}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": negative, "clip": ["3", 0]}},
    }
    cond = {
        "positive": ["5", 0], "negative": ["6", 0], "vae": ["4", 0],
        "width": width, "height": height, "length": length, "batch_size": 1,
    }
    if control_video:
        g["30"] = {"class_type": "LoadVideo", "inputs": {"file": control_video}}
        g["31"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["30", 0]}}
        cond["control_video"] = ["31", 0]
        if ref_image:
            g["7"] = {"class_type": "LoadImage", "inputs": {"image": ref_image}}
            cond["ref_image"] = ["7", 0]
        g["9"] = {"class_type": "Wan22FunControlToVideo", "inputs": cond}
    else:
        g["7"] = {"class_type": "LoadImage", "inputs": {"image": first_frame}}
        cond["start_image"] = ["7", 0]
        if last_frame:
            g["8"] = {"class_type": "LoadImage", "inputs": {"image": last_frame}}
            cond["end_image"] = ["8", 0]
            g["9"] = {"class_type": "WanFirstLastFrameToVideo", "inputs": cond}
        else:
            g["9"] = {"class_type": "WanImageToVideo", "inputs": cond}

    if lora_high:
        g["20"] = {"class_type": "LoraLoaderModelOnly",
                   "inputs": {"model": high, "lora_name": lora_high, "strength_model": 1.0}}
        g["21"] = {"class_type": "LoraLoaderModelOnly",
                   "inputs": {"model": low, "lora_name": lora_low, "strength_model": 1.0}}
        high, low = ["20", 0], ["21", 0]

    if camera_lora:
        g["24"] = {"class_type": "LoraLoaderModelOnly",
                   "inputs": {"model": high, "lora_name": camera_lora, "strength_model": float(camera_lora_strength)}}
        g["25"] = {"class_type": "LoraLoaderModelOnly",
                   "inputs": {"model": low, "lora_name": camera_lora, "strength_model": float(camera_lora_strength)}}
        high, low = ["24", 0], ["25", 0]

    if nag and nag > 0:
        # ComfyUI cekirdek comfy_extras/nodes_nag.py (NAGuidance): cfg=1 hizli ayarda negatif istemi calistirir.
        g["22"] = {"class_type": "NAGuidance",
                   "inputs": {"model": high, "scale": float(nag), "alpha": float(nag_alpha), "tau": float(nag_tau)}}
        g["23"] = {"class_type": "NAGuidance",
                   "inputs": {"model": low, "scale": float(nag), "alpha": float(nag_alpha), "tau": float(nag_tau)}}
        high, low = ["22", 0], ["23", 0]

    common = {"steps": steps, "cfg": cfg, "sampler_name": sampler, "scheduler": scheduler,
              "positive": ["9", 0], "negative": ["9", 1]}
    g.update({
        "10": {"class_type": "ModelSamplingSD3", "inputs": {"model": high, "shift": shift}},
        "11": {"class_type": "ModelSamplingSD3", "inputs": {"model": low, "shift": shift}},
        "12": {"class_type": "KSamplerAdvanced",
               "inputs": {**common, "model": ["10", 0], "add_noise": "enable", "noise_seed": seed,
                          "latent_image": ["9", 2], "start_at_step": 0, "end_at_step": split_step,
                          "return_with_leftover_noise": "enable"}},
        "13": {"class_type": "KSamplerAdvanced",
               "inputs": {**common, "model": ["11", 0], "add_noise": "disable", "noise_seed": 0,
                          "latent_image": ["12", 0], "start_at_step": split_step, "end_at_step": 10000,
                          "return_with_leftover_noise": "disable"}},
        "14": {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["4", 0]}},
        "15": {"class_type": "CreateVideo", "inputs": {"images": ["14", 0], "fps": fps}},
        "16": {"class_type": "SaveVideo",
               "inputs": {"video": ["15", 0], "filename_prefix": filename_prefix,
                          "format": "auto", "codec": "auto"}},
    })
    return g
