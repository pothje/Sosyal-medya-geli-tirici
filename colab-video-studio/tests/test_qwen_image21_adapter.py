"""Qwen-Image 2.1 adaptoru (T2I Full/Turbo, Multi-Ref, AnyAngle, 360 Outpaint, BiRefNet, MoGe 3) birim testleri."""
from __future__ import annotations

import json

from studio import optimizer
from studio.adapters import qwen_image21 as q21
from studio.catalog import PHOTO_ADAPTERS, get_adapter
from studio.project import Project


def test_qwen_image21_registered_and_manifest_valid():
    assert "qwen_image21" in PHOTO_ADAPTERS
    ad = get_adapter("qwen_image21")
    assert ad.MANIFEST["gated"] is False
    assert ad.profile_for("24") == "int8"
    assert ad.profile_for("80") == "bf16"
    adv = optimizer.hardware_advisor("photo", "qwen_image21")
    assert adv["recommended_gpu"] == "L4"


def test_qwen_image21_t2i_turbo_anyangle_pano360_and_ip_paste():
    p = Project.model_validate({
        "project": "q21",
        "model": "qwen_image21",
        "width": 1536,
        "height": 864,
        "photos": [
            {
                "id": "sheet",
                "prompt": q21.CHARACTER_SHEET_TEMPLATE.format(desc="smiling brunette woman in cream sweater"),
            },
            {
                "id": "fast_draft",
                "lightning": True,
                "prompt": "editorial portrait of a young woman",
            },
            {
                "id": "angle_rot",
                "layout": "moge_proj.png",
                "refs": ["orig.png"],
                "edit_mode": "any_angle",
                "prompt": "Keep natural lighting.",
            },
            {
                "id": "room_360",
                "layout": "erp_green.png",
                "edit_mode": "pano_360",
                "lock": ["keep.png"],
                "upscale": 2,
                "upscaler": "seedvr2",
                "prompt": "Warm walnut puzzle studio interior.",
            },
        ],
    })
    assert q21.validate(p) == []
    files = q21.files_for("int8", p, [])
    dests = {f.get("dest", f["path"]) for f in files}
    assert any("qwen_image_2.1_turbo_int8_convrot" in d for d in dests)
    assert any("QI2.1_AnyAngle" in d for d in dests)
    assert any("360_panorama_outpaint" in d for d in dests)
    assert any("seedvr2_3b_int8_convrot" in d for d in dests)

    # 1) Full T2I (40 steps CFG 4.0)
    g0 = q21.build_photo(p, p.photos[0], "int8", [])
    assert g0["4"]["class_type"] == "TextEncodeQwenImage21"
    assert g0["7"]["inputs"]["steps"] == 40 and g0["7"]["inputs"]["cfg"] == 4.0
    assert g0["6"]["class_type"] == "EmptySD3LatentImage"

    # 2) Turbo (8 steps CFG 1.0)
    g1 = q21.build_photo(p, p.photos[1], "int8", [])
    assert g1["1"]["inputs"]["unet_name"] == "qwen_image_2.1_turbo_int8_convrot.safetensors"
    assert g1["7"]["inputs"]["steps"] == 8 and g1["7"]["inputs"]["cfg"] == 1.0

    # 3) AnyAngle (QI2.1_AnyAngle strength 1.0, 25 steps CFG 1.0, <image1>/<image2>)
    g2 = q21.build_photo(p, p.photos[2], "int8", ["moge_proj.png", "orig.png"])
    assert g2["18"]["inputs"]["lora_name"] == "QI2.1_AnyAngle.safetensors"
    assert g2["18"]["inputs"]["strength_model"] == 1.0
    assert g2["4"]["inputs"]["images.image_1"] == ["21", 0]
    assert g2["4"]["inputs"]["images.image_2"] == ["22", 0]
    assert "<image1>" in g2["4"]["inputs"]["prompt"] and "<image2>" in g2["4"]["inputs"]["prompt"]
    assert g2["7"]["inputs"]["latent_image"] == ["4", 2]

    # 4) 360° Outpaint + lock ip_paste + SeedVR2 3B
    g3 = q21.build_photo(p, p.photos[3], "int8", ["erp_green.png"], {"lock0": "keep.png"})
    assert g3["18"]["inputs"]["lora_name"] == "qwen_image_2_1_360_panorama_outpaint_lora_v0_1.safetensors"
    assert g3["18"]["inputs"]["strength_model"] == 0.8
    assert g3["4"]["inputs"]["resolution"] == 0
    assert g3["37"]["class_type"] == "ImageCompositeMasked"
    assert g3["41"]["class_type"] == "SeedVR2VideoUpscaler"
    json.dumps(g3)


def test_birefnet_and_moge3_core_graphs():
    g_bg = q21.build_remove_bg_graph("prod.png")
    assert g_bg["2"]["class_type"] == "LoadBackgroundRemovalModel"
    assert g_bg["3"]["class_type"] == "RemoveBackground"
    assert g_bg["5"]["class_type"] == "JoinImageWithAlpha"
    json.dumps(g_bg)

    g_moge = q21.build_moge3_depth_graph("room.png")
    assert g_moge["2"]["class_type"] == "LoadMoGeModel"
    assert g_moge["3"]["class_type"] == "MoGeInference"
    assert g_moge["3"]["inputs"]["resolution_level"] == 9 and g_moge["3"]["inputs"]["refine_steps"] == 3
    json.dumps(g_moge)
