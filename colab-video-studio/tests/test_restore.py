"""Urunu geri oturtma: maske gecisi, teslim boyutunda yerlesim, yerel birlestirme ve katalog kayitlari."""
import json
from importlib import resources

import pytest
from PIL import Image, ImageDraw

from studio import photo, product_catalog as pc, render
from studio import server as srv
from studio.project import KEYFRAME_DIR, PROJECT_FILE, Project, load_project
from studio.remote import blender_render

from test_product_catalog import cat_dir, catalog  # noqa: F401  (fixture)


@pytest.fixture
def ws(tmp_path):
    return srv.Workspace(tmp_path / "ws")


def test_catalog_emits_full_size_layout_masks_and_restore_records(cat_dir, ws):  # noqa: F811
    data = catalog(protect=["URUN"], upscale=2)
    data["scenes"][2]["protect"] = ["URUN", "KUTU_ETIKETI"]          # sonparca: iki bolge
    data["scenes"][1]["protect"] = []                                # mutfak: geri oturtma yok
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(data), encoding="utf-8")
    assert ws.apply_catalog(str(cat_dir), only=["winterstation"])["errors"] == []
    p = load_project(ws.dir("winterstation"))
    r = {x.id: x for x in p.renders}
    assert (r["y_kapak"].width, r["y_kapak"].height) == (2592, 3232)          # 1024x1280, 2 MP, 2 kat: teslim boyutu
    assert r["m0_kapak"].render_pass == "mask" and r["m0_kapak"].protect == ["URUN"] and r["m0_kapak"].images == {}
    assert (r["m0_kapak"].width, r["m0_kapak"].camera, r["m0_kapak"].show) == (2592, "KAM_01", ["V_252"])
    assert r["y_252_mutfak"].width is None and "m0_252_mutfak" not in r
    assert [r["m0_252_sonparca"].protect, r["m1_252_sonparca"].protect] == [["URUN"], ["KUTU_ETIKETI"]]
    ph = {x.id: x for x in p.photos}
    assert ph["kapak"].restore.source == f"{KEYFRAME_DIR}/y_kapak.png" and ph["kapak"].restore.masks == [f"{KEYFRAME_DIR}/m0_kapak.png"]
    assert len(ph["252_sonparca"].restore.masks) == 2 and ph["252_mutfak"].restore is None
    kapak = next(x for x in ws.detail("winterstation")["photos"] if x["id"] == "kapak")
    assert kapak["restore"] is True and kapak["final_url"] is None


def test_mask_render_spec_reaches_the_blender_setup_script(cat_dir, ws):  # noqa: F811
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(catalog(protect=["URUN"])), encoding="utf-8")
    ws.apply_catalog(str(cat_dir), only=["liman"])
    outs = {o.id: o for o in render.planned_outputs(ws.dir("liman"), render.options(blender_version="5.3.0"))}
    m = outs["m0_kapak"]
    assert m.spec["pass"] == "mask" and m.spec["protect"] == ["URUN"] and (m.spec["width"], m.spec["height"]) == (1296, 1616)
    assert m.target == f"{KEYFRAME_DIR}/m0_kapak.png" and m.images == {}
    assert blender_render.setup_spec({**m.spec, "file": "x"})["protect"] == ["URUN"]
    src = resources.files("studio").joinpath("remote/blender_setup.py").read_text(encoding="utf-8")
    compile(src, "blender_setup.py", "exec")
    assert "def mask_pass" in src and '"mask": 8' in src
    with pytest.raises(Exception, match="protect"):
        Project.model_validate({"project": "p", "model": "flux3_klein", "width": 64, "height": 64,
                                "renders": [{"id": "m", "scene": "s", "pass": "mask"}]})
    with pytest.raises(Exception, match="birlikte"):
        Project.model_validate({"project": "p", "model": "flux3_klein", "width": 64, "height": 64,
                                "renders": [{"id": "m", "scene": "s", "width": 640}]})


