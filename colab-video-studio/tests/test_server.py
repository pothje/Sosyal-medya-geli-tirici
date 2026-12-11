"""Yerel motor servisi: yetki, projeler, kaydetme, yukleme, dosya sunumu, is kuyrugu."""
import http.client
import json
import shutil
import threading
import time

import pytest

from studio.project import KEYFRAME_DIR, PROJECT_FILE, RENDER_DIR
from studio.server import App, Doctor, make_server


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
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        payload = r.read()
        conn.close()
        return r, payload

    def json(self, method, path, body=None, **kw):
        r, payload = self.req(method, path, body, **kw)
        return r.status, json.loads(payload)


@pytest.fixture
def served(project_dir, tmp_path):
    """Calisma alani = tmp_path; icinde 'demo' projesi. (istemci, uygulama, olaylar)"""
    events = {"started": threading.Event(), "release": threading.Event(), "calls": []}

    def runner(project_dir, params, say, on_status, should_stop):
        events["calls"].append((project_dir.name, params))
        events["started"].set()
        say("basladi")
        on_status({"phase": "running", "message": "shot 1/1"})
        while not events["release"].is_set() and not should_stop():
            time.sleep(0.01)
        if should_stop():
            from studio.orchestrator import RunError
            raise RunError("kullanici iptal etti")
        return {"done": ["s1"], "failed": []}

    ui = tmp_path / "_ui"
    ui.mkdir()
    (ui / "index.html").write_text("<html>studio</html>", encoding="utf-8")
    app = App(tmp_path, ui_dir=ui, runners={"generate": runner, "render": runner}, doctor=FakeDoctor())
    server = make_server(app, 0)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    yield Client(server.server_address[1], app.token), app, events
    events["release"].set()
    server.shutdown()
    server.server_close()


