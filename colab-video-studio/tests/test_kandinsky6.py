"""Kandinsky 6.0 Pro / Lite + VSR 2.0 (MIT) adaptor, graf, bundle ve bootstrap testleri."""
from __future__ import annotations

import os
import subprocess
from pathlib import Path
from PIL import Image

from studio import bundle, catalog, estimate, lint, optimizer, system_audit
from studio.adapters import kandinsky6
from studio.project import Project, Shot
from studio.remote import bootstrap


def _validate_links(graph: dict) -> list[str]:
    return system_audit._validate_graph_links(graph)


def test_kandinsky6_registered_and_manifest_valid():
    assert "kandinsky6" in catalog.ADAPTERS
    ad = catalog.get_adapter("kandinsky6")
    assert ad is kandinsky6
    assert ad.MANIFEST["gated"] is False
    assert ad.MANIFEST["audio"] is True
    assert set(ad.MANIFEST["capabilities"]) == {"i2v", "t2v"}
    assert ad.snap_frames(120) == 121
    assert ad.snap_frames(121) == 121
    assert ad.snap_frames(16) == 17


def test_kandinsky6_t2v_i2v_hybrid_vsr2_and_beautifier():
    s_t2v = Shot(
        id="s01_hook",
        mode="t2v",
        preset="pro_distill",
        upscale_2k=True,
        audio_caption="Clear warm female voice, quiet living room acoustics.",
        prompt="Handheld iPhone close-up of a smiling woman holding a matte gift box, saying <S>Wait until you see this.<E>",
    )
    s_lite = Shot(
        id="s02_broll",
        mode="i2v",
        first="04_assets/keyframes/k1.png",
        preset="lite_distill",
        upscale_2k=False,
        prompt="Slow close-up orbit around a flat stained-glass puzzle on oak wood. <AUDCAP>Soft morning room air<ENDAUDCAP>",
    )
    proj = Project(
        project="k6_demo",
        model="kandinsky6",
        width=480,
        height=864,
        components=["pro_distill", "lite_models", "vsr2_fullhd"],
        shots=[s_t2v, s_lite],
    )
    assert kandinsky6.validate(proj) == []

    # 1. Pro Distill T2V + VSR 2.0 graph
    g1 = kandinsky6.build_job(proj, s_t2v, "pro-int8-40", {})
    assert _validate_links(g1) == []
    assert g1["1"]["inputs"]["unet_name"] == "k6_pro_distill_int8_convrot.safetensors"
    assert g1["4"]["inputs"]["scaling_factor"] == 0.417
    assert g1["4"]["inputs"]["bigvgan_dir"] == "bigvgan_vocoder"
    assert g1["12"]["inputs"]["steps"] == 10
    assert g1["12"]["inputs"]["cfg"] == 1.0
    assert "11" not in g1  # T2V has no I2VA node
    assert "17" in g1 and g1["17"]["class_type"] == "Kandinsky6VSRUpscale"
    assert g1["18"]["inputs"]["images"] == ["17", 0]
    assert g1["18"]["inputs"]["audio"] == ["17", 2]

    # 2. Lite Distill I2V without VSR (per-shot upscale_2k=False overrides project vsr2_fullhd)
    g2 = kandinsky6.build_job(proj, s_lite, "pro-int8-40", {"first": "k1.png"})
    assert _validate_links(g2) == []
    assert g2["1"]["inputs"]["unet_name"] == "k6_lite_distill_int8_convrot.safetensors"
    assert g2["8"]["class_type"] == "LoadImage"
    assert g2["11"]["class_type"] == "Kandinsky6ImageToVideoAudio"
    assert g2["13"]["class_type"] == "Kandinsky6RemoveReferenceLatent"
    assert "17" not in g2  # VSR disabled on this shot
    assert g2["5"]["inputs"]["audio_caption"] == "Soft morning room air"
    assert "<AUDCAP>" not in g2["5"]["inputs"]["video_caption"]

    # 3. files_for downloads ONLY used presets + VSR2 (not pro_full, not lite_full, not beautifier)
    files_both = kandinsky6.files_for("pro-int8-40", proj, [s_t2v, s_lite])
    dests = {f.get("dest") or f["path"] for f in files_both}
    assert "diffusion_models/k6_pro_distill_int8_convrot.safetensors" in dests
    assert "diffusion_models/k6_lite_distill_int8_convrot.safetensors" in dests
    assert "diffusion_models/Kandinsky-6.0-VSR-2.0-distilled2steps-Diffusers/transformer/diffusion_pytorch_model.safetensors" in dests
    assert "diffusion_models/k6_lite_int8_convrot.safetensors" not in dests
    assert "text_encoders/qwen3.5_9b_bf16.safetensors" not in dests

    # 4. When running ONLY s_lite (no VSR), files_for skips VSR & Pro AND install_for skips kandinsky6-sr!
    files_lite_only = kandinsky6.files_for("pro-int8-40", proj, [s_lite])
    dests_lite = {f.get("dest") or f["path"] for f in files_lite_only}
    assert "diffusion_models/k6_pro_distill_int8_convrot.safetensors" not in dests_lite
    assert not any("VSR-2.0" in d for d in dests_lite)
    ins_lite = kandinsky6.install_for("pro-int8-40", proj, [s_lite])
    assert [n["name"] for n in ins_lite["custom_nodes"]] == ["Comfyui-Kandinsky-T8"]
    ins_vsr = kandinsky6.install_for("pro-int8-40", proj, [s_t2v])
    assert {n["name"] for n in ins_vsr["custom_nodes"]} == {"Comfyui-Kandinsky-T8", "kandinsky6-sr"}


