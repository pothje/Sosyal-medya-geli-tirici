"""H3 adaptoru: dogrulanmis grafin tasinirken bozulmadigini ve proje alanlarinin
dogru node'lara yazildigini sinar (LTX'teki 'ayar render'a baglanmamis' hatasina karsi)."""
import json

import pytest

from studio.adapters import minimax_h3 as h3
from studio.project import PROJECT_FILE, Project, load_project

from conftest import project_data

W = h3.MANIFEST["profiles"]["validated-40"]["weights"]
GW = {"unet": W["fl2va"]["unet"], "clip": W["clip"], "video_vae": W["video_vae"], "audio_vae": W["audio_vae"]}


def test_fl2va_graph_wires_both_frames_and_settings(project_dir):
    p = load_project(project_dir)
    g = h3.build_job(p, p.shots[0], "validated-40", {"first": "s1_first.png", "last": "s1_last.png"})
    assert g["1"]["inputs"]["unet_name"] == W["fl2va"]["unet"] == "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    assert g["2"]["inputs"] == {"clip_name": W["clip"], "type": "minimax", "device": "default"}
    assert g["3"]["inputs"]["vae_name"] == W["video_vae"]
    assert g["4"]["inputs"]["vae_name"] == W["audio_vae"]
    n6 = g["6"]["inputs"]
    assert (n6["width"], n6["height"], n6["length"]) == (768, 1344, 124)
    assert n6["prompt"] == (                                          # duz metin resmi kaliba sarilir
        "How the reference pictures align with the target video \u2014 Picture 1 (from Shot 1) aligns with the "
        "0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the 5.17-second mark of the target video."
        "\n\nintegrated_multimodal_description: [Shot 1] hands open the box"
        "\n\noverall_soundscape: " + h3.DEFAULT_SOUND + "\n\nnon_diegetic_music: N/A")
    assert n6["first_frame"] == ["5", 0] and n6["last_frame"] == ["16", 0]
    assert g["5"]["inputs"]["image"] == "s1_first.png"
    assert g["16"]["inputs"]["image"] == "s1_last.png"
    assert g["7"]["inputs"]["sampler_name"] == "res_multistep"
    assert g["8"]["inputs"] == {"model": ["1", 0], "scheduler": "simple", "steps": 10, "denoise": 1.0}
    assert g["10"]["inputs"]["noise_seed"] == 42
    assert g["14"]["inputs"]["fps"] == 24
    assert g["15"]["inputs"]["filename_prefix"] == "s1"


def test_i2va_graph_has_no_last_frame_and_uses_shot_seed(project_dir):
    p = load_project(project_dir)
    g = h3.build_job(p, p.shots[1], "validated-40", {"first": "s2_first.png"})
    assert "16" not in g and "last_frame" not in g["6"]["inputs"]
    assert g["10"]["inputs"]["noise_seed"] == 7
    assert g["6"]["inputs"]["length"] == 141


def test_graph_matches_validated_node_set(project_dir):
    """Node kimlikleri ve siniflari minimax-h3/comfy/h3_graph.py ile ayni kalmali."""
    p = load_project(project_dir)
    g = h3.build_job(p, p.shots[0], "validated-40", {"first": "a.png", "last": "b.png"})
    assert {k: v["class_type"] for k, v in g.items()} == {
        "1": "UNETLoader", "2": "CLIPLoader", "3": "VAELoader", "4": "VAELoader", "5": "LoadImage",
        "6": "MiniMaxH3ImageToVideo", "7": "KSamplerSelect", "8": "BasicScheduler", "9": "BasicGuider",
        "10": "RandomNoise", "11": "SamplerCustomAdvanced", "12": "VAEDecode", "13": "VAEDecodeAudio",
        "14": "CreateVideo", "15": "SaveVideo", "16": "LoadImage",
    }
    json.dumps(g)  # serilestirilebilir


def test_graph_requires_a_frame():
    with pytest.raises(ValueError):
        h3.build_graph(prompt="x", weights=GW)


@pytest.mark.parametrize("n, ok", [(124, True), (141, True), (345, True), (125, False), (107, False), (362, False)])
def test_frame_rule(n, ok):
    data = project_data()
    data["shots"][0]["length"] = n
    errs = h3.validate(Project.model_validate(data))
    assert (errs == []) is ok


