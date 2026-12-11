"""Wan 2.2 adaptoru: graf, ComfyUI'nin resmi sablonlarindaki yapi ve degerlerle eslesmeli
(video_wan2_2_14B_i2v / _flf2v, 2026-11-16)."""
import json

import pytest

from studio.adapters import wan22
from studio.bundle import make_plan
from studio.project import PROJECT_FILE, Project, load_project

W = wan22.MANIFEST["profiles"]["fp8"]["weights"]


def wan_data(**over):
    data = {
        "project": "wan_demo", "model": "wan22", "width": 720, "height": 1280,
        "shots": [
            {"id": "a", "mode": "flf2v", "first": "s1_first.png", "last": "s1_last.png", "prompt": "hand places the piece"},
            {"id": "b", "mode": "i2v", "first": "s2_first.png", "prompt": "slow push in", "preset": "fast", "seed": 9},
        ],
    }
    data.update(over)
    return data


def proj(**over):
    return Project.model_validate(wan_data(**over))


def classes(g):
    return {k: v["class_type"] for k, v in g.items()}


def test_flf2v_full_matches_official_template():
    p = proj()
    g = wan22.build_job(p, p.shots[0], "fp8", {"first": "s1_first.png", "last": "s1_last.png"})
    assert classes(g) == {
        "1": "UNETLoader", "2": "UNETLoader", "3": "CLIPLoader", "4": "VAELoader",
        "5": "CLIPTextEncode", "6": "CLIPTextEncode", "7": "LoadImage", "8": "LoadImage",
        "9": "WanFirstLastFrameToVideo", "10": "ModelSamplingSD3", "11": "ModelSamplingSD3",
        "12": "KSamplerAdvanced", "13": "KSamplerAdvanced", "14": "VAEDecode",
        "15": "CreateVideo", "16": "SaveVideo",
    }
    assert g["1"]["inputs"]["unet_name"] == "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors"
    assert g["2"]["inputs"]["unet_name"] == "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors"
    assert g["3"]["inputs"] == {"clip_name": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "type": "wan", "device": "default"}
    assert g["4"]["inputs"]["vae_name"] == "wan_2.1_vae.safetensors"
    assert g["5"]["inputs"]["text"] == "hand places the piece"
    neg = g["6"]["inputs"]["text"]
    assert "overexposed" in neg and "static" not in neg.lower() and "静态" not in neg
    n9 = g["9"]["inputs"]
    assert (n9["width"], n9["height"], n9["length"], n9["batch_size"]) == (720, 1280, 81, 1)
    assert n9["start_image"] == ["7", 0] and n9["end_image"] == ["8", 0]
    assert n9["positive"] == ["5", 0] and n9["negative"] == ["6", 0] and n9["vae"] == ["4", 0]
    # sablon: shift 8, 20 adim, cfg 4, 10. adimda yuksek->dusuk gurultu gecisi
    assert g["10"]["inputs"] == {"model": ["1", 0], "shift": 8.0}
    assert g["11"]["inputs"] == {"model": ["2", 0], "shift": 8.0}
    hi, lo = g["12"]["inputs"], g["13"]["inputs"]
    assert (hi["steps"], hi["cfg"], hi["sampler_name"], hi["scheduler"]) == (20, 4.0, "euler", "simple")
    assert (hi["add_noise"], hi["start_at_step"], hi["end_at_step"], hi["return_with_leftover_noise"]) == ("enable", 0, 10, "enable")
    assert (lo["add_noise"], lo["start_at_step"], lo["end_at_step"], lo["return_with_leftover_noise"]) == ("disable", 10, 10000, "disable")
    assert hi["model"] == ["10", 0] and lo["model"] == ["11", 0]
    assert hi["latent_image"] == ["9", 2] and lo["latent_image"] == ["12", 0]
    assert hi["positive"] == lo["positive"] == ["9", 0] and hi["negative"] == lo["negative"] == ["9", 1]
    assert hi["noise_seed"] == 42 and lo["noise_seed"] == 0
    assert g["14"]["inputs"] == {"samples": ["13", 0], "vae": ["4", 0]}
    assert g["15"]["inputs"] == {"images": ["14", 0], "fps": 16}
    assert g["16"]["inputs"]["filename_prefix"] == "a"
    json.dumps(g)


def test_i2v_fast_uses_lightx2v_loras_and_4_steps():
    p = proj()
    g = wan22.build_job(p, p.shots[1], "fp8", {"first": "s2_first.png"})
    assert g["9"]["class_type"] == "WanImageToVideo" and "8" not in g and "end_image" not in g["9"]["inputs"]
    assert g["20"]["inputs"] == {"model": ["1", 0], "lora_name": W["lora_high"], "strength_model": 1.0}
    assert g["21"]["inputs"] == {"model": ["2", 0], "lora_name": W["lora_low"], "strength_model": 1.0}
    assert g["10"]["inputs"] == {"model": ["20", 0], "shift": 5.0}
    assert g["11"]["inputs"] == {"model": ["21", 0], "shift": 5.0}
    hi, lo = g["12"]["inputs"], g["13"]["inputs"]
    assert (hi["steps"], hi["cfg"], hi["end_at_step"], lo["start_at_step"]) == (4, 1.0, 2, 2)
    assert hi["noise_seed"] == 9