def _photo_project(tmp_path, **photo_over):
    d = tmp_path / "p"
    for sub in (KEYFRAME_DIR, "04_assets/references"):
        (d / sub).mkdir(parents=True, exist_ok=True)
    ph = {"id": "hero", "layout": "y_hero.png", "prompt": "Create a photograph of a puzzle on a table.", **photo_over}
    (d / PROJECT_FILE).write_text(json.dumps({"project": "p", "model": "flux3_klein", "width": 64, "height": 64,
                                              "photos": [ph]}), encoding="utf-8")
    return d


def test_restore_pastes_the_real_product_and_matches_the_photo_light(tmp_path):
    d = _photo_project(tmp_path, restore={"source": "y_hero.png", "masks": ["m0_hero.png"]})
    k = d / KEYFRAME_DIR
    # yerlesim (gercek urun): solda parlak, sagda koyu dama; maske: ortadaki kare
    src = Image.new("RGB", (200, 200), (90, 90, 90))
    dr = ImageDraw.Draw(src)
    dr.rectangle([50, 50, 99, 149], fill=(200, 60, 60))
    dr.rectangle([100, 50, 149, 149], fill=(60, 60, 200))
    src.save(k / "y_hero.png")
    mask = Image.new("L", (200, 200), 0)
    ImageDraw.Draw(mask).rectangle([50, 50, 149, 149], fill=255)
    mask.save(k / "m0_hero.png")
    # modelin karesi (2 kat buyuk): urun bolgesi bulanik / yanlis ama daha AYDINLIK; cevresi yesil oda
    out = Image.new("RGB", (400, 400), (30, 120, 40))
    ImageDraw.Draw(out).rectangle([100, 100, 299, 299], fill=(170, 150, 160))
    ImageDraw.Draw(out).rectangle([100, 100, 199, 299], fill=(230, 200, 200))
    out.save(k / "hero.png")

    lines = []
    assert photo.finish_photos(d, load_project(d), say=lines.append) == ["hero"]
    res = Image.open(d / "05_outputs/gorseller/hero.jpg").convert("RGB")
    assert res.size == (400, 400)
    assert sum(abs(a - b) for a, b in zip(res.getpixel((20, 20)), (30, 120, 40))) < 12        # oda degismedi
    left, right = res.getpixel((150, 200)), res.getpixel((250, 200))
    assert left[0] > left[2] + 40 and right[2] > right[0] + 40                                 # gercek baski geri geldi
    mean = sum(sum(res.getpixel((x, 200))) / 3 for x in range(110, 290, 10)) / 18
    assert 150 < mean < 215                                                                    # fotografin aydinligina uydu
    assert photo.finish_photos(d, load_project(d), say=lines.append) == []                     # guncel
    (k / "m0_hero.png").unlink()
    assert photo.finish_photos(d, load_project(d), say=lines.append, force=True) == []
    assert any("hazirlanamadi" in x for x in lines)


def test_oversized_layout_is_downscaled_for_upload_but_digest_follows_the_original(tmp_path):
    d = _photo_project(tmp_path, megapixels=0.5)
    big = d / KEYFRAME_DIR / "y_hero.png"
    Image.new("RGB", (2000, 2000), (120, 120, 120)).save(big)
    p = load_project(d)
    job = photo.make_plan(d, p).jobs[0]
    sent = job.inputs["layout"]
    assert sent != big and sent.parent == d / photo.CACHE_DIR and job.vm_names["layout"] == "y_hero.png"
    with Image.open(sent) as im:
        assert abs(im.size[0] * im.size[1] - 0.5 * 1024 * 1024) < 20000
    again = photo.make_plan(d, p).jobs[0]
    assert again.digest == job.digest and again.inputs["layout"] == sent
    Image.new("RGB", (2000, 2000), (10, 10, 10)).save(big)                     # asil dosya degisti -> ozet degisir
    assert photo.make_plan(d, p).jobs[0].digest != job.digest
    small = _photo_project(tmp_path / "s", megapixels=2)
    Image.new("RGB", (800, 800)).save(small / KEYFRAME_DIR / "y_hero.png")
    assert photo.make_plan(small, load_project(small)).jobs[0].inputs["layout"] == small / KEYFRAME_DIR / "y_hero.png"