def wait_state(c, job_id, states, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        _, j = c.json("GET", f"/api/jobs/{job_id}")
        if j["state"] in states:
            return j
        time.sleep(0.02)
    raise AssertionError(f"is {states} durumuna gelmedi: {j}")


# -- yetki -----------------------------------------------------------------------
def test_api_requires_token_and_local_host(served):
    c, app, _ = served
    assert c.json("GET", "/api/state", auth=False)[0] == 401
    assert c.json("GET", "/api/state", headers={"X-Studio-Token": "yanlis"}, auth=False)[0] == 401
    assert c.json("GET", "/api/state")[0] == 200
    assert c.json("GET", "/api/state", headers={"Host": "evil.example"})[0] == 403          # DNS rebinding
    assert c.json("POST", "/api/projects/demo/generate", {}, headers={"Origin": "https://evil.example"})[0] == 403


def test_index_sets_cookie_that_authorizes(served):
    c, app, _ = served
    r, body = c.req("GET", "/", auth=False)
    cookie = r.getheader("Set-Cookie")
    assert b"studio" in body and "HttpOnly" in cookie and "SameSite=Strict" in cookie
    status, _ = c.json("GET", "/api/state", headers={"Cookie": cookie.split(";")[0]}, auth=False)
    assert status == 200
    r, body = c.req("GET", "/projects/demo", auth=False)       # SPA yolu -> index
    assert r.status == 200 and b"studio" in body


# -- projeler --------------------------------------------------------------------
def test_list_and_detail(served):
    c, _, _ = served
    _, data = c.json("GET", "/api/projects")
    assert [p["name"] for p in data["projects"]] == ["demo"]
    assert data["projects"][0]["shots"] == 2 and data["projects"][0]["thumb"].startswith("/files/demo/")
    status, d = c.json("GET", "/api/projects/demo")
    assert status == 200 and d["valid"] and d["model"]["id"] == "minimax_h3"
    s1 = d["shots"][0]
    assert s1["state"] == "pending" and s1["output"] is None
    assert s1["inputs"]["first"]["exists"] and s1["inputs"]["last"]["url"].endswith(f"s1_last.png?v={s1['inputs']['last']['url'].split('=')[-1]}")
    assert c.json("GET", "/api/projects/yok")[0] == 404
    assert c.json("GET", "/api/projects/..%2F..")[0] == 404


def test_detail_reports_missing_input_and_fresh_output(served, project_dir):
    c, _, _ = served
    (project_dir / KEYFRAME_DIR / "s2_first.png").unlink()
    _, d = c.json("GET", "/api/projects/demo")
    assert not d["valid"] and d["errors"]
    assert d["shots"][1]["state"] == "missing_input" and not d["shots"][1]["inputs"]["first"]["exists"]


def test_input_coming_from_a_pending_render_is_not_an_error(served, project_dir):
    """Girdisi tanimli bir Blender ciktisindan gelecek shot 'uretilemez' degildir: once render alinir."""
    c, _, _ = served
    (project_dir / KEYFRAME_DIR / "s2_first.png").unlink()
    scenes = project_dir / "04_assets" / "blender_scenes"
    scenes.mkdir(parents=True, exist_ok=True)
    (scenes / "masa.blend").write_bytes(b"BLENDER")
    raw = json.loads((project_dir / "project.json").read_text(encoding="utf-8"))
    raw["renders"] = [{"id": "s2_first", "scene": "masa", "type": "still", "pass": "beauty", "frame": 1}]
    (project_dir / "project.json").write_text(json.dumps(raw), encoding="utf-8")

    _, d = c.json("GET", "/api/projects/demo")
    s2 = d["shots"][1]
    assert d["errors"] == [] and d["awaiting_render"] == ["s2"] and not d["valid"]
    assert s2["state"] == "awaiting_render" and s2["inputs"]["first"] == {
        "ref": s2["inputs"]["first"]["ref"], "exists": False, "url": None, "render": "s2_first"}
    assert d["shots"][0]["inputs"]["first"]["render"] is None            # dosyasi duran girdi render'a baglanmaz
    assert "s2" in d["estimate"]["by_shot"] and d["download"]["pending_gb"] > 0   # onay penceresi tahmin gosterebilsin

    # Render'la gelmeyecek bir eksik varsa hata yine hatadir.
    (project_dir / KEYFRAME_DIR / "s1_first.png").unlink()
    _, d = c.json("GET", "/api/projects/demo")
    assert d["errors"] and d["shots"][0]["state"] == "missing_input" and d["shots"][1]["state"] == "awaiting_render"


def test_catalog_lists_models_with_license(served):
    c, _, _ = served
    _, data = c.json("GET", "/api/catalog")
    by = {m["id"]: m for m in data["models"]}
    assert set(by) == {"minimax_h3", "kandinsky6", "wan22", "wan_vace", "ltx25", "infinitetalk"}
    assert by["ltx25"]["gated"] and by["ltx25"]["repo"] == "Lightricks/LTX-2.5" and not by["wan22"]["gated"]
    assert by["ltx25"]["presets"] == [] and by["ltx25"]["license"]["note"] and not by["ltx25"]["license"]["warning"]
    assert by["minimax_h3"]["license"]["warning"] and by["minimax_h3"]["audio"]
    assert by["wan22"]["presets"] == ["fast", "full"] and "control" in by["wan22"]["modes"]
    assert by["wan22"]["mode_inputs"]["flf2v"]["required"] == ["first", "last"]


def test_create_validates_name_model_and_size(served, tmp_path):
    c, _, _ = served
    status, d = c.json("POST", "/api/projects", {"name": "yeni", "model": "wan22", "width": 720, "height": 896})
    assert status == 200 and d["valid"] and d["shots"] == []
    assert (tmp_path / "yeni" / PROJECT_FILE).is_file() and (tmp_path / "yeni" / KEYFRAME_DIR).is_dir()
    assert c.json("POST", "/api/projects", {"name": "yeni", "model": "wan22", "width": 720, "height": 896})[0] == 409
    assert c.json("POST", "/api/projects", {"name": "../x", "model": "wan22", "width": 720, "height": 896})[0] == 400
    assert c.json("POST", "/api/projects", {"name": "b", "model": "sora", "width": 720, "height": 896})[0] == 400
    status, err = c.json("POST", "/api/projects", {"name": "c", "model": "wan22", "width": 721, "height": 896})
    assert status == 422 and err["details"] and not (tmp_path / "c").exists()


def test_save_validates_and_keeps_backup(served, project_dir):
    c, _, _ = served
    _, d = c.json("GET", "/api/projects/demo")
    data = d["project"]
    data["shots"][1]["prompt"] = "yeni prompt"
    status, d2 = c.json("PUT", "/api/projects/demo", data)
    assert status == 200 and d2["project"]["shots"][1]["prompt"] == "yeni prompt"
    assert json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))["shots"][1]["prompt"] == "yeni prompt"
    assert len(list((project_dir / "05_outputs/logs/project_backups").glob("*.json"))) == 1

    data["shots"][0]["length"] = 100                     # H3: 17n+5 degil
    status, err = c.json("PUT", "/api/projects/demo", data)
    assert status == 422 and any("length" in x for x in err["details"])
    data["shots"][0]["length"] = 124
    data["shots"][0]["mode"] = "v2v"
    status, err = c.json("PUT", "/api/projects/demo", data)
    assert status == 422 and err["details"]
    assert json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))["shots"][0]["mode"] == "fl2va"   # bozulmadi


