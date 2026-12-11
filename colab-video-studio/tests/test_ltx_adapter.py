"""LTX-2.5 adaptoru: resmi sablonlardaki (i2v iki asama, flf2v tek asama) baglantilar ve kisitlar."""
import json

import pytest

from studio.adapters import ltx25
from studio.adapters.ltx25.graph import STAGE1_SIGMAS, STAGE2_SIGMAS
from studio.project import Project

W = ltx25.MANIFEST["profiles"]["distilled-int8"]["weights"]


def proj(**over):
    data = {"project": "p", "model": "ltx25", "width": 768, "height": 1344,
            "shots": [{"id": "a", "mode": "i2v", "first": "a.png", "prompt": "the lid lifts", "seed": 7},
                      {"id": "b", "mode": "flf2v", "first": "a.png", "last": "b.png", "prompt": "pieces assemble", "length": 97}]}
    data.update(over)
    return Project.model_validate(data)


def test_i2v_is_two_stage_with_latent_upscale():
    p = proj()
    assert ltx25.validate(p) == []
    g = ltx25.build_job(p, p.shots[0], "distilled-int8", {"first": "a.png"})
    assert g["1"]["inputs"]["unet_name"] == W["unet"] == "ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors"
    assert g["2"]["inputs"] == {"clip_name": W["clip"], "type": "ltxv", "device": "default"}
    assert g["5"]["inputs"]["text"] == "the lid lifts" and g["7"]["inputs"]["frame_rate"] == 24
    assert g["10"]["inputs"] == {"width": 384, "height": 672, "length": 121, "batch_size": 1}      # 1. asama yari cozunurluk
    assert g["11"]["inputs"]["strength"] == 0.7 and g["22"]["inputs"]["strength"] == 1.0
    assert g["11"]["inputs"]["image"] == ["9", 0] == g["22"]["inputs"]["image"]
    assert g["12"]["inputs"]["frames_number"] == 121
    assert g["15"]["inputs"]["sigmas"] == STAGE1_SIGMAS and len(STAGE1_SIGMAS.split(",")) == 9   # 8 adim
    assert g["24"]["inputs"]["sigmas"] == STAGE2_SIGMAS and len(STAGE2_SIGMAS.split(",")) == 4   # 3 adim
    assert g["16"]["inputs"]["noise_seed"] == 7
    assert g["17"]["inputs"]["video_cfg"] == 1.0 == g["17"]["inputs"]["audio_cfg"]
    assert g["21"] == {"class_type": "LTXVLatentUpsampler",
                       "inputs": {"samples": ["19", 0], "upscale_model": ["20", 0], "vae": ["3", 0]}}
    assert g["23"]["inputs"] == {"video_latent": ["22", 0], "audio_latent": ["19", 1]}         # ses 1. asamadan tasinir
    assert g["26"]["inputs"]["latent_image"] == ["23", 0] and g["27"]["inputs"]["av_latent"] == ["26", 0]
    assert g["28"]["class_type"] == "VAEDecodeTiled" and g["28"]["inputs"]["samples"] == ["27", 0]
    assert g["29"]["inputs"] == {"samples": ["27", 1], "audio_vae": ["4", 0]}
    assert g["30"]["inputs"] == {"images": ["28", 0], "fps": 24, "audio": ["29", 0]}
    assert g["31"]["inputs"]["filename_prefix"] == "a"
    json.dumps(g)


def test_flf2v_is_single_stage_with_two_guides():
    p = proj()
    g = ltx25.build_job(p, p.shots[1], "distilled-int8", {"first": "a.png", "last": "b.png"})
    assert g["10"]["inputs"] == {"width": 768, "height": 1344, "length": 97, "batch_size": 1}
    assert g["40"]["inputs"]["crop"] == "center" and (g["42"]["inputs"]["width"], g["42"]["inputs"]["height"]) == (768, 1344)
    assert (g["44"]["inputs"]["frame_idx"], g["45"]["inputs"]["frame_idx"]) == (0, -1)
    assert g["44"]["inputs"]["strength"] == 0.7 == g["45"]["inputs"]["strength"]
    assert g["45"]["inputs"]["latent"] == ["44", 2] and g["45"]["inputs"]["positive"] == ["44", 0]
    assert g["17"]["inputs"]["positive"] == ["45", 0] and g["13"]["inputs"]["video_latent"] == ["45", 2]
    assert g["27"]["inputs"]["av_latent"] == ["18", 1]
    assert g["46"]["class_type"] == "LTXVCropGuides" and g["28"]["inputs"]["samples"] == ["46", 2]
    assert not {"11", "20", "21", "22", "24", "26"} & set(g)                                   # buyutucu yolu yok
    assert g["16"]["inputs"]["noise_seed"] == 42


