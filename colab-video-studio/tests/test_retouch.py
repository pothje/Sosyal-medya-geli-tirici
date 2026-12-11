# -*- coding: utf-8 -*-
"""Bolgesel rotus (isaretli inpaint sirasi) testleri: model, grafik, digest, harmanlama ve API."""
from __future__ import annotations

import base64
import io
import json
from pathlib import Path

from PIL import Image
import pytest

from studio import photo as photo_mod
from studio.orchestrator import load_index, pending_jobs, save_index
from studio.project import KEYFRAME_DIR, Project, load_project
from studio.server import ApiError, Workspace


def _png_b64(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _make_photo_project(tmp_path: Path) -> tuple[Workspace, Path, str]:
    ws = Workspace(tmp_path)
    name = "demo_retouch"
    proj_dir = tmp_path / name
    (proj_dir / "04_assets" / "references").mkdir(parents=True)
    (proj_dir / KEYFRAME_DIR).mkdir(parents=True)

    # Referans + uretilmis orijinal kare + seffaf overlay
    Image.new("RGB", (256, 256), (180, 140, 100)).save(proj_dir / "04_assets" / "references" / "ref.png")
    orig = Image.new("RGB", (256, 256), (60, 120, 180))
    orig.save(proj_dir / KEYFRAME_DIR / "p1.png")

    ov = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    for x in range(10, 40):
        for y in range(10, 30):
            ov.putpixel((x, y), (255, 255, 255, 255))
    ov.save(proj_dir / "04_assets" / "references" / "ov.png")

    data = {
        "project": name,
        "model": "flux3_klein",
        "width": 256,
        "height": 256,
        "renders": [],
        "shots": [],
        "photos": [{
            "id": "p1",
            "layout": "04_assets/references/ref.png",
            "refs": [],
            "prompt": "A warm oak tabletop arranged as in <ref_image_0>.",
            "overlays": ["04_assets/references/ov.png"],
        }],
    }
    (proj_dir / "project.json").write_text(json.dumps(data, indent=2), encoding="utf-8")

    # Ilk uretimi "guncel" (fresh) olarak isaretle
    proj = load_project(proj_dir)
    plan = photo_mod.make_plan(proj_dir, proj)
    save_index(proj_dir, {"p1": {"file": "p1.png", "digest": plan.jobs[0].digest}}, photo_mod.OUT_DIR)
    return ws, proj_dir, name


def test_retouch_queue_builds_inpaint_graph_and_flips_to_pending(tmp_path: Path):
    ws, proj_dir, name = _make_photo_project(tmp_path)
    det_before = ws.detail(name)
    assert det_before["photos"][0]["state"] == "fresh"
    assert det_before["photos"][0]["retouch"] is None

    # Ortada beyaz kutu maskesi boya
    mask = Image.new("L", (256, 256), 0)
    for x in range(100, 160):
        for y in range(100, 160):
            mask.putpixel((x, y), 255)

    det = ws.save_photo_retouch(name, "p1", {
        "mask_png_b64": _png_b64(mask),
        "instruction": "Bu alandaki etiketi kaldir, yerine temiz mese masa gelsin",
        "grow": 0.02,
        "denoise": 0.95,
    })

    pv = det["photos"][0]
    assert pv["state"] == "pending"
    assert pv["retouch"]["queued"] is True
    assert "etiketi kaldir" in pv["retouch"]["instruction"]
    assert pv["retouch"]["base_url"] and pv["retouch"]["mask_url"]

    # Orijinal prompt ve layout bozulmamis olmali
    p_raw = det["project"]["photos"][0]
    assert p_raw["layout"] == "04_assets/references/ref.png"
    assert "<ref_image_0>" in p_raw["prompt"]

    # Plan inpaint dugumlerini (VAEEncode + SetLatentNoiseMask + GrowMask) kurmali
    proj = load_project(proj_dir)
    plan = photo_mod.make_plan(proj_dir, proj)
    assert len(pending_jobs(proj_dir, plan, out_dir=photo_mod.OUT_DIR)) == 1
    g = plan.jobs[0].graph
    assert g["start_m"]["class_type"] == "SetLatentNoiseMask"
    assert g["base"]["class_type"] == "LoadImage"
    assert g["area0"]["class_type"] == "LoadImage"
    assert "etiketi kaldir" in g["4"]["inputs"]["text"]
    assert g["8"]["inputs"]["denoise"] == pytest.approx(0.95)


def test_retouch_finish_preserves_outside_pixels_and_reapplies_overlay(tmp_path: Path):
    ws, proj_dir, name = _make_photo_project(tmp_path)
    mask = Image.new("L", (256, 256), 0)
    for x in range(110, 150):
        for y in range(110, 150):
            mask.putpixel((x, y), 255)

    ws.save_photo_retouch(name, "p1", {
        "mask_png_b64": _png_b64(mask),
        "instruction": "Replace center with warm red",
        "grow": 0.015,
    })

    # Colab inpaint ciktisini simule et: tum kareyi kirmiziya boyasa bile maske disi base (mavi) korunmali!
    Image.new("RGB", (256, 256), (220, 40, 40)).save(proj_dir / KEYFRAME_DIR / "p1.png")
    proj = load_project(proj_dir)
    plan = photo_mod.make_plan(proj_dir, proj)
    save_index(proj_dir, {"p1": {"file": "p1.png", "digest": plan.jobs[0].digest}}, photo_mod.OUT_DIR)
    photo_mod.finish_photos(proj_dir, proj, say=lambda *_: None, force=True)

    final_img = Image.open(proj_dir / "05_outputs" / "gorseller" / "p1.jpg").convert("RGB")
    # Maske ici -> yeni kirmizi
    cx = final_img.getpixel((130, 130))
    assert cx[0] > 180 and cx[2] < 80
    # Maske disi -> orijinal base (60, 120, 180) piksel piksel korunmus!
    out_px = final_img.getpixel((220, 220))
    assert out_px[2] > 160 and out_px[0] < 80
    # Overlay (10..40, 10..30) -> beyaz korunmus!
    ov_px = final_img.getpixel((20, 20))
    assert ov_px[0] > 240 and ov_px[1] > 240 and ov_px[2] > 240

    # Retouch tamamlandiktan sonra state tekrar fresh (dongu yok!)
    det = ws.detail(name)
    assert det["photos"][0]["state"] == "fresh"
    assert det["photos"][0]["retouch"]["queued"] is False


def test_retouch_cancel_and_revert_and_empty_mask_validation(tmp_path: Path):
    ws, proj_dir, name = _make_photo_project(tmp_path)

    # Bos maske reddedilmeli
    empty = Image.new("L", (256, 256), 0)
    with pytest.raises(ApiError) as ei:
        ws.save_photo_retouch(name, "p1", {"mask_png_b64": _png_b64(empty), "instruction": "test"})
    assert ei.value.status == 400

    # Siraya al -> iptal et -> hemen tekrar fresh olmali
    mask = Image.new("L", (256, 256), 0)
    mask.putpixel((128, 128), 255)
    ws.save_photo_retouch(name, "p1", {"mask_png_b64": _png_b64(mask), "instruction": "duzelt"})
    assert ws.detail(name)["photos"][0]["state"] == "pending"

    det = ws.clear_photo_retouch(name, "p1", revert=False)
    assert det["photos"][0]["state"] == "fresh"
    assert det["photos"][0]["retouch"] is None

    # Uygulanmis rotusu geri al (revert=True) -> orijinal pikseller geri gelmeli
    ws.save_photo_retouch(name, "p1", {"mask_png_b64": _png_b64(mask), "instruction": "duzelt"})
    Image.new("RGB", (256, 256), (10, 10, 10)).save(proj_dir / KEYFRAME_DIR / "p1.png")
    det_rev = ws.clear_photo_retouch(name, "p1", revert=True)
    assert det_rev["photos"][0]["state"] == "fresh"
    restored = Image.open(proj_dir / KEYFRAME_DIR / "p1.png").convert("RGB")
    assert restored.getpixel((200, 200)) == (60, 120, 180)


def test_retouch_http_endpoints_roundtrip(tmp_path: Path):
    """Gercek HTTP /api/projects/<name>/photos/<pid>/retouch ve /clear uclari uc-uca calismali."""
    import threading
    import urllib.request
    from http.server import ThreadingHTTPServer
    from studio.server import App, make_handler

    ws, proj_dir, name = _make_photo_project(tmp_path)
    app = App(tmp_path, ui_dir=None, dev=True)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
    port = srv.server_address[1]
    app.allowed_hosts = {f"127.0.0.1:{port}"}
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        mask = Image.new("L", (128, 128), 0)
        for x in range(40, 80):
            for y in range(40, 80):
                mask.putpixel((x, y), 255)
        payload = json.dumps({
            "mask_png_b64": _png_b64(mask),
            "instruction": "Kenarlari ham karton yap",
            "grow": 0.015,
            "denoise": 1.0,
        }).encode("utf-8")
        req = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/projects/{name}/photos/p1/retouch",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req) as resp:
            assert resp.status == 200
            body = json.loads(resp.read().decode("utf-8"))
        assert body["photos"][0]["state"] == "pending"
        assert body["photos"][0]["retouch"]["queued"] is True

        req2 = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/projects/{name}/photos/p1/retouch/clear",
            data=json.dumps({"revert": False}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req2) as resp2:
            assert resp2.status == 200
            body2 = json.loads(resp2.read().decode("utf-8"))
        assert body2["photos"][0]["state"] == "fresh"
        assert body2["photos"][0]["retouch"] is None
    finally:
        srv.shutdown()
        srv.server_close()


def test_retouch_context_blanks_out_masked_object_and_hides_internal_files(tmp_path: Path):
    """<ref_image_0> icindeki maskeli obje harmonik dolguyla silinmeli (hayalet kopyalama onlenmeli)."""
    ws, proj_dir, name = _make_photo_project(tmp_path)
    # 04_assets/designs altina kaynak tasarim koy -> assets.designs listesinde cikmali
    (proj_dir / "04_assets" / "designs").mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (64, 64), (10, 200, 10)).save(proj_dir / "04_assets" / "designs" / "urun_tasarim.png")

    # Ortada parlak kirmizi bir leke (eski hatali obje), etrafi mavi masa olan bir kare yap
    base_img = Image.new("RGB", (256, 256), (40, 100, 200))
    for x in range(100, 156):
        for y in range(100, 156):
            base_img.putpixel((x, y), (240, 20, 20))
    base_img.save(proj_dir / KEYFRAME_DIR / "p1.png")

    mask = Image.new("L", (256, 256), 0)
    for x in range(100, 156):
        for y in range(100, 156):
            mask.putpixel((x, y), 255)

    det = ws.save_photo_retouch(name, "p1", {
        "mask_png_b64": _png_b64(mask),
        "instruction": "Fill cleanly with blue surface",
        "grow": 0.02,
        "denoise": 1.0,
    })

    # Ic retouch_..._base/mask dosyalari referans secicisinde kirlilik yapmamali; designs gelmeli
    ref_names = [a["name"] for a in det["assets"]["references"]]
    assert not any(n.startswith("retouch_") for n in ref_names)
    design_names = [a["name"] for a in det["assets"]["designs"]]
    assert "urun_tasarim.png" in design_names

    # Planin <ref_image_0> (layout) girdisinde kirmizi leke tamamen silinmis, mavi ortamla dolmus olmali!
    proj = load_project(proj_dir)
    plan = photo_mod.make_plan(proj_dir, proj)
    ctx_path = plan.jobs[0].inputs["layout"]
    assert plan.jobs[0].vm_names["layout"].startswith("ctx_")
    ctx_im = Image.open(ctx_path).convert("RGB")
    center_px = ctx_im.getpixel((128, 128))
    # Eski kirmizi (240, 20, 20) tamamen gitmis, etraftaki mavi (40, 100, 200) gelmis olmali
    assert center_px[0] < 90 and center_px[2] > 150


