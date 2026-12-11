"""Fotograf modu: sema, FLUX 3 klein grafi, is plani, orkestrator ve sunucu gorunumu."""
import json

import pytest

from studio import photo
from studio.adapters import flux3_klein as fk
from studio.orchestrator import load_index, run_projects
from studio.project import KEYFRAME_DIR, PROJECT_FILE, Project, ProjectError, load_project

from conftest import project_data
from test_orchestrator import GPU, FakeDriver, out

PHOTO = {"id": "hero", "layout": "hero_layout.png", "refs": ["print.png"],
         "prompt": "Create a photograph of the puzzle from <ref_image_1> laid out as in <ref_image_0>, on an oak table.",
         "boxes": [{"bbox": [300, 200, 800, 800], "desc": "the assembled puzzle"}]}


def data(**photo_over):
    d = project_data(width=768, height=1152)
    d["photos"] = [{**PHOTO, **photo_over}]
    return d


@pytest.fixture
def photo_dir(project_dir):
    (project_dir / KEYFRAME_DIR / "hero_layout.png").write_bytes(b"PNG-layout")
    (project_dir / "04_assets/references/print.png").write_bytes(b"PNG-print")
    (project_dir / PROJECT_FILE).write_text(json.dumps(data()), encoding="utf-8")
    return project_dir


def test_graph_follows_the_official_edit_template(photo_dir):
    p = load_project(photo_dir)
    g = fk.build_photo(p, p.photos[0], "distilled-bf16", ["hero_layout.png", "print.png"])
    assert {k: v["class_type"] for k, v in g.items()} == {
        "1": "UNETLoader", "2": "CLIPLoader", "3": "VAELoader", "4": "CLIPTextEncode", "5": "ConditioningZeroOut",
        "6": "ReferenceMultiLatent", "7": "EmptyFlux2LatentImage", "8": "KSampler", "9": "VAEDecode", "20": "SaveImage",
        "30": "LoadImage", "31": "LoadImage"}
    assert g["2"]["inputs"]["type"] == "flux3" and g["1"]["inputs"]["unet_name"] == "flux3-image-klein-bf16.safetensors"
    n6 = g["6"]["inputs"]
    assert n6["positive"] == ["4", 0] and n6["negative"] == ["5", 0] and n6["vae"] == ["3", 0]
    assert n6["resolution"] == "resize" and n6["resolution.megapixels"] == 2.0
    assert n6["images.image0"] == ["30", 0] and n6["images.image1"] == ["31", 0]
    assert g["30"]["inputs"]["image"] == "hero_layout.png" and g["31"]["inputs"]["image"] == "print.png"
    k = g["8"]["inputs"]                                       # sablon: 16 adim, cfg 1, euler / simple
    assert (k["steps"], k["cfg"], k["sampler_name"], k["scheduler"], k["denoise"], k["seed"]) == (16, 1.0, "euler", "simple", 1.0, 42)
    assert k["positive"] == ["6", 0] and k["negative"] == ["6", 1] and k["latent_image"] == ["7", 0]
    assert (g["7"]["inputs"]["width"], g["7"]["inputs"]["height"]) == (1184, 1776)     # 2:3, ~2 MP, 16'nin kati
    assert g["20"]["inputs"]["filename_prefix"] == "hero"
    json.dumps(g)


def test_boxes_are_appended_as_the_layout_table(photo_dir):
    p = load_project(photo_dir)
    text = fk.build_photo(p, p.photos[0], "distilled-bf16", ["a.png", "b.png"])["4"]["inputs"]["text"]
    assert text == PHOTO["prompt"] + ' [{"id": "obj_1", "bbox": [300, 200, 800, 800], "desc": "the assembled puzzle"}]'
    assert fk.layout_prompt("plain", []) == "plain"


@pytest.mark.parametrize("mp, size", [(1.0, (832, 1248)), (2.0, (1184, 1776)), (4.0, (1680, 2512))])
def test_output_size_keeps_project_aspect(mp, size):
    p = Project.model_validate(data())
    w, h = fk.output_size(p, mp)
    assert (w, h) == size and w % 16 == 0 and h % 16 == 0
    assert abs(w * h / (1024 * 1024) - mp) < 0.06 * mp


