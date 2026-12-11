"""Hesaplar, ayarlar, yedekleme, toplu uretim, canli olcumler ve bunlarin servis uclari."""
import json
import subprocess
import sys
import threading
import time

import pytest

from studio import accounts, backup, settings
from studio import server as srv
from studio.bundle import make_plan
from studio.orchestrator import load_index, open_session, run_project, run_projects
from studio.colab import ColabError
from studio.project import KEYFRAME_DIR, PROJECT_FILE, RENDER_DIR, SCENE_DIR, ensure_layout, load_project
from studio.remote import telemetry
from conftest import project_data
from test_orchestrator import GPU, FakeDriver, job
from test_server import Client, FakeDoctor, wait_state


@pytest.fixture(autouse=True)
def studio_home(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "_home"))


def make_project(root, name, **over):
    d = root / name
    ensure_layout(d)
    for f in ("s1_first.png", "s1_last.png", "s2_first.png"):
        (d / KEYFRAME_DIR / f).write_bytes(b"PNG" + f.encode() + name.encode())
    (d / PROJECT_FILE).write_text(json.dumps(project_data(project=name, **over)), encoding="utf-8")
    return d


# -- ayarlar ve yedek ------------------------------------------------------------
def test_settings_defaults_update_and_validation(tmp_path):
    assert settings.load()["wait_capacity_min"] == 0 and settings.load()["drive_backup"]["enabled"] is False
    s = settings.update({"wait_capacity_min": 15, "drive_backup": {"enabled": True, "path": str(tmp_path)}})
    assert s["wait_capacity_min"] == 15 and s["drive_backup"] == {"enabled": True, "path": str(tmp_path), "folder": "Colab Video Studio"}
    assert settings.load()["drive_backup"]["path"] == str(tmp_path)          # kalici
    for bad in ({"bilinmeyen": 1}, {"wait_capacity_min": 999}, {"generate_gpu": "RTX"},
                {"drive_backup": {"path": str(tmp_path / "yok")}}, {"drive_backup": {"folder": "../x"}}):
        with pytest.raises(ValueError):
            settings.update(bad)


def test_backup_copies_into_synced_folder_only_when_enabled(tmp_path):
    proj = tmp_path / "demo"
    clip = proj / RENDER_DIR / "s1.mp4"
    clip.parent.mkdir(parents=True)
    clip.write_bytes(b"video")
    drive = tmp_path / "My Drive"
    drive.mkdir()
    assert backup.backup_file({"drive_backup": {"enabled": False, "path": str(drive)}}, proj, clip) is None
    dst = backup.backup_file({"drive_backup": {"enabled": True, "path": str(drive), "folder": "Studio"}}, proj, clip)
    assert dst == drive / "Studio" / "demo" / RENDER_DIR / "s1.mp4" and dst.read_bytes() == b"video"
    with pytest.raises(OSError):
        backup.backup_file({"drive_backup": {"enabled": True, "path": str(tmp_path / "yok")}}, proj, clip)


# -- Hugging Face ------------------------------------------------------------------
class Store:
    def __init__(self):
        self.data = {}

    def get_password(self, service, user):
        return self.data.get((service, user))

    def set_password(self, service, user, value):
        self.data[(service, user)] = value

    def delete_password(self, service, user):
        del self.data[(service, user)]


GOOD = "hf_" + "a" * 30


def hf_fetch(url, token=None, timeout=20):
    if url.endswith("/whoami-v2"):
        return (200, {"name": "kullanici", "auth": {"accessToken": {"role": "read", "displayName": "studio"}}}) if token == GOOD else (401, {})
    if url.endswith("/models/Acik/Depo"):
        return 200, {"gated": False}
    if url.endswith("/models/Kapali/Depo"):
        return (200, {"gated": "auto"}) if token else (401, {})
    if url.endswith("/models/Kabul/Edilmis") or url.endswith("/models/Kabul/Edilmemis"):
        return 200, {"gated": "auto"}                       # metadata herkese acik
    if url.endswith("/models/Kabul/Edilmis/auth-check"):
        return (200, {}) if token == GOOD else (401, {})
    if url.endswith("/models/Kabul/Edilmemis/auth-check"):
        return 403, {}
    return 404, {}


def test_hf_token_is_validated_stored_in_keyring_and_removable():
    store = Store()
    hf = accounts.HuggingFace(fetch=hf_fetch, store=store)
    assert hf.status()["connected"] is False and hf.token() is None
    with pytest.raises(accounts.AccountError, match="benzemiyor"):
        hf.connect("parola123")
    with pytest.raises(accounts.AccountError, match="geçersiz"):
        hf.connect("hf_" + "b" * 30)
    assert store.data == {}                                        # gecersiz anahtar saklanmaz
    st = hf.connect("  " + GOOD + "\n")
    assert st["connected"] and st["name"] == "kullanici" and st["role"] == "read" and hf.token() == GOOD
    assert "token" not in json.dumps(st).replace("token_name", "").replace("token_page", "") or GOOD not in json.dumps(st)
    assert hf.disconnect()["connected"] is False and hf.token() is None


def test_hf_token_reads_keyring_once_per_session():
    class CountingStore(Store):
        def __init__(self):
            super().__init__()
            self.reads = 0

        def get_password(self, service, user):
            self.reads += 1
            return super().get_password(service, user)

    store = CountingStore()
    store.set_password(accounts.KEYRING_SERVICE, accounts.HF_USER, GOOD)
    hf = accounts.HuggingFace(fetch=hf_fetch, store=store)
    assert hf.token() == GOOD
    assert hf.token() == GOOD
    assert hf.token() == GOOD
    assert store.reads == 1
    hf.disconnect()
    assert hf.token() is None
    assert store.reads == 1


