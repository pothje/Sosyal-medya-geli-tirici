"""Faz 3 kapsamli testleri: InfiniteTalk UGC Avatar + 0 CU TTS, SeedVR2 4K, Klip Zincirleme & Click-to-Ad."""
from __future__ import annotations

import json
import shutil
import subprocess
import threading
import urllib.request
import wave
from pathlib import Path

import pytest
from PIL import Image

from studio import cli, click_to_ad, clip_chain, colab_media, mcp_server, miniapps, voiceover
from studio.adapters import infinitetalk
from studio.project import (
    KEYFRAME_DIR,
    PROJECT_FILE,
    RENDER_DIR,
    Project,
    ShotPost,
    ensure_layout,
    load_project,
)
from studio.remote import media_worker
from studio.server import App, Workspace, make_server


def _write_img(path: Path, color=(180, 120, 90), size=(256, 320)) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, color).save(path, "PNG")


def _write_wav(path: Path, duration_s: float = 2.0, sr: int = 16000) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    nframes = int(sr * duration_s)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(b"\x00\x00" * nframes)


def _write_mp4(path: Path, color: str = "blue", duration_s: float = 1.0, size: str = "160x192") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("ffmpeg kurulu degil")
    cp = subprocess.run(
        [
            ffmpeg, "-y", "-v", "error",
            "-f", "lavfi", "-i", f"color=c={color}:s={size}:r=16:d={duration_s}",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path),
        ],
        capture_output=True, text=True, timeout=30,
    )
    assert cp.returncode == 0, cp.stderr


def _make_project(ws_root: Path, name: str = "p3demo", model: str = "ltx25", w: int = 768, h: int = 960) -> Path:
    pdir = ws_root / name
    ensure_layout(pdir)
    _write_img(pdir / KEYFRAME_DIR / "hero.png", (210, 160, 110))
    _write_img(pdir / KEYFRAME_DIR / "presenter.png", (120, 150, 195))
    raw = {
        "project": name,
        "model": model,
        "width": w,
        "height": h,
        "shots": [
            {
                "id": "s1",
                "name": "Açılış",
                "mode": "i2v",
                "length": 81 if model != "ltx25" else 97,
                "first": f"{KEYFRAME_DIR}/hero.png",
                "prompt": "Slow dolly in across handcrafted walnut centerpiece.",
                "director": {"camera_body": "modern_cinema", "lens": "50mm_natural", "motion": "dolly_in"},
            }
        ],
    }
    (pdir / PROJECT_FILE).write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    return pdir


# ── 1) Voiceover (0 CU TTS) & InfiniteTalk Adapter ────────────────────────────

def test_voiceover_list_and_synthesize_local(tmp_path):
    info = voiceover.list_voices()
    voices = info["voices"]
    assert len(voices) >= 4
    assert any(v["lang"] == "tr" for v in voices)
    assert any(v["lang"] == "en" for v in voices)

    pdir = _make_project(tmp_path)
    if not shutil.which("say") and not shutil.which("edge-tts"):
        pytest.skip("Yerel TTS (say/edge-tts) yok")
    res = voiceover.synthesize_voiceover(pdir, "Hello studio test.", output_id="vo_test", lang="en")
    out_p = pdir / res["path"]
    assert out_p.is_file() and out_p.suffix == ".wav"
    assert res["duration_s"] > 0.2
    assert res["sample_rate"] == 16000
    assert voiceover.probe_audio_duration(out_p) > 0.2


