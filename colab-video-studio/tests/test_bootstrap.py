"""VM kurulumunun GPU'suz sinanabilen parcalari."""
import pytest

from studio.remote import bootstrap
from studio.remote.statusfile import Status


@pytest.fixture
def st(tmp_path):
    return Status(str(tmp_path))


def test_download_retries_then_succeeds(tmp_path, st, monkeypatch):
    """HF 429 gibi gecici hatada bekleyip surdurur; yuksek-performans yalniz istenirse ve ilk denemede."""
    dst = tmp_path / "models" / "x.safetensors"
    calls, sleeps = [], []

    def fake_sh(cmd, st, cwd=None, env=None, check=True):
        calls.append(env.get("HF_XET_HIGH_PERFORMANCE"))
        if len(calls) < 3:
            return 1
        dst.parent.mkdir(parents=True)
        dst.write_bytes(b"w")
        return 0

    monkeypatch.setattr(bootstrap, "_sh", fake_sh)
    monkeypatch.setattr(bootstrap.time, "sleep", sleeps.append)
    bootstrap.download_one({"repo": "r", "high_performance": True}, "x.safetensors", str(dst.parent), str(dst), st)
    assert calls == ["1", None, None]
    assert sleeps == [20, 45]


def test_download_default_is_not_high_performance(tmp_path, st, monkeypatch):
    dst = tmp_path / "x"
    seen = []

    def fake_sh(cmd, st, cwd=None, env=None, check=True):
        seen.append("HF_XET_HIGH_PERFORMANCE" in env)
        dst.write_bytes(b"w")
        return 0

    monkeypatch.setattr(bootstrap, "_sh", fake_sh)
    bootstrap.download_one({"repo": "r"}, "x", str(tmp_path), str(dst), st)
    assert seen == [False]


def test_download_gives_up(tmp_path, st, monkeypatch):
    monkeypatch.setattr(bootstrap, "_sh", lambda *a, **k: 1)
    monkeypatch.setattr(bootstrap.time, "sleep", lambda s: None)
    with pytest.raises(bootstrap.Abort, match="5 deneme"):
        bootstrap.download_one({"repo": "r"}, "x", str(tmp_path), str(tmp_path / "x"), st)


def test_weights_with_dest_are_moved_out_of_staging(tmp_path, st, monkeypatch):
    """Depo yolu (split_files/...) ile ComfyUI models/ yolu farkliysa dosya dogru yere tasinir."""
    comfy, staging = tmp_path / "ComfyUI", tmp_path / "hf"
    monkeypatch.setattr(bootstrap, "COMFY_DIR", str(comfy))
    monkeypatch.setattr(bootstrap, "HF_STAGING", str(staging))
    got = []

    def fake_download(w, path, local_dir, dst, st):
        got.append((path, local_dir))
        p = tmp_path.__class__(dst)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"1234")

    monkeypatch.setattr(bootstrap, "download_one", fake_download)
    cfg = {"weights": {"repo": "r", "files": [
        {"path": "split_files/vae/v.safetensors", "dest": "vae/v.safetensors", "bytes": 4},
        {"path": "loras/l.safetensors", "bytes": 4},
    ]}}
    bootstrap.download_weights(cfg, st)
    models = comfy / "models"
    assert (models / "vae" / "v.safetensors").read_bytes() == b"1234"
    assert (models / "loras" / "l.safetensors").exists()
    assert not (models / "split_files").exists() and not (staging / "split_files/vae/v.safetensors").exists()
    assert got == [("split_files/vae/v.safetensors", str(staging)), ("loras/l.safetensors", str(models))]
    assert st.data["info"]["weights_progress"] == 1.0

    got.clear()
    bootstrap.download_weights(cfg, st)          # ikinci kez: dosyalar yerinde, indirme yok
    assert got == []