def test_hf_repo_access_reports_gated_repos():
    hf = accounts.HuggingFace(fetch=hf_fetch, store=Store())
    st = hf.status(repos=["Acik/Depo", "Kapali/Depo", "Yok/Depo"])
    by = {r["repo"]: r for r in st["repos"]}
    assert by["Acik/Depo"]["ok"] and not by["Acik/Depo"]["gated"]
    assert not by["Kapali/Depo"]["ok"] and by["Kapali/Depo"]["gated"] and by["Kapali/Depo"]["url"].endswith("/Kapali/Depo")
    assert not by["Yok/Depo"]["ok"] and "bulunamadı" in by["Yok/Depo"]["error"]


def test_hf_gated_repo_needs_accepted_terms_not_just_a_token():
    store = Store()
    hf = accounts.HuggingFace(fetch=hf_fetch, store=store)
    by = {r["repo"]: r for r in hf.status(repos=["Kabul/Edilmis", "Kabul/Edilmemis"])["repos"]}
    assert not by["Kabul/Edilmis"]["ok"] and "anahtarını bağla" in by["Kabul/Edilmis"]["error"]     # anahtar yok
    hf.connect(GOOD)
    by = {r["repo"]: r for r in hf.status(repos=["Kabul/Edilmis", "Kabul/Edilmemis"])["repos"]}
    assert by["Kabul/Edilmis"]["ok"] and by["Kabul/Edilmis"]["gated"] and by["Kabul/Edilmis"]["error"] is None
    assert not by["Kabul/Edilmemis"]["ok"] and "kabul edilmemiş" in by["Kabul/Edilmemis"]["error"]


# -- Colab girisi --------------------------------------------------------------------
FAKE_CLI = r'''
import sys
mode = sys.argv[1]
if mode == "loggedin":
    print("Current balance: 42.50 compute units\nUsage rate: 0.00/hr\nActive assignments: 0")
    sys.exit(0)
print("\nTo authorize colab-cli, visit this URL in any browser:\n\n  https://accounts.google.com/o/oauth2/auth?response_type=code&client_id=x&scope=openid\n")
print("After approving, Google will display an authorization code.")
code = input("Enter the authorization code: ")
if code == "dogru-kod":
    print("Current balance: 12.50 compute units\nUsage rate: 0.00/hr\nActive assignments: 0")
    sys.exit(0)
print("[colab] Error: invalid_grant")
sys.exit(1)
'''


def login_flow(tmp_path, mode):
    script = tmp_path / "fake_colab.py"
    script.write_text(FAKE_CLI, encoding="utf-8")
    return accounts.ColabLogin(exe_finder=lambda: "colab",
                               popen=lambda cmd, **kw: subprocess.Popen([sys.executable, str(script), mode], **kw))


def test_colab_login_shows_url_then_accepts_code(tmp_path):
    flow = login_flow(tmp_path, "prompt")
    snap = flow.start()
    assert snap["state"] == "need_code" and snap["url"].startswith("https://accounts.google.com/o/oauth2/auth?")
    with pytest.raises(accounts.AccountError):
        flow.submit("iki parca")
    done = flow.submit("dogru-kod")
    assert done["state"] == "done" and done["balance"] == 12.5


def test_colab_login_wrong_code_fails_and_can_restart(tmp_path):
    flow = login_flow(tmp_path, "prompt")
    flow.start()
    bad = flow.submit("yanlis")
    assert bad["state"] == "failed" and "invalid_grant" in bad["error"]
    assert flow.start()["state"] == "need_code"                     # yeniden baslatilabilir
    assert flow.cancel()["state"] == "cancelled"
    with pytest.raises(accounts.AccountError):
        flow.submit("dogru-kod")


def test_colab_login_when_already_signed_in(tmp_path):
    snap = login_flow(tmp_path, "loggedin").start()
    assert snap["state"] == "done" and snap["balance"] == 42.5 and snap["url"] is None


def test_colab_login_without_cli():
    def missing():
        raise ColabError("Colab CLI bulunamadi")
    assert accounts.ColabLogin(exe_finder=missing).start()["state"] == "failed"


def test_claude_account_hides_identity(monkeypatch):
    monkeypatch.setattr(accounts.shutil, "which", lambda name: "claude")
    payload = {"loggedIn": True, "authMethod": "claude.ai", "email": "biri@example.com", "orgName": "Kurum", "subscriptionType": "max"}
    run = lambda cmd, timeout: subprocess.CompletedProcess(cmd, 0, json.dumps(payload), "")  # noqa: E731
    st = accounts.claude_account(run)
    assert st == {"found": True, "logged_in": True, "plan": "max", "method": "claude.ai", "error": None}


def test_open_in_browser_only_known_hosts():
    with pytest.raises(accounts.AccountError):
        accounts.open_in_browser("https://evil.example/login")
    with pytest.raises(accounts.AccountError):
        accounts.open_in_browser("file:///C:/Windows")


