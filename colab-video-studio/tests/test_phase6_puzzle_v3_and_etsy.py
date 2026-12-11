"""Faz A + B + C Testleri: Master Rehber Uyum, V3 3D Puzzle Motoru (Printify/PrintKK),
Printify m8 Kutu Etiketi, Lab-L CLAHE Baskı Hazırlık, 230 px Mobil QC, REST API & 58 MCP Aracı."""
from __future__ import annotations

import json
import threading
import urllib.request
from importlib import resources
from pathlib import Path
from types import SimpleNamespace

from PIL import Image, ImageDraw

from studio import (
    etsy_export,
    etsy_prep,
    lint,
    local_blender,
    mcp_server,
    overlay_gen,
    photo,
    product_catalog as pc,
    puzzle_specs,
    system_audit,
)
from studio.project import DELIVER_DIR, KEYFRAME_DIR, PROJECT_FILE, SCENE_DIR, Project, ensure_layout, load_project
from studio.server import App, Workspace, make_server


def _sample_art(path: Path, size=(600, 750)) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    im = Image.new("RGB", size, (20, 42, 36))
    dr = ImageDraw.Draw(im)
    # Zengin vitray kontrast + kucuk dusuk kontrastli gokyuzu bolgesi
    dr.rectangle([0, 0, size[0], size[1] // 4], fill=(18, 28, 34))
    dr.ellipse([size[0] // 5, size[1] // 4, size[0] * 4 // 5, size[1] * 4 // 5], fill=(215, 130, 48), outline=(245, 220, 140), width=8)
    dr.rectangle([size[0] // 3, size[1] // 2, size[0] * 2 // 3, size[1] * 3 // 4], fill=(40, 140, 110))
    im.save(path, format="PNG")
    return path


def test_faz_a_core_alignment_metal_seam_close_shadow_pack_and_lint(tmp_path):
    # 1) blender_setup.py GPU sirasinda METAL -> OPTIX -> CUDA
    setup_src = resources.files("studio").joinpath("remote/blender_setup.py").read_text(encoding="utf-8")
    assert '("METAL", "OPTIX", "CUDA")' in setup_src

    # 2) photo.py 2 px morfolojik dikis kapatma: maske ortasindaki 1-2 px siyah yarik AI sizintisi birakmaz
    pdir = tmp_path / "seam"
    ensure_layout(pdir)
    k = pdir / KEYFRAME_DIR
    # Urun kirmizi, AI arkaplan yesil, maske ortasinda 2 px siyah yarik
    Image.new("RGB", (200, 200), (200, 30, 30)).save(k / "y_hero.png")
    Image.new("RGB", (200, 200), (20, 180, 40)).save(k / "hero.png")
    mask = Image.new("L", (200, 200), 0)
    dr = ImageDraw.Draw(mask)
    dr.rectangle([40, 40, 160, 160], fill=255)
    dr.line([(100, 40), (100, 160)], fill=0, width=2)  # 2 px ic parca yarigi!
    mask.save(k / "m0_hero.png")
    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "seam", "model": "flux3_klein", "width": 200, "height": 200,
        "photos": [{"id": "hero", "layout": "y_hero.png", "prompt": "Warm walnut coffee table in morning window sunlight on 50mm lens.",
                    "restore": {"source": "y_hero.png", "masks": ["m0_hero.png"], "grain": 0.0}}],
    }), encoding="utf-8")
    made = photo.finish_photos(pdir, load_project(pdir), say=lambda _: None, force=True)
    assert made == ["hero"]
    res = Image.open(pdir / DELIVER_DIR / "hero.jpg")
    r_mid, g_mid, _ = res.getpixel((100, 100))
    assert r_mid > g_mid + 60, f"2 px parca yarigi kapatilmamis: {(r_mid, g_mid)}"

    # 3) product_catalog.py protect acikken otomatik s0_* Shadow Catcher + restore.shadow uretir
    cat_root = tmp_path / "cat"
    (cat_root / "sahneler").mkdir(parents=True)
    (cat_root / "tasarimlar").mkdir()
    (cat_root / "sahneler" / "hero.blend").write_bytes(b"BLEND")
    _sample_art(cat_root / "tasarimlar" / "a.png", size=(128, 128))
    cat_data = {
        "schema": 1, "catalog": "c1", "width": 1024, "height": 1280, "protect": ["URUN"],
        "variants": [{"id": "252", "collection": "V_252"}],
        "scenes": [{"id": "kapak", "blend": "sahneler/hero.blend", "per": "product",
                    "prompt": "Warm oiled walnut tabletop bathed in golden window light on 50mm lens at f/4."}],
        "products": [{"id": "p1", "title": "Cat", "prints": {"252": "tasarimlar/a.png"}}],
    }
    (cat_root / pc.CATALOG_FILE).write_text(json.dumps(cat_data), encoding="utf-8")
    ws = Workspace(tmp_path / "ws")
    rep = ws.apply_catalog(str(cat_root))
    assert rep["errors"] == []
    proj = load_project(ws.dir("p1"))
    rmap = {r.id: r for r in proj.renders}
    assert "s0_kapak" in rmap and rmap["s0_kapak"].render_pass == "shadow"
    assert proj.photos[0].restore.shadow == f"{KEYFRAME_DIR}/s0_kapak.png"

    # 4) set_video_render_pack ltx25 icin otomatik graybox + f1_* ilk kare kilidi uretir
    ltx_dir = ws.root / "ltx_proj"
    ensure_layout(ltx_dir)
    (ltx_dir / SCENE_DIR / "hero.blend").write_bytes(b"BLEND")
    (ltx_dir / PROJECT_FILE).write_text(json.dumps({
        "project": "ltx_proj", "model": "ltx25", "width": 768, "height": 960, "fps": 24,
        "components": ["distilled", "ic_layout", "two_stage_hd"],
    }), encoding="utf-8")
    tools = mcp_server.Tools(ws, library_dir=tmp_path / "_lib")
    ok, pack_res = mcp_server.call_tool(tools, "set_video_render_pack", {
        "project": "ltx_proj", "scene": "hero", "protect": ["URUN"], "prefix": "s1",
        "start": 1, "end": 73, "fps": 24, "camera_preset": "dolly_in", "include_first_frame": True,
    })
    assert ok is True
    added = set(pack_res["added"])
    assert {"s1_graybox", "s1_mask", "s1_beauty", "s1_shadow", "f1_s1_beauty", "f1_s1_blank", "f1_s1_mask", "f1_s1_shadow"} == added

    # 5) lint.py Master Rehber kirmizi cizgilerini yakalar
    bad_proj = Project.model_validate({
        "project": "lint_test", "model": "minimax_h3", "width": 768, "height": 960,
        "photos": [
            {"id": "p1", "prompt": "8k masterpiece photorealistic puzzle carved into wood, no text, no hands."},
            {"id": "p2", "prompt": "Retouch scattered pieces cleanly on table.",
             "retouch": {"base": "p1.png", "mask": "m.png", "instruction": "fix pieces", "refs": ["macro_piece_3d.png"]}},
        ],
    })
    warns = "\n".join(lint.lint_project(bad_proj))
    assert "Madde V.4" in warns
    assert "yerine koyma" in warns
    assert "8k/masterpiece" in warns
    assert "dürüstlük kapısı" in warns
    assert "makro parça referansı" in warns


def test_faz_b_puzzle_specs_v3_builder_and_script_integrity(tmp_path):
    # 1) Printify & PrintKK fiziksel olculer ve A5 kutu
    bp252 = puzzle_specs.resolve_puzzle_spec("bp1149", "252", "portrait")
    assert bp252["thickness_mm"] == 2.0 and (bp252["cols"], bp252["rows"]) == (14, 18)
    assert (bp252["width_cm"], bp252["height_cm"]) == (26.9, 34.3)
    assert bp252["print_px_300dpi"] == (3450, 4395)

    bp520_land = puzzle_specs.resolve_puzzle_spec("bp1149", "500", "landscape")  # alias 500 -> 520
    assert bp520_land["pieces"] == 520 and (bp520_land["cols"], bp520_land["rows"]) == (26, 20)
    assert bp520_land["box_m"] == (0.195, 0.136, 0.040)

    kids = puzzle_specs.resolve_puzzle_spec("bp1155", "30", "portrait")  # daima yatay + yuvarlak kose
    assert kids["orientation"] == "landscape" and kids["corner_radius_m"] > 0.012

    tin2000 = puzzle_specs.resolve_puzzle_spec("bp532", "2000")
    assert tin2000["print_px_300dpi"] == (12075, 8520)

    # 2) puzzle_v3.py kaynak kurallari (ShaderNodeTexWave YASAK, tessellate_polygon & METAL zorunlu)
    v3_src = resources.files("studio").joinpath("blender/puzzle_v3.py").read_text(encoding="utf-8")
    assert "ShaderNodeTexWave" not in v3_src
    assert "tessellate_polygon" in v3_src and "KUTU_ETIKET" in v3_src and "METAL" in v3_src

    # 3) build_puzzle_scenes_v3 (mock runner) otomatik m8 kutu etiketi + 4 kilitli gecis kaydeder
    pdir = tmp_path / "v3proj"
    ensure_layout(pdir)
    art = _sample_art(pdir / "04_assets" / "references" / "cat.png")
    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "v3proj", "model": "flux3_klein", "width": 1024, "height": 1280,
    }), encoding="utf-8")

    def fake_v3_runner(cmd):
        cfg_path = Path(cmd[cmd.index("--config") + 1])
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        assert cfg["spec"]["pieces"] == 520 and cfg["spec"]["thickness_mm"] == 2.0
        assert Path(cfg["box_label"]).is_file()
        out_dir = Path(cfg["out_dir"])
        for sid in cfg["scenes"]:
            (out_dir / f"{sid}.blend").write_bytes(b"BLEND-V3")
        return SimpleNamespace(returncode=0, stdout="STUDIO_V3_SCENE_OK", stderr="")

    res = local_blender.build_puzzle_scenes(
        pdir, str(art), engine="v3", blueprint="bp1149", preset="520",
        scenes=["v3_hero_box", "v3_macro_4x3"],
        blender_exe="/fake/blender", runner=fake_v3_runner,
    )
    assert res["engine"] == "v3"
    assert len(res["scenes"]) == 2
    assert res["box_label"] and (pdir / res["box_label"]).is_file()
    reg = set(res["registered_renders"])
    assert {"y_v3_hero_box", "b_v3_hero_box", "m0_v3_hero_box", "s0_v3_hero_box"} <= reg


