"""Urun katalogu: katalog.json -> urun projeleri (render + fotograf kayitlari), sablon sahne render'i, toplu ice aktarma."""
import json
import shutil
import subprocess
import tarfile

import pytest

from studio import photo, product_catalog as pc, render
from studio import server as srv
from studio.project import KEYFRAME_DIR, PROJECT_FILE, ProjectError, load_project
from studio.remote import blender_render

PROMPT = ("Create a photograph from the layout in <ref_image_0>: the {pieces}-piece puzzle \"{title}\" ({size}) on an oak "
          "table in {room}. Keep the artwork and the {grid} piece grid exactly as shown.")


def catalog(**over):
    data = {
        "schema": 1, "catalog": "kis2026", "width": 1024, "height": 1280, "megapixels": 2,
        "vars": {"room": "a bright kitchen"},
        "variants": [
            {"id": "110", "label": "110 parça", "collection": "V_110", "vars": {"pieces": 110, "grid": "10 by 11", "size": "20.3 x 25.4 cm"}},
            {"id": "252", "label": "252 parça", "collection": "V_252", "vars": {"pieces": 252, "grid": "14 by 18", "size": "26.9 x 34.3 cm"}},
        ],
        "scenes": [
            {"id": "kapak", "name": "Kapak", "blend": "sahneler/kapak.blend", "camera": "KAM_01", "per": "product",
             "overlay": "infografik", "prompt": PROMPT},
            {"id": "mutfak", "name": "Mutfak", "blend": "sahneler/yasam.blend", "camera": "KAM_MUTFAK", "prompt": PROMPT,
             "refs": ["ortak/gorunum.png"]},
            {"id": "sonparca", "blend": "sahneler/yasam.blend", "camera": "KAM_MAKRO", "chain": "mutfak", "variants": ["252"],
             "prompt": PROMPT + " Same hands as in <ref_image_1>."},
        ],
        "products": [
            {"id": "winterstation", "title": "Winter Train Station", "default_variant": "252",
             "prints": {"110": "tasarimlar/ws_110.jpg", "252": "tasarimlar/ws_252.jpg"},
             "vars": {"room": "a dark olive room"}, "images": {"KUTU_ETIKET": {"252": "etiketler/ws_252.png"}},
             "overlays": {"infografik": "kapaklar/ws.png"}},
            {"id": "liman", "title": "Autumn Harbor", "prints": {"252": "tasarimlar/liman_252.jpg"},
             "overlays": {"infografik": "kapaklar/liman.png"}},
        ],
    }
    data.update(over)
    return data


@pytest.fixture
def cat_dir(tmp_path):
    root = tmp_path / "katalog"
    for rel in ("sahneler/kapak.blend", "sahneler/yasam.blend", "tasarimlar/ws_110.jpg", "tasarimlar/ws_252.jpg",
                "tasarimlar/liman_252.jpg", "etiketler/ws_252.png", "kapaklar/ws.png", "kapaklar/liman.png", "ortak/gorunum.png"):
        f = root / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"DATA-" + rel.encode())
    (root / pc.CATALOG_FILE).write_text(json.dumps(catalog()), encoding="utf-8")
    return root


@pytest.fixture
def ws(tmp_path):
    return srv.Workspace(tmp_path / "ws")


