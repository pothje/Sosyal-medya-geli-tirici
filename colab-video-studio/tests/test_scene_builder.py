"""Faz 2 testleri: MiniMax H3 coklu referans, Wan VACE (Apache-2.0) ve Scene Builder."""
import http.client
import io
import json
import threading

import pytest
from PIL import Image

from studio.adapters import minimax_h3 as h3
from studio.adapters import wan_vace
from studio.bundle import make_plan
from studio.library import AssetLibrary
from studio.project import PROJECT_FILE, Project, load_project
from studio.scene_builder import AssetSlotPick, SceneSpec, apply_scene_to_project, compile_scene
from studio.server import App, Doctor, make_server


def _png(color=(120, 160, 210), size=(64, 64)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color=color).save(buf, format="PNG")
    return buf.getvalue()


def _make_png(path, color=(120, 160, 210), size=(64, 64)):
    path.write_bytes(_png(color=color, size=size))
    return path


class FakeDoctor(Doctor):
    def __init__(self):
        pass

    def report(self, fresh=False):
        return {"colab": {"found": True, "logged_in": True, "balance": 100.0}, "blender": {"found": False},
                "ffmpeg": {"found": True}}


class Client:
    def __init__(self, port, token):
        self.port, self.token = port, token

    def json(self, method, path, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"X-Studio-Token": self.token}
        data = json.dumps(body).encode("utf-8") if body is not None else None
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        payload = r.read()
        conn.close()
        return r.status, json.loads(payload)


def _seed_library(root):
    lib = AssetLibrary(root)
    c = lib.create_asset("characters", "Ayla", description="Genç kadın", visual_characteristics={"identity_anchor": "auburn wavy hair, cream knit sweater"})
    c = lib.add_reference(c["id"], "front.png", io.BytesIO(_png((210, 140, 110))), len(_png((210, 140, 110))), slot="front")
    p = lib.create_asset("products", "Noel Köyü 520", description="520 parça puzzle", visual_characteristics={"identity_anchor": "520pc glowing Christmas village puzzle"})
    p = lib.add_reference(p["id"], "art.png", io.BytesIO(_png((50, 90, 160))), len(_png((50, 90, 160))), slot="artwork")
    e = lib.create_asset("environments", "Meşe Oda", visual_characteristics={"identity_anchor": "warm oak tabletop cozy living room"})
    e = lib.add_reference(e["id"], "room.png", io.BytesIO(_png((160, 130, 90))), len(_png((160, 130, 90))), slot="wide_establishing")
    l = lib.create_asset("lighting", "Altın Saat", visual_characteristics={"identity_anchor": "warm golden afternoon window light"})
    l = lib.add_reference(l["id"], "sun.png", io.BytesIO(_png((240, 200, 110))), len(_png((240, 200, 110))), slot="key_light")
    return lib, c, p, e, l


# -- MiniMax H3 coklu referans ------------------------------------------------
def test_h3_multi_ref_graph_and_validation(tmp_path):
    d = tmp_path / "h3_multi"
    (d / "04_assets" / "references").mkdir(parents=True)
    (d / "04_assets" / "blender_graybox").mkdir(parents=True)
    (d / "04_assets" / "audio").mkdir(parents=True)
    for fn in ("c1.png", "p1.png", "e1.png"):
        (d / "04_assets" / "references" / fn).write_bytes(_png())
    (d / "04_assets" / "blender_graybox" / "mot.mp4").write_bytes(b"MP4DATA")
    (d / "04_assets" / "audio" / "voice.wav").write_bytes(b"RIFFWAVE")

    proj_raw = {
        "project": "h3_multi", "model": "minimax_h3", "width": 768, "height": 1344,
        "shots": [{
            "id": "m1", "mode": "ref",
            "ref": "c1.png", "refs": ["p1.png", "e1.png"],
            "ref_videos": ["mot.mp4"], "ref_audios": ["voice.wav"],
            "ref_image_size": "max",
            "prompt": "Woman <Picture 1> places puzzle <Picture 2> in room <Picture 3> following <Video 1> with <Audio 1>.",
        }],
    }
    (d / PROJECT_FILE).write_text(json.dumps(proj_raw), encoding="utf-8")
    p = load_project(d)
    assert h3.validate(p) == []

    # Eksik <Picture 3> etiketi dogrulamada yakalanir
    bad = Project.model_validate({**proj_raw, "shots": [{**proj_raw["shots"][0], "prompt": "Only <Picture 1> and <Picture 2> <Video 1> <Audio 1>"}]})
    assert any("<Picture 3>" in e for e in h3.validate(bad))

    plan = make_plan(d, p)
    g = plan.jobs[0].graph
    n6 = g["6"]["inputs"]
    assert g["6"]["class_type"] == "MiniMaxH3ReferenceToVideo"
    assert n6["ref_image_size"] == "max"
    assert n6["ref_images.ref_image_0"] == ["5", 0]
    assert n6["ref_images.ref_image_1"] == ["51", 0]
    assert n6["ref_images.ref_image_2"] == ["52", 0]
    assert n6["ref_videos.ref_video_0"] == ["61", 0]
    assert n6["ref_audios.ref_audio_0"] == ["70", 0]
    assert g["70"]["class_type"] == "LoadAudio"
    assert set(plan.jobs[0].inputs.keys()) == {"ref", "ref_1", "ref_2", "ref_video_0", "ref_audio_0"}