# -- dosyalar --------------------------------------------------------------------
def test_upload_and_serve_with_range(served, project_dir):
    c, _, _ = served
    data = bytes(range(256)) * 4
    status, a = c.json("POST", "/api/projects/demo/assets/keyframes/yeni%20kare.png", raw=data)
    assert status == 200 and a["bytes"] == 1024 and a["path"] == f"{KEYFRAME_DIR}/yeni kare.png"
    r, body = c.req("GET", "/files/demo/04_assets/keyframes/yeni%20kare.png")
    assert r.status == 200 and body == data and r.getheader("Content-Type") == "image/png"
    r, body = c.req("GET", "/files/demo/04_assets/keyframes/yeni%20kare.png", headers={"Range": "bytes=10-19"})
    assert r.status == 206 and body == data[10:20] and r.getheader("Content-Range") == "bytes 10-19/1024"
    r, body = c.req("GET", "/files/demo/04_assets/keyframes/yeni%20kare.png", headers={"Range": "bytes=-4"})
    assert r.status == 206 and body == data[-4:]
    assert c.req("GET", "/files/demo/04_assets/keyframes/yeni%20kare.png", headers={"Range": "bytes=5000-"})[0].status == 416


def test_upload_and_file_serving_reject_bad_paths(served, tmp_path):
    c, _, _ = served
    assert c.json("POST", "/api/projects/demo/assets/keyframes/kotu.exe", raw=b"x")[0] == 400
    assert c.json("POST", "/api/projects/demo/assets/sirlar/a.png", raw=b"x")[0] == 400
    assert c.json("POST", "/api/projects/demo/assets/scenes/sahne.blend", raw=b"BLENDER")[0] == 200
    (tmp_path / "gizli.txt").write_text("sir", encoding="utf-8")
    assert c.req("GET", "/files/demo/..%2Fgizli.txt")[0].status == 404
    assert c.req("GET", "/files/demo/project.json", auth=False)[0].status == 401
    (tmp_path / "demo" / "betik.py").write_text("x", encoding="utf-8")
    assert c.req("GET", "/files/demo/betik.py")[0].status == 403


