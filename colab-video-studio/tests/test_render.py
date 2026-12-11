"""Colab'da Blender render'i: cikti plani (kare/video/gecis), paket, sahte surucuyle akis, VM betigi."""
import hashlib
import json
import os
import tarfile
from importlib import resources

import pytest

from studio.orchestrator import RunError
from studio.project import CONTROL_DIR, KEYFRAME_DIR, PROJECT_FILE, SCENE_DIR, Project, ProjectError, ensure_layout
from studio.remote import blender_render as vm
from studio import render
from studio.render import (REMOTE_BUNDLE, REMOTE_ROOT, blender_url, load_index, options, plan_renders,
                           planned_outputs, render_project, render_projects, write_bundle)
from test_orchestrator import FakeDriver

V = "5.3.0"


def make_scenes(root, name="puzzle", scenes=("hero", "wide")):
    d = root / name
    ensure_layout(d)
    for s in scenes:
        (d / SCENE_DIR / f"{s}.blend").write_bytes(b"BLENDER" + s.encode() + name.encode())
    return d


@pytest.fixture
def scenes_dir(tmp_path):
    return make_scenes(tmp_path)


def write_project(d, renders, **over):
    data = {"project": d.name, "model": "wan22", "width": 720, "height": 896, "shots": [], "renders": renders, **over}
    (d / PROJECT_FILE).write_text(json.dumps(data), encoding="utf-8")


