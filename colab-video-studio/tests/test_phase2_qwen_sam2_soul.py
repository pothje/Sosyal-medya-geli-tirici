"""Faz 2 testleri: Qwen-Image-Edit (çoklu açı & nöral yeniden aydınlatma), 0 CU Akıllı Maskeleme +
Colab SAM 2 video takibi, Soul ID (4-açılı Turnaround Sheet + Colab A100 LoRA Kiti + Scene Builder enjeksiyonu)."""
from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw

from studio import cli, colab_media, miniapps, scene_builder, smart_mask, soul_id
from studio.adapters import flux3_klein, qwen_edit
from studio.catalog import PHOTO_ADAPTERS, get_adapter
from studio.library import AssetLibrary
from studio.mcp_server import TOOLS, Tools, call_tool
from studio.project import KEYFRAME_DIR, Project, ensure_layout, load_project
from studio.server import App, Workspace, make_server


def _make_subject_img(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    im = Image.new("RGB", (240, 240), (242, 242, 240))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([55, 55, 185, 185], radius=16, fill=(40, 75, 140))
    d.ellipse([95, 95, 145, 145], fill=(246, 246, 246))  # iç beyaz delik testi
    im.save(path, "PNG")
    return path


def _make_demo(tmp_path: Path) -> tuple[Workspace, Path]:
    ws = Workspace(tmp_path)
    ws.create("demo", "qwen_edit", 1024, 1024)
    pdir = ws.dir("demo")
    ensure_layout(pdir)
    _make_subject_img(pdir / "04_assets/keyframes/hero.png")
    (pdir / "05_outputs/renders/s1.mp4").write_bytes(b"\x00\x00\x00\x18ftypmp42")
    return ws, pdir


def test_qwen_edit_adapter_multi_angle_relight_and_flux3_lora(tmp_path):
    assert "qwen_edit" in PHOTO_ADAPTERS
    ad = get_adapter("qwen_edit")
    assert ad.MANIFEST["gated"] is False
    assert ad.MANIFEST["license"]["name"] == "Apache-2.0"

    p = Project.model_validate({
        "project": "q", "model": "qwen_edit", "width": 1024, "height": 1024,
        "photos": [
            {"id": "p_angle", "layout": "hero.png", "edit_mode": "multi_angle",
             "prompt": "<mva> Rotate 45 deg left around <ref_image_0>."},
            {"id": "p_light", "layout": "hero.png", "edit_mode": "relight",
             "lora": "sks_ayla_flux3.safetensors", "lora_strength": 0.8,
             "prompt": "Relight <ref_image_0> with golden hour light."},
        ],
    })
    assert qwen_edit.validate(p) == []
    files = qwen_edit.files_for("fp8", p, [])
    dests = {f.get("dest", f["path"]) for f in files}
    assert any("multiple-angles-lora" in d for d in dests)
    assert any("Relight" in d for d in dests)

    g1 = qwen_edit.build_photo(p, p.photos[0], "fp8", ["hero.png"])
    assert g1["4"]["class_type"] == "TextEncodeQwenImageEditPlus"
    assert "image 1" in g1["4"]["inputs"]["prompt"]
    assert g1["18"]["class_type"] == "LoraLoaderModelOnly"
    assert "multiple-angles-lora" in g1["18"]["inputs"]["lora_name"]

    g2 = qwen_edit.build_photo(p, p.photos[1], "fp8", ["hero.png"])
    assert g2["18"]["inputs"]["lora_name"].endswith("Relight.safetensors")
    assert g2["19"]["inputs"]["lora_name"] == "sks_ayla_flux3.safetensors"
    assert g2["19"]["inputs"]["strength_model"] == 0.8

    # FLUX 3 Klein opsiyonel Soul ID LoRA enjeksiyonu + geriye dönük uyumluluk
    pf = Project.model_validate({
        "project": "f", "model": "flux3_klein", "width": 1024, "height": 1024,
        "photos": [
            {"id": "plain", "prompt": "plain shot"},
            {"id": "soul", "prompt": "sks_ayla portrait", "lora": "sks_ayla.safetensors", "lora_strength": 0.9},
        ],
    })
    gf_plain = flux3_klein.build_photo(pf, pf.photos[0], "distilled-bf16", [])
    assert "19" not in gf_plain and gf_plain["8"]["inputs"]["model"] == ["1", 0]
    gf_soul = flux3_klein.build_photo(pf, pf.photos[1], "distilled-bf16", [])
    assert gf_soul["19"]["class_type"] == "LoraLoaderModelOnly"
    assert gf_soul["19"]["inputs"]["lora_name"] == "sks_ayla.safetensors"
    assert gf_soul["8"]["inputs"]["model"] == ["19", 0]

    # Tek fotoğraftan çoklu açı varyasyonları oluşturucu
    _, pdir = _make_demo(tmp_path)
    res = qwen_edit.create_edit_variants(pdir, source_image="04_assets/keyframes/hero.png", mode="multi_angle", presets=["left_45", "top_down"])
    assert len(res["created_photos"]) == 2
    proj = load_project(pdir)
    assert all(ph.edit_mode == "multi_angle" for ph in proj.photos)


def test_smart_mask_geodesic_points_subject_and_sam2_prepare(tmp_path):
    _, pdir = _make_demo(tmp_path)
    # 1. Pozitif (+ merkez) & negatif (- köşe) tıklama -> iç delik kapalı, dış köşe siyah
    r_pts = smart_mask.smart_segment_photo(
        pdir,
        "04_assets/keyframes/hero.png",
        mode="points",
        points=[{"x": 0.35, "y": 0.35, "label": 1}, {"x": 0.05, "y": 0.05, "label": 0}],
        sensitivity=50,
        save_as="smart_pts.png",
    )
    assert r_pts["saved_path"] == "04_assets/keyframes/smart_pts.png"
    assert r_pts["mask_data_url"].startswith("data:image/png;base64,")
    assert 15.0 <= r_pts["coverage_pct"] <= 60.0
    with Image.open(pdir / r_pts["saved_path"]) as m:
        assert m.getpixel((5, 5)) == 0         # arka plan seçilmedi
        assert m.getpixel((120, 120)) == 255   # iç beyaz alan delinmeden dolduruldu!

    # 2. 1-Tık Özne Seç
    r_sub = smart_mask.smart_segment_photo(pdir, "04_assets/keyframes/hero.png", mode="subject", save_as="subj.png")
    assert r_sub["method"].startswith("auto_subject:")
    assert (pdir / r_sub["saved_path"]).is_file()

    # 3. SAM 2 Colab video takip görevi paket hazırlığı
    job, files, meta = colab_media._prepare_task(pdir, {
        "task": "sam2_track",
        "shot_id": "s1",
        "video": "05_outputs/renders/s1.mp4",
        "points": [{"x": 0.5, "y": 0.5, "label": 1}],
    })
    assert job["task"] == "sam2_track"
    assert "inputs/video.mp4" in files
    assert meta["output_name"] == "s1_sam2_mask.mp4"


def test_soul_id_turnaround_lora_kit_and_scene_builder_injection(tmp_path):
    ws, _ = _make_demo(tmp_path)
    lib = AssetLibrary(ws.root / "_library")
    src_img = _make_subject_img(tmp_path / "ayla_ref.png")
    asset = lib.create_asset("characters", "Ayla", description="Young woman in cream knit sweater")
    lib.add_reference_from_path(asset["id"], src_img, slot="front", caption="Ana portre")

    # 1. 4-Açılı Turnaround Sheet projesi (0 CU)
    tr = soul_id.prepare_turnaround_sheet(lib, ws.root, asset["id"], model="qwen_edit")
    assert len(tr["photo_ids"]) == 4
    assert tr["trigger_word"] == "sks_ayla"
    tpdir = ws.dir(tr["project"])
    tproj = load_project(tpdir)
    assert len(tproj.photos) == 4 and all(ph.edit_mode == "multi_angle" for ph in tproj.photos)

    # Üretilmiş 4 kareyi simüle et ve kütüphaneye geri aktar
    for pid in tr["photo_ids"]:
        _make_subject_img(tpdir / KEYFRAME_DIR / f"{pid}.png")
    imp = soul_id.import_turnaround_to_library(lib, ws.root, asset["id"])
    assert len(imp["imported"]) == 4 and imp["missing"] == []
    assert imp["asset"]["image_count"] == 5  # 1 orijinal + 4 turnaround

    # 2. Colab A100 LoRA Eğitim Kiti (0 CU)
    kit = soul_id.prepare_lora_training_kit(lib, asset["id"], target="flux3_klein", steps=600)
    assert kit["image_count"] == 5 and kit["warnings"] == []
    assert Path(kit["config_path"]).is_file()
    assert Path(kit["script_path"]).is_file()
    assert "sks_ayla" in (Path(kit["dataset_dir"]) / "001.txt").read_text(encoding="utf-8")

    # 3. Eğitilmiş .safetensors LoRA'yı bağla ve Scene Builder'da otomatik enjeksiyonu doğrula
    fake_lora = tmp_path / "sks_ayla_v1.safetensors"
    fake_lora.write_bytes(b"SAFETENSORS-DUMMY")
    att = soul_id.attach_lora_to_asset(lib, asset["id"], lora_file=str(fake_lora), strength=0.88)
    assert att["lora_file"] == "sks_ayla_v1.safetensors"

    spec = scene_builder.SceneSpec(
        id="soul_scene",
        name="Ayla Soul Scene",
        pipeline_mode="photo_only",
        target_model="ltx25",
        main_character=scene_builder.AssetSlotPick(asset_id=asset["id"]),
        action_prompt="Sitting by a sunlit window.",
    )
    compiled = scene_builder.compile_scene(spec, lib)
    assert "sks_ayla" in compiled["compiled_photo_prompt"]
    assert compiled["soul_lora"] and compiled["soul_lora"]["lora"] == "sks_ayla_v1.safetensors"

    ws.create("sb_proj", "flux3_klein", 1024, 1024)
    applied = scene_builder.apply_scene_to_project(spec, lib, ws.dir("sb_proj"), "sb_proj")
    sb_proj = load_project(ws.dir("sb_proj"))
    ph = next(p for p in sb_proj.photos if p.id == applied["photo_id"])
    assert ph.lora == "sks_ayla_v1.safetensors" and ph.lora_strength == 0.88


def test_phase2_http_api_mcp_and_packaged_resources(tmp_path):
    ws, _ = _make_demo(tmp_path)
    app = App(ws.root)
    src_img = _make_subject_img(tmp_path / "prod_ref.png")
    prod = app.library.create_asset("products", "Kedi Puzzle")
    app.library.add_reference_from_path(prod["id"], src_img, slot="artwork")

    srv = make_server(app, port=0)
    port = srv.server_address[1]
    token = app.token
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()

    def req(method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {
            "X-Studio-Token": token,
            "Origin": f"http://127.0.0.1:{port}",
            **({"Content-Type": "application/json"} if data is not None else {}),
        }
        r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, headers=headers, method=method)
        with urllib.request.urlopen(r, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    try:
        st, qm = req("GET", "/api/qwen-edit/meta")
        assert st == 200 and len(qm["angles"]) == 8 and len(qm["relights"]) == 6

        st, qv = req("POST", "/api/projects/demo/photos/qwen-variants", {
            "source_image": "04_assets/keyframes/hero.png", "mode": "relight", "presets": ["golden_hour"],
        })
        assert st == 200 and len(qv["result"]["created_photos"]) == 1

        st, sm = req("POST", "/api/projects/demo/smart-mask", {
            "source_ref": "04_assets/keyframes/hero.png", "mode": "subject",
        })
        assert st == 200 and sm["mask"]["mask_data_url"].startswith("data:image/png;base64,")

        st, tr = req("POST", f"/api/library/{prod['id']}/soul/turnaround", {"model": "flux3_klein"})
        assert st == 200 and len(tr["photo_ids"]) == 4

        st, lk = req("POST", f"/api/library/{prod['id']}/soul/lora-kit", {"target": "flux3_klein"})
        assert st == 200 and lk["image_count"] == 1 and len(lk["warnings"]) == 1

        st, at = req("POST", f"/api/library/{prod['id']}/soul/attach-lora", {"lora_file": "kedi_v1.safetensors"})
        assert st == 200 and at["lora_file"] == "kedi_v1.safetensors"
    finally:
        srv.shutdown()
        srv.server_close()

    # MCP 43 araç + kredi-güvenliği kuralı
    names = {t["name"] for t in TOOLS}
    assert {
        "qwen_edit_variants", "smart_mask_photo",
        "prepare_soul_turnaround", "import_soul_turnaround",
        "prepare_soul_lora_kit", "attach_soul_lora",
    } <= names
    assert len(TOOLS) >= 43
    for t in TOOLS:
        low = t["name"].lower()
        assert not any(bad in low for bad in ("generate", "start", "run")), f"kredi güvenliği ihlali: {t['name']}"

    tools = Tools(ws, library_dir=app.library.root)
    ok, r1 = call_tool(tools, "qwen_edit_variants", {"project": "demo", "source_image": "04_assets/keyframes/hero.png", "mode": "multi_angle", "presets": ["left_45"]})
    assert ok and len(r1["created_photos"]) == 1
    ok, r2 = call_tool(tools, "smart_mask_photo", {"project": "demo", "source_ref": "04_assets/keyframes/hero.png", "mode": "subject", "save_as": "mcp_m.png"})
    assert ok and r2["saved_path"] == "04_assets/keyframes/mcp_m.png"
    ok, r3 = call_tool(tools, "prepare_soul_lora_kit", {"asset_id": prod["id"]})
    assert ok and Path(r3["config_path"]).is_file()

    # Paketlenen kaynaklar: qwen_edit manifest + lora_trainer + 14 yerleşik Mini-App
    res_list = set(cli.packaged_resources())
    assert "adapters/qwen_edit/manifest.json" in res_list
    assert "remote/lora_trainer.py" in res_list
    assert len(miniapps.list_miniapps()) >= 14