def test_photo_versions_and_non_destructive_switching(tmp_path: Path):
    """Eski ve yeni surumler listelenmeli ve aralarinda veri kaybetmeden gecis yapilabilmeli."""
    ws, proj_dir, name = _make_photo_project(tmp_path)
    old_dir = proj_dir / KEYFRAME_DIR / "_old"
    old_dir.mkdir(parents=True, exist_ok=True)
    # Eski orijinal surum (yesil) _old icinde, aktif surum (mavi) keyframes icinde
    Image.new("RGB", (256, 256), (30, 180, 70)).save(old_dir / "p1_1700000000.png")

    det = ws.detail(name)
    versions = det["photos"][0]["versions"]
    assert len(versions) == 2
    assert versions[0]["active"] is True
    assert versions[1]["active"] is False

    # Eski yesil surumu aktif yap -> mavi surum _old'a yedeklenmeli, aktif kare yesil olmali!
    det2 = ws.select_photo_version(name, "p1", versions[1]["path"])
    assert det2["photos"][0]["state"] == "fresh"
    cur_px = Image.open(proj_dir / KEYFRAME_DIR / "p1.png").convert("RGB").getpixel((128, 128))
    assert cur_px == (30, 180, 70)
    # Hala 2 farkli surum olmali (mavi surum kaybolmadi!)
    v2 = det2["photos"][0]["versions"]
    assert len(v2) == 2

    # Tekrar eski (mavi) surume don -> geri donebilmeli!
    det3 = ws.select_photo_version(name, "p1", v2[1]["path"])
    assert det3["photos"][0]["state"] == "fresh"
    cur_px2 = Image.open(proj_dir / KEYFRAME_DIR / "p1.png").convert("RGB").getpixel((128, 128))
    assert cur_px2 == (60, 120, 180)


