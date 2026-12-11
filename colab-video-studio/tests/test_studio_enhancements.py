"""Yeni mimari ve ozellik gelistirmeleri icin uctan uca testler:
- Modulerlesme (lint, jobs, claude_link)
- Yerel Finder / dosya secici (fs_native)
- Parametrik Etsy infografik katmani (overlay_gen) & Etsy teslim paketi (etsy_export)
- Yerel 3D puzzle sahne uretici & 0 CU hizli onizleme (local_blender)
- Coklu proje tek T4 oturumu Colab Media birlestirme (colab_media + media_worker multi_batch)
- Yarida kalmis Colab oturumu kurtarma (active_session + resume_active_session)
- Akilli GPU ayari (photo_draft_gpu)
- MCP Faz 1-4 tam esitlemesi (32 arac, sifir kredi-harcatan arac)
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import tarfile
import zipfile
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

from studio import (
    claude_link,
    colab_media,
    etsy_export,
    fs_native,
    jobs,
    lint,
    local_blender,
    mcp_server,
    orchestrator,
    overlay_gen,
    settings as settings_mod,
)
from studio.colab.driver import SessionStatus
from studio.project import KEYFRAME_DIR, PROJECT_FILE, RENDER_DIR, SCENE_DIR, ensure_layout
from studio.remote import media_worker
from studio.server import App, Workspace, make_server


def _png(path: Path, size=(640, 800), color=(180, 120, 90)) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, color).save(path, format="PNG")
    return path


def _make_mp4(path: Path, w=128, h=128, frames=6, fps=16, color=(80, 110, 140)) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    frame_bytes = bytes(color) * (w * h)
    cp = subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
            "-s", f"{w}x{h}", "-r", str(fps), "-i", "pipe:0",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path),
        ],
        input=frame_bytes * frames, capture_output=True, check=True,
    )
    assert cp.returncode == 0 and path.is_file()
    return path


# ----------------------------------------------------------------- 1. Modulerlik
def test_modularized_exports_match_server():
    from studio import server as srv
    assert srv.ApiError is lint.ApiError
    assert srv.lint_project is lint.lint_project
    assert srv.JobManager is jobs.JobManager
    assert srv.ClaudeLink is claude_link.ClaudeLink


# ----------------------------------------------------------------- 2. Native FS
def test_fs_native_reveal_and_pick_macos(tmp_path):
    ws = tmp_path / "ws"
    f = _png(ws / "demo" / "a.png", size=(32, 32))
    outside = _png(tmp_path / "other" / "secret.png", size=(32, 32))

    calls = []
    res = fs_native.reveal_in_file_manager(f, allowed_roots=[ws], popen=lambda cmd, **kw: calls.append(cmd), platform="darwin")
    assert res["opened"] and calls == [["open", "-R", str(f.resolve())]]

    calls.clear()
    fs_native.reveal_in_file_manager(ws / "demo", allowed_roots=[ws], popen=lambda cmd, **kw: calls.append(cmd), platform="darwin")
    assert calls == [["open", str((ws / "demo").resolve())]]

    with pytest.raises(fs_native.NativeFsError, match="guvenlik siniri"):
        fs_native.reveal_in_file_manager(outside, allowed_roots=[ws], popen=lambda *a, **kw: None, platform="darwin")

    picked = fs_native.pick_path(
        "folder", "Klasor",
        run=lambda cmd: SimpleNamespace(returncode=0, stdout="/Users/test/Docs/\n", stderr=""),
        platform="darwin",
    )
    assert picked == "/Users/test/Docs"

    cancelled = fs_native.pick_path(
        "image", "Gorsel",
        run=lambda cmd: SimpleNamespace(returncode=1, stdout="", stderr="User canceled. (-128)"),
        platform="darwin",
    )
    assert cancelled is None


# ----------------------------------------------------------------- 3. Overlay + Etsy Pack
def test_overlay_generator_and_etsy_export_pack(tmp_path):
    pdir = tmp_path / "cat_puzzle"
    ensure_layout(pdir)
    _png(pdir / KEYFRAME_DIR / "hero.png", size=(1024, 1280), color=(90, 140, 180))
    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "cat_puzzle", "model": "flux3_klein", "width": 1024, "height": 1280,
        "photos": [{"id": "hero", "prompt": "Natural sunlit wooden table product photography."}],
    }), encoding="utf-8")

    # 4 stil de uretilebilmeli ve aktif fotografa baglaninca teslim JPG aninda cikmali
    for st in ("size_bar", "corner_ribbon", "minimal_frame"):
        img = overlay_gen.render_overlay_image(512, 640, style=st, title="252 PCS", subtitle="10x14 in", ribbon="NEW", badges=["Matte"])
        assert img.mode == "RGBA" and img.size == (512, 640)

    ov = overlay_gen.create_project_overlay(
        pdir, "kapak", style="etsy_badge",
        title="252 Piece Jigsaw Puzzle", subtitle="10 x 14 in", ribbon="252 PCS",
        badges=["2mm Cardboard", "Gift Box"], attach_photo_id="hero",
    )
    assert (pdir / ov["path"]).is_file()
    assert ov["attached_to"] == "hero"
    assert ov["deliverable"] == "05_outputs/gorseller/hero.jpg"
    assert (pdir / ov["deliverable"]).is_file()

    # Video ekleyip Etsy teslim paketini cikar
    _make_mp4(pdir / RENDER_DIR / "s1.mp4", w=128, h=128, frames=16, fps=16)
    exp = etsy_export.export_etsy_pack(pdir, include_square=True, include_video=True, make_zip=True)
    assert exp["photo_count"] == 2  # 4:5 + 1:1 square cover
    assert exp["has_video"] is True
    assert exp["zip"] and (pdir / exp["zip"]).is_file()
    with zipfile.ZipFile(pdir / exp["zip"]) as zf:
        names = zf.namelist()
        assert any("cover_1x1.jpg" in n for n in names)
        assert any("video_cat_puzzle_etsy.mp4" in n for n in names)
        assert any("ETSY_CHECKLIST.txt" in n for n in names)


# ----------------------------------------------------------------- 4. Local Blender (0 CU)
def test_local_blender_puzzle_and_zero_cu_preview(tmp_path):
    pdir = tmp_path / "puz"
    ensure_layout(pdir)
    art = _png(pdir / "04_assets" / "designs" / "art.png", size=(256, 320))
    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "puz", "model": "flux3_klein", "width": 1024, "height": 1280,
    }), encoding="utf-8")

    seen_cmds = []

    def fake_puzzle_runner(cmd):
        seen_cmds.append(cmd)
        out_dir = Path(cmd[cmd.index("--out-dir") + 1])
        (out_dir / "s1_hero_first.blend").write_bytes(b"BLENDER-FAKE")
        return SimpleNamespace(returncode=0, stdout="OK", stderr="")

    res = local_blender.build_puzzle_scenes(
        pdir, "04_assets/designs/art.png", preset="252", only="s1_hero_first",
        blender_exe="/fake/blender", runner=fake_puzzle_runner,
    )
    assert res["scenes"] == ["04_assets/blender_scenes/s1_hero_first.blend"]
    assert res["registered_renders"] == ["s1_hero_first"]
    assert "--cols" in seen_cmds[0] and "8" in seen_cmds[0]

    def fake_preview_runner(cmd):
        out_pat = Path(cmd[cmd.index("-o") + 1])
        _png(out_pat.parent / "frame_0001.png", size=(512, 640))
        return SimpleNamespace(returncode=0, stdout="STUDIO_SETUP_OK", stderr="")

    prev = local_blender.preview_render_local(
        pdir, "s1_hero_first", samples=16, max_dim=640,
        blender_exe="/fake/blender", runner=fake_preview_runner,
    )
    assert (pdir / prev["path"]).is_file()
    assert prev["width"] == 512 and prev["height"] == 640 and prev["samples"] == 16


# ----------------------------------------------------------------- 5. Multi-project Colab Media (1 T4 session!)
class FakeMultiMediaDriver:
    def __init__(self, vm_root: Path):
        self.vm = vm_root
        self.vm.mkdir(parents=True, exist_ok=True)
        self.opened = 0
        self.stopped = 0

    def usage(self):
        return SimpleNamespace(balance=100.0, rate_per_hour=1.2, active=0)

    def new(self, name, gpu="T4", high_mem=False):
        self.opened += 1
        return SessionStatus(name, "ep", gpu, "Standard", False, "raw")

    def status(self, name):
        return SessionStatus(name, "ep", "T4", "Standard", False, "raw")

    def stop(self, name):
        self.stopped += 1
        return True

    def upload(self, name, local, remote):
        dst = self.vm / remote
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(Path(local).read_bytes())

    def exec_file(self, name, script, on_line=None, env=None):
        root = self.vm / "content" / "studio_media"
        root.mkdir(parents=True, exist_ok=True)
        tgz = self.vm / "content" / "studio_media.tgz"
        with tarfile.open(tgz) as t:
            t.extractall(root, filter="data")
        rc = media_worker.main(str(root))
        assert rc == 0
        return SimpleNamespace(running=False, kill=lambda: None)

    def read_json(self, name, remote):
        p = self.vm / remote
        return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None

    def download(self, name, remote, local, timeout=600, retries=0):
        src = self.vm / remote
        if not src.is_file():
            return False
        Path(local).parent.mkdir(parents=True, exist_ok=True)
        Path(local).write_bytes(src.read_bytes())
        return True


def test_colab_media_multi_project_single_t4_session(tmp_path):
    dirs = []
    for pname in ("urun_a", "urun_b"):
        pdir = tmp_path / pname
        ensure_layout(pdir)
        _png(pdir / KEYFRAME_DIR / "b.png", size=(128, 128), color=(200, 60, 60))
        _png(pdir / KEYFRAME_DIR / "m.png", size=(128, 128), color=(255, 255, 255))
        _make_mp4(pdir / RENDER_DIR / "s1.mp4", w=128, h=128, frames=6, fps=16)
        (pdir / PROJECT_FILE).write_text(json.dumps({
            "project": pname, "model": "wan22", "width": 128, "height": 128,
            "auto_qc": True,
            "edit": {"enabled": True, "aspects": ["source"], "transition": "cut"},
            "shots": [{"id": "s1", "mode": "i2v", "first": "04_assets/keyframes/b.png", "length": 17, "prompt": "Tabletop shot."}],
        }), encoding="utf-8")
        dirs.append(pdir)

    drv = FakeMultiMediaDriver(tmp_path / "vm")
    res = colab_media.run_colab_media_batch_projects(dirs, driver=drv, poll_s=0.01, say=lambda _: None)
    assert drv.opened == 1 and drv.stopped == 1
    assert res["task"] == "multi_batch"
    for pdir in dirs:
        assert (pdir / RENDER_DIR / "s1.qc.json").is_file()
        assert list((pdir / "05_outputs" / "final").glob("*.mp4"))


# ----------------------------------------------------------------- 6. Active Session Resume + Settings
def test_active_session_resume_and_photo_draft_gpu(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "studio_home"))
    cfg = settings_mod.update({"photo_draft_gpu": "T4"})
    assert cfg["photo_draft_gpu"] == "T4"

    pdir = tmp_path / "demo"
    ensure_layout(pdir)
    payload = b"FAKE-MP4-BYTES"
    sha = hashlib.sha256(payload).hexdigest()

    orchestrator._save_active_session({
        "session": "sess_crash_1",
        "run_id": "run_abc",
        "gpu": "A100",
        "model": "ltx25",
        "profile": "distilled-int8",
        "projects": ["demo"],
        "started_at": 1.0,
        "vm_map": {
            "s1": {
                "project_dir": str(pdir),
                "project_name": "demo",
                "id": "s1",
                "out_dir": RENDER_DIR,
                "digest": "dig123",
                "profile": "distilled-int8",
                "model": "ltx25",
            }
        },
    })
    assert orchestrator.get_active_session()["session"] == "sess_crash_1"

    class ResumeDriver:
        def __init__(self):
            self.stopped = False
        def status(self, name):
            return SessionStatus(name, "ep", "A100", "High-RAM", False, "raw")
        def read_json(self, name, remote):
            return {
                "phase": "done", "message": "ok", "gpu": {"name": "A100"},
                "jobs": [{"id": "s1", "state": "done", "seconds": 42,
                          "output": {"name": "s1.mp4", "bytes": len(payload), "sha256": sha}}],
            }
        def download(self, name, remote, local, timeout=600, retries=0):
            Path(local).write_bytes(payload)
            return True
        def stop(self, name):
            self.stopped = True
            return True

    drv = ResumeDriver()
    res = orchestrator.resume_active_session(driver=drv, poll_s=0.01, say=lambda _: None)
    assert res["done"] == ["demo:s1"]
    assert drv.stopped is True
    assert (pdir / RENDER_DIR / "s1.mp4").read_bytes() == payload
    assert orchestrator.get_active_session() is None


# ----------------------------------------------------------------- 7. MCP Faz 1-4 Parity
def test_mcp_faz14_tools_and_safety_invariant(tmp_path):
    tools = mcp_server.Tools(Workspace(tmp_path), library_dir=tmp_path / "_lib")
    listed = mcp_server.handle(tools, {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]
    names = [t["name"] for t in listed]
    # Kredi koruma kurali: hicbir MCP arac adinda generate/start/run olmaz
    assert not any(k in n for n in names for k in ("generate", "start", "run"))
    for needed in (
        "list_library", "create_library_asset", "add_library_ref",
        "scene_builder_meta", "preview_scene", "apply_scene",
        "set_video_render_pack", "configure_pipeline",
        "list_history", "restore_history",
        "build_puzzle_scene", "preview_render_local",
        "create_overlay", "export_etsy_pack",
    ):
        assert needed in names

    # Kutuphane -> Scene Builder -> Video Render Pack -> Pipeline -> Overlay akisi
    ok, asset = mcp_server.call_tool(tools, "create_library_asset", {"category": "products", "name": "Cat Puzzle"})
    assert ok and asset["id"].startswith("prd_")
    src_img = _png(tmp_path / "src_cat.png", size=(256, 320))
    ok, asset2 = mcp_server.call_tool(tools, "add_library_ref", {"asset_id": asset["id"], "source_path": str(src_img), "slot": "artwork"})
    assert ok and len(asset2["references"]) == 1

    ok, _ = mcp_server.call_tool(tools, "create_project", {"project": "cat_promo", "model": "ltx25", "width": 768, "height": 960})
    assert ok
    ok, applied = mcp_server.call_tool(tools, "apply_scene", {
        "project": "cat_promo",
        "spec": {
            "id": "hero", "name": "Hero", "pipeline_mode": "multi_engine", "target_model": "ltx25",
            "main_product": {"asset_id": asset["id"]},
            "action_prompt": "Warm sunlit morning push-in over the finished tabletop puzzle.",
        },
    })
    assert ok and applied["photo_id"] and applied["shot_id"]

    # 4-pass render pack + configure_pipeline
    (tmp_path / "cat_promo" / SCENE_DIR / "hero.blend").write_bytes(b"BLENDER")
    ok, pack = mcp_server.call_tool(tools, "set_video_render_pack", {
        "project": "cat_promo", "scene": "hero", "protect": ["URUN"], "camera_preset": "dolly_in",
    })
    assert ok and len(pack["added"]) == 4

    ok, cfg = mcp_server.call_tool(tools, "configure_pipeline", {
        "project": "cat_promo", "auto_qc": True,
        "post": {"color_grade": "warm_etsy", "deflicker": True},
        "edit": {"enabled": True, "aspects": ["4:5", "9:16"]},
    })
    assert ok and cfg["auto_qc"] is True and cfg["edit"]["aspects"] == ["4:5", "9:16"]

    ok, ov = mcp_server.call_tool(tools, "create_overlay", {
        "project": "cat_promo", "overlay_id": "badge1", "title": "252 Pieces", "ribbon": "252 PCS",
    })
    assert ok and (tmp_path / "cat_promo" / ov["path"]).is_file()