# -- toplu uretim ----------------------------------------------------------------------
def test_two_projects_share_one_session(tmp_path):
    p1, p2 = make_project(tmp_path, "etsy"), make_project(tmp_path, "sosyal")
    ids = ["etsy__s1", "etsy__s2", "sosyal__s1", "sosyal__s2"]
    data = {i: ("klip-" + i).encode() for i in ids}
    drv = FakeDriver(
        statuses=[{"phase": "done", "message": "", "gpu": GPU, "jobs": [job(i, "done", data[i]) for i in ids]}],
        files={f"content/studio/out/{i}.mp4": data[i] for i in ids},
    )
    lines, seen = [], []
    res = run_projects([p1, p2], driver=drv, poll_s=0, deliver_grace_s=0, say=lines.append, on_status=seen.append)
    assert res["done"] == ["etsy/s1", "etsy/s2", "sosyal/s1", "sosyal/s2"] and res["failed"] == []
    assert res["projects"]["sosyal"]["done"] == ["s1", "s2"]
    assert [c[0] for c in drv.calls] == ["new", "upload", "exec"] and len(drv.stopped) == 1       # TEK oturum
    assert (p2 / RENDER_DIR / "s1.mp4").read_bytes() == data["sosyal__s1"]                         # on ek yerelde yok
    assert [s["phase"] for s in seen if s.get("local")] == ["session", "upload", "starting", "closing"]
    # Toplu calismada uretilen shot tek basina calistirildiginda yeniden uretilmez (ozet on ekten bagimsiz)
    drv2 = FakeDriver([None], {})
    res2 = run_project(p1, driver=drv2, poll_s=0, say=lambda _: None)
    assert res2["skipped"] == ["s1", "s2"] and drv2.calls == []


def test_batch_inputs_and_graphs_are_namespaced(tmp_path):
    p1 = make_project(tmp_path, "etsy")
    plain = make_plan(p1, load_project(p1))
    pref = make_plan(p1, load_project(p1), prefix="etsy__")
    assert [j.digest for j in plain.jobs] == [j.digest for j in pref.jobs]
    assert pref.jobs[0].vm_id == "etsy__s1" and pref.jobs[0].vm_names["first"] == "etsy__s1_first.png"
    assert pref.jobs[0].graph["5"]["inputs"]["image"] == "etsy__s1_first.png"
    cfg = pref.run_config()
    assert cfg["inputs"][0].startswith("etsy__") and cfg["jobs"][0]["id"] == "etsy__s1"


def test_different_models_run_as_separate_sessions(tmp_path):
    p1 = make_project(tmp_path, "h3proje")
    wan = project_data(project="wanproje", model="wan22", width=720, height=896, fps=None)
    wan.pop("fps")
    wan["defaults"] = {"seed": 1, "preset": "fast"}
    wan["shots"] = [{"id": "w1", "mode": "i2v", "length": 81, "first": "s1_first.png", "prompt": "x"}]
    p2 = make_project(tmp_path, "wanproje")
    (p2 / PROJECT_FILE).write_text(json.dumps(wan), encoding="utf-8")
    a = b"klip"
    drv = FakeDriver(
        statuses=[{"phase": "done", "message": "", "gpu": GPU,
                   "jobs": [job("h3proje__s1", "done", a), job("h3proje__s2", "done", a), job("wanproje__w1", "done", a)]}],
        files={f"content/studio/out/{i}.mp4": a for i in ("h3proje__s1", "h3proje__s2", "wanproje__w1")},
    )
    res = run_projects([p1, p2], driver=drv, poll_s=0, deliver_grace_s=0, say=lambda _: None)
    assert sorted(res["done"]) == ["h3proje/s1", "h3proje/s2", "wanproje/w1"]
    assert len([c for c in drv.calls if c[0] == "new"]) == 2 and len(drv.stopped) == 2 and len(res["sessions"]) == 2


def test_secrets_go_to_exec_env_not_into_bundle(project_dir, tmp_path):
    seen = {}

    class EnvDriver(FakeDriver):
        def upload(self, name, local, remote):
            seen["bundle"] = local.read_bytes()
            super().upload(name, local, remote)

        def exec_file(self, name, script, on_line=None, env=None):
            seen["env"] = env
            return super().exec_file(name, script, on_line)

    a = b"v"
    st = {"phase": "done", "message": "", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "done", a)]}
    drv = EnvDriver([st], {"content/studio/out/s1.mp4": a, "content/studio/out/s2.mp4": a})
    run_project(project_dir, driver=drv, poll_s=0, deliver_grace_s=0, say=lambda _: None, secrets={"HF_TOKEN": "hf_gizli_deger"})
    assert seen["env"] == {"HF_TOKEN": "hf_gizli_deger"}
    assert b"hf_gizli_deger" not in seen["bundle"]


def test_open_session_waits_for_capacity_then_succeeds():
    class Busy:
        tries = 0

        def new(self, name, gpu="A100", high_mem=True):
            self.tries += 1
            if self.tries < 3:
                raise ColabError("A100 su an musait degil (Colab 'Service Unavailable' dondurdu).")
            return "ok"

    d, said, phases = Busy(), [], []
    assert open_session(d, "n", "A100", True, said.append, lambda p, m: phases.append(p), None, wait_capacity_s=60, retry_every_s=0.01) == "ok"
    assert d.tries == 3 and "waiting_capacity" in phases and any("yeniden denenecek" in x for x in said)
    with pytest.raises(ColabError):                                 # bekleme kapaliyken hemen hata
        open_session(Busy(), "n", "A100", True, said.append, lambda p, m: None, None, wait_capacity_s=0)


# -- olcumler ----------------------------------------------------------------------------
def test_telemetry_sample_shape_and_sampler_thread():
    data, cpu = telemetry.sample()
    assert set(data) == {"t", "cpu", "ram_used", "ram_total", "disk_used", "disk_total", "gpu"}
    got = []
    stop = telemetry.start(got.append, interval=0.02, disk_path=".")
    time.sleep(0.2)
    stop.set()
    assert got and got[0]["disk_total"]


def test_classify_error_codes():
    c = srv.classify_error
    assert c("A100 su an musait degil (Colab 'Service Unavailable' dondurdu).") == "no_capacity"
    assert c("gpu_mismatch: Tesla T4 15 GB VRAM; en az 38 GB gerekli") == "gpu_mismatch"
    assert c("hf_auth: Lightricks/LTX-2.5 deposuna erisim yok.") == "hf_auth"
    assert c("kullanici iptal etti") == "cancelled"
    assert c("oturum beklenmedik sekilde kapandi") == "session_lost"
    assert c("tuhaf bir sey") == "unknown" and c(None) is None