def test_faz_c_box_label_clahe_print_mobile_qc_overlay_and_http_mcp(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "studio_home"))
    app = App(tmp_path / "ws")
    pdir = app.ws.root / "etsy_demo"
    ensure_layout(pdir)
    art = _sample_art(pdir / "04_assets" / "references" / "design.png", size=(800, 1000))
    _sample_art(pdir / KEYFRAME_DIR / "p01.png", size=(2048, 2560))
    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "etsy_demo", "model": "flux3_klein", "width": 1024, "height": 1280,
        "photos": [{"id": "p01", "prompt": "Warm walnut tabletop in afternoon window sunlight on 50mm lens at f/4."}],
    }), encoding="utf-8")

    # 1) Printify m8 kutu etiketi (1330x1000 RGBA)
    lbl = etsy_prep.create_box_label(pdir, str(art), pieces=520, blueprint="bp1149", label_id="m8_test")
    assert (lbl["width"], lbl["height"]) == (1330, 1000) and lbl["title"] == "520 Piece Puzzle"
    assert Image.open(pdir / lbl["path"]).mode == "RGBA"

    # 2) 300 DPI + Lab L CLAHE baski dosyasi (bp1149 110pc -> 2550x3150)
    prn = etsy_prep.prepare_print_file(pdir, str(art), blueprint="bp1149", pieces="110", apply_clahe=True, clahe_clip=3.0)
    assert prn["print_px"] == [2550, 3150] and prn["dpi"] == 300
    assert (pdir / prn["path"]).is_file()
    assert prn["contrast_after"]["mean_piece_std"] >= prn["contrast_before"]["mean_piece_std"]

    # 3) 230 px mobil QC + Etsy export icinde otomatik 00_MOBILE_230PX_QC.jpg
    qc = etsy_prep.etsy_mobile_qc(pdir, thumb_px=230)
    assert qc["thumb_px"] == 230 and qc["score"] >= 60 and (pdir / qc["sheet_path"]).is_file()
    exp = etsy_export.export_etsy_pack(pdir, include_square=True, include_video=False, make_zip=True)
    assert (pdir / exp["dir"] / "00_MOBILE_230PX_QC.jpg").is_file()

    # 4) Overlay yeni stiller (how_it_works, museum_card)
    ov = overlay_gen.create_project_overlay(
        pdir, "museum_plaque", style="museum_card", title="Atelier Lumina",
        subtitle="520 Pieces · 16 × 20 in", badges=["2mm Eska", "A5 Box"],
    )
    assert (pdir / ov["path"]).is_file()

    # 5) REST API + Sistem Denetimi 100/100
    srv = make_server(app, port=0)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()

    def req(method: str, path: str, body: dict | None = None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"X-Studio-Token": app.token, "Origin": f"http://127.0.0.1:{port}", **({"Content-Type": "application/json"} if data else {})}
        r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, headers=headers, method=method)
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    try:
        st, bp_res = req("GET", "/api/puzzle/blueprints")
        assert st == 200 and "bp1149" in bp_res["blueprints"]
        st, qc_res = req("POST", "/api/projects/etsy_demo/etsy/mobile-qc", {"thumb_px": 230})
        assert st == 200 and qc_res["mobile_qc"]["score"] >= 60
    finally:
        srv.shutdown()
        srv.server_close()

    aud = system_audit.run_system_audit()
    assert aud["ok"] is True and aud["score"] == 100 and aud["failed"] == 0