def test_i2v_full_template_values():
    p = proj(shots=[{"id": "c", "mode": "i2v", "first": "x.png", "prompt": "p"}])
    r = wan22.settings_for(p, p.shots[0])
    assert (r["steps"], r["cfg"], r["split_step"], r["shift"], r["lora"]) == (20, 3.5, 10, 5.0, False)


def test_user_overrides_and_split_follows_steps():
    p = proj(defaults={"cfg": 2.0}, shots=[{"id": "c", "mode": "i2v", "first": "x.png", "prompt": "p", "steps": 8}])
    r = wan22.settings_for(p, p.shots[0])
    assert (r["steps"], r["split_step"], r["cfg"]) == (8, 4, 2.0)


def names(files):
    return {f["dest"].split("/")[-1] for f in files}


def test_files_include_loras_only_when_a_shot_is_fast():
    p = proj()
    full_only = wan22.files_for("fp8", p, [p.shots[0]])
    with_fast = wan22.files_for("fp8", p, p.shots)
    assert len(full_only) == 4 and len(with_fast) == 6
    assert all(f["path"].startswith("split_files/") and not f["dest"].startswith("split_files/") for f in with_fast)
    assert names(with_fast) == {W["clip"], W["vae"], W["lora_high"], W["lora_low"], W["i2v"]["high"], W["i2v"]["low"]}
    assert 35e9 < sum(f["bytes"] for f in full_only) < 36e9


# ---- kontrol videosu (Fun Control) ----------------------------------------------
def control_proj(**shot_over):
    shot = {"id": "c", "mode": "control", "control": "depth.mp4", "prompt": "a desk", **shot_over}
    return proj(shots=[shot])


def test_control_graph_matches_official_fun_control_template():
    p = control_proj(ref="look.png")
    g = wan22.build_job(p, p.shots[0], "fp8", {"control": "depth__conformed.mp4", "ref": "look.png"})
    assert g["1"]["inputs"]["unet_name"] == "wan2.2_fun_control_high_noise_14B_fp8_scaled.safetensors"
    assert g["2"]["inputs"]["unet_name"] == "wan2.2_fun_control_low_noise_14B_fp8_scaled.safetensors"
    assert g["30"] == {"class_type": "LoadVideo", "inputs": {"file": "depth__conformed.mp4"}}
    assert g["31"] == {"class_type": "GetVideoComponents", "inputs": {"video": ["30", 0]}}
    assert g["7"] == {"class_type": "LoadImage", "inputs": {"image": "look.png"}}
    n9 = g["9"]
    assert n9["class_type"] == "Wan22FunControlToVideo"
    assert n9["inputs"]["control_video"] == ["31", 0] and n9["inputs"]["ref_image"] == ["7", 0]
    assert "start_image" not in n9["inputs"] and "8" not in g
    assert (n9["inputs"]["width"], n9["inputs"]["height"], n9["inputs"]["length"]) == (720, 1280, 81)
    # sablon (tam ayar): shift 8, 20 adim, cfg 3.5, gecis 10
    hi, lo = g["12"]["inputs"], g["13"]["inputs"]
    assert g["10"]["inputs"] == {"model": ["1", 0], "shift": 8.0}
    assert (hi["steps"], hi["cfg"], hi["end_at_step"], lo["start_at_step"]) == (20, 3.5, 10, 10)
    assert hi["latent_image"] == ["9", 2] and hi["positive"] == ["9", 0] and hi["negative"] == ["9", 1]
    json.dumps(g)


def test_control_fast_keeps_shift_8_and_ref_is_optional():
    p = control_proj(preset="fast")
    g = wan22.build_job(p, p.shots[0], "fp8", {"control": "d.mp4"})
    assert "7" not in g and "ref_image" not in g["9"]["inputs"]
    assert g["10"]["inputs"] == {"model": ["20", 0], "shift": 8.0}       # sablon: hizli ayarda da shift 8
    assert (g["12"]["inputs"]["steps"], g["12"]["inputs"]["cfg"], g["12"]["inputs"]["end_at_step"]) == (4, 1.0, 2)
    assert g["20"]["inputs"]["lora_name"] == W["lora_high"]