# -- servis uclari -------------------------------------------------------------------------
@pytest.fixture
def served(tmp_path):
    make_project(tmp_path, "etsy")
    make_project(tmp_path, "sosyal")
    calls, release = [], threading.Event()

    def runner(project_dir, params, say, on_status, should_stop):
        calls.append((project_dir.name, params))
        on_status({"phase": "running", "message": "shot 1/2", "gpu": GPU,
                   "telemetry": {"t": 1.0, "cpu": 12.5, "ram_used": 20.0, "ram_total": 175.0, "disk_used": 60.0, "disk_total": 253.0,
                                 "gpu": {"name": "A100", "util": 97, "vram_used": 31.2, "vram_total": 80.0, "temp": 61}}})
        release.wait(5)
        if params.get("fail"):
            raise ColabError("A100 su an musait degil (Colab 'Service Unavailable' dondurdu).")
        return {"done": ["s1"], "failed": []}

    store = Store()
    script = tmp_path / "fake_colab.py"
    script.write_text(FAKE_CLI, encoding="utf-8")
    login = accounts.ColabLogin(exe_finder=lambda: "colab",
                                popen=lambda cmd, **kw: subprocess.Popen([sys.executable, str(script), "prompt"], **kw))
    app = srv.App(tmp_path, runners={"generate": runner, "render": runner}, doctor=FakeDoctor(),
                  hf=accounts.HuggingFace(fetch=hf_fetch, store=store), colab_login=login,
                  claude=srv.ClaudeLink(tmp_path, home=tmp_path / "_h", run=lambda c, t: subprocess.CompletedProcess(c, 0, "", "")))
    server = srv.make_server(app, 0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield Client(server.server_address[1], app.token), calls, release, store
    release.set()
    server.shutdown()
    server.server_close()


def test_batch_endpoint_queues_one_job_for_many_projects(served):
    c, calls, release, _ = served
    status, j = c.json("POST", "/api/batch", {"kind": "generate", "projects": ["etsy", "sosyal"]})
    assert status == 200 and j["projects"] == ["etsy", "sosyal"]
    running = wait_state(c, j["id"], {"running"})
    assert running["gpu"]["name"] == GPU["name"]
    assert running["telemetry"]["gpu"]["vram_used"] == 31.2 and running["history"] == [[1.0, 12.5, 20.0, 31.2, 97]]
    assert "telemetry" not in running["status"]
    release.set()
    wait_state(c, j["id"], {"done"})
    assert calls[0][1]["projects"] == ["etsy", "sosyal"]
    assert c.json("POST", "/api/batch", {"kind": "generate", "projects": ["etsy", "yok"]})[0] == 404
    assert c.json("POST", "/api/batch", {"kind": "sil", "projects": ["etsy"]})[0] == 400
    assert c.json("POST", "/api/batch", {"kind": "render", "projects": ["etsy", "etsy"]})[0] == 400


def test_failed_job_carries_error_code_for_the_popup(served):
    c, calls, release, _ = served
    _, j = c.json("POST", "/api/projects/etsy/generate", {})
    wait_state(c, j["id"], {"running"})
    calls[0][1]["fail"] = True
    release.set()
    failed = wait_state(c, j["id"], {"error"})
    assert failed["error_code"] == "no_capacity" and "musait degil" in failed["error"]


def test_settings_endpoints(served, tmp_path):
    c, *_ = served
    status, data = c.json("GET", "/api/settings")
    assert status == 200 and data["settings"]["onboarded"] is False and isinstance(data["drive_candidates"], list)
    status, data = c.json("PUT", "/api/settings", {"onboarded": True, "wait_capacity_min": 10})
    assert status == 200 and data["settings"]["onboarded"] and data["settings"]["wait_capacity_min"] == 10
    assert c.json("PUT", "/api/settings", {"wait_capacity_min": -1})[0] == 422


def test_account_endpoints_cover_colab_hf_and_claude(served):
    c, _, _, store = served
    status, acc = c.json("GET", "/api/accounts")
    assert status == 200 and acc["colab"]["login"]["state"] == "idle" and acc["hf"]["connected"] is False
    assert {r["repo"] for r in acc["hf"]["repos"]} == {
            "Comfy-Org/BiRefNet", "Comfy-Org/HunyuanVideo_repackaged", "Comfy-Org/MiniMax-H3", "Comfy-Org/MoGe",
            "Comfy-Org/Qwen-Image", "Comfy-Org/Qwen-Image-2.1", "Comfy-Org/Qwen-Image-Edit",
            "Comfy-Org/Qwen-Image_ComfyUI", "Comfy-Org/Qwen3.5",
            "Comfy-Org/Real-ESRGAN_repackaged", "Comfy-Org/SeedVR2",
            "Comfy-Org/Wan-2.2", "Comfy-Org/Wan_2.1_ComfyUI_repackaged", "Comfy-Org/flux2-dev",
            "Kijai/LTX2.3_comfy", "Kijai/MiniMax-H3-experimental", "Kijai/WanVideo_comfy",
            "LBH-123-AI/Minimax_h3_latent_Upscaler",
            "Lightricks/LTX-2.3-22b-IC-LoRA-In-Outpainting", "Lightricks/LTX-2.3-22b-IC-LoRA-Union-Control",
            "Lightricks/LTX-2.5",
            "Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate", "Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night",
            "Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients", "Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render",
            "Lightricks/LTX-2.5-22b-IC-LoRA-SDR-To-HDR",
            "WepeNerd/LTX-Ripple", "black-forest-labs/flux-3-image-klein-comfy",
            "dc-ai/AnyFlow2-LoRA-Collections",
            "fal/MiniMax-H3-Realism-People-LoRA", "fal/Qwen-Image-Edit-2511-Multiple-Angles-LoRA",
            "hkchengrex/MMAudio",
            "kandinskylab/Kandinsky-6.0-Pro-5s-Diffusers",
            "kandinskylab/Kandinsky-6.0-VSR-2.0-distilled2steps-Diffusers",
            "lightx2v/Minimax-h3-Turbo", "lightx2v/Qwen-Image-Lightning",
            "lilylilith/QI_2.1_AnyAngle", "lovis93/next-scene-qwen-image-lora-2509",
            "nomadoor/qwen-image-2.1-360-panorama-outpaint-lora",
            "nvidia/bigvgan_v2_44khz_128band_512x",
            "t8star/Kandinsky-Comfy"}        # yan depolarin erisimi de gosterilir
    assert "email" not in json.dumps(acc)
    assert c.json("POST", "/api/accounts/hf", {"token": "kotu"})[0] == 400
    status, hf = c.json("POST", "/api/accounts/hf", {"token": GOOD})
    assert status == 200 and hf["connected"] and GOOD not in json.dumps(hf) and list(store.data.values()) == [GOOD]
    assert c.json("POST", "/api/accounts/hf/clear", {})[1]["connected"] is False

    status, snap = c.json("POST", "/api/accounts/colab/login", {})
    assert status == 200 and snap["state"] == "need_code" and "accounts.google.com" in snap["url"]
    assert c.json("GET", "/api/accounts/colab/login")[1]["state"] == "need_code"
    assert c.json("POST", "/api/accounts/colab/login/code", {"code": ""})[0] == 400
    status, snap = c.json("POST", "/api/accounts/colab/login/code", {"code": "dogru-kod"})
    assert status == 200 and snap["state"] == "done" and snap["balance"] == 12.5
    assert c.json("POST", "/api/open", {"url": "https://evil.example"})[0] == 400


def test_import_folder_and_render_outputs_in_detail(served, tmp_path, tmp_path_factory):
    c, *_ = served
    src = tmp_path_factory.mktemp("disari") / "Kış Projesi"
    ensure_layout(src)
    (src / SCENE_DIR / "hero.blend").write_bytes(b"BLENDER")
    (src / PROJECT_FILE).write_text(json.dumps({
        "project": "eski_ad", "model": "wan22", "width": 720, "height": 896, "shots": [],
        "renders": [{"id": "hero_kare", "scene": "hero"}, {"id": "hero_derinlik", "scene": "hero", "type": "animation", "pass": "depth"}]}),
        encoding="utf-8")
    status, d = c.json("POST", "/api/projects/import", {"path": str(src), "name": "Kış Projesi"})
    assert status == 200 and d["name"] == "Kis_Projesi" and d["project"]["project"] == "Kis_Projesi"
    assert [(r["id"], r["type"], r["pass"], r["state"]) for r in d["renders"]] == [
        ("hero_kare", "still", "beauty", "pending"), ("hero_derinlik", "animation", "depth", "pending")]
    assert d["renders"][1]["target"] == "04_assets/blender_graybox/hero_derinlik.mp4" and d["scenes"][0]["name"] == "hero"
    assert c.json("POST", "/api/projects/import", {"path": str(src), "name": "Kış Projesi"})[0] == 409
    assert c.json("POST", "/api/projects/import", {"path": str(tmp_path / "yok")})[0] == 404
    assert c.json("POST", "/api/projects/import", {"path": str(tmp_path / "etsy")})[0] == 400      # zaten icerde


# -- kredi korumasi: acma hata verse bile oturum kapatilir ---------------------------------
def test_session_is_stopped_even_when_opening_reports_failure(project_dir):
    """2026-11-16: `new` oturumu acti ama durum okunamadi -> hata firlatildi, oturum acik kaldi."""
    class HalfOpen(FakeDriver):
        def new(self, name, gpu="A100", high_mem=True):
            self.calls.append(("new", gpu, high_mem))
            raise ColabError("oturum acildi gorundu ama durum okunamadi")

    drv = HalfOpen([None], {})
    with pytest.raises(ColabError):
        run_project(project_dir, driver=drv, poll_s=0, say=lambda _: None)
    assert len(drv.stopped) == 1


def test_driver_new_tolerates_unreadable_status():
    from studio.colab.driver import CliDriver

    calls = []

    def runner(cmd, **kw):
        calls.append(cmd[1])
        return subprocess.CompletedProcess(cmd, 0, "", "")          # new: basarili; status: bos cikti

    d = CliDriver(exe="colab", runner=runner, retry_wait=0)
    st = d.new("oturum-1", gpu="T4", high_mem=False)
    assert st.name == "oturum-1" and calls.count("status") == 4 and calls[0] == "new"


# -- exec asili kalirsa oturum bosta beklemez -------------------------------------------------
def test_hung_exec_is_killed_and_restarted_then_run_fails_fast(project_dir):
    """2026-11-16: exec "Connection was lost" yazip cikmadi; oturum 24 dk bosta acik kaldi (3,5 CU)."""
    killed = []

    class Hung:
        running = True
        returncode = None
        lost = True

        def kill(self):
            killed.append(1)

        def text(self):
            return "RuntimeError: Connection was lost."

    class HungDriver(FakeDriver):
        def exec_file(self, name, script, on_line=None):
            self.calls.append(("exec", ""))
            return Hung()

        def status(self, name):                      # oturum acik gorunuyor, ama is hic baslamiyor
            from studio.colab.driver import SessionStatus
            return SessionStatus(name, "ep", "A100", "High-RAM", True, "raw")

    from studio.orchestrator import RunError
    drv = HungDriver([None], {})
    lines = []
    with pytest.raises(RunError, match="baslatilamadi"):
        run_project(project_dir, driver=drv, poll_s=0, say=lines.append, limits={"start_timeout_s": 0})
    assert len([c for c in drv.calls if c[0] == "exec"]) == 4       # 4 deneme, sonra vazgec
    assert len(killed) >= 4 and len(drv.stopped) == 1               # asili surecler olduruldu, oturum kapatildi
    assert sum("yeniden deneniyor" in l for l in lines) == 3


def test_run_bounded_kills_process_tree_on_timeout():
    from studio.colab.driver import run_bounded

    # Torun surec boruyu acik tutar: subprocess.run burada sonsuza kadar beklerdi.
    code = "import subprocess, sys, time; subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)']); time.sleep(60)"
    t = time.time()
    with pytest.raises(subprocess.TimeoutExpired):
        run_bounded([sys.executable, "-c", code], timeout=1.5)
    assert time.time() - t < 25
    ok = run_bounded([sys.executable, "-c", "print('tamam')"], timeout=20)
    assert ok.returncode == 0 and ok.stdout.strip() == "tamam"


# -- zincir is: once render, sonra video ---------------------------------------------------
def test_pipeline_renders_missing_scenes_then_generates(tmp_path, monkeypatch):
    p = make_project(tmp_path, "etsy")
    (p / SCENE_DIR / "hero.blend").write_bytes(b"BLENDER")
    calls = []
    monkeypatch.setattr(srv, "render_options", lambda: {"engine": "cycles", "samples": None, "frame": 1, "blender_version": "5.3.0", "url": "x"})
    monkeypatch.setattr(srv, "_run_render", lambda d, params, *a, **k: (calls.append(("render", params["projects"])), {"done": ["hero"], "failed": [], "cu_spent": 0.1, "seconds": 80})[1])
    monkeypatch.setattr(srv, "_run_generate", lambda d, params, *a, **k: (calls.append(("video", params["projects"])), {"done": ["s1", "s2"], "failed": [], "cu_spent": 2.0, "seconds": 600})[1])
    lines = []
    res = srv._run_pipeline(p, {"projects": ["etsy"]}, lines.append, lambda s: None, lambda: False)
    assert calls == [("render", ["etsy"]), ("video", ["etsy"])]
    assert res["done"] == ["render:hero", "video:s1", "video:s2"] and res["cu_spent"] == 2.1 and res["seconds"] == 680

    calls.clear()                                    # render hata verirse A100 hic acilmaz
    monkeypatch.setattr(srv, "_run_render", lambda d, params, *a, **k: (calls.append("render"), {"done": [], "failed": [{"name": "hero", "error": "x"}]})[1])
    res = srv._run_pipeline(p, {"projects": ["etsy"]}, lines.append, lambda s: None, lambda: False)
    assert calls == ["render"] and res["failed"][0]["id"] == "render:hero"


def test_pipeline_late_stage_error_keeps_done_outputs_and_spend(tmp_path, monkeypatch):
    from studio.colab import ColabError

    p = make_project(tmp_path, "etsy")
    monkeypatch.setattr(srv, "_run_generate", lambda *a, **k: {"done": ["s1", "s2", "s3"], "failed": [], "cu_spent": 0.71, "seconds": 669})
    monkeypatch.setattr(srv.colab_media_mod, "has_auto_post_stages", lambda project: True)

    def no_capacity(*a, **k):
        raise ColabError("L4 su an musait degil (Colab 'Service Unavailable' dondurdu). Oturum acilmadi, harcama yok.")

    monkeypatch.setattr(srv, "_run_media", no_capacity)
    lines = []
    res = srv._run_pipeline(p, {"projects": ["etsy"]}, lines.append, lambda s: None, lambda: False)
    # Video ciktilari ve harcanan CU kaybolmaz; hata son isleme asamasina ait oldugunu soyler.
    assert res["done"] == ["video:s1", "video:s2", "video:s3"] and res["cu_spent"] == 0.71
    assert res["error"].startswith("Son işlem & kurgu aşaması başarısız") and "L4" in res["error"]
    from studio.lint import classify_error
    assert classify_error(res["error"]) == "no_capacity"           # arayuz kapasite uyarisini yine gosterir

    # Hic is yapilmadan gelen hata ve iptal eski davranisi korur (exception yukari cikar).
    monkeypatch.setattr(srv, "_run_generate", no_capacity)
    with pytest.raises(ColabError):
        srv._run_pipeline(p, {"projects": ["etsy"]}, lines.append, lambda s: None, lambda: False)
    monkeypatch.setattr(srv, "_run_generate", lambda *a, **k: {"done": ["s1"], "failed": [], "cu_spent": 0.2})
    with pytest.raises(ColabError):
        srv._run_pipeline(p, {"projects": ["etsy"]}, lines.append, lambda s: None, lambda: True)


def test_summary_reports_layers_and_pending_counts(served, tmp_path):
    c, *_ = served
    (tmp_path / "etsy" / RENDER_DIR).mkdir(parents=True, exist_ok=True)
    (tmp_path / "etsy" / RENDER_DIR / "s1.mp4").write_bytes(b"mp4")
    _, data = c.json("GET", "/api/projects")
    e = next(p for p in data["projects"] if p["name"] == "etsy")
    assert e["layers"]["final"].startswith("/files/etsy/05_outputs/renders/s1.mp4") and e["layers"]["frame"]
    assert e["pending_shots"] == 2 and e["pending_renders"] == 0 and e["scenes"] == 0     # s1'in dizin kaydi yok -> bekliyor


# -- zamanlama, bildirim, kopyalama ---------------------------------------------------------
def test_scheduler_fires_when_due_and_marks_missed(tmp_path):
    from studio.schedule import Scheduler
    clock = {"t": 1_800_000_000.0}
    fired = []
    sch = Scheduler(lambda kind, projects: (fired.append((kind, projects)), {"id": "abc"})[1], path=tmp_path / "s.json",
                    now=lambda: clock["t"], start=False)
    from datetime import datetime
    at = datetime.fromtimestamp(clock["t"] + 3600).isoformat(timespec="minutes")
    it = sch.add("pipeline", ["etsy", "sosyal"], at)
    assert it["state"] == "waiting" and sch.tick() == []
    with pytest.raises(ValueError):
        sch.add("pipeline", ["etsy"], datetime.fromtimestamp(clock["t"] - 60).isoformat())
    other = sch.add("render", ["etsy"], datetime.fromtimestamp(clock["t"] + 7200).isoformat())
    assert sch.cancel(other["id"])["state"] == "cancelled"
    clock["t"] += 3700
    assert [x["id"] for x in sch.tick()] == [it["id"]] and fired == [("pipeline", ["etsy", "sosyal"])]
    assert sch.tick() == []                                           # iki kez calismaz
    late = sch.add("pipeline", ["etsy"], datetime.fromtimestamp(clock["t"] + 600).isoformat())
    clock["t"] += 3 * 3600                                            # program kapaliydi
    again = Scheduler(lambda *a: fired.append("olmamali"), path=tmp_path / "s.json", now=lambda: clock["t"], start=False)
    assert next(x for x in again.list() if x["id"] == late["id"])["state"] == "missed" and "olmamali" not in fired


def test_webhook_rules_and_notify():
    from studio.schedule import allowed_webhook, notify
    assert allowed_webhook("https://discord.com/api/webhooks/1/abc")
    for bad in ("http://discord.com/x", "https://localhost/x", "https://192.168.1.5/x", "https://10.0.0.2/x", "https://172.20.1.1/x", "ftp://a.b/x", "x"):
        assert not allowed_webhook(bad)
    sent = []
    assert notify("https://hooks.slack.com/services/x", "merhaba", opener=lambda req, timeout: sent.append(json.loads(req.data))) is True
    assert sent == [{"content": "merhaba", "text": "merhaba"}]
    assert notify(None, "x") is False and notify("http://a.b", "x") is False
    with pytest.raises(ValueError):
        settings.update({"webhook_url": "http://ic-ag.local/x"})
    assert settings.update({"webhook_url": "https://discord.com/api/webhooks/1/abc"})["webhook_url"].startswith("https://discord")


def test_duplicate_project_in_another_ratio(served, tmp_path):
    c, *_ = served
    (tmp_path / "etsy" / RENDER_DIR).mkdir(parents=True, exist_ok=True)
    (tmp_path / "etsy" / RENDER_DIR / "s1.mp4").write_bytes(b"mp4")
    status, d = c.json("POST", "/api/projects/etsy/duplicate", {"name": "etsy_reels", "width": 768, "height": 1344, "delivery": "sosyal_9_16"})
    assert status == 200 and d["project"]["width"] == 768 and d["project"]["delivery"] == "sosyal_9_16" and len(d["shots"]) == 2
    assert not (tmp_path / "etsy_reels" / RENDER_DIR / "s1.mp4").exists()          # klipler kopyalanmaz
    assert (tmp_path / "etsy_reels" / KEYFRAME_DIR / "s1_first.png").is_file()
    assert c.json("POST", "/api/projects/etsy/duplicate", {"name": "etsy_reels", "width": 768, "height": 1344})[0] == 409
    assert c.json("POST", "/api/projects/etsy/duplicate", {"name": "kotu", "width": 777, "height": 1344})[0] == 422


def test_schedule_endpoints(served):
    c, *_ = served
    from datetime import datetime, timedelta
    at = (datetime.now() + timedelta(hours=2)).isoformat(timespec="minutes")
    status, it = c.json("POST", "/api/schedule", {"kind": "generate", "projects": ["etsy"], "at": at})
    assert status == 200 and it["state"] == "waiting"
    assert c.json("GET", "/api/schedule")[1]["items"][-1]["id"] == it["id"]
    assert c.json("POST", f"/api/schedule/{it['id']}/cancel", {})[1]["state"] == "cancelled"
    assert c.json("POST", "/api/schedule", {"kind": "generate", "projects": ["yok"], "at": at})[0] == 404
    assert c.json("POST", "/api/schedule", {"kind": "generate", "projects": ["etsy"], "at": "dun"})[0] == 422


# -- yan modeller, uretim kayitlari, not onemi -----------------------------------------------
def test_components_gate_modes_and_presets():
    from studio.catalog import get_adapter
    from studio.project import Project
    wan = get_adapter("wan22")
    base = {"project": "p", "model": "wan22", "width": 720, "height": 896,
            "shots": [{"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x", "preset": "fast"}]}
    assert wan.validate(Project.model_validate(base)) == []                       # secim yok: hazir olan hepsi serbest
    assert wan.validate(Project.model_validate({**base, "components": ["i2v", "lightx2v"]})) == []
    errs = wan.validate(Project.model_validate({**base, "components": ["i2v"]}))
    assert len(errs) == 1 and "lightx2v" in errs[0]
    ctrl = {**base, "components": ["i2v", "lightx2v"],
            "shots": [{"id": "c", "mode": "control", "control": "d.mp4", "ref": "r.png", "prompt": "x"}]}
    assert any("fun_control" in e for e in wan.validate(Project.model_validate(ctrl)))
    assert any("desteklenmiyor" in e for e in wan.validate(Project.model_validate({**base, "components": ["fp16"]})))
    assert any("bilinmeyen" in e for e in wan.validate(Project.model_validate({**base, "components": ["yok"]})))
    h3 = get_adapter("minimax_h3")
    hp = {"project": "p", "model": "minimax_h3", "width": 896, "height": 1120, "components": [],
          "shots": [{"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x"}]}
    assert h3.validate(Project.model_validate(hp)) == []                          # cekirdek her zaman acik
    assert h3.validate(Project.model_validate({**hp, "components": ["turbo_4step"]})) == []
    assert any("bf16" in e and "desteklenmiyor" in e for e in h3.validate(Project.model_validate({**hp, "components": ["bf16"]})))
    assert h3.validate(Project.model_validate({**hp, "components": ["ref2va", "controlnet_union"]})) == []
    need = h3.validate(Project.model_validate({**hp, "components": ["controlnet_union"]}))     # ref2va'siz ControlNet olmaz
    assert len(need) == 1 and "controlnet_union" in need[0] and "ref2va" in need[0]
    ref = {**hp, "shots": [{"id": "r", "mode": "ref", "ref": "b.png", "prompt": "the box from <Picture 1>"}]}
    assert any("ref2va" in e and "kapali" in e for e in h3.validate(Project.model_validate(ref)))
    assert h3.validate(Project.model_validate({**ref, "components": ["ref2va"]})) == []
    draft = {**hp, "shots": [{**hp["shots"][0], "preset": "draft"}]}
    assert any("turbo_4step" in e and "kapali" in e for e in h3.validate(Project.model_validate(draft)))
    assert h3.validate(Project.model_validate({**draft, "components": ["turbo_4step"]})) == []


def test_catalog_and_create_carry_components(served, tmp_path):
    c, *_ = served
    models = {m["id"]: m for m in c.json("GET", "/api/catalog")[1]["models"]}
    wan = {x["id"]: x for x in models["wan22"]["components"]}
    assert wan["fun_control"]["ready"] and wan["fun_control"]["modes"] == ["control"] and not wan["fp16"]["ready"]
    assert all(x["what"] and x["when"] and x["gb"] for m in models.values() for x in m["components"])
    status, d = c.json("POST", "/api/projects", {"name": "yan", "model": "wan22", "width": 720, "height": 896, "components": ["i2v"]})
    assert status == 200 and d["project"]["components"] == ["i2v"]
    assert c.json("POST", "/api/projects", {"name": "yan2", "model": "wan22", "width": 720, "height": 896, "components": ["fp16"]})[0] == 422
    assert not (tmp_path / "yan2").exists()


def test_run_records_and_stats_endpoint(served, tmp_path):
    from studio import stats
    c, calls, release, _ = served
    job = {"id": "abc", "kind": "pipeline", "projects": ["etsy"], "state": "done", "started_at": 100.0, "finished_at": 400.0,
           "gpu": {"name": "A100", "vram_gb": 80.0}, "history": [[1, 5, 20, 31.5, 90], [2, 5, 20, 40.3, 95]],
           "result": {"done": ["render:kare", "video:s1", "video:s2"], "failed": [], "cu_spent": 0.75}}
    row = stats.record(job)
    assert row["clips"] == 2 and row["renders"] == 1 and row["seconds"] == 300 and row["peak_vram_gb"] == 40.3
    stats.record(job)                                                              # ayni is iki kez yazilmaz
    assert stats.record({**job, "kind": "review"}) is None
    assert len(stats.runs()) == 1
    assert stats.totals(stats.runs(), now=500.0)["week"] == {"runs": 1, "clips": 2, "renders": 1, "seconds": 300, "cu": 0.75}
    status, j = c.json("POST", "/api/projects/etsy/generate", {})
    release.set()
    for _ in range(100):
        if len(stats.runs()) == 2:
            break
        time.sleep(0.05)
    status, s = c.json("GET", "/api/stats")
    assert status == 200 and len(s["runs"]) == 2 and s["runs"][-1]["projects"] == ["etsy"] and s["totals"]["all"]["runs"] == 2
    etsy = next(p for p in s["projects"] if p["name"] == "etsy")
    assert etsy["clips_total"] == 2 and etsy["clips_ready"] == 0


def test_note_severity(tmp_path):
    from studio import feedback
    d = make_project(tmp_path, "n")
    assert feedback.add(d, "s1", "kucuk")["severity"] == "medium"
    assert feedback.add(d, "s1", "ciddi", severity="high")["severity"] == "high"
    with pytest.raises(Exception):
        feedback.add(d, "s1", "x", severity="cok")


def test_colab_logout_removes_the_stored_login(tmp_path):
    store = Store()
    legacy = tmp_path / "token.json"
    assert accounts.colab_logout(store=store, legacy=legacy) is False            # zaten giris yok
    store.set_password(*accounts.COLAB_KEYRING, "{}")
    legacy.write_text("{}")
    assert accounts.colab_logout(store=store, legacy=legacy) is True
    assert store.get_password(*accounts.COLAB_KEYRING) is None and not legacy.exists()


def test_http_json_tolerates_non_json_success_bodies(monkeypatch):
    """HF auth-check 200'de JSON dondurmuyor (2026-11-17'de gercek hesapla goruldu)."""
    class Resp:
        status = 200
        def read(self): return b"OK"
        def __enter__(self): return self
        def __exit__(self, *a): return False
    monkeypatch.setattr(accounts.urllib.request, "urlopen", lambda req, timeout=20: Resp())
    assert accounts._http_json("https://example.invalid/x", "t") == (200, {})