def test_infinitetalk_validate_files_and_graph(tmp_path):
    pdir = _make_project(tmp_path, name="ugc1", model="infinitetalk", w=480, h=832)
    wav_rel = "04_assets/audio/speech.wav"
    _write_wav(pdir / wav_rel, duration_s=3.0)

    raw = json.loads((pdir / PROJECT_FILE).read_text(encoding="utf-8"))
    raw["shots"][0]["audio"] = wav_rel
    raw["shots"][0]["first"] = f"{KEYFRAME_DIR}/presenter.png"
    raw["shots"][0]["length"] = 49
    (pdir / PROJECT_FILE).write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")

    proj = load_project(pdir)
    assert infinitetalk.validate(proj) == []

    files_fast = infinitetalk.files_for("fp8", proj, proj.shots)
    assert any("lightx2v" in f["path"].lower() for f in files_fast)
    assert any("InfiniTetalk" in f["path"] for f in files_fast)

    raw["shots"][0]["preset"] = "full"
    (pdir / PROJECT_FILE).write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    proj_full = load_project(pdir)
    files_full = infinitetalk.files_for("fp8", proj_full, proj_full.shots)
    assert not any("lightx2v" in f["path"].lower() for f in files_full)

    graph = infinitetalk.build_job(proj, proj.shots[0], "fp8", {"first": "presenter.png", "audio": "speech.wav"})
    class_types = {n["class_type"] for n in graph.values()}
    assert {
        "MultiTalkModelLoader",
        "DownloadAndLoadWav2VecModel",
        "LoadAudio",
        "MultiTalkWav2VecEmbeds",
        "WanVideoSampler",
        "CreateVideo",
        "SaveVideo",
    }.issubset(class_types)


def test_create_talking_avatar_shot_with_audio(tmp_path):
    pdir = _make_project(tmp_path, name="ugc2", model="ltx25")
    wav_rel = "04_assets/audio/host.wav"
    _write_wav(pdir / wav_rel, duration_s=4.5)

    res = infinitetalk.create_talking_avatar_shot(
        pdir,
        avatar_image=f"{KEYFRAME_DIR}/presenter.png",
        audio_ref=wav_rel,
        action_prompt="Friendly studio presenter introducing the wooden puzzle.",
        switch_to_infinitetalk=True,
    )
    assert res["model"] == "infinitetalk"
    assert res["audio"] == wav_rel
    assert (res["frames"] - 1) % 4 == 0
    proj = load_project(pdir)
    assert proj.model == "infinitetalk"
    s = next(x for x in proj.shots if x.id == res["shot_id"])
    assert s.audio == wav_rel and s.first == f"{KEYFRAME_DIR}/presenter.png"


# ── 2) SeedVR2 4K Diffusion Upscaler & 4n+1 Batch Rule ───────────────────────

def test_seedvr2_batch_rule_and_prepare_task(tmp_path):
    assert media_worker.snap_seedvr2_batch(1) == 1
    assert media_worker.snap_seedvr2_batch(2) == 5
    assert media_worker.snap_seedvr2_batch(5) == 5
    assert media_worker.snap_seedvr2_batch(6) == 5
    assert media_worker.snap_seedvr2_batch(7) == 9
    assert media_worker.snap_seedvr2_batch(13) == 13
    assert media_worker.snap_seedvr2_batch(21) == 21
    assert media_worker.snap_seedvr2_batch(99) == 21

    sp = ShotPost(upscaler="seedvr2", upscale=4.0, seedvr2_model="7b_fp8", seedvr2_batch=9)
    assert sp.active() and sp.upscaler == "seedvr2" and sp.upscale == 4.0

    pdir = _make_project(tmp_path, name="svr2")
    _write_mp4(pdir / RENDER_DIR / "s1.mp4")

    job, files, _ = colab_media._prepare_task(
        pdir,
        {
            "task": "post",
            "shot_id": "s1",
            "upscale": 2.0,
            "upscaler": "seedvr2",
            "seedvr2_model": "7b_fp8",
            "seedvr2_batch": 9,
            "color_grade": "cinematic_film",
        },
    )
    assert job["upscaler"] == "seedvr2"
    assert job["seedvr2_model"] == "7b_fp8"
    assert job["seedvr2_batch"] == 9
    assert "SeedVR2 4K" in job["label"]
    assert "inputs/clip.mp4" in files


# ── 3) Clip Chaining (15–30s continuous video, 0 CU local ffmpeg) ────────────