# -- Wan VACE (Apache-2.0) ----------------------------------------------------
def test_wan_vace_ref_control_and_mask_graph():
    assert wan_vace.MANIFEST["license"]["name"] == "Apache-2.0"
    assert wan_vace.MANIFEST["license"]["warning"] == ""

    p = Project.model_validate({
        "project": "vace_demo", "model": "wan_vace", "width": 720, "height": 1280,
        "shots": [
            {"id": "v1", "mode": "ref", "ref": "board.png", "prompt": "cinematic puzzle scene"},
            {"id": "v2", "mode": "control", "control": "depth.mp4", "ref": "board.png", "mask": "mask.mp4", "prompt": "table orbit"},
        ],
    })
    assert wan_vace.validate(p) == []

    g1 = wan_vace.build_job(p, p.shots[0], "fp8-cast", {"ref": "board.png"})
    assert g1["1"]["inputs"]["weight_dtype"] == "fp8_e4m3fn"
    assert g1["9"]["class_type"] == "WanVaceToVideo"
    assert g1["9"]["inputs"]["reference_image"] == ["7", 0]
    assert g1["12"] == {"class_type": "TrimVideoLatent", "inputs": {"samples": ["11", 0], "trim_amount": ["9", 3]}}

    g2 = wan_vace.build_job(p, p.shots[1], "fp16", {"control": "depth.mp4", "ref": "board.png", "mask": "mask.mp4"})
    assert g2["1"]["inputs"]["weight_dtype"] == "default"
    assert g2["9"]["inputs"]["control_video"] == ["31", 0]
    assert g2["9"]["inputs"]["control_masks"] == ["37", 0]
    assert g2["35"]["class_type"] == "LoadVideo" and g2["37"]["class_type"] == "ImageToMask"
    assert len(wan_vace.files_for("fp8-cast", p, p.shots)) == 3


# -- Scene Builder (Multi-Engine + Direct H3 + Direct Wan VACE) ---------------
def test_scene_builder_multi_engine_and_direct_modes(project_dir, tmp_path):
    lib, c, p_asset, env, lgt = _seed_library(tmp_path / "_library")

    # 1) Cok-Motorlu Hibrit (FLUX 3 Klein + LTX-2.5)
    spec_hybrid = SceneSpec(
        id="hero_01", name="Hero Vitrin",
        pipeline_mode="multi_engine", target_model="ltx25",
        main_character=AssetSlotPick(asset_id=c["id"]),
        main_product=AssetSlotPick(asset_id=p_asset["id"]),
        environment=AssetSlotPick(asset_id=env["id"]),
        lighting=AssetSlotPick(asset_id=lgt["id"]),
        action_prompt="Ayla places the last puzzle piece and smiles warmly.",
        camera_movement="slow_push_in", motion_intensity="subtle", duration_s=5.0,
    )
    prev = compile_scene(spec_hybrid, lib)
    assert prev["slot_budget"]["used"] == 4
    assert prev["has_protected_product"] is True
    assert "<ref_image_0>" in prev["compiled_photo_prompt"]
    assert "<ref_image_3>" in prev["compiled_photo_prompt"]

    res1 = apply_scene_to_project(spec_hybrid, lib, project_dir, "demo", switch_project_model=True)
    assert res1["photo_id"] == "kf_hero_01" and res1["shot_id"] == "sb_hero_01"
    loaded = load_project(project_dir)
    assert loaded.model == "ltx25"
    assert any(ph.id == "kf_hero_01" and len(ph.refs) == 3 for ph in loaded.photos)
    assert any(sh.id == "sb_hero_01" and sh.mode == "i2v" and sh.first == "04_assets/keyframes/kf_hero_01.png" for sh in loaded.shots)
    assert len(loaded.scenes) == 1

    # 2) Dogrudan MiniMax H3 Coklu-Ref (4 referans -> <Picture 1..4>)
    spec_h3 = SceneSpec(
        id="h3_test", name="H3 Ref Testi",
        pipeline_mode="direct_ref", target_model="minimax_h3",
        main_character=AssetSlotPick(asset_id=c["id"]),
        main_product=AssetSlotPick(asset_id=p_asset["id"]),
        environment=AssetSlotPick(asset_id=env["id"]),
        lighting=AssetSlotPick(asset_id=lgt["id"]),
        action_prompt="Ayla holds up the finished puzzle box.",
        duration_s=5.2,
    )
    prev_h3 = compile_scene(spec_h3, lib)
    assert all(f"<Picture {i}>" in prev_h3["compiled_video_prompt"] for i in range(1, 5))
    assert any("Lisans" in w for w in prev_h3["warnings"])

    apply_scene_to_project(spec_h3, lib, project_dir, "demo", switch_project_model=True)
    # Eski ltx25 i2v shot'i temizleyip yalniz h3 shot'i dogrulayalim
    raw = json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))
    raw["shots"] = [s for s in raw["shots"] if s["id"] == "sb_h3_test"]
    (project_dir / PROJECT_FILE).write_text(json.dumps(raw), encoding="utf-8")
    p_h3 = load_project(project_dir)
    assert h3.validate(p_h3) == []
    plan_h3 = make_plan(project_dir, p_h3)
    assert "ref_images.ref_image_3" in plan_h3.jobs[0].graph["6"]["inputs"]

    # 3) Dogrudan Wan VACE (Apache-2.0) -> coklu gorselden refboard PNG uretir
    spec_vace = SceneSpec(
        id="vace_test", name="VACE Testi",
        pipeline_mode="direct_ref", target_model="wan_vace",
        main_character=AssetSlotPick(asset_id=c["id"]),
        main_product=AssetSlotPick(asset_id=p_asset["id"]),
        action_prompt="Slow dolly around the wooden puzzle.",
        duration_s=5.0,
    )
    apply_scene_to_project(spec_vace, lib, project_dir, "demo", switch_project_model=True)
    raw = json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))
    raw["shots"] = [s for s in raw["shots"] if s["id"] == "sb_vace_test"]
    (project_dir / PROJECT_FILE).write_text(json.dumps(raw), encoding="utf-8")
    p_vace = load_project(project_dir)
    assert wan_vace.validate(p_vace) == []
    assert (project_dir / p_vace.shots[0].ref).is_file()
    assert "refboard.png" in p_vace.shots[0].ref