# ---------------------------------------------------------------- kilit + ayni oda (2026-11-19)
W = {"unet": "u", "clip": "c", "vae": "v"}


def test_locked_product_is_excluded_from_the_noise_and_starts_from_the_layout():
    from studio.adapters.flux3_klein.graph import build_graph
    g = build_graph("p", W, ["y.png"], 1456, 1456, lock=["m0.png", "m1.png"])
    assert "7" not in g and g["8"]["inputs"]["latent_image"] == ["start_m", 0]          # bos latent yok: yerlesimden baslar
    assert g["start_l"] == {"class_type": "VAEEncode", "inputs": {"pixels": ["start", 0], "vae": ["3", 0]}}
    assert g["start"]["inputs"]["image"] == ["30", 0] and (g["start"]["inputs"]["width"], g["start"]["inputs"]["height"]) == (1456, 1456)
    assert g["lock1u"]["inputs"]["operation"] == "add"                                   # iki bolge birlesir
    assert g["lock_in"] == {"class_type": "GrowMask", "inputs": {"mask": ["lock1u", 0], "expand": -4, "tapered_corners": True}}
    assert g["noise_raw"] == {"class_type": "InvertMask", "inputs": {"mask": ["lock_in", 0]}}
    assert g["noise_img"] == {"class_type": "MaskToImage", "inputs": {"mask": ["noise_raw", 0]}}
    assert g["noise_blur"] == {"class_type": "ImageBlur", "inputs": {"image": ["noise_img", 0], "blur_radius": 4, "sigma": 2.0}}
    assert g["noise"] == {"class_type": "ImageToMask", "inputs": {"image": ["noise_blur", 0], "channel": "red"}}
    assert g["start_m"]["inputs"] == {"samples": ["start_l", 0], "mask": ["noise", 0]}
    plain = build_graph("p", W, ["y.png"], 1456, 1456)
    assert "7" in plain and "start_m" not in plain                                       # kilit yoksa eski grafik


def test_same_room_regenerates_only_the_old_and_new_product_spots():
    from studio.adapters.flux3_klein.graph import build_graph
    g = build_graph("p", W, ["y.png"], 1456, 1456, lock=["m_new.png"], base="big.png", area=["m_old.png"])
    assert g["start_c"]["inputs"]["destination"] == ["base_s", 0] and g["start_c"]["inputs"]["source"] == ["start", 0]
    assert g["start_c"]["inputs"]["mask"] == ["lock0m", 0]                               # yeni urun odanin ustune konur
    assert g["zone_u"]["inputs"]["destination"] == ["area0m", 0] and g["zone_g"]["inputs"]["expand"] == 73
    assert g["noise_raw"]["inputs"] == {"destination": ["zone_g", 0], "source": ["lock0m", 0], "x": 0, "y": 0, "operation": "subtract"}
    assert g["noise"]["class_type"] == "ImageToMask" and g["noise_blur"]["class_type"] == "ImageBlur"
    assert g["start_l"]["inputs"]["pixels"] == ["start_c", 0]


