"""Step 2 testleri: FLUX 3 Klein BFL native table/reconcile/paint_boxes/ip_paste/two_pass/outpaint/light_plan
ve Qwen-Image-Edit maske boyut duzeltmesi + ip_paste + Lightning 4-step + next-scene LoRA."""
from __future__ import annotations

import json

from studio.adapters import flux3_klein as fk
from studio.adapters import qwen_edit as qe
from studio.project import Project

WF = fk.MANIFEST["profiles"]["distilled-int8"]["weights"]
WQ = qe.MANIFEST["profiles"]["fp8"]["weights"]


def test_flux3_bfl_native_table_reconcile_and_paint_boxes():
    # 1) BFL native table formati (from, src_bbox, tgt_bbox, desc) + KEEP_TOUCHED
    boxes = [
        {
            "id": "puzzle_1",
            "from": "ref_image_1",
            "src_bbox": [120, 180, 880, 840],
            "tgt_bbox": [340, 260, 760, 740],
            "desc": "Wooden stained-glass cat puzzle",
        },
        {
            "id": "mug_old",
            "from": "ref_image_0",
            "src_bbox": [50, 50, 200, 200],
            "tgt_bbox": None,
            "desc": "remove old mug",
        },
    ]
    txt = fk.layout_prompt("Place <puzzle_1> from <ref_image_1> onto the table.", boxes, keep_touched=True)
    assert fk.KEEP_TOUCHED in txt
    assert '"from": "ref_image_1"' in txt
    assert '"src_bbox": [120, 180, 880, 840]' in txt
    assert '"tgt_bbox": null' in txt

    # 2) reconcile_table_prompt: VLM'in degistirdigi koordinati zorla geri yazar ama zengin desc + golge satirini korur
    drifted_vlm = (
        'Place <puzzle_1> on the walnut table with warm sunlight. '
        '[{"id": "puzzle_1", "from": "ref_image_9", "src_bbox": [0, 0, 10, 10], "tgt_bbox": [1, 1, 999, 999], '
        '"desc": "Laser-cut wooden cat puzzle bathed in golden afternoon window light"}, '
        '{"id": "shadow_1", "tgt_bbox": [740, 260, 790, 760], "desc": "soft contact shadow"}]'
    )
    locked = fk.graph.build_table_rows(boxes, force_table=True)
    reconciled = fk.reconcile_table_prompt(drifted_vlm, locked)
    arr = json.loads(reconciled[reconciled.index("["):])
    p_row = next(r for r in arr if r["id"] == "puzzle_1")
    assert p_row["from"] == "ref_image_1"
    assert p_row["src_bbox"] == [120, 180, 880, 840]
    assert p_row["tgt_bbox"] == [340, 260, 760, 740]
    assert "golden afternoon" in p_row["desc"]
    assert any(r["id"] == "shadow_1" for r in arr)

    # 3) paint_boxes: daginik maskeleri (bos alan > %60) en fazla 4 siki kutuya boler
    sparse = [(10, 10, 80, 80), (900, 900, 980, 980), (10, 900, 80, 980)]
    split = fk.paint_boxes(sparse, max_boxes=4, empty_threshold=0.60)
    assert len(split) == 3
    tight = [(100, 100, 300, 300), (200, 200, 400, 400)]
    merged = fk.paint_boxes(tight, max_boxes=4, empty_threshold=0.60)
    assert merged == [[100, 100, 400, 400]]