def test_retouch_ai_mask_hollow_detection_and_enhance_fallback(tmp_path: Path, monkeypatch):
    """Ici bos halka maske tespit edilmeli ve prompt iyilestirici hem AI hem yerel yedekle calismali."""
    from studio import retouch_ai

    ws, proj_dir, name = _make_photo_project(tmp_path)
    # Ici bos dikdortgen cerceve (hollow ring)
    ring = Image.new("L", (256, 256), 0)
    for x in range(70, 190):
        for y in range(70, 190):
            if x < 76 or x >= 184 or y < 76 or y >= 184:
                ring.putpixel((x, y), 255)

    info = retouch_ai.analyze_mask(ring)
    assert info["has_hollow_holes"] is True
    assert any("içi boş" in w for w in info["warnings"])

    # Mock Claude CLI ciktisiyla uc-uca enhance_retouch testi
    def fake_runner(cmd, prompt, td_path, timeout_s):
        assert (td_path / "full_masked.jpg").is_file()
        assert (td_path / "zoom_crop.jpg").is_file()
        return 0, json.dumps({
            "improved_instruction": "Replace the loose shapes with crisp 2mm die-cut cardboard puzzle pieces matching <ref_image_1>.",
            "diagnosis": "İşaretli bölgede parça kenarları bozuk görünüyordu; pozitif karton tarifiyle netleştirildi.",
            "mask_feedback": "Maske içi boş görünüyor, içini doldurmanı öneririm.",
            "suggested_refs": ["04_assets/references/ref.png"],
            "suggested_grow": 0.022,
        })

    res = retouch_ai.enhance_retouch(
        base_path=proj_dir / KEYFRAME_DIR / "p1.png",
        mask_l=ring,
        instruction="not depicting real puzzle piece",
        scene_prompt="Warm oak table puzzle scene",
        attached_refs=[],
        available_assets=["04_assets/references/ref.png"],
        runner=fake_runner,
    )
    assert res["engine"] == "claude"
    assert "2mm die-cut cardboard" in res["improved_instruction"]
    assert res["suggested_refs"] == ["04_assets/references/ref.png"]
    assert res["mask_info"]["has_hollow_holes"] is True

    # CLI yoksa yerel yedek hatasiz donmeli
    monkeypatch.setattr("shutil.which", lambda *_: None)
    fb = ws.enhance_photo_retouch(name, "p1", {
        "mask_png_b64": _png_b64(ring),
        "instruction": "don't put cat faces here",
        "refs": [],
    })
    assert fb["engine"] == "local"
    assert fb["mask_info"]["has_hollow_holes"] is True
    assert any("olumsuz" in w for w in fb["warnings"])