def test_validate_reports_dims_and_fps():
    errs = h3.validate(Project.model_validate(project_data(width=770, fps=30)))
    assert any("width" in e for e in errs) and any("fps" in e for e in errs)


@pytest.mark.parametrize("n, snapped", [(1, 124), (124, 124), (125, 141), (200, 209), (999, 345)])
def test_snap_frames(n, snapped):
    assert h3.snap_frames(n) == snapped


def test_manifest_files_match_weights():
    prof = h3.MANIFEST["profiles"]["validated-40"]
    w = prof["weights"]
    listed = (prof["files"] + [f for fam in prof["family_files"].values() for f in fam] + prof["patch_files"]
              + [f for fam in prof["lora_files"].values() for fs in fam.values() for f in fs])
    names = {f["path"].split("/")[-1] for f in listed}
    used = ({w["clip"], w["video_vae"], w["audio_vae"], w["control_patch"], w["fl2va"]["unet"], w["ref2va"]["unet"]}
            | {n for fam in w["loras"].values() for n in fam.values()})
    assert names == used and len(listed) == len(names)
    assert {f.get("dest", f["path"]).split("/")[0] for f in listed} == {"text_encoders", "vae", "diffusion_models", "loras", "model_patches"}
    assert set(w["lora_shifts"]) == {n for fam in w["loras"].values() for n in fam.values()}      # her LoRA'nin kaydirmasi tanimli
    base_set = prof["files"] + prof["family_files"]["fl2va"]
    assert sum(f["bytes"] for f in base_set) > 50e9
    assert "--highvram" not in h3.MANIFEST["comfy"]["flags"]   # 40GB'de 21+27GB sigmaz


# -- Turbo taslak (4 adim LoRA) -------------------------------------------------
def _with(project_dir, **shot_over):
    data = project_data()
    data["shots"][0].update(shot_over)
    (project_dir / PROJECT_FILE).write_text(json.dumps(data), encoding="utf-8")
    return load_project(project_dir)


def test_draft_preset_inserts_turbo_lora_and_runs_4_steps(project_dir):
    p = _with(project_dir, preset="draft")
    g = h3.build_job(p, p.shots[0], "validated-40", {"first": "a.png", "last": "b.png"})
    assert g["20"] == {"class_type": "LoraLoaderModelOnly",
                       "inputs": {"model": ["1", 0], "lora_name": W["loras"]["fl2va"]["draft"], "strength_model": 1.0}}
    assert W["loras"]["fl2va"]["draft"] == "minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors"
    assert g["21"] == {"class_type": "MiniMaxH3SigmaShift",        # 768p LoRA: video 6 / ses 3
                       "inputs": {"model": ["20", 0], "shift_video": 6.0, "shift_audio": 3.0}}
    assert g["8"]["inputs"]["model"] == ["21", 0] == g["9"]["inputs"]["model"]
    assert g["8"]["inputs"]["steps"] == 4          # projedeki genel steps=10 taslagi ezmez
    assert g["7"]["inputs"]["sampler_name"] == "euler"   # projedeki genel res_multistep de ezmez (LoRA euler ile egitildi)
    p = _with(project_dir, preset="draft", sampler="res_multistep")
    assert h3.build_job(p, p.shots[0], "validated-40", {"first": "a.png"})["7"]["inputs"]["sampler_name"] == "res_multistep"


def test_full_preset_graph_is_unchanged_and_shot_steps_still_win(project_dir):
    p = load_project(project_dir)
    plain = h3.build_job(p, p.shots[0], "validated-40", {"first": "a.png", "last": "b.png"})
    assert "20" not in plain and plain["8"]["inputs"]["model"] == ["1", 0]
    p = _with(project_dir, preset="full")
    assert h3.build_job(p, p.shots[0], "validated-40", {"first": "a.png", "last": "b.png"}) == plain
    p = _with(project_dir, preset="draft", steps=6)
    assert h3.build_job(p, p.shots[0], "validated-40", {"first": "a.png"})["8"]["inputs"]["steps"] == 6