def test_validation_catches_bad_references_boxes_and_sizes():
    v = lambda **o: fk.validate(Project.model_validate(data(**o)))      # noqa: E731
    assert v() == []
    assert any("<ref_image_2>" in e for e in v(prompt="use <ref_image_2>"))
    assert any("anmali" in e for e in v(prompt="a puzzle on a table"))               # referans var ama anilmiyor
    assert any("<obj_3>" in e for e in v(prompt="<ref_image_0> <ref_image_1> the <obj_3>"))
    assert any("megapixels" in e for e in v(megapixels=8))
    assert v(refs=[], prompt="a puzzle on a table", boxes=[]) == []                  # yalniz yerlesim karesi de gecerli
    with pytest.raises(Exception, match="bbox"):
        Project.model_validate(data(boxes=[{"bbox": [500, 0, 100, 1000], "desc": "x"}]))
    with pytest.raises(Exception, match="kendi ciktisini"):
        Project.model_validate(data(layout="hero.png"))
    with pytest.raises(Exception, match="ayni kimlikte"):
        Project.model_validate({**data(), "renders": [{"id": "hero", "scene": "s"}]})


def test_plan_carries_inputs_and_a_stable_digest(photo_dir):
    p = load_project(photo_dir)
    plan = photo.make_plan(photo_dir, p)
    assert plan.adapter_name == "flux3_klein" and plan.profile == "distilled-bf16" and [j.id for j in plan.jobs] == ["hero"]
    j = plan.jobs[0]
    assert list(j.vm_names.values()) == ["hero_layout.png", "print.png"]
    pre = photo.make_plan(photo_dir, p, prefix="demo__").jobs[0]
    assert pre.digest == j.digest and pre.vm_id == "demo__hero" and pre.graph["30"]["inputs"]["image"] == "demo__hero_layout.png"
    cfg = plan.run_config()
    assert cfg["adapter"] == "flux3_klein" and cfg["weights"]["repo"] == "black-forest-labs/flux-3-image-klein-comfy"
    assert len(cfg["weights"]["files"]) == 3 and cfg["comfy"]["ready_node"] == "ReferenceMultiLatent"
    (photo_dir / KEYFRAME_DIR / "hero_layout.png").unlink()
    with pytest.raises(ProjectError, match="bulunamadi"):
        photo.make_plan(photo_dir, p)
    with pytest.raises(ProjectError, match="bilinmeyen fotograf"):
        photo.make_plan(photo_dir, p, only=["yok"])


def test_photo_run_delivers_a_keyframe_and_skips_when_fresh(photo_dir):
    png = b"PNG-result"
    done = {"id": "hero", "state": "done", "progress": 1.0, "seconds": 40, "output": out("hero.png", png), "error": None}
    drv = FakeDriver(statuses=[None, {"phase": "done", "message": "bitti", "gpu": GPU, "jobs": [done]}],
                     files={"content/studio/out/hero.png": png, "content/studio/main.log": b"log"})
    lines = []
    res = run_projects([photo_dir], driver=drv, poll_s=0, deliver_grace_s=0, say=lines.append, kind="photo")
    assert res["done"] == ["hero"] and res["failed"] == []
    assert (photo_dir / KEYFRAME_DIR / "hero.png").read_bytes() == png           # shot'larin kullanacagi yere indi
    assert load_index(photo_dir, photo.OUT_DIR)["hero"]["profile"] == "distilled-bf16"
    assert not (photo_dir / "05_outputs/renders/hero.png").exists() and len(drv.stopped) == 1
    drv2 = FakeDriver(statuses=[None], files={})
    res2 = run_projects([photo_dir], driver=drv2, poll_s=0, deliver_grace_s=0, say=lines.append, kind="photo")
    assert res2["skipped"] == ["hero"] and drv2.calls == []


def test_workspace_shows_photos_and_shots_waiting_for_them(tmp_path):
    from studio import server as srv
    from studio.mcp_server import Tools

    ws = srv.Workspace(tmp_path / "ws")
    tools = Tools(ws)
    tools.create_project("demo", "ltx25", 768, 1152)
    d = ws.dir("demo")
    (d / KEYFRAME_DIR / "hero_layout.png").write_bytes(b"PNG-layout")
    res = tools.set_photo("demo", "hero", {"layout": "hero_layout.png", "prompt": "Create a photograph of a puzzle on an oak table."})
    assert res["state"]["state"] == "pending" and res["state"]["target"] == f"{KEYFRAME_DIR}/hero.png"
    tools.update_shot("demo", "s1", {"mode": "i2v", "first": f"{KEYFRAME_DIR}/hero.png", "length": 97, "prompt": "slow push in"})
    detail = ws.detail("demo")
    assert detail["errors"] == [] and detail["awaiting_render"] == ["s1"]        # kare fotograftan gelecek: hata degil
    assert detail["shots"][0]["state"] == "awaiting_render" and detail["photo_model"]["id"] == "flux3_klein"
    assert srv.photos_pending(d) is True
    with pytest.raises(srv.ApiError):                                            # 2. gorsel yok ama istem aniyor
        tools.set_photo("demo", "hero", {"prompt": "use <ref_image_1>"})
    (d / KEYFRAME_DIR / "hero.png").write_bytes(b"PNG")                          # elle konmus kare: shot artik hazir
    assert ws.detail("demo")["awaiting_render"] == []
    assert tools.remove_photo("demo", "hero")["photos"] == []
    assert "photo_model" in tools.get_rules()


