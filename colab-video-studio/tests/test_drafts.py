"""Taslak uretimi ve seed taramasi: taslaklar ayri klasore iner, tam klibe ve proje dosyasina dokunmaz."""
import pytest

from studio.adapters import ltx25, minimax_h3, wan22
from studio.bundle import draft_id, draft_project, make_plan, split_draft_id
from studio.orchestrator import RunError, load_index, run_project
from studio.project import DRAFT_DIR, RENDER_DIR, Project, ProjectError

from test_orchestrator import GPU, FakeDriver, job


def h3(**over):
    data = {"project": "p", "model": "minimax_h3", "width": 768, "height": 1344, "defaults": {"seed": 7}, "shots": [
        {"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x"},
        {"id": "b", "mode": "ref", "ref": "r.png", "prompt": "the box from <Picture 1>", "seed": 11},
    ]}
    data.update(over)
    return Project.model_validate(data)


def test_draft_ids_round_trip():
    assert draft_id("s1_hero", 42) == "s1_hero__s42" and split_draft_id("s1_hero__s42") == ("s1_hero", 42)
    assert split_draft_id("a__sb__s5") == ("a__sb", 5)
    assert split_draft_id("s1_hero") is None and split_draft_id("x__sabc") is None


def test_draft_project_uses_the_models_draft_quality_and_keeps_seeds():
    p = h3()
    d = draft_project(p)
    assert [s.id for s in d.shots] == ["a__s7", "b__s11"] and [s.seed for s in d.shots] == [7, 11]
    assert all(s.preset == "draft" for s in d.shots) and minimax_h3.validate(d) == []
    assert [s.preset for s in p.shots] == [None, None]                       # asil proje degismez
    g = minimax_h3.build_job(d, d.shots[0], "validated-40", {"first": "a.png"})
    assert g["8"]["inputs"]["steps"] == 4 and g["20"]["class_type"] == "LoraLoaderModelOnly"


def test_seed_sweep_multiplies_only_the_chosen_shot():
    d = draft_project(h3(), only=["a"], seeds=[1, 2, 3])
    assert [s.id for s in d.shots] == ["a__s1", "a__s2", "a__s3"] and [s.seed for s in d.shots] == [1, 2, 3]
    with pytest.raises(ProjectError, match="bilinmeyen shot"):
        draft_project(h3(), only=["yok"])
    for bad in ([], [1, 1], [-1]):
        with pytest.raises(ProjectError, match="seed listesi"):
            draft_project(h3(), seeds=bad)


def test_draft_adds_the_component_it_needs_when_components_are_listed():
    p = h3(components=["ref2va"])                                            # turbo_4step kapali
    d = draft_project(p)
    assert "turbo_4step" in d.components and minimax_h3.validate(d) == []
    assert p.components == ["ref2va"]


def test_models_without_a_draft_quality_keep_their_own_settings():
    wan = Project.model_validate({"project": "w", "model": "wan22", "width": 720, "height": 1280, "shots": [
        {"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x", "preset": "full"},
        {"id": "c", "mode": "control", "control": "d.mp4", "prompt": "x", "preset": "full"},      # referanssiz kontrolde hizli ayar yok
    ]})
    d = draft_project(wan)
    assert [s.preset for s in d.shots] == ["fast", "full"] and wan22.validate(d) == []
    ltx = Project.model_validate({"project": "l", "model": "ltx25", "width": 768, "height": 1344,
                                  "shots": [{"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x"}]})
    d = draft_project(ltx, seeds=[5, 6])
    assert [s.id for s in d.shots] == ["a__s5", "a__s6"] and all(s.preset is None for s in d.shots)
    assert ltx25.validate(d) == [] and ltx25.MANIFEST["draft_preset"] is None


def test_draft_run_delivers_to_drafts_and_leaves_final_clips_alone(project_dir):
    final = project_dir / RENDER_DIR / "s1.mp4"
    final.parent.mkdir(parents=True, exist_ok=True)
    final.write_bytes(b"tam-klip")
    a, b = b"taslak-1", b"taslak-2"
    drv = FakeDriver(
        statuses=[None, {"phase": "done", "message": "bitti", "gpu": GPU,
                         "jobs": [job("s1__s1", "done", a), job("s1__s2", "done", b)]}],
        files={"content/studio/out/s1__s1.mp4": a, "content/studio/out/s1__s2.mp4": b, "content/studio/main.log": b"log"},
    )
    lines = []
    res = run_project(project_dir, driver=drv, poll_s=0, deliver_grace_s=0, say=lines.append,
                      only=["s1"], draft=True, seeds=[1, 2])
    assert res["done"] == ["s1__s1", "s1__s2"]
    assert (project_dir / DRAFT_DIR / "s1__s1.mp4").read_bytes() == a
    assert (project_dir / DRAFT_DIR / "s1__s2.mp4").read_bytes() == b
    assert final.read_bytes() == b"tam-klip" and load_index(project_dir) == {}          # tam klip ve dizini ayni
    assert set(load_index(project_dir, DRAFT_DIR)) == {"s1__s1", "s1__s2"}

    # Ayni taslaklar yeniden istenirse oturum acilmaz.
    drv2 = FakeDriver(statuses=[None], files={})
    res2 = run_project(project_dir, driver=drv2, poll_s=0, deliver_grace_s=0, say=lines.append,
                       only=["s1"], draft=True, seeds=[1, 2])
    assert res2["skipped"] == ["s1__s1", "s1__s2"] and drv2.calls == []


def test_seed_sweep_needs_draft_mode(project_dir):
    with pytest.raises(RunError, match="yalniz taslak"):
        run_project(project_dir, driver=FakeDriver([None], {}), poll_s=0, say=lambda s: None, seeds=[1, 2])
