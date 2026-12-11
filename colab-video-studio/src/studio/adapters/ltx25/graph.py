"""LTX-2.5 (damitilmis 22B) ComfyUI API grafigi: ilk kare, ilk+son kare, kontrol (IC-LoRA) ve Asset Sheet -> Video.

Kaynak: ComfyUI resmi sablonlari (`video_ltx2_5_i2v.json`, `video_ltx2_5_flf2v.json`),
`MVOlekhno/previz2shot` (`workflows/ltx25_l2r_twostage_kf_api.json` — Stage-2 IC-LoRA + coklu keyframe),
`neuregex/freefield` (7 IC-LoRA kalibrasyonlari) ve `AInVFX/ainvfx-paintaplate` (`128/32` VAEDecodeTiled + `LTX-Ripple`).

Kritik yukseltmeler:
  - `two_stage=True` kontrol modunda Stage 2'de IC-LoRA (`["50", 0]`) ve graybox kılavuz videosu korunur!
  - `two_stage=True` flf2v modunda Stage 2'de `camera_lora` (`base_model`) korunur!
  - `VAEDecodeTiled` varsayilani `temporal_size=128, temporal_overlap=32` (0.32 -> 0.07 stop flicker).
  - Coklu anahtar kare (`keyframes: [{"frame_idx": 64, "image": "kf64.png"}, ...]`).
  - Parametrik IC-LoRA gucleri (`0.7` Union-Control, `1.0` Layout/Ingredients, `1.35` Ripple) + FLF2V `end_guide_strength`.
  - `ingredients_sheet` (`mode="ref"`, `ic_ingredients`): tek Asset Sheet tum karelere kilavuz olur, 0. kare yapilmaz!
"""
from __future__ import annotations

STAGE1_SIGMAS = "1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0"
# Lightricks/ComfyUI-LTXVideo example_workflows/2.5/README (2026-11-18): "I2V stage-2 distilled sigmas should be
# 0.909375, 0.725, 0.421875, 0.0 (not 0.85, ...)". Cekirdek sablondaki 0.85 eski deger.
STAGE2_SIGMAS = "0.909375, 0.725, 0.421875, 0.0"
IMG_COMPRESSION = 18
GUIDE_STRENGTH = 0.7
STAGE2_SEED = 42            # sablonda sabit
CONTROL_STRENGTH = 1.0      # IC-LoRA kilavuzu (varsayilan 1.0; modele gore parametrik)
STAGE3_SIGMAS = "0.975, 0.909375, 0.725, 0.421875, 0.0"     # zamansal buyutme sonrasi toparlama (DFR sablonu)
STAGE3_SEED = 1042          # sablonda sabit

# Kalibre edilmis IC-LoRA varsayilan gucleri (`freefield` & `paintaplate` H100/L40S olcumleri)
IC_LORA_DEFAULT_STRENGTHS: dict[str, float] = {
    "ic_layout": 1.0,
    "ic_ingredients": 1.0,
    "ic_ripple": 1.35,
    "ic_union_control": 0.7,
    "ic_in_outpaint": 1.0,
    "ic_clean_plate": 1.0,
    "ic_day_to_night": 1.0,
    "ic_sdr_to_hdr": 1.0,
}