def test_control_downloads_fun_control_models_not_i2v():
    p = control_proj(preset="fast")
    got = names(wan22.files_for("fp8", p, p.shots))
    assert W["control"]["high"] in got and W["control"]["low"] in got
    assert W["i2v"]["high"] not in got
    mixed = proj(shots=[{"id": "a", "mode": "i2v", "first": "f.png", "prompt": "p"},
                        {"id": "c", "mode": "control", "control": "d.mp4", "prompt": "p"}])
    assert len(wan22.files_for("fp8", mixed, mixed.shots)) == 6        # iki aile birden, LoRA yok


def test_control_requires_a_control_video_and_h3_rejects_the_mode():
    from pydantic import ValidationError

    from studio.adapters import minimax_h3

    with pytest.raises(ValidationError, match="control"):
        proj(shots=[{"id": "c", "mode": "control", "prompt": "p"}])
    h3 = Project.model_validate({"project": "x", "model": "minimax_h3", "width": 768, "height": 1344,
                                 "shots": [{"id": "c", "mode": "control", "control": "d.mp4", "prompt": "p"}]})
    assert minimax_h3.validate(h3) == []                    # H3 kontrol modu ControlNet Union ile var
    ref = Project.model_validate({"project": "x", "model": "wan22", "width": 720, "height": 1280,
                                  "shots": [{"id": "r", "mode": "ref", "ref": "a.png", "prompt": "p"}]})
    assert any("mode=ref" in e for e in wan22.validate(ref))


def test_control_fast_without_ref_is_rejected():
    """2026-11-16, A100: referanssiz + hizli ayar ciktisi kontrol videosunun aynisiydi."""
    assert any("'ref'" in e for e in wan22.validate(control_proj(preset="fast")))
    assert wan22.validate(control_proj(preset="fast", ref="look.png")) == []
    assert wan22.validate(control_proj()) == []          # tam ayar: denenmedi, engellenmiyor


def test_graph_rejects_mixing_control_with_frames():
    with pytest.raises(ValueError, match="birlikte"):
        wan22.build_graph(prompt="p", negative="n", unet_high="h", unet_low="l", clip="c", vae="v",
                          first_frame="f.png", control_video="d.mp4")


@pytest.mark.parametrize("over, needle", [
    ({"width": 730}, "width"),
    ({"fps": 24}, "fps"),
    ({"shots": [{"id": "x", "mode": "i2v", "first": "f.png", "prompt": "p", "length": 80}]}, "length=80"),
    ({"shots": [{"id": "x", "mode": "l2v", "last": "f.png", "prompt": "p"}]}, "mode=l2v"),
    ({"shots": [{"id": "x", "mode": "i2v", "first": "f.png", "prompt": "p", "preset": "turbo"}]}, "preset"),
    ({"shots": [{"id": "x", "mode": "i2v", "first": "f.png", "prompt": "p", "steps": 6, "split_step": 6}]}, "split_step"),
])
def test_validate_rejects(over, needle):
    errs = wan22.validate(proj(**over))
    assert any(needle in e for e in errs), errs


def test_valid_project_has_no_errors_and_h3_sizes_also_fit():
    assert wan22.validate(proj()) == []
    assert wan22.validate(proj(width=768, height=1344)) == []      # 16'nin kati


def test_plan_and_run_config_for_wan(project_dir):
    (project_dir / PROJECT_FILE).write_text(json.dumps(wan_data()), encoding="utf-8")
    plan = make_plan(project_dir, load_project(project_dir))
    cfg = plan.run_config()
    assert plan.profile == "fp8" and cfg["adapter"] == "wan22"
    assert cfg["comfy"]["ready_node"] == "WanFirstLastFrameToVideo" and cfg["comfy"]["port"] == 8188
    assert cfg["comfy"]["optional_flags"]["sageattention"] == ["--use-sage-attention"]
    assert cfg["install"]["custom_nodes"] == [] and cfg["install"]["pip"] == []
    assert len(cfg["weights"]["files"]) == 6 and cfg["weights"]["repo"] == "Comfy-Org/Wan-2.2"
    assert cfg["limits"]["job_timeout_s"] == 5400 and cfg["limits"]["done_grace_s"] == 900
    only_full = make_plan(project_dir, load_project(project_dir), only=["a"]).run_config()
    assert len(only_full["weights"]["files"]) == 4


def test_wan_nag_wraps_high_and_low_models_for_fast_negative_guidance():
    p = proj(shots=[{"id": "b", "mode": "i2v", "first": "s2_first.png", "prompt": "slow push in", "preset": "fast", "nag": 5.0}])
    g = wan22.build_job(p, p.shots[0], "fp8", {"first": "s2_first.png"})
    assert g["22"] == {"class_type": "NAGuidance", "inputs": {"model": ["20", 0], "scale": 5.0, "alpha": 0.5, "tau": 1.5}}
    assert g["23"] == {"class_type": "NAGuidance", "inputs": {"model": ["21", 0], "scale": 5.0, "alpha": 0.5, "tau": 1.5}}
    assert g["10"]["inputs"]["model"] == ["22", 0] and g["11"]["inputs"]["model"] == ["23", 0]