def test_catalog_builds_one_photo_project_per_product(cat_dir, ws):
    rep = ws.apply_catalog(str(cat_dir))
    assert rep["created"] == ["winterstation", "liman"] and rep["errors"] == [] and rep["photos"] == 7 and rep["renders"] == 7
    p = load_project(ws.dir("winterstation"))
    assert p.model == "flux3_klein" and (p.width, p.height) == (1024, 1280) and p.shots == []
    assert [x.id for x in p.photos] == ["kapak", "110_mutfak", "252_mutfak", "252_sonparca"]
    assert [r.id for r in p.renders] == ["y_kapak", "y_110_mutfak", "y_252_mutfak", "y_252_sonparca"]
    r = {x.id: x for x in p.renders}
    assert r["y_110_mutfak"].scene == "yasam" == r["y_252_sonparca"].scene and r["y_110_mutfak"].camera == "KAM_MUTFAK"
    assert r["y_110_mutfak"].images == {"URUN_BASKI": "04_assets/references/baski_110.jpg"}
    assert r["y_110_mutfak"].show == ["V_110"] and r["y_110_mutfak"].hide == ["V_252"]
    assert r["y_252_mutfak"].images == {"URUN_BASKI": "04_assets/references/baski_252.jpg",
                                        "KUTU_ETIKET": "04_assets/references/kutu_etiket_252.png"}
    assert r["y_kapak"].scene == "kapak" and r["y_kapak"].show == ["V_252"]          # urun basina: varsayilan varyant
    ph = {x.id: x for x in p.photos}
    assert ph["110_mutfak"].layout == f"{KEYFRAME_DIR}/y_110_mutfak.png" and ph["110_mutfak"].megapixels == 2
    assert ph["110_mutfak"].refs == ["04_assets/references/ortak_gorunum.png"]
    assert '110-piece puzzle "Winter Train Station" (20.3 x 25.4 cm)' in ph["110_mutfak"].prompt
    assert "in a dark olive room" in ph["110_mutfak"].prompt and "10 by 11 piece grid" in ph["110_mutfak"].prompt
    assert ph["252_sonparca"].refs == [f"{KEYFRAME_DIR}/252_mutfak.png"]              # zincir: ayni varyantin karesi
    assert ph["kapak"].overlays == ["04_assets/references/bindirme_infografik_252.png"] and ph["kapak"].name == "Kapak"
    assert ph["252_mutfak"].name == "Mutfak · 252 parça"
    d = ws.dir("winterstation")
    assert (d / "04_assets/blender_scenes/yasam.blend").read_bytes() == b"DATA-sahneler/yasam.blend"
    assert (d / "04_assets/references/baski_110.jpg").is_file() and (d / "04_assets/references/bindirme_infografik_252.png").is_file()
    liman = load_project(ws.dir("liman"))
    assert [x.id for x in liman.photos] == ["kapak", "252_mutfak", "252_sonparca"] and "a bright kitchen" in liman.photos[1].prompt
    detail = ws.detail("winterstation")                                               # yerlesimler render edilecek: hata degil
    assert detail["errors"] == [] and detail["photo_only"] and {x["state"] for x in detail["photos"]} == {"awaiting_render"}
    assert ws.summary("winterstation")["pending_renders"] == 4


def test_catalog_can_be_applied_again_and_updates_only_what_changed(cat_dir, ws):
    ws.apply_catalog(str(cat_dir))
    again = ws.apply_catalog(str(cat_dir))
    assert again["unchanged"] == ["winterstation", "liman"] and again["created"] == again["updated"] == [] and again["files_copied"] == 0
    data = catalog()
    data["products"][1]["vars"] = {"room": "a terracotta room"}
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(data), encoding="utf-8")
    third = ws.apply_catalog(str(cat_dir))
    assert third["updated"] == ["liman"] and third["unchanged"] == ["winterstation"]
    assert "a terracotta room" in load_project(ws.dir("liman")).photos[0].prompt
    only = ws.apply_catalog(str(cat_dir), only=["liman"])
    assert only["unchanged"] == ["liman"] and only["photos"] == 3