# -- zincir: bir karenin ciktisi sonraki karenin referansi ------------------------------------
def chain_data():
    d = data()
    d["photos"].append({"id": "open", "layout": "open_layout.png", "refs": [f"{KEYFRAME_DIR}/hero.png"],
                        "prompt": "Create a photograph of the open box as in <ref_image_0>, same hands as in <ref_image_1>."})
    d["photos"].reverse()                               # dosyada once bagimli kare: plan yine de siraya koymali
    return d


@pytest.fixture
def chain_dir(photo_dir):
    (photo_dir / KEYFRAME_DIR / "open_layout.png").write_bytes(b"PNG-open-layout")
    (photo_dir / PROJECT_FILE).write_text(json.dumps(chain_data()), encoding="utf-8")
    return photo_dir


def test_chained_photos_run_in_order_and_share_output_on_the_vm(chain_dir):
    p = load_project(chain_dir)
    plan = photo.make_plan(chain_dir, p)
    hero, opened = plan.jobs
    assert [hero.id, opened.id] == ["hero", "open"]
    assert hero.publish == "hero.png" and opened.publish == "" and opened.needs == ["hero"]
    assert opened.graph["31"]["inputs"]["image"] == "hero.png"            # onceki karenin VM'de yayinlanan adi
    assert "ref1" not in opened.inputs and list(opened.vm_names) == ["layout"]   # henuz diskte yok: yuklenmez
    cfg = plan.run_config()
    assert cfg["jobs"][0]["publish"] == "hero.png" and cfg["jobs"][1]["needs"] == ["hero"] and "needs" not in cfg["jobs"][0]
    pre = photo.make_plan(chain_dir, p, prefix="demo__").jobs
    assert pre[0].publish == "demo__hero.png" and pre[1].needs == ["demo__hero"] and pre[1].digest == opened.digest
    assert pre[1].graph["31"]["inputs"]["image"] == "demo__hero.png"

    # onceki karenin tarifi degisirse sonraki karenin ozeti de degisir (yeniden uretilir)
    changed = chain_data()
    changed["photos"][1]["seed"] = 7
    again = photo.make_plan(chain_dir, Project.model_validate(changed)).jobs
    assert again[0].digest != hero.digest and again[1].digest != opened.digest


def test_single_photo_pulls_in_a_missing_dependency_but_not_an_existing_one(chain_dir):
    p = load_project(chain_dir)
    assert [j.id for j in photo.make_plan(chain_dir, p, only=["open"]).jobs] == ["hero", "open"]
    (chain_dir / KEYFRAME_DIR / "hero.png").write_bytes(b"PNG-hero")       # onceki kare artik diskte
    only = photo.make_plan(chain_dir, p, only=["open"]).jobs
    assert [j.id for j in only] == ["open"] and only[0].needs == [] and only[0].vm_names["ref1"] == "hero.png"
    both = photo.make_plan(chain_dir, p).jobs                              # ikisi birlikte: eski kare yedek olarak yuklenir
    assert both[1].needs == ["hero"] and both[1].inputs["ref1"].name == "hero.png"
    loop = chain_data()
    loop["photos"][1]["refs"] = [f"{KEYFRAME_DIR}/open.png"]
    loop["photos"][1]["prompt"] = "the puzzle from <ref_image_1> as in <ref_image_0>"
    with pytest.raises(ProjectError, match="dongusel"):
        photo.make_plan(chain_dir, Project.model_validate(loop))