# -- isler -----------------------------------------------------------------------
def test_jobs_run_one_at_a_time_and_report_progress(served):
    c, _, ev = served
    status, j1 = c.json("POST", "/api/projects/demo/generate", {"only": ["s1"], "force": True})
    assert status == 200 and j1["kind"] == "generate"
    _, j2 = c.json("POST", "/api/projects/demo/render", {})
    assert ev["started"].wait(5)
    running = wait_state(c, j1["id"], {"running"})
    assert running["status"] == {"phase": "running", "message": "shot 1/1"} and running["lines"] == ["basladi"]
    assert c.json("GET", f"/api/jobs/{j2['id']}")[1]["state"] == "queued"          # sirada bekliyor
    assert c.json("GET", "/api/state")[1]["busy"]
    ev["release"].set()
    done = wait_state(c, j1["id"], {"done"})
    assert done["result"] == {"done": ["s1"], "failed": []}
    wait_state(c, j2["id"], {"done"})
    assert ev["calls"][0] == ("demo", {"only": ["s1"], "force": True, "gpu": None, "samples": None})
    assert [j["id"] for j in c.json("GET", "/api/jobs")[1]["jobs"]] == [j1["id"], j2["id"]]
    assert not c.json("GET", "/api/state")[1]["busy"]


def test_cancel_running_and_queued_jobs(served):
    c, _, ev = served
    _, j1 = c.json("POST", "/api/projects/demo/generate", {})
    _, j2 = c.json("POST", "/api/projects/demo/generate", {})
    wait_state(c, j1["id"], {"running"})
    assert c.json("POST", f"/api/jobs/{j2['id']}/cancel")[1]["state"] == "cancelled"
    assert c.json("POST", f"/api/jobs/{j1['id']}/cancel")[1]["cancelling"]
    assert "iptal" in wait_state(c, j1["id"], {"cancelled"})["error"]
    assert len(ev["calls"]) == 1                              # siradaki hic baslamadi


def test_job_validation(served):
    c, _, _ = served
    assert c.json("POST", "/api/projects/yok/generate", {})[0] == 404
    assert c.json("POST", "/api/projects/demo/generate", {"only": "s1"})[0] == 400
    assert c.json("GET", "/api/jobs/000000000000")[0] == 404
    assert c.json("GET", "/api/doctor")[1]["colab"]["logged_in"]


def test_download_sizes_count_side_models():
    """Onay penceresi yan modellerin dosyalarini da saymali (2026-11-17: 53,9 GB dedi, 85,3 GB indi)."""
    from studio.adapters import minimax_h3
    from studio.project import Project
    from studio.server import download_sizes

    p = Project.model_validate({"project": "p", "model": "minimax_h3", "width": 768, "height": 1344, "shots": [
        {"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x"},
        {"id": "b", "mode": "ref", "ref": "r.png", "prompt": "the box from <Picture 1>", "preset": "draft"},
        {"id": "c", "mode": "control", "control": "d.mp4", "prompt": "x", "preset": "draft"},
    ]})
    d = download_sizes(minimax_h3, "validated-40", p, {"a", "b", "c"})
    assert d["by_shot"]["a"] == 53.9                                   # yalniz ana set
    assert d["by_shot"]["c"] > d["by_shot"]["b"] > 53.9                # ref2v LoRA, ustune ControlNet yamasi
    assert d["pending_gb"] > d["by_shot"]["c"] + 20                    # iki ana model birlikte
    assert download_sizes(minimax_h3, "validated-40", p, set())["pending_gb"] == 0.0


def test_shot_templates_are_valid_for_the_catalog():
    from studio.catalog import ADAPTERS, get_adapter
    from studio.project import MODE_INPUTS
    from studio.server import shot_templates

    ts = shot_templates()
    assert len(ts) >= 5 and len({t["id"] for t in ts}) == len(ts)
    all_modes = {m for n in ADAPTERS for m in get_adapter(n).MANIFEST["capabilities"]}
    for t in ts:
        assert t["mode"] in MODE_INPUTS and t["mode"] in all_modes
        assert t["prompt"].count("{product}") == 1 and t["label"] and t["what"] and t["needs"]
        assert "Audio:" not in t["prompt"]                      # ses cumlesi ayri: sessiz modelde eklenmez
        assert t["id"].replace("_", "").isalnum()                # shot kimliginin parcasi olur


