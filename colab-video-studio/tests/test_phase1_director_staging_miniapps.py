"""Faz 1 testleri: Yönetmen Kontrol Merkezi, 16 Blender 3D kamera rig'i, Camera LoRA,
2D Sürükle-Bırak Ürün Sahneleme Tuvali (0 CU) ve Freefield tarzı Mini-App VFX şablon motoru."""
from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw

from studio import cli, director, miniapps, staging
from studio.adapters import ltx25, wan22
from studio.mcp_server import TOOLS, Tools, call_tool
from studio.project import PROJECT_FILE, Project, ensure_layout, load_project
from studio.server import App, Workspace, make_server


def _make_product_img(path: Path, *, transparent: bool = False) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    if transparent:
        im = Image.new("RGBA", (240, 240), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([40, 40, 200, 200], radius=18, fill=(210, 80, 60, 255))
        im.save(path, "PNG")
        return path
    # Beyaz arka plan üstünde koyu çerçeveli ve içinde beyaz desenli ürün (iç beyaz delinmemeli!)
    im = Image.new("RGB", (260, 260), (248, 248, 246))
    d = ImageDraw.Draw(im)
    d.rectangle([50, 50, 210, 210], fill=(35, 65, 120))
    d.ellipse([95, 95, 165, 165], fill=(250, 250, 250))  # iç beyaz alan
    im.save(path, "PNG")
    return path


def _make_project(tmp_path: Path, name: str = "demo", model: str = "ltx25") -> tuple[Workspace, Path]:
    ws = Workspace(tmp_path)
    ws.create(name, model, 768, 960)
    pdir = ws.dir(name)
    ensure_layout(pdir)
    _make_product_img(pdir / "04_assets/references/urun.png", transparent=False)
    _make_product_img(pdir / "04_assets/keyframes/hero.png", transparent=False)
    _make_product_img(pdir / "04_assets/keyframes/hero_end.png", transparent=False)
    (pdir / "04_assets/blender_scenes/sahne.blend").write_bytes(b"BLENDER-dummy")
    return ws, pdir


def test_director_catalog_compose_and_idempotency():
    cat = director.director_catalog()
    assert len(cat["camera_bodies"]) == 6
    assert len(cat["lenses"]) == 7
    assert len(cat["apertures"]) == 5
    assert len(cat["lighting_moods"]) == 7
    assert len(cat["pacing_modes"]) == 4
    assert len(cat["camera_motions"]) == 20
    assert len(cat["blender_presets"]) == 16
    assert len(cat["bundles"]) == 6

    cfg = director.normalize_director({"bundle": "luxury_35mm", "motion": "crash_zoom"})
    assert cfg["camera_body"] == "film_35mm"
    assert cfg["motion"] == "crash_zoom"

    p1 = director.apply_director_prompt("Handcrafted wooden puzzle on oak desk.", cfg, kind="video")
    assert "[Director:" in p1 and "crash-zoom" in p1.lower()
    # Tekrar uygulama idempotent olmalı (çift [Director:] oluşmamalı)
    p2 = director.apply_director_prompt(p1, {"bundle": "etsy_warm_editorial"}, kind="photo")
    assert p2.count("[Director:") == 1
    assert "dolly" not in p2.lower()  # photo modunda motion eklenmez


def test_all_16_blender_camera_presets_validated_and_implemented():
    presets = [p for p in director.BLENDER_CAMERA_PRESETS if p != "scene"]
    assert len(presets) == 16
    blender_src = Path("src/studio/remote/blender_setup.py").read_text(encoding="utf-8")
    for preset in presets:
        assert f'preset == "{preset}"' in blender_src
        proj = Project.model_validate({
            "project": "camtest",
            "model": "ltx25",
            "width": 768,
            "height": 960,
            "renders": [{"id": f"r_{preset}", "scene": "s", "type": "animation", "pass": "depth", "camera_preset": preset}],
        })
        assert proj.renders[0].camera_preset == preset


def test_wan22_and_ltx25_camera_lora_injection_and_backwards_compat():
    p_wan = Project.model_validate({
        "project": "w", "model": "wan22", "width": 720, "height": 1280,
        "shots": [
            {"id": "s_plain", "mode": "i2v", "first": "a.png", "prompt": "plain"},
            {"id": "s_cam", "mode": "i2v", "first": "a.png", "prompt": "orbit",
             "camera_lora": "wan22_orbit_360.safetensors", "camera_lora_strength": 0.9},
        ],
    })
    g_plain = wan22.build_job(p_wan, p_wan.shots[0], "fp8", {"first": "a.png"})
    assert "24" not in g_plain and "25" not in g_plain
    g_cam = wan22.build_job(p_wan, p_wan.shots[1], "fp8", {"first": "a.png"})
    assert g_cam["24"]["class_type"] == "LoraLoaderModelOnly"
    assert g_cam["24"]["inputs"]["lora_name"] == "wan22_orbit_360.safetensors"
    assert g_cam["24"]["inputs"]["strength_model"] == 0.9
    assert g_cam["10"]["inputs"]["model"] == ["24", 0]
    assert g_cam["11"]["inputs"]["model"] == ["25", 0]

    p_ltx = Project.model_validate({
        "project": "l", "model": "ltx25", "width": 768, "height": 1344,
        "shots": [
            {"id": "s_plain", "mode": "i2v", "first": "a.png", "prompt": "plain"},
            {"id": "s_cam", "mode": "i2v", "first": "a.png", "prompt": "crane up",
             "camera_lora": "ltx25_crane_up.safetensors", "camera_lora_strength": 0.75},
        ],
    })
    g_ltx_plain = ltx25.build_job(p_ltx, p_ltx.shots[0], "distilled-int8", {"first": "a.png"})
    assert "50c" not in g_ltx_plain
    g_ltx_cam = ltx25.build_job(p_ltx, p_ltx.shots[1], "distilled-int8", {"first": "a.png"})
    assert g_ltx_cam["50c"]["class_type"] == "LoraLoaderModelOnly"
    assert g_ltx_cam["50c"]["inputs"]["lora_name"] == "ltx25_crane_up.safetensors"
    assert g_ltx_cam["50c"]["inputs"]["strength_model"] == 0.75
    assert g_ltx_cam["17"]["inputs"]["model"] == ["50c", 0]


def test_2d_staging_cutout_preserves_interior_white_and_stages_photo(tmp_path):
    _, pdir = _make_project(tmp_path)
    # 1. Flood-fill dış beyazı temizler, ürünün içindeki beyaz daireyi korur
    with Image.open(pdir / "04_assets/references/urun.png") as raw:
        cut, method = staging.cutout_product_image(raw, mode="auto", tolerance=36, feather=0.5)
    assert method == "flood_fill"
    assert cut.getpixel((2, 2))[3] == 0          # dış köşe şeffaf
    assert cut.getpixel((130, 130))[3] > 230     # ürünün içindeki beyaz daire opak kaldı!

    # 2. Şeffaf PNG mevcut alfayı korur
    tp = _make_product_img(pdir / "04_assets/references/transp.png", transparent=True)
    with Image.open(tp) as raw_t:
        _, method_t = staging.cutout_product_image(raw_t, mode="auto")
    assert method_t == "existing_alpha"

    # 3. Tam 2D sahneleme -> layout + mask + shadow + <obj_1> + lock/restore Photo kaydı
    res = staging.stage_product_2d(
        pdir,
        product_ref="04_assets/references/urun.png",
        photo_id="sahne_hero",
        backdrop="warm_oak",
        scale=0.55,
        rotation=8.0,
        director={"bundle": "etsy_warm_editorial"},
        lock_product=True,
    )
    assert res["photo_id"] == "sahne_hero"
    assert (pdir / res["layout"]).is_file()
    assert (pdir / res["mask"]).is_file()
    assert (pdir / res["shadow"]).is_file()
    t, l, b, r = res["bbox"]
    assert 0 <= t < b <= 1000 and 0 <= l < r <= 1000
    proj = load_project(pdir)
    ph = next(p for p in proj.photos if p.id == "sahne_hero")
    assert ph.lock == [res["mask"]]
    assert ph.restore is not None and ph.restore.shadow == res["shadow"]
    assert ph.boxes and len(ph.boxes) == 1
    assert ph.director and ph.director.get("lighting") == "window_diffused"


def test_miniapps_discovery_and_all_recipe_types(tmp_path):
    ws, pdir = _make_project(tmp_path)
    apps = miniapps.list_miniapps(ws.root)
    assert len(apps) >= 12
    ids = {a["id"] for a in apps}
    assert {"bullet_time_360", "crash_zoom_reveal", "ab_hook_trio", "studio_relight_pack", "outpaint_9x16"} <= ids

    # Özel _workflows mini-app (comfy tarif türü) keşfi ve uygulanması
    custom_dir = ws.root / "_workflows" / "my_vfx"
    custom_dir.mkdir(parents=True)
    (custom_dir / "app.json").write_text(json.dumps({
        "id": "my_vfx", "name": "Özel Comfy VFX", "category": "vfx", "kind": "comfy",
        "description": "Özel test grafı",
        "inputs": [{"key": "title", "label": "Başlık", "type": "text", "required": True}],
        "recipe": {"type": "comfy"},
    }), encoding="utf-8")
    (custom_dir / "comfy_api.json").write_text(json.dumps({"1": {"inputs": {"text": "{{title}}"}}}), encoding="utf-8")
    assert any(a["id"] == "my_vfx" and a["source"] == "custom" for a in miniapps.list_miniapps(ws.root))

    r_comfy = miniapps.apply_miniapp(pdir, "my_vfx", {"title": "hello_vfx"}, workspace_dir=ws.root)
    assert r_comfy["exported_comfy"]
    exported = json.loads((pdir / r_comfy["exported_comfy"]).read_text(encoding="utf-8"))
    assert exported["1"]["inputs"]["text"] == "hello_vfx"

    # 1) A/B 3 Hook Paketi -> 3 ayrı shot
    r_hooks = miniapps.apply_miniapp(pdir, "ab_hook_trio", {"first": "04_assets/keyframes/hero.png"}, workspace_dir=ws.root)
    assert len(r_hooks["created_shots"]) == 3

    # 2) 4'lü Işık Stüdyosu -> 4 fotoğraf
    r_relight = miniapps.apply_miniapp(pdir, "studio_relight_pack", {"layout": "04_assets/keyframes/hero.png"}, workspace_dir=ws.root)
    assert len(r_relight["created_photos"]) == 4

    # 3) 9:16 Outpaint -> 0 CU padded canvas + lock mask + fotoğraf
    r_outpaint = miniapps.apply_miniapp(
        pdir, "outpaint_9x16",
        {"image": "04_assets/keyframes/hero.png", "target_aspect": "9:16"},
        workspace_dir=ws.root,
    )
    assert len(r_outpaint["created_photos"]) == 1
    proj = load_project(pdir)
    op = next(p for p in proj.photos if p.id == r_outpaint["created_photos"][0])
    assert op.layout and (pdir / op.layout).is_file()
    with Image.open(pdir / op.layout) as op_im:
        assert op_im.size == (768, 1344)

    # 4) Bullet-Time 360 (render_and_shot) -> 4 Blender render + Kategori B kilitli control shot
    r_bt = miniapps.apply_miniapp(
        pdir, "bullet_time_360",
        {"scene": "sahne", "ref": "04_assets/keyframes/hero.png", "camera_preset": "bullet_freeze"},
        workspace_dir=ws.root,
    )
    assert len(r_bt["created_renders"]) == 4 and len(r_bt["created_shots"]) == 1
    proj2 = load_project(pdir)
    assert any(r.camera_preset == "bullet_freeze" for r in proj2.renders)
    bt_shot = next(s for s in proj2.shots if s.id == r_bt["created_shots"][0])
    assert bt_shot.mode == "control" and bt_shot.composite is not None


def test_http_api_mcp_and_packaged_resources(tmp_path):
    ws, _ = _make_project(tmp_path)
    app = App(ws.root)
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
        st, cat = req("GET", "/api/director/catalog")
        assert st == 200 and len(cat["camera_motions"]) == 20

        st, comp = req("POST", "/api/director/compose", {"prompt": "Tabletop", "director": {"bundle": "anamorphic_cinema"}, "kind": "video"})
        assert st == 200 and "anamorphic" in comp["clause"].lower()

        st, sm = req("GET", "/api/staging/meta")
        assert st == 200 and len(sm["backdrops"]) >= 6

        st, cut = req("POST", "/api/projects/demo/staging/cutout", {"source_ref": "04_assets/references/urun.png"})
        assert st == 200 and cut["cutout"]["path"].endswith("_cutout.png")

        st, stg = req("POST", "/api/projects/demo/staging/apply", {"product_ref": "04_assets/references/urun.png", "photo_id": "api_stage"})
        assert st == 200 and stg["staged"]["photo_id"] == "api_stage"

        st, ma = req("GET", "/api/miniapps")
        assert st == 200 and len(ma["apps"]) >= 12

        st, ap = req("POST", "/api/projects/demo/miniapps/crash_zoom_reveal/apply", {"inputs": {"first": "04_assets/keyframes/hero.png"}})
        assert st == 200 and len(ap["applied"]["created_shots"]) == 1
    finally:
        srv.shutdown()
        srv.server_close()

    # MCP araçları (37 araç, kredi-güvenliği adlandırma kuralına tam uyum)
    names = {t["name"] for t in TOOLS}
    assert {"director_catalog", "compose_director_prompt", "stage_product_2d", "list_miniapps", "apply_miniapp"} <= names
    for t in TOOLS:
        low = t["name"].lower()
        assert not any(bad in low for bad in ("generate", "start", "run")), f"kredi güvenliği ihlali: {t['name']}"

    tools = Tools(ws)
    ok, r1 = call_tool(tools, "director_catalog", {})
    assert ok and len(r1["camera_motions"]) == 20
    ok, r2 = call_tool(tools, "stage_product_2d", {"project": "demo", "product_ref": "04_assets/references/urun.png", "photo_id": "mcp_stage"})
    assert ok and r2["photo_id"] == "mcp_stage"
    ok, r3 = call_tool(tools, "apply_miniapp", {"project": "demo", "app_id": "day_to_night_timelapse", "inputs": {"first": "04_assets/keyframes/hero.png"}})
    assert ok and len(r3["created_shots"]) == 1

    # PyInstaller paket kaynak listesi tüm 12 yerleşik mini-app'i içermeli
    res_list = cli.packaged_resources()
    wf_files = [r for r in res_list if r.startswith("workflows/")]
    assert len(wf_files) >= 12