def test_clip_chain_extend_and_stitch(tmp_path):
    pdir = _make_project(tmp_path, name="chain1")
    _write_mp4(pdir / RENDER_DIR / "s1.mp4", color="navy", duration_s=1.0)

    ext = clip_chain.extend_shot_from_clip(
        pdir,
        "s1",
        continuation_prompt="Camera smoothly orbits around the walnut centerpiece.",
        duration_s=4.0,
    )
    assert ext["shot_id"] == "s1_ext1"
    assert ext["extracted_endframe"] is True
    assert (pdir / ext["first"]).is_file()

    proj = load_project(pdir)
    ids = [s.id for s in proj.shots]
    assert ids == ["s1", "s1_ext1"]
    s_ext = proj.shots[1]
    assert s_ext.chained_from == "s1"
    assert s_ext.first == ext["first"]
    assert s_ext.director == proj.shots[0].director

    # Ikinci klibi de uretilmis gibi olusturup 0 CU yerel birlestirme testi
    _write_mp4(pdir / RENDER_DIR / "s1_ext1.mp4", color="teal", duration_s=1.0)
    stitched = clip_chain.stitch_chained_shots(pdir, ["s1", "s1_ext1"], output_name="master_15s.mp4")
    out_mp4 = pdir / stitched["path"]
    assert out_mp4.is_file()
    assert stitched["clip_count"] == 2
    assert stitched["duration_s"] >= 1.5


# ── 4) Click-to-Ad & 2 New Built-in Mini-Apps (Total 16) ─────────────────────

def test_click_to_ad_preview_and_apply(tmp_path):
    presets = click_to_ad.list_campaign_presets()
    assert len(presets) == 4

    # SSRF / localhost engeli
    bad = click_to_ad.fetch_url_product_info("http://127.0.0.1:8765/secret")
    assert bad["fetched"] is False and bad["warning"]

    camp = click_to_ad.preview_campaign(
        product_name="El Yapımı Ceviz Puzzle",
        description="252 parça doğal ahşap lazer kesim hediye kutulu tasarım",
        goal="etsy_listing_15s",
        lang="tr",
        brand_name="Atelier Wood",
        price_tag="$49",
        product_image=f"{KEYFRAME_DIR}/hero.png",
    )
    assert len(camp["hooks"]) == 3
    assert len(camp["shots"]) == 4
    assert camp["aspect"] == "4:5"
    assert "$49" in camp["overlay_badges"]

    pdir = _make_project(tmp_path, name="adproj")
    applied = click_to_ad.apply_campaign(
        pdir,
        camp,
        selected_hook="hook_b",
        synthesize_vo=False,
        create_overlay=True,
        enable_auto_edit=True,
        seedvr2_4k=True,
    )
    assert len(applied["created_shots"]) == 4
    assert applied["overlay"] is not None
    assert (pdir / applied["overlay"]["path"]).is_file()
    assert applied["auto_edit_enabled"] is True
    assert applied["seedvr2_4k"] is True

    proj = load_project(pdir)
    assert proj.edit is not None and proj.edit.enabled is True
    created = [s for s in proj.shots if s.id in applied["created_shots"]]
    assert all(s.post is not None and s.post.upscaler == "seedvr2" for s in created)


def test_builtin_miniapps_total_16_and_packaging(tmp_path):
    apps = miniapps.list_miniapps(tmp_path)
    ids = {a["id"] for a in apps}
    assert len(apps) >= 16
    assert "ugc_talking_presenter" in ids
    assert "seedvr2_cinema_4k" in ids

    pdir = _make_project(tmp_path, name="ma16")
    _write_wav(pdir / "04_assets/audio/demo.wav", duration_s=3.0)

    r1 = miniapps.apply_miniapp(
        pdir,
        "seedvr2_cinema_4k",
        inputs={"image": f"{KEYFRAME_DIR}/hero.png", "product": "walnut box", "upscale": "2.0"},
        workspace_dir=tmp_path,
    )
    assert len(r1["created_shots"]) == 3
    proj1 = load_project(pdir)
    s_new = next(s for s in proj1.shots if s.id == r1["created_shots"][0])
    assert s_new.post is not None and s_new.post.upscaler == "seedvr2" and s_new.post.upscale == 2.0

    r2 = miniapps.apply_miniapp(
        pdir,
        "ugc_talking_presenter",
        inputs={"portrait": f"{KEYFRAME_DIR}/presenter.png", "audio": "04_assets/audio/demo.wav", "duration_s": "6"},
        workspace_dir=tmp_path,
    )
    assert len(r2["created_shots"]) == 1
    proj2 = load_project(pdir)
    assert proj2.model == "infinitetalk"

    pkg = cli.packaged_resources()
    assert "adapters/infinitetalk/manifest.json" in pkg
    assert "workflows/ugc_talking_presenter/app.json" in pkg
    assert "workflows/seedvr2_cinema_4k/app.json" in pkg