def test_lora_downloads_only_when_a_shot_is_draft(project_dir):
    p = load_project(project_dir)
    assert len(h3.files_for("validated-40", p, p.shots)) == 4
    p = _with(project_dir, preset="draft")
    files = h3.files_for("validated-40", p, p.shots)
    assert [f["path"] for f in files][-1] == "loras/" + W["loras"]["fl2va"]["draft"] and len(files) == 5
    assert len(h3.files_for("validated-40", p, p.shots[1:])) == 4      # yalniz tam kaliteli shot secildiyse inmez


def test_unknown_preset_is_reported(project_dir):
    p = _with(project_dir, preset="turbo")
    assert any("preset='turbo'" in e for e in h3.validate(p))


# -- hizli final (8 adim), ref2va, ControlNet Union ------------------------------------
def test_fast_preset_uses_8_step_lora(project_dir):
    p = _with(project_dir, preset="fast")
    g = h3.build_job(p, p.shots[0], "validated-40", {"first": "a.png", "last": "b.png"})
    assert g["20"]["inputs"]["lora_name"] == "minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors"
    assert g["21"]["inputs"] == {"model": ["20", 0], "shift_video": 6.0, "shift_audio": 3.0}
    assert g["8"]["inputs"]["steps"] == 8 and g["6"]["class_type"] == "MiniMaxH3ImageToVideo"
    assert g["7"]["inputs"]["sampler_name"] == "euler"
    last = h3.files_for("validated-40", p, p.shots)[-1]              # 768p LoRA yazarlarin deposundan, loras/ altina iner
    assert last["repo"] == "lightx2v/Minimax-h3-Turbo" and last["dest"] == "loras/" + last["path"]


def _ref_project(**shot):
    base = {"id": "r", "mode": "ref", "ref": "box.png", "prompt": "the puzzle box from <Picture 1> on a table"}
    return Project.model_validate({"project": "p", "model": "minimax_h3", "width": 768, "height": 1344,
                                   "shots": [{**base, **shot}]})


def test_ref_mode_uses_ref2va_model_and_reference_node():
    p = _ref_project()
    assert h3.validate(p) == []
    g = h3.build_job(p, p.shots[0], "validated-40", {"ref": "box.png"})
    assert g["1"]["inputs"]["unet_name"] == "minimax_h3_ref2va_pruned_int8_convrot.safetensors"
    assert g["6"]["inputs"]["prompt"] == "the puzzle box from <Picture 1> on a table"      # referans modunda istem sarilmaz
    assert g["6"]["class_type"] == "MiniMaxH3ReferenceToVideo"
    n = g["6"]["inputs"]
    assert n["ref_images.ref_image_0"] == ["5", 0] and g["5"]["inputs"]["image"] == "box.png"
    assert n["vae"] == ["3", 0] and n["audio_vae"] == ["4", 0] and n["ref_image_size"] == "match"
    assert "first_frame" not in n and "16" not in g and "33" not in g
    assert g["8"]["inputs"] == {"model": ["1", 0], "scheduler": "simple", "steps": 20, "denoise": 1.0}   # resmi sablon: 20
    paths = [f["path"] for f in h3.files_for("validated-40", p, p.shots)]
    assert len(paths) == 4 and "diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors" in paths
    assert not any("fl2va" in x for x in paths)                       # kullanilmayan ana model inmez
    json.dumps(g)


def test_ref_mode_needs_picture_tag_and_a_ref_image():
    assert any("<Picture 1>" in e for e in h3.validate(_ref_project(prompt="a puzzle box on a table")))
    with pytest.raises(Exception, match="ref"):
        _ref_project(ref=None)


def test_ref_family_has_draft_but_no_fast():
    p = _ref_project(preset="draft")
    g = h3.build_job(p, p.shots[0], "validated-40", {"ref": "box.png"})
    assert g["20"]["inputs"]["lora_name"] == "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors"
    assert g["8"]["inputs"]["steps"] == 4
    assert g["21"]["inputs"] == {"model": ["20", 0], "shift_video": 12.0, "shift_audio": 3.0}     # 544p LoRA: 12 / 3
    errs = h3.validate(_ref_project(preset="fast"))
    assert any("preset='fast'" in e and "mode=ref" in e for e in errs)