def test_workspace_treats_a_chained_photo_as_pending_not_missing(tmp_path):
    from studio import server as srv
    from studio.mcp_server import Tools

    ws = srv.Workspace(tmp_path / "ws")
    tools = Tools(ws)
    tools.create_project("foto", "flux3_klein", 1024, 1536)                 # yalniz fotograf projesi
    d = ws.dir("foto")
    for n in ("a_layout.png", "b_layout.png"):
        (d / KEYFRAME_DIR / n).write_bytes(b"PNG" + n.encode())
    tools.set_photo("foto", "a", {"layout": "a_layout.png", "prompt": "Create a photograph of a puzzle on an oak table."})
    res = tools.set_photo("foto", "b", {"layout": "b_layout.png", "refs": [f"{KEYFRAME_DIR}/a.png"],
                                         "prompt": "Create a photograph as in <ref_image_0>, same table as <ref_image_1>."})
    assert res["state"]["state"] == "pending" and res["state"]["inputs"][1]["photo"] == "a"
    detail = ws.detail("foto")
    assert detail["photo_only"] is True and detail["valid"] is True and detail["errors"] == [] and detail["shots"] == []
    assert [p["state"] for p in detail["photos"]] == ["pending", "pending"]
    s = ws.summary("foto")
    assert s["photo_only"] is True and s["photos"] == 2 and s["pending_photos"] == 2 and s["pending_shots"] == 0
    assert s["valid"] is True                                                # listede "proje dosyasi hatali" gorunmemeli
    with pytest.raises(srv.ApiError):                                        # fotograf projesine shot eklenemez
        tools.update_shot("foto", "s1", {"mode": "i2v", "first": f"{KEYFRAME_DIR}/a.png", "prompt": "x"})
    assert srv.photos_pending(d) is True and not (d / srv.GUIDE_FILE).exists()


def test_upscale_adds_the_gan_upscaler_and_its_model_only_when_asked(photo_dir):
    p = load_project(photo_dir)
    assert len(fk.files_for("distilled-bf16", p, [])) == 3
    up = Project.model_validate(data(upscale=2))
    g = fk.build_photo(up, up.photos[0], "distilled-bf16", ["a.png", "b.png"])
    assert g["10"] == {"class_type": "UpscaleModelLoader", "inputs": {"model_name": "RealESRGAN_x4plus.safetensors"}}
    assert g["11"]["inputs"] == {"upscale_model": ["10", 0], "image": ["9", 0]}
    assert g["12"]["inputs"] == {"image": ["11", 0], "upscale_method": "lanczos", "width": 2368, "height": 3552, "crop": "disabled"}
    assert g["20"]["inputs"]["images"] == ["12", 0]
    files = fk.files_for("distilled-bf16", up, [])
    assert files[-1]["repo"] == "Comfy-Org/Real-ESRGAN_repackaged" and files[-1]["dest"] == "upscale_models/RealESRGAN_x4plus.safetensors"
    with pytest.raises(Exception):
        Project.model_validate(data(upscale=8))


def test_photo_draft_seed_sweep_writes_to_drafts_and_surfaces_in_detail(photo_dir, tmp_path):
    from studio import server as srv
    from studio.project import DRAFT_DIR

    p = load_project(photo_dir)
    dp = photo.draft_photos(p, ["hero"], seeds=[42, 101])
    assert [x.id for x in dp.photos] == ["hero__s42", "hero__s101"]
    assert all(x.megapixels == 1.0 and x.upscale == 1 for x in dp.photos)

    png1, png2 = b"PNG-42", b"PNG-101"
    jobs = [
        {"id": "hero__s42", "state": "done", "progress": 1.0, "seconds": 12, "output": out("hero__s42.png", png1), "error": None},
        {"id": "hero__s101", "state": "done", "progress": 1.0, "seconds": 13, "output": out("hero__s101.png", png2), "error": None},
    ]
    drv = FakeDriver(statuses=[None, {"phase": "done", "message": "bitti", "gpu": GPU, "jobs": jobs}],
                     files={"content/studio/out/hero__s42.png": png1, "content/studio/out/hero__s101.png": png2, "content/studio/main.log": b"ok"})
    res = run_projects([photo_dir], driver=drv, poll_s=0, deliver_grace_s=0, say=lambda _: None, kind="photo",
                       only={p.project: ["hero"]}, draft=True, seeds=[42, 101])
    assert res["done"] == ["hero__s42", "hero__s101"]
    assert (photo_dir / DRAFT_DIR / "hero__s42.png").read_bytes() == png1
    assert not (photo_dir / KEYFRAME_DIR / "hero.png").exists()       # asil kareye dokunulmadi

    ws = srv.Workspace(photo_dir.parent)
    detail = ws.detail(photo_dir.name)
    drafts = detail["photos"][0]["drafts"]
    assert [d["seed"] for d in drafts] == [42, 101] and all(d["stale"] is False for d in drafts)
