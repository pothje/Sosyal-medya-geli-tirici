"""MiniMax-H3 ComfyUI API grafigi — deterministik uretici.

Kareden videoya (fl2va) yolu minimax-h3/comfy/h3_graph.py'nin birebir tasinmis halidir: 2026-11-14'te
Colab A100-40GB'de uctan uca calisti (768x1344 + ses). Node adlari ComfyUI'nin yerel H3 node'larindan
(comfy_extras/nodes_minimax_h3.py) ve standart sampler/VAE/video node'larindan gelir.

  first_frame / last_frame          -> MiniMaxH3ImageToVideo      (fl2va modeli; I2VA / FL2VA / L2VA)
  reference=True [+ ref_image]      -> MiniMaxH3ReferenceToVideo  (ref2va modeli; prompt gorseli <Picture 1> diye anar)
  control_video (+ control_patch)   -> ustune MiniMaxH3FunControlNetApply (ref2va modeli + ControlNet Union yamasi)

Model zinciri resmi sablonlardaki siradadir (Comfy-Org/workflow_templates `video_minimax_h3_i2v`, `_r2v`,
`_fun_controlnet_union`, 2026-11-16): UNETLoader -> [LoraLoaderModelOnly, guc 1.0] -> [FunControlNetApply]
-> BasicScheduler + BasicGuider.

Turbo LoRA'lar egitildikleri sigma kaydirmasiyla calistirilir (ModelTC/Minimax-H3-Turbo `example_workflows`,
2026-11-18): LoraLoaderModelOnly -> MiniMaxH3SigmaShift(shift_video, shift_audio) -> BasicScheduler + BasicGuider.
Kaydirma LoRA'ya gore degisir (768p LoRA'lar 6/3, 544p LoRA'lar 12/3); deger manifest'teki `lora_shifts`ten gelir.

lora / reference / control verilmediginde graf dogrulanmis halle birebir aynidir. Kaydirma dugumu henuz A100'de
calistirilmadi.
"""
from __future__ import annotations