def test_catalog_locks_the_product_and_derives_variants_from_one_room(cat_dir, ws):  # noqa: F811
    data = catalog(protect=["URUN"])
    next(x for x in data["scenes"] if x["id"] == "mutfak")["same_room"] = True
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(data), encoding="utf-8")
    assert ws.apply_catalog(str(cat_dir), only=["winterstation"])["errors"] == []
    p = load_project(ws.dir("winterstation"))
    ph = {x.id: x for x in p.photos}
    r = {x.id: x for x in p.renders}
    # modelin gordugu referans urunsuz sahne; kilitli pikseller urunlu kareden
    assert ph["kapak"].layout == f"{KEYFRAME_DIR}/b_kapak.png" and ph["kapak"].restore.source == f"{KEYFRAME_DIR}/y_kapak.png"
    assert "URUN" in r["b_kapak"].hide and r["b_kapak"].images == {} and r["b_kapak"].width == r["y_kapak"].width
    assert ("locksrc", f"{KEYFRAME_DIR}/y_kapak.png", "first") in photo.entries(ph["kapak"])
    assert ph["kapak"].lock == ph["kapak"].restore.masks and ph["kapak"].base is None    # urun basina sahne: yalniz kilit
    per = sorted(i for i in ph if i.endswith("_mutfak"))
    assert len(per) > 1
    anchors = [i for i in per if ph[i].base is None]
    assert len(anchors) == 1                                                             # oda bir kez uretilir
    a = anchors[0]
    for i in per:
        if i != a:
            assert ph[i].base == f"{KEYFRAME_DIR}/{a}.png" and ph[i].area == ph[a].lock
            assert photo.dependencies(p, ph[i]) == [a]                                   # sirayla: once capa
    with pytest.raises(Exception, match="base"):
        Project.model_validate({"project": "p", "model": "flux3_klein", "width": 64, "height": 64,
                                "photos": [{"id": "a", "layout": "y.png", "prompt": "x", "area": ["m.png"]}]})


def test_finish_keeps_the_room_pixels_outside_the_changed_spot(tmp_path):
    d = _photo_project(tmp_path, base="big.png", area=["m_old.png"], lock=["m_new.png"])
    k = d / KEYFRAME_DIR
    Image.new("RGB", (256, 256), (10, 200, 10)).save(k / "big.png")                      # capa karesi: yesil oda
    Image.new("RGB", (256, 256), (200, 10, 10)).save(k / "hero.png")                     # uretilen: her yeri kirmizi
    for name, box in (("m_old.png", (96, 96, 160, 160)), ("m_new.png", (112, 112, 144, 144))):
        m = Image.new("L", (256, 256), 0)
        ImageDraw.Draw(m).rectangle(box, fill=255)
        m.save(k / name)
    Image.new("RGB", (256, 256), 0).save(k / "y_hero.png")
    assert photo.finish_photos(d, load_project(d), say=lambda *_: None) == ["hero"]
    out = Image.open(d / "05_outputs/gorseller/hero.jpg").convert("RGB")
    far, mid = out.getpixel((20, 20)), out.getpixel((128, 128))
    assert far[1] > 180 and far[0] < 40                                                  # uzakta: capa karesi
    assert mid[0] > 180 and mid[1] < 40                                                  # urunun yerinde: yeni uretim


def test_same_room_is_opt_in(cat_dir, ws):  # noqa: F811
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(catalog(protect=["URUN"])), encoding="utf-8")
    assert ws.apply_catalog(str(cat_dir), only=["winterstation"])["errors"] == []
    assert all(x.base is None for x in load_project(ws.dir("winterstation")).photos)


def test_flux2_dev_graph_follows_the_official_template_and_shares_the_lock():
    from studio.adapters import flux2_dev
    from studio.adapters.flux2_dev.graph import build_graph
    g = build_graph("p", {**W, "upscaler": "x"}, ["b.png", "ref.png"], 1456, 1456, lock=["m.png"], lock_source="y.png", upscale=2)
    assert g["2"]["inputs"]["type"] == "flux2" and g["5"] == {"class_type": "FluxGuidance", "inputs": {"conditioning": ["4", 0], "guidance": 4.0}}
    assert g["r0"]["inputs"] == {"conditioning": ["5", 0], "latent": ["r0e", 0]} and g["r1"]["inputs"]["conditioning"] == ["r0", 0]
    assert g["6"] == {"class_type": "BasicGuider", "inputs": {"model": ["1", 0], "conditioning": ["r1", 0]}}
    assert g["15"]["inputs"] == {"steps": 20, "width": 1456, "height": 1456}
    assert g["8"]["class_type"] == "SamplerCustomAdvanced" and g["8"]["inputs"]["latent_image"] == ["start_m", 0] and "7" not in g
    assert g["start"]["inputs"]["image"] == ["locksrc", 0] and g["locksrc"]["inputs"]["image"] == "y.png"   # urun, urunlu kareden
    assert g["12"]["inputs"]["width"] == 2912
    assert flux2_dev.model_prompt("layout in <ref_image_0>, art in <ref_image_1>") == "layout in image 1, art in image 2"
    assert flux2_dev.MANIFEST["license"]["warning"]                                    # ticari lisans uyarisi gorunur
    # Referanslar en-boy oranini koruyan ImageScaleToTotalPixels ile olceklenir; maske bilinear ile buyutulur.
    assert g["r0s"] == {"class_type": "ImageScaleToTotalPixels",
                        "inputs": {"image": ["30", 0], "upscale_method": "lanczos", "megapixels": 2.0}}
    assert g["lock0s"]["inputs"]["upscale_method"] == "bilinear"
    with pytest.raises(ValueError, match="lock ya da area"):
        build_graph("p", W, ["b.png"], 1456, 1456, base="room.png")