def out(name, data):
    return {"name": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def rec(oid, state, data=None, ext=".png", **kw):
    return {"id": oid, "state": state, "seconds": 35.0, "device": "OPTIX Tesla T4", "type": "still",
            "output": out(oid + ext, data) if data else None, **kw}


def run(project_dir, driver, **kw):
    lines = []
    res = render_project(project_dir, driver=driver, blender_version=V, poll_s=0, say=lines.append, **kw)
    return res, lines


# -- plan --------------------------------------------------------------------
def test_blender_url_follows_release_layout():
    assert blender_url("5.3.0") == "https://download.blender.org/release/Blender5.3/blender-5.3.0-linux-x64.tar.xz"
    with pytest.raises(ProjectError):
        blender_url("5.3")


def test_options_reject_unknown_engine():
    with pytest.raises(ProjectError):
        options("eevee", blender_version=V)


def test_implicit_outputs_are_first_frame_of_every_scene(scenes_dir):
    opts = options(blender_version=V)
    todo, skipped = plan_renders(scenes_dir, opts)
    assert [o.id for o in todo] == ["hero", "wide"] and skipped == [] and todo[0].implicit
    assert todo[0].target == f"{KEYFRAME_DIR}/hero.png" and todo[0].spec["type"] == "still" and "width" not in todo[0].spec
    assert [o.id for o in plan_renders(scenes_dir, opts, only=["wide"])[0]] == ["wide"]
    with pytest.raises(ProjectError, match="bilinmeyen sahne"):
        plan_renders(scenes_dir, opts, only=["yok"])


def test_plan_without_scenes_is_an_error(tmp_path):
    with pytest.raises(ProjectError, match="sahne yok"):
        plan_renders(tmp_path, options(blender_version=V))


def test_digest_changes_with_file_and_settings(scenes_dir):
    a = plan_renders(scenes_dir, options(blender_version=V))[0][0].digest
    assert plan_renders(scenes_dir, options(samples=64, blender_version=V))[0][0].digest != a
    (scenes_dir / SCENE_DIR / "hero.blend").write_bytes(b"degisti")
    assert plan_renders(scenes_dir, options(blender_version=V))[0][0].digest != a


def test_explicit_renders_decide_type_pass_and_target(scenes_dir):
    write_project(scenes_dir, [
        {"id": "hero_kare", "scene": "hero", "frame": 12},
        {"id": "hero_derinlik", "scene": "hero", "type": "animation", "pass": "depth", "start": 1, "end": 81},
        {"id": "hero_gri", "scene": "hero", "type": "animation", "pass": "graybox"},
        {"id": "wide_video", "scene": "wide", "type": "animation", "fps": 30, "resolution": "scene", "samples": 64},
    ])
    outs = {o.id: o for o in planned_outputs(scenes_dir, options(blender_version=V))}
    assert outs["hero_kare"].target == f"{KEYFRAME_DIR}/hero_kare.png" and outs["hero_kare"].spec["frame"] == 12
    assert outs["hero_kare"].spec["width"] == 720 and outs["hero_kare"].spec["height"] == 896     # proje boyutu
    d = outs["hero_derinlik"]
    assert d.target == f"{CONTROL_DIR}/hero_derinlik.mp4" and d.spec["pass"] == "depth"
    assert (d.spec["start"], d.spec["end"], d.spec["fps"]) == (1, 81, 16)                         # fps modelden (Wan 16)
    assert outs["hero_gri"].spec["start"] is None                                                 # sahnenin kendi araligi
    w = outs["wide_video"]
    assert w.target == "05_outputs/blender/wide_video.mp4" and w.spec["fps"] == 30 and "width" not in w.spec


def test_render_schema_validation(scenes_dir):
    base = {"project": "p", "model": "wan22", "width": 720, "height": 896}
    for bad in ({"id": "a", "scene": "hero", "type": "animation", "start": 5},
                {"id": "a", "scene": "hero", "type": "animation", "start": 9, "end": 3},
                {"id": "a", "scene": "hero", "type": "animation", "start": 1, "end": 5000},
                {"id": "a", "scene": "hero", "pass": "normal"},
                {"id": "a", "scene": "../x"}):
        with pytest.raises(Exception):
            Project.model_validate({**base, "renders": [bad]})
    with pytest.raises(Exception, match="tekrarlanan render"):
        Project.model_validate({**base, "renders": [{"id": "a", "scene": "hero"}, {"id": "a", "scene": "wide"}]})
    write_project(scenes_dir, [{"id": "x", "scene": "yok"}])
    with pytest.raises(ProjectError, match="sahne dosyasi yok"):
        planned_outputs(scenes_dir, options(blender_version=V))


def test_bundle_holds_job_scripts_and_each_scene_once(scenes_dir, tmp_path):
    write_project(scenes_dir, [{"id": "a", "scene": "hero"}, {"id": "b", "scene": "hero", "type": "animation", "pass": "depth"}])
    opts = options(blender_version=V)
    todo, _ = plan_renders(scenes_dir, opts)
    path = write_bundle(todo, opts, tmp_path / "b.tgz")
    with tarfile.open(path) as t:
        names = sorted(t.getnames())
        job = json.load(t.extractfile("job.json"))
    assert {"blender_render.py", "blender_setup.py", "telemetry.py", "job.json"} <= set(names)
    assert len([n for n in names if n.startswith("scenes/")]) == 1                    # ayni .blend bir kez
    assert [o["id"] for o in job["outputs"]] == ["a", "b"] and job["outputs"][0]["file"] == job["outputs"][1]["file"]
    assert job["outputs"][1]["pass"] == "depth" and job["blender_version"] == V
    assert job["deadman_s"] > job["render_timeout_s"]


# -- uctan uca (sahte surucu) --------------------------------------------------
def test_happy_path_delivers_pngs_to_keyframes_and_stops(scenes_dir):
    a, b = b"png-hero", b"png-wide"
    drv = FakeDriver(
        statuses=[
            None,
            {"phase": "install", "message": "Blender indiriliyor", "outputs": [rec("hero", "pending"), rec("wide", "pending")]},
            {"phase": "rendering", "message": "render 2/2", "outputs": [rec("hero", "done", a), rec("wide", "running")]},
            {"phase": "done", "message": "2 render bitti", "gpu": "Tesla T4", "steps": {"extract_s": 30},
             "outputs": [rec("hero", "done", a), rec("wide", "done", b)]},
        ],
        files={f"{REMOTE_ROOT}/out/hero.png": a, f"{REMOTE_ROOT}/out/wide.png": b},
    )
    seen, backed = [], []
    res, lines = run(scenes_dir, drv, on_status=seen.append, on_delivered=lambda d, p: backed.append(p.name))
    assert res["done"] == ["hero", "wide"] and res["failed"] == []
    assert (scenes_dir / KEYFRAME_DIR / "hero.png").read_bytes() == a
    assert ("new", "T4", False) in drv.calls                      # ucuz kart, standart RAM
    assert ("upload", REMOTE_BUNDLE, True) in drv.calls
    assert len(drv.stopped) == 1
    assert load_index(scenes_dir)["wide"]["engine"] == "cycles"
    assert backed == ["hero.png", "wide.png"]
    assert [s["phase"] for s in seen if s.get("local")] == ["session", "upload", "starting", "closing"]

    # ikinci calistirma: hicbir sey degismedi -> oturum bile acilmaz
    drv2 = FakeDriver(statuses=[None], files={})
    res2, _ = run(scenes_dir, drv2)
    assert res2["skipped"] == ["hero", "wide"] and drv2.calls == []


def test_animation_lands_in_control_videos(scenes_dir):
    write_project(scenes_dir, [{"id": "cam_depth", "scene": "hero", "type": "animation", "pass": "depth", "start": 1, "end": 24}])
    mp4 = b"mp4-depth"
    drv = FakeDriver(
        statuses=[
            {"phase": "rendering", "message": "render 1/1: cam_depth",
             "outputs": [rec("cam_depth", "running", type="animation", frames_done=7, frames_total=24)]},
            {"phase": "done", "message": "", "outputs": [rec("cam_depth", "done", mp4, ext=".mp4", type="animation", frames_done=24)]},
        ],
        files={f"{REMOTE_ROOT}/out/cam_depth.mp4": mp4},
    )
    res, lines = run(scenes_dir, drv)
    assert res["done"] == ["cam_depth"]
    assert (scenes_dir / CONTROL_DIR / "cam_depth.mp4").read_bytes() == mp4
    assert any("kare 7/24" in l for l in lines)
    idx = load_index(scenes_dir)["cam_depth"]
    assert idx["path"] == f"{CONTROL_DIR}/cam_depth.mp4" and idx["frames"] == 24 and idx["pass"] == "depth"


def test_changed_scene_is_rerendered_and_old_png_kept(scenes_dir):
    a, a2 = b"png-hero", b"png-hero-v2"
    done = lambda data: [{"phase": "done", "message": "", "outputs": [rec("hero", "done", data)]}]  # noqa: E731
    run(scenes_dir, FakeDriver(done(a), {f"{REMOTE_ROOT}/out/hero.png": a}), only=["hero"])
    (scenes_dir / SCENE_DIR / "hero.blend").write_bytes(b"yeni sahne")
    res, _ = run(scenes_dir, FakeDriver(done(a2), {f"{REMOTE_ROOT}/out/hero.png": a2}), only=["hero"])
    assert res["done"] == ["hero"]
    assert (scenes_dir / KEYFRAME_DIR / "hero.png").read_bytes() == a2
    assert len(list((scenes_dir / KEYFRAME_DIR / "_old").glob("hero_*.png"))) == 1


def test_failed_scene_is_reported_others_delivered(scenes_dir):
    a = b"png-hero"
    drv = FakeDriver(
        statuses=[{"phase": "done", "message": "", "outputs": [rec("hero", "done", a), rec("wide", "error", error="OptiX yok")]}],
        files={f"{REMOTE_ROOT}/out/hero.png": a},
    )
    res, lines = run(scenes_dir, drv)
    assert res["done"] == ["hero"]
    assert res["failed"] == [{"name": "wide", "error": "OptiX yok"}]
    assert len(drv.stopped) == 1


def test_corrupt_download_is_not_accepted(scenes_dir):
    a = b"png-hero"
    drv = FakeDriver(
        statuses=[{"phase": "done", "message": "", "outputs": [rec("hero", "done", a)]}],
        files={f"{REMOTE_ROOT}/out/hero.png": b"bozuk"},
    )
    res, _ = run(scenes_dir, drv, only=["hero"])
    assert res["done"] == [] and "indirilemedi" in res["failed"][0]["error"]
    assert not (scenes_dir / KEYFRAME_DIR / "hero.png").exists()
    assert len(drv.stopped) == 1


def test_job_that_never_starts_raises_and_still_stops_session(scenes_dir):
    drv = FakeDriver(statuses=[None], files={})
    with pytest.raises(RunError, match="baslatilamadi"):
        run(scenes_dir, drv)
    assert len([c for c in drv.calls if c[0] == "exec"]) == 3
    assert len(drv.stopped) == 1


def test_two_projects_render_in_one_session(tmp_path):
    p1, p2 = make_scenes(tmp_path, "etsy", ("hero",)), make_scenes(tmp_path, "sosyal", ("hero",))
    a, b = b"png-etsy", b"png-sosyal"
    drv = FakeDriver(
        statuses=[{"phase": "done", "message": "", "outputs": [rec("etsy__hero", "done", a), rec("sosyal__hero", "done", b)]}],
        files={f"{REMOTE_ROOT}/out/etsy__hero.png": a, f"{REMOTE_ROOT}/out/sosyal__hero.png": b},
    )
    res = render_projects([p1, p2], driver=drv, blender_version=V, poll_s=0, say=lambda _: None)
    assert res["done"] == ["etsy/hero", "sosyal/hero"]
    assert res["projects"]["sosyal"] == {"done": ["hero"], "failed": [], "skipped": []}
    assert (p1 / KEYFRAME_DIR / "hero.png").read_bytes() == a and (p2 / KEYFRAME_DIR / "hero.png").read_bytes() == b
    assert len([c for c in drv.calls if c[0] == "new"]) == 1 and len(drv.stopped) == 1      # tek oturum


# -- VM betigi -----------------------------------------------------------------
def test_render_cmd_orders_setup_before_render_and_spec_last():
    still = vm.render_cmd("/b/blender", "/r", {"id": "a", "file": "scenes/a.blend", "frame": 3, "pass": "beauty"}, "/r/frames/a/f_")
    assert still[:5] == ["/b/blender", "-b", os.path.join("/r", "scenes/a.blend"), "--python", os.path.join("/r", "blender_setup.py")]
    assert still[still.index("-o") + 1] == "/r/frames/a/f_####" and still[still.index("-f") + 1] == "3"
    assert still[-2] == "--" and json.loads(still[-1])["pass"] == "beauty"
    anim = vm.render_cmd("/b/blender", "/r", {"id": "a", "file": "s.blend", "type": "animation", "start": 1, "end": 9}, "/x/f_")
    assert "-a" in anim and "-f" not in anim and anim.index("--python") < anim.index("-a") < anim.index("--")
    assert json.loads(anim[-1])["end"] == 9


def test_setup_script_is_valid_python():
    src = resources.files("studio").joinpath("remote/blender_setup.py").read_text(encoding="utf-8")
    compile(src, "blender_setup.py", "exec")
    assert "STUDIO_RANGE" in src and "material_override" in src


def fake_blender(frames, lines=()):
    """render_cmd'yi 'calistiran' sahte akim: kare dosyalarini yazar, Blender'in satirlarini verir."""
    def run_stream(cmd, timeout, on_line):
        prefix = cmd[cmd.index("-o") + 1].replace("####", "")
        for line in lines:
            on_line(line)
        for n in frames:
            with open("%s%04d.png" % (prefix, n), "wb") as fh:
                fh.write(b"png%d" % n)
            on_line("Saved: '%s%04d.png'" % (prefix, n))
        return 0, "ok", 12.0
    return run_stream


def test_render_still_records_output_hash(tmp_path):
    root = str(tmp_path)
    status = vm.Status(root, [{"id": "hero"}])
    o = {"id": "hero", "file": "scenes/hero.blend", "type": "still", "frame": 1}
    assert vm.render_output("/b/blender", root, o, {}, status, fake_blender([1], ["STUDIO_CYCLES_DEVICE OPTIX Tesla T4"]))
    r = json.loads((tmp_path / "status.json").read_text())["outputs"][0]
    assert r["state"] == "done" and r["device"] == "OPTIX Tesla T4"
    assert r["output"] == {"name": "hero.png", "bytes": 4, "sha256": hashlib.sha256(b"png1").hexdigest()}
    assert (tmp_path / "out" / "hero.png").is_file() and not (tmp_path / "frames" / "hero").exists()


def test_render_animation_encodes_video_and_reports_progress(tmp_path):
    root = str(tmp_path)
    status = vm.Status(root, [{"id": "cam", "type": "animation"}])
    seen = []
    orig = status.output
    status.output = lambda oid, **kw: (seen.append(kw.get("progress")), orig(oid, **kw))[1]

    def fake_ffmpeg(cmd, timeout):
        assert cmd[0] == "ffmpeg" and cmd[cmd.index("-framerate") + 1] == "16" and cmd[cmd.index("-start_number") + 1] == "5"
        with open(cmd[-1], "wb") as fh:
            fh.write(b"mp4")
        return 0, "", 1.0

    o = {"id": "cam", "file": "scenes/cam.blend", "type": "animation", "pass": "depth"}      # aralik sahneden
    ok = vm.render_output("/b/blender", root, o, {}, status, fake_blender(range(5, 9), ["STUDIO_RANGE 5 8 16"]), fake_ffmpeg)
    r = json.loads((tmp_path / "status.json").read_text())["outputs"][0]
    assert ok and r["state"] == "done" and r["output"]["name"] == "cam.mp4" and r["frames_done"] == 4
    assert 0.25 in seen and 0.5 in seen and seen[-1] == 1.0


def test_render_failure_keeps_error_tail(tmp_path):
    status = vm.Status(str(tmp_path), [{"id": "hero"}])
    ok = vm.render_output("/b/blender", str(tmp_path), {"id": "hero", "file": "x.blend"}, {}, status,
                          lambda cmd, timeout, on_line: (-9, "EGL_BAD_MATCH\nsure asimi (600 sn)", 600.0))
    r = json.loads((tmp_path / "status.json").read_text())["outputs"][0]
    assert not ok and r["state"] == "error" and "sure asimi" in r["error"]


def test_install_failure_raises_with_url(tmp_path):
    status = vm.Status(str(tmp_path), [])
    job = {"blender_version": "9.9.9", "url": "https://example.invalid/b.tar.xz"}
    with pytest.raises(RuntimeError, match="indirilemedi"):
        vm.install_blender(str(tmp_path), job, status, run=lambda cmd, timeout: (8, "404", 0.5))


def test_prerendered_file_without_record_is_used_as_is(scenes_dir):
    """Kullanici/Claude hazir render'i klasore koyduysa Colab'da yeniden render edilmez."""
    (scenes_dir / KEYFRAME_DIR / "hero.png").write_bytes(b"hazir-render")
    todo, skipped = plan_renders(scenes_dir, options(blender_version=V))
    assert [o.id for o in todo] == ["wide"] and skipped == ["hero"]
    assert [o.id for o in plan_renders(scenes_dir, options(blender_version=V), force=True)[0]] == ["hero", "wide"]


def test_stills_render_in_parallel_and_animations_one_by_one(tmp_path):
    """`parallel` kadar tek kare ayni anda; video ciktilari siraya girer; bir hata digerlerini durdurmaz."""
    import threading
    import time as _time

    outs = [{"id": f"s{i}", "file": "x.blend"} for i in range(6)] + [{"id": "v1", "file": "x.blend", "type": "animation"},
                                                                    {"id": "bad", "file": "x.blend"}]
    status = vm.Status(str(tmp_path), outs)
    live, peak, order, lock = [0], [0], [], threading.Lock()

    def fake(exe, root, o, job, st):
        with lock:
            live[0] += 1
            peak[0] = max(peak[0], live[0])
            order.append(o["id"])
        _time.sleep(0.05)
        with lock:
            live[0] -= 1
        if o["id"] == "bad":
            raise RuntimeError("blender coktu")
        st.output(o["id"], state="done")

    vm.render_all("/b/blender", str(tmp_path), {"outputs": outs, "parallel": 3}, status, render=fake)
    by = {o["id"]: o for o in status.data["outputs"]}
    assert peak[0] == 3 and order[-1] == "v1"                               # uc surec ayni anda; video en sonda, tek basina
    assert all(by[f"s{i}"]["state"] == "done" for i in range(6)) and by["v1"]["state"] == "done"
    assert by["bad"]["state"] == "error" and "blender coktu" in by["bad"]["error"]
    assert status.data["message"] == "render 8/8 bitti"
    peak[0] = 0
    vm.render_all("/b/blender", str(tmp_path), {"outputs": outs[:3]}, vm.Status(str(tmp_path), outs[:3]), render=fake)
    assert peak[0] == 1                                                     # ayar yoksa eskisi gibi tek tek


def test_bundle_carries_parallel_count_for_the_gpu(scenes_dir, tmp_path):
    opts = render.options(blender_version="5.3.0")
    todo, _ = render.plan_renders(scenes_dir, opts)
    import json as _json
    import tarfile as _tar
    for extra, want in (({}, 1), ({"parallel": 4}, 4)):
        b = render.write_bundle(todo, {**opts, **extra}, tmp_path / f"b{want}.tgz")
        with _tar.open(b) as t:
            assert _json.loads(t.extractfile("job.json").read())["parallel"] == want
    assert render.PARALLEL == {}                                            # olcum: ayni kartta paralel kazandirmiyor


def test_denoising_runs_on_the_gpu_not_the_two_colab_cores():
    """2026-11-19: T4'te kare basina ~190 sn'nin ~110'u islemcideki gurultu gidermeydi; kart bos bekledi ve Colab oturumu kapatti."""
    src = resources.files("studio").joinpath("remote/blender_setup.py").read_text(encoding="utf-8")
    assert "scene.cycles.denoising_use_gpu = True" in src and 'scene.cycles.denoiser = "OPENIMAGEDENOISE"' in src


def test_deadman_scales_for_large_catalog_batches(scenes_dir, tmp_path):
    """Buyuk kataloglarda 1 saatlik sabit deadman oturumu yarida kesmemeli."""
    outs_small = [render.Output(f"s{i}", scenes_dir / SCENE_DIR / "hero.blend", {"type": "still", "pass": "beauty"},
                                f"{KEYFRAME_DIR}/s{i}.png", "d") for i in range(4)]
    outs_large = [render.Output(f"s{i}", scenes_dir / SCENE_DIR / "hero.blend", {"type": "still", "pass": "beauty"},
                                f"{KEYFRAME_DIR}/s{i}.png", "d") for i in range(100)]
    outs_huge = [render.Output(f"s{i}", scenes_dir / SCENE_DIR / "hero.blend", {"type": "still", "pass": "beauty"},
                               f"{KEYFRAME_DIR}/s{i}.png", "d") for i in range(300)]
    assert render.deadman_for(outs_small) == render.DEADMAN_S == 3600
    assert render.DEADMAN_S < render.deadman_for(outs_large) < render.MAX_DEADMAN_S
    assert render.deadman_for(outs_huge) == render.MAX_DEADMAN_S
    b = render.write_bundle(outs_large, render.options(blender_version=V), tmp_path / "big.tgz")
    with tarfile.open(b) as t:
        assert json.load(t.extractfile("job.json"))["deadman_s"] == render.deadman_for(outs_large)


def test_identical_catalog_renders_are_deduplicated_and_copied_to_peers(tmp_path):
    """Ayni sablon .blend'den cikan bos oda / maske render'lari 20 urunde 20 kez degil tek kez render edilip kopyalanir."""
    p1, p2 = tmp_path / "urun1", tmp_path / "urun2"
    for d, art in ((p1, b"ART-1"), (p2, b"ART-2")):
        ensure_layout(d)
        (d / SCENE_DIR / "oda.blend").write_bytes(b"AYNI-SABLON-SAHNE")
        (d / "04_assets/references/baski.png").write_bytes(art)
        write_project(d, [
            {"id": "y_kapak", "scene": "oda", "images": {"URUN_BASKI": "04_assets/references/baski.png"}},
            {"id": "b_kapak", "scene": "oda", "hide": ["URUN"]},
            {"id": "m0_kapak", "scene": "oda", "pass": "mask", "protect": ["URUN"]},
        ])

    sent_ids = []

    class InspectDriver(FakeDriver):
        def upload(self, name, local, remote):
            with tarfile.open(local) as t:
                sent_ids[:] = [o["id"] for o in json.load(t.extractfile("job.json"))["outputs"]]
            super().upload(name, local, remote)

    y1, y2, b_png, m_png = b"y1-png", b"y2-png", b"empty-room-png", b"mask-png"
    drv = InspectDriver(
        statuses=[{"phase": "done", "message": "bitti", "outputs": [
            rec("urun1__y_kapak", "done", y1),
            rec("urun1__b_kapak", "done", b_png),
            rec("urun1__m0_kapak", "done", m_png),
            rec("urun2__y_kapak", "done", y2),
        ]}],
        files={
            f"{REMOTE_ROOT}/out/urun1__y_kapak.png": y1,
            f"{REMOTE_ROOT}/out/urun1__b_kapak.png": b_png,
            f"{REMOTE_ROOT}/out/urun1__m0_kapak.png": m_png,
            f"{REMOTE_ROOT}/out/urun2__y_kapak.png": y2,
        },
    )
    lines, backed = [], []
    res = render_projects([p1, p2], driver=drv, blender_version=V, poll_s=0, say=lines.append,
                          on_delivered=lambda d, p: backed.append(f"{d.name}/{p.name}"))
    # 6 cikti yerine yalniz 4 benzersiz cikti VM'e gitti (b_kapak ve m0_kapak bir kez!)
    assert sent_ids == ["urun1__y_kapak", "urun1__b_kapak", "urun1__m0_kapak", "urun2__y_kapak"]
    assert sorted(res["done"]) == ["urun1/b_kapak", "urun1/m0_kapak", "urun1/y_kapak",
                                   "urun2/b_kapak", "urun2/m0_kapak", "urun2/y_kapak"]
    assert res["failed"] == []
    assert (p2 / KEYFRAME_DIR / "b_kapak.png").read_bytes() == b_png
    assert (p2 / KEYFRAME_DIR / "m0_kapak.png").read_bytes() == m_png
    assert load_index(p2)["b_kapak"]["sha256"] == out("b", b_png)["sha256"]
    assert len(backed) == 6
    assert any("2 ozdes cikti" in l for l in lines)