def test_job_history_survives_a_restart_and_running_jobs_are_marked_interrupted(tmp_path):
    """Program kapanip acilinca is gecmisi kaybolmaz; o sirada calisan is 'yarida kaldi' olur, yeniden BASLATILMAZ."""
    import json as _json
    import threading as _threading
    import time as _time

    from studio.server import JobManager, Workspace

    ws_dir = tmp_path / "ws"
    (ws_dir / "p").mkdir(parents=True)
    (ws_dir / "p" / "project.json").write_text(_json.dumps({"project": "p", "model": "wan22", "width": 720, "height": 1280, "shots": []}))
    path = tmp_path / "jobs.json"
    gate, started = _threading.Event(), _threading.Event()

    def runner(d, params, say, on_status, should_stop):
        say("basladi")
        if params.get("block"):
            started.set()
            gate.wait(5)
        return {"done": ["x"], "failed": []}

    jm = JobManager(Workspace(ws_dir), {"generate": runner}, path=path)
    done = jm.submit("generate", "p", {})
    for _ in range(100):
        if jm.get(done["id"])["state"] == "done":
            break
        _time.sleep(0.02)
    running = jm.submit("generate", "p", {"block": True})
    assert started.wait(3)
    queued = jm.submit("generate", "p", {})
    saved = {j["id"]: j["state"] for j in _json.loads(path.read_text(encoding="utf-8"))}
    assert saved == {done["id"]: "done", running["id"]: "running", queued["id"]: "queued"}

    calls = []
    jm2 = JobManager(Workspace(ws_dir), {"generate": lambda *a: calls.append(a) or {"done": []}}, path=path)   # "yeniden acilis"
    by = {j["id"]: j for j in jm2.list()}
    assert by[done["id"]]["state"] == "done" and by[done["id"]]["lines"] == ["basladi"]
    assert by[running["id"]]["state"] == "error" and by[running["id"]]["error_code"] == "interrupted"
    assert "çalışıyordu" in by[running["id"]]["error"]
    assert by[queued["id"]]["error_code"] == "interrupted" and "başlatılmadı" in by[queued["id"]]["error"]
    _time.sleep(0.1)
    assert calls == [] and not jm2.busy()                              # hicbiri kendiliginden yeniden calismadi
    gate.set()


def test_session_is_kept_only_when_a_matching_job_is_queued(tmp_path):
    """Oturum, sirada ayni modelle (once render gerektirmeyen) bir video isi varsa acik birakilir; yoksa kapatilir."""
    import json as _json
    from types import SimpleNamespace
    from studio import server as srv
    from studio.project import ensure_layout

    ws = srv.Workspace(tmp_path / "ws")

    def make(name, model):
        d = ws.root / name
        ensure_layout(d)
        (d / srv.PROJECT_FILE).write_text(_json.dumps({"project": name, "model": model, "width": 768, "height": 1152,
                                                       "shots": []}), encoding="utf-8")

    make("a", "ltx25"); make("b", "ltx25"); make("c", "wan22")
    queue = []
    ctx = SimpleNamespace(ws=ws, jobs=SimpleNamespace(next_queued=lambda: queue[0] if queue else None))
    cfg = dict(srv.settings_mod.DEFAULTS)
    decide = srv._keep_decider(ctx, cfg, "A100")

    assert decide("ltx25") == 0                                           # sira bos -> hemen kapat
    queue[:] = [{"kind": "generate", "project": "b", "params": {"projects": ["b"]}}]
    assert decide("ltx25") == srv.HANDOFF_S                               # ayni model sirada -> acik birak
    assert decide("wan22") == 0                                           # biten is baska modeldi
    queue[:] = [{"kind": "generate", "project": "c", "params": {}}]
    assert decide("ltx25") == 0                                           # siradaki baska model
    queue[:] = [{"kind": "generate", "project": "b", "params": {"gpu": "L4"}}]
    assert decide("ltx25") == 0                                           # siradaki baska kart
    queue[:] = [{"kind": "render", "project": "b", "params": {}}]
    assert decide("ltx25") == 0                                           # siradaki render isi
    queue[:] = [{"kind": "generate", "project": "b", "params": {}}]
    cfg["keep_session_min"] = 5
    assert srv._keep_decider(ctx, cfg, "A100")("ltx25") == 300            # ayardaki bekleme daha uzunsa o gecerli