def test_preflight_rejects_small_gpu_and_low_ram(st, monkeypatch):
    cfg = {"require": {"min_vram_gb": 38, "min_ram_gb": 50, "disk_margin_gb": 20},
           "weights": {"repo": "r", "files": [{"path": "a", "bytes": 10 ** 9}]}}
    monkeypatch.setattr(bootstrap, "check_weights_exist", lambda cfg, st: None)
    monkeypatch.setattr(bootstrap.shutil, "disk_usage", lambda p: type("D", (), {"free": 200 * 10 ** 9})())

    monkeypatch.setattr(bootstrap, "probe_gpu", lambda: {"name": "Tesla T4", "vram_gb": 15.0})
    monkeypatch.setattr(bootstrap, "probe_ram_gb", lambda: 83.0)
    with pytest.raises(bootstrap.Abort, match="gpu_mismatch"):
        bootstrap.preflight(cfg, st)

    monkeypatch.setattr(bootstrap, "probe_gpu", lambda: {"name": "A100", "vram_gb": 40.0})
    monkeypatch.setattr(bootstrap, "probe_ram_gb", lambda: 12.7)
    with pytest.raises(bootstrap.Abort, match="ram_mismatch"):
        bootstrap.preflight(cfg, st)

    monkeypatch.setattr(bootstrap, "probe_ram_gb", lambda: 83.0)
    gpu = bootstrap.preflight(cfg, st)
    assert gpu["bucket"] == "40" and st.data["gpu"]["name"] == "A100"

    monkeypatch.setattr(bootstrap.shutil, "disk_usage", lambda p: type("D", (), {"free": 5 * 10 ** 9})())
    with pytest.raises(bootstrap.Abort, match="disk_mismatch"):
        bootstrap.preflight(cfg, st)


def test_preflight_skips_already_downloaded_weights_in_disk_check(tmp_path, st, monkeypatch):
    """Acik tutulan oturum yeniden kullanilirken diskte zaten duran agirliklar bos alandan tekrar dusulmez."""
    comfy = tmp_path / "ComfyUI"
    existing = comfy / "models" / "diffusion_models" / "m.safetensors"
    existing.parent.mkdir(parents=True)
    existing.write_bytes(b"12345")
    monkeypatch.setattr(bootstrap, "COMFY_DIR", str(comfy))
    monkeypatch.setattr(bootstrap, "check_weights_exist", lambda cfg, st: None)
    monkeypatch.setattr(bootstrap, "probe_gpu", lambda: {"name": "A100", "vram_gb": 80.0})
    monkeypatch.setattr(bootstrap, "probe_ram_gb", lambda: 83.0)
    monkeypatch.setattr(bootstrap.os.path, "getsize",
                        lambda p: 60 * 10 ** 9 if bootstrap.os.path.normpath(p) == str(existing) else 0)

    cfg = {"require": {"min_vram_gb": 38, "min_ram_gb": 50, "disk_margin_gb": 20},
           "weights": {"repo": "r", "files": [
               {"path": "split/m.safetensors", "dest": "diffusion_models/m.safetensors", "bytes": 60 * 10 ** 9},
               {"path": "vae/v.safetensors", "bytes": 1 * 10 ** 9},
           ]}}
    # 60 GB zaten diskte -> yalniz 1 GB + 20 GB margin = 21 GB bos alan yeterli
    monkeypatch.setattr(bootstrap.shutil, "disk_usage", lambda p: type("D", (), {"free": 25 * 10 ** 9})())
    gpu = bootstrap.preflight(cfg, st)
    assert gpu["bucket"] == "80"

    # Ama margin (20 GB) + kalan 1 GB altindaysa yine de reddeder
    monkeypatch.setattr(bootstrap.shutil, "disk_usage", lambda p: type("D", (), {"free": 18 * 10 ** 9})())
    with pytest.raises(bootstrap.Abort, match="disk_mismatch"):
        bootstrap.preflight(cfg, st)


def test_a_file_can_come_from_another_repo(st, tmp_path, monkeypatch):
    """IC-LoRA gibi yan dosyalar ana depodan baska bir depoda durur ve models/ altinda baska yere konur."""
    comfy, staging = tmp_path / "ComfyUI", tmp_path / "hf"
    monkeypatch.setattr(bootstrap, "COMFY_DIR", str(comfy))
    monkeypatch.setattr(bootstrap, "HF_STAGING", str(staging))
    got = []

    def fake_download(w, path, local_dir, dst, st):
        got.append((w["repo"], path))
        p = tmp_path.__class__(dst)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"1234")

    monkeypatch.setattr(bootstrap, "download_one", fake_download)
    cfg = {"weights": {"repo": "ana/depo", "files": [
        {"path": "vae/v.safetensors", "bytes": 4},
        {"repo": "yan/depo", "path": "ic.safetensors", "dest": "loras/ic.safetensors", "bytes": 4},
        {"path": "vae/w.safetensors", "bytes": 4},
    ]}}
    bootstrap.download_weights(cfg, st)
    assert got == [("ana/depo", "vae/v.safetensors"), ("yan/depo", "ic.safetensors"), ("ana/depo", "vae/w.safetensors")]
    assert (comfy / "models" / "loras" / "ic.safetensors").read_bytes() == b"1234"
    assert cfg["weights"]["repo"] == "ana/depo"