def test_upscaler_downloads_only_for_i2v():
    p = proj()
    names = lambda fs: [f["path"].split("/")[-1] for f in fs]
    assert names(ltx25.files_for("distilled-int8", p, p.shots)) == [W["unet"], W["clip"], W["video_vae"], W["audio_vae"], W["upscaler"]]
    assert W["upscaler"] not in names(ltx25.files_for("distilled-int8", p, p.shots[1:]))
    prof = ltx25.MANIFEST["profiles"]["distilled-int8"]
    assert prof["repo"] == "Lightricks/LTX-2.5" and ltx25.MANIFEST["gated"] is True
    assert sum(f["bytes"] for f in prof["files"]) < 40e9                                       # 40 GB kartta sirayla sigar


@pytest.mark.parametrize("over, needle", [
    ({"width": 896, "height": 1120}, "height=1120"),                 # 64'un kati degil
    ({"fps": 30}, "fps=30"),
    ({"defaults": {"steps": 20}}, "steps"),
    ({"shots": [{"id": "x", "mode": "i2v", "first": "f.png", "prompt": "p", "length": 120}]}, "length=120"),
    ({"shots": [{"id": "x", "mode": "i2v", "first": "f.png", "prompt": "p", "preset": "fast"}]}, "preset"),
    ({"components": ["distilled"],
      "shots": [{"id": "x", "mode": "ref", "ref": "r.png", "prompt": "p"}]}, "'ic_ingredients' yan modeli projede kapali"),
    ({"components": ["distilled"],
      "shots": [{"id": "x", "mode": "control", "control": "d.mp4", "prompt": "p"}]}, "'ic_layout' yan modeli projede kapali"),
    ({"components": ["dev"]}, "desteklenmiyor"),
])
def test_validation(over, needle):
    assert any(needle in e for e in ltx25.validate(proj(**over)))


def test_frames_snap_to_8n_plus_1():
    assert [ltx25.snap_frames(n) for n in (1, 25, 26, 120, 999)] == [25, 25, 33, 121, 241]


# -- kontrol modu: IC-LoRA "Layout To Render" (Blender graybox videosundan) ------------------------
LORA = "ltx-2.5-22b-ic-lora-layout-to-render-1.0.safetensors"


def control_proj(**shot):
    base = {"id": "c", "mode": "control", "control": "graybox.mp4", "ref": "look.png",
            "prompt": "a sunlit kitchen, slow dolly in"}
    return proj(shots=[{**base, **shot}])