def test_conform_input_preserves_mask_mode_and_avoids_cache_name_collision(tmp_path):
    """Maskeler gri ton (L) olarak kucultulur; farkli klasorlerdeki ayni adli dosyalar onbellekte cakismaz."""
    d = _photo_project(tmp_path, megapixels=0.5, lock=["m0.png"])
    k = d / KEYFRAME_DIR
    Image.new("RGB", (2000, 2000), (120, 120, 120)).save(k / "y_hero.png")
    m = Image.new("L", (2000, 2000), 0)
    ImageDraw.Draw(m).rectangle([500, 500, 1500, 1500], fill=255)
    m.save(k / "m0.png")
    job = photo.make_plan(d, load_project(d)).jobs[0]
    with Image.open(job.inputs["lock0"]) as im:
        assert im.mode == "L"

    dir_a, dir_b = tmp_path / "a", tmp_path / "b"
    dir_a.mkdir(); dir_b.mkdir()
    fa, fb = dir_a / "same.png", dir_b / "same.png"
    Image.new("RGB", (2000, 2000), (200, 0, 0)).save(fa)
    Image.new("RGB", (2000, 2000), (0, 0, 200)).save(fb)
    cache = tmp_path / "cache"
    ca, cb = photo.conform_input(fa, 0.5, cache), photo.conform_input(fb, 0.5, cache)
    assert ca != cb
    assert Image.open(ca).getpixel((10, 10))[0] > 180 and Image.open(cb).getpixel((10, 10))[2] > 180


def test_blender_mask_pass_supports_both_objects_and_collections():
    """mask_pass hem tek nesne adlarini hem de koleksiyon adlarini (set_visible gibi) kabul etmeli."""
    import sys
    from types import SimpleNamespace

    src = resources.files("studio").joinpath("remote/blender_setup.py").read_text(encoding="utf-8")
    ns = {}
    body = src.rsplit("main()", 1)[0]

    class FakeNodes(list):
        def clear(self):
            super().clear()

        def new(self, kind):
            node = SimpleNamespace(type=kind, inputs={"Color": SimpleNamespace(default_value=None), "Surface": object()},
                                   outputs={0: object()})
            self.append(node)
            return node

    class FakeLinks:
        def new(self, a, b):
            pass

    def new_mat(name):
        return SimpleNamespace(name=name, use_nodes=False, node_tree=SimpleNamespace(nodes=FakeNodes(), links=FakeLinks()))

    part1 = SimpleNamespace(name="Part1", data=SimpleNamespace(materials=[]))
    part2 = SimpleNamespace(name="Part2", data=SimpleNamespace(materials=[]))
    label_obj = SimpleNamespace(name="KUTU_ETIKETI", data=SimpleNamespace(materials=[]))
    table = SimpleNamespace(name="Masa", data=SimpleNamespace(materials=[]))
    col = SimpleNamespace(name="URUN_GRUP", all_objects=[part1, part2])
    scene = SimpleNamespace(objects=[part1, part2, label_obj, table])
    fake_bpy = SimpleNamespace(data=SimpleNamespace(
        objects={"Part1": part1, "Part2": part2, "KUTU_ETIKETI": label_obj, "Masa": table},
        collections={"URUN_GRUP": col},
        materials=SimpleNamespace(new=new_mat),
    ))
    old = sys.modules.get("bpy")
    sys.modules["bpy"] = fake_bpy
    try:
        exec(compile(body, "blender_setup.py", "exec"), ns)
        n = ns["mask_pass"](scene, ["URUN_GRUP", "KUTU_ETIKETI"])
        assert n == 3
        assert part1.data.materials[0].name == "studio_mask_white"
        assert part2.data.materials[0].name == "studio_mask_white"
        assert label_obj.data.materials[0].name == "studio_mask_white"
        assert table.data.materials[0].name == "studio_mask_black"
        with pytest.raises(RuntimeError, match="nesne ya da koleksiyon yok"):
            ns["mask_pass"](scene, ["YOK"])
    finally:
        if old is None:
            sys.modules.pop("bpy", None)
        else:
            sys.modules["bpy"] = old


