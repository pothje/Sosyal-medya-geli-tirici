"""FLUX 3 Image Klein Faz 1-3 yukseltme testleri:
- L4/T4 INT8 + A100 BF16 + Base + resmi Qwen3.5-9B W4A8 Prompt Upsampler
- Saf Metinden-Gorsele (0 ref) + 10 referansli kompozisyon + 9 ek rotus referansi
- Scene Builder `photo_only` modu (ortak AssetLibrary -> FLUX 3)
- Degismez fotograf gecmisi (manifest + ComfyUI graf) + Kutuphaneye Kaydet (FLUX 3 -> Library)
"""
import json

import pytest

from studio import history as history_mod
from studio import photo as photo_mod
from studio import scene_builder as sb
from studio import settings as settings_mod
from studio.adapters import flux3_klein as fk
from studio.library import AssetLibrary
from studio.orchestrator import load_index, run_projects
from studio.project import KEYFRAME_DIR, PROJECT_FILE, Project, load_project
from studio.remote import bootstrap
from studio import server as srv

from conftest import project_data
from test_orchestrator import FakeDriver, out


def _photo_project(tmp_path, **photo_over):
    d = tmp_path / "flux_proj"
    d.mkdir(parents=True, exist_ok=True)
    for sub in ("04_assets/keyframes", "04_assets/references", "04_assets/designs", "05_outputs/renders", "05_outputs/logs"):
        (d / sub).mkdir(parents=True, exist_ok=True)
    data = project_data(name="flux_proj", model="flux3_klein", width=1024, height=1024)
    data["shots"] = []
    data["photos"] = [{
        "id": "p1",
        "layout": None,
        "refs": [],
        "prompt": "Editorial studio photograph of a cozy holiday walnut tabletop scene with golden window light.",
        **photo_over,
    }]
    (d / PROJECT_FILE).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return d


def test_t2i_zero_refs_and_10_refs_validation_and_graph(tmp_path):
    # 1) Saf Metinden-Gorsele (0 referans): ReferenceMultiLatent olmadan EmptyFlux2LatentImage -> KSampler
    d = _photo_project(tmp_path)
    p = load_project(d)
    assert fk.validate(p) == []
    plan = photo_mod.make_plan(d, p, bucket="40")
    g = plan.jobs[0].graph
    assert "6" not in g and "30" not in g
    assert g["8"]["inputs"]["positive"] == ["4", 0] and g["8"]["inputs"]["negative"] == ["5", 0]
    assert g["5"]["class_type"] == "ConditioningZeroOut"

    # 2) 10 referans (1 layout + 9 refs) tamamen gecerli
    (d / KEYFRAME_DIR / "lay.png").write_bytes(b"PNG-lay")
    ref_names = []
    for i in range(9):
        fn = f"ref_{i}.png"
        (d / "04_assets/references" / fn).write_bytes(f"PNG-{i}".encode())
        ref_names.append(f"04_assets/references/{fn}")
    tags = " ".join(f"<ref_image_{i}>" for i in range(10))
    d10 = _photo_project(tmp_path / "ten", layout="04_assets/keyframes/lay.png", refs=ref_names, prompt=f"Compose {tags} cleanly.")
    (d10 / KEYFRAME_DIR / "lay.png").write_bytes(b"PNG-lay")
    for i in range(9):
        (d10 / "04_assets/references" / f"ref_{i}.png").write_bytes(f"PNG-{i}".encode())
    p10 = load_project(d10)
    assert fk.validate(p10) == []
    plan10 = photo_mod.make_plan(d10, p10, bucket="24")
    assert plan10.profile == "distilled-int8"
    g10 = plan10.jobs[0].graph
    assert len([k for k in g10["6"]["inputs"] if k.startswith("images.image")]) == 10
    assert g10["1"]["inputs"]["unet_name"] == "flux3-image-klein-int8-convrot.safetensors"


def test_l4_t4_int8_profiles_base_variant_and_official_prompt_upsampler(tmp_path):
    # vram_bucket L4 (24 GB) ve T4 (16 GB) kovalarini taniyor
    assert bootstrap.vram_bucket(15.0) == "16"
    assert bootstrap.vram_bucket(24.0) == "24"
    assert bootstrap.vram_bucket(40.0) == "40"
    assert bootstrap.vram_bucket(80.0) == "80"

    # Base varyant + resmi Qwen3.5-9B W4A8 Prompt Upsampler
    d = _photo_project(
        tmp_path,
        variant="base",
        upsample_prompt=True,
        boxes=[{"bbox": [200, 150, 750, 850], "desc": "the walnut table puzzle"}],
        prompt="Warm holiday tabletop photo with <obj_1>.",
    )
    p = load_project(d)
    assert fk.validate(p) == []

    # L4 kovasi -> distilled-int8 profili + base_files + upsampler_files + dusuk VRAM gereksinimi (14 GB)
    plan_l4 = photo_mod.make_plan(d, p, bucket="24")
    assert plan_l4.profile == "distilled-int8"
    cfg = plan_l4.run_config()
    assert cfg["require"]["min_vram_gb"] == 14
    paths = [f["path"] for f in cfg["weights"]["files"]]
    assert "diffusion_models/flux3-image-klein-base-int8-convrot.safetensors" in paths
    assert "text_encoders/qwen3.5_9b_flux3_prompt_upsampler_w4a8.safetensors" in paths

    g = plan_l4.jobs[0].graph
    assert g["1"]["inputs"]["unet_name"] == "flux3-image-klein-base-int8-convrot.safetensors"
    assert g["8"]["inputs"]["steps"] == 50 and g["8"]["inputs"]["cfg"] == 3.5
    assert g["5"]["class_type"] == "CLIPTextEncode" and g["5"]["inputs"]["text"] == ""
    assert g["pup_clip"]["inputs"]["clip_name"] == "qwen3.5_9b_flux3_prompt_upsampler_w4a8.safetensors"
    assert g["pup_gen"]["class_type"] == "TextGenerateV2"
    assert g["4"]["inputs"]["text"] == ["pup_gen", 0]
    assert "obj_1" in g["pup_gen"]["inputs"]["prompt"]