def test_retouch_scale_guard_blocks_macro_refs_on_wide_scene_and_closes_pinholes(tmp_path: Path):
    """Genis masa cekiminde makro referans onerisi yasaklanmali; kayit sirasinda 1-2 px igne delikleri kapanmali."""
    from studio import retouch_ai

    ws, proj_dir, name = _make_photo_project(tmp_path)
    # 1) Icinde 2x2 siyah igne deligi olan dolu kare maske -> save_photo_retouch deligi kapatmali!
    mask = Image.new("L", (256, 256), 0)
    for x in range(80, 160):
        for y in range(80, 160):
            mask.putpixel((x, y), 255)
    for x in range(118, 120):
        for y in range(118, 120):
            mask.putpixel((x, y), 0)

    det = ws.save_photo_retouch(name, "p1", {
        "mask_png_b64": _png_b64(mask),
        "instruction": "Clean puzzle pieces",
    })
    saved_mask = Image.open(proj_dir / det["photos"][0]["retouch"]["mask"]).convert("L")
    # 2x2 igne deligi morfolojik kapama ile temizce kapanmis olmali
    assert saved_mask.getpixel((118, 118)) == 255
    assert saved_mask.getpixel((119, 119)) == 255
    # Disarisi hala saf siyah olmali
    assert saved_mask.getpixel((20, 20)) == 0

    # 2) Genis sahnede Claude makro referans onermeye kalksa bile filtrelenmeli ve ekli makro ref icin uyari cikmali
    def runner_suggests_macro(cmd, prompt, td_path, timeout_s):
        assert "ref_macro_2pieces_cardboard.png" not in prompt.split("Available project design/reference assets:")[1].split("\n")[0]
        return 0, json.dumps({
            "improved_instruction": "Paint matching small 2cm puzzle pieces.",
            "diagnosis": "Test",
            "mask_feedback": "Ok",
            "suggested_refs": [
                "04_assets/references/ref_macro_2pieces_cardboard.png",
                "04_assets/designs/tasarim_kedi.jpg",
            ],
            "suggested_grow": 0.02,
        })

    wide_res = retouch_ai.enhance_retouch(
        base_path=proj_dir / KEYFRAME_DIR / "p1.png",
        mask_l=mask,
        instruction="fix loose pieces",
        scene_prompt="High-angle wide lifestyle photograph of a couple building a puzzle on an oak dining table.",
        attached_refs=["04_assets/references/ref_macro_2pieces_cardboard.png"],
        available_assets=[
            "04_assets/references/ref_macro_2pieces_cardboard.png",
            "04_assets/designs/tasarim_kedi.jpg",
        ],
        runner=runner_suggests_macro,
    )
    assert wide_res["suggested_refs"] == ["04_assets/designs/tasarim_kedi.jpg"]
    assert any("makro referans" in w for w in wide_res["warnings"])

    # 3) Gercek makro sahnede ise makro referansa izin verilmeli
    def runner_macro_ok(cmd, prompt, td_path, timeout_s):
        return 0, json.dumps({
            "improved_instruction": "Keep 2mm cardboard macro texture.",
            "diagnosis": "Macro ok",
            "mask_feedback": "Ok",
            "suggested_refs": ["04_assets/references/ref_macro_2pieces_cardboard.png"],
            "suggested_grow": 0.02,
        })

    macro_res = retouch_ai.enhance_retouch(
        base_path=proj_dir / KEYFRAME_DIR / "p1.png",
        mask_l=mask,
        instruction="fix cardboard edge",
        scene_prompt="Tack-sharp f/9 tabletop macro photograph (100mm macro lens) of two 2mm cardboard puzzle pieces.",
        attached_refs=[],
        available_assets=["04_assets/references/ref_macro_2pieces_cardboard.png"],
        runner=runner_macro_ok,
    )
    assert macro_res["suggested_refs"] == ["04_assets/references/ref_macro_2pieces_cardboard.png"]
    assert not any("makro referans" in w for w in macro_res["warnings"])