def build_graph(
    prompt: str,
    weights: dict,
    first_frame: str | None = None,
    last_frame: str | None = None,
    width: int = 768,
    height: int = 1344,
    length: int = 124,
    steps: int = 10,
    seed: int = 42,
    sampler: str = "res_multistep",
    scheduler: str = "simple",
    fps: int = 24,
    filename_prefix: str = "h3_shot",
    lora: str | None = None,
    lora_strength: float = 1.0,
    lora_shift: tuple | list | None = None,
    reference: bool = False,
    ref_image: str | None = None,
    ref_images: list[str] | None = None,
    ref_videos: list[str] | None = None,
    ref_audios: list[str] | None = None,
    ref_image_size: str = "match",
    control_video: str | None = None,
    control_patch: str | None = None,
    control_strength: float = 1.0,
    latent_upscaler: str | None = None,
    upscale_steps: int = 4,
    upscale_denoise: float = 0.45,
    extra_loras: list[tuple[str, float]] | None = None,
    regenerate_lora: str | None = None,
    regenerate_strength: float = 0.85,
    audio_lock_file: str | None = None,
    anyflow2_mode: str | None = None,
) -> dict:
    """ComfyUI /prompt icin API grafigi (node_id -> {class_type, inputs}).

    Dosya adlari ComfyUI/input/ altindadir. weights: {'unet', 'clip', 'video_vae', 'audio_vae'};
    reference=True iken 'unet' ref2va modeli olmalidir. Coklu referanslar Autogrow alanlariyla
    baglanir: ref_images.ref_image_0..8 (<Picture 1..9>), ref_videos.ref_video_0..2 (<Video 1..3>),
    ref_audios.ref_audio_0..2 (<Audio 1..3>).
    """
    all_ref_imgs: list[str] = []
    for img in ([ref_image] if ref_image else []) + list(ref_images or []):
        if img and img not in all_ref_imgs:
            all_ref_imgs.append(img)
    all_ref_vids = [v for v in (ref_videos or []) if v]
    all_ref_auds = [a for a in (ref_audios or []) if a]

    if control_video:
        reference = True
        if not control_patch:
            raise ValueError("control_video icin control_patch (ControlNet Union dosyasi) gerekli.")
    if reference and (first_frame or last_frame):
        raise ValueError("referans/kontrol yolu first_frame/last_frame ile birlikte kullanilamaz.")
    if not reference and (all_ref_imgs or all_ref_vids or all_ref_auds):
        raise ValueError("ref_image/ref_images/ref_videos/ref_audios yalniz referans/kontrol yolunda kullanilir.")
    if len(all_ref_imgs) > 9:
        raise ValueError("MiniMax-H3 ref2va en fazla 9 referans gorsel kabul eder.")
    if len(all_ref_vids) > 3:
        raise ValueError("MiniMax-H3 ref2va en fazla 3 referans video kabul eder.")
    if len(all_ref_auds) > 3:
        raise ValueError("MiniMax-H3 ref2va en fazla 3 referans ses kabul eder.")
    if not reference and not first_frame and not last_frame:
        raise ValueError("first_frame veya last_frame en az biri gerekli (I2VA/FL2VA/L2VA).")
    w = weights
    use_anyflow2 = bool(anyflow2_mode and lora)
    if use_anyflow2 and anyflow2_mode not in ("t2va", "ref2va"):
        raise ValueError(f"gecersiz anyflow2_mode={anyflow2_mode!r} ('t2va' veya 'ref2va' olmali)")
    model = ["1", 0]
    if lora:
        if use_anyflow2:
            # NVlabs/AnyFlow (anyflow2-comfyui): UNETLoader -> MiniMaxH3SigmaShift(12, 3) -> AnyFlow2LoraLoader
            model = ["20", 0]
        else:
            model = ["21", 0] if lora_shift else ["20", 0]
    chain_extra = [(ln, float(ls)) for ln, ls in (extra_loras or []) if ln]
    if chain_extra:
        model = [str(22 + len(chain_extra) - 1), 0]
    lora_out = model
    if control_video:
        model = ["33", 0]

    p1_w = max(32, ((width // 2) // 32) * 32) if latent_upscaler else width
    p1_h = max(32, ((height // 2) // 32) * 32) if latent_upscaler else height

    if reference:
        cond = {"class_type": "MiniMaxH3ReferenceToVideo",
                "inputs": {"clip": ["2", 0], "vae": ["3", 0], "audio_vae": ["4", 0], "prompt": prompt,
                           "width": p1_w, "height": p1_h, "length": length,
                           "ref_image_size": ref_image_size if ref_image_size in ("match", "max") else "match"}}
        cond_p2 = ({"class_type": "MiniMaxH3ReferenceToVideo",
                    "inputs": {"clip": ["2", 0], "vae": ["3", 0], "audio_vae": ["4", 0], "prompt": prompt,
                               "width": width, "height": height, "length": length,
                               "ref_image_size": ref_image_size if ref_image_size in ("match", "max") else "match"}}
                   if latent_upscaler else None)
    else:
        cond = {"class_type": "MiniMaxH3ImageToVideo",
                "inputs": {"clip": ["2", 0], "vae": ["3", 0], "prompt": prompt,
                           "width": p1_w, "height": p1_h, "length": length}}
        cond_p2 = ({"class_type": "MiniMaxH3ImageToVideo",
                    "inputs": {"clip": ["2", 0], "vae": ["3", 0], "prompt": prompt,
                               "width": width, "height": height, "length": length}}
                   if latent_upscaler else None)
    cond_nodes = [cond, cond_p2] if cond_p2 is not None else [cond]

    decode_src = ["84", 0] if latent_upscaler else ["11", 0]
    pass1_model = ["88", 0] if audio_lock_file else model
    pass1_latent = ["88", 1] if audio_lock_file else ["6", 1]

    g = {
        "1": {"class_type": "UNETLoader",
              "inputs": {"unet_name": w["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader",
              "inputs": {"clip_name": w["clip"], "type": "minimax", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": w["video_vae"]}},
        "4": {"class_type": "VAELoader", "inputs": {"vae_name": w["audio_vae"]}},
        "6": cond,
        "7": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": sampler}},
        "8": (
            {"class_type": "AnyFlow2Sigmas",
             "inputs": {"steps": int(steps), "mode": anyflow2_mode}}
            if use_anyflow2
            else {"class_type": "BasicScheduler",
                  "inputs": {"model": pass1_model, "scheduler": scheduler, "steps": steps, "denoise": 1.0}}
        ),
        "9": {"class_type": "BasicGuider", "inputs": {"model": pass1_model, "conditioning": ["6", 0]}},
        "10": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "11": {"class_type": "SamplerCustomAdvanced",
               "inputs": {"noise": ["10", 0], "guider": ["9", 0], "sampler": ["7", 0],
                          "sigmas": ["8", 0], "latent_image": pass1_latent}},
        "12": {"class_type": "VAEDecode", "inputs": {"samples": decode_src, "vae": ["3", 0]}},
    }
    if not audio_lock_file:
        g["13"] = {"class_type": "VAEDecodeAudio", "inputs": {"samples": decode_src, "vae": ["4", 0]}}
    g["14"] = {"class_type": "CreateVideo",
               "inputs": {"images": ["12", 0], "fps": fps, "audio": ["88", 2] if audio_lock_file else ["13", 0]}}
    g["15"] = {"class_type": "SaveVideo",
               "inputs": {"video": ["14", 0], "filename_prefix": filename_prefix,
                          "format": "auto", "codec": "auto"}}
    prev_lora_node = ["1", 0]
    if lora:
        if use_anyflow2:
            sv = float(lora_shift[0]) if lora_shift else 12.0
            sa = float(lora_shift[1]) if lora_shift else 3.0
            g["21"] = {"class_type": "MiniMaxH3SigmaShift",
                       "inputs": {"model": ["1", 0], "shift_video": sv, "shift_audio": sa}}
            g["20"] = {"class_type": "AnyFlow2LoraLoader",
                       "inputs": {"model": ["21", 0], "lora_name": lora, "strength": float(lora_strength)}}
            prev_lora_node = ["20", 0]
        else:
            g["20"] = {"class_type": "LoraLoaderModelOnly",
                       "inputs": {"model": ["1", 0], "lora_name": lora, "strength_model": lora_strength}}
            prev_lora_node = ["20", 0]
            if lora_shift:
                g["21"] = {"class_type": "MiniMaxH3SigmaShift",
                           "inputs": {"model": ["20", 0], "shift_video": float(lora_shift[0]),
                                      "shift_audio": float(lora_shift[1])}}
                prev_lora_node = ["21", 0]
    for idx, (ex_name, ex_str) in enumerate(chain_extra):
        nid = str(22 + idx)
        g[nid] = {"class_type": "LoraLoaderModelOnly",
                  "inputs": {"model": prev_lora_node, "lora_name": ex_name, "strength_model": ex_str}}
        prev_lora_node = [nid, 0]
    if audio_lock_file:
        g["87"] = {"class_type": "LoadAudio", "inputs": {"audio": audio_lock_file}}
        g["88"] = {"class_type": "MiniMaxH3NativeAudioLock",
                   "inputs": {"model": model, "av_latent": ["6", 1], "audio_vae": ["4", 0], "audio": ["87", 0]}}
    if latent_upscaler:
        g["90"] = cond_p2
        g["80"] = {"class_type": "LatentUpscaleModelLoader",
                   "inputs": {"model_name": latent_upscaler}}
        g["81"] = {"class_type": "MiniMaxH3LatentUpscaleWithModel",
                   "inputs": {"model": ["80", 0], "samples": ["11", 1], "width": width, "height": height}}
        # AnyFlow 2.0 128-basis head tam denoise=1.0 4-adim cizelgesi icin egitildi; Pass 2 dusuk-denoise
        # keskinlestirmede taban model ["1", 0] uzerinden (varsa regenerate_lora + AudioLock ile) calistir.
        p2_clean_base = ["1", 0] if use_anyflow2 else model
        p2_pass1_base = ["1", 0] if use_anyflow2 else pass1_model
        if audio_lock_file:
            # MiniMaxH3LatentUpscaleWithModel out.pop("noise_mask", None) ile AudioLock maskesini siler;
            # Pass 2 basinda temiz baz model uzerinden tekrar AudioLock uygula ve dusuk denoise ile yuz/dudagi koru.
            if regenerate_lora:
                g["85"] = {"class_type": "LoraLoaderModelOnly",
                           "inputs": {"model": p2_clean_base, "lora_name": regenerate_lora,
                                      "strength_model": float(regenerate_strength)}}
                p2_raw_model = ["85", 0]
            else:
                p2_raw_model = p2_clean_base
            g["89"] = {"class_type": "MiniMaxH3NativeAudioLock",
                       "inputs": {"model": p2_raw_model, "av_latent": ["81", 0], "audio_vae": ["4", 0], "audio": ["87", 0]}}
            g["86"] = {"class_type": "BasicGuider",
                       "inputs": {"model": ["89", 0], "conditioning": ["90", 0]}}
            p2_model, p2_guider, p2_latent = ["89", 0], ["86", 0], ["89", 1]
            p2_denoise = min(float(upscale_denoise), 0.20)
        else:
            if regenerate_lora:
                g["85"] = {"class_type": "LoraLoaderModelOnly",
                           "inputs": {"model": p2_pass1_base, "lora_name": regenerate_lora,
                                      "strength_model": float(regenerate_strength)}}
                p2_model = ["85", 0]
            else:
                p2_model = p2_pass1_base
            g["86"] = {"class_type": "BasicGuider",
                       "inputs": {"model": p2_model, "conditioning": ["90", 0]}}
            p2_guider = ["86", 0]
            p2_latent = ["81", 0]
            p2_denoise = float(upscale_denoise)
        g["82"] = {"class_type": "BasicScheduler",
                   "inputs": {"model": p2_model, "scheduler": scheduler,
                              "steps": int(upscale_steps), "denoise": p2_denoise}}
        g["83"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": int(seed) + 1}}
        g["84"] = {"class_type": "SamplerCustomAdvanced",
                   "inputs": {"noise": ["83", 0], "guider": p2_guider, "sampler": ["7", 0],
                              "sigmas": ["82", 0], "latent_image": p2_latent}}
    if reference:
        for idx, img in enumerate(all_ref_imgs):
            nid = "5" if idx == 0 else str(50 + idx)
            g[nid] = {"class_type": "LoadImage", "inputs": {"image": img}}
            for c in cond_nodes:
                c["inputs"][f"ref_images.ref_image_{idx}"] = [nid, 0]     # Autogrow girdisi: ref_image_0..8
        for idx, vid in enumerate(all_ref_vids):
            lv_id, gv_id = str(60 + idx * 2), str(61 + idx * 2)
            g[lv_id] = {"class_type": "LoadVideo", "inputs": {"file": vid}}
            g[gv_id] = {"class_type": "GetVideoComponents", "inputs": {"video": [lv_id, 0]}}
            for c in cond_nodes:
                c["inputs"][f"ref_videos.ref_video_{idx}"] = [gv_id, 0]   # Autogrow girdisi: ref_video_0..2
        for idx, aud in enumerate(all_ref_auds):
            la_id = str(70 + idx)
            g[la_id] = {"class_type": "LoadAudio", "inputs": {"audio": aud}}
            for c in cond_nodes:
                c["inputs"][f"ref_audios.ref_audio_{idx}"] = [la_id, 0]   # Autogrow girdisi: ref_audio_0..2
    else:
        if first_frame:
            g["5"] = {"class_type": "LoadImage", "inputs": {"image": first_frame}}
            for c in cond_nodes:
                c["inputs"]["first_frame"] = ["5", 0]
        if last_frame:
            g["16"] = {"class_type": "LoadImage", "inputs": {"image": last_frame}}
            for c in cond_nodes:
                c["inputs"]["last_frame"] = ["16", 0]
    if control_video:
        g["30"] = {"class_type": "LoadVideo", "inputs": {"file": control_video}}
        g["31"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["30", 0]}}
        g["32"] = {"class_type": "ModelPatchLoader", "inputs": {"name": control_patch}}
        g["33"] = {"class_type": "MiniMaxH3FunControlNetApply",
                   "inputs": {"model": lora_out, "model_patch": ["32", 0], "vae": ["3", 0],
                              "strength": control_strength, "start_percent": 0.0, "end_percent": 1.0,
                              "control_video": ["31", 0]}}
    return g