def test_flux3_mode_a_ip_paste_vs_mode_b_relight_in_place_and_upsampler_flags():
    # Mod A (varsayilan paste_locked=True): VAEDecode sonrasi ImageCompositeMasked + keep resolution
    g_a = fk.build_graph("Edit room around <ref_image_0>", WF, ["layout.png"], 1024, 1024, lock=["m0.png"])
    assert g_a["6"]["inputs"]["resolution"] == "keep resolution"
    assert "resolution.megapixels" not in g_a["6"]["inputs"]
    assert g_a["ip_paste"]["class_type"] == "ImageCompositeMasked"
    assert g_a["ip_paste"]["inputs"]["destination"] == ["start", 0]
    assert g_a["ip_paste"]["inputs"]["source"] == ["9", 0]
    assert g_a["ip_paste"]["inputs"]["mask"] == ["noise", 0]
    assert g_a["20"]["inputs"]["images"] == ["ip_paste", 0]

    # Mod B (relight_in_place=True): latent kilit ve ip_paste atlanir -> AI urunu serbestce isiklandirir
    g_b = fk.build_graph("Relight product naturally", WF, ["layout.png"], 1024, 1024, lock=["m0.png"], relight_in_place=True)
    assert "start_m" not in g_b and "ip_paste" not in g_b
    assert g_b["7"]["class_type"] == "EmptyFlux2LatentImage"
    assert g_b["20"]["inputs"]["images"] == ["9", 0]

    # TextGenerateV2: deterministik greedy (sampling_mode="off") + mtp="auto" + table upsampler
    g_u = fk.build_graph(
        "Place <puzzle_1> from <ref_image_1>",
        WF,
        ["room.png", "prod.png"],
        1024,
        1024,
        boxes=[{"id": "puzzle_1", "from": "ref_image_1", "src_bbox": [10, 10, 900, 900], "tgt_bbox": [200, 200, 700, 700], "desc": "puzzle"}],
        upsample_prompt=True,
    )
    assert g_u["pup_gen"]["inputs"]["sampling_mode"] == "off"
    assert g_u["pup_gen"]["inputs"]["mtp"] == "auto"
    assert "LOCKED BOUNDING-BOX ANNOTATIONS" in g_u["pup_gen"]["inputs"]["prompt"]


def test_flux3_two_pass_light_plan_blurred_outpaint_and_seedvr2():
    # 2-asama edit + light_plan + SeedVR2 3B upscale
    g_2p = fk.build_graph(
        "Relight <ref_image_0> using <ref_image_1>",
        WF,
        ["base.png"],
        1536,
        1024,
        two_pass=True,
        light_plan="light_plan.png",
        upscale=2.0,
        upscaler_kind="seedvr2",
    )
    assert g_2p["7"]["inputs"]["width"] == 768 and g_2p["7"]["inputs"]["height"] == 512
    assert g_2p["8_s1"]["inputs"]["steps"] == 16 and g_2p["8"]["inputs"]["steps"] == 8
    assert g_2p["8"]["inputs"]["denoise"] == 0.35
    assert g_2p["31"]["inputs"]["image"] == "light_plan.png"
    assert g_2p["11"]["class_type"] == "SeedVR2VideoUpscaler"
    assert g_2p["20"]["inputs"]["images"] == ["11", 0]

    # 5-dugumlu bulanik tuval Outpaint (ImageBlur 31, sigma=10.0)
    g_op = fk.build_graph(
        "Warm walnut room",
        WF,
        ["hero.png"],
        1280,
        768,
        outpaint={"left": 128, "right": 128, "top": 0, "bottom": 0, "feathering": 40},
    )
    assert g_op["op_pad"]["class_type"] == "ImagePadForOutpaint"
    assert g_op["op_blur"]["inputs"]["blur_radius"] == 31 and g_op["op_blur"]["inputs"]["sigma"] == 10.0
    assert g_op["op_comp"]["class_type"] == "ImageCompositeMasked"
    assert g_op["ip_paste"]["class_type"] == "ImageCompositeMasked"
    assert "outer part of this photo is blurred" in g_op["4"]["inputs"]["text"]