def test_orchestrator_photo_l4_selects_int8_and_records_immutable_history(tmp_path):
    d = _photo_project(tmp_path)
    png = b"\x89PNG\r\n\x1a\nFAKEPHOTO"
    done = {"id": "p1", "state": "done", "progress": 1.0, "seconds": 18, "output": out("p1.png", png), "error": None}
    gpu_l4 = {"name": "NVIDIA L4", "vram_gb": 22.5, "bucket": "24"}
    drv = FakeDriver(
        statuses=[None, {"phase": "done", "message": "bitti", "gpu": gpu_l4, "jobs": [done]}],
        files={"content/studio/out/p1.png": png, "content/studio/main.log": b"log"},
    )
    res = run_projects([d], driver=drv, gpu="L4", poll_s=0, deliver_grace_s=0, say=lambda _: None, kind="photo")
    assert res["done"] == ["p1"]
    assert load_index(d, photo_mod.OUT_DIR)["p1"]["profile"] == "distilled-int8"

    # Degismez fotograf gecmisi + ComfyUI graf disa aktarimi
    hist = history_mod.list_photo_history(d, "p1")
    assert len(hist) == 1
    assert hist[0]["profile"] == "distilled-int8"
    assert hist[0]["active"] is True and hist[0]["has_graph"] is True
    exported = history_mod.export_photo_comfy_graph(d, "p1", bucket="24")
    assert exported["profile"] == "distilled-int8" and "8" in exported["graph"]


def test_scene_builder_photo_only_and_save_photo_to_library(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "home"))
    assert settings_mod.validate({"photo_gpu": "L4"}) == {"photo_gpu": "L4"}
    with pytest.raises(ValueError):
        settings_mod.validate({"photo_gpu": "RTX9999"})

    ws = srv.Workspace(tmp_path / "ws")
    lib = AssetLibrary(tmp_path / "ws" / "_library")
    char_a = lib.create_asset("characters", "Elena", description="Smiling brunette woman")
    img_src = tmp_path / "elena.png"
    img_src.write_bytes(b"\x89PNG\r\n\x1a\nELENA")
    lib.add_reference_from_path(char_a["id"], img_src, slot="front")

    ws.create("foto_vitrin", "flux3_klein", 1024, 1024)
    pdir = ws.dir("foto_vitrin")

    spec = sb.SceneSpec(
        id="hero_katalog",
        name="Elena Katalog Karesi",
        pipeline_mode="photo_only",
        main_character=sb.AssetSlotPick(asset_id=char_a["id"]),
        action_prompt="Elena sits at a warm walnut table in golden sunlight.",
        photo_variant="base",
        upsample_prompt=True,
        boxes=[{"bbox": [100, 150, 900, 850], "desc": "Elena portrait"}],
    )
    compiled = sb.compile_scene(spec, lib)
    assert compiled["target_model"] == "flux3_klein"
    assert compiled["slot_budget"]["max"] == 10
    assert compiled["compiled_video_prompt"] == ""
    assert "<ref_image_0>" in compiled["compiled_photo_prompt"]
    assert "<obj_1>" in compiled["compiled_photo_prompt"]

    applied = sb.apply_scene_to_project(spec, lib, pdir, "foto_vitrin", switch_project_model=True)
    assert applied["shot_id"] is None and applied["photo_id"] == "foto_hero_katalog"
    proj = load_project(pdir)
    assert proj.model == "flux3_klein" and proj.shots == [] and len(proj.photos) == 1
    assert proj.photos[0].variant == "base" and proj.photos[0].upsample_prompt is True
    assert len(proj.photos[0].boxes) == 1

    # Uretilen fotografi kutuphaneye kaydet (HTTP handler yoluyla)
    (pdir / KEYFRAME_DIR / "foto_hero_katalog.png").write_bytes(b"\x89PNG\r\n\x1a\nGENERATED")
    app = srv.App(ws.root, library_dir=lib.root)
    saved_new = srv.r_photo_save_to_library(
        app,
        {"name": "foto_vitrin", "pid": "foto_hero_katalog"},
        {"category": "environments", "name": "Ceviz Masa Konsept", "slot": "wide_establishing"},
        None,
    )
    assert saved_new["created"] is True and saved_new["asset"]["category"] == "environments"
    assert saved_new["asset"]["image_count"] == 1

    # Mevcut varliga ek referans olarak kaydet
    saved_add = srv.r_photo_save_to_library(
        app,
        {"name": "foto_vitrin", "pid": "foto_hero_katalog"},
        {"asset_id": char_a["id"], "slot": "other", "caption": "FLUX 3 cikti"},
        None,
    )
    assert saved_add["created"] is False and saved_add["asset"]["image_count"] == 2