def test_kandinsky6_pro_full_magcache_beautifier_and_validation():
    s_bad = Shot(
        id="s_bad",
        mode="t2v",
        prompt="Unbalanced speech tag <S>hello without closing",
    )
    p_bad = Project(project="k6_bad", model="kandinsky6", width=480, height=864, shots=[s_bad])
    errs = kandinsky6.validate(p_bad)
    assert any("<S>" in e for e in errs)
    assert any("<S>" in w for w in lint.lint_project(p_bad))

    s_full = Shot(
        id="s_full",
        mode="i2v",
        first="04_assets/keyframes/k1.png",
        preset="pro_full",
        prompt="Cinematic tracking shot of coffee steam in sunlit cafe.",
    )
    p_full = Project(
        project="k6_full",
        model="kandinsky6",
        width=864,
        height=480,
        components=["pro_distill", "pro_full_bf16", "beautifier"],
        shots=[s_full],
    )
    assert kandinsky6.validate(p_full) == []
    g = kandinsky6.build_job(p_full, s_full, "pro-int8-40", {"first": "k1.png"})
    assert _validate_links(g) == []
    assert "24" in g and g["24"]["class_type"] == "Kandinsky6MagCache"
    assert g["12"]["inputs"]["model"] == ["24", 0]
    assert g["12"]["inputs"]["steps"] == 50
    assert g["12"]["inputs"]["cfg"] == 5.0
    assert g["4"]["inputs"]["scaling_factor"] == 0.5302
    assert "27" in g and g["27"]["class_type"] == "Kandinsky6BeautifyPrompt"
    assert g["27"]["inputs"]["image"] == ["8", 0]