def test_qwen_edit_mask_resize_ip_paste_lightning_and_next_scene():
    p = Project.model_validate({
        "project": "q2",
        "model": "qwen_edit",
        "width": 1024,
        "height": 1024,
        "photos": [
            {
                "id": "fast_next",
                "layout": "hero.png",
                "edit_mode": "next_scene",
                "lightning": True,
                "lock": ["m0.png"],
                "prompt": "Continue the story with a medium shot of <ref_image_0>.",
            }
        ],
    })
    assert qe.validate(p) == []
    files = qe.files_for("fp8", p, [])
    dests = {f.get("dest", f["path"]) for f in files}
    assert any("Lightning-4steps" in d for d in dests)
    assert any("next-scene_lora" in d for d in dests)

    g = qe.build_photo(p, p.photos[0], "fp8", ["hero.png"], {"lock0": "m0.png"})
    # 4-adim Lightning + CFG 1.0 + next-scene LoRA
    assert g["7"]["inputs"]["steps"] == 4 and g["7"]["inputs"]["cfg"] == 1.0
    assert "Lightning-4steps" in g["17"]["inputs"]["lora_name"]
    assert "next-scene_lora" in g["18"]["inputs"]["lora_name"]
    # Maske boyut esleme bug fixi (32 -> 32s ImageScale -> 33 ImageToMask)
    assert g["32s"]["class_type"] == "ImageScale"
    assert g["33"]["inputs"]["image"] == ["32s", 0]
    # Post-VAE ImageCompositeMasked piksel kilidi
    assert g["37"]["class_type"] == "ImageCompositeMasked"
    assert g["9"]["inputs"]["images"] == ["37", 0]


def test_flux3_multiref_token_cap_single_unet_and_sage_compile_guard(tmp_path):
    from studio.adapters import flux3_klein as fk_mod
    from studio.remote import statusfile, worker

    # 1) 4 referansli 2.0 MP cekimde cikti 2.0 MP kalirken ReferenceMultiLatent <= 0.65 MP sinirlanir (~4.6x hiz)
    g4 = fk.build_graph(
        "Combine <ref_image_0>, <ref_image_1>, <ref_image_2>, <ref_image_3>",
        WF,
        ["r0.png", "r1.png", "r2.png", "r3.png"],
        1296,
        1616,
        megapixels=2.0,
    )
    assert g4["7"]["inputs"]["width"] == 1296 and g4["7"]["inputs"]["height"] == 1616
    assert g4["6"]["inputs"]["resolution"] == "resize"
    assert g4["6"]["inputs"]["resolution.megapixels"] == 0.62

    # 2) Tum kareleri variant='base' olan projede kullanilmayan distilled UNET (11.1 GB) indirilmez
    p_base = Project.model_validate({
        "project": "b1",
        "model": "flux3_klein",
        "width": 1024,
        "height": 1280,
        "photos": [{"id": "p1", "prompt": "Sunlit oak table puzzle hero shot.", "variant": "base"}],
    })
    b_paths = {f["path"] for f in fk_mod.files_for("distilled-bf16", p_base, [])}
    assert "diffusion_models/flux3-image-klein-base-bf16.safetensors" in b_paths
    assert "diffusion_models/flux3-image-klein-bf16.safetensors" not in b_paths

    # 3) --use-sage-attention varken worker TorchCompileModel enjekte etmez (42 sn cok-yeniden-yukle onlenir)
    out_file = tmp_path / "out.png"
    out_file.write_bytes(b"PNG_OK")
    seen_graphs: list[dict] = []

    class FakeSageComfy:
        def start_listener(self):
            return None

        def has_node(self, name):
            return name == "TorchCompileModel"

        def queue(self, gr):
            seen_graphs.append(gr)
            return f"pid_{len(seen_graphs)}"

        def wait(self, pid, **kw):
            return {"outputs": {"out": {"images": [{"filename": str(out_file)}]}}}

        def output_path(self, entry):
            return str(out_file)

        def free(self, unload_models=False):
            return None

    st = statusfile.Status(str(tmp_path))
    st.data["info"]["comfy_flags"] = ["--use-sage-attention", "--fast", "fp16_accumulation"]
    bf16_job = {
        "id": "j",
        "graph": {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "flux3-image-klein-bf16.safetensors"}},
            "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0]}},
        },
    }
    cfg = {
        "comfy": {"port": 8188},
        "optimization": {"regional_compile": True, "compile_active": True, "compile_min_batch": 3, "vm_job_cache": False},
        "jobs": [{**bf16_job, "id": f"j{i}"} for i in range(4)],
    }
    failed = worker.run_jobs(str(tmp_path), cfg, st, comfy=FakeSageComfy(), input_dir=str(tmp_path))
    assert failed == [] and len(seen_graphs) == 4
    assert all(not any(v.get("class_type") == "TorchCompileModel" for v in gr.values() if isinstance(v, dict)) for gr in seen_graphs)