def test_control_mode_guides_the_whole_clip_with_the_ic_lora():
    p = control_proj(ref=None)                                           # graf referanssiz da kurulabilir...
    assert ltx25.CONFORM_CONTROL is True
    errs = ltx25.validate(p)                                             # ...ama dogrulama reddeder (A100'de gri kaldi)
    assert len(errs) == 1 and "'ref' gerekli" in errs[0]
    g = ltx25.build_job(p, p.shots[0], "distilled-int8", {"control": "graybox.mp4"})
    assert g["50"] == {"class_type": "LoraLoaderModelOnly",
                       "inputs": {"model": ["1", 0], "lora_name": LORA, "strength_model": 1.0}}
    assert g["51"] == {"class_type": "GetICLoRAParameters", "inputs": {"iclora_model": ["50", 0]}}
    assert g["52"] == {"class_type": "LoadVideo", "inputs": {"file": "graybox.mp4"}}
    assert g["10"]["inputs"] == {"width": 768, "height": 1344, "length": 121, "batch_size": 1}     # tek asama, tam cozunurluk
    assert g["54"]["inputs"] == {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "latent": ["10", 0],
                                 "image": ["53", 0], "frame_idx": 0, "strength": 1.0, "iclora_parameters": ["51", 0]}
    assert g["17"]["inputs"]["model"] == ["50", 0]                       # ornekleyici LoRA'li modeli kullanir
    assert g["17"]["inputs"]["positive"] == ["54", 0] and g["13"]["inputs"]["video_latent"] == ["54", 2]
    assert g["15"]["inputs"]["sigmas"] == STAGE1_SIGMAS and g["14"]["inputs"] == {"sampler_name": "euler_ancestral"}
    assert g["46"]["inputs"]["latent"] == ["27", 0] and g["28"]["inputs"]["samples"] == ["46", 2]   # kilavuz kareleri atilir
    assert "8" not in g and "11" not in g and "20" not in g              # referanssiz: ilk kare ve buyutucu yok
    json.dumps(g)


def test_control_mode_uses_the_reference_as_first_frame():
    p = control_proj()
    assert ltx25.validate(p) == []
    g = ltx25.build_job(p, p.shots[0], "distilled-int8", {"control": "graybox.mp4", "ref": "look.png"})
    assert g["8"]["inputs"]["image"] == "look.png"
    assert g["11"]["inputs"] == {"vae": ["3", 0], "image": ["9", 0], "latent": ["10", 0], "strength": 0.7, "bypass": False}
    assert g["54"]["inputs"]["latent"] == ["11", 0]


def test_control_files_come_from_the_ic_lora_repo():
    p = control_proj()
    files = ltx25.files_for("distilled-int8", p, p.shots)
    assert len(files) == 5 and W["upscaler"] not in [f["path"].split("/")[-1] for f in files]
    lora = files[-1]
    assert lora == {"repo": "Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render", "path": LORA,
                    "dest": "loras/" + LORA, "bytes": 1308787439}
    assert W["control_lora"] == LORA
    assert all("repo" not in f for f in ltx25.files_for("distilled-int8", proj(), proj().shots))   # digerleri ana depodan


def test_control_graph_rejects_bad_combinations():
    gw = {k: W[k] for k in ("unet", "clip", "video_vae", "audio_vae", "upscaler")}
    with pytest.raises(ValueError, match="control_lora"):
        ltx25.build_graph(prompt="x", negative="", weights=gw, control_video="d.mp4")
    with pytest.raises(ValueError, match="last_frame"):
        ltx25.build_graph(prompt="x", negative="", weights=gw, control_video="d.mp4", control_lora=LORA, last_frame="b.png")
    with pytest.raises(ValueError, match="first_frame"):
        ltx25.build_graph(prompt="x", negative="", weights=gw)


# -- zamansal buyutucu (48 fps) --------------------------------------------------------------------
def test_temporal_upscaler_is_opt_in_and_adds_a_third_stage():
    plain = proj()
    assert ltx25.smooth_enabled(plain) is False                                   # secim yoksa cikti degismez
    g0 = ltx25.build_job(plain, plain.shots[0], "distilled-int8", {"first": "a.png"})
    assert "60" not in g0 and g0["30"]["inputs"]["fps"] == 24 and g0["28"]["inputs"]["samples"] == ["27", 0]

    p = proj(components=["temporal_upscaler"])
    assert ltx25.validate(p) == [] and ltx25.smooth_enabled(p)
    g = ltx25.build_job(p, p.shots[0], "distilled-int8", {"first": "a.png"})
    assert g["60"]["inputs"]["model_name"] == "ltx-2.5-latent-temporal-upscaler-x2-bf16-1.0.safetensors"
    assert g["61"]["inputs"] == {"samples": ["27", 0], "upscale_model": ["60", 0], "vae": ["3", 0]}
    assert g["63"] == {"class_type": "LTXVFreezeLatent", "inputs": {"latent": ["27", 1]}}       # ses dondurulur
    assert g["64"]["inputs"]["frame_rate"] == 48 and g["65"]["inputs"] == {"video_latent": ["62", 0], "audio_latent": ["63", 0]}
    assert g["66"]["inputs"]["sigmas"] == "0.975, 0.909375, 0.725, 0.421875, 0.0" and g["67"]["inputs"]["noise_seed"] == 1042
    assert g["69"] == {"class_type": "CFGGuider", "inputs": {"model": ["1", 0], "positive": ["64", 0], "negative": ["64", 1], "cfg": 1.0}}
    assert g["28"]["inputs"]["samples"] == ["71", 0] and g["29"]["inputs"]["samples"] == ["27", 1]
    assert g["30"]["inputs"]["fps"] == 48
    json.dumps(g)

    flf = ltx25.build_job(p, p.shots[1], "distilled-int8", {"first": "a.png", "last": "b.png"})   # yalniz i2v'de
    assert "60" not in flf and flf["30"]["inputs"]["fps"] == 24