def test_scene_builder_http_endpoints(project_dir, tmp_path):
    ui = tmp_path / "_ui"
    ui.mkdir()
    (ui / "index.html").write_text("<html>studio</html>", encoding="utf-8")
    app = App(tmp_path, ui_dir=ui, runners={}, doctor=FakeDoctor())
    lib, c, p_asset, _, _ = _seed_library(app.library.root)
    server = make_server(app, 0)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        cli = Client(server.server_address[1], app.token)
        st, meta = cli.json("GET", "/api/scene-builder/meta")
        assert st == 200 and "camera_presets" in meta and "pipeline_modes" in meta

        scene_payload = {
            "id": "api_s1", "name": "API Sahne", "pipeline_mode": "multi_engine", "target_model": "wan22",
            "main_character": {"asset_id": c["id"]},
            "main_product": {"asset_id": p_asset["id"]},
            "action_prompt": "Warm tabletop scene",
        }
        st, prev = cli.json("POST", "/api/projects/demo/scenes/preview", {"scene": scene_payload})
        assert st == 200 and prev["slot_budget"]["used"] == 2

        st, applied = cli.json("POST", "/api/projects/demo/scenes/apply", {"scene": scene_payload, "switch_project_model": True})
        assert st == 200 and applied["result"]["shot_id"] == "sb_api_s1"
        assert applied["detail"]["project"]["model"] == "wan22"

        st, after_del = cli.json("DELETE", "/api/projects/demo/scenes/api_s1")
        assert st == 200 and after_del["project"]["scenes"] == []
    finally:
        server.shutdown()
        server.server_close()