def test_match_and_paste_preserves_directional_lighting_gradient():
    # Duz tek renk urun (gri 140), ama foto solda parlak (210) sagda golgeli (95) -> gradyan urune aktarilmali
    src = Image.new("RGB", (200, 200), (140, 140, 140))
    mask = Image.new("L", (200, 200), 255)
    ph = Image.new("RGB", (200, 200), (140, 140, 140))
    dr = ImageDraw.Draw(ph)
    for x in range(200):
        v = round(210 - (115 * x / 199))
        dr.line([(x, 0), (x, 199)], fill=(v, v, v))
    out = photo._match_and_paste(ph, src, mask)
    left_lum = sum(out.getpixel((20, 100))) / 3
    right_lum = sum(out.getpixel((180, 100))) / 3
    assert left_lum > right_lum + 30


def test_shadow_pass_and_contact_shadow_compositing(tmp_path):
    # pass='shadow' dogrulamasi: protect zorunlu
    with pytest.raises(Exception, match="protect"):
        Project.model_validate({"project": "p", "model": "flux3_klein", "width": 64, "height": 64,
                                "renders": [{"id": "s", "scene": "sc", "pass": "shadow"}]})
    ok = Project.model_validate({"project": "p", "model": "flux3_klein", "width": 64, "height": 64,
                                 "renders": [{"id": "s", "scene": "sc", "pass": "shadow", "protect": ["URUN"]}]})
    assert ok.renders[0].render_pass == "shadow"

    # blender_setup.shadow_pass testi (mock bpy)
    import sys
    from types import SimpleNamespace
    src_code = resources.files("studio").joinpath("remote/blender_setup.py").read_text(encoding="utf-8")
    body = src_code.rsplit("\nmain()", 1)[0]
    urun = SimpleNamespace(name="URUN", type="MESH", is_shadow_catcher=False, visible_camera=True, visible_shadow=True)
    masa = SimpleNamespace(name="Masa", type="MESH", is_shadow_catcher=False, visible_camera=True, visible_shadow=True)
    scene = SimpleNamespace(objects=[urun, masa])
    fake_bpy = SimpleNamespace(data=SimpleNamespace(objects={"URUN": urun, "Masa": masa}, collections={}))
    old = sys.modules.get("bpy")
    sys.modules["bpy"] = fake_bpy
    try:
        ns = {}
        exec(compile(body, "blender_setup.py", "exec"), ns)
        assert ns["shadow_pass"](scene, ["URUN"]) == 1
        assert urun.visible_camera is False and urun.visible_shadow is True and urun.is_shadow_catcher is False
        assert masa.is_shadow_catcher is True and masa.visible_camera is True
    finally:
        if old is None:
            sys.modules.pop("bpy", None)
        else:
            sys.modules["bpy"] = old

    # finish_photos + restore.shadow: temas golgesi yalniz urunun DISINDAKI masayi karartmali
    d = _photo_project(tmp_path, restore={"source": "y_hero.png", "masks": ["m0_hero.png"],
                                          "shadow": "s0_hero.png", "shadow_strength": 0.7, "grain": 0.0})
    k = d / KEYFRAME_DIR
    Image.new("RGB", (200, 200), (220, 60, 60)).save(k / "y_hero.png")
    mask = Image.new("L", (200, 200), 0)
    ImageDraw.Draw(mask).rectangle([60, 60, 140, 140], fill=255)
    mask.save(k / "m0_hero.png")
    sh = Image.new("RGBA", (200, 200), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rectangle([50, 50, 155, 155], fill=(0, 0, 0, 220))
    sh.save(k / "s0_hero.png")
    Image.new("RGB", (200, 200), (200, 200, 200)).save(k / "hero.png")

    assert photo.finish_photos(d, load_project(d), say=lambda _: None) == ["hero"]
    res = Image.open(d / "05_outputs/gorseller/hero.jpg").convert("RGB")
    far_table = sum(res.getpixel((15, 15))) / 3
    near_shadow = sum(res.getpixel((148, 100))) / 3
    assert far_table > 190
    assert near_shadow < far_table - 60        # urun kenarindaki temas golgesi masaya oturmus


def test_batch_patch_updates_multiple_projects_atomically(tmp_path):
    ws = srv.Workspace(tmp_path / "ws")
    for name in ("p1", "p2"):
        d = tmp_path / "ws" / name
        (d / KEYFRAME_DIR).mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (64, 64), (100, 100, 100)).save(d / KEYFRAME_DIR / "y.png")
        (d / PROJECT_FILE).write_text(json.dumps({
            "project": name, "model": "flux2_dev", "width": 1024, "height": 1024,
            "photos": [{"id": "a", "layout": "04_assets/keyframes/y.png",
                        "prompt": "Transform <ref_image_0> into a sunlit wooden tabletop photograph."}],
        }), encoding="utf-8")
    app = srv.App(tmp_path / "ws")
    res = srv.r_batch_patch(app, {}, {
        "projects": ["p1", "p2"], "photo_model": "flux3_klein",
        "megapixels": 2.0, "upscale": 2.0, "seed_mode": "fixed", "seed": 777,
    }, None)
    assert res["failed"] == [] and set(res["updated"]) == {"p1", "p2"}
    for name in ("p1", "p2"):
        p = load_project(ws.dir(name))
        assert p.model == "flux3_klein"
        assert p.photos[0].megapixels == 2.0 and p.photos[0].upscale == 2.0 and p.photos[0].seed == 777