def test_catalog_errors_are_reported_per_product_without_stopping_the_rest(cat_dir, ws):
    data = catalog()
    data["products"][0]["prints"]["110"] = "tasarimlar/yok.jpg"
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(data), encoding="utf-8")
    rep = ws.apply_catalog(str(cat_dir))
    assert rep["created"] == ["liman"] and rep["errors"][0]["product"] == "winterstation" and "dosya yok" in rep["errors"][0]["error"]
    assert not (ws.root / "winterstation").exists()                                   # yarim proje birakilmaz

    ws.create("elle", "ltx25", 768, 1344)                                             # katalogdan olmayan projeye dokunulmaz
    data = catalog(prefix="")
    data["products"][1]["id"] = "elle"
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(data), encoding="utf-8")
    rep = ws.apply_catalog(str(cat_dir))
    assert any(e["product"] == "elle" and "bu katalogdan degil" in e["error"] for e in rep["errors"])
    assert load_project(ws.dir("elle")).model == "ltx25"

    bad = catalog()
    bad["scenes"][0]["prompt"] = "Create a photograph of {title} in the style of {yok} on a table."
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(bad), encoding="utf-8")
    rep = ws.apply_catalog(str(cat_dir))
    assert all("{yok}" in e["error"] for e in rep["errors"]) and len(rep["errors"]) == 2
    for broken in ({"variants": []}, {"scenes": [{**catalog()["scenes"][0], "chain": "yok"}]}):
        (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(catalog(**broken)), encoding="utf-8")
        with pytest.raises(srv.ApiError):
            ws.apply_catalog(str(cat_dir))
    with pytest.raises(ProjectError, match="bulunamadi"):
        pc.load_catalog(cat_dir / "yok")


def test_template_render_carries_camera_visibility_and_swapped_images(cat_dir, ws, tmp_path):
    ws.apply_catalog(str(cat_dir), only=["winterstation"])
    d = ws.dir("winterstation")
    outs = {o.id: o for o in render.planned_outputs(d, render.options(blender_version="5.3.0"))}
    o = outs["y_252_mutfak"]
    assert o.spec["camera"] == "KAM_MUTFAK" and o.spec["show"] == ["V_252"] and o.spec["hide"] == ["V_110"]
    assert set(o.images) == {"URUN_BASKI", "KUTU_ETIKET"} and o.target == f"{KEYFRAME_DIR}/y_252_mutfak.png"
    assert outs["y_110_mutfak"].digest != o.digest
    before = o.digest
    (d / "04_assets/references/baski_252.jpg").write_bytes(b"NEW-PRINT")              # baski degisti: yeniden render
    assert render.planned_outputs(d, render.options(blender_version="5.3.0"))[2].digest != before

    bundle = render.write_bundle(list(outs.values()), render.options(blender_version="5.3.0"), tmp_path / "b.tgz")
    with tarfile.open(bundle) as t:
        names = t.getnames()
        job = json.loads(t.extractfile("job.json").read())
    item = next(x for x in job["outputs"] if x["id"] == "y_252_mutfak")
    assert item["camera"] == "KAM_MUTFAK" and set(item["images"]) == {"URUN_BASKI", "KUTU_ETIKET"}
    assert all(v in names for v in item["images"].values())
    assert len([n for n in names if n.startswith("scenes/")]) == 2                    # iki .blend, dort cikti
    assert len([n for n in names if n.startswith("images/")]) == 3                    # 110 baski, 252 baski, etiket

    spec = blender_render.setup_spec(item, "/root")
    assert spec["images"]["URUN_BASKI"].replace("\\", "/") == "/root/" + item["images"]["URUN_BASKI"]
    assert spec["show"] == ["V_252"] and spec["camera"] == "KAM_MUTFAK"
    cmd = blender_render.render_cmd("/b/blender", "/root", item, "/o/f_")
    assert json.loads(cmd[-1])["hide"] == ["V_110"]