def test_temporal_upscaler_file_is_downloaded_only_when_used():
    p = proj(components=["temporal_upscaler"])
    names = [f["path"].split("/")[-1] for f in ltx25.files_for("distilled-int8", p, p.shots)]
    assert names[-1] == W["temporal_upscaler"] and len(names) == 6
    assert W["temporal_upscaler"] not in [f["path"].split("/")[-1] for f in ltx25.files_for("distilled-int8", p, p.shots[1:])]
    assert W["temporal_upscaler"] not in [f["path"].split("/")[-1] for f in ltx25.files_for("distilled-int8", proj(), proj().shots)]
    with pytest.raises(ValueError, match="yalniz ilk kareden"):
        ltx25.build_graph(prompt="x", negative="", weights=W, first_frame="a.png", last_frame="b.png", smooth=True)


def test_two_stage_hd_upscales_flf2v_and_control_and_follows_seed():
    p = proj(components=["two_stage_hd", "ic_layout"],
             shots=[{"id": "b", "mode": "flf2v", "first": "a.png", "last": "b.png", "prompt": "p", "seed": 77},
                    {"id": "c", "mode": "control", "control": "g.mp4", "ref": "a.png", "prompt": "p", "seed": 99}])
    assert ltx25.validate(p) == [] and ltx25.two_stage_enabled(p)
    assert W["upscaler"] in [f["path"].split("/")[-1] for f in ltx25.files_for("distilled-int8", p, p.shots)]

    flf = ltx25.build_job(p, p.shots[0], "distilled-int8", {"first": "a.png", "last": "b.png"})
    assert flf["10"]["inputs"]["width"] == 384 and flf["10"]["inputs"]["height"] == 672
    assert flf["21"]["class_type"] == "LTXVLatentUpsampler" and flf["25"]["inputs"]["noise_seed"] == 77
    assert flf["57"]["inputs"]["frame_idx"] == 0 and flf["58"]["inputs"]["frame_idx"] == -1
    assert flf["60b"]["class_type"] == "LTXVCropGuides" and flf["28"]["inputs"]["samples"] == ["60b", 2]

    ctrl = ltx25.build_job(p, p.shots[1], "distilled-int8", {"control": "g.mp4", "ref": "a.png"})
    assert ctrl["10"]["inputs"]["width"] == 384 and ctrl["10"]["inputs"]["height"] == 672
    assert ctrl["21"]["class_type"] == "LTXVLatentUpsampler" and ctrl["25"]["inputs"]["noise_seed"] == 99
    # Stage-2 kritik duzeltmesi (`previz2shot`): IC-LoRA (`["50", 0]`) ve graybox kilavuzu Stage 2'de korunur!
    assert ctrl["55"]["inputs"]["model"] == ["50", 0]
    assert ctrl["54_s2"]["class_type"] == "LTXVAddGuide" and ctrl["54_s2"]["inputs"]["image"] == ["53", 0]
    assert ctrl["46_s2"]["class_type"] == "LTXVCropGuides" and ctrl["28"]["inputs"]["samples"] == ["46_s2", 2]
    # Anti-flicker 128/32 VAEDecodeTiled
    assert ctrl["28"]["inputs"]["temporal_size"] == 128 and ctrl["28"]["inputs"]["temporal_overlap"] == 32
    json.dumps(flf)
    json.dumps(ctrl)


