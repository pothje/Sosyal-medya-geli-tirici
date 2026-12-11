"""Faz 3 testleri: Animasyonlu Blender maske/golge gecisleri, deterministik video kompozitleme ve QC."""
import http.client
import json
import shutil
import subprocess
import threading
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from studio.project import CONTROL_DIR, PROJECT_FILE, RENDER_DIR, SCENE_DIR, Project, ensure_layout
from studio.qc_check import load_qc_report, probe_video, run_video_qc
from studio.server import App, Doctor, make_server
from studio.video_composite import composite_project_shot, revert_project_shot_composite


def _write_mp4(frames: list[Image.Image], dest: Path, fps: int = 16, with_audio: bool = False) -> Path:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("ffmpeg kurulu degil")
    w, h = frames[0].size
    dest.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg, "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps),
        "-i", "-",
    ]
    if with_audio:
        dur = len(frames) / fps
        cmd += ["-f", "lavfi", "-i", f"sine=frequency=440:duration={dur:.2f}", "-shortest", "-c:a", "aac"]
    cmd += ["-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", str(dest)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    for im in frames:
        proc.stdin.write(im.convert("RGB").tobytes())
    proc.stdin.close()
    err = proc.stderr.read().decode("utf-8", "replace") if proc.stderr else ""
    rc = proc.wait(timeout=30)
    assert rc == 0, err
    return dest


def _make_synthetic_clip_pair(tmp_path: Path):
    """Gercekci test: AI videosunda urun bolgesi bozulmus/solmus, Blender beauty'de keskin desen var."""
    w, h, n = 160, 128, 8
    beauty_frames: list[Image.Image] = []
    ai_frames: list[Image.Image] = []
    mask_frames: list[Image.Image] = []
    shadow_frames: list[Image.Image] = []

    for t in range(n):
        # 1) Blender beauty: keskin cok-renkli puzzle baskisi (ortadaki 72x56 kutu)
        b = Image.new("RGB", (w, h), (135, 115, 95))
        db = ImageDraw.Draw(b)
        db.rectangle([44, 36, 116, 92], fill=(35, 90, 170))
        for gx in range(48, 114, 12):
            db.line([(gx, 36), (gx, 92)], fill=(245, 200, 70), width=2)
        for gy in range(40, 90, 12):
            db.line([(44, gy), (116, gy)], fill=(230, 80, 60), width=2)
        beauty_frames.append(b)

        # 2) AI videosu: arka plan hafif hareketli/sicak, ama urun bolgesi belirgin bozuk/bulanik yesilimsi
        a = Image.new("RGB", (w, h), (150 + t * 2, 122 + t, 96))
        da = ImageDraw.Draw(a)
        da.rectangle([44, 36, 116, 92], fill=(115, 165, 95))   # bozulmus baski rengi & kaybolmus cizgiler!
        da.ellipse([58 + t, 46, 98 + t, 82], fill=(195, 185, 130))
        ai_frames.append(a)

        # 3) Maske: urun beyaz, cevre siyah
        m = Image.new("RGB", (w, h), (0, 0, 0))
        ImageDraw.Draw(m).rectangle([44, 36, 116, 92], fill=(255, 255, 255))
        mask_frames.append(m)

        # 4) Golge: urun altinda hafif koyu golge (ters L: 255 = golge yok)
        s = Image.new("RGB", (w, h), (255, 255, 255))
        ImageDraw.Draw(s).rectangle([48, 92, 120, 98], fill=(140, 140, 140))
        shadow_frames.append(s)

    ai_mp4 = _write_mp4(ai_frames, tmp_path / "ai.mp4", fps=16, with_audio=True)
    beauty_mp4 = _write_mp4(beauty_frames, tmp_path / "beauty.mp4", fps=16)
    mask_mp4 = _write_mp4(mask_frames, tmp_path / "mask.mp4", fps=16)
    shadow_mp4 = _write_mp4(shadow_frames, tmp_path / "shadow.mp4", fps=16)
    return ai_mp4, beauty_mp4, mask_mp4, shadow_mp4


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


def test_animated_mask_and_shadow_passes_validate_and_route():
    p = Project.model_validate({
        "project": "anim_pack", "model": "wan_vace", "width": 720, "height": 1280,
        "renders": [
            {"id": "p_depth", "scene": "s", "type": "animation", "pass": "depth", "start": 1, "end": 81},
            {"id": "p_mask", "scene": "s", "type": "animation", "pass": "mask", "start": 1, "end": 81, "protect": ["PuzzleBoard"]},
            {"id": "p_shadow", "scene": "s", "type": "animation", "pass": "shadow", "start": 1, "end": 81, "protect": ["PuzzleBoard"]},
            {"id": "p_beauty", "scene": "s", "type": "animation", "pass": "beauty", "start": 1, "end": 81},
        ],
    })
    from studio.project import render_target
    targets = {r.id: render_target(r) for r in p.renders}
    assert targets["p_mask"] == f"{CONTROL_DIR}/p_mask.mp4"
    assert targets["p_shadow"] == "05_outputs/blender/p_shadow.mp4"
    assert targets["p_beauty"] == "05_outputs/blender/p_beauty.mp4"


def test_qc_and_deterministic_video_composite_restore_product_and_audio(tmp_path):
    ai_mp4, beauty_mp4, mask_mp4, shadow_mp4 = _make_synthetic_clip_pair(tmp_path)

    # 1) Ham bozuk AI videosu QC'de dusuk puan / fail alir
    raw_qc = run_video_qc(ai_mp4, beauty_mp4, mask_mp4, samples=5)
    assert raw_qc["verdict"] in ("fail", "warn")
    assert raw_qc["score"] < 70
    assert raw_qc["mean_delta_e"] > 15.0

    # 2) Deterministik video kompozitleme sonrasi urun geri kazanilir ve ses korunur!
    proj = tmp_path / "proj"
    ensure_layout(proj)
    shutil.copy2(ai_mp4, proj / RENDER_DIR / "s1.mp4")

    res = composite_project_shot(
        proj, "s1", beauty_mp4, mask_mp4, shadow_path=shadow_mp4,
        shadow_strength=0.6, grain=0.2, temporal_smooth=0.7, relight=True,
    )
    out_mp4 = proj / RENDER_DIR / "s1.mp4"
    raw_bak = proj / RENDER_DIR / "s1__raw.mp4"
    assert out_mp4.is_file() and raw_bak.is_file()
    assert res["frames"] == 8
    assert probe_video(out_mp4)["has_audio"] is True

    # Kompozit sonrasi QC: yuksek SSIM, dusuk Delta-E, cok daha yuksek skor!
    post_qc = res["qc"]
    assert post_qc is not None
    assert post_qc["score"] > raw_qc["score"] + 20
    assert post_qc["mean_ssim"] > 0.85
    assert load_qc_report(out_mp4)["score"] == post_qc["score"]

    # 3) Ham AI videosuna geri donme
    assert revert_project_shot_composite(proj, "s1") is True
    assert out_mp4.read_bytes() == raw_bak.read_bytes()


def test_video_pack_qc_and_composite_http_endpoints(project_dir, tmp_path):
    ai_mp4, beauty_mp4, mask_mp4, shadow_mp4 = _make_synthetic_clip_pair(tmp_path / "media")
    (project_dir / SCENE_DIR / "hero.blend").write_bytes(b"BLENDER-v503")
    shutil.copy2(ai_mp4, project_dir / RENDER_DIR / "s1.mp4")
    shutil.copy2(beauty_mp4, project_dir / "05_outputs" / "blender" / "hero_beauty.mp4")
    shutil.copy2(mask_mp4, project_dir / "04_assets" / "blender_graybox" / "hero_mask.mp4")
    shutil.copy2(shadow_mp4, project_dir / "05_outputs" / "blender" / "hero_shadow.mp4")

    ui = tmp_path / "_ui"
    ui.mkdir()
    (ui / "index.html").write_text("<html>studio</html>", encoding="utf-8")
    app = App(tmp_path, ui_dir=ui, runners={}, doctor=FakeDoctor())
    server = make_server(app, 0)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        cli = Client(server.server_address[1], app.token)

        # 1) 4-pass video render paketi ekle
        st, pack = cli.json("POST", "/api/projects/demo/renders/video-pack", {
            "scene": "hero", "prefix": "vid", "protect": ["PuzzleBoard", "PuzzleBox"], "start": 1, "end": 81,
        })
        assert st == 200 and set(pack["added"]) == {"vid_depth", "vid_mask", "vid_beauty", "vid_shadow"}

        # 2) Ham AI uzerinde QC
        st, qc_resp = cli.json("POST", "/api/projects/demo/shots/s1/qc", {
            "beauty": "05_outputs/blender/hero_beauty.mp4",
            "mask": "04_assets/blender_graybox/hero_mask.mp4",
        })
        assert st == 200 and qc_resp["qc"]["score"] < 70

        # 3) Deterministik urun kompozitleme
        st, comp_resp = cli.json("POST", "/api/projects/demo/shots/s1/composite", {
            "beauty": "05_outputs/blender/hero_beauty.mp4",
            "mask": "04_assets/blender_graybox/hero_mask.mp4",
            "shadow": "05_outputs/blender/hero_shadow.mp4",
        })
        assert st == 200 and comp_resp["composite"]["qc"]["score"] > qc_resp["qc"]["score"] + 20
        s1_out = next(s for s in comp_resp["detail"]["shots"] if s["id"] == "s1")["output"]
        assert s1_out["raw_url"] is not None and s1_out["qc"]["score"] == comp_resp["composite"]["qc"]["score"]

        # 4) Ham AI'ya geri dondur
        st, rev = cli.json("POST", "/api/projects/demo/shots/s1/composite/revert", {})
        assert st == 200 and rev["reverted"] is True
    finally:
        server.shutdown()
        server.server_close()
