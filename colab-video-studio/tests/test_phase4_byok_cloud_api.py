"""Faz 4 testleri: BYOK Frontier API Köprüsü (fal.ai Kling 4.0, Google Veo 3.1 & Nano Banana Pro, OpenAI Sora 2) & Hibrit Zaman Çizelgesi."""
from __future__ import annotations

import base64
import io
import json
import threading
import time
import urllib.request
from pathlib import Path

import pytest
from PIL import Image

from studio import accounts, cloud_api, history, mcp_server, orchestrator
from studio.bundle import make_plan
from studio.project import KEYFRAME_DIR, PROJECT_FILE, RENDER_DIR, ensure_layout, load_project
from studio.server import App, Workspace, make_server


class MemoryKeyring:
    def __init__(self):
        self.data: dict[tuple[str, str], str] = {}

    def get_password(self, service: str, user: str):
        return self.data.get((service, user))

    def set_password(self, service: str, user: str, val: str):
        self.data[(service, user)] = val

    def delete_password(self, service: str, user: str):
        self.data.pop((service, user), None)


def _png_bytes(color=(220, 140, 80), size=(64, 64)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def _make_hybrid_project(ws_root: Path, name: str = "hybrid1") -> Path:
    pdir = ws_root / name
    ensure_layout(pdir)
    (pdir / KEYFRAME_DIR / "hero.png").write_bytes(_png_bytes((190, 150, 110), (128, 160)))
    raw = {
        "project": name,
        "model": "ltx25",
        "width": 768,
        "height": 960,
        "photos": [
            {
                "id": "p1",
                "name": "Hero Konsept",
                "layout": f"{KEYFRAME_DIR}/hero.png",
                "refs": [],
                "prompt": "Sunlit Scandinavian tabletop editorial product photograph of walnut centerpiece.",
            }
        ],
        "shots": [
            {
                "id": "s1",
                "name": "Kling Kahraman Plan",
                "mode": "i2v",
                "length": 121,
                "first": f"{KEYFRAME_DIR}/hero.png",
                "prompt": "Human hands gently lifting handcrafted wooden lid, soft morning light.",
            },
            {
                "id": "s2",
                "name": "Veo Sesli Plan",
                "mode": "i2v",
                "length": 121,
                "first": f"{KEYFRAME_DIR}/hero.png",
                "prompt": "Smooth slow dolly across walnut wood texture with gentle warm acoustic ambience.",
            },
            {
                "id": "s3",
                "name": "Sora Fizik Plan",
                "mode": "i2v",
                "length": 121,
                "first": f"{KEYFRAME_DIR}/hero.png",
                "prompt": "Golden sunlight sliding across minimalist dining table.",
            },
        ],
    }
    (pdir / PROJECT_FILE).write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    return pdir


# ── 1) Keychain Kasası, Maskeleme & Allowlist ────────────────────────────────

def test_cloud_vault_security_and_keychain(monkeypatch):
    for var in ("FAL_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(var, raising=False)

    calls: list[tuple[str, str]] = []

    def fake_http(method, url, *, headers=None, json_body=None, timeout=60.0):
        calls.append((method, url))
        if "bad-token" in json.dumps(headers or {}):
            return 401, b'{"error":{"message":"invalid key"}}', {}
        return 200, b'{"ok":true}', {}

    kr = MemoryKeyring()
    vault = cloud_api.CloudVault(store=kr, http_fn=fake_http)

    # Kisa anahtar veya 401 reddedilir
    with pytest.raises(accounts.AccountError):
        vault.connect("fal", "short")
    with pytest.raises(accounts.AccountError):
        vault.connect("openai", "sk-bad-token-123456789012345")

    secret = "fal_super_secret_key_99887766"
    st = vault.connect("fal", secret, verify=True)
    assert st["connected"] is True and st["source"] == "keychain"
    assert st["hint"] == "fal_…7766"

    # Tam anahtar katalog ciktisina ASLA sizmaz
    cat = vault.catalog()
    assert secret not in json.dumps(cat)
    assert len(cat["video_models"]) == 8
    assert len(cat["photo_models"]) == 4
    assert any(m["id"] == "fal_kling_v4" and m["ready"] is True for m in cat["video_models"])
    assert any(m["id"] == "gemini_veo_3_1" and m["ready"] is False for m in cat["video_models"])

    # Silme
    vault.disconnect("fal")
    assert vault.provider_status("fal")["connected"] is False

    # Ortam degiskeni yedegi
    monkeypatch.setenv("FAL_KEY", "fal_env_fallback_12345678")
    st_env = vault.provider_status("fal")
    assert st_env["connected"] is True and st_env["source"] == "env"


# ── 2) Üç Sağlayıcı Protokolü + Hibrit Tutarlılık Koruması ───────────────────

def test_cloud_drivers_fal_gemini_openai_and_hybrid_freshness(tmp_path):
    pdir = _make_hybrid_project(tmp_path)
    kr = MemoryKeyring()
    seen: list[tuple[str, str, dict | None]] = []
    poll_counts = {"fal": 0, "veo": 0, "sora": 0}
    fake_mp4 = b"\x00\x00\x00\x18ftypmp42FAKE_BYOK_VIDEO_BYTES"
    fake_png = _png_bytes((40, 200, 120), (128, 128))
    fake_png_b64 = base64.b64encode(fake_png).decode("ascii")

    def fake_http(method, url, *, headers=None, json_body=None, timeout=60.0):
        seen.append((method, url, json_body))
        # fal.ai Queue (Kling 4.0)
        if url.startswith("https://queue.fal.run/fal-ai/kling/v4/image-to-video"):
            assert headers and headers.get("Authorization", "").startswith("Key ")
            assert json_body and str(json_body.get("image_url", "")).startswith("data:image/jpeg;base64,")
            return 200, json.dumps({
                "request_id": "req_kling_1",
                "status_url": "https://queue.fal.run/status/req_kling_1",
                "response_url": "https://queue.fal.run/resp/req_kling_1",
                "cancel_url": "https://queue.fal.run/cancel/req_kling_1",
            }).encode(), {}
        if url == "https://queue.fal.run/status/req_kling_1":
            poll_counts["fal"] += 1
            st_s = "IN_QUEUE" if poll_counts["fal"] == 1 else "COMPLETED"
            return 200, json.dumps({"status": st_s, "queue_position": 1}).encode(), {}
        if url == "https://queue.fal.run/resp/req_kling_1":
            return 200, json.dumps({"video": {"url": "https://cdn.fal.media/out_kling.mp4"}}).encode(), {}
        if url == "https://cdn.fal.media/out_kling.mp4":
            return 200, fake_mp4, {}

        # Google Gemini Veo 3.1
        if "veo-3.1-generate-preview:predictLongRunning" in url:
            assert headers and headers.get("x-goog-api-key")
            assert json_body and "instances" in json_body and "parameters" in json_body
            return 200, json.dumps({"name": "operations/veo_op_99"}).encode(), {}
        if url.endswith("/v1beta/operations/veo_op_99"):
            poll_counts["veo"] += 1
            if poll_counts["veo"] == 1:
                return 200, json.dumps({"done": False}).encode(), {}
            return 200, json.dumps({
                "done": True,
                "response": {"generatedSamples": [{"video": {"uri": "https://generativelanguage.googleapis.com/v1beta/files/veo_out"}}]},
            }).encode(), {}
        if url.endswith("/files/veo_out"):
            return 200, fake_mp4, {}

        # Google Nano Banana Pro (Gemini 3 Pro Image)
        if "gemini-3-pro-image-preview:generateContent" in url:
            assert json_body and json_body["generationConfig"]["responseModalities"] == ["TEXT", "IMAGE"]
            return 200, json.dumps({
                "candidates": [{
                    "content": {
                        "parts": [
                            {"text": "Done"},
                            {"inlineData": {"mimeType": "image/png", "data": fake_png_b64}},
                        ]
                    }
                }]
            }).encode(), {}

        # OpenAI Sora 2
        if url == "https://api.openai.com/v1/videos":
            assert headers and headers.get("Authorization", "").startswith("Bearer ")
            assert json_body and json_body["model"] == "sora-2"
            return 200, json.dumps({"id": "video_sora_42", "status": "queued"}).encode(), {}
        if url == "https://api.openai.com/v1/videos/video_sora_42":
            poll_counts["sora"] += 1
            st_s = "in_progress" if poll_counts["sora"] == 1 else "completed"
            return 200, json.dumps({"id": "video_sora_42", "status": st_s, "progress": 100}).encode(), {}
        if url == "https://api.openai.com/v1/videos/video_sora_42/content":
            return 200, fake_mp4, {}

        return 404, b"{}", {}

    vault = cloud_api.CloudVault(store=kr, http_fn=fake_http)
    vault.connect("fal", "fal_test_key_1234567890", verify=False)
    vault.connect("gemini", "AIzaSyTestGeminiKey1234567890", verify=False)
    vault.connect("openai", "sk-proj-test-openai-key-1234567890", verify=False)

    # 1) Kling 4.0 (fal.ai) -> s1
    r1 = cloud_api.run_cloud_job(pdir, {"kind": "video", "only": ["s1"], "engine": "fal_kling_v4"}, vault=vault, poll_s=0.0)
    assert r1["done"] == ["s1"] and r1["failed"] == [] and r1["cu_spent"] == 0.0 and r1["est_usd_spent"] == 0.45
    assert (pdir / RENDER_DIR / "s1.mp4").read_bytes() == fake_mp4
    assert len(history.list_shot_history(pdir, "s1")) == 1

    # Hibrit koruma: Colab plani hazirlandiginda BYOK ile uretilmis s1 ATLANMALI, s2/s3 sirada kalmali!
    proj = load_project(pdir)
    pending_ids = [j.id for j in orchestrator.pending_jobs(pdir, make_plan(pdir, proj))]
    assert "s1" not in pending_ids and "s2" in pending_ids and "s3" in pending_ids

    # 2) Google Veo 3.1 -> s2
    r2 = cloud_api.run_cloud_job(pdir, {"kind": "video", "only": ["s2"], "engine": "gemini_veo_3_1"}, vault=vault, poll_s=0.0)
    assert r2["done"] == ["s2"] and (pdir / RENDER_DIR / "s2.mp4").read_bytes() == fake_mp4

    # 3) OpenAI Sora 2 -> s3
    r3 = cloud_api.run_cloud_job(pdir, {"kind": "video", "only": ["s3"], "engine": "openai_sora_2"}, vault=vault, poll_s=0.0)
    assert r3["done"] == ["s3"] and (pdir / RENDER_DIR / "s3.mp4").read_bytes() == fake_mp4

    # 4) Nano Banana Pro (Gemini 3 Pro Image) -> p1
    r4 = cloud_api.run_cloud_job(pdir, {"kind": "photo", "only": ["p1"], "engine": "gemini_nano_banana_pro"}, vault=vault, poll_s=0.0)
    assert r4["done"] == ["p1"] and (pdir / KEYFRAME_DIR / "p1.png").is_file()
    assert len(history.list_photo_history(pdir, "p1")) == 1


# ── 3) Canlı HTTP Loopback + JobManager + 51 MCP Aracı ───────────────────────

def test_phase4_http_endpoints_and_51_mcp_tools(tmp_path):
    pdir = _make_hybrid_project(tmp_path, name="http4")
    kr = MemoryKeyring()
    fake_mp4 = b"\x00\x00\x00\x18ftypmp42LIVE_JOB_OK"

    def fake_http(method, url, *, headers=None, json_body=None, timeout=60.0):
        if "api.fal.ai/v1/models" in url:
            return 200, b"{}", {}
        if "queue.fal.run/fal-ai/kling/v4" in url:
            return 200, json.dumps({"video": {"url": "https://cdn.fal.media/direct.mp4"}}).encode(), {}
        if url == "https://cdn.fal.media/direct.mp4":
            return 200, fake_mp4, {}
        return 200, b"{}", {}

    vault = cloud_api.CloudVault(store=kr, http_fn=fake_http)
    app = App(tmp_path, cloud=vault)
    srv = make_server(app, port=0)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()

    def req(method: str, path: str, body=None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        r = urllib.request.Request(
            f"http://127.0.0.1:{port}{path}",
            data=data,
            method=method,
            headers={"X-Studio-Token": app.token, "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(r, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    try:
        st, cat = req("GET", "/api/cloud/catalog")
        assert st == 200 and len(cat["providers"]) == 3

        st, conn = req("POST", "/api/cloud/providers/fal/connect", {"api_key": "fal_live_secret_1234567890", "verify": True})
        assert st == 200 and conn["provider"]["connected"] is True
        assert "fal_live_secret_1234567890" not in json.dumps(conn)

        st, asg = req("POST", "/api/projects/http4/cloud/assign", {"kind": "video", "target_id": "s1", "engine": "fal_kling_v4"})
        assert st == 200 and asg["assigned"]["cloud_engine"] == "fal_kling_v4"

        st, est = req("POST", "/api/projects/http4/cloud/estimate", {"kind": "video", "only": ["s1"]})
        assert st == 200 and est["estimate"]["ready"] is True and est["estimate"]["est_usd_total"] == 0.45

        # Gercek JobManager uzerinden Bulut API isi baslatip tamamlanmasini dogrula
        st, job = req("POST", "/api/projects/http4/cloud", {"kind": "video", "only": ["s1"], "engine": "fal_kling_v4"})
        assert st == 200 and job["kind"] == "cloud"
        deadline = time.time() + 10.0
        while time.time() < deadline:
            _, cur = req("GET", f"/api/jobs/{job['id']}")
            if cur["state"] in ("done", "error", "cancelled"):
                break
            time.sleep(0.05)
        assert cur["state"] == "done" and cur["result"]["done"] == ["s1"]
        assert (pdir / RENDER_DIR / "s1.mp4").read_bytes() == fake_mp4

        st, clr = req("POST", "/api/cloud/providers/fal/clear", {})
        assert st == 200 and clr["provider"]["connected"] is False
    finally:
        srv.shutdown()
        srv.server_close()

    # 51+ MCP araci + kredi guvenligi + assign_cloud_engine canli cagri
    names = [t["name"] for t in mcp_server.TOOLS]
    assert len(names) >= 51
    assert not any(k in n for n in names for k in ("generate", "run", "start", "batch"))

    tools = mcp_server.Tools(Workspace(tmp_path))
    ok, lst = mcp_server.call_tool(tools, "list_cloud_engines", {})
    assert ok and len(lst["video_models"]) == 8 and len(lst["photo_models"]) == 4

    ok, a_res = mcp_server.call_tool(tools, "assign_cloud_engine", {
        "project": "http4", "kind": "photo", "target_id": "p1", "engine": "gemini_nano_banana_pro",
    })
    assert ok and a_res["cloud_engine"] == "gemini_nano_banana_pro"
    assert load_project(pdir).photos[0].cloud_engine == "gemini_nano_banana_pro"