def _chain_keyframes(
    g: dict,
    *,
    prefix: str,
    keyframes: list[dict],
    pos_link: list,
    neg_link: list,
    lat_link: list,
    width: int,
    height: int,
    default_strength: float = 1.0,
    iclora_params_link: list | None = None,
) -> tuple[list, list, list]:
    """Ara anahtar kareleri (`frame_idx`: 64, 112, -1 vb.) `LTXVAddGuide` zinciriyle baglar."""
    cur_pos, cur_neg, cur_lat = pos_link, neg_link, lat_link
    for idx, kf in enumerate(keyframes or []):
        img_name = kf.get("image")
        if not img_name:
            continue
        fidx = int(kf.get("frame_idx", 0))
        strength = float(kf.get("strength", default_strength))
        ld_id = f"{prefix}_kf_ld_{idx}"
        sc_id = f"{prefix}_kf_sc_{idx}"
        pp_id = f"{prefix}_kf_pp_{idx}"
        gd_id = f"{prefix}_kf_gd_{idx}"
        g[ld_id] = {"class_type": "LoadImage", "inputs": {"image": img_name}}
        g[sc_id] = {
            "class_type": "ImageScale",
            "inputs": {"image": [ld_id, 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "center"},
        }
        g[pp_id] = {"class_type": "LTXVPreprocess", "inputs": {"image": [sc_id, 0], "img_compression": IMG_COMPRESSION}}
        gd_inputs: dict = {
            "positive": cur_pos,
            "negative": cur_neg,
            "vae": ["3", 0],
            "latent": cur_lat,
            "image": [pp_id, 0],
            "frame_idx": fidx,
            "strength": strength,
        }
        if iclora_params_link is not None:
            gd_inputs["iclora_parameters"] = iclora_params_link
        g[gd_id] = {"class_type": "LTXVAddGuide", "inputs": gd_inputs}
        cur_pos, cur_neg, cur_lat = [gd_id, 0], [gd_id, 1], [gd_id, 2]
    return cur_pos, cur_neg, cur_lat


def build_graph(
    prompt: str,
    negative: str,
    weights: dict,
    first_frame: str | None = None,
    last_frame: str | None = None,
    width: int = 1280,
    height: int = 704,
    length: int = 121,
    seed: int = 42,
    fps: int = 24,
    filename_prefix: str = "ltx_shot",
    control_video: str | None = None,
    control_lora: str | None = None,
    control_lora_strength: float = 1.0,
    control_guide_strength: float = CONTROL_STRENGTH,
    end_guide_strength: float = GUIDE_STRENGTH,
    keyframes: list[dict] | None = None,
    ingredients_sheet: str | None = None,
    camera_lora: str | None = None,
    camera_lora_strength: float = 0.85,
    smooth: bool = False,
    two_stage: bool = False,
) -> dict:
    """weights: {'unet', 'clip', 'video_vae', 'audio_vae', 'upscaler', ...} dosya adlari.

    - `control_video`: IC-LoRA yolu (Layout-To-Render, Ripple, Union-Control, In-Outpaint, Clean-Plate, Day-To-Night, SDR-To-HDR).
    - `ingredients_sheet`: `ic_ingredients` Asset Sheet -> Sesli Video yolu (sheet 0. kare yapilmaz, kilavuz olarak verilir).
    - `two_stage=True`: flf2v, control ve ingredients modlarinda yari cozunurluk + 2x gizil buyutucu + Stage-2 IC-LoRA & kilavuz korumasi!
    """
    if smooth and (control_video or last_frame or ingredients_sheet):
        raise ValueError("zamansal buyutucu yalniz ilk kareden (i2v) uretimde kullanilir.")
    if smooth and not weights.get("temporal_upscaler"):
        raise ValueError("smooth icin weights['temporal_upscaler'] gerekli.")
    if two_stage and (control_video or last_frame or ingredients_sheet) and not weights.get("upscaler"):
        raise ValueError("two_stage icin weights['upscaler'] gerekli.")
    if control_video:
        if not control_lora:
            raise ValueError("control_video icin control_lora (IC-LoRA dosya adi) gerekli.")
        if last_frame:
            raise ValueError("kontrol modunda last_frame kullanilmaz.")
    elif ingredients_sheet:
        if not control_lora:
            raise ValueError("ingredients_sheet icin control_lora (ic_ingredients) gerekli.")
    elif not first_frame:
        raise ValueError("first_frame gerekli (i2v / flf2v).")
    if (length - 1) % 8:
        raise ValueError(f"length={length}: 8n+1 olmali")

    w = weights
    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": w["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": w["clip"], "type": "ltxv", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": w["video_vae"]}},
        "4": {"class_type": "VAELoader", "inputs": {"vae_name": w["audio_vae"]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": negative, "clip": ["2", 0]}},
        "7": {"class_type": "LTXVConditioning",
              "inputs": {"positive": ["5", 0], "negative": ["6", 0], "frame_rate": fps}},
        "12": {"class_type": "LTXVEmptyLatentAudio",
               "inputs": {"audio_vae": ["4", 0], "frames_number": length, "frame_rate": fps, "batch_size": 1}},
        "15": {"class_type": "ManualSigmas", "inputs": {"sigmas": STAGE1_SIGMAS}},
        "16": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
    }
    if first_frame:
        g["8"] = {"class_type": "LoadImage", "inputs": {"image": first_frame}}
    base_model = ["1", 0]
    if camera_lora:
        g["50c"] = {"class_type": "LoraLoaderModelOnly",
                    "inputs": {"model": base_model, "lora_name": camera_lora, "strength_model": float(camera_lora_strength)}}
        base_model = ["50c", 0]
    # PaintAPlate & previz2shot kanitli anti-flicker dilimleme: 64/16 -> 128/32 (0.32 -> 0.07 stop!)
    tail = {"tile_size": 512, "overlap": 64, "temporal_size": 128, "temporal_overlap": 32}

    if control_video:
        if two_stage and (width % 64 or height % 64):
            raise ValueError("control (two_stage): width ve height 64'un kati olmali")
        if width % 32 or height % 32:
            raise ValueError("control: width ve height 32'nin kati olmali")
        s1w, s1h = (width // 2, height // 2) if two_stage else (width, height)
        g.update({
            "50": {"class_type": "LoraLoaderModelOnly",
                   "inputs": {"model": base_model, "lora_name": control_lora, "strength_model": float(control_lora_strength)}},
            "51": {"class_type": "GetICLoRAParameters", "inputs": {"iclora_model": ["50", 0]}},
            "52": {"class_type": "LoadVideo", "inputs": {"file": control_video}},
            "53": {"class_type": "GetVideoComponents", "inputs": {"video": ["52", 0]}},
            "10": {"class_type": "EmptyLTXVLatentVideo",
                   "inputs": {"width": s1w, "height": s1h, "length": length, "batch_size": 1}},
        })
        latent = ["10", 0]
        if first_frame:
            g["9"] = {"class_type": "LTXVPreprocess", "inputs": {"image": ["8", 0], "img_compression": IMG_COMPRESSION}}
            g["11"] = {"class_type": "LTXVImgToVideoInplace",
                       "inputs": {"vae": ["3", 0], "image": ["9", 0], "latent": ["10", 0],
                                  "strength": GUIDE_STRENGTH, "bypass": False}}
            latent = ["11", 0]
        g["54"] = {
            "class_type": "LTXVAddGuide",
            "inputs": {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "latent": latent,
                       "image": ["53", 0], "frame_idx": 0, "strength": float(control_guide_strength),
                       "iclora_parameters": ["51", 0]},
        }
        s1_pos, s1_neg, s1_lat = _chain_keyframes(
            g, prefix="s1", keyframes=keyframes or [],
            pos_link=["54", 0], neg_link=["54", 1], lat_link=["54", 2],
            width=s1w, height=s1h, default_strength=float(control_guide_strength),
            iclora_params_link=["51", 0],
        )
        g.update({
            "13": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": s1_lat, "audio_latent": ["12", 0]}},
            "14": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler_ancestral"}},
            "17": {"class_type": "LTXVDualCFGGuider",
                   "inputs": {"model": ["50", 0], "positive": s1_pos, "negative": s1_neg,
                              "video_cfg": 1.0, "audio_cfg": 1.0}},
            "18": {"class_type": "SamplerCustomAdvanced",
                   "inputs": {"noise": ["16", 0], "guider": ["17", 0], "sampler": ["14", 0],
                              "sigmas": ["15", 0], "latent_image": ["13", 0]}},
        })
        if two_stage:
            # Stage 2 (`previz2shot` resmi Lightricks 2-asama akisi): IC-LoRA (`["50", 0]`), graybox videosu
            # ve tum ara anahtar kareler tam cozunurlukte YENIDEN baglanir -> sifir doku/geometri kaymasi!
            g.update({
                "19": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["18", 0]}},
                "46": {"class_type": "LTXVCropGuides",
                       "inputs": {"positive": s1_pos, "negative": s1_neg, "latent": ["19", 0]}},
                "20": {"class_type": "LatentUpscaleModelLoader", "inputs": {"model_name": w["upscaler"]}},
                "21": {"class_type": "LTXVLatentUpsampler",
                       "inputs": {"samples": ["46", 2], "upscale_model": ["20", 0], "vae": ["3", 0]}},
            })
            s2_lat = ["21", 0]
            if first_frame:
                g["22"] = {"class_type": "LTXVImgToVideoInplace",
                           "inputs": {"vae": ["3", 0], "image": ["9", 0], "latent": ["21", 0],
                                      "strength": 1.0, "bypass": False}}
                s2_lat = ["22", 0]
            g["54_s2"] = {
                "class_type": "LTXVAddGuide",
                "inputs": {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "latent": s2_lat,
                           "image": ["53", 0], "frame_idx": 0, "strength": float(control_guide_strength),
                           "iclora_parameters": ["51", 0]},
            }
            s2_pos, s2_neg, s2_guided_lat = _chain_keyframes(
                g, prefix="s2", keyframes=keyframes or [],
                pos_link=["54_s2", 0], neg_link=["54_s2", 1], lat_link=["54_s2", 2],
                width=width, height=height, default_strength=1.0,
                iclora_params_link=["51", 0],
            )
            g.update({
                "23": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": s2_guided_lat, "audio_latent": ["19", 1]}},
                "24": {"class_type": "ManualSigmas", "inputs": {"sigmas": STAGE2_SIGMAS}},
                "25": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
                "55": {"class_type": "LTXVDualCFGGuider",
                       "inputs": {"model": ["50", 0], "positive": s2_pos, "negative": s2_neg,
                                  "video_cfg": 1.0, "audio_cfg": 1.0}},
                "26": {"class_type": "SamplerCustomAdvanced",
                       "inputs": {"noise": ["25", 0], "guider": ["55", 0], "sampler": ["14", 0],
                                  "sigmas": ["24", 0], "latent_image": ["23", 0]}},
                "27": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["26", 0]}},
                "46_s2": {"class_type": "LTXVCropGuides",
                          "inputs": {"positive": s2_pos, "negative": s2_neg, "latent": ["27", 0]}},
                "28": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["46_s2", 2], "vae": ["3", 0], **tail}},
            })
        else:
            g.update({
                "27": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["18", 0]}},
                "46": {"class_type": "LTXVCropGuides",
                       "inputs": {"positive": s1_pos, "negative": s1_neg, "latent": ["27", 0]}},
                "28": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["46", 2], "vae": ["3", 0], **tail}},
            })
    elif ingredients_sheet:
        # `ic_ingredients` (Genjutsu): tek bir composite Asset Sheet `RepeatImageBatch` ile klibe kilavuz olur;
        # ilk kare olarak yerlestirilmez (bolunmus sheet klibin 0. karesinde gorunmez!).
        if width % 64 or height % 64:
            raise ValueError("ingredients: width ve height 64'un kati olmali")
        s1w, s1h = (width // 2, height // 2) if two_stage else (width, height)
        g.update({
            "50": {"class_type": "LoraLoaderModelOnly",
                   "inputs": {"model": base_model, "lora_name": control_lora, "strength_model": float(control_lora_strength)}},
            "51": {"class_type": "GetICLoRAParameters", "inputs": {"iclora_model": ["50", 0]}},
            "52i": {"class_type": "LoadImage", "inputs": {"image": ingredients_sheet}},
            "53i": {"class_type": "LTXVPreprocess", "inputs": {"image": ["52i", 0], "img_compression": IMG_COMPRESSION}},
            "53b": {"class_type": "RepeatImageBatch", "inputs": {"image": ["53i", 0], "amount": length}},
            "10": {"class_type": "EmptyLTXVLatentVideo",
                   "inputs": {"width": s1w, "height": s1h, "length": length, "batch_size": 1}},
            "54": {"class_type": "LTXVAddGuide",
                   "inputs": {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "latent": ["10", 0],
                              "image": ["53b", 0], "frame_idx": 0, "strength": float(control_guide_strength),
                              "iclora_parameters": ["51", 0]}},
            "13": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": ["54", 2], "audio_latent": ["12", 0]}},
            "14": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler_ancestral"}},
            "17": {"class_type": "LTXVDualCFGGuider",
                   "inputs": {"model": ["50", 0], "positive": ["54", 0], "negative": ["54", 1],
                              "video_cfg": 1.0, "audio_cfg": 1.0}},
            "18": {"class_type": "SamplerCustomAdvanced",
                   "inputs": {"noise": ["16", 0], "guider": ["17", 0], "sampler": ["14", 0],
                              "sigmas": ["15", 0], "latent_image": ["13", 0]}},
        })
        if two_stage:
            g.update({
                "19": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["18", 0]}},
                "46": {"class_type": "LTXVCropGuides",
                       "inputs": {"positive": ["54", 0], "negative": ["54", 1], "latent": ["19", 0]}},
                "20": {"class_type": "LatentUpscaleModelLoader", "inputs": {"model_name": w["upscaler"]}},
                "21": {"class_type": "LTXVLatentUpsampler",
                       "inputs": {"samples": ["46", 2], "upscale_model": ["20", 0], "vae": ["3", 0]}},
                "54_s2": {"class_type": "LTXVAddGuide",
                          "inputs": {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "latent": ["21", 0],
                                     "image": ["53b", 0], "frame_idx": 0, "strength": float(control_guide_strength),
                                     "iclora_parameters": ["51", 0]}},
                "23": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": ["54_s2", 2], "audio_latent": ["19", 1]}},
                "24": {"class_type": "ManualSigmas", "inputs": {"sigmas": STAGE2_SIGMAS}},
                "25": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
                "55": {"class_type": "LTXVDualCFGGuider",
                       "inputs": {"model": ["50", 0], "positive": ["54_s2", 0], "negative": ["54_s2", 1],
                                  "video_cfg": 1.0, "audio_cfg": 1.0}},
                "26": {"class_type": "SamplerCustomAdvanced",
                       "inputs": {"noise": ["25", 0], "guider": ["55", 0], "sampler": ["14", 0],
                                  "sigmas": ["24", 0], "latent_image": ["23", 0]}},
                "27": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["26", 0]}},
                "46_s2": {"class_type": "LTXVCropGuides",
                          "inputs": {"positive": ["54_s2", 0], "negative": ["54_s2", 1], "latent": ["27", 0]}},
                "28": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["46_s2", 2], "vae": ["3", 0], **tail}},
            })
        else:
            g.update({
                "27": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["18", 0]}},
                "46": {"class_type": "LTXVCropGuides",
                       "inputs": {"positive": ["54", 0], "negative": ["54", 1], "latent": ["27", 0]}},
                "28": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["46", 2], "vae": ["3", 0], **tail}},
            })
    elif last_frame:
        if two_stage and (width % 64 or height % 64):
            raise ValueError("flf2v (two_stage): width ve height 64'un kati olmali")
        if width % 32 or height % 32:
            raise ValueError("flf2v: width ve height 32'nin kati olmali")
        s1w, s1h = (width // 2, height // 2) if two_stage else (width, height)
        scale1 = {"upscale_method": "lanczos", "width": s1w, "height": s1h, "crop": "center"}
        g.update({
            "40": {"class_type": "ImageScale", "inputs": {"image": ["8", 0], **scale1}},
            "9": {"class_type": "LTXVPreprocess", "inputs": {"image": ["40", 0], "img_compression": IMG_COMPRESSION}},
            "41": {"class_type": "LoadImage", "inputs": {"image": last_frame}},
            "42": {"class_type": "ImageScale", "inputs": {"image": ["41", 0], **scale1}},
            "43": {"class_type": "LTXVPreprocess", "inputs": {"image": ["42", 0], "img_compression": IMG_COMPRESSION}},
            "10": {"class_type": "EmptyLTXVLatentVideo",
                   "inputs": {"width": s1w, "height": s1h, "length": length, "batch_size": 1}},
            "44": {"class_type": "LTXVAddGuide",
                   "inputs": {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "latent": ["10", 0],
                              "image": ["9", 0], "frame_idx": 0, "strength": GUIDE_STRENGTH}},
            "45": {"class_type": "LTXVAddGuide",
                   "inputs": {"positive": ["44", 0], "negative": ["44", 1], "vae": ["3", 0], "latent": ["44", 2],
                              "image": ["43", 0], "frame_idx": -1, "strength": float(end_guide_strength)}},
        })
        s1_pos, s1_neg, s1_lat = _chain_keyframes(
            g, prefix="s1", keyframes=keyframes or [],
            pos_link=["45", 0], neg_link=["45", 1], lat_link=["45", 2],
            width=s1w, height=s1h, default_strength=float(end_guide_strength),
        )
        g.update({
            "13": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": s1_lat, "audio_latent": ["12", 0]}},
            "14": {"class_type": "SamplerEulerAncestral", "inputs": {"eta": 0.0, "s_noise": 1.0}},
            "17": {"class_type": "LTXVDualCFGGuider",
                   "inputs": {"model": base_model, "positive": s1_pos, "negative": s1_neg,
                              "video_cfg": 1.0, "audio_cfg": 1.0}},
            "18": {"class_type": "SamplerCustomAdvanced",
                   "inputs": {"noise": ["16", 0], "guider": ["17", 0], "sampler": ["14", 0],
                              "sigmas": ["15", 0], "latent_image": ["13", 0]}},
        })
        if two_stage:
            # 2. asama: gizil uzay x2 buyutulur, tam cozunurlukte ilk+son+ara kareler ve `base_model` (camera_lora!) korunur
            scale2 = {"upscale_method": "lanczos", "width": width, "height": height, "crop": "center"}
            g.update({
                "19": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["18", 1]}},
                "46": {"class_type": "LTXVCropGuides",
                       "inputs": {"positive": s1_pos, "negative": s1_neg, "latent": ["19", 0]}},
                "20": {"class_type": "LatentUpscaleModelLoader", "inputs": {"model_name": w["upscaler"]}},
                "21": {"class_type": "LTXVLatentUpsampler",
                       "inputs": {"samples": ["46", 2], "upscale_model": ["20", 0], "vae": ["3", 0]}},
                "47": {"class_type": "ImageScale", "inputs": {"image": ["8", 0], **scale2}},
                "48": {"class_type": "LTXVPreprocess", "inputs": {"image": ["47", 0], "img_compression": IMG_COMPRESSION}},
                "49": {"class_type": "ImageScale", "inputs": {"image": ["41", 0], **scale2}},
                "56": {"class_type": "LTXVPreprocess", "inputs": {"image": ["49", 0], "img_compression": IMG_COMPRESSION}},
                "57": {"class_type": "LTXVAddGuide",
                       "inputs": {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "latent": ["21", 0],
                                  "image": ["48", 0], "frame_idx": 0, "strength": 1.0}},
                "58": {"class_type": "LTXVAddGuide",
                       "inputs": {"positive": ["57", 0], "negative": ["57", 1], "vae": ["3", 0], "latent": ["57", 2],
                                  "image": ["56", 0], "frame_idx": -1, "strength": 1.0}},
            })
            s2_pos, s2_neg, s2_lat = _chain_keyframes(
                g, prefix="s2", keyframes=keyframes or [],
                pos_link=["58", 0], neg_link=["58", 1], lat_link=["58", 2],
                width=width, height=height, default_strength=1.0,
            )
            g.update({
                "23": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": s2_lat, "audio_latent": ["19", 1]}},
                "24": {"class_type": "ManualSigmas", "inputs": {"sigmas": STAGE2_SIGMAS}},
                "25": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
                "59": {"class_type": "LTXVDualCFGGuider",
                       "inputs": {"model": base_model, "positive": s2_pos, "negative": s2_neg,
                                  "video_cfg": 1.0, "audio_cfg": 1.0}},
                "26": {"class_type": "SamplerCustomAdvanced",
                       "inputs": {"noise": ["25", 0], "guider": ["59", 0], "sampler": ["14", 0],
                                  "sigmas": ["24", 0], "latent_image": ["23", 0]}},
                "27": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["26", 1]}},
                "60b": {"class_type": "LTXVCropGuides",
                        "inputs": {"positive": s2_pos, "negative": s2_neg, "latent": ["27", 0]}},
                "28": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["60b", 2], "vae": ["3", 0], **tail}},
            })
        else:
            g.update({
                "27": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["18", 1]}},
                "46": {"class_type": "LTXVCropGuides",
                       "inputs": {"positive": s1_pos, "negative": s1_neg, "latent": ["27", 0]}},
                "28": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["46", 2], "vae": ["3", 0], **tail}},
            })
    else:
        if width % 64 or height % 64:
            raise ValueError("i2v: width ve height 64'un kati olmali (ilk asama yari cozunurlukte calisir)")
        g.update({
            "9": {"class_type": "LTXVPreprocess", "inputs": {"image": ["8", 0], "img_compression": IMG_COMPRESSION}},
            "10": {"class_type": "EmptyLTXVLatentVideo",
                   "inputs": {"width": width // 2, "height": height // 2, "length": length, "batch_size": 1}},
            "11": {"class_type": "LTXVImgToVideoInplace",
                   "inputs": {"vae": ["3", 0], "image": ["9", 0], "latent": ["10", 0],
                              "strength": GUIDE_STRENGTH, "bypass": False}},
            "13": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": ["11", 0], "audio_latent": ["12", 0]}},
            "14": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler_ancestral"}},
            "17": {"class_type": "LTXVDualCFGGuider",
                   "inputs": {"model": base_model, "positive": ["7", 0], "negative": ["7", 1],
                              "video_cfg": 1.0, "audio_cfg": 1.0}},
            "18": {"class_type": "SamplerCustomAdvanced",
                   "inputs": {"noise": ["16", 0], "guider": ["17", 0], "sampler": ["14", 0],
                              "sigmas": ["15", 0], "latent_image": ["13", 0]}},
            "19": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["18", 0]}},
            "20": {"class_type": "LatentUpscaleModelLoader", "inputs": {"model_name": w["upscaler"]}},
            "21": {"class_type": "LTXVLatentUpsampler",
                   "inputs": {"samples": ["19", 0], "upscale_model": ["20", 0], "vae": ["3", 0]}},
            "22": {"class_type": "LTXVImgToVideoInplace",
                   "inputs": {"vae": ["3", 0], "image": ["9", 0], "latent": ["21", 0], "strength": 1.0, "bypass": False}},
            "23": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": ["22", 0], "audio_latent": ["19", 1]}},
            "24": {"class_type": "ManualSigmas", "inputs": {"sigmas": STAGE2_SIGMAS}},
            "25": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
            "26": {"class_type": "SamplerCustomAdvanced",
                   "inputs": {"noise": ["25", 0], "guider": ["17", 0], "sampler": ["14", 0],
                              "sigmas": ["24", 0], "latent_image": ["23", 0]}},
            "27": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["26", 0]}},
            "28": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["27", 0], "vae": ["3", 0], **tail}},
        })
    out_fps = fps
    if smooth:
        out_fps = fps * 2
        g.update({
            "60": {"class_type": "LatentUpscaleModelLoader", "inputs": {"model_name": w["temporal_upscaler"]}},
            "61": {"class_type": "LTXVLatentUpsampler",
                   "inputs": {"samples": ["27", 0], "upscale_model": ["60", 0], "vae": ["3", 0]}},
            "62": {"class_type": "LTXVImgToVideoInplace",
                   "inputs": {"vae": ["3", 0], "image": ["9", 0], "latent": ["61", 0], "strength": 1.0, "bypass": False}},
            "63": {"class_type": "LTXVFreezeLatent", "inputs": {"latent": ["27", 1]}},
            "64": {"class_type": "LTXVConditioning",
                   "inputs": {"positive": ["7", 0], "negative": ["7", 1], "frame_rate": out_fps}},
            "65": {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": ["62", 0], "audio_latent": ["63", 0]}},
            "66": {"class_type": "ManualSigmas", "inputs": {"sigmas": STAGE3_SIGMAS}},
            "67": {"class_type": "RandomNoise", "inputs": {"noise_seed": STAGE3_SEED}},
            "68": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
            "69": {"class_type": "CFGGuider",
                   "inputs": {"model": ["1", 0], "positive": ["64", 0], "negative": ["64", 1], "cfg": 1.0}},
            "70": {"class_type": "SamplerCustomAdvanced",
                   "inputs": {"noise": ["67", 0], "guider": ["69", 0], "sampler": ["68", 0],
                              "sigmas": ["66", 0], "latent_image": ["65", 0]}},
            "71": {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["70", 0]}},
        })
        g["28"]["inputs"]["samples"] = ["71", 0]
    g.update({
        "29": {"class_type": "LTXVAudioVAEDecode", "inputs": {"samples": ["27", 1], "audio_vae": ["4", 0]}},
        "30": {"class_type": "CreateVideo", "inputs": {"images": ["28", 0], "fps": out_fps, "audio": ["29", 0]}},
        "31": {"class_type": "SaveVideo",
               "inputs": {"video": ["30", 0], "filename_prefix": filename_prefix, "format": "auto", "codec": "auto"}},
    })
    return g
