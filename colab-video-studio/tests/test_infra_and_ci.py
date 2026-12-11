"""Step 5 altyapi testleri: yaris-durumsuz OOM kurtarma (/system_stats + free_and_wait), VM SHA-256 is onbellegi,
minimax_h3 kullanilmayan dugum temizligi, Post-VFX reklam ritmi (0.6s/0.8s hold + %108 push-in),
9:16 guvenli alan kontrolu ve 0-GPU CI dogrulayici (`tools/comfy_validate.py`)."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from studio import video_post
from studio.adapters import minimax_h3
from studio.remote import worker
from studio.remote.comfy import Comfy, is_oom_error
from studio.remote.statusfile import Status


class _OomThenOkComfy:
    """Ilk denemede CUDA OOM donen, /free sonrasi /system_stats VRAM bosalinca 2. denemede basaran sahte ComfyUI."""

    def __init__(self, comfy_dir: Path):
        self.comfy_dir = comfy_dir
        self.prompts: list[dict] = []
        self.freed = 0
        self.vram_free_ratio = 0.12
        self.stats_polls = 0
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _send(self, code, obj):
                body = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                data = json.loads(self.rfile.read(n) or b"{}")
                if self.path == "/prompt":
                    outer.prompts.append(data["prompt"])
                    pid = f"p{len(outer.prompts)}"
                    return self._send(200, {"prompt_id": pid, "node_errors": {}})
                if self.path == "/free":
                    outer.freed += 1
                    return self._send(200, {})
                return self._send(200, {})

            def do_GET(self):
                if self.path == "/system_stats":
                    outer.stats_polls += 1
                    # /free atildiktan sonraki 2. yoklamada VRAM > %50 bosalsin
                    if outer.freed >= 1 and outer.stats_polls >= 3:
                        outer.vram_free_ratio = 0.85
                    total = 40_000_000_000
                    return self._send(200, {"devices": [{"vram_total": total, "vram_free": int(total * outer.vram_free_ratio)}]})
                if self.path.startswith("/history/"):
                    pid = self.path.rsplit("/", 1)[1]
                    idx = int(pid[1:]) - 1
                    g = outer.prompts[idx]
                    # Ilk prompt OOM versin, /free sonrasi 2. prompt basarsin!
                    if idx == 0 and g.get("_oom_once"):
                        return self._send(200, {pid: {"status": {"status_str": "error", "completed": False, "messages": [
                            ["execution_error", {"exception_type": "OutOfMemoryError", "exception_message": "CUDA out of memory",
                                                 "node_id": "8", "node_type": "KSampler"}]]}, "outputs": {}}})
                    prefix = g["20"]["inputs"]["filename_prefix"]
                    out = outer.comfy_dir / "output"
                    out.mkdir(parents=True, exist_ok=True)
                    (out / f"{prefix}_00001_.png").write_bytes(b"PNG-" + prefix.encode())
                    return self._send(200, {pid: {"status": {"status_str": "success", "completed": True},
                                                  "outputs": {"20": {"images": [
                                                      {"filename": f"{prefix}_00001_.png", "subfolder": "", "type": "output"}]}}}})
                return self._send(404, {})

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.server = f"127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()


def test_race_free_oom_recovery_and_vm_sha256_cache(tmp_path, monkeypatch):
    monkeypatch.setattr("time.sleep", lambda s: None)
    assert is_oom_error("torch.OutOfMemoryError: CUDA out of memory") is True
    assert is_oom_error("HTTP 400 bad graph") is False

    fake = _OomThenOkComfy(tmp_path / "ComfyUI")
    try:
        root = tmp_path / "studio"
        root.mkdir()
        comfy = Comfy(fake.server, comfy_dir=str(fake.comfy_dir))
        real_graph = {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "u.safetensors"}},
            "20": {"class_type": "SaveImage", "inputs": {"images": ["1", 0], "filename_prefix": "a"}},
            "_oom_once": True,
        }
        same_semantic_graph = {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "u.safetensors"}},
            "20": {"class_type": "SaveImage", "inputs": {"images": ["1", 0], "filename_prefix": "b_copy"}},
            "_oom_once": True,
        }
        cfg = {
            "comfy": {"port": 8188},
            "limits": {"job_timeout_s": 30, "stall_s": 30},
            "jobs": [
                {"id": "a", "graph": real_graph},
                {"id": "b_copy", "graph": same_semantic_graph},
            ],
        }
        st = Status(str(root))
        failed = worker.run_jobs(str(root), cfg, st, comfy=comfy)
        assert failed == []
        # 1) Job 'a' ilk denemede OOM yedi -> /free + /system_stats bekledi -> 2. denemede basardi!
        assert fake.freed >= 1 and fake.stats_polls >= 3
        # 2) Job 'b_copy' ayni icerik hash'ine sahip -> 0 GPU cagirisiyla onbellekten dondu!
        assert len(fake.prompts) == 2
        assert (root / "out" / "b_copy.png").read_bytes() == b"PNG-a"
        by = {j["id"]: j for j in json.loads((root / "status.json").read_text(encoding="utf-8"))["jobs"]}
        assert by["b_copy"].get("cache_hit") is True
    finally:
        fake.close()


def test_minimax_h3_has_no_unused_custom_nodes():
    assert minimax_h3.MANIFEST["install"]["custom_nodes"] == []


def test_library_products_has_protect_mask_slot():
    from studio.library import CATEGORY_META

    slot_ids = [s["id"] for s in CATEGORY_META["products"]["slots"]]
    assert "protect_mask" in slot_ids


def test_vertical_safe_zone_and_ad_rhythm(tmp_path):
    # 9:16 (1080x1920): ust %14 = 269, alt %35 -> 1248, yanlar %6 = 65..1015
    ok_res = video_post.check_vertical_safe_zone(1080, 1920, [[300, 100, 1100, 980]])
    assert ok_res["ok"] is True and ok_res["violations"] == []

    bad_res = video_post.check_vertical_safe_zone(1080, 1920, [[100, 20, 1700, 1060]])
    assert bad_res["ok"] is False
    assert set(bad_res["violations"][0]["reasons"]) == {"top_margin", "bottom_ui_zone", "left_margin", "right_margin"}

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("ffmpeg yok")
    src = tmp_path / "clip.mp4"
    subprocess.run(
        [ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=duration=1.0:size=160x120:rate=24",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", str(src)],
        check=True, timeout=30,
    )
    out = tmp_path / "rhythm.mp4"
    res = video_post.apply_ad_rhythm(src, out, start_hold_s=0.6, end_hold_s=0.8, push_in_scale=1.08)
    assert out.is_file()
    assert res["width"] == 160 and res["height"] == 120
    assert res["duration"] >= 2.2  # 1.0s + 0.6s + 0.8s = ~2.4s


def test_offline_0gpu_comfy_validate_cli():
    tool = Path(__file__).resolve().parents[1] / "tools" / "comfy_validate.py"
    cp = subprocess.run([sys.executable, str(tool), "--json"], capture_output=True, text=True, timeout=30)
    assert cp.returncode == 0, cp.stdout + cp.stderr
    rep = json.loads(cp.stdout)
    assert rep["ok"] is True
    assert rep["manifests_checked"] == 10
    assert rep["graphs_checked"] >= 24
    assert rep["errors"] == []
