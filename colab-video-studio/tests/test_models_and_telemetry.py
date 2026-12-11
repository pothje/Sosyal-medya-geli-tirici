"""Proje ici model degistirme, MiniMax-H3 ref/video akisi ve canli Colab donanim telemetrisi testleri."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from studio.remote import telemetry as remote_telemetry
from studio.server import App, Workspace, r_project_models, r_session_telemetry


class _FakeDriver:
    def __init__(self, sample_payload=None):
        self.payload = sample_payload
        self.probed: list[str] = []

    def probe_telemetry(self, name: str, *, allow_exec: bool = True):
        self.probed.append(name)
        return self.payload


class _FakeDoctor:
    def __init__(self, sessions: list[str], driver: _FakeDriver):
        self._sessions = sessions
        self._driver = driver

    def report(self, fresh: bool = False):
        return {"colab": {"logged_in": True, "sessions": list(self._sessions)}}

    def factory(self):
        return self._driver


class _FakeJobs:
    def __init__(self, items: list[dict]):
        self._items = items

    def list(self):
        return list(self._items)


class _DummyHandler:
    def __init__(self, path: str = "/api/sessions/telemetry"):
        self.path = path


def test_set_models_switches_photo_and_video_models_safely(tmp_path: Path):
    ws = Workspace(tmp_path)
    # 1. Foto-only proje olustur, once foto modelini degistir
    d = ws.create("p_test", "flux3_klein", 1024, 1280, "etsy_4_5")
    assert d["photo_only"] is True
    assert d["photo_model"]["id"] == "flux3_klein"

    d2 = ws.set_models("p_test", photo_model="qwen_image21")
    assert d2["photo_only"] is True
    assert d2["project"]["model"] == "qwen_image21"
    assert d2["photo_model"]["id"] == "qwen_image21"

    # 2. Ayni projeye video motoru ekleyerek hibrit projeye gec (photo_model korunur!)
    d3 = ws.set_models("p_test", video_model="minimax_h3")
    assert d3.get("photo_only") is not True
    assert d3["model"]["id"] == "minimax_h3"
    assert d3["project"]["photo_model"] == "qwen_image21"
    assert d3["photo_model"]["id"] == "qwen_image21"

    # 3. Video shot ekle (ref modu) ve sonra baska video modellerine (ltx25 -> wan22 -> minimax_h3) gec
    added = ws.add_shot_flexible("p_test", None, {"mode": "ref", "prompt": "Slow pan across table."})
    assert added["shot"]["mode"] == "ref"
    assert added["shot"].get("ref")
    assert "<Picture 1>" in added["shot"]["prompt"]

    d4 = ws.set_models("p_test", video_model="ltx25")
    assert d4["model"]["id"] == "ltx25"
    assert d4["photo_model"]["id"] == "qwen_image21"
    # Cozunurluk LTX-2.5 64-katina uyarlanmis olmali
    assert d4["project"]["width"] % 64 == 0
    assert d4["project"]["height"] % 64 == 0

    d4b = ws.set_models("p_test", video_model="wan22")
    assert d4b["model"]["id"] == "wan22"
    assert d4b["project"]["shots"][0]["mode"] == "i2v"

    # 4. Hibrit projede foto modelini tekrar degistir (video modeli bozulmaz!)
    d5 = ws.set_models("p_test", photo_model="flux3_klein")
    assert d5["model"]["id"] == "wan22"
    assert d5["photo_model"]["id"] == "flux3_klein"
    assert d5["project"]["photo_model"] == "flux3_klein"

    # 5. Yedek alindigini dogrula
    backups = list((tmp_path / "p_test" / "05_outputs" / "logs" / "project_backups").glob("project_*.json"))
    assert len(backups) >= 1


def test_r_project_models_route(tmp_path: Path):
    ws = Workspace(tmp_path)
    ws.create("vid_proj", "minimax_h3", 896, 1120, "etsy_4_5")
    app = type("A", (), {"ws": ws})()
    res = r_project_models(
        app,
        {"name": "vid_proj"},
        {"video_model": "wan22", "photo_model": "qwen_edit"},
        _DummyHandler(),
    )
    assert res["model"]["id"] == "wan22"
    assert res["photo_model"]["id"] == "qwen_edit"


def test_session_telemetry_returns_job_or_probes_open_session(tmp_path: Path):
    sample = {
        "t": 1700000000.0,
        "cpu": 42.5,
        "cpu_cores": 12,
        "ram_used": 18.2,
        "ram_total": 83.5,
        "disk_used": 45.0,
        "disk_total": 235.7,
        "gpu": {"name": "NVIDIA A100-SXM4-40GB", "util": 88, "vram_used": 26.4, "vram_total": 40.0, "temp": 64, "power_w": 245.5, "power_limit_w": 400.0},
    }
    driver = _FakeDriver(sample)

    # 1) Aktif is yok, acik oturum yok -> connected=False, hic probe yapilmaz
    app_idle = type("A", (), {"jobs": _FakeJobs([]), "doctor": _FakeDoctor([], driver)})()
    r0 = r_session_telemetry(app_idle, {}, b"", _DummyHandler("/api/sessions/telemetry?probe=1"))
    assert r0["connected"] is False
    assert r0["telemetry"] is None
    assert driver.probed == []

    # 2) Calisan is varsa isin canli telemetrisini aninda doner (probe yapmaz)
    app_job = type(
        "A",
        (),
        {
            "jobs": _FakeJobs([{"id": "j1", "state": "running", "gpu": {"name": "A100"}, "telemetry": sample}]),
            "doctor": _FakeDoctor(["s1"], driver),
        },
    )()
    r1 = r_session_telemetry(app_job, {}, b"", _DummyHandler("/api/sessions/telemetry?probe=1"))
    assert r1["connected"] is True
    assert r1["source"] == "job"
    assert r1["telemetry"]["gpu"]["temp"] == 64
    assert r1["telemetry"]["cpu_cores"] == 12
    assert driver.probed == []

    # 3) Acik bosta oturum + probe=1 -> mevcut oturumu olcer (yeni oturum acmaz)
    app_open = type("A", (), {"jobs": _FakeJobs([]), "doctor": _FakeDoctor(["colab_s1"], driver)})()
    r2 = r_session_telemetry(app_open, {}, b"", _DummyHandler("/api/sessions/telemetry?probe=1"))
    assert r2["connected"] is True
    assert r2["source"] == "session"
    assert r2["session"] == "colab_s1"
    assert r2["telemetry"]["gpu"]["temp"] == 64
    assert r2["telemetry"]["gpu"]["power_w"] == 245.5
    assert driver.probed == ["colab_s1"]


def test_remote_telemetry_gpu_parses_temp_and_power(monkeypatch):
    def fake_run(*args, **kwargs):
        return subprocess.CompletedProcess(
            args[0], 0,
            stdout="NVIDIA L4, 73, 14336, 23034, 67, 58.4, 72.0\n",
            stderr="",
        )

    monkeypatch.setattr(remote_telemetry.subprocess, "run", fake_run)
    gpu = remote_telemetry._gpu()
    assert gpu is not None
    assert gpu["name"] == "NVIDIA L4"
    assert gpu["util"] == 73
    assert gpu["vram_used"] == 14.0
    assert gpu["vram_total"] == 22.5
    assert gpu["temp"] == 67
    assert gpu["power_w"] == 58.4
    assert gpu["power_limit_w"] == 72.0

    data, _ = remote_telemetry.sample(None, disk_path=".")
    assert set(data) == {"t", "cpu", "ram_used", "ram_total", "disk_used", "disk_total", "gpu"}
    assert data["gpu"]["temp"] == 67


def test_minimax_h3_sticky_ref_tags_validate_and_atomic_remap():
    from studio.adapters import minimax_h3 as h3
    from studio.project import Project

    proj = Project.model_validate({
        "project": "sticky_h3",
        "model": "minimax_h3",
        "width": 1280,
        "height": 704,
        "shots": [
            {
                "id": "s1",
                "mode": "ref",
                "ref": "maya.png",
                "refs": ["room.png"],
                "ref_tags": {
                    "maya.png": "<Picture 2>",
                    "room.png": "<Picture 3>",
                },
                "prompt": "<Picture 2> sits calmly inside <Picture 3> with warm morning light.",
            }
        ],
    })
    assert h3.validate(proj) == []

    g = h3.build_job(proj, proj.shots[0], "validated-40", {"ref": "maya.png", "ref_1": "room.png"})
    assert g["6"]["inputs"]["prompt"] == "<Picture 1> sits calmly inside <Picture 2> with warm morning light."
    assert g["6"]["inputs"]["ref_images.ref_image_0"] == ["5", 0]
    assert g["6"]["inputs"]["ref_images.ref_image_1"] == ["51", 0]

    # Swap test: <Picture 2> <-> <Picture 1> must remap atomically without clobbering
    swapped = Project.model_validate({
        "project": "sticky_swap",
        "model": "minimax_h3",
        "width": 1280,
        "height": 704,
        "shots": [
            {
                "id": "s1",
                "mode": "ref",
                "ref": "b.png",
                "refs": ["a.png"],
                "ref_tags": {"b.png": "<Picture 2>", "a.png": "<Picture 1>"},
                "prompt": "<Picture 2> greets <Picture 1>.",
            }
        ],
    })
    assert h3.validate(swapped) == []
    g_swap = h3.build_job(swapped, swapped.shots[0], "validated-40", {"ref": "b.png", "ref_1": "a.png"})
    assert g_swap["6"]["inputs"]["prompt"] == "<Picture 1> greets <Picture 2>."

    # Missing sticky tag must fail validation naming the sticky tag (not positional <Picture 1>)
    missing = Project.model_validate({
        "project": "sticky_miss",
        "model": "minimax_h3",
        "width": 1280,
        "height": 704,
        "shots": [
            {
                "id": "s1",
                "mode": "ref",
                "ref": "maya.png",
                "refs": ["room.png"],
                "ref_tags": {"maya.png": "<Picture 2>", "room.png": "<Picture 3>"},
                "prompt": "<Picture 2> sits calmly in a bright studio.",
            }
        ],
    })
    errs = h3.validate(missing)
    assert any("<Picture 3>" in e for e in errs)
    assert not any("<Picture 1>" in e for e in errs)


def test_photo_sticky_ref_tags_validate_and_compile_in_make_plan(tmp_path):
    from studio import photo as photo_mod
    from studio.adapters import flux3_klein as fk
    from studio.project import Project

    ref_dir = tmp_path / "04_assets" / "references"
    ref_dir.mkdir(parents=True)
    # Create tiny valid PNGs
    from PIL import Image
    for fname in ("maya.png", "room.png"):
        Image.new("RGB", (64, 64), (120, 140, 160)).save(ref_dir / fname)

    proj = Project.model_validate({
        "project": "sticky_photo",
        "model": "flux3_klein",
        "width": 1024,
        "height": 1024,
        "photos": [
            {
                "id": "p1",
                "refs": ["04_assets/references/maya.png", "04_assets/references/room.png"],
                "ref_tags": {
                    "04_assets/references/maya.png": "<ref_image_2>",
                    "04_assets/references/room.png": "<ref_image_0>",
                },
                "boxes": [
                    {
                        "id": "maya_box",
                        "from": "ref_image_2",
                        "src_bbox": [10, 10, 900, 900],
                        "tgt_bbox": [100, 100, 800, 800],
                        "desc": "Maya portrait",
                    }
                ],
                "prompt": "Editorial portrait of <ref_image_2> seated inside <ref_image_0> with soft daylight.",
            }
        ],
    })
    assert fk.validate(proj) == []

    compiled = photo_mod.compile_sticky_ref_tags(proj.photos[0])
    assert compiled.prompt == "Editorial portrait of <ref_image_0> seated inside <ref_image_1> with soft daylight."
    assert compiled.boxes[0].source_ref == "ref_image_0"

    plan = photo_mod.make_plan(tmp_path, proj, bucket="40", write_cache=False)
    assert len(plan.jobs) == 1
    prompts = [
        str(node["inputs"].get("text", ""))
        for node in plan.jobs[0].graph.values()
        if isinstance(node.get("inputs"), dict) and "text" in node["inputs"]
    ]
    joined = "\n".join(prompts)
    assert "<ref_image_0>" in joined and "<ref_image_1>" in joined
    assert "<ref_image_2>" not in joined
    assert '"from": "ref_image_0"' in joined


def test_minimax_h3_disables_sage_attention_and_worker_recovers_sage_cuda_crash(tmp_path):
    from studio import optimizer
    from studio.adapters import minimax_h3 as h3
    from studio.jobs import _summarize_failed_error
    from studio.remote import comfy as rcomfy
    from studio.remote import worker as rworker
    from studio.remote.statusfile import Status

    # 1) MiniMax-H3 manifest no longer forces --use-sage-attention, and optimizer disables SageAttention for it
    assert "--use-sage-attention" not in h3.MANIFEST["comfy"]["flags"]
    assert "sageattention" in h3.MANIFEST["install"]["optional_pip"]
    opt_h3 = optimizer.build_run_optimization(None, adapter_name="minimax_h3", profile="validated-40", job_count=1)
    assert opt_h3["sage_attention"] is False
    assert opt_h3["sage_skip_reason"] == "minimax_h3_triton_cuda_illegal_access"
    # Other engines keep SageAttention enabled
    opt_ltx = optimizer.build_run_optimization(None, adapter_name="ltx25", profile="distilled-int8", job_count=1)
    assert opt_ltx["sage_attention"] is True

    # 2) Worker self-healing: if any model crashes with Triton/SageAttention/aimdo CUDA error while Sage is active,
    #    it restarts ComfyUI without SageAttention and retries cleanly in the same session!
    comfy_log = tmp_path / "comfyui.log"
    comfy_log.write_text("[ERROR] Error running sage attention: Triton Error [CUDA]: an illegal memory access was encountered\n", encoding="utf-8")
    assert rcomfy.is_sage_crash_error("RuntimeError: aimdo memory compile error", str(comfy_log)) is True

    out_vid = tmp_path / "shot_01.mp4"
    out_vid.write_bytes(b"mp4-ok")

    class FakeComfy:
        def __init__(self):
            self.calls = 0

        def start_listener(self):
            return None

        def queue(self, graph):
            self.calls += 1
            return f"pid_{self.calls}"

        def wait(self, pid, **kw):
            if self.calls == 1:
                raise RuntimeError("execution_error: {\"node_type\": \"SamplerCustomAdvanced\", \"exception_message\": \"aimdo memory compile error\\n\"}")
            return {"outputs": {"99": {"videos": [{"filename": out_vid.name, "type": "output"}]}}}

        def output_path(self, entry):
            return str(out_vid)

        def free(self, **kw):
            return None

    restarted = []
    st = Status(str(tmp_path))
    st.data["info"]["comfy_flags"] = ["--use-sage-attention", "--fast", "fp16_accumulation"]
    cfg = {
        "comfy": {"port": 8188},
        "limits": {"free_every": 0},
        "optimization": {"sage_attention": True, "regional_compile": False},
        "jobs": [{"id": "shot_01", "graph": {"1": {"class_type": "UNETLoader", "inputs": {}}}}],
    }
    failed = rworker.run_jobs(
        str(tmp_path),
        cfg,
        st,
        comfy=FakeComfy(),
        input_dir=str(tmp_path),
        restart_without_sage=lambda: restarted.append(True),
    )
    assert failed == []
    assert restarted == [True]
    assert (tmp_path / "out" / "shot_01.mp4").is_file()

    # 3) Clean error summary for UI
    raw = 'execution_error: {"node_type": "SamplerCustomAdvanced", "exception_message": "aimdo memory compile error\\n", "truncated...'
    assert _summarize_failed_error(raw) == "SamplerCustomAdvanced: aimdo memory compile error"


def test_job_manager_tracks_stage_times_and_backfills_vm_info(tmp_path):
    import time as _t
    from studio.jobs import JobManager

    class _Ws:
        def __init__(self, root):
            self.root = root

        def dir(self, name):
            d = self.root / name
            d.mkdir(parents=True, exist_ok=True)
            return d

    def runner(pdir, params, say, on_status, should_stop):
        on_status({"phase": "session", "message": "Colab açılıyor"})
        _t.sleep(0.03)
        on_status({"phase": "upload", "message": "Paket gönderiliyor"})
        _t.sleep(0.03)
        on_status({"phase": "install", "message": "ComfyUI"})
        _t.sleep(0.02)
        on_status({"phase": "weights", "message": "Model", "info": {"install_seconds": 9}})
        _t.sleep(0.02)
        on_status({"phase": "running", "message": "Üretim", "info": {"install_seconds": 9, "weights_seconds": 145}})
        _t.sleep(0.03)
        on_status({"phase": "done", "message": "Bitti"})
        return {"done": ["shot_01"], "failed": []}

    jm = JobManager(_Ws(tmp_path), runners={"generate": runner}, path=tmp_path / "jobs.json")
    sub = jm.submit("generate", "demo", {})
    for _ in range(80):
        cur = jm.get(sub["id"])
        if cur["state"] == "done":
            break
        _t.sleep(0.02)
    cur = jm.get(sub["id"])
    assert cur["state"] == "done"
    st = cur["stage_times"]
    assert set(st) >= {"session", "upload", "install", "weights", "running", "done"}
    assert st["install"]["seconds"] == 9.0
    assert st["weights"]["seconds"] == 145.0
    assert isinstance(st["session"]["seconds"], float) and st["session"]["seconds"] >= 0.0
    assert isinstance(st["upload"]["seconds"], float) and st["upload"]["seconds"] >= 0.0
    assert isinstance(st["running"]["seconds"], float) and st["running"]["seconds"] >= 0.0
    assert isinstance(st["done"]["seconds"], float) and st["done"]["seconds"] >= 0.0


def test_cu_ledger_records_idempotently_backfills_and_live_cu_propagates(tmp_path):
    import time as _t
    from studio import cu_ledger
    from studio.jobs import JobManager

    p_old = tmp_path / "old_proj"
    p_old.mkdir(parents=True)
    cu_ledger.backfill_from_jobs(
        tmp_path,
        [{"id": "hist_1", "kind": "photo", "project": "old_proj", "result": {"cu_spent": 1.25, "seconds": 400}, "finished_at": 100.0}],
    )
    # Tekrar backfill idempotent olmali
    cu_ledger.backfill_from_jobs(
        tmp_path,
        [{"id": "hist_1", "kind": "photo", "project": "old_proj", "result": {"cu_spent": 1.25, "seconds": 400}, "finished_at": 100.0}],
    )
    assert cu_ledger.read_project_cu(p_old) == 1.25

    class _Ws:
        def __init__(self, root):
            self.root = root

        def dir(self, name):
            d = self.root / name
            d.mkdir(parents=True, exist_ok=True)
            return d

    def runner(pdir, params, say, on_status, should_stop):
        started = _t.time() - 36.0
        on_status({"phase": "session", "message": "Hazır", "session_started_at": started, "gpu_rate": 9.0, "cu_live": 0.09})
        _t.sleep(0.02)
        on_status({"phase": "running", "message": "Üretiliyor", "session_started_at": started, "gpu_rate": 9.0, "cu_live": 0.1})
        return {"done": ["shot_01"], "failed": [], "cu_spent": 0.42, "seconds": 168}

    jm = JobManager(_Ws(tmp_path), runners={"generate": runner}, path=tmp_path / "jobs.json")
    sub = jm.submit("generate", "live_proj", {})
    for _ in range(80):
        cur = jm.get(sub["id"])
        if cur["state"] == "done":
            break
        _t.sleep(0.02)
    cur = jm.get(sub["id"])
    assert cur["state"] == "done"
    assert cur["gpu_rate"] == 9.0
    assert cur["cu_live"] == 0.42
    assert cu_ledger.read_project_cu(tmp_path / "live_proj") == 0.42


def test_fabric_wrap_lists_templates_renders_and_rejects_traversal(tmp_path: Path):
    import pytest
    from PIL import Image
    from studio import fabric_wrap
    from studio.lint import ApiError
    from studio.server import r_project_fabric_wrap

    # 1. Bos workspace -> tum sablonlar available=False
    tpls_empty = fabric_wrap.list_templates(tmp_path)
    assert [t["id"] for t in tpls_empty] == ["woven_flatlay", "plush_model", "plush_bed", "sofa_plush"]
    assert all(not t["available"] for t in tpls_empty)

    # 2. Sentetik master gorseller ve tasarim olustur
    ref_root = tmp_path / "_library" / "printify_blanket_refs"
    (ref_root / "woven").mkdir(parents=True, exist_ok=True)
    (ref_root / "custom").mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (256, 256), (225, 222, 214)).save(ref_root / "woven" / "03_67179ea01cae75dbb50ff7d2.jpg")
    Image.new("RGB", (224, 300), (232, 228, 220)).save(ref_root / "custom" / "sofa_plush_master.jpg")

    tpls_ready = {t["id"]: t for t in fabric_wrap.list_templates(tmp_path)}
    assert tpls_ready["woven_flatlay"]["available"] is True
    assert tpls_ready["sofa_plush"]["available"] is True
    assert tpls_ready["plush_model"]["available"] is False

    ws = Workspace(tmp_path)
    ws.create("blanket_test", "flux3_klein", 896, 1120, "etsy_4_5")
    pdir = ws.dir("blanket_test")
    design_rel = "04_assets/designs/test_design.jpg"
    design_abs = pdir / design_rel
    design_abs.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (200, 240), (38, 72, 118)).save(design_abs)

    out_woven = pdir / "05_outputs" / "gorseller" / "t_woven.jpg"
    res_w = fabric_wrap.render_template(tmp_path, "woven_flatlay", design_abs, out_woven)
    assert out_woven.is_file() and res_w["bytes"] > 0
    assert (res_w["width"], res_w["height"]) == (256, 256)
    assert res_w["seconds"] >= 0.0

    out_sofa = pdir / "05_outputs" / "gorseller" / "t_sofa.jpg"
    res_s = fabric_wrap.render_template(tmp_path, "sofa_plush", design_abs, out_sofa, material="woven")
    assert out_sofa.is_file() and res_s["bytes"] > 0
    assert (res_s["width"], res_s["height"]) == (224, 300)
    assert res_s["material"] == "woven"

    # 3. Path traversal engellemesi ve sablon listesi route'u
    from studio.server import r_fabric_wrap_templates
    app = type("A", (), {"ws": ws})()
    tpl_route = r_fabric_wrap_templates(app, {}, b"", _DummyHandler("/api/fabric-wrap/templates"))
    assert len(tpl_route["templates"]) == 4

    outside_file = tmp_path / "secret.jpg"
    Image.new("RGB", (32, 32), (10, 10, 10)).save(outside_file)
    bad_body = {"design": "../../secret.jpg", "templates": ["woven_flatlay"]}
    with pytest.raises(ApiError) as exc:
        r_project_fabric_wrap(app, {"name": "blanket_test"}, bad_body, _DummyHandler("/api/projects/blanket_test/fabric-wrap"))
    assert exc.value.status == 400
    assert "dışında" in str(exc.value)

    # 4. Gecerli API cagrısı cikti uretir ve 05_outputs/gorseller altina yazar
    ok_body = {"design": design_rel, "templates": ["woven_flatlay", "sofa_plush"], "prefix": "f01"}
    res_api = r_project_fabric_wrap(app, {"name": "blanket_test"}, ok_body, _DummyHandler("/api/projects/blanket_test/fabric-wrap"))
    assert len(res_api["outputs"]) == 2
    assert res_api["outputs"][0]["path"] == "05_outputs/gorseller/f01_woven_flatlay.jpg"
    assert (pdir / "05_outputs" / "gorseller" / "f01_woven_flatlay.jpg").is_file()
    assert (pdir / "05_outputs" / "gorseller" / "f01_sofa_plush.jpg").is_file()


def test_faz1_etsy_mute_and_target_pick(tmp_path: Path):
    import shutil
    from PIL import Image
    from studio import edit as edit_mod, etsy_export

    ws = Workspace(tmp_path)
    ws.create("etsy_mute", "minimax_h3", 896, 1120, "etsy_4_5")
    pdir = ws.dir("etsy_mute")
    Image.new("RGB", (2000, 2500), (40, 80, 120)).save(pdir / "04_assets" / "keyframes" / "k1.png")

    final_dir = pdir / edit_mod.FINAL_DIR
    final_dir.mkdir(parents=True, exist_ok=True)
    social_vid = final_dir / "etsy_mute__social__9_16.mp4"
    etsy_vid = final_dir / "etsy_mute__etsy__4_5.mp4"

    ffmpeg = shutil.which("ffmpeg")
    assert ffmpeg is not None
    # Kisa (2 sn) ama SESLI video uret — eskiden 15 sn altinda oldugu icin sesi silinmiyordu!
    subprocess.run(
        [ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=navy:s=320x400:d=2",
         "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "2",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(etsy_vid)],
        check=True,
    )
    subprocess.run(
        [ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=320x400:d=2",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", str(social_vid)],
        check=True,
    )
    # social_vid daha yeni olsa bile __etsy__ dosyasi secilmeli
    assert etsy_export._pick_project_video(pdir).name == etsy_vid.name

    exp = etsy_export.export_etsy_pack(pdir, include_square=False, include_video=True, make_zip=False)
    vmeta = exp["video"]
    assert vmeta is not None
    assert vmeta["source"].endswith("etsy_mute__etsy__4_5.mp4")
    assert vmeta["muted"] is True
    assert vmeta["has_audio"] is False


def test_faz1_voiceover_errors_and_rate_parsing(tmp_path: Path):
    import pytest
    from studio import voiceover
    from studio.project import ProjectError

    assert voiceover.parse_voice_rate(None) == 180
    assert voiceover.parse_voice_rate("210") == 210
    assert voiceover.parse_voice_rate("+10%") == 198
    assert voiceover.parse_voice_rate("-20%") == 144
    assert voiceover.parse_voice_rate("999") == 280

    with pytest.raises(ProjectError):
        voiceover.probe_audio_duration(tmp_path / "missing.wav")
    bad = tmp_path / "corrupt.wav"
    bad.write_bytes(b"not_a_real_audio_file")
    with pytest.raises(ProjectError):
        voiceover.probe_audio_duration(bad)


def test_faz1_cu_run_gate_428_and_media_plan(tmp_path: Path):
    import pytest
    from studio.lint import ApiError
    from studio.server import r_batch, r_job_start, r_run_plan

    class _RunWs:
        def __init__(self, root):
            self.ws = Workspace(root)

    ws_holder = _RunWs(tmp_path)
    ws_holder.ws.create("gate_p1", "flux3_klein", 896, 1120, "etsy_4_5")
    app = App(
        tmp_path,
        runners={
            "photo": lambda *a: {"done": [], "failed": []},
            "media": lambda *a: {"done": [], "failed": []},
        },
        doctor=_FakeDoctor([], _FakeDriver()),
        persist_jobs=False,
        enforce_run_gate=True,
    )
    app.ws = ws_holder.ws

    # 1) plan_id olmadan 428
    with pytest.raises(ApiError) as exc:
        r_job_start(app, {"name": "gate_p1", "kind": "photo"}, {}, _DummyHandler("/api/projects/gate_p1/photo"))
    assert exc.value.status == 428

    # 2) Gecerli media plan_id olustur ve tek kullanimlik oldugunu dogrula
    media_plan = r_run_plan(app, {"name": "gate_p1"}, {"kind": "media", "task": "post", "upscaler": "seedvr2", "shot_id": "s1"}, _DummyHandler("/api/projects/gate_p1/run-plan"))
    assert media_plan["kind"] == "media" and media_plan["stages"][0]["stage"] == "media"
    res = r_job_start(app, {"name": "gate_p1", "kind": "media"}, {"task": "post", "plan_id": media_plan["plan_id"]}, _DummyHandler("/api/projects/gate_p1/media"))
    assert res["kind"] == "media"

    # Ayni plan_id tekrar kullanilamaz (428)
    with pytest.raises(ApiError) as exc2:
        r_job_start(app, {"name": "gate_p1", "kind": "media"}, {"task": "post", "plan_id": media_plan["plan_id"]}, _DummyHandler("/api/projects/gate_p1/media"))
    assert exc2.value.status == 428

    # 3) Batch de plan_id ister
    with pytest.raises(ApiError) as exc3:
        r_batch(app, {}, {"kind": "photo", "projects": ["gate_p1"]}, _DummyHandler("/api/batch"))
    assert exc3.value.status == 428


def test_faz1_scene_builder_r2_policy_block_and_r11_sb1050(tmp_path: Path):
    import pytest
    from PIL import Image
    from studio.library import AssetLibrary
    from studio.project import ProjectError
    from studio.scene_builder import AssetSlotPick, SceneSpec, apply_scene_to_project, compile_scene

    ws = Workspace(tmp_path)
    ws.create("pol_proj", "minimax_h3", 896, 1120, "etsy_4_5")
    lib = AssetLibrary(tmp_path / "_lib")
    char = lib.create_asset(category="characters", name="Ayla")
    prod = lib.create_asset(
        category="products",
        name="Korumali Yapboz",
        deterministic_protection={"enabled": True, "protect_objects": ["PuzzleBoard"]},
    )
    img_p = tmp_path / "p.png"
    Image.new("RGB", (64, 64), (50, 90, 130)).save(img_p)
    lib.add_reference_from_path(prod["id"], img_p, slot="front")

    spec = SceneSpec(
        id="r2_test",
        name="R2 Test",
        pipeline_mode="direct_ref",
        target_model="minimax_h3",
        main_character=AssetSlotPick(asset_id=char["id"]),
        main_product=AssetSlotPick(asset_id=prod["id"]),
        action_prompt="Ayla holds the puzzle.",
    )
    comp = compile_scene(spec, lib)
    assert len(comp["policy_blocks"]) == 1 and "Kategori B" in comp["policy_blocks"][0]
    assert any("SB 1050" in w for w in comp["warnings"])

    with pytest.raises(ProjectError):
        apply_scene_to_project(spec, lib, ws.dir("pol_proj"), "pol_proj", enforce_protection=True)


def test_faz2_voicestudio_mock_client_and_transcribe(tmp_path: Path):
    import http.server
    import pytest
    import threading
    import wave
    import io
    from studio import voiceover
    from studio.project import ProjectError

    # 1. Kapali URL -> temiz durum + synthesize_voiceover(engine="voicestudio") hata firlatir
    st_off = voiceover.voicestudio_status("http://127.0.0.1:59991", timeout=0.3)
    assert st_off["running"] is False
    with pytest.raises(ProjectError):
        voiceover.synthesize_voiceover(
            tmp_path, "Merhaba", engine="voicestudio", voicestudio_url="http://127.0.0.1:59991",
        )

    # 2. Sahte VoiceStudio HTTP sunucusu (/v1/audio/voices, /v1/audio/speech, /v1/audio/transcriptions)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\x00" * 16000)
    wav_payload = buf.getvalue()

    class _Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            if self.path == "/v1/audio/voices":
                body = json.dumps({"voices": [{"voice_id": "v_ayla", "name": "Ayla", "language": "tr"}]}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_response(404)
                self.end_headers()

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            _ = self.rfile.read(n)
            if self.path == "/v1/audio/speech":
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(len(wav_payload)))
                self.end_headers()
                self.wfile.write(wav_payload)
            elif self.path == "/v1/audio/transcriptions":
                body = json.dumps({"segments": [{"text": "El yapımı ahşap", "start": 0.0, "end": 1.1}]}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_response(404)
                self.end_headers()

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    thr = threading.Thread(target=srv.serve_forever, daemon=True)
    thr.start()
    try:
        base_url = f"http://127.0.0.1:{srv.server_address[1]}"
        lv = voiceover.list_voices(voicestudio_url=base_url)
        assert lv["engines"]["voicestudio"] is True
        assert any(v["id"] == "v_ayla" and v["engine"] == "voicestudio" for v in lv["voices"])

        syn = voiceover.synthesize_voiceover(
            tmp_path,
            "Yeni yıl yapbozu",
            output_id="vs_48k",
            voice="v_ayla",
            engine="voicestudio",
            sample_rate=48000,
            voicestudio_url=base_url,
        )
        assert syn["engine"] == "voicestudio" and syn["sample_rate"] == 48000
        assert (tmp_path / syn["path"]).is_file()

        cues = voiceover.transcribe_audio(tmp_path / syn["path"], voicestudio_url=base_url)
        assert len(cues) == 1 and cues[0]["text"] == "El yapımı ahşap"
    finally:
        srv.shutdown()
        srv.server_close()


def test_voicestudio_pro_controls_error_parsing_and_wav_serving(tmp_path: Path):
    import http.server
    import io
    import threading
    import wave
    import pytest
    from studio import voiceover
    from studio.project import ProjectError

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\x00" * 8000)
    wav_payload = buf.getvalue()
    captured: list[dict] = []

    class _Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send_json(self, code: int, obj: dict):
            raw = json.dumps(obj).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path == "/v1/audio/voices":
                self._send_json(200, {"voices": [
                    {"id": "alloy", "name": "Alloy", "type": "preset", "language": "en"},
                    {"id": "93259111", "name": "Soner", "type": "profile", "language": "tr"},
                ]})
            elif self.path == "/health":
                self._send_json(200, {"status": "ok", "device": "mps"})
            elif self.path == "/engines/tts":
                self._send_json(200, {"active": "omnivoice"})
            elif self.path == "/engines/asr":
                self._send_json(200, {"active": "mlx-whisper"})
            elif self.path == "/models":
                self._send_json(200, {"models": [{"role": "ASR", "repo_id": "mlx-community/whisper-large-v3-mlx", "installed": True}]})
            else:
                self.send_response(404)
                self.end_headers()

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            captured.append(body)
            if body.get("voice") == "bad_long_ref":
                self._send_json(500, {"error": {"message": "ValueError: [clone_ref_too_long] Reference audio is 22.3 seconds long", "code": "server_error"}})
                return
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(wav_payload)))
            self.end_headers()
            self.wfile.write(wav_payload)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    thr = threading.Thread(target=srv.serve_forever, daemon=True)
    thr.start()
    try:
        base_url = f"http://127.0.0.1:{srv.server_address[1]}"
        lv = voiceover.list_voices(voicestudio_url=base_url)
        vs_voices = [v for v in lv["voices"] if v["engine"] == "voicestudio"]
        assert vs_voices[0]["id"] == "93259111" and vs_voices[0]["kind"] == "profile"
        assert all(v["id"] != "alloy" for v in vs_voices)
        assert lv["voicestudio"]["asr_installed"] is True
        assert lv["voicestudio"]["active_asr"] == "mlx-whisper"

        syn = voiceover.synthesize_voiceover(
            tmp_path,
            "Stüdyo kalitesinde test.",
            output_id="vs_pro",
            voice="93259111",
            lang="tr",
            engine="voicestudio",
            sample_rate=48000,
            voicestudio_url=base_url,
            speed=1.1,
            num_step=32,
            guidance_scale=2.4,
            instruct="low pitch",
            duration=8.5,
            seed=42,
            denoise=True,
            preprocess_prompt=False,
        )
        assert syn["params"]["num_step"] == 32
        assert captured[-1]["num_step"] == 32
        assert captured[-1]["guidance_scale"] == 2.4
        assert captured[-1]["speed"] == 1.1
        assert captured[-1]["instruct"] == "low pitch"
        assert captured[-1]["duration"] == 8.5
        assert captured[-1]["seed"] == 42
        assert captured[-1]["preprocess_prompt"] is False

        with pytest.raises(ProjectError) as exc_info:
            voiceover.synthesize_voiceover(
                tmp_path, "Test", voice="bad_long_ref", engine="voicestudio", voicestudio_url=base_url,
            )
        assert "20 saniyeden uzun" in str(exc_info.value)

        # Workspace.file must serve .wav audio files without 403
        ws = Workspace(tmp_path / "ws_audio")
        ws.create("aud_proj", "minimax_h3", 768, 1344, "sosyal_9_16")
        wav_file = ws.dir("aud_proj") / "04_assets" / "audio" / "clip.wav"
        wav_file.parent.mkdir(parents=True, exist_ok=True)
        wav_file.write_bytes(wav_payload)
        served = ws.file("aud_proj", "04_assets/audio/clip.wav")
        assert served == wav_file.resolve()

        # Multi-beat parenthetical emotion scripting on VoxCPM2
        assert "excited" in (voiceover.translate_emotion_cue("heyecanlı, enerjik") or "")
        segs = voiceover.parse_directed_segments(
            "(fısıldayarak) Yakından bakın (4:5)...\n(heyecanlı, coşkulu) İşte yeni koleksiyon!"
        )
        assert len(segs) == 2
        assert "whisper" in (segs[0][0] or "") and "(4:5)" in segs[0][1]
        assert "excited" in (segs[1][0] or "") and "koleksiyon" in segs[1][1]

        before_n = len(captured)
        multi = voiceover.synthesize_voiceover(
            tmp_path,
            "(fısıldayarak) Yakından bakın.\n(heyecanlı) İşte yeni koleksiyon!",
            output_id="vox_multi",
            voice="93259111",
            lang="tr",
            engine="voicestudio",
            model="voxcpm2",
            sample_rate=48000,
            num_step=20,
            voicestudio_url=base_url,
        )
        assert multi["model"] == "voxcpm2" and multi["segments"] == 2
        assert len(captured) - before_n == 2
        assert captured[-2]["model"] == "voxcpm2" and "whisper" in captured[-2]["instruct"]
        assert captured[-1]["model"] == "voxcpm2" and "excited" in captured[-1]["instruct"]
        assert multi["duration_s"] >= 1.1  # 0.5s + 0.16s pause + 0.5s

        # Without a real voice profile, VoxCPM2 must NOT split into multiple requests (prevents random speaker drift)
        before_single = len(captured)
        single = voiceover.synthesize_voiceover(
            tmp_path,
            "(fısıldayarak) Yakından bakın.\n(heyecanlı) Hemen tıklayın!",
            output_id="vox_no_prof",
            voice="default",
            lang="tr",
            engine="voicestudio",
            model="voxcpm2",
            sample_rate=48000,
            voicestudio_url=base_url,
        )
        assert single["segments"] == 1
        assert len(captured) - before_single == 1
        assert "(" not in captured[-1]["input"]
        assert "whisper" in (captured[-1].get("instruct") or "")
    finally:
        srv.shutdown()
        srv.server_close()


def test_breeze_tts_client_pcm_profiles_and_vocal_events(tmp_path: Path, monkeypatch):
    import http.server
    import sqlite3
    import threading
    import wave
    import pytest
    from studio import voiceover
    from studio.project import ProjectError

    # Temp OmniVoice DB + reference wav
    ov_dir = tmp_path / "omnivoice"
    voices_dir = ov_dir / "voices"
    voices_dir.mkdir(parents=True)
    ref_wav = voices_dir / "p_soner.wav"
    with wave.open(str(ref_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(b"\x10\x00" * 12000)
    ref_notxt = voices_dir / "p_notxt.wav"
    ref_notxt.write_bytes(ref_wav.read_bytes())

    db_path = ov_dir / "omnivoice.db"
    con = sqlite3.connect(str(db_path))
    con.execute(
        "CREATE TABLE voice_profiles (id TEXT PRIMARY KEY, name TEXT, ref_audio_path TEXT, "
        "ref_text TEXT, language TEXT, is_demo INTEGER, created_at REAL)"
    )
    con.execute(
        "INSERT INTO voice_profiles VALUES ('p_soner', 'Soner', 'p_soner.wav', 'Merhaba benim adım Soner.', 'Auto', 0, 200.0)"
    )
    con.execute(
        "INSERT INTO voice_profiles VALUES ('p_notxt', 'Ali', 'p_notxt.wav', '', 'Auto', 0, 100.0)"
    )
    con.commit()
    con.close()

    monkeypatch.setenv("STUDIO_OMNIVOICE_DIR", str(ov_dir))
    monkeypatch.setenv("STUDIO_BREEZE_DIR", str(tmp_path / "empty_breeze"))

    # 0.5s 24kHz mono s16le PCM payload
    pcm_payload = (b"\x20\x01" * 12000)
    captured_raw: list[bytes] = []

    class _BreezeHandler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            if self.path == "/health":
                raw = json.dumps({"status": "ok", "sample_rate": 24000, "device": "mps:0", "dtype": "bfloat16"}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
            else:
                self.send_response(404)
                self.end_headers()

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n)
            captured_raw.append(body)
            self.send_response(200)
            self.send_header("Content-Type", "audio/pcm")
            self.send_header("X-Sample-Rate", "24000")
            self.send_header("Content-Length", str(len(pcm_payload)))
            self.end_headers()
            self.wfile.write(pcm_payload)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _BreezeHandler)
    thr = threading.Thread(target=srv.serve_forever, daemon=True)
    thr.start()
    try:
        base_url = f"http://127.0.0.1:{srv.server_address[1]}"
        lv = voiceover.list_voices(voicestudio_url="http://127.0.0.1:59992", breeze_tts_url=base_url)
        assert lv["engines"]["breeze_tts"] is True
        assert lv["breeze_tts"]["device"] == "mps:0"
        bz_voices = [v for v in lv["voices"] if v["engine"] == "breeze_tts"]
        assert any(v["id"] == "design" for v in bz_voices)
        assert any(v["id"] == "p_soner" and v["has_ref_text"] is True for v in bz_voices)
        assert any(v["id"] == "p_notxt" and v["has_ref_text"] is False for v in bz_voices)

        # 1. Voice Design (no reference): native Turkish instruction kept intact, (sigh) preserved, single request
        r_design = voiceover.synthesize_voiceover(
            tmp_path,
            "(heyecanlı) Sıradan hediyeleri unut! (sigh) Hemen tıkla!",
            output_id="bz_design",
            voice="design",
            engine="breeze_tts",
            sample_rate=48000,
            breeze_tts_url=base_url,
            instruct="Sıcak ve enerjik genç kadın reklam sesi.",
            seed=77,
        )
        assert r_design["engine"] == "breeze_tts" and r_design["segments"] == 1
        assert r_design["sample_rate"] == 48000 and r_design["params"]["guidance_scale"] == 4.0
        body_text = captured_raw[-1].decode("utf-8", errors="replace")
        assert "Sıcak ve enerjik genç kadın reklam sesi." in body_text
        assert "(sigh)" in body_text
        assert "(heyecanlı)" not in body_text.split('name="text"', 1)[1].split("----StudioBreeze", 1)[0]
        assert 'name="ref_audio"' not in body_text

        # 2. Cloned Profile (Soner) with multi-beat direction + vocal event
        before_n = len(captured_raw)
        r_clone = voiceover.synthesize_voiceover(
            tmp_path,
            "(fısıldayarak) Yakından bak. (sigh)\n(heyecanlı) Hemen tıkla!",
            output_id="bz_clone",
            voice="Soner",
            engine="breeze_tts",
            sample_rate=48000,
            breeze_tts_url=base_url,
            seed=42,
        )
        assert r_clone["segments"] == 2 and r_clone["voice"] == "Soner"
        assert len(captured_raw) - before_n == 2
        seg1 = captured_raw[-2].decode("utf-8", errors="replace")
        seg2 = captured_raw[-1].decode("utf-8", errors="replace")
        assert "Merhaba benim adım Soner." in seg1 and 'name="ref_audio"' in seg1
        assert "(sigh)" in seg1 and "fısıldayarak" in seg1
        assert "heyecanlı" in seg2 and 'name="ref_audio"' in seg2

        # 3. Profile without ref_text fails cleanly with clear Turkish guidance
        with pytest.raises(ProjectError) as exc_info:
            voiceover.synthesize_voiceover(
                tmp_path, "Test", voice="Ali", engine="breeze_tts", breeze_tts_url=base_url,
            )
        assert "transkript" in str(exc_info.value).lower()

        # 4. Timed multi-cue timeline synthesis with exact silence padding & overlap detection
        tl = voiceover.synthesize_voiceover_timeline(
            tmp_path,
            [
                {"id": "c1", "start_s": 0.5, "text": "Sıradan hediyeleri unut!", "instruct": "Heyecanlı konuş."},
                {"id": "c2", "start_s": 2.0, "text": "En güzel anın parça parça birleşsin."},
                {"id": "c3", "start_s": 4.0, "text": "Hemen linke tıkla!"},
            ],
            output_id="reklam_tl",
            total_duration_s=6.0,
            voice="Soner",
            engine="breeze_tts",
            sample_rate=48000,
            breeze_tts_url=base_url,
            seed=100,
        )
        assert tl["engine"] == "breeze_tts" and tl["segments"] == 3
        assert abs(tl["duration_s"] - 6.0) < 0.05
        assert tl["overlaps"] == [] and tl["warnings"] == []
        assert len(tl["timeline"]) == 3
        assert tl["timeline"][0]["start_s"] == 0.5 and tl["timeline"][0]["end_s"] == 1.0
        assert tl["timeline"][1]["start_s"] == 2.0 and tl["timeline"][2]["start_s"] == 4.0

        # Verify exact digital silence in gap (0.0-0.4s and 1.1-1.9s) and non-zero speech in cue region (0.6-0.9s)
        import array
        tl_wav = tmp_path / tl["path"]
        with wave.open(str(tl_wav), "rb") as wf:
            assert wf.getframerate() == 48000 and wf.getnchannels() == 1
            pcm_all = array.array("h")
            pcm_all.frombytes(wf.readframes(wf.getnframes()))
        assert max(abs(x) for x in pcm_all[: int(0.4 * 48000)]) == 0
        assert max(abs(x) for x in pcm_all[int(0.6 * 48000) : int(0.9 * 48000)]) > 0
        assert max(abs(x) for x in pcm_all[int(1.2 * 48000) : int(1.8 * 48000)]) == 0
        assert max(abs(x) for x in pcm_all[int(2.1 * 48000) : int(2.4 * 48000)]) > 0

        # Overlap warning + auto-extend when speech runs past requested total_duration_s
        tl_ov = voiceover.synthesize_voiceover_timeline(
            tmp_path,
            [
                {"id": "o1", "start_s": 0.2, "text": "Birinci satır."},
                {"id": "o2", "start_s": 0.4, "text": "Çakışan ikinci satır."},
            ],
            output_id="reklam_ov",
            total_duration_s=0.6,
            voice="Soner",
            engine="breeze_tts",
            sample_rate=48000,
            breeze_tts_url=base_url,
            seed=200,
        )
        assert len(tl_ov["overlaps"]) == 1
        assert tl_ov["duration_s"] >= 1.0  # extended so speech is never chopped
        assert voiceover.fast_audio_duration(tl_wav) == tl["duration_s"]

        # Turkish TTS pronunciation normalization (hatira -> hâtıra, etc.) without touching ambiguous words
        norm_sample = voiceover.normalize_turkish_tts_text(
            "Hatıra ve hatıraya dönüşen hikaye ile mekan; hala ve kar değişmez (sigh)."
        )
        assert "Hâtıra" in norm_sample
        assert "hâtıraya" in norm_sample
        assert "hikâye" in norm_sample
        assert "mekân" in norm_sample
        assert "hala ve kar" in norm_sample
        assert "(sigh)" in norm_sample

        # Verify sent Breeze payload receives normalized 'hâtıra' when lang='tr'
        voiceover.synthesize_voiceover(
            tmp_path,
            "Kalıcı bir hatıraya dönüşsün.",
            output_id="bz_tr_norm",
            voice="design",
            lang="tr",
            engine="breeze_tts",
            breeze_tts_url=base_url,
            seed=99,
        )
        norm_body = captured_raw[-1].decode("utf-8", errors="replace")
        assert "haatıraya" in norm_body

        # Edge padding adds silence margin to flush real audio without disturbing quiet margins
        import struct
        edge_wav = tmp_path / "edge_clipped.wav"
        sine_raw = b"".join(struct.pack("<h", 8000 if (i % 4 < 2) else -8000) for i in range(4800))  # 0.1s flush
        with wave.open(str(edge_wav), "wb") as ew:
            ew.setnchannels(1); ew.setsampwidth(2); ew.setframerate(48000); ew.writeframes(sine_raw)
        voiceover._ensure_wav_padding(edge_wav, lead_s=0.08, tail_s=0.14)
        padded_dur = voiceover.probe_audio_duration(edge_wav)
        assert padded_dur >= 0.30

        # Workspace._assets exposes duration_s on audio files
        ws_aud = Workspace(tmp_path / "ws_tl_dur")
        ws_aud.create("tl_proj", "minimax_h3", 768, 1344, "sosyal_9_16")
        dst_aud = ws_aud.dir("tl_proj") / "04_assets" / "audio" / "demo_tl.wav"
        dst_aud.parent.mkdir(parents=True, exist_ok=True)
        dst_aud.write_bytes(tl_wav.read_bytes())
        det = ws_aud.detail("tl_proj")
        aud_items = det["assets"]["audio"]
        assert len(aud_items) == 1 and abs(aud_items[0]["duration_s"] - 6.0) < 0.05
    finally:
        srv.shutdown()
        srv.server_close()


def test_faz2_c13a_edit_targets_ducking_ass_and_colab_guard(tmp_path: Path):
    import shutil
    import pytest
    from studio import colab_media, edit as edit_mod
    from studio.project import Project, ProjectError, load_project

    ffmpeg = shutil.which("ffmpeg")
    assert ffmpeg is not None
    ws = Workspace(tmp_path)
    ws.create("c13_proj", "minimax_h3", 768, 1344, "sosyal_9_16")
    pdir = ws.dir("c13_proj")
    (pdir / "04_assets" / "audio").mkdir(parents=True, exist_ok=True)

    # 1.5 sn sentetik video + 1 sn dis ses + 2 sn muzik
    clip_p = pdir / "05_outputs" / "renders" / "s1.mp4"
    clip_p.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=navy:s=192x336:d=1.5",
         "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "1.5",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(clip_p)],
        check=True,
    )
    vo_p = pdir / "04_assets" / "audio" / "vo.wav"
    mus_p = pdir / "04_assets" / "audio" / "bgm.wav"
    subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1.2", "-ar", "48000", str(vo_p)], check=True)
    subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=2.0", "-ar", "48000", str(mus_p)], check=True)

    # Eski project.json (yeni alanlar olmadan) geriye uyumlu yuklenmeli
    proj = load_project(pdir)
    assert proj.edit is None
    raw = json.loads((pdir / "project.json").read_text(encoding="utf-8"))
    raw["shots"] = [{"id": "s1", "mode": "i2v", "first": "04_assets/keyframes/s1.png", "prompt": "Slow pan"}]
    (pdir / "04_assets" / "keyframes" / "s1.png").write_bytes(b"png")
    (pdir / "project.json").write_text(json.dumps(raw), encoding="utf-8")
    proj = load_project(pdir)

    # Filter grafiginde sidechaincompress + loudnorm=-14 + ass kontrolu
    ass_p = edit_mod.build_ass_subtitles([{"text": "Türkçe altyazı test", "start": 0.0, "end": 1.0}], tmp_path / "t.ass", 720, 1280)
    assert "Style: Default,Arial" in ass_p.read_text(encoding="utf-8")
    cmd = edit_mod.build_command(
        [edit_mod.Clip(clip_p, 1.5, True, "s1")],
        tmp_path / "social_cmd.mp4",
        720,
        1280,
        24,
        edit_mod.normalize_options(None),
        music=mus_p,
        voice_track=vo_p,
        subtitle_ass=ass_p,
        loudnorm_lufs=-14.0,
    )
    fc = cmd[cmd.index("-filter_complex") + 1]
    assert "sidechaincompress" in fc and "loudnorm=I=-14" in fc and "ass=" in fc

    # Gercek ffmpeg uctan uca cift hedef (etsy + social)
    rec = edit_mod.edit_project(
        pdir,
        proj,
        {
            "targets": ["etsy", "social"],
            "aspects": ["4:5", "9:16"],
            "music": "bgm.wav",
            "voiceover": {"engine": "file", "lines": [{"id": "l1", "text": "Güzel dokuma", "file": "vo.wav"}]},
            "captions": {"enabled": True, "timing": "lines", "burn_in": True},
        },
    )
    by_t = {o["target"]: o for o in rec["outputs"]}
    assert set(by_t) == {"etsy", "social"}
    etsy_dur, etsy_aud = edit_mod.probe(pdir / edit_mod.FINAL_DIR / by_t["etsy"]["file"])
    soc_dur, soc_aud = edit_mod.probe(pdir / edit_mod.FINAL_DIR / by_t["social"]["file"])
    assert etsy_aud is False and etsy_dur <= 15.0
    assert soc_aud is True and soc_dur >= 1.2 and (by_t["social"]["width"], by_t["social"]["height"]) == (768, 1344)

    # Colab remote edit yeni C13a alanlariyla reddedilmeli
    with pytest.raises(ProjectError):
        colab_media._prepare_task(pdir, {"task": "edit", "edit_options": {"targets": ["social"]}})


def test_faz3_minimax_h3_latent_upscaler_hybrid_and_director(tmp_path):
    import shutil
    import subprocess
    from studio import bundle, director
    from studio.adapters import minimax_h3 as h3
    from studio.project import Project

    proj = Project.model_validate({
        "project": "h3_up",
        "model": "minimax_h3",
        "width": 1024,
        "height": 1280,
        "components": ["fl2va", "ref2va", "hybrid_unet", "latent_upscaler", "regenerate_2k", "realism_people", "turbo_8step"],
        "shots": [{"id": "h1", "mode": "ref", "ref": "box.png", "preset": "fast", "prompt": "the box from <Picture 1>"}],
    })
    assert h3.validate(proj) == []
    assert h3.effective_profile(proj) == "hybrid-40"
    # Hybrid-40'ta UNet tekil indirilmeli + latent_upscaler, regenerate_2k ve realism_people eklenmeli
    files = h3.files_for("hybrid-40", proj, proj.shots)
    paths = [f["path"] for f in files]
    dests = [f.get("dest", f["path"]) for f in files]
    assert len(dests) == len(set(dests))
    assert any("minimax_h3_hybrid_fl2va_ref2va_b25-49-int8.safetensors" in x for x in paths)
    assert any("minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors" in x for x in paths)
    assert any("minimax_h3_open_regenerate_2k_refiner_rank_16_bf16.safetensors" in x for x in paths)
    assert any("h3-realism-people-t2v-i2v-r2v.safetensors" in x for x in paths)

    g = h3.build_job(proj, proj.shots[0], "hybrid-40", {"ref": "box.png"})
    assert g["80"] == {"class_type": "LatentUpscaleModelLoader", "inputs": {"model_name": "minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors"}}
    assert g["81"] == {"class_type": "MiniMaxH3LatentUpscaleWithModel", "inputs": {"model": ["80", 0], "samples": ["11", 1], "width": 1024, "height": 1280}}
    assert g["85"] == {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["22", 0], "lora_name": "minimax_h3_open_regenerate_2k_refiner_rank_16_bf16.safetensors", "strength_model": 0.85}}
    assert g["90"]["inputs"]["width"] == 1024 and g["90"]["inputs"]["height"] == 1280  # Pass 2 tam cozunurluk kosullamasi
    assert g["90"]["inputs"]["ref_images.ref_image_0"] == ["5", 0]
    assert g["86"] == {"class_type": "BasicGuider", "inputs": {"model": ["85", 0], "conditioning": ["90", 0]}}
    assert g["82"]["inputs"]["model"] == ["85", 0]
    assert g["84"]["class_type"] == "SamplerCustomAdvanced"
    assert g["84"]["inputs"]["guider"] == ["86", 0]
    assert g["12"]["inputs"]["samples"] == ["84", 0]
    assert g["6"]["inputs"]["width"] == 512 and g["6"]["inputs"]["height"] == 640  # Pass 1 yari cozunurluk
    assert g["22"]["inputs"]["lora_name"] == "h3-realism-people-t2v-i2v-r2v.safetensors"
    assert "r34l1sm" in g["6"]["inputs"]["prompt"]

    # AudioLock + Latent x2 + Regenerate-2K: Pass 2 yeniden AudioLock uygular, temiz model uzerinden gider ve denoise <= 0.20 tutulur
    g_al_up = h3.build_graph(
        prompt="Person from <Picture 1> speaks <d>[Turkish] Merhaba</d>",
        weights={
            "unet": "minimax_h3_hybrid_fl2va_ref2va_b25-49-int8.safetensors",
            "clip": "qwen3vl_32b_minimax_h3_int8_convrot.safetensors",
            "video_vae": "minimax_h3_video_vae_fp16.safetensors",
            "audio_vae": "minimax_h3_audio_vae_fp32.safetensors",
        },
        reference=True,
        ref_image="person.png",
        width=768,
        height=1344,
        steps=8,
        latent_upscaler="minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors",
        regenerate_lora="minimax_h3_open_regenerate_2k_refiner_rank_16_bf16.safetensors",
        audio_lock_file="voice.wav",
    )
    assert g_al_up["81"]["inputs"]["samples"] == ["11", 1]
    assert g_al_up["85"]["inputs"]["model"] == ["1", 0]
    assert g_al_up["89"] == {
        "class_type": "MiniMaxH3NativeAudioLock",
        "inputs": {"model": ["85", 0], "av_latent": ["81", 0], "audio_vae": ["4", 0], "audio": ["87", 0]},
    }
    assert g_al_up["90"]["inputs"]["width"] == 768 and g_al_up["90"]["inputs"]["height"] == 1344
    assert g_al_up["90"]["inputs"]["ref_images.ref_image_0"] == ["5", 0]
    assert g_al_up["86"] == {"class_type": "BasicGuider", "inputs": {"model": ["89", 0], "conditioning": ["90", 0]}}
    assert g_al_up["82"]["inputs"]["model"] == ["89", 0]
    assert g_al_up["82"]["inputs"]["denoise"] <= 0.20
    assert g_al_up["84"]["inputs"]["latent_image"] == ["89", 1]

    # AudioLock: ozel node yalniz audio_lock=True iken eklenir, CreateVideo.audio -> ["88", 2] ve VAEDecodeAudio yok
    assert h3.install_for("hybrid-40", proj, proj.shots)["custom_nodes"] == []
    pdir = tmp_path / "h3_audio_proj"
    (pdir / "04_assets" / "references").mkdir(parents=True)
    (pdir / "04_assets" / "audio").mkdir(parents=True)
    from PIL import Image
    Image.new("RGB", (64, 64), (10, 20, 30)).save(pdir / "04_assets" / "references" / "box.png")
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        subprocess.run(
            [ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=6.0",
             str(pdir / "04_assets" / "audio" / "song.wav")],
            check=True,
        )
        proj_al = Project.model_validate({
            "project": "h3_al",
            "model": "minimax_h3",
            "width": 768,
            "height": 1344,
            "components": ["fl2va", "ref2va", "hybrid_unet", "turbo_8step"],
            "shots": [{"id": "s1", "mode": "ref", "ref": "box.png", "audio": "song.wav", "audio_lock": True,
                       "preset": "fast", "prompt": "a person from <Picture 1> singing"}],
        })
        assert h3.validate(proj_al) == []
        plan = bundle.make_plan(pdir, proj_al)
        assert plan.profile == "hybrid-40"
        cfg = plan.run_config()
        assert any("ComfyUI-H3-NativeAudioLock" in n["url"] for n in cfg["install"]["custom_nodes"])
        jg = cfg["jobs"][0]["graph"]
        assert jg["87"] == {"class_type": "LoadAudio", "inputs": {"audio": "song.wav"}}
        assert jg["88"]["class_type"] == "MiniMaxH3NativeAudioLock"
        assert jg["14"]["inputs"]["audio"] == ["88", 2]
        assert "13" not in jg
        # 6.0 sn * 24 fps = 144 -> 5 + 17*9 = 158 (veya ust yuvarlama)
        assert jg["6"]["inputs"]["length"] >= 141 and (jg["6"]["inputs"]["length"] - 5) % 17 == 0

    hp = director.compose_h3_director_prompt(
        subject_definitions="@product oak puzzle",
        summary="Slow orbit around puzzle",
        detailed_description="[Shot 1] Camera glides gently.",
    )
    assert "subject_definitions:" in hp and "retention_analysis:" in hp and "non_diegetic_music: N/A" in hp


def test_faz4_sam2_occluder_and_beat_sync(tmp_path):
    import shutil
    import subprocess
    from PIL import Image
    from studio import edit_beats, video_composite
    from studio.remote import media_worker

    # 1) SAM2 Occluder subtraction: urun kirmizi (Blender), arka plan mavi (AI), on planda yesil el (AI + occluder)
    ai_img = Image.new("RGB", (64, 64), (20, 40, 200))
    # El bolgesi (sag yari) -> yesil
    for x in range(32, 64):
        for y in range(64):
            ai_img.putpixel((x, y), (30, 210, 60))
    beauty_img = Image.new("RGB", (64, 64), (220, 30, 30))
    mask_img = Image.new("L", (64, 64), 255)
    occ_img = Image.new("L", (64, 64), 0)
    for x in range(32, 64):
        for y in range(64):
            occ_img.putpixel((x, y), 255)

    out = video_composite._blend_frame_product(
        ai_img,
        beauty_img,
        mask_img,
        video_composite._TemporalLightState(),
        occluder_l=occ_img,
        relight=False,
        grain=0.0,
        align_subpixel=False,
    )
    # Sol taraf (urun) kirmizi, sag taraf (el = occluder) yesil kalmali!
    assert out.getpixel((10, 32))[0] > 170
    assert out.getpixel((50, 32))[1] > 160

    # 2) Beat sync: kesim noktasini yakin müzik vurusuna kisaltarak oturtur + yerlesik DSP tespit testi
    aligned = edit_beats.align_clip_durations_to_beats([4.0, 4.0, 4.0], [1.2, 3.7, 7.45, 11.0])
    assert aligned[0] == 3.7 and abs((aligned[0] + aligned[1]) - 7.45) < 0.01 and aligned[2] == 4.0

    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        assert edit_beats.beats_available() is True
        # 120 BPM (her 0.5 sn'de bir vurmalı darbe) sentetik WAV üretip dahili DSP ile test et
        beat_wav = tmp_path / "beats_120bpm.wav"
        subprocess.run(
            [ffmpeg, "-y", "-v", "error", "-f", "lavfi",
             "-i", "aevalsrc=0.8*sin(2*PI*220*t)*exp(-40*mod(t\\,0.5)):d=4.0:s=22050",
             str(beat_wav)],
            check=True,
        )
        detected = edit_beats.detect_beats(beat_wav)
        assert len(detected) >= 4

        # 3) Colab media_worker.run_composite occluder_mask destegi (ffmpeg ile 4 kare test)
        root = tmp_path / "mw_occ"
        out_dir = root / "out"
        root.mkdir()
        out_dir.mkdir()
        ai_img.save(root / "ai.png")
        beauty_img.save(root / "beauty.png")
        mask_img.save(root / "mask.png")
        occ_img.save(root / "occ.png")
        subprocess.run(
            [ffmpeg, "-y", "-v", "error", "-loop", "1", "-t", "0.25", "-i", str(root / "ai.png"),
             "-r", "16", "-pix_fmt", "yuv420p", str(root / "clip.mp4")],
            check=True,
        )
        st = media_worker.Status(root, "comp1", "composite")
        res = media_worker.run_composite(
            {
                "clip": "clip.mp4", "beauty": "beauty.png", "mask": "mask.png",
                "occluder_mask": "occ.png", "relight": False, "grain": 0.0,
            },
            root, out_dir, st,
        )
        assert (out_dir / "output.mp4").is_file() and res["frames"] >= 1
        # Ilk kareyi cikartip sag yari (occluder) yesil, sol yari kirmizi kaldigini dogrula
        chk_png = root / "chk.png"
        subprocess.run([ffmpeg, "-y", "-v", "error", "-i", str(out_dir / "output.mp4"), "-frames:v", "1", str(chk_png)], check=True)
        chk = Image.open(chk_png).convert("RGB")
        assert chk.getpixel((10, 32))[0] > 160
        assert chk.getpixel((50, 32))[1] > 150


def test_settings_ui_mode_validation():
    import pytest
    from studio import settings

    assert settings.DEFAULTS["ui_mode"] == "simple"
    assert settings.validate({"ui_mode": "simple"}) == {"ui_mode": "simple"}
    assert settings.validate({"ui_mode": "PRO"}) == {"ui_mode": "pro"}
    with pytest.raises(ValueError, match="ui_mode"):
        settings.validate({"ui_mode": "invalid_mode"})


def test_g4_blackwell_specs_and_settings_validation():
    import pytest
    from studio import estimate, optimizer, photo, server, settings
    from studio.remote import bootstrap as rboot

    assert photo.bucket_for_gpu("G4") == "40"
    assert estimate.rate_for("G4") == 9.0
    assert optimizer.GPU_TIERS["G4"]["vram_gb"] == 96
    assert optimizer.GPU_TIERS["G4"]["native_fp8"] is True
    assert optimizer.GPU_TIERS["G4"]["optix_rt"] is True

    assert optimizer.gpu_architecture("NVIDIA RTX PRO 6000 Blackwell") == "hopper"
    assert optimizer.gpu_architecture("G4") == "hopper"
    assert "fp8_matrix_mult" in optimizer.gpu_fast_flags("NVIDIA RTX PRO 6000", "wan22")
    assert "fp8_matrix_mult" in rboot.gpu_fast_flags("NVIDIA RTX PRO 6000", "wan22")

    assert settings.DEFAULTS["fallback_gpu"] == "G4"
    assert settings.validate({"generate_gpu": "g4", "fallback_gpu": "a100"}) == {
        "generate_gpu": "G4",
        "fallback_gpu": "A100",
    }
    assert settings.validate({"fallback_gpu": "none"}) == {"fallback_gpu": None}
    assert settings.validate({"fallback_gpu": ""}) == {"fallback_gpu": None}
    with pytest.raises(ValueError, match="yedek kart"):
        settings.validate({"fallback_gpu": "RTX9999"})

    # Maliyet korumasi: A100 <-> G4 otomatik yedek acik; ucuz T4 isi sessizce G4'e sicramaz
    assert server._resolve_fallback_gpus({}, {"fallback_gpu": "G4"}, "A100") == ["G4"]
    assert server._resolve_fallback_gpus({}, {"fallback_gpu": "A100"}, "G4") == ["A100"]
    assert server._resolve_fallback_gpus({}, {"fallback_gpu": "G4"}, "T4") == []
    assert server._resolve_fallback_gpus({"fallback_gpu": "L4"}, {"fallback_gpu": "G4"}, "T4") == ["L4"]
    assert server._resolve_fallback_gpus({"fallback_gpu": None}, {"fallback_gpu": "G4"}, "A100") == []


def test_open_session_fallback_a100_to_g4_and_vram_guard():
    import pytest
    from studio.colab import ColabError, SessionStatus
    from studio.orchestrator import eligible_fallback_gpus, open_session

    assert eligible_fallback_gpus("A100", ["T4", "L4", "G4", "A100"]) == ["G4"]
    assert eligible_fallback_gpus("G4", ["A100", "L4", "T4"]) == ["A100"]
    assert eligible_fallback_gpus("L4", ["T4", "G4"]) == ["G4"]

    # 1) A100 yogun -> aninda G4 yedegine gecer
    class BusyA100:
        def __init__(self):
            self.tried: list[str] = []

        def new(self, name, gpu="A100", high_mem=True):
            self.tried.append(gpu)
            if gpu == "A100":
                raise ColabError("A100 su an musait degil (Colab 'Service Unavailable' dondurdu).")
            return SessionStatus(name, "ep", "NVIDIA RTX PRO 6000 Blackwell", "High-RAM", False, "ok")

    drv, logs, phases = BusyA100(), [], []
    info = open_session(
        drv, "s-test", "A100", True, logs.append, lambda p, m: phases.append((p, m)),
        None, wait_capacity_s=0, fallback_gpus=["T4", "G4"],
    )
    assert drv.tried == ["A100", "G4"]
    assert info.requested_gpu == "G4"
    assert any("yedek kart G4" in x for x in logs)

    # 2) Kapasite disi hata (orn. yetki) yedek karta gecmeden aninda yukari cikar
    class AuthFail:
        def __init__(self):
            self.tried: list[str] = []

        def new(self, name, gpu="A100", high_mem=True):
            self.tried.append(gpu)
            raise ColabError("oturum acilamadi: token expired")

    auth_drv = AuthFail()
    with pytest.raises(ColabError, match="token expired"):
        open_session(auth_drv, "s-auth", "A100", True, lambda *_: None, lambda *_: None, None, fallback_gpus=["G4"])
    assert auth_drv.tried == ["A100"]

    # 3) Her iki kart da ilk turda doluysa bekleyip ikinci turda G4 ile baglanir
    class BothBusyOnce:
        def __init__(self):
            self.tried: list[str] = []

        def new(self, name, gpu="A100", high_mem=True):
            self.tried.append(gpu)
            if len(self.tried) <= 3:
                raise ColabError(f"{gpu} su an musait degil (Colab 'Service Unavailable' dondurdu).")
            return SessionStatus(name, "ep", "NVIDIA RTX PRO 6000 Blackwell", "High-RAM", False, "ok")

    drv2 = BothBusyOnce()
    info2 = open_session(
        drv2, "s-retry", "A100", True, lambda *_: None, lambda *_: None,
        None, wait_capacity_s=5, retry_every_s=0.01, fallback_gpus=["G4"],
    )
    assert drv2.tried == ["A100", "G4", "A100", "G4"]
    assert info2.requested_gpu == "G4"


def test_human_ref_handles_compilation_and_validation():
    from studio import photo
    from studio.adapters import flux3_klein, minimax_h3 as h3
    from studio.project import Photo, Project, Shot, slugify_ref_handle

    assert slugify_ref_handle("Şömine 1") == "@şömine1"
    assert slugify_ref_handle("Ali Ku") == "@aliku"
    assert slugify_ref_handle("Çağrı 1") == "@çağrı1"
    assert slugify_ref_handle("01_elena_yuz.png") == "@elena_yuz"

    # Unique collision suffix
    used = {"@aliku"}
    assert slugify_ref_handle("Ali Ku", used) == "@aliku2"

    # MiniMax-H3 ref2va accepts @handle in validate() and compiles @handle -> <Picture slot>
    proj_v = Project.model_validate({
        "project": "handle_vid",
        "model": "minimax_h3",
        "width": 768,
        "height": 1344,
        "components": ["fl2va", "ref2va", "hybrid_unet"],
        "shots": [{
            "id": "s1",
            "mode": "ref",
            "ref": "04_assets/references/01_elena_yuz.png",
            "refs": ["04_assets/references/05_somine.png"],
            "ref_handles": {
                "04_assets/references/01_elena_yuz.png": "@aliku",
                "04_assets/references/05_somine.png": "@şömine1",
            },
            "prompt": "@aliku sits warmly in front of @şömine1.",
        }],
    })
    assert h3.validate(proj_v) == []
    compiled_v = h3.remap_sticky_tags(proj_v.shots[0].prompt, proj_v.shots[0])
    assert "<Picture 1> sits warmly in front of <Picture 2>." == compiled_v

    # Photo validation & compilation with human @handles
    proj_p = Project.model_validate({
        "project": "handle_img",
        "model": "ltx25",
        "photo_model": "flux3_klein",
        "width": 1024,
        "height": 1024,
        "photos": [{
            "id": "p1",
            "layout": "04_assets/references/room.png",
            "refs": ["04_assets/references/hero.png"],
            "ref_handles": {
                "04_assets/references/room.png": "@şömine1",
                "04_assets/references/hero.png": "@çağrı1",
            },
            "prompt": "@çağrı1 stands inside @şömine1 in warm daylight.",
        }],
    })
    assert flux3_klein.validate(proj_p) == []
    compiled_p = photo.compile_sticky_ref_tags(proj_p.photos[0])
    assert "<ref_image_1> stands inside <ref_image_0> in warm daylight." == compiled_p.prompt


def test_multi_agent_links_and_mcp_plan_run(tmp_path):
    import json
    import types
    from PIL import Image
    from studio.agent_links import AgentLinks, SKILL_NAMES, bundled_skills
    from studio.mcp_server import Tools, call_tool
    from studio.server import Workspace

    # 1. Bundled 4 modular skills exist and contain key guidance
    skills = bundled_skills()
    assert tuple(skills.keys()) == SKILL_NAMES
    assert "estimate_plan" in skills["colab-video-studio"]
    assert "audio_lock" in skills["colab-video-director"]
    assert "apply_room_acoustics" in skills["colab-video-director"]
    assert "flux3_klein" in skills["colab-photo-studio"]
    assert "3×1×2" in skills["colab-tiktok-ugc"]

    # 2. AgentLinks safely connects Claude, Codex, and Antigravity preserving existing configs
    fake_home = tmp_path / "home"
    (fake_home / ".codex").mkdir(parents=True)
    (fake_home / ".codex" / "config.toml").write_text('model = "gpt-5.4"\n', encoding="utf-8")
    (fake_home / ".gemini" / "antigravity").mkdir(parents=True)
    (fake_home / ".gemini" / "antigravity" / "mcp_config.json").write_text(
        json.dumps({"mcpServers": {"magic": {"command": "node", "args": ["magic.js"]}}}),
        encoding="utf-8",
    )
    ws_dir = tmp_path / "projects"
    ws_dir.mkdir()
    seen_cmds = []

    def fake_run(cmd, timeout):
        seen_cmds.append(cmd)
        return types.SimpleNamespace(returncode=0, stdout="ok", stderr="")

    links = AgentLinks(ws_dir, home=fake_home, run=fake_run)
    res = links.connect(["codex", "antigravity"])
    assert res["results"]["codex"]["mcp_registered"] is True
    assert res["results"]["antigravity"]["mcp_registered"] is True

    # Idempotent second connect should not duplicate Codex TOML block
    links.connect(["codex", "antigravity"])
    codex_toml = (fake_home / ".codex" / "config.toml").read_text(encoding="utf-8")
    assert 'model = "gpt-5.4"' in codex_toml
    assert codex_toml.count("[mcp_servers.colab-video-studio]") == 1

    ag_cfg = json.loads((fake_home / ".gemini" / "antigravity" / "mcp_config.json").read_text(encoding="utf-8"))
    assert "magic" in ag_cfg["mcpServers"]
    assert "colab-video-studio" in ag_cfg["mcpServers"]

    st = links.status(["codex", "antigravity"])
    assert st["agents"]["codex"]["skills_synced"] is True
    assert st["agents"]["antigravity"]["skills_synced"] is True
    assert len(st["agents"]["antigravity"]["skills"]) == len(SKILL_NAMES)

    # 3. MCP plan_run returns a 0-CU plan without error
    ws = Workspace(ws_dir)
    ws.create("mcp_plan_demo", "minimax_h3", 768, 1344)
    pdir = ws.dir("mcp_plan_demo")
    ref_img = pdir / "04_assets" / "references" / "hero.png"
    ref_img.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (64, 64), (80, 120, 160)).save(ref_img)
    ws.update_shot("mcp_plan_demo", "s1", {
        "mode": "ref",
        "preset": "full",
        "ref": "04_assets/references/hero.png",
        "ref_handles": {"04_assets/references/hero.png": "@kahraman"},
        "prompt": "@kahraman stands warmly in natural daylight.",
    })
    tools = Tools(ws)
    ok, out = call_tool(tools, "estimate_plan", {"project": "mcp_plan_demo", "kind": "generate"})
    assert ok is True
    assert out.get("plan_id")

    # 4. Local voice engines (Chatterbox Multilingual + Qwen3-TTS + Seed-VC v2) status & MCP convert_voice safety
    from studio import local_voice_engines as lve
    st_lve = lve.local_engines_status()
    assert set(st_lve.keys()) == {"chatterbox", "qwen3_tts", "seed_vc"}
    assert "chatterbox-multilingual-v3" in st_lve["chatterbox"]["default_model"]
    assert "default_model" in st_lve["qwen3_tts"]
    assert st_lve["seed_vc"]["repo"].startswith("https://")

    # 5. Physical Real MIT Room IR Convolution V2 (room_acoustics.py) & MMAudio status
    import wave, numpy as np
    from studio import foley_audio, room_acoustics
    raw_wav = pdir / "04_assets" / "audio" / "dry_test.wav"
    raw_wav.parent.mkdir(parents=True, exist_ok=True)
    t = np.linspace(0, 1.0, 48000, endpoint=False)
    tone = (0.3 * np.sin(2 * np.pi * 440.0 * t) * 32767.0).astype(np.int16)
    with wave.open(str(raw_wav), "wb") as wf:
        wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(48000); wf.writeframes(tone.tobytes())
    ok_rm, rm_out = call_tool(tools, "apply_room_acoustics", {
        "project": "mcp_plan_demo",
        "source_audio": "04_assets/audio/dry_test.wav",
        "preset": "living_room_phone",
        "distance": "arm",
        "mic_profile": "iphone_video",
    })
    assert ok_rm is True
    assert (pdir / rm_out["path"]).is_file()
    assert rm_out["ir_source"] == "mit_real:mit_h004_living_room.wav"
    assert rm_out["channels"] == 2
    assert rm_out["duration_s"] == 1.0
    preset_info = room_acoustics.list_room_presets()
    real_ir_ids = [p["id"] for p in preset_info["presets"] if p.get("real_ir")]
    assert len(real_ir_ids) == 8
    assert foley_audio.mmaudio_status()["id"] == "mmaudio"


def test_minimax_h3_anyflow2_4step_graph_files_install_and_estimate():
    """NVIDIA AnyFlow 2.0 (arXiv:2612.05524) 4-step Ref2VA & T2VA graph, custom node branch, files & CU estimate."""
    from studio import estimate as est
    from studio.adapters import minimax_h3
    from studio.project import Project, Shot

    # 1. Without anyflow2_4step component enabled, preset='anyflow2' is rejected cleanly
    p_off = Project(
        project="anyflow_off", model="minimax_h3", width=768, height=1344, fps=24,
        components=["fl2va", "ref2va"],
        shots=[Shot(id="s1", mode="ref", length=124, preset="anyflow2", ref="r.png", prompt="<Picture 1> test")],
    )
    errs_off = minimax_h3.validate(p_off)
    assert any("anyflow2_4step" in e for e in errs_off), errs_off

    # 2. With anyflow2_4step enabled (plus hybrid_unet & latent_upscaler & AudioLock)
    s_ref = Shot(id="s_ref", mode="ref", length=124, preset="anyflow2", ref="r.png", audio="vo.wav", audio_lock=True, prompt="<Picture 1> cozy room")
    s_i2v = Shot(id="s_i2v", mode="i2v", length=124, preset="anyflow2", first="k.jpg", prompt="sunlit table")
    p_on = Project(
        project="anyflow_on", model="minimax_h3", width=768, height=1344, fps=24,
        components=["fl2va", "ref2va", "hybrid_unet", "anyflow2_4step", "latent_upscaler", "regenerate_2k"],
        shots=[s_ref, s_i2v],
    )
    assert minimax_h3.validate(p_on) == []
    prof = minimax_h3.effective_profile(p_on, "40")
    assert prof == "hybrid-40"

    # 3. files_for downloads both AnyFlow2 Ref2VA & T2VA 4-step .pt adapters from dc-ai/AnyFlow2-LoRA-Collections
    files = minimax_h3.files_for(prof, p_on, p_on.shots)
    dests = {f.get("dest", f["path"]): f for f in files}
    assert "loras/AnyFlow2-H3-Ref2VA-33B-4step.pt" in dests
    assert "loras/AnyFlow2-H3-T2VA-33B-4step.pt" in dests
    assert dests["loras/AnyFlow2-H3-Ref2VA-33B-4step.pt"]["repo"] == "dc-ai/AnyFlow2-LoRA-Collections"

    # 4. install_for injects NVlabs/AnyFlow branch=anyflow2-comfyui name=AnyFlow2 + AudioLock
    ins = minimax_h3.install_for(prof, p_on, p_on.shots)
    cn = {n.get("name") or n["url"]: n for n in ins["custom_nodes"]}
    assert "AnyFlow2" in cn
    assert cn["AnyFlow2"]["url"] == "https://github.com/NVlabs/AnyFlow"
    assert cn["AnyFlow2"]["branch"] == "anyflow2-comfyui"

    # 5. build_job generates exact NVlabs AnyFlow2 graph (SigmaShift -> AnyFlow2LoraLoader + AnyFlow2Sigmas + safe Pass-2)
    g_ref = minimax_h3.build_job(p_on, s_ref, prof, {"ref": "r.png", "audio": "vo.wav"})
    assert g_ref["21"]["class_type"] == "MiniMaxH3SigmaShift"
    assert g_ref["21"]["inputs"]["model"] == ["1", 0]
    assert g_ref["21"]["inputs"]["shift_video"] == 12.0
    assert g_ref["21"]["inputs"]["shift_audio"] == 3.0
    assert g_ref["20"]["class_type"] == "AnyFlow2LoraLoader"
    assert g_ref["20"]["inputs"]["model"] == ["21", 0]
    assert g_ref["20"]["inputs"]["lora_name"] == "AnyFlow2-H3-Ref2VA-33B-4step.pt"
    assert g_ref["8"]["class_type"] == "AnyFlow2Sigmas"
    assert g_ref["8"]["inputs"] == {"steps": 4, "mode": "ref2va"}
    assert g_ref["7"]["inputs"]["sampler_name"] == "euler"
    # Pass 2 (regenerate_2k + AudioLock) uses clean base UNet ["1", 0] instead of AnyFlow2 head
    assert g_ref["85"]["inputs"]["model"] == ["1", 0]

    g_i2v = minimax_h3.build_job(p_on, s_i2v, prof, {"first": "k.jpg"})
    assert g_i2v["20"]["inputs"]["lora_name"] == "AnyFlow2-H3-T2VA-33B-4step.pt"
    assert g_i2v["8"]["inputs"] == {"steps": 4, "mode": "t2va"}

    # 6. CU estimate for AnyFlow 2.0 4-step is significantly cheaper than 20-step full
    p_full = Project(
        project="full_cmp", model="minimax_h3", width=768, height=1344, fps=24,
        components=["fl2va", "ref2va", "hybrid_unet"],
        shots=[Shot(id="s_ref", mode="ref", length=124, preset="full", ref="r.png", prompt="<Picture 1> cozy room")],
    )
    est_af = est.estimate(minimax_h3, prof, p_on, [s_ref], gpu="A100")
    est_full = est.estimate(minimax_h3, prof, p_full, p_full.shots, gpu="A100")
    assert est_af["seconds"] < est_full["seconds"]
    assert est_af["cu"] < est_full["cu"]


