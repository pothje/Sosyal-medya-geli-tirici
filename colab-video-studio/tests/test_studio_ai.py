"""Gomulu Yapay Zeka Yonetmeni (Lumina Director AI) coklu saglayici, guvenlik ve REST testleri."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from studio import settings as settings_mod
from studio.ai import AIError, AIKeyStore, StudioAI, lint_prompt_text, validate_ollama_url
from studio.library import AssetLibrary
from studio.server import App


class _MemKeyring:
    def __init__(self):
        self.data: dict[tuple[str, str], str] = {}

    def get_password(self, service: str, account: str):
        return self.data.get((service, account))

    def set_password(self, service: str, account: str, secret: str):
        self.data[(service, account)] = secret

    def delete_password(self, service: str, account: str):
        self.data.pop((service, account), None)


def _setup_workspace(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, AssetLibrary]:
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / ".studio_home"))
    for env_k in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(env_k, raising=False)
    ws = tmp_path / "ws"
    ws.mkdir()
    lib = AssetLibrary(ws / "_library")
    lib.create_asset(
        category="environments",
        name="Villa Solhus 03 — Ana Salon",
        description="Yuksek tavanli Iskandinav salon",
        scope="global",
        visual_characteristics={
            "identity_anchor": "55m2 high-ceiling Nordic great room with limewash fireplace and travertine coffee table",
            "palette": ["#F1EAE0", "#D8C7AE", "#E5DCCD"],
            "extra": {"handle": "@villa_great_room"},
        },
    )
    lib.create_asset(
        category="characters",
        name="Clara",
        description="31 yasinda editoryal karakter",
        scope="global",
        visual_characteristics={
            "identity_anchor": "31-year-old European woman in oatmeal cashmere crewneck sweater",
            "extra": {"handle": "@clara"},
        },
    )
    return ws, lib


def test_keystore_and_ssrf_guards(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    _setup_workspace(tmp_path, monkeypatch)
    ks = AIKeyStore(store=_MemKeyring())
    assert ks.get("gemini") == (None, "none")
    with pytest.raises(AIError):
        ks.set("gemini", "short")
    res = ks.set("gemini", "AIzaSyTestKey1234567890")
    assert res["configured"] is True
    assert res["hint"] == "AIza••••7890"
    assert ks.get("gemini") == ("AIzaSyTestKey1234567890", "keychain")
    ks.delete("gemini")
    assert ks.get("gemini") == (None, "none")

    assert validate_ollama_url("http://127.0.0.1:11434/") == "http://127.0.0.1:11434"
    with pytest.raises(AIError):
        validate_ollama_url("http://169.254.169.254:11434")
    with pytest.raises(AIError):
        validate_ollama_url("https://evil.example.com")


def test_settings_dual_themes_and_ai_config(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    _setup_workspace(tmp_path, monkeypatch)
    s1 = settings_mod.update({"studio_theme": "atelier_darkroom", "ai": {"provider": "claude", "model": "claude-sonnet-4-20250514"}})
    assert s1["studio_theme"] == "atelier_darkroom"
    assert s1["ai"]["provider"] == "claude"
    s2 = settings_mod.update({"studio_theme": "apple_pro"})
    assert s2["studio_theme"] == "apple_pro"
    assert s2["ai"]["provider"] == "claude"  # kismi guncelleme korundu
    with pytest.raises(ValueError):
        settings_mod.update({"ai": {"provider": "unknown_llm"}})


def test_prompt_linter_catches_master_guide_violations():
    bad = "A stunning 8k photorealistic table with <ref_image_0> and <ref_image_0>, no text, no watermark."
    codes = {i["code"] for i in lint_prompt_text(bad, "photo")}
    assert {"buzzwords", "negative_phrasing", "duplicate_ref_tag"} <= codes
    clean = "Editorial 35mm f/2.8 full-frame photograph of a matte honey-oak table under diffused 5200K daylight, referencing <ref_image_0>."
    assert lint_prompt_text(clean, "photo") == []


def test_compile_schematic_deterministic_offline_and_ai_mode(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ws, lib = _setup_workspace(tmp_path, monkeypatch)
    ks = AIKeyStore(store=_MemKeyring())

    # 1) API anahtari olmadan tamamen yerel deterministik derleme
    ai_offline = StudioAI(ws, lambda: lib, key_store=ks)
    out = ai_offline.compile_schematic(
        room_handle="@villa_great_room",
        pins=[
            {"handle": "@clara", "x": 0.25, "y": 0.5, "note": "kanepede kahve iciyor"},
            {"handle": "@winter_cat_520", "x": 0.52, "y": 0.72, "note": "traverten sehpa ortasinda"},
        ],
        camera_lens="35mm f/2.8",
        lighting_kelvin=3500,
        video_cuts=3,
    )
    assert out["mode"] == "deterministic_fallback"
    assert "limewash fireplace" in out["photo_prompt"]
    assert "oatmeal cashmere" in out["photo_prompt"]
    assert len(out["video_cuts"]) == 3
    assert out["lint_warnings"] == []

    # 2) Gemini anahtari + sahte HTTP ile tam AI derleme
    ks.set("gemini", "AIzaSyMockGeminiKey12345")
    captured = {}

    def fake_http(url, *, method="POST", headers=None, payload=None, timeout=60.0):
        captured["url"] = url
        captured["payload"] = payload
        resp_json = {
            "photo_prompt": "Warm editorial 35mm photograph inside the high-ceiling Nordic great room with Clara relaxing left of the travertine table.",
            "schematic_spec": "Anchor 1 left-midground, Anchor 2 center-foreground",
            "video_cuts": [{"cut": "Cut 1", "motion": "Gentle dolly-in", "audio": "Soft crackling hearth tone"}],
        }
        return 200, {
            "candidates": [{"content": {"parts": [{"text": json.dumps(resp_json)}]}}],
            "usageMetadata": {"promptTokenCount": 120, "candidatesTokenCount": 80},
        }

    ai_live = StudioAI(ws, lambda: lib, key_store=ks, http_call=fake_http)
    out_ai = ai_live.compile_schematic(room_handle="@villa_great_room", pins=[{"handle": "@clara", "x": 0.25, "y": 0.5}], video_cuts=1)
    assert out_ai["mode"] == "ai"
    assert out_ai["provider"] == "gemini"
    assert "generativelanguage.googleapis.com" in captured["url"]
    assert out_ai["lint_warnings"] == []


def test_all_four_providers_and_multimodal_vision_qc(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ws, lib = _setup_workspace(tmp_path, monkeypatch)
    ks = AIKeyStore(store=_MemKeyring())
    ks.set("gemini", "AIzaSyMockGeminiKey12345")
    ks.set("claude", "sk-ant-MockClaudeKey12345")
    ks.set("openai", "sk-proj-MockOpenAIKey12345")

    # Kucuk gecerli PNG olustur (calisma alani icinde)
    img_path = ws / "take1.png"
    img_path.write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde")

    seen_urls: list[str] = []

    def fake_http(url, *, method="POST", headers=None, payload=None, timeout=60.0):
        seen_urls.append(url)
        if "anthropic.com" in url:
            body_txt = json.dumps({"refined_prompt": "Crisp 50mm Nordic daylight editorial photo.", "changes_summary": "50mm odak eklendi.", "used_handles": ["@clara"]})
            return 200, {"content": [{"type": "text", "text": body_txt}], "usage": {"input_tokens": 50, "output_tokens": 30}}
        if "openai.com" in url:
            return 200, {"choices": [{"message": {"content": "Harika sahne plani hazir."}}], "usage": {"prompt_tokens": 40, "completion_tokens": 20}}
        if "127.0.0.1:11434/api/chat" in url:
            return 200, {"message": {"content": "Yerel Ollama yaniti."}, "prompt_eval_count": 30, "eval_count": 15}
        # Gemini multimodal Vision QC
        assert "inline_data" in json.dumps(payload)
        qc_json = {
            "best_index": 0,
            "verdict": "Take 1 isik ve bilesim acisindan temiz.",
            "scores": [{"file": "take1.png", "overall": 9.1, "anatomy": 9.5, "lighting": 9.0, "product_fidelity": 9.0, "realism": 9.0, "issues": []}],
            "single_variable_fix_prompt": "Warm the window key light slightly to 4800K for gentler stone shadows.",
        }
        return 200, {"candidates": [{"content": {"parts": [{"text": json.dumps(qc_json)}]}}]}

    ai = StudioAI(ws, lambda: lib, key_store=ks, http_call=fake_http)

    r_claude = ai.refine_prompt(prompt="old", instruction="50mm yap", asset_handles=["@clara"], provider="claude")
    assert r_claude["provider"] == "claude"
    assert r_claude["lint_warnings"] == []

    r_openai = ai.chat(messages=[{"role": "user", "content": "Merhaba"}], provider="openai")
    assert r_openai["provider"] == "openai"

    r_ollama = ai.chat(messages=[{"role": "user", "content": "Yerel test"}], provider="ollama")
    assert r_ollama["provider"] == "ollama"

    r_qc = ai.vision_qc(image_paths=["take1.png"], target_prompt="Nordic table", provider="gemini")
    assert r_qc["best_index"] == 0
    assert r_qc["scores"][0]["overall"] == 9.1
    assert r_qc["fix_lint_warnings"] == []

    # Guvenlik testi: calisma alani disi dosya yolu reddedilmeli
    outside = tmp_path / "secret.png"
    outside.write_bytes(img_path.read_bytes())
    with pytest.raises(AIError) as exc:
        ai.vision_qc(image_paths=[str(outside)], provider="gemini")
    assert exc.value.status == 403


def test_server_ai_routes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ws, lib = _setup_workspace(tmp_path, monkeypatch)
    ks = AIKeyStore(store=_MemKeyring())
    ai = StudioAI(ws, lambda: lib, key_store=ks)
    app = App(ws, library_dir=lib.root, ai=ai)

    class _DummyReq:
        path = "/api/ai/status"

    st, data = app.route("GET", "/api/ai/status", None, _DummyReq())
    assert st == 200
    assert len(data["providers"]) == 4
    assert data["ready"] is False

    st, saved = app.route("POST", "/api/ai/keys/gemini", {"api_key": "AIzaSyRouteTestKey987654"}, _DummyReq())
    assert st == 200
    assert saved["configured"] is True

    st, cfg = app.route("PUT", "/api/ai/config", {"provider": "gemini", "model": "gemini-2.5-pro"}, _DummyReq())
    assert st == 200
    assert cfg["config"]["model"] == "gemini-2.5-pro"

    st, sch = app.route(
        "POST",
        "/api/ai/compile-schematic",
        {"room_handle": "@villa_great_room", "pins": [{"handle": "@clara", "x": 0.3, "y": 0.5}], "prefer_ai": False},
        _DummyReq(),
    )
    assert st == 200
    assert sch["mode"] == "deterministic_fallback"