def test_folder_import_handles_catalogs_and_folders_of_projects(cat_dir, ws, tmp_path):
    rep = ws.import_many(str(cat_dir))
    assert rep["kind"] == "catalog" and rep["projects"] == ["winterstation", "liman"]
    many = tmp_path / "kartlar"
    for name in ("kart_a", "kart_b"):
        (many / name).mkdir(parents=True)
        (many / name / PROJECT_FILE).write_text(json.dumps({"project": name, "model": "ltx25", "width": 768, "height": 1344,
                                                            "shots": []}), encoding="utf-8")
    (many / "_kaynak").mkdir()
    (many / "notlar").mkdir()
    rep = ws.import_many(str(many))
    assert rep["kind"] == "folder" and rep["projects"] == ["kart_a", "kart_b"] and rep["errors"] == []
    rep = ws.import_many(str(many))                                                   # ikinci kez: zaten var
    assert rep["projects"] == [] and len(rep["errors"]) == 2
    with pytest.raises(srv.ApiError):
        ws.import_many(str(tmp_path / "kartlar" / "notlar"))


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg yok")
def test_overlay_layers_are_composited_into_a_deliverable(cat_dir, ws):
    ws.apply_catalog(str(cat_dir), only=["liman"])
    d = ws.dir("liman")

    def png(path, color, size):
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"color={color}:s={size}", "-frames:v", "1", str(path)], check=True)

    png(d / KEYFRAME_DIR / "kapak.png", "red", "64x80")
    png(d / "04_assets/references/bindirme_infografik_252.png", "blue@0.5", "32x40,format=rgba")
    lines = []
    made = photo.finish_photos(d, load_project(d), say=lines.append)
    out = d / "05_outputs/gorseller/kapak.jpg"
    assert made == ["kapak"] and out.is_file() and out.stat().st_size > 100
    assert photo.finish_photos(d, load_project(d), say=lines.append) == []            # guncel: yeniden yapilmaz
    kapak = next(x for x in ws.detail("liman")["photos"] if x["id"] == "kapak")
    assert kapak["final_url"] and kapak["overlays"] == 1


def test_scene_file_can_differ_per_variant(cat_dir, ws):
    """Olcusu / orani farkli varyantlar icin ayri sablon dosyasi: blend yolunda {variant}."""
    for v in ("110", "252"):
        (cat_dir / "sahneler" / f"masa_{v}.blend").write_bytes(b"BLEND-" + v.encode())
    data = catalog()
    data["scenes"][1]["blend"] = "sahneler/masa_{variant}.blend"
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(data), encoding="utf-8")
    assert ws.apply_catalog(str(cat_dir), only=["winterstation"])["errors"] == []
    p = load_project(ws.dir("winterstation"))
    r = {x.id: x.scene for x in p.renders}
    assert r["y_110_mutfak"] == "masa_110" and r["y_252_mutfak"] == "masa_252" and r["y_252_sonparca"] == "yasam"
    assert (ws.dir("winterstation") / "04_assets/blender_scenes/masa_110.blend").read_bytes() == b"BLEND-110"
    (cat_dir / "sahneler" / "masa_110.blend").unlink()
    rep = ws.apply_catalog(str(cat_dir), only=["winterstation"])
    assert "dosya yok" in rep["errors"][0]["error"] and "masa_110.blend" in rep["errors"][0]["error"]


def test_scene_declares_which_product_images_it_uses(cat_dir, ws):
    """Kutu etiketi yalniz kutunun oldugu sahnede degistirilir; baska sahnede o ad yoktur ve render dururdu."""
    data = catalog()
    data["scenes"][1]["slots"] = []                       # mutfak: kutu yok
    data["scenes"][2]["slots"] = ["KUTU_ETIKET"]          # sonparca: kutu var
    (cat_dir / pc.CATALOG_FILE).write_text(json.dumps(data), encoding="utf-8")
    assert ws.apply_catalog(str(cat_dir), only=["winterstation"])["errors"] == []
    r = {x.id: x.images for x in load_project(ws.dir("winterstation")).renders}
    assert set(r["y_252_mutfak"]) == {"URUN_BASKI"} and set(r["y_252_sonparca"]) == {"URUN_BASKI", "KUTU_ETIKET"}
    assert set(r["y_kapak"]) == {"URUN_BASKI", "KUTU_ETIKET"}                         # bildirilmemis: hepsi