def test_scene_builder_guardrails_dedup_text_only_scale_and_grid_bleed(tmp_path):
    """SHA-256 tekillestirme, metin-oncelikli isik/kamera, olcek zehirlenmesi, Grid Bleed ve >5 ref uyarilari."""
    lib = AssetLibrary(tmp_path / "_lib_guard")
    same_img = _png((140, 120, 100))

    # 1) Ayni SHA-256 gorseli urun + ortam + isikta paylasiliyor -> tek slot kullanilmali, metin korunmali
    prod = lib.create_asset("products", "Yilbasi Yapboz", visual_characteristics={"identity_anchor": "252pc vertical puzzle"})
    prod = lib.add_reference(prod["id"], "hero.png", io.BytesIO(same_img), len(same_img), slot="hero_view")
    prod = lib.add_reference(prod["id"], "macro_2mm.png", io.BytesIO(_png((11, 22, 33))), len(_png((11, 22, 33))), slot="macro_only")
    macro_ref_id = prod["references"][-1]["id"]

    env = lib.create_asset("environments", "Ceviz Salon", visual_characteristics={"identity_anchor": "oiled walnut tabletop"})
    env = lib.add_reference(env["id"], "dup_env.png", io.BytesIO(same_img), len(same_img), slot="table_surface")

    # Metin-oncelikli kamera (0 gorsel, sadece identity_anchor) -> eksik gorsel uyarisi VERMEMELI ama prompta girmeli
    cam = lib.create_asset("camera", "50mm 45 Derece", visual_characteristics={"identity_anchor": "50mm medium-format 45-degree tabletop framing"})

    # Ham turnaround sheet -> Grid Bleed uyarisi tetiklemeli
    ch = lib.create_asset("characters", "Elena", visual_characteristics={"identity_anchor": "wavy chestnut hair woman"})
    ch = lib.add_reference(ch["id"], "elena_3panel.png", io.BytesIO(_png((200, 180, 160))), len(_png((200, 180, 160))), slot="turnaround_sheet")

    spec = SceneSpec(
        id="guard_01", name="Genis Salon Hero",
        pipeline_mode="photo_only", target_model="ltx25",
        main_character=AssetSlotPick(asset_id=ch["id"]),
        main_product=AssetSlotPick(asset_id=prod["id"]),
        environment=AssetSlotPick(asset_id=env["id"]),
        camera=AssetSlotPick(asset_id=cam["id"]),
        action_prompt="Wide sunlit dining table family scene with puzzle and gift box.",
    )
    prev = compile_scene(spec, lib)
    # prod + ch = 2 unique visual slots (env deduped, cam text-only)
    assert prev["slot_budget"]["used"] == 2
    assert any("tekilleştirildi" in w for w in prev["warnings"])
    assert any("Grid Bleed" in w for w in prev["warnings"])
    assert not any("henüz yüklenmiş referans görsel yok" in w for w in prev["warnings"])
    assert "50mm medium-format 45-degree tabletop framing" in prev["compiled_photo_prompt"]
    assert "oiled walnut tabletop" in prev["compiled_photo_prompt"].lower()

    # 2) Makro referans genis sahnede secilirse Olcek Zehirlenmesi uyarisi vermeli, makro sahnede vermemeli
    spec_wide_macro = SceneSpec(
        id="scale_bad", name="Genis Masa",
        pipeline_mode="photo_only",
        main_product=AssetSlotPick(asset_id=prod["id"], ref_id=macro_ref_id),
        action_prompt="Wide living room table with gift box and mug.",
    )
    prev_bad = compile_scene(spec_wide_macro, lib)
    assert any("Ölçek Zehirlenmesi" in w for w in prev_bad["warnings"])

    spec_true_macro = SceneSpec(
        id="scale_ok", name="2mm Makro Detay",
        pipeline_mode="photo_only",
        main_product=AssetSlotPick(asset_id=prod["id"], ref_id=macro_ref_id),
        action_prompt="Extreme macro close-up of 2mm cardboard interlocking edge.",
    )
    prev_ok = compile_scene(spec_true_macro, lib)
    assert not any("Ölçek Zehirlenmesi" in w for w in prev_ok["warnings"])