def test_control_mode_patches_ref2va_model_with_controlnet():
    p = _ref_project(mode="control", control="depth.mp4", preset="draft")
    assert h3.validate(p) == []
    g = h3.build_job(p, p.shots[0], "validated-40", {"ref": "box.png", "control": "depth.mp4"})
    assert g["30"] == {"class_type": "LoadVideo", "inputs": {"file": "depth.mp4"}}
    assert g["32"]["inputs"]["name"] == "minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors"
    assert g["33"] == {"class_type": "MiniMaxH3FunControlNetApply",
                       "inputs": {"model": ["21", 0], "model_patch": ["32", 0], "vae": ["3", 0], "strength": 1.0,
                                  "start_percent": 0.0, "end_percent": 1.0, "control_video": ["31", 0]}}
    assert g["8"]["inputs"]["model"] == ["33", 0] == g["9"]["inputs"]["model"]     # LoRA -> kaydirma -> ControlNet -> ornekleyici
    assert g["6"]["class_type"] == "MiniMaxH3ReferenceToVideo" and g["6"]["inputs"]["ref_images.ref_image_0"] == ["5", 0]
    paths = [f["path"] for f in h3.files_for("validated-40", p, p.shots)]
    assert paths[-1].startswith("model_patches/") and len(paths) == 6
    # referanssiz kontrol de gecerli; etiket gerekmez
    q = _ref_project(mode="control", control="depth.mp4", ref=None, prompt="a slow orbit around a table")
    assert h3.validate(q) == []
    g2 = h3.build_job(q, q.shots[0], "validated-40", {"control": "depth.mp4"})
    assert "5" not in g2 and g2["33"]["inputs"]["model"] == ["1", 0]
    assert h3.CONFORM_CONTROL is True


def test_graph_rejects_mixed_paths():
    with pytest.raises(ValueError):
        h3.build_graph(prompt="x", weights=GW, reference=True, first_frame="a.png")
    with pytest.raises(ValueError):
        h3.build_graph(prompt="x", weights=GW, control_video="d.mp4")          # yama dosyasi yok
    with pytest.raises(ValueError):
        h3.build_graph(prompt="x", weights=GW, first_frame="a.png", ref_image="r.png")


# -- resmi istem bicimi ------------------------------------------------------------------
def test_plain_prompt_is_wrapped_in_the_official_fields():
    """Duz metin + sondaki ses satirlari -> yonerge satiri, [Shot 1] govdesi, ses ve muzik alanlari."""
    out = h3.format_prompt("A girl opens the box. overall_soundscape: Cardboard creaks softly. "
                           "non_diegetic_music: Slow solo piano.", "i2v", 124 / 24)
    assert out.split("\n\n") == [
        h3.I2V_LINE,
        "integrated_multimodal_description: [Shot 1] A girl opens the box.",
        "overall_soundscape: Cardboard creaks softly.",
        "non_diegetic_music: Slow solo piano.",
    ]
    assert h3.format_prompt("x", "l2v", 5.1666).startswith(
        "How the reference pictures align with the target video \u2014 <Picture 1> (from [Shot 1]) aligns with the 5.17-second")


def test_shot_numbers_and_already_formatted_prompts_are_respected():
    multi = h3.format_prompt("[Shot 1] Wide view. [Shot 2] At 00:03.000, the camera cuts to a close-up.", "flf2v", 5.0)
    assert "Picture 2 (from Shot 2) aligns with the 5.00-second mark" in multi and multi.count("[Shot 1]") == 1
    done = h3.I2V_LINE + "\n\nintegrated_multimodal_description: [Shot 1] x\n\noverall_soundscape: y\n\nnon_diegetic_music: N/A"
    assert h3.format_prompt(done, "i2v", 5.0) == done                  # kalipta yazilmis istem degismez
    assert h3.format_prompt("the box from <Picture 1>", "ref", 5.0) == "the box from <Picture 1>"
    assert h3.format_prompt("x non_diegetic_music: none, no music.", "i2v", 5.0).endswith("non_diegetic_music: N/A")   # kilavuz: muzik yoksa N/A
