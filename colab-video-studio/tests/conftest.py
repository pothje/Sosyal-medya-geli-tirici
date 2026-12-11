import json

import pytest

from studio.project import KEYFRAME_DIR, PROJECT_FILE, ensure_layout


def project_data(**over):
    data = {
        "project": "demo",
        "model": "minimax_h3",
        "width": 768,
        "height": 1344,
        "fps": 24,
        "defaults": {"steps": 10, "seed": 42, "sampler": "res_multistep", "scheduler": "simple"},
        "shots": [
            {"id": "s1", "mode": "fl2va", "length": 124, "first": "s1_first.png", "last": "s1_last.png",
             "prompt": "hands open the box"},
            {"id": "s2", "mode": "i2va", "length": 141, "first": f"{KEYFRAME_DIR}/s2_first.png",
             "prompt": "macro glide", "seed": 7},
        ],
    }
    data.update(over)
    return data


@pytest.fixture
def project_dir(tmp_path):
    d = tmp_path / "demo"
    ensure_layout(d)
    for name in ("s1_first.png", "s1_last.png", "s2_first.png"):
        (d / KEYFRAME_DIR / name).write_bytes(b"PNG" + name.encode())
    (d / PROJECT_FILE).write_text(json.dumps(project_data()), encoding="utf-8")
    return d


@pytest.fixture(autouse=True)
def _isolated_studio_home(tmp_path, monkeypatch):
    """Hicbir test kullanicinin gercek ayar klasorune (ayarlar, zamanlama, uretim kayitlari) yazmasin."""
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "_studio_home"))


@pytest.fixture(autouse=True)
def _no_kept_session_leaks():
    """Bekletilen oturum (SessionKeeper) testler arasinda tasinmasin."""
    from studio.orchestrator import KEEPER
    KEEPER.release()
    yield
    KEEPER.release()
