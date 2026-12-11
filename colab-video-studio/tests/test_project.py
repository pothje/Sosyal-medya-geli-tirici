import json

import pytest

from studio.catalog import get_adapter, vram_bucket
from studio.project import PROJECT_FILE, ProjectError, load_project, shot_inputs

from conftest import project_data


def write(d, data):
    (d / PROJECT_FILE).write_text(json.dumps(data), encoding="utf-8")


def test_loads_and_resolves_defaults(project_dir):
    p = load_project(project_dir)
    assert [s.id for s in p.shots] == ["s1", "s2"]
    assert p.resolved(p.shots[0])["seed"] == 42
    assert p.resolved(p.shots[1])["seed"] == 7          # shot ayari varsayilani ezer
    assert p.resolved(p.shots[1])["steps"] == 10


def test_legacy_h3_mode_names_are_aliases(project_dir):
    """Eski H3 adlari (fl2va/i2va) kabul edilir ve modelden bagimsiz adlara cevrilir."""
    p = load_project(project_dir)
    assert [s.mode for s in p.shots] == ["flf2v", "i2v"]


def test_resolved_only_contains_set_values(project_dir):
    data = project_data()
    data["defaults"] = {"seed": 5}
    data["shots"][0]["cfg"] = 2.5
    write(project_dir, data)
    p = load_project(project_dir)
    assert p.resolved(p.shots[0]) == {"seed": 5, "cfg": 2.5}      # eksikleri adaptor doldurur
    assert p.resolved(p.shots[1]) == {"seed": 7}
    assert p.fps == 24


def test_frames_resolve_from_keyframe_dir_and_relative_path(project_dir):
    p = load_project(project_dir)
    a = shot_inputs(project_dir, p.shots[0])
    b = shot_inputs(project_dir, p.shots[1])
    assert set(a) == {"first", "last"} and a["first"].name == "s1_first.png"
    assert set(b) == {"first"}


def test_i2va_ignores_last_frame(project_dir):
    data = project_data()
    data["shots"][1]["last"] = "s1_last.png"   # i2va'da last verilse de kullanilmaz
    write(project_dir, data)
    p = load_project(project_dir)
    assert set(shot_inputs(project_dir, p.shots[1])) == {"first"}


@pytest.mark.parametrize("mutate, needle", [
    (lambda d: d["shots"][0].pop("last"), "flf2v"),
    (lambda d: d["shots"][1].pop("first"), "i2v"),
    (lambda d: d["shots"][0].update(mode="v2v"), "mode"),
    (lambda d: d["shots"].append(dict(d["shots"][0])), "tekrarlanan"),
    (lambda d: d["shots"][0].update(id="bad id"), "id"),
])
def test_invalid_projects_rejected(project_dir, mutate, needle):
    data = project_data()
    mutate(data)
    write(project_dir, data)
    with pytest.raises(ProjectError) as e:
        load_project(project_dir)
    assert needle in str(e.value)


def test_missing_frame_file(project_dir):
    (project_dir / "04_assets/keyframes/s1_last.png").unlink()
    p = load_project(project_dir)
    with pytest.raises(ProjectError, match="kare bulunamadi"):
        shot_inputs(project_dir, p.shots[0])


def test_missing_project_file(tmp_path):
    with pytest.raises(ProjectError, match="bulunamadi"):
        load_project(tmp_path)


@pytest.mark.parametrize("gb, bucket", [(80.0, "80"), (75.0, "80"), (40.0, "40"), (38.0, "40"), (24.0, None), (16.0, None)])
def test_vram_bucket(gb, bucket):
    assert vram_bucket(gb) == bucket


def test_unknown_model():
    with pytest.raises(KeyError):
        get_adapter("nope")


def test_empty_project_is_allowed(project_dir):
    """Arayuzden yeni acilan projede henuz shot yoktur; gecerli sayilir."""
    data = project_data()
    data["shots"] = []
    write(project_dir, data)
    assert load_project(project_dir).shots == []