def test_kandinsky6_bundle_estimate_optimizer_and_audit(tmp_path):
    pdir = tmp_path / "k6_proj"
    (pdir / "04_assets" / "keyframes").mkdir(parents=True)
    img_path = pdir / "04_assets" / "keyframes" / "f1.png"
    Image.new("RGB", (480, 864), (120, 90, 70)).save(img_path)

    proj = Project(
        project="k6_proj",
        model="kandinsky6",
        width=480,
        height=864,
        components=["pro_distill", "lite_models", "vsr2_fullhd"],
        shots=[
            Shot(id="s1", mode="t2v", preset="lite_distill", upscale_2k=False, prompt="A warm cozy desk lamp lighting oak wood."),
            Shot(id="s2", mode="i2v", first="04_assets/keyframes/f1.png", preset="pro_distill", upscale_2k=True, prompt="Gentle sunlight shifting across puzzle."),
        ],
    )
    plan = bundle.make_plan(pdir, proj, bucket="40")
    assert len(plan.jobs) == 2
    cfg = plan.run_config()
    assert cfg["adapter"] == "kandinsky6"
    assert cfg["comfy"]["ready_node"] == "Kandinsky6Sampler"

    est = estimate.estimate(kandinsky6, "pro-int8-40", proj, proj.shots, "A100")
    assert est["gb"] > 50 and est["cu"] > 0

    adv = optimizer.hardware_advisor("video", "kandinsky6", 2)
    assert adv["recommended_gpu"] == "A100"

    audit = system_audit.run_system_audit()
    assert audit["failed"] == 0
    assert audit["warned"] == 0
    assert audit["score"] == 100
    assert any(c["id"] == "adapter:kandinsky6" and c["status"] == "ok" for c in audit["checks"])
    assert any(c["id"] == "graph:kandinsky6" and c["status"] == "ok" for c in audit["checks"])


def test_bootstrap_custom_node_subdir_clone(tmp_path, monkeypatch):
    # Yerel bir sahte git reposu olustur (comfyui/ alt klasoru ile) ve bootstrap subdir klonlamasini dogrula
    fake_repo = tmp_path / "repo_src"
    (fake_repo / "comfyui").mkdir(parents=True)
    (fake_repo / "comfyui" / "__init__.py").write_text("NODE_CLASS_MAPPINGS = {}\n", encoding="utf-8")
    (fake_repo / "comfyui" / "requirements.txt").write_text("einops>=0.8.0\n", encoding="utf-8")
    subprocess.run(["git", "init", "-q"], cwd=fake_repo, check=True)
    subprocess.run(["git", "config", "user.email", "t@t.local"], cwd=fake_repo, check=True)
    subprocess.run(["git", "config", "user.name", "T"], cwd=fake_repo, check=True)
    subprocess.run(["git", "add", "."], cwd=fake_repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "init"], cwd=fake_repo, check=True)

    fake_comfy = tmp_path / "ComfyUI"
    fake_comfy.mkdir()
    (fake_comfy / "requirements.txt").write_text("", encoding="utf-8")
    monkeypatch.setattr(bootstrap, "COMFY_DIR", str(fake_comfy))

    pip_calls = []
    monkeypatch.setattr(bootstrap, "pip_install", lambda args, c, st: pip_calls.append(args))

    class FakeState:
        def __init__(self):
            self.data = {"info": {}}
        def log(self, msg): pass
        def event(self, *a, **kw): pass
        def save(self): pass

    st = FakeState()
    cfg = {
        "install": {
            "comfy_repo": "unused",
            "pip": [],
            "optional_pip": [],
            "custom_nodes": [
                {"name": "kandinsky6-sr", "url": str(fake_repo), "subdir": "comfyui", "requirements": True}
            ],
        },
        "optimization": {"parallel_bootstrap": False, "sage_attention": False},
    }
    bootstrap.install(cfg, st, str(tmp_path))
    installed = fake_comfy / "custom_nodes" / "kandinsky6-sr"
    assert (installed / "__init__.py").is_file()
    assert (installed / "requirements.txt").is_file()
    assert st.data["info"]["commits"]["kandinsky6-sr"]
    assert any(str(installed / "requirements.txt") in call for call in pip_calls)


