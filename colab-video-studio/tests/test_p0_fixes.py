"""P0 backend crash and cross-platform portability regression tests."""
from __future__ import annotations

import io
import json
from pathlib import Path

from PIL import Image

from studio import click_to_ad, cloud_api, soul_id, system_audit
from studio.adapters import infinitetalk, ltx25, qwen_edit, wan22
from studio.ai import context as ai_context
from studio.ai import providers as ai_providers
from studio.library import AssetLibrary


class _FakeKeyring:
    def __init__(self, data: dict[tuple[str, str], str]):
        self.data = dict(data)

    def get_password(self, service: str, account: str):
        return self.data.get((service, account))

    def set_password(self, service: str, account: str, value: str):
        self.data[(service, account)] = value

    def delete_password(self, service: str, account: str):
        self.data.pop((service, account), None)


def test_infinitetalk_manifest_has_kjnodes_and_matching_lora_dest():
    m = infinitetalk.MANIFEST
    nodes = m["install"]["custom_nodes"]
    assert any("ComfyUI-KJNodes" in str(n) for n in nodes)
    prof = m["profiles"][m["default_profile"]["40"]]
    lora_w = prof["weights"]["lora"]
    lora_dests = [f["dest"] for f in prof.get("lora_files", [])]
    assert f"loras/{lora_w}" in lora_dests


def test_qwen_edit_no_16gb_profile_and_multi_mask_composite():
    m = qwen_edit.MANIFEST
    assert "16" not in m["default_profile"]
    prof = m["profiles"][m["default_profile"]["24"]]
    g = qwen_edit.graph.build_graph(
        prompt="test edit",
        weights=prof["weights"],
        images=["base.png"],
        width=1024,
        height=1024,
        area=["mask1.png", "mask2.png", "mask3.png"],
    )
    composites = [n for n in g.values() if n["class_type"] == "MaskComposite"]
    assert len(composites) == 2
    assert all(n["inputs"]["operation"] == "add" for n in composites)


def test_soul_id_base_models_and_mva_stripping(tmp_path: Path):
    assert soul_id._TARGET_BASE_MODEL["flux3_klein"] != "black-forest-labs/FLUX.1-dev"
    assert soul_id._TARGET_BASE_MODEL["flux2_dev"] == "black-forest-labs/FLUX.2-dev"
    assert soul_id._TARGET_BASE_MODEL["qwen_edit"] == "Comfy-Org/Qwen-Image-Edit"

    lib = AssetLibrary(tmp_path / "_lib")
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (120, 100, 90)).save(buf, format="PNG")
    raw_png = buf.getvalue()
    asset = lib.create_asset("characters", "Mira", description="Warm editorial model")
    lib.add_reference(asset["id"], "face.png", io.BytesIO(raw_png), len(raw_png), slot="front")

    ws = tmp_path / "ws"
    ws.mkdir()
    res_flux = soul_id.prepare_turnaround_sheet(lib, ws, asset["id"], model="flux3_klein", project_name="turn_flux")
    proj_flux = json.loads((ws / res_flux["project"] / "project.json").read_text(encoding="utf-8"))
    for ph in proj_flux["photos"]:
        assert "<mva>" not in ph["prompt"]
    turn_34 = next(v for v in soul_id.TURNAROUND_VIEWS["characters"] if v["id"] == "turn_34")
    assert turn_34["slot"] == "three_quarter"

    res_qwen = soul_id.prepare_turnaround_sheet(lib, ws, asset["id"], model="qwen_edit", project_name="turn_qwen")
    proj_qwen = json.loads((ws / res_qwen["project"] / "project.json").read_text(encoding="utf-8"))
    assert any("<mva>" in ph["prompt"] for ph in proj_qwen["photos"])


def test_camera_lora_unbacked_keys_are_skipped_safely():
    ltx_prof = ltx25.MANIFEST["default_profile"]["40"]
    wan_prof = wan22.MANIFEST["default_profile"]["40"]
    assert ltx25._resolve_camera_lora(ltx_prof, "nonexistent_camera_motion") == (None, None)
    assert wan22._resolve_camera_lora(wan_prof, "nonexistent_camera_motion") == (None, None)


def test_ai_context_summarize_minimal_project(tmp_path: Path):
    pdir = tmp_path / "minimal_proj"
    pdir.mkdir()
    (pdir / "project.json").write_text(
        json.dumps({"project": "minimal_proj", "model": "flux3_klein", "width": 1024, "height": 1024, "shots": []}),
        encoding="utf-8",
    )
    summary = ai_context.summarize_project(tmp_path, "minimal_proj")
    assert "minimal_proj" in summary
    assert "flux3_klein" in summary


def test_shared_keychain_fallback(monkeypatch):
    svc = cloud_api.KEYRING_SERVICE
    fake = _FakeKeyring({
        (svc, "ai-key-gemini"): "AIza-shared-test-key-1234567890",
        (svc, "byok-openai"): "sk-shared-test-key-1234567890",
    })
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    vault = cloud_api.CloudVault(store=fake)
    k, src_cloud = vault.get_key("gemini")
    assert k == "AIza-shared-test-key-1234567890"
    assert src_cloud == "keychain"

    ai_store = ai_providers.AIKeyStore(store=fake)
    key, src = ai_store.get("openai")
    assert key == "sk-shared-test-key-1234567890"
    assert src == "keychain"


def test_click_to_ad_binds_audio_when_use_av_enabled(tmp_path: Path, monkeypatch):
    pdir = tmp_path / "ad_av_test"
    (pdir / "04_assets" / "keyframes").mkdir(parents=True)
    (pdir / "04_assets" / "audio").mkdir(parents=True)
    prod = pdir / "04_assets" / "keyframes" / "product.png"
    Image.new("RGB", (896, 1120), (200, 180, 160)).save(prod)
    (pdir / "project.json").write_text(
        json.dumps({"project": "ad_av_test", "model": "ltx25", "width": 896, "height": 1120, "shots": []}),
        encoding="utf-8",
    )

    def _fake_synth(root, text, **kw):
        out = Path(root) / "04_assets" / "audio" / "ad_voiceover.wav"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80>\x00\x00\x00}\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00")
        return {"path": "04_assets/audio/ad_voiceover.wav", "duration_s": 4.0, "engine": "fake"}

    monkeypatch.setattr(click_to_ad.vo_mod, "synthesize_voiceover", _fake_synth)
    campaign = click_to_ad.preview_campaign(
        product_name="Test Puzzle",
        description="Museum-grade linen finish jigsaw puzzle",
        goal="ugc_avatar_30s",
        lang="en",
    )
    campaign["recommended_model"] = "ltx25"
    for b in campaign["shots"]:
        b["use_avatar"] = True
    click_to_ad.apply_campaign(
        pdir,
        campaign,
        product_image="04_assets/keyframes/product.png",
        avatar_image="04_assets/keyframes/product.png",
        synthesize_vo=True,
        create_overlay=False,
    )
    proj = json.loads((pdir / "project.json").read_text(encoding="utf-8"))
    assert proj["shots"]
    assert any(s.get("audio") for s in proj["shots"])


def test_system_audit_weights_dest_integrity():
    checks: list[dict] = []
    system_audit._audit_adapters(checks)
    failed = [c for c in checks if c["status"] != "ok"]
    assert failed == [], f"Adapter audit failures: {failed}"
