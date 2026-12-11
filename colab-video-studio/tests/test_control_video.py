"""Kontrol videosu: dosya cozumleme, modele uydurma (ffmpeg) ve plana girisi."""
import json
import shutil
import subprocess
import tarfile

import pytest

from studio import bundle, media
from studio.bundle import make_plan, write_bundle
from studio.project import PROJECT_FILE, ProjectError, ensure_layout, load_project, shot_inputs

needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg yok")


def control_project(tmp_path, **shot_over):
    d = tmp_path / "ctl"
    ensure_layout(d)
    shot = {"id": "c1", "mode": "control", "control": "scene_depth.mp4", "prompt": "a desk", **shot_over}
    (d / PROJECT_FILE).write_text(json.dumps({
        "project": "ctl", "model": "wan22", "width": 320, "height": 576, "shots": [shot]}), encoding="utf-8")
    return d


def make_video(path, size="160x288", fps=24, frames=30):
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size={size}:rate={fps}",
                    "-frames:v", str(frames), "-pix_fmt", "yuv420p", str(path)], check=True)


def test_control_and_ref_resolve_from_their_folders(tmp_path):
    d = control_project(tmp_path, ref="look.png")
    (d / "04_assets/blender_graybox/scene_depth.mp4").write_bytes(b"v")
    (d / "04_assets/references/look.png").write_bytes(b"i")
    got = shot_inputs(d, load_project(d).shots[0])
    assert got["control"].parent.name == "blender_graybox" and got["ref"].parent.name == "references"


def test_missing_control_video_is_reported(tmp_path):
    d = control_project(tmp_path)
    with pytest.raises(ProjectError, match="kontrol videosu bulunamadi"):
        shot_inputs(d, load_project(d).shots[0])


def test_plan_ships_conformed_video_but_digest_follows_the_source(tmp_path, monkeypatch):
    d = control_project(tmp_path)
    src = d / "04_assets/blender_graybox/scene_depth.mp4"
    src.write_bytes(b"kaynak-1")
    calls = []

    def fake_conform(src, cache_dir, fps, frames, width, height):
        calls.append((fps, frames, width, height))
        out = cache_dir / f"{src.stem}__{width}x{height}_{fps}fps_{frames}f_{media.file_sha256(src)[:10]}.mp4"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(b"uydurulmus")
        return out

    monkeypatch.setattr(media, "conform_control", fake_conform)
    plan = make_plan(d, load_project(d))
    job = plan.jobs[0]
    assert calls == [(16, 81, 320, 576)]                       # modelin fps'i ve varsayilan kare sayisi
    assert job.inputs["control"].parent == d / bundle.CONTROL_CACHE
    assert job.graph["30"]["inputs"]["file"] == job.inputs["control"].name
    with tarfile.open(write_bundle(plan, tmp_path / "b.tgz")) as t:
        assert f"inputs/{job.inputs['control'].name}" in t.getnames()

    same = make_plan(d, load_project(d)).jobs[0].digest
    assert same == job.digest
    src.write_bytes(b"kaynak-2")                               # kaynak degisti -> yeniden uretilmeli
    assert make_plan(d, load_project(d)).jobs[0].digest != job.digest


@needs_ffmpeg
def test_conform_resamples_scales_and_trims(tmp_path):
    src = tmp_path / "src.mp4"
    make_video(src, size="160x288", fps=24, frames=48)         # 2 sn @ 24 fps
    out = media.conform_control(src, tmp_path / "cache", fps=16, frames=17, width=320, height=576)
    info = media.probe(out)
    assert info == {"width": 320, "height": 576, "fps": 16.0, "frames": 17}
    assert media.conform_control(src, tmp_path / "cache", 16, 17, 320, 576) == out     # onbellekten


@needs_ffmpeg
def test_conform_pads_short_video_by_holding_last_frame(tmp_path):
    src = tmp_path / "short.mp4"
    make_video(src, fps=16, frames=8)
    out = media.conform_control(src, tmp_path / "cache", fps=16, frames=33, width=160, height=288)
    assert media.probe(out)["frames"] == 33


@needs_ffmpeg
def test_conform_rejects_non_video(tmp_path):
    bad = tmp_path / "x.mp4"
    bad.write_bytes(b"video degil")
    with pytest.raises(ProjectError, match="donusturulemedi"):
        media.conform_control(bad, tmp_path / "cache", 16, 17, 160, 288)
