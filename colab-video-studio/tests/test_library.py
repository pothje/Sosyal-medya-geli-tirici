"""Kalici yerel varlik kutuphanesi (AssetLibrary) + HTTP API testleri."""
import http.client
import io
import json
import threading

import pytest
from PIL import Image

from studio.library import AssetLibrary, CATEGORY_ORDER, INDEX_DB, LibraryError
from studio.project import PROJECT_FILE, ensure_layout
from studio.server import App, Doctor, make_server


def _png_bytes(color=(180, 90, 40), size=(64, 48)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color=color).save(buf, format="PNG")
    return buf.getvalue()


class FakeDoctor(Doctor):
    def __init__(self):
        pass

    def report(self, fresh=False):
        return {"colab": {"found": True, "logged_in": True, "balance": 100.0}, "blender": {"found": False},
                "ffmpeg": {"found": True}}


class Client:
    def __init__(self, port, token):
        self.port, self.token = port, token

    def req(self, method, path, body=None, headers=None, raw=None, auth=True):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"X-Studio-Token": self.token} if auth else {}
        h.update(headers or {})
        data = raw if raw is not None else (json.dumps(body).encode("utf-8") if body is not None else None)
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        payload = r.read()
        conn.close()
        return r, payload

    def json(self, method, path, body=None, **kw):
        r, payload = self.req(method, path, body, **kw)
        return r.status, json.loads(payload)


@pytest.fixture
def served_lib(project_dir, tmp_path):
    ui = tmp_path / "_ui"
    ui.mkdir()
    (ui / "index.html").write_text("<html>studio</html>", encoding="utf-8")
    app = App(tmp_path, ui_dir=ui, runners={}, doctor=FakeDoctor())
    server = make_server(app, 0)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    yield Client(server.server_address[1], app.token), app
    server.shutdown()
    server.server_close()


def test_library_crud_refs_variations_and_index_rebuild(tmp_path):
    lib = AssetLibrary(tmp_path / "lib")
    assert set(lib.list_assets()["counts"].keys()) == set(CATEGORY_ORDER)

    # Olustur (Turkce ad -> temiz ID, urunlerde deterministik koruma varsayilan acik)
    chr1 = lib.create_asset(
        category="characters",
        name="Ayla Şahin",
        description="Sıcak gülümseyen genç kadın",
        tags=["Ana Karakter", "Kış", "ana karakter"],
        visual_characteristics={"identity_anchor": "young woman with auburn wavy hair and cream sweater"},
    )
    assert chr1["id"] == "chr_001_ayla_sahin"
    assert chr1["tags"] == ["ana karakter", "kış"]
    assert chr1["deterministic_protection"]["enabled"] is False

    prd1 = lib.create_asset(category="products", name="Noel Köyü 520", tags=["520pc", "noel"])
    assert prd1["id"] == "prd_001_noel_koyu_520"
    assert prd1["deterministic_protection"]["enabled"] is True

    # Referans yukle (gorsel + ses)
    png1 = _png_bytes((200, 120, 60), (96, 64))
    png2 = _png_bytes((40, 120, 210), (120, 80))
    chr1 = lib.add_reference(chr1["id"], "on_yuz.png", io.BytesIO(png1), len(png1), slot="front", caption="Ön görünüm")
    assert chr1["image_count"] == 1
    assert chr1["references"][0]["width"] == 96 and chr1["references"][0]["height"] == 64
    assert chr1["thumb_url"] and "thumb.webp" in chr1["thumb_url"]
    r1_id = chr1["references"][0]["id"]
    assert chr1["default_ref_id"] == r1_id

    # Varyasyon ekle ve ikinci gorseli varyasyona bagla
    chr1 = lib.add_variation(chr1["id"], "Kışlık Kazak", notes="Krem örgü kazak versiyonu")
    v_id = chr1["variations"][0]["id"]
    chr1 = lib.add_reference(chr1["id"], "kiyafet.png", io.BytesIO(png2), len(png2), slot="clothing", variation=v_id)
    r2_id = chr1["references"][1]["id"]
    assert chr1["references"][1]["variation"] == v_id

    # Kapak gorselini degistir ve yeniden adlandir
    chr1 = lib.update_reference(chr1["id"], r2_id, caption="Kış kazak detayı", set_default=True)
    assert chr1["default_ref_id"] == r2_id
    chr1 = lib.update_asset(chr1["id"], {"name": "Ayla (Ana)", "tags": ["hero", "kış"]})
    assert chr1["name"] == "Ayla (Ana)" and chr1["tags"] == ["hero", "kış"]

    # Arama & kategori/etiket filtreleme
    assert len(lib.list_assets(category="characters")["assets"]) == 1
    assert len(lib.list_assets(q="auburn")["assets"]) == 1
    assert len(lib.list_assets(tag="520pc")["assets"]) == 1

    # SQLite indeksi silinse bile diskteki asset.json'lardan sifirdan yeniden kurulur
    (tmp_path / "lib" / INDEX_DB).unlink()
    lib2 = AssetLibrary(tmp_path / "lib")
    listed = lib2.list_assets()
    assert listed["total"] == 2
    assert {a["id"] for a in listed["assets"]} == {chr1["id"], prd1["id"]}

    # Varyasyon silinince bagli referansin variation alani temizlenir (dosya korunur)
    chr1 = lib2.delete_variation(chr1["id"], v_id)
    assert chr1["variations"] == []
    assert next(r for r in chr1["references"] if r["id"] == r2_id)["variation"] is None

    # Referans silme + varlik silme
    chr1 = lib2.delete_reference(chr1["id"], r2_id)
    assert chr1["ref_count"] == 1 and chr1["default_ref_id"] == r1_id
    assert lib2.delete_asset(chr1["id"])["deleted"] is True
    with pytest.raises(LibraryError):
        lib2.get_asset(chr1["id"])


