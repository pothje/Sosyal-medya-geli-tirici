"""Faz 4 testleri: Degismez uretim gecmisi, ComfyUI graf disa aktarimi ve yerel video post-produksiyon."""
import http.client
import json
import shutil
import subprocess
import threading
from pathlib import Path

import pytest
from PIL import Image

from studio.history import export_shot_comfy_graph, list_shot_history, record_video_history, restore_history_version
from studio.project import PROJECT_FILE, RENDER_DIR, load_project
from studio.qc_check import probe_video
from studio.server import App, Doctor, make_server
from studio.video_post import post_process_project_shot


def _make_mp4(dest: Path, color=(80, 120, 180), w=128, h=128, frames=6, fps=16) -> Path:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("ffmpeg kurulu degil")
    dest.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg, "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-",
        "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", str(dest),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    raw = Image.new("RGB", (w, h), color=color).tobytes()
    for _ in range(frames):
        proc.stdin.write(raw)
    proc.stdin.close()
    assert proc.wait(timeout=30) == 0
    return dest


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
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        h = {"X-Studio-Token": self.token}
        data = json.dumps(body).encode("utf-8") if body is not None else None
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        payload = r.read()
        conn.close()
        return r.status, json.loads(payload)


def test_history_record_restore_and_comfy_export(project_dir):
    proj = load_project(project_dir)
    mp4_v1 = _make_mp4(project_dir / RENDER_DIR / "s1.mp4", color=(40, 80, 160))
    v1_bytes = mp4_v1.read_bytes()
    record_video_history(
        project_dir, proj, "s1", mp4_v1,
        run_id="run_001", model="minimax_h3", profile="validated-40",
        digest="dig1", sha256="sha1", seconds=120.0, gpu="A100",
        graph={"1": {"class_type": "UNETLoader"}},
    )

    # Ikinci surum aktif olur, birinci surum gecmiste korunur
    mp4_v2 = _make_mp4(project_dir / RENDER_DIR / "s1.mp4", color=(200, 90, 50))
    v2_bytes = mp4_v2.read_bytes()
    assert v1_bytes != v2_bytes
    record_video_history(
        project_dir, proj, "s1", mp4_v2,
        run_id="run_002", model="minimax_h3", profile="validated-40",
        digest="dig2", sha256="sha2", seconds=110.0, gpu="A100",
        graph={"1": {"class_type": "UNETLoader"}},
    )

    rows = list_shot_history(project_dir, "s1")
    assert len(rows) == 2
    assert {r["run_id"] for r in rows} == {"run_001", "run_002"}

    # Eski surume geri yukleme
    res = restore_history_version(project_dir, "s1", "run_001", restore_settings=True)
    assert res["restored"] is True and res["settings_restored"] is True
    assert (project_dir / RENDER_DIR / "s1.mp4").read_bytes() == v1_bytes

    # ComfyUI API grafigi disa aktarma
    exported = export_shot_comfy_graph(project_dir, "s1")
    assert exported["model"] == "minimax_h3"
    assert "6" in exported["graph"] and exported["graph"]["6"]["class_type"] == "MiniMaxH3ImageToVideo"


