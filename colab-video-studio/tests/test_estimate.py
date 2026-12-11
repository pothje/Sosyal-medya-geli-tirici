"""Sure / kredi tahmini ve is basina kredi siniri."""
import pytest

from studio import estimate, settings
from studio.adapters import ltx25, minimax_h3
from studio.project import Project


def h3(**over):
    data = {"project": "p", "model": "minimax_h3", "width": 768, "height": 1344, "shots": [
        {"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x", "preset": "draft"},
        {"id": "b", "mode": "flf2v", "first": "a.png", "last": "b.png", "prompt": "x"},
        {"id": "c", "mode": "ref", "ref": "r.png", "prompt": "the box from <Picture 1>", "preset": "draft"},
    ]}
    data.update(over)
    return Project.model_validate(data)


def test_estimate_grows_with_shots_and_side_models():
    p = h3()
    one = estimate.estimate(minimax_h3, "validated-40", p, p.shots[:1])
    two = estimate.estimate(minimax_h3, "validated-40", p, p.shots[:2])
    three = estimate.estimate(minimax_h3, "validated-40", p, p.shots)
    assert one["gb"] == 55.9 and two["gb"] == 55.9 and three["gb"] > 75          # referans modu ikinci ana modeli indirir
    assert one["seconds"] < two["seconds"] < three["seconds"]
    assert two["seconds"] - one["seconds"] == pytest.approx(380, abs=1)          # tam kalite bir klip (20 adim)
    assert one["cu"] == pytest.approx(one["seconds"] / 3600 * 9.0, abs=0.01)
    assert estimate.estimate(minimax_h3, "validated-40", p, []) == {"gb": 0.0, "seconds": 0, "cu": 0.0}


def test_estimate_matches_the_measured_a100_runs_roughly():
    """2026-11-17: H3 dort shot 22 dk surdu; LTX dort shot 10 dk. Tahmin bunlarin altinda kalmamali, 2 katini da asmamali."""
    p = h3(shots=[
        {"id": "t1", "mode": "i2v", "first": "a.png", "prompt": "x", "preset": "draft"},
        {"id": "t2", "mode": "flf2v", "first": "a.png", "last": "b.png", "prompt": "x", "preset": "fast"},
        {"id": "t3", "mode": "ref", "ref": "r.png", "prompt": "the box from <Picture 1>", "preset": "draft"},
        {"id": "t4", "mode": "control", "control": "d.mp4", "prompt": "x", "preset": "draft"},
    ])
    e = estimate.estimate(minimax_h3, "validated-40", p, p.shots)
    assert 22 * 60 <= e["seconds"] <= 44 * 60 and e["gb"] == 85.3
    q = Project.model_validate({"project": "q", "model": "ltx25", "width": 768, "height": 1344, "shots": [
        {"id": "l1", "mode": "i2v", "first": "a.png", "prompt": "x"},
        {"id": "l2", "mode": "flf2v", "first": "a.png", "last": "b.png", "prompt": "x", "length": 97},
        {"id": "l3", "mode": "control", "control": "d.mp4", "ref": "r.png", "prompt": "x"},
        {"id": "l4", "mode": "control", "control": "d.mp4", "ref": "r.png", "prompt": "x"},
    ]})
    e = estimate.estimate(ltx25, "distilled-int8", q, q.shots)
    assert 10 * 60 <= e["seconds"] <= 20 * 60


def test_measured_time_and_length_drive_the_shot_estimate():
    p = h3()
    assert estimate.shot_seconds(minimax_h3, p, p.shots[0]) == 140
    assert estimate.shot_seconds(minimax_h3, p, p.shots[0], measured=99) == 99
    longer = h3(shots=[{"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x", "length": 243}])
    assert estimate.shot_seconds(minimax_h3, longer, longer.shots[0]) == pytest.approx(380 * 243 / 124)


def test_spend_uses_live_rate_when_colab_reports_one():
    assert estimate.spent(1800, "A100") == 4.5
    assert estimate.spent(1800, "A100", live_rate=12.0) == 6.0
    assert estimate.spent(3600, "T4") == 1.2 and estimate.rate_for("bilinmeyen") == 9.0


def test_budget_setting_is_validated():
    assert settings.validate({"max_cu_per_job": 10}) == {"max_cu_per_job": 10.0}
    assert settings.validate({"max_cu_per_job": ""}) == {"max_cu_per_job": 0.0}
    with pytest.raises(ValueError):
        settings.validate({"max_cu_per_job": -1})
    assert settings.DEFAULTS["max_cu_per_job"] == 0