# ── 5) Live HTTP Loopback & MCP 49 Tools ─────────────────────────────────────

def test_phase3_http_and_mcp_end_to_end(tmp_path):
    pdir = _make_project(tmp_path, name="http3")
    _write_wav(pdir / "04_assets/audio/clip.wav", duration_s=2.0)
    _write_mp4(pdir / RENDER_DIR / "s1.mp4", color="purple", duration_s=1.0)

    app = App(tmp_path)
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
            headers={
                "X-Studio-Token": app.token,
                "Content-Type": "application/json",
            },
        )
        with urllib.request.urlopen(r, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    try:
        st, voices = req("GET", "/api/voiceover/voices")
        assert st == 200 and len(voices["voices"]) >= 4

        st, meta = req("GET", "/api/click-to-ad/meta")
        assert st == 200 and len(meta["presets"]) == 4

        st, prev = req("POST", "/api/click-to-ad/preview", {
            "product_name": "Ceramic Vase",
            "goal": "reels_viral_hook_15s",
            "lang": "en",
            "product_image": f"{KEYFRAME_DIR}/hero.png",
        })
        assert st == 200 and len(prev["campaign"]["hooks"]) == 3

        st, applied = req("POST", "/api/projects/http3/click-to-ad/apply", {
            "campaign": prev["campaign"],
            "selected_hook": "hook_c",
            "synthesize_vo": False,
            "create_overlay": True,
            "enable_auto_edit": True,
        })
        assert st == 200 and len(applied["applied"]["created_shots"]) == 4

        st, ext = req("POST", "/api/projects/http3/shots/s1/extend", {"duration_s": 4})
        assert st == 200 and ext["extension"]["shot_id"] == "s1_ext1"

        _write_mp4(pdir / RENDER_DIR / "s1_ext1.mp4", color="green", duration_s=1.0)
        st, stitched = req("POST", "/api/projects/http3/shots/stitch-chain", {
            "shot_ids": ["s1", "s1_ext1"],
            "output_name": "chain_http.mp4",
        })
        assert st == 200 and stitched["stitched"]["clip_count"] == 2

        st, ugc = req("POST", "/api/projects/http3/shots/talking-avatar", {
            "portrait_ref": f"{KEYFRAME_DIR}/presenter.png",
            "audio_ref": "04_assets/audio/clip.wav",
            "switch_model": True,
        })
        assert st == 200 and ugc["result"]["model"] == "infinitetalk"
    finally:
        srv.shutdown()
        srv.server_close()

    # MCP araclari + kredi guvenligi + canli araci cagirma
    names = [t["name"] for t in mcp_server.TOOLS]
    assert len(names) >= 49
    assert not any(k in n for n in names for k in ("generate", "run", "start", "batch"))

    tools = mcp_server.Tools(Workspace(tmp_path))
    ok, prev_mcp = mcp_server.call_tool(tools, "preview_ad_campaign", {
        "product_name": "Walnut Lamp",
        "goal": "luxury_brand_20s",
        "lang": "en",
    })
    assert ok and len(prev_mcp["shots"]) == 4 and prev_mcp["default_seedvr2"] is True

    ok, app_mcp = mcp_server.call_tool(tools, "apply_ad_campaign", {
        "project": "http3",
        "campaign": prev_mcp,
        "selected_hook": "hook_a",
        "synthesize_vo": False,
        "create_overlay": False,
    })
    assert ok and len(app_mcp["created_shots"]) == 4