def test_ltx25_all_ic_loras_keyframes_ingredients_and_camera_lora_in_stage2():
    # 1) ic_ingredients (`mode="ref"`): Asset Sheet RepeatImageBatch ile kilavuz olur, 0. kare yapilmaz!
    p_ref = proj(
        components=["two_stage_hd", "ic_ingredients", "taeltx2_3"],
        shots=[{"id": "ing", "mode": "ref", "ref": "sheet.png", "prompt": "woman places wooden cat puzzle on walnut table"}],
    )
    assert ltx25.validate(p_ref) == []
    f_ref = [f["path"].split("/")[-1] for f in ltx25.files_for("distilled-int8", p_ref, p_ref.shots)]
    assert "ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors" in f_ref
    assert "taeltx2_3.safetensors" in f_ref
    g_ref = ltx25.build_job(p_ref, p_ref.shots[0], "distilled-int8", {"ref": "sheet.png"})
    assert g_ref["53b"]["class_type"] == "RepeatImageBatch" and g_ref["53b"]["inputs"]["amount"] == 121
    assert "11" not in g_ref  # Sheet 0. kare (LTXVImgToVideoInplace) yapilmaz!
    assert g_ref["55"]["inputs"]["model"] == ["50", 0] and g_ref["46_s2"]["class_type"] == "LTXVCropGuides"

    # 2) ic_ripple (kalibre guc 1.35) & ic_union_control (kalibre guc 0.7) + coklu keyframe (64, 112)
    p_ic = proj(
        components=["two_stage_hd", "ic_ripple", "ic_union_control", "ic_in_outpaint"],
        shots=[
            {
                "id": "rip", "mode": "control", "ic_lora": "ic_ripple", "control": "src.mp4", "ref": "edit0.png",
                "keyframes": [{"frame_idx": 64, "image": "kf64.png"}, {"frame_idx": 112, "image": "kf112.png"}],
                "prompt": "warm candlelit tabletop",
            },
            {
                "id": "uni", "mode": "control", "ic_lora": "ic_union_control", "control": "canny.mp4",
                "prompt": "hand-painted watercolor illustration style",
            },
        ],
    )
    assert ltx25.validate(p_ic) == []
    g_rip = ltx25.build_job(p_ic, p_ic.shots[0], "distilled-int8", {"control": "src.mp4", "ref": "edit0.png", "kf_0": "kf64.png", "kf_1": "kf112.png"})
    assert g_rip["50"]["inputs"]["lora_name"] == "LTX25_Ripple_v11.safetensors"
    assert g_rip["50"]["inputs"]["strength_model"] == 1.35
    assert g_rip["s1_kf_gd_0"]["inputs"]["frame_idx"] == 64 and g_rip["s2_kf_gd_1"]["inputs"]["frame_idx"] == 112

    g_uni = ltx25.build_job(p_ic, p_ic.shots[1], "distilled-int8", {"control": "canny.mp4"})
    assert g_uni["50"]["inputs"]["lora_name"] == "ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors"
    assert g_uni["50"]["inputs"]["strength_model"] == 0.7

    # 3) flf2v Stage 2: camera_lora (`50c`) korunur + end_guide_strength=0.9 urun kilidi
    p_flf = proj(
        components=["two_stage_hd"],
        shots=[{
            "id": "f2", "mode": "flf2v", "first": "a.png", "last": "b.png",
            "end_guide_strength": 0.9, "camera_lora": "dolly_in.safetensors", "prompt": "smooth dolly in",
        }],
    )
    g_flf = ltx25.build_job(p_flf, p_flf.shots[0], "distilled-int8", {"first": "a.png", "last": "b.png"})
    assert g_flf["45"]["inputs"]["strength"] == 0.9
    assert g_flf["59"]["inputs"]["model"] == ["50c", 0]  # Stage 2'de camera_lora korunur!