def test_kandinsky6_clamps_oversized_resolution_and_locks_piflow_steps():
    # Resmi 480p alanindaki cozunurlukler dokunulmadan korunur
    assert kandinsky6.native_base_size(480, 864) == (480, 864)
    assert kandinsky6.native_base_size(864, 480) == (864, 480)
    assert kandinsky6.native_base_size(640, 640) == (640, 640)
    assert kandinsky6.native_base_size(576, 720) == (576, 720)

    # MiniMax-H3 / Full-HD boyutlari 480p egitim alanina (max_area=414720, max_side=864, 16 kati) iner
    for src, expected in (
        ((768, 1344), (480, 848)),
        ((720, 1280), (480, 864)),
        ((1080, 1920), (480, 864)),
        ((1344, 768), (848, 480)),
        ((960, 960), (640, 640)),
        ((768, 960), (576, 720)),
    ):
        w, h = kandinsky6.native_base_size(*src)
        assert (w, h) == expected
        assert w % 16 == 0 and h % 16 == 0
        assert max(w, h) <= 864 and w * h <= 414720

    # MiniMax-H3'ten kalan 768x1344 + steps=20 + res_multistep ve shot steps=4 proje grafiginde guvenle duzelir
    s_stale20 = Shot(id="s1", mode="i2v", first="04_assets/keyframes/k1.png", prompt="Smooth showroom pan.")
    s_stale4 = Shot(id="s2", mode="i2v", first="04_assets/keyframes/k1.png", steps=4, prompt="Close-up fabric texture.")
    proj = Project(
        project="migrated_h3",
        model="kandinsky6",
        width=768,
        height=1344,
        defaults={"steps": 20, "sampler": "res_multistep", "scheduler": "simple", "seed": 101},
        shots=[s_stale20, s_stale4],
    )
    for sh in (s_stale20, s_stale4):
        g = kandinsky6.build_job(proj, sh, "pro-int8-40", {"first": "k1.png"})
        assert _validate_links(g) == []
        assert g["7"]["inputs"]["width"] == 480
        assert g["7"]["inputs"]["height"] == 848
        assert g["9"]["inputs"]["width"] == 480
        assert g["9"]["inputs"]["height"] == 848
        assert g["12"]["inputs"]["steps"] == 10
        assert g["12"]["inputs"]["cfg"] == 1.0
        assert g["12"]["inputs"]["sampler_name"] == "euler"
        assert g["12"]["inputs"]["scheduler"] == "simple"


def test_set_models_minimax_to_kandinsky6_cleans_stale_steps_and_resizes(tmp_path):
    from studio.server import Workspace

    ws = Workspace(tmp_path)
    ws.create("h3_to_k6", "minimax_h3", 768, 1344, "sosyal_9_16")
    raw = ws._raw("h3_to_k6")
    raw["defaults"] = {"steps": 20, "sampler": "res_multistep", "scheduler": "simple", "seed": 101}
    raw["shots"] = [
        {"id": "s1", "mode": "i2v", "first": "04_assets/keyframes/f1.png", "steps": 4, "realism_people": True, "prompt": "Walk."},
        {"id": "s2", "mode": "ref", "ref": "04_assets/references/r1.png", "prompt": "Wide sunlit room with <Picture 1>."},
    ]
    ws.save("h3_to_k6", raw)

    switched = ws.set_models("h3_to_k6", video_model="kandinsky6")
    p = switched["project"]
    assert p["model"] == "kandinsky6"
    assert (p["width"], p["height"]) == (480, 848)
    assert p["defaults"] == {"seed": 101}
    assert "steps" not in p["shots"][0]
    assert "realism_people" not in p["shots"][0]
    assert p["shots"][1]["mode"] == "i2v"

    # Kandinsky 6.0'da t2v modu olan sahne tekrar set_models cagrildiginda korunur
    raw2 = ws._raw("h3_to_k6")
    raw2["shots"][1] = {"id": "s2", "mode": "t2v", "prompt": "Wide sunlit room."}
    ws.save("h3_to_k6", raw2)
    kept = ws.set_models("h3_to_k6", video_model="kandinsky6")
    assert kept["project"]["shots"][1]["mode"] == "t2v"