def test_import_from_project_and_copy_to_project(tmp_path):
    proj = tmp_path / "xmas_test"
    ensure_layout(proj)
    (proj / "04_assets" / "designs").mkdir(parents=True, exist_ok=True)
    (proj / "04_assets" / "blender_scenes").mkdir(parents=True, exist_ok=True)
    (proj / "04_assets" / "designs" / "baski.png").write_bytes(_png_bytes((220, 50, 50)))
    (proj / "04_assets" / "references" / "kutu_on.png").write_bytes(_png_bytes((50, 180, 90)))
    (proj / "04_assets" / "blender_scenes" / "puzzle.blend").write_bytes(b"BLENDER-v503")
    (proj / PROJECT_FILE).write_text(
        json.dumps({"project": "xmas_test", "notes": "Noel puzzle", "renders": [{"id": "r1", "protect": ["PuzzleBoard"]}]}),
        encoding="utf-8",
    )

    lib = AssetLibrary(tmp_path / "_library")
    imported = lib.import_from_project(proj, "xmas_test")
    assert imported["category"] == "products"
    assert imported["deterministic_protection"]["protect_objects"] == ["PuzzleBoard"]
    slots = {r["slot"] for r in imported["references"]}
    assert {"artwork", "box", "blender_scene"} <= slots

    # Ayni projeyi tekrar aktarmak SHA-256 tekillestirmesiyle kopya yaratmaz
    count_before = imported["ref_count"]
    reimported = lib.import_from_project(proj, "xmas_test")
    assert reimported["id"] == imported["id"]
    assert reimported["ref_count"] == count_before

    # Kutuphaneden baska bir projeye referans kopyalama
    other = tmp_path / "yeni_proje"
    ensure_layout(other)
    art_ref = next(r for r in imported["references"] if r["slot"] == "artwork")
    copied = lib.copy_ref_to_project(imported["id"], art_ref["id"], other, "yeni_proje")
    assert (other / copied["path"]).is_file()
    updated = lib.get_asset(imported["id"])
    assert "yeni_proje" in updated["associated_projects"]


def test_library_http_api_and_security(served_lib):
    c, app = served_lib

    # Yetkisiz erisim engellenir
    assert c.json("GET", "/api/library", auth=False)[0] == 401

    # Olustur + gorsel yukle + dosya sunumu + PATCH + DELETE
    st, created = c.json("POST", "/api/library", {
        "category": "lighting",
        "name": "Altın Saat Pencere",
        "description": "Sıcak öğleden sonra güneş ışığı",
        "tags": ["sıcak", "pencere"],
    })
    assert st == 200 and created["id"].startswith("lgt_001_")
    aid = created["id"]

    png = _png_bytes((255, 200, 120), (80, 60))
    st, with_ref = c.json("POST", f"/api/library/{aid}/refs/gunes.png?slot=key_light&caption=Gunes", raw=png)
    assert st == 200 and with_ref["image_count"] == 1
    ref_url = with_ref["references"][0]["url"]
    rid = with_ref["references"][0]["id"]

    # Dosya yetkili okunur, yetkisiz reddedilir, path traversal reddedilir
    r_unauth, _ = c.req("GET", ref_url, auth=False)
    assert r_unauth.status == 401
    r_ok, payload = c.req("GET", ref_url)
    assert r_ok.status == 200 and payload == png
    r_trav, _ = c.req("GET", f"/library-files/lighting/{aid}/../../.index.sqlite")
    assert r_trav.status == 404

    # PATCH metadata ve referans
    st, patched = c.json("PATCH", f"/api/library/{aid}", {"name": "Sıcak Altın Saat", "tags": ["golden"]})
    assert st == 200 and patched["name"] == "Sıcak Altın Saat"
    st, rpatched = c.json("PATCH", f"/api/library/{aid}/refs/{rid}", {"slot": "atmosphere", "caption": "Yumuşak ışık"})
    assert st == 200 and rpatched["references"][0]["slot"] == "atmosphere"

    # Projeye kopyala (`demo` projesi fixture'da hazir)
    st, used = c.json("POST", f"/api/library/{aid}/refs/{rid}/use-in-project", {"project": "demo", "kind": "references"})
    assert st == 200 and used["path"].startswith("04_assets/references/lib_")

    # Projeden kutuphaneye aktar
    st, imp = c.json("POST", "/api/library/import-project", {"project": "demo", "category": "products"})
    assert st == 200 and imp["category"] == "products"

    # Arama & silme
    st, listed = c.json("GET", "/api/library?category=lighting&q=alt%C4%B1n")
    assert st == 200 and len(listed["assets"]) == 1
    st, deleted = c.json("DELETE", f"/api/library/{aid}")
    assert st == 200 and deleted["deleted"] is True
    assert c.json("GET", f"/api/library/{aid}")[0] == 404