def test_local_post_production_and_http_endpoints(project_dir, tmp_path):
    _make_mp4(project_dir / RENDER_DIR / "s1.mp4", color=(100, 130, 160), w=128, h=128, frames=6, fps=16)

    ui = tmp_path / "_ui"
    ui.mkdir()
    (ui / "index.html").write_text("<html>studio</html>", encoding="utf-8")
    app = App(tmp_path, ui_dir=ui, runners={}, doctor=FakeDoctor())
    server = make_server(app, 0)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        cli = Client(server.server_address[1], app.token)

        # 1) ComfyUI graf endpoint'i
        st, g = cli.json("GET", "/api/projects/demo/shots/s1/comfy-graph")
        assert st == 200 and g["shot_id"] == "s1" and "graph" in g

        # 2) Yerel Post-Produksiyon (deflicker + 1.5x upscale + 24 fps + warm_etsy)
        st, post = cli.json("POST", "/api/projects/demo/shots/s1/post", {
            "deflicker": True, "upscale": 1.5, "target_fps": 24, "color_grade": "warm_etsy",
        })
        assert st == 200
        assert post["post"]["width"] == 192 and post["post"]["height"] == 192
        assert post["post"]["fps"] >= 23.0
        assert probe_video(project_dir / RENDER_DIR / "s1.mp4")["width"] == 192

        # 3) Gecmis listelenir, geri yuklenebilir ve yeni seed varyasyonu alinabilir
        st, hist = cli.json("GET", "/api/projects/demo/shots/s1/history")
        assert st == 200 and len(hist["history"]) >= 1
        rid = hist["history"][0]["run_id"]
        st, rest = cli.json("POST", f"/api/projects/demo/shots/s1/history/{rid}/restore", {})
        assert st == 200 and rest["result"]["restored"] is True
        st, vary = cli.json("POST", f"/api/projects/demo/shots/s1/history/{rid}/vary", {"seed": 77777})
        assert st == 200 and vary["result"]["new_seed"] == 77777
        assert load_project(project_dir).shots[0].seed == 77777

        # 4) Yerel ComfyUI durum uc noktasi (kapali portta temiz offline yaniti)
        st, cstat = cli.json("GET", "/api/local-comfy/status?url=http://127.0.0.1:19999")
        assert st == 200 and cstat["online"] is False
    finally:
        server.shutdown()
        server.server_close()


def test_local_comfy_url_loopback_only_and_camera_preset_video_pack(project_dir, tmp_path):
    from studio import render as render_mod
    from studio import settings as settings_mod
    from studio.bundle import make_plan

    # SSRF korumasi: dis alan adlari reddedilir, loopback kabul edilir
    with pytest.raises(ValueError):
        settings_mod.validate({"local_comfy_url": "https://example.com:8188"})
    with pytest.raises(ValueError):
        settings_mod.validate({"local_comfy_url": "http://192.168.1.10:8188"})
    ok = settings_mod.validate({"local_comfy_url": "http://127.0.0.1:8188/"})
    assert ok["local_comfy_url"] == "http://127.0.0.1:8188"

    # camera_preset 4-pass pakete ve planned_outputs digest'ine islenir
    blend_dir = project_dir / "04_assets" / "blender_scenes"
    blend_dir.mkdir(parents=True, exist_ok=True)
    (blend_dir / "hero.blend").write_bytes(b"BLENDER_FAKE")

    ui = tmp_path / "_ui"
    ui.mkdir()
    (ui / "index.html").write_text("<html>studio</html>", encoding="utf-8")
    app = App(tmp_path, ui_dir=ui, runners={}, doctor=FakeDoctor())
    server = make_server(app, 0)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        cli = Client(server.server_address[1], app.token)
        st, resp = cli.json("POST", "/api/projects/demo/renders/video-pack", {
            "scene": "hero", "prefix": "v1", "protect": ["URUN"], "start": 1, "end": 49,
            "camera_preset": "dolly_in",
        })
        assert st == 200 and len(resp["added"]) == 4
        outs = render_mod.planned_outputs(project_dir, render_mod.options(blender_version="5.3.0"))
        assert all(o.spec.get("camera_preset") == "dolly_in" for o in outs)
    finally:
        server.shutdown()
        server.server_close()

    # bundle.make_plan(only=[...]): baska modele ait shot olsa bile secili shot temiz derlenir
    raw = json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))
    raw["model"] = "wan_vace"
    raw.pop("fps", None)
    raw["width"], raw["height"] = 768, 768
    raw["shots"].append({
        "id": "vace_ok", "mode": "ref", "ref": raw["shots"][0]["first"],
        "length": 81, "prompt": "commercial test",
    })
    (project_dir / PROJECT_FILE).write_text(json.dumps(raw), encoding="utf-8")
    p_mixed = load_project(project_dir)
    plan = make_plan(project_dir, p_mixed, only=["vace_ok"])
    assert len(plan.jobs) == 1 and plan.jobs[0].id == "vace_ok"