def test_keep_decider_checks_matching_photo_model_and_photo_pipeline(tmp_path):
    """Farkli fotograf modelleri (flux3_klein vs flux2_dev) arasinda oturum bosuna acik tutulmamali."""
    import json as _json
    from types import SimpleNamespace
    from studio import server as srv
    from studio.project import KEYFRAME_DIR, ensure_layout

    ws = srv.Workspace(tmp_path / "ws")

    def make_photo(name, model):
        d = ws.root / name
        ensure_layout(d)
        (d / KEYFRAME_DIR / "lay.png").write_bytes(b"PNG")
        (d / srv.PROJECT_FILE).write_text(_json.dumps({
            "project": name, "model": model, "width": 1024, "height": 1280, "shots": [],
            "photos": [{"id": "p1", "layout": "lay.png", "prompt": "Create a photograph of a puzzle on a table."}],
        }), encoding="utf-8")

    make_photo("pk", "flux3_klein")
    make_photo("pd", "flux2_dev")
    queue = []
    ctx = SimpleNamespace(ws=ws, jobs=SimpleNamespace(next_queued=lambda: queue[0] if queue else None))
    decide = srv._keep_decider(ctx, dict(srv.settings_mod.DEFAULTS), "A100")

    queue[:] = [{"kind": "photo", "project": "pk", "params": {}}]
    assert decide("flux3_klein") == srv.HANDOFF_S                         # ayni fotograf modeli -> devret
    assert decide("flux2_dev") == 0                                       # farkli fotograf modeli -> kapat

    queue[:] = [{"kind": "photo", "project": "pd", "params": {}}]
    assert decide("flux3_klein") == 0                                     # siradaki flux2_dev -> flux3_klein'i kapat
    assert decide("flux2_dev") == srv.HANDOFF_S

    queue[:] = [{"kind": "pipeline", "project": "pk", "params": {}}]      # rendersiz fotograf projesi -> devret
    assert decide("flux3_klein") == srv.HANDOFF_S
    assert decide("flux2_dev") == 0
    assert decide("ltx25") == 0


def test_shutdown_endpoint_releases_keeper_cancels_jobs_and_requires_token(served):
    """POST /api/shutdown yetki ister; acik KEEPER oturumunu kapatir ve kuyruktaki/calisan isleri durdurur."""
    from studio.orchestrator import KEEPER
    from test_orchestrator import FakeDriver

    c, app, ev = served
    assert c.json("POST", "/api/shutdown", {}, auth=False)[0] == 401

    fake_drv = FakeDriver([None], {})
    KEEPER.put(fake_drv, "studio-kept-shutdown", ("A100", "flux3_klein", "p"), None, 120)
    try:
        _, j1 = c.json("POST", "/api/projects/demo/generate", {})
        _, j2 = c.json("POST", "/api/projects/demo/generate", {})
        wait_state(c, j1["id"], {"running"})

        status, res = c.json("POST", "/api/shutdown", {"wait_s": 2.0})
        assert status == 200 and res["ok"] is True
        assert res["released"] is True and res["cancelled"] == 2 and res["busy"] is False
        assert fake_drv.stopped == ["studio-kept-shutdown"]
        assert KEEPER.peek() is None
    finally:
        KEEPER.release()


