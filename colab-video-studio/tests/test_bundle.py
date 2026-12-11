import json
import tarfile

import pytest

from studio import remote
from studio.bundle import make_plan, write_bundle
from studio.project import PROJECT_FILE, ProjectError, load_project

from conftest import project_data


def test_plan_and_bundle_contents(project_dir, tmp_path):
    plan = make_plan(project_dir, load_project(project_dir))
    assert [j.id for j in plan.jobs] == ["s1", "s2"]
    out = write_bundle(plan, tmp_path / "b.tgz", limits={"max_session_s": 60})
    with tarfile.open(out) as t:
        names = set(t.getnames())
        cfg = json.load(t.extractfile("run.json"))
    assert {f"remote/{n}" for n in remote.FILES} <= names
    assert {"inputs/s1_first.png", "inputs/s1_last.png", "inputs/s2_first.png"} <= names
    assert cfg["inputs"] == ["s1_first.png", "s1_last.png", "s2_first.png"]
    assert cfg["limits"]["max_session_s"] == 60 and cfg["limits"]["done_grace_s"] == 900
    assert cfg["comfy"]["ready_node"] == "MiniMaxH3ImageToVideo"
    assert cfg["weights"]["repo"] == "Comfy-Org/MiniMax-H3" and len(cfg["weights"]["files"]) == 4
    assert cfg["jobs"][0]["graph"]["5"]["inputs"]["image"] == "s1_first.png"


def test_digest_is_stable_and_sensitive(project_dir):
    p = load_project(project_dir)
    a = make_plan(project_dir, p)
    b = make_plan(project_dir, p)
    assert [j.digest for j in a.jobs] == [j.digest for j in b.jobs]

    (project_dir / "04_assets/keyframes/s1_last.png").write_bytes(b"degisti")
    c = make_plan(project_dir, p)
    assert c.jobs[0].digest != a.jobs[0].digest      # kare degisti -> s1 yeniden uretilir
    assert c.jobs[1].digest == a.jobs[1].digest      # s2 etkilenmez

    data = project_data()
    data["shots"][1]["prompt"] = "baska prompt"
    (project_dir / PROJECT_FILE).write_text(json.dumps(data), encoding="utf-8")
    d = make_plan(project_dir, load_project(project_dir))
    assert d.jobs[1].digest != c.jobs[1].digest


def test_only_filter_and_unknown(project_dir):
    p = load_project(project_dir)
    assert [j.id for j in make_plan(project_dir, p, only=["s2"]).jobs] == ["s2"]
    with pytest.raises(ProjectError, match="bilinmeyen shot"):
        make_plan(project_dir, p, only=["yok"])


def test_model_constraints_block_plan(project_dir):
    data = project_data()
    data["shots"][0]["length"] = 100
    (project_dir / PROJECT_FILE).write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(ProjectError, match="length=100"):
        make_plan(project_dir, load_project(project_dir))


def test_same_name_different_files_rejected(project_dir):
    other = project_dir / "04_assets/references/s2_first.png"
    other.write_bytes(b"baska")
    data = project_data()
    data["shots"][0]["first"] = "04_assets/references/s2_first.png"
    (project_dir / PROJECT_FILE).write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(ProjectError, match="ayni adli"):
        make_plan(project_dir, load_project(project_dir))