def test_slice_asset_sheets_3panel_and_2x2(tmp_path):
    """3-panelli karakter sheet ve 2x2 prop sheet koyu bolme cizgilerini temizleyerek kirpar."""
    import importlib.util
    from pathlib import Path
    script = Path(__file__).resolve().parent.parent / "tools" / "blender_modeling" / "slice_asset_sheets.py"
    spec = importlib.util.spec_from_file_location("slice_asset_sheets", script)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    # 3-panel neutral gray sheet (900x400) with 6px dark dividers at x=300 and x=600
    im3 = Image.new("RGB", (900, 400), color=(220, 220, 220))
    for x in list(range(297, 303)) + list(range(597, 603)):
        for y in range(400):
            im3.putpixel((x, y), (20, 20, 20))
    p3 = tmp_path / "sheet3.png"
    im3.save(p3)
    out3 = mod.slice_sheet(p3, tmp_path / "out3", mode="3panel", prefix="elena")
    assert [p.name for p in out3] == ["elena_front.png", "elena_back.png", "elena_closeup.png"]
    for p in out3:
        with Image.open(p) as c:
            assert c.getpixel((0, c.height // 2))[0] > 180
            assert c.getpixel((c.width - 1, c.height // 2))[0] > 180

    # 2x2 sheet (600x600) with center dark cross
    im4 = Image.new("RGB", (600, 600), color=(215, 215, 215))
    for i in range(298, 302):
        for j in range(600):
            im4.putpixel((i, j), (15, 15, 15))
            im4.putpixel((j, i), (15, 15, 15))
    p4 = tmp_path / "sheet4.png"
    im4.save(p4)
    out4 = mod.slice_sheet(p4, tmp_path / "out4", mode="2x2", prefix="mug")
    assert [p.name for p in out4] == ["mug_front.png", "mug_side.png", "mug_rear.png", "mug_top_3q.png"]


def test_library_project_schema_ingest_and_brand_kit_sync(tmp_path):
    from studio import mcp_server
    from studio.server import Workspace

    ui = tmp_path / "_ui"
    ui.mkdir()
    (ui / "index.html").write_text("<html>studio</html>", encoding="utf-8")
    ws = Workspace(tmp_path)
    ws.create("alpha_puzzle", model="flux3_klein", width=1024, height=1024)
    ws.create("library_brand_kit", model="flux3_klein", width=1024, height=1024)

    app = App(tmp_path, ui_dir=ui, runners={}, doctor=FakeDoctor())
    lib = app.library

    # 1) 0 CU V3.1 urun renderlarini _library/products/ altina aktar
    src_art = _make_png(tmp_path / "art.png", (180, 90, 40))
    src_pair = _make_png(tmp_path / "pair.png", (210, 200, 185))
    src_puz = _make_png(tmp_path / "puz.png", (60, 90, 160))
    src_box = _make_png(tmp_path / "box.png", (240, 240, 240))
    prd = lib.ingest_v3_product(
        project_dir=tmp_path / "alpha_puzzle",
        project_name="alpha_puzzle",
        name="Alpha Cat 520pc V3",
        artwork_path=src_art,
        renders_map={
            "ref_pair": (src_pair, "other", "Studio Ref Pair"),
            "ref_puzzle": (src_puz, "pieces", "Studio Puzzle"),
            "ref_box": (src_box, "box", "Studio Box"),
        },
        bboxes={"puzzle": [295, 188, 826, 803], "box": [276, 708, 482, 890]},
    )
    assert prd["scope"] == "project"
    assert prd["image_count"] == 4
    assert "alpha_puzzle" in prd["associated_projects"]
    assert prd["deterministic_protection"]["enabled"] is True

    # 2) Global marka karakter + ortam + isik olustur (bootstrap eslesmeli)
    clara = lib.create_asset(
        "characters", "Clara Brand",
        scope="global",
        associated_projects=["alpha_puzzle"],
        soul_identity={"trigger_word": "sks_clara_test"},
        visual_characteristics={
            "identity_anchor": "sks_clara_test woman in cream cashmere sweater",
            "extra": {
                "bootstrap_refs_json": json.dumps([
                    {
                        "photo_id": "kit_clara_sheet",
                        "slot": "character_sheet",
                        "caption": "Clara 3-Panel Sheet",
                        "set_default": True,
                        "panels": [
                            {"slot": "face_closeup", "caption": "Col 1 Portrait", "range": [0.0, 0.39]},
                            {"slot": "full_body", "caption": "Col 2 Full Body", "range": [0.39, 0.70]},
                            {"slot": "back", "caption": "Col 3 Back", "range": [0.70, 1.0]},
                        ],
                    },
                ])
            },
        },
    )
    env = lib.create_asset(
        "environments", "Sunlit Travertine",
        scope="global",
        visual_characteristics={
            "identity_anchor": "warm honed Roman travertine table with diffused window light",
            "extra": {"bootstrap_photo_id": "kit_env_trav", "bootstrap_slot": "wide"},
        },
    )
    lgt = lib.create_asset(
        "lighting", "Etsy 5200K Daylight",
        scope="global",
        associated_projects=["alpha_puzzle"],
        visual_characteristics={
            "identity_anchor": "bright 5200K morning window light from camera left",
            "extra": {"bootstrap_photo_id": "kit_env_trav", "bootstrap_slot": "soft_daylight"},
        },
    )

    # Kapsam (scope) filtresi dogru ayiriyor mu?
    only_proj = lib.list_assets(scope="project")
    only_glob = lib.list_assets(scope="global")
    assert [a["id"] for a in only_proj["assets"]] == [prd["id"]]
    assert {a["id"] for a in only_glob["assets"]} == {clara["id"], env["id"], lgt["id"]}

    # Brand Kit gorselleri uretilmis gibi keyframes'e yaz -> 1-tik sync + 3-sutun oto-kirpma
    kit_kf = tmp_path / "library_brand_kit" / "04_assets" / "keyframes"
    kit_kf.mkdir(parents=True, exist_ok=True)
    sheet_im = Image.new("RGB", (300, 168), (58, 58, 60))
    sheet_im.paste(Image.new("RGB", (117, 168), (190, 140, 110)), (0, 0))
    sheet_im.paste(Image.new("RGB", (93, 168), (120, 155, 190)), (117, 0))
    sheet_im.paste(Image.new("RGB", (90, 168), (110, 165, 130)), (210, 0))
    sheet_im.save(kit_kf / "kit_clara_sheet.png", format="PNG")
    _make_png(kit_kf / "kit_env_trav.png", (235, 225, 210))

    server = make_server(app, 0)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        cli = Client(server.server_address[1], app.token)
        # REST: Sync Brand Kit (1 Master Sheet + 3 oto-kirpilan panel + 2 env/lgt = 6 ref)
        st, sync_res = cli.json("POST", "/api/library/sync-brand-kit", {"project": "library_brand_kit"})
        assert st == 200 and sync_res["synced_count"] == 6 and sync_res["missing_count"] == 0
        clara_now = lib.get_asset(clara["id"])
        assert clara_now["image_count"] == 4  # 1 master sheet + 3 auto-cropped panels
        assert {r["slot"] for r in clara_now["references"]} == {"character_sheet", "face_closeup", "full_body", "back"}

        # REST: env'i alpha_puzzle projesine ata ve proje semasini kontrol et
        st, link_res = cli.json("POST", f"/api/library/{env['id']}/projects", {"project": "alpha_puzzle", "assign": True})
        assert st == 200 and "alpha_puzzle" in link_res["asset"]["associated_projects"]
        sch = link_res["schema"]
        assert sch["project"] == "alpha_puzzle"
        assert sch["core_ready"] == 3 and sch["core_total"] == 3
        assert sch["project_specific_count"] == 1 and sch["global_assigned_count"] == 3

        st, sch2 = cli.json("GET", "/api/library/project-schema/alpha_puzzle")
        assert st == 200 and sch2["readiness_score"] == sch["readiness_score"]

        # MCP araclarinin hepsi calisiyor mu (eski search/q hatasi da duzeldi)
        tools = mcp_server.Tools(app.ws, library_dir=app.library.root)
        ok, mcp_list = mcp_server.call_tool(tools, "list_library", {"search": "clara", "scope": "global", "project": "alpha_puzzle"})
        assert ok and len(mcp_list["assets"]) == 1 and mcp_list["assets"][0]["id"] == clara["id"]
        ok, mcp_sch = mcp_server.call_tool(tools, "project_library_schema", {"project": "alpha_puzzle"})
        assert ok and mcp_sch["core_ready"] == 3
    finally:
        server.shutdown()
        server.server_close()

    # 3) Library-First SceneBuilder: layout_asset_id + extra_ref_ids + temiz FLUX 3 prompt (0 lint uyarisi!)
    from studio.lint import lint_project, project_errors

    ref_pair = next(r["id"] for r in prd["references"] if r["caption"] == "Studio Ref Pair")
    ref_puz = next(r["id"] for r in prd["references"] if r["caption"] == "Studio Puzzle")
    ref_box = next(r["id"] for r in prd["references"] if r["caption"] == "Studio Box")
    spec = SceneSpec(
        id="lib_first_hero",
        name="Library First Hero",
        pipeline_mode="photo_only",
        layout_asset_id=prd["id"],
        layout_ref_id=ref_pair,
        main_product=AssetSlotPick(asset_id=prd["id"], ref_id=ref_puz, extra_ref_ids=[ref_box]),
        main_character=AssetSlotPick(asset_id=clara["id"]),
        environment=AssetSlotPick(asset_id=env["id"]),
        lighting=AssetSlotPick(asset_id=lgt["id"]),
        action_prompt="Bright editorial tabletop photograph of a 520-piece puzzle with natural window light.",
        boxes=[{"bbox": [295, 188, 826, 803], "desc": "completed puzzle"}],
        megapixels=1.0,
        upscale=1.0,
    )
    applied = apply_scene_to_project(spec, lib, tmp_path / "alpha_puzzle", "alpha_puzzle", switch_project_model=False)
    prompt = applied["compiled"]["compiled_photo_prompt"]
    assert "<ref_image_0>" in prompt and "<ref_image_1>" in prompt and "<ref_image_2>" in prompt and "<obj_1>" in prompt
    assert "sks_clara_test" in prompt
    assert "Photorealistic" not in prompt and "no artificial" not in prompt

    loaded = load_project(tmp_path / "alpha_puzzle")
    assert project_errors(loaded) == []
    assert lint_project(loaded) == []
    assert loaded.photos[0].megapixels == 1.0 and loaded.photos[0].upscale == 1.0
    # env ve lgt ayni kit_env_trav.png SHA-256'sini paylastigindan tekillestirilir (4 benzersiz ref + lgt metin yonu)
    assert len(loaded.photos[0].refs) == 4
    assert "5200K morning window light" in prompt

    # 4) 3-panel kolaj sizmasini onleme (prefer_single_view) + @handle cozumleme + Soul HEX paleti
    lib.update_asset(clara["id"], {"visual_characteristics": {"extra": {"handle": "@clara_test"}}})
    lib.update_asset(env["id"], {"visual_characteristics": {"palette": ["#FAF6EF", "#C89B5B"], "extra": {"handle": "@trav_test"}}})
    spec_handle = SceneSpec(
        id="handle_single_check",
        name="Handle & Single View Check",
        pipeline_mode="photo_only",
        main_character=AssetSlotPick(asset_id="@clara_test"),
        environment=AssetSlotPick(asset_id="@trav_test"),
        action_prompt="Editorial daylight scene checking single-view selection and color harmony.",
    )
    comp_h = compile_scene(spec_handle, lib)
    # Clara'nin default_ref_id'si character_sheet (3-panel) olmasina ragmen photo_only modunda tekil face_closeup secilmeli!
    clara_rm = next(rm for rm in comp_h["reference_map"] if rm["role"] == "main_character")
    assert clara_rm["ref_slot"] == "face_closeup"
    assert "@clara_test" in comp_h["compiled_photo_prompt"]
    assert "#FAF6EF" in comp_h["compiled_photo_prompt"] and "#C89B5B" in comp_h["compiled_photo_prompt"]

    # 5) Tek Yuz Kurali uyarisi: ayni karakter icin face_closeup + side (2 yuz) verilirse uyarir, face_closeup + full_body (kafasiz) uyarmaz!
    clara_after = lib.add_reference_from_path(clara["id"], _make_png(tmp_path / "clara_side.png", (180, 150, 130)), slot="side", caption="Side")
    r_face = next(r["id"] for r in clara_after["references"] if r["slot"] == "face_closeup")
    r_side = next(r["id"] for r in clara_after["references"] if r["slot"] == "side")
    r_body = next(r["id"] for r in clara_after["references"] if r["slot"] == "full_body")
    comp_two_faces = compile_scene(
        SceneSpec(
            id="dup_face_check", name="Dup Face", pipeline_mode="photo_only",
            main_character=AssetSlotPick(asset_id="@clara_test", ref_id=r_face, extra_ref_ids=[r_side]),
            action_prompt="Checking single face guard.",
        ),
        lib,
    )
    assert any("Tek Yüz Kuralı" in w for w in comp_two_faces["warnings"])
    comp_face_plus_headless = compile_scene(
        SceneSpec(
            id="ok_face_body", name="OK Face Body", pipeline_mode="photo_only",
            main_character=AssetSlotPick(asset_id="@clara_test", ref_id=r_face, extra_ref_ids=[r_body]),
            action_prompt="Checking face plus headless body passes cleanly.",
        ),
        lib,
    )
    assert not any("Tek Yüz Kuralı" in w for w in comp_face_plus_headless["warnings"])


def test_schema_fixes_product_priority_single_face_3q_qwen21_and_ltx25_ingredients(project_dir, tmp_path):
    """4 sema duzeltmesi + saf siyah (#000000) LTX-2.5 Ingredients birlestirici dogrulamasi."""
    import importlib.util
    from pathlib import Path
    from studio.adapters import ltx25
    from studio.library import SoulIdentity
    from studio.scene_builder import GRID_SHEET_SLOTS, _FACE_SLOTS, _SHEET_SLOTS, _SINGLE_VIEW_PRIORITY

    # 1) GRID_SHEET_SLOTS == _SHEET_SLOTS (object_sheet, turnaround_sheet, ortho_sheet dahil)
    assert GRID_SHEET_SLOTS == _SHEET_SLOTS
    assert {"object_sheet", "turnaround_sheet", "ortho_sheet", "character_sheet", "product_sheet", "location_sheet"} <= GRID_SHEET_SLOTS
    # 2) Urun onceligi asla makro 'pieces' ile baslamaz; scale_pair -> hero_view -> artwork
    assert _SINGLE_VIEW_PRIORITY["products"][:3] == ("scale_pair", "hero_view", "artwork")
    assert "pieces" not in _SINGLE_VIEW_PRIORITY["products"]
    # 3) SoulIdentity lora_target qwen_image21 destekler
    si = SoulIdentity(trigger_word="sks_elena", lora_target="qwen_image21")
    assert si.lora_target == "qwen_image21"
    # 4) three_quarter yuz slotu olarak Tek Yuz Kurali kapsamina girer
    assert "three_quarter" in _FACE_SLOTS

    lib = AssetLibrary(tmp_path / "_lib_ing")
    # Urun: default_ref ham product_sheet, ek olarak pieces (makro) ve scale_pair var -> photo_only modunda scale_pair secmeli!
    prd = lib.create_asset("products", "Kış Yapbozu 252", visual_characteristics={"identity_anchor": "252pc winter village puzzle"})
    prd = lib.add_reference(prd["id"], "sheet.png", io.BytesIO(_png((100, 100, 100))), len(_png((100, 100, 100))), slot="product_sheet")
    prd = lib.add_reference(prd["id"], "pieces.png", io.BytesIO(_png((50, 60, 70))), len(_png((50, 60, 70))), slot="pieces")
    prd = lib.add_reference(prd["id"], "pair.png", io.BytesIO(_png((180, 160, 140))), len(_png((180, 160, 140))), slot="scale_pair")

    ch = lib.create_asset("characters", "Elena", visual_characteristics={"identity_anchor": "chestnut wavy hair woman"})
    ch = lib.add_reference(ch["id"], "face.png", io.BytesIO(_png((210, 160, 140))), len(_png((210, 160, 140))), slot="face_closeup")
    ch = lib.add_reference(ch["id"], "3q.png", io.BytesIO(_png((205, 155, 135))), len(_png((205, 155, 135))), slot="three_quarter")
    r_f = next(r["id"] for r in ch["references"] if r["slot"] == "face_closeup")
    r_3q = next(r["id"] for r in ch["references"] if r["slot"] == "three_quarter")

    env = lib.create_asset("environments", "Ceviz Oda", visual_characteristics={"identity_anchor": "empty sunlit dark walnut tabletop"})
    env = lib.add_reference(env["id"], "wide.png", io.BytesIO(_png((150, 120, 90))), len(_png((150, 120, 90))), slot="wide_establishing")

    # Urun tekil secim kontrolu + face_closeup + three_quarter Tek Yuz uyarisi
    comp_p = compile_scene(
        SceneSpec(
            id="prio_check", name="Geniş Masa", pipeline_mode="photo_only",
            main_product=AssetSlotPick(asset_id=prd["id"]),
            main_character=AssetSlotPick(asset_id=ch["id"], ref_id=r_f, extra_ref_ids=[r_3q]),
            action_prompt="Wide walnut table lifestyle shot.",
        ),
        lib,
    )
    prd_rm = next(rm for rm in comp_p["reference_map"] if rm["role"] == "main_product")
    assert prd_rm["ref_slot"] == "scale_pair"
    assert not any("Ölçek Zehirlenmesi" in w for w in comp_p["warnings"])
    assert any("Tek Yüz Kuralı" in w for w in comp_p["warnings"])

    # 5) LTX-2.5 direct_ref -> saf siyah (#000000) ingredients sheet + iki bolumlu prompt + >=121 kare + gecerli ComfyUI grafi!
    spec_ing = SceneSpec(
        id="ltx_ing", name="Elena Ingredients",
        pipeline_mode="direct_ref", target_model="ltx25",
        main_character=AssetSlotPick(asset_id=ch["id"], ref_id=r_f),
        main_product=AssetSlotPick(asset_id=prd["id"]),
        environment=AssetSlotPick(asset_id=env["id"]),
        action_prompt="Elena smiles warmly beside the puzzle on the walnut table.",
        soundscape="cozy quiet room ambiance",
        duration_s=3.0,
    )
    prev_ing = compile_scene(spec_ing, lib)
    assert prev_ing["frames"] >= 121
    assert prev_ing["compiled_video_prompt"].startswith("Reference sheet:")
    assert "/ Generated video:" in prev_ing["compiled_video_prompt"]

    apply_scene_to_project(spec_ing, lib, project_dir, "demo", switch_project_model=True)
    raw = json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))
    raw["shots"] = [s for s in raw["shots"] if s["id"] == "sb_ltx_ing"]
    (project_dir / PROJECT_FILE).write_text(json.dumps(raw), encoding="utf-8")
    loaded = load_project(project_dir)
    assert ltx25.validate(loaded) == []
    shot = loaded.shots[0]
    assert shot.mode == "ref" and shot.ic_lora == "ic_ingredients" and shot.length >= 121
    ing_path = project_dir / shot.ref
    assert ing_path.is_file() and "ingredients.png" in shot.ref
    with Image.open(ing_path) as im:
        assert im.size == (1280, 720)
        assert im.getpixel((0, 0)) == (0, 0, 0)  # saf siyah #000000 zemin!

    plan = make_plan(project_dir, loaded)
    g = plan.jobs[0].graph
    assert any(n.get("class_type") == "RepeatImageBatch" for n in g.values() if isinstance(n, dict))

    # 6) AssetLibrary.build_ingredients_sheet + RGBA (BiRefNet) destek + slice_asset_sheets 3panel_single_face & --build-ingredients
    rgba_path = tmp_path / "cutout.png"
    rgba = Image.new("RGBA", (80, 80), (0, 0, 0, 0))
    rgba.paste((220, 120, 60, 255), (20, 20, 60, 60))
    rgba.save(rgba_path)

    lib_ing_out = tmp_path / "lib_ing.png"
    res_lib = lib.build_ingredients_sheet([ch["id"], prd["id"], env["id"]], lib_ing_out)
    assert res_lib["count"] == 3 and Path(res_lib["path"]).is_file()
    assert res_lib["items"][1]["slot"] == "scale_pair"

    script = Path(__file__).resolve().parent.parent / "tools" / "blender_modeling" / "slice_asset_sheets.py"
    spec_m = importlib.util.spec_from_file_location("slice_asset_sheets_v2", script)
    mod = importlib.util.module_from_spec(spec_m)
    spec_m.loader.exec_module(mod)
    sf_sheet = tmp_path / "sf.png"
    Image.new("RGB", (900, 400), (136, 136, 136)).save(sf_sheet)
    out_sf = mod.slice_sheet(sf_sheet, tmp_path / "sf_out", mode="3panel_single_face", prefix="elena")
    assert [p.name for p in out_sf] == ["elena_full_body.png", "elena_face_closeup.png", "elena_back.png"]
    cli_ing = mod.build_ingredients_sheet([rgba_path, out_sf[1]], tmp_path / "cli_ing.png", width=640, height=360)
    with Image.open(cli_ing) as im:
        assert im.size == (640, 360) and im.getpixel((0, 0)) == (0, 0, 0)