def test_denoise_preserves_layout_background_and_mask_pass_disables_dof(tmp_path):
    from types import SimpleNamespace
    from studio.adapters import flux3_klein as fk
    from studio.project import DELIVER_DIR, resolve_frame

    # 1) Photo.denoise < 1.0 + locksrc -> start_bg composites layout (b_*) + product (y_*), inward feather=-4
    d = _photo_project(tmp_path, layout="b_hero.png", lock=["m0_hero.png"], denoise=0.84,
                       restore={"source": "y_hero.png", "masks": ["m0_hero.png"]})
    k = d / KEYFRAME_DIR
    for fn in ("b_hero.png", "y_hero.png", "m0_hero.png"):
        Image.new("RGB", (64, 64), (100, 100, 100)).save(k / fn)
    p = load_project(d)
    g = fk.build_photo(p, p.photos[0], "distilled-bf16", ["b_hero.png"],
                       {"lock0": "m0_hero.png", "locksrc": "y_hero.png"})
    assert g["8"]["inputs"]["denoise"] == 0.84
    assert "start_bg" in g and g["start_bg"]["inputs"]["destination"] == ["layout_s", 0]
    assert g["lock_in"]["inputs"]["expand"] == -4

    # 2) mask_pass turns off camera DOF so macro/lifestyle masks stay razor-sharp
    src_code = resources.files("studio").joinpath("remote/blender_setup.py").read_text(encoding="utf-8")
    body = src_code.rsplit("\nmain()", 1)[0]
    dof = SimpleNamespace(use_dof=True)
    cam = SimpleNamespace(data=SimpleNamespace(dof=dof))
    part = SimpleNamespace(name="URUN", data=SimpleNamespace(materials=[]))
    scene = SimpleNamespace(objects=[part], camera=cam)
    fake_nodes = lambda: SimpleNamespace(clear=lambda: None, new=lambda _: SimpleNamespace(inputs={"Color": SimpleNamespace(default_value=None), "Surface": object()}, outputs={0: object()}))
    fake_mat = lambda name: SimpleNamespace(name=name, use_nodes=False, node_tree=SimpleNamespace(nodes=fake_nodes(), links=SimpleNamespace(new=lambda a, b: None)))
    import sys
    old = sys.modules.get("bpy")
    sys.modules["bpy"] = SimpleNamespace(data=SimpleNamespace(objects={"URUN": part}, collections={}, materials=SimpleNamespace(new=fake_mat)))
    try:
        ns = {}
        exec(compile(body, "blender_setup.py", "exec"), ns)
        assert ns["mask_pass"](scene, ["URUN"]) == 1
        assert dof.use_dof is False
    finally:
        if old is None:
            sys.modules.pop("bpy", None)
        else:
            sys.modules["bpy"] = old

    # 3) Deliverables surface in detail.assets.deliverables and resolve cleanly for video shots
    deliv = d / DELIVER_DIR
    deliv.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (64, 64), (150, 120, 90)).save(deliv / "hero.jpg")
    assert resolve_frame(d, "hero.jpg", "first") == deliv / "hero.jpg"
    ws = srv.Workspace(tmp_path)
    det = ws.detail("p")
    assert [a["name"] for a in det["assets"]["deliverables"]] == ["hero.jpg"]