def test_photo_project_summary_renders_and_stats_production(tmp_path):
    """Fotoğraf projeleri özetlerde toplam render sayısını, üretim istatistiğinde ise model + fotoğraf sayısını bildirir."""
    import json as _json
    from studio import server as srv, stats as stats_mod
    from studio.project import KEYFRAME_DIR, ensure_layout
    from studio.render import SCENE_DIR

    ws = srv.Workspace(tmp_path / "ws")
    d = ws.root / "katalog_demo"
    ensure_layout(d)
    (d / SCENE_DIR).mkdir(parents=True, exist_ok=True)
    (d / SCENE_DIR / "masa.blend").write_bytes(b"BLENDER")
    (d / KEYFRAME_DIR / "lay.png").write_bytes(b"PNG")
    (d / srv.PROJECT_FILE).write_text(_json.dumps({
        "project": "katalog_demo", "model": "flux3_klein", "width": 1024, "height": 1280, "shots": [],
        "renders": [
            {"id": "r1", "scene": "masa", "type": "still", "pass": "beauty", "frame": 1},
            {"id": "r2", "scene": "masa", "type": "still", "pass": "mask", "frame": 1, "protect": ["P"]},
        ],
        "photos": [{"id": "p1", "layout": "lay.png", "prompt": "Create a natural daylight photo of the puzzle."}],
    }), encoding="utf-8")

    summary = ws.summary("katalog_demo")
    assert summary["scenes"] == 1
    assert summary["renders"] == 2
    assert summary["pending_renders"] == 2
    assert summary["photos"] == 1

    rows = stats_mod.production(ws)
    assert len(rows) == 1
    row = rows[0]
    assert row["name"] == "katalog_demo"
    assert row["model"] == "FLUX 3 Image Klein"
    assert row["photos_total"] == 1
    assert row["photos_ready"] == 0
    assert row["renders_total"] == 2
    assert summary["model_label"] == "FLUX 3 Image Klein"
    assert len(summary["thumbs"]) == 1


def test_cross_project_copy_library_import_and_live_delivered(served):
    """Surukle-birak projeler arasi medya kopyalama, kutuphaneye aktarma ve canli delivered kaydi."""
    from PIL import Image
    import io

    c, app, ev = served
    # 1) Ikinci hedef proje olustur
    st, _ = c.json("POST", "/api/projects", {"name": "hedef", "model": "flux3_klein", "width": 768, "height": 960})
    assert st == 200

    # 2) demo projesine gercek kucuk PNG koy
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), (180, 160, 140)).save(buf, format="PNG")
    png_bytes = buf.getvalue()
    st, up = c.json("POST", "/api/projects/demo/assets/keyframes/sahne_01.png", raw=png_bytes)
    assert st == 200

    # 3) Projeler arasi surukle-birak kopyalama
    st, copied = c.json("POST", "/api/projects/hedef/assets/copy-from", {
        "source_project": "demo", "rel_path": up["path"], "kind": "references",
    })
    assert st == 200 and copied["project"] == "hedef" and copied["path"].startswith("04_assets/references/")
    # Path traversal engellenmeli
    st_bad, _ = c.json("POST", "/api/projects/hedef/assets/copy-from", {
        "source_project": "demo", "rel_path": "../hedef/project.json",
    })
    assert st_bad == 400

    # 4) Projeden kutuphaneye surukle-birak referans aktarimi
    st, asset = c.json("POST", "/api/library", {"category": "environments", "name": "Iskandinav Salon"})
    assert st == 200
    st, updated = c.json("POST", f"/api/library/{asset['id']}/import-ref", {
        "project": "demo", "rel_path": up["path"], "slot": "wide_establishing",
    })
    assert st == 200 and updated["ref_count"] == 1

    # 5) Canli uretim sirasinda record_delivered aktif ise yansir
    st, j = c.json("POST", "/api/projects/demo/generate", {"only": ["s1"]})
    assert st == 200 and ev["started"].wait(5)
    wait_state(c, j["id"], {"running"})
    demo_dir = app.ws.dir("demo")
    app.jobs.record_delivered(demo_dir, demo_dir / up["path"])
    snap = c.json("GET", f"/api/jobs/{j['id']}")[1]
    assert len(snap["delivered"]) == 1 and snap["delivered"][0]["id"] == "sahne_01"
    ev["release"].set()
    wait_state(c, j["id"], {"done"})


