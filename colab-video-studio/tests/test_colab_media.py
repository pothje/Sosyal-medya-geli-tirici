"""100% Colab Medya Islemcisi testleri: media_worker.py + colab_media.py (qc, composite, post, edit + chunked upload)."""
from __future__ import annotations

import http.client
import json
import shutil
import subprocess
import tarfile
import threading
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

from studio import colab_media
from studio.history import list_shot_history
from studio.project import PROJECT_FILE, RENDER_DIR
from studio.qc_check import load_qc_report, probe_video
from studio.remote import media_worker
from studio.server import App, Doctor, make_server


def _make_mp4(dest: Path, color=(80, 120, 180), w=128, h=128, frames=6, fps=16, stripe=False) -> Path:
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
    im = Image.new("RGB", (w, h), color=color)
    if stripe:
        for y in range(h // 4, 3 * h // 4):
            for x in range(w // 4, 3 * w // 4):
                im.putpixel((x, y), (220, 40, 40) if (x + y) % 8 < 4 else (240, 220, 180))
    raw = im.tobytes()
    for _ in range(frames):
        proc.stdin.write(raw)
    proc.stdin.close()
    assert proc.wait(timeout=30) == 0
    return dest


class FakeMediaColabDriver:
    """Colab VM'ini yerel gecici klasorde birebir simule eder (parcali yukleme + media_worker.py + indirme + stop)."""

    def __init__(self, vm_root: Path):
        self.vm_root = vm_root
        self.vm_root.mkdir(parents=True, exist_ok=True)
        self.uploaded: list[str] = []
        self.stopped: list[str] = []
        self._last_err = ""

    def _p(self, remote_rel: str) -> Path:
        return self.vm_root / remote_rel.lstrip("/")

    def usage(self):
        return SimpleNamespace(balance=50.0, active=0)

    def new(self, name: str, gpu: str = "T4", high_mem: bool = False):
        return SimpleNamespace(name=name, hardware=gpu, shape="standard")

    def upload(self, name: str, local: Path, remote_rel: str):
        dst = self._p(remote_rel)
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(local, dst)
        self.uploaded.append(remote_rel)

    def exec_file(self, name: str, script: Path):
        # Parcali yuklemeyi birlestirip media_worker.py'yi gercekten calistir
        tgz = self._p(colab_media.REMOTE_BUNDLE)
        parts = sorted(tgz.parent.glob(tgz.name + ".part*"))
        if parts:
            with open(tgz, "wb") as out:
                for p in parts:
                    out.write(p.read_bytes())
                    p.unlink()
        root = self._p(colab_media.REMOTE_ROOT)
        if root.exists():
            shutil.rmtree(root)
        root.mkdir(parents=True, exist_ok=True)
        with tarfile.open(tgz) as t:
            t.extractall(root, filter="data")
        rc = media_worker.main(str(root))
        (root / "media.log").write_text(f"rc={rc}\n", encoding="utf-8")
        return SimpleNamespace(running=False, kill=lambda: None)

    def read_json(self, name: str, remote_rel: str):
        p = self._p(remote_rel)
        return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None

    def status(self, name: str):
        return {"state": "running"}

    def download(self, name: str, remote_rel: str, local: Path, timeout: int = 60, retries: int = 0) -> bool:
        src = self._p(remote_rel)
        if not src.is_file():
            self._last_err = f"yok: {remote_rel}"
            return False
        local.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, local)
        return True

    def stop(self, name: str) -> bool:
        self.stopped.append(name)
        return True


def test_colab_media_all_four_tasks_and_chunked_upload(project_dir, tmp_path, monkeypatch):
    # Parcali yukleme yolunu kucuk parca boyutuyla zorla test et (SSLEOFError korumasi)
    monkeypatch.setattr(colab_media, "BUNDLE_CHUNK_BYTES", 8000)

    mp4 = _make_mp4(project_dir / RENDER_DIR / "s1.mp4", color=(90, 110, 140), w=128, h=128, frames=6, fps=16)
    beauty = project_dir / "04_assets" / "keyframes" / "b_hero.png"
    mask = project_dir / "04_assets" / "keyframes" / "m_hero.png"
    shadow = project_dir / "04_assets" / "keyframes" / "sh_hero.png"
    b_im = Image.new("RGB", (128, 128), color=(90, 110, 140))
    for y in range(32, 96):
        for x in range(32, 96):
            b_im.putpixel((x, y), (220, 40, 40) if (x + y) % 8 < 4 else (240, 220, 180))
    b_im.save(beauty)
    m_im = Image.new("L", (128, 128), color=0)
    for y in range(32, 96):
        for x in range(32, 96):
            m_im.putpixel((x, y), 255)
    m_im.save(mask)
    Image.new("L", (128, 128), color=230).save(shadow)

    # 1) Colab QC
    drv1 = FakeMediaColabDriver(tmp_path / "vm1")
    r_qc = colab_media.run_colab_media(
        project_dir,
        {"task": "qc", "shot_id": "s1", "beauty": "04_assets/keyframes/b_hero.png", "mask": "04_assets/keyframes/m_hero.png"},
        driver=drv1, poll_s=0.01, say=lambda _: None,
    )
    assert r_qc["task"] == "qc" and r_qc["qc"]["score"] < 90
    assert load_qc_report(mp4) is not None
    assert len(drv1.stopped) == 1
    assert any(".part000" in u for u in drv1.uploaded)

    # 2) Colab Kategori B Kompozitleme
    drv2 = FakeMediaColabDriver(tmp_path / "vm2")
    r_comp = colab_media.run_colab_media(
        project_dir,
        {
            "task": "composite", "shot_id": "s1",
            "beauty": "04_assets/keyframes/b_hero.png",
            "mask": "04_assets/keyframes/m_hero.png",
            "shadow": "04_assets/keyframes/sh_hero.png",
            "relight": False, "grain": 0.0,
        },
        driver=drv2, poll_s=0.01, say=lambda _: None,
    )
    assert r_comp["task"] == "composite" and r_comp["done"] == ["s1"]
    assert (project_dir / RENDER_DIR / "s1__raw.mp4").is_file()
    assert r_comp["qc"]["score"] >= 85
    assert len(list_shot_history(project_dir, "s1")) >= 1
    assert len(drv2.stopped) == 1

    # 3) Colab Post-Produksiyon
    drv3 = FakeMediaColabDriver(tmp_path / "vm3")
    r_post = colab_media.run_colab_media(
        project_dir,
        {"task": "post", "shot_id": "s1", "deflicker": True, "upscale": 1.5, "target_fps": 24, "color_grade": "warm_etsy"},
        driver=drv3, poll_s=0.01, say=lambda _: None,
    )
    assert r_post["task"] == "post" and r_post["done"] == ["s1"]
    assert probe_video(mp4)["width"] == 192
    assert len(drv3.stopped) == 1

    # 4) Colab Coklu-Oran FFmpeg Kurgu (Turkce marka son karti dahil)
    drv4 = FakeMediaColabDriver(tmp_path / "vm4")
    r_edit = colab_media.run_colab_media(
        project_dir,
        {"task": "edit", "edit_options": {"aspects": ["source", "1:1"], "end_card": True, "end_card_s": 1.5}},
        brand={"name": "Yılbaşı Stüdyo", "tagline": "Özel Tasarım", "cta": "Etsy'de"},
        driver=drv4, poll_s=0.01, say=lambda _: None,
    )
    assert r_edit["task"] == "edit" and len(r_edit["done"]) == 2
    assert (project_dir / "05_outputs/final/index.json").is_file()
    assert (project_dir / "05_outputs/final/demo__kaynak.mp4").is_file()
    assert (project_dir / "05_outputs/final/demo__1x1.mp4").is_file()
    assert len(drv4.stopped) == 1


def test_http_media_job_route_validation(project_dir, tmp_path):
    class FakeDoctor(Doctor):
        def __init__(self):
            pass

        def report(self, fresh=False):
            return {"colab": {"found": True, "logged_in": True, "balance": 100.0}, "blender": {"found": False}, "ffmpeg": {"found": False}}

    seen = []
    ui = tmp_path / "_ui"
    ui.mkdir()
    (ui / "index.html").write_text("<html>studio</html>", encoding="utf-8")
    app = App(
        tmp_path,
        ui_dir=ui,
        runners={"media": lambda pdir, params, say, on_st, stop: (seen.append(params) or {"done": ["ok"], "failed": []})},
        doctor=FakeDoctor(),
    )
    server = make_server(app, 0)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        h = {"X-Studio-Token": app.token}
        conn1 = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
        conn1.request("POST", "/api/projects/demo/media", body=json.dumps({"task": "bad"}), headers=h)
        r = conn1.getresponse()
        r.read()
        conn1.close()
        assert r.status == 400

        conn2 = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
        conn2.request("POST", "/api/projects/demo/media", body=json.dumps({"task": "edit", "edit_options": {"aspects": ["1:1"]}}), headers=h)
        r2 = conn2.getresponse()
        job = json.loads(r2.read())
        conn2.close()
        assert r2.status == 200 and job["kind"] == "media"
    finally:
        server.shutdown()
        server.server_close()


def test_one_click_auto_pipeline_batch_on_colab(project_dir, tmp_path):
    """Tek tikla proje kapsamindaki composite + QC + post-produksiyon + final kurgu tek T4 oturumunda calisir."""
    mp4 = _make_mp4(project_dir / RENDER_DIR / "s1.mp4", color=(90, 110, 140), w=128, h=128, frames=6, fps=16)
    beauty = project_dir / "04_assets" / "keyframes" / "b_auto.png"
    mask = project_dir / "04_assets" / "keyframes" / "m_auto.png"
    b_im = Image.new("RGB", (128, 128), color=(90, 110, 140))
    for y in range(32, 96):
        for x in range(32, 96):
            b_im.putpixel((x, y), (220, 40, 40) if (x + y) % 8 < 4 else (240, 220, 180))
    b_im.save(beauty)
    m_im = Image.new("L", (128, 128), color=0)
    for y in range(32, 96):
        for x in range(32, 96):
            m_im.putpixel((x, y), 255)
    m_im.save(mask)

    raw = json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))
    raw["auto_qc"] = True
    raw["post"] = {"deflicker": True, "upscale": 1.5, "target_fps": 24, "color_grade": "warm_etsy"}
    raw["edit"] = {"enabled": True, "transition": "fade", "keep_audio": True, "aspects": ["source", "1:1"]}
    raw["shots"][0]["composite"] = {
        "beauty": "04_assets/keyframes/b_auto.png",
        "mask": "04_assets/keyframes/m_auto.png",
        "relight": False,
        "grain": 0.0,
    }
    (project_dir / PROJECT_FILE).write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")

    drv = FakeMediaColabDriver(tmp_path / "vm_batch")
    res = colab_media.run_colab_media(project_dir, {"task": "batch"}, driver=drv, poll_s=0.01, say=lambda _: None)

    assert res["task"] == "batch"
    assert len(drv.stopped) == 1  # Yalniz TEK bir Colab oturumu acilip kapandi!
    assert (project_dir / RENDER_DIR / "s1__raw.mp4").is_file()
    assert load_qc_report(mp4) is not None and load_qc_report(mp4)["score"] >= 85
    assert probe_video(mp4)["width"] == 192
    assert (project_dir / "05_outputs/final/index.json").is_file()
    assert (project_dir / "05_outputs/final/demo__kaynak.mp4").is_file()
    assert (project_dir / "05_outputs/final/demo__1x1.mp4").is_file()
    assert len(list_shot_history(project_dir, "s1")) >= 1