def test_locked_restore_relights_from_surrounding_ring_not_frozen_interior(tmp_path):
    """Kilit acikken maske ici dondurulmus Blender pikseli kalir; finish_photos isigi maske DISINDAN aktarmali."""
    d = _photo_project(
        tmp_path,
        layout="b_hero.png",
        lock=["m0_hero.png"],
        restore={"source": "y_hero.png", "masks": ["m0_hero.png"], "grain": 0.0},
    )
    k = d / KEYFRAME_DIR
    # Bos Blender masasi: her yerde ayni notr gri (160, 160, 160)
    Image.new("RGB", (256, 256), (160, 160, 160)).save(k / "b_hero.png")
    # Urunlu Blender karesi: ortada duz beyaz-gri baski (180, 180, 180)
    src = Image.new("RGB", (256, 256), (160, 160, 160))
    ImageDraw.Draw(src).rectangle([64, 64, 191, 191], fill=(180, 180, 180))
    src.save(k / "y_hero.png")
    mask = Image.new("L", (256, 256), 0)
    ImageDraw.Draw(mask).rectangle([64, 64, 191, 191], fill=255)
    mask.save(k / "m0_hero.png")
    # AI ciktisi: disi soldan sicak gunesli (220, 200, 165) sagda golgeli (120, 110, 95);
    # AMA maskenin ICI kilitli oldugu icin ham Blender (180, 180, 180) kalmis!
    ai = Image.new("RGB", (256, 256), (160, 160, 160))
    dr = ImageDraw.Draw(ai)
    for x in range(256):
        t = x / 255.0
        dr.line([(x, 0), (x, 255)], fill=(round(220 - 100 * t), round(200 - 90 * t), round(165 - 70 * t)))
    dr.rectangle([64, 64, 191, 191], fill=(180, 180, 180))
    ai.save(k / "hero.png")

    assert photo.finish_photos(d, load_project(d), say=lambda _: None) == ["hero"]
    res = Image.open(d / "05_outputs/gorseller/hero.jpg").convert("RGB")
    left = res.getpixel((76, 128))
    right = res.getpixel((179, 128))
    mid = res.getpixel((128, 128))
    # 1) Soldaki gunes / sagdaki golge gradyani urunun icine akmis olmali
    assert sum(left) / 3 > sum(right) / 3 + 18
    # 2) Sicak gunes isigi renk tonu (R > B) beyaz-gri urune gecmis olmali
    assert mid[0] > mid[2] + 6


