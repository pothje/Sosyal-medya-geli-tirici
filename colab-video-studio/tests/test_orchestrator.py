"""Orkestrator: sahte surucuyle uctan uca akis (oturum ac -> gonder -> izle -> indir -> kapat)."""
import hashlib
import json

import pytest

from studio.colab.driver import SessionStatus, Usage
from studio.orchestrator import RunError, load_index, run_project
from studio.project import RENDER_DIR


def out(name, data):
    return {"name": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


class FakeHandle:
    running = False
    returncode = 0

    def text(self):
        return "sahte exec ciktisi"


class FakeDriver:
    """statuses: read_json'in sirayla dondurecegi degerler (sonuncusu tekrarlanir)."""

    def __init__(self, statuses, files):
        self.statuses = list(statuses)
        self.files = files                  # uzak yol -> bytes
        self.calls = []
        self.stopped = []
        self.balance = 100.0

    def usage(self):
        self.balance -= 1.0
        return Usage(balance=self.balance, rate_per_hour=0.0, active=0)

    def new(self, name, gpu="A100", high_mem=True):
        self.calls.append(("new", gpu, high_mem))
        return SessionStatus(name, "ep", "A100", "High-RAM", False, "raw")

    def status(self, name):
        return None if name in self.stopped else SessionStatus(name, "ep", "A100", "High-RAM", True, "raw")

    def upload(self, name, local, remote):
        self.calls.append(("upload", remote, local.stat().st_size > 0))

    def exec_file(self, name, script, on_line=None):
        self.calls.append(("exec", script.read_text(encoding="utf-8")[:20]))
        if on_line:
            on_line("exec satiri")
        return FakeHandle()

    def read_json(self, name, remote):
        return self.statuses.pop(0) if len(self.statuses) > 1 else self.statuses[0]

    def download(self, name, remote, local, timeout=900, retries=2):
        if remote not in self.files:
            return False
        local.parent.mkdir(parents=True, exist_ok=True)
        local.write_bytes(self.files[remote])
        return True

    def stop(self, name):
        self.stopped.append(name)
        return True


def job(id, state, data=None, **kw):
    return {"id": id, "state": state, "progress": 1.0 if state == "done" else 0.3, "seconds": 210,
            "output": out(f"{id}.mp4", data) if data else None, "error": kw.get("error")}


GPU = {"name": "NVIDIA A100-SXM4-80GB", "vram_gb": 80.0, "bucket": "80"}


def run(project_dir, driver, **kw):
    lines = []
    res = run_project(project_dir, driver=driver, poll_s=0, deliver_grace_s=0, say=lines.append, **kw)
    return res, lines


def test_happy_path_delivers_outputs_and_stops_session(project_dir):
    a, b = b"video-s1", b"video-s2"
    drv = FakeDriver(
        statuses=[
            None,
            {"phase": "weights", "message": "agirlik 1/4", "gpu": GPU, "jobs": []},
            {"phase": "running", "message": "shot 1/2", "gpu": GPU, "jobs": [job("s1", "running"), job("s2", "pending")]},
            {"phase": "running", "message": "shot 2/2", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "running")]},
            {"phase": "done", "message": "2 shot bitti", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "done", b)]},
        ],
        files={"content/studio/out/s1.mp4": a, "content/studio/out/s2.mp4": b,
               "content/studio/main.log": b"log"},
    )
    res, lines = run(project_dir, drv)

    assert res["done"] == ["s1", "s2"] and res["failed"] == []
    assert (project_dir / RENDER_DIR / "s1.mp4").read_bytes() == a
    assert (project_dir / RENDER_DIR / "s2.mp4").read_bytes() == b
    idx = load_index(project_dir)
    assert idx["s1"]["sha256"] == out("x", a)["sha256"] and idx["s1"]["gpu"] == GPU["name"]
    assert len(drv.stopped) == 1                                    # oturum kapatildi
    assert [c[0] for c in drv.calls] == ["new", "upload", "exec"]
    assert drv.calls[1][1] == "content/studio_bundle.tgz"
    assert res["cu_spent"] == 1.0
    log_dir = project_dir / "05_outputs/logs" / res["run_id"]
    assert (log_dir / "exec.log").read_text(encoding="utf-8").strip() == "exec satiri"
    assert (log_dir / "main.log").exists() and (log_dir / "result.json").exists()
    assert any("indi: s1.mp4" in l for l in lines)

    # Ikinci calistirma: her sey guncel -> oturum acilmaz.
    drv2 = FakeDriver(statuses=[None], files={})
    res2, lines2 = run(project_dir, drv2)
    assert res2["skipped"] == ["s1", "s2"] and drv2.calls == []


def test_only_changed_shot_is_rerun(project_dir):
    a, b = b"v1", b"v2"
    done = {"phase": "done", "message": "", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "done", b)]}
    run(project_dir, FakeDriver([done], {"content/studio/out/s1.mp4": a, "content/studio/out/s2.mp4": b}))

    (project_dir / "04_assets/keyframes/s2_first.png").write_bytes(b"yeni kare")
    b2 = b"v2-yeni"
    done2 = {"phase": "done", "message": "", "gpu": GPU, "jobs": [job("s2", "done", b2)]}
    res, _ = run(project_dir, FakeDriver([done2], {"content/studio/out/s2.mp4": b2}))
    assert res["skipped"] == ["s1"] and res["done"] == ["s2"]
    assert (project_dir / RENDER_DIR / "s2.mp4").read_bytes() == b2
    assert len(list((project_dir / RENDER_DIR / "_old").glob("s2_*.mp4"))) == 1    # eski surum saklandi


def test_vm_error_reports_and_still_stops(project_dir):
    err = {"phase": "error", "message": "durdu", "error": "gpu_mismatch: Tesla T4 15 GB VRAM", "gpu": None, "jobs": []}
    drv = FakeDriver([err], {})
    res, lines = run(project_dir, drv)
    assert "gpu_mismatch" in res["error"] and res["done"] == []
    assert len(drv.stopped) == 1


def test_partial_failure_keeps_good_outputs(project_dir):
    a = b"iyi"
    st = {"phase": "done", "message": "", "gpu": GPU,
          "jobs": [job("s1", "done", a), job("s2", "error", error="CUDA out of memory")]}
    res, _ = run(project_dir, FakeDriver([st], {"content/studio/out/s1.mp4": a}))
    assert res["done"] == ["s1"]
    assert res["failed"] == [{"id": "s2", "error": "CUDA out of memory"}]
    assert "s2" not in load_index(project_dir)


def test_corrupt_download_is_reported_without_losing_other_shots(project_dir):
    a = b"dogru"
    st = {"phase": "done", "message": "", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "done", a)]}
    drv = FakeDriver([st], {"content/studio/out/s1.mp4": b"bozuk", "content/studio/out/s2.mp4": a})
    res, lines = run(project_dir, drv)
    assert res["done"] == ["s2"]                                     # saglam olan teslim edildi
    assert [f["id"] for f in res["failed"]] == ["s1"] and "indirilemedi" in res["failed"][0]["error"]
    assert sum("indirme basarisiz (s1" in l for l in lines) == 3      # 3 deneme, sonra vazgecildi
    assert len(drv.stopped) == 1
    assert not (project_dir / RENDER_DIR / "s1.mp4").exists()
    assert "s1" not in load_index(project_dir)


def test_transient_download_failure_does_not_abort_the_run(project_dir):
    """2026-11-16 hatasi: bir klibin indirilememesi oturumu kapatip kalan shot'lari kaybettirmisti."""
    a, b = b"klip-1", b"klip-2"

    class Flaky(FakeDriver):
        fails = 2

        def download(self, name, remote, local, timeout=900, retries=2):
            if remote.endswith("s1.mp4") and self.fails:
                self.fails -= 1
                self.last_error = "HTTP 502 Bad Gateway"
                return False
            return super().download(name, remote, local, timeout, retries)

    drv = Flaky(
        statuses=[
            {"phase": "running", "message": "shot 2/2", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "running")]},
            {"phase": "running", "message": "shot 2/2", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "running")]},
            {"phase": "done", "message": "", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "done", b)]},
        ],
        files={"content/studio/out/s1.mp4": a, "content/studio/out/s2.mp4": b},
    )
    res, lines = run(project_dir, drv)
    assert sorted(res["done"]) == ["s1", "s2"] and res["failed"] == []
    assert any("HTTP 502" in l and "yeniden denenecek" in l for l in lines)
    assert (project_dir / RENDER_DIR / "s1.mp4").read_bytes() == a


def test_session_vanishing_is_detected(project_dir):
    class Gone(FakeDriver):
        def read_json(self, name, remote):
            return None

        def status(self, name):
            return None

    drv = Gone([None], {})
    with pytest.raises(RunError):
        run(project_dir, drv)
    assert len(drv.stopped) == 1


def test_budget_limit_closes_the_session_and_keeps_delivered_clips(project_dir):
    """Is basina kredi siniri: harcama sinira gelince oturum kapanir, inen klip projede kalir."""
    a = b"video-s1"
    drv = FakeDriver(                      # sahte surucude her usage() cagrisi bakiyeyi 1 CU dusurur
        statuses=[
            None,
            {"phase": "weights", "message": "agirlik 1/4", "gpu": GPU, "jobs": []},
            {"phase": "running", "message": "shot 1/2", "gpu": GPU, "jobs": [job("s1", "running"), job("s2", "pending")]},
            {"phase": "running", "message": "shot 2/2", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "running")]},
            {"phase": "running", "message": "shot 2/2", "gpu": GPU, "jobs": [job("s1", "done", a), job("s2", "running")]},
        ],
        files={"content/studio/out/s1.mp4": a, "content/studio/main.log": b"log"},
    )
    lines = []
    with pytest.raises(RunError, match="butce asildi: bu is icin sinir 5 CU"):
        run_project(project_dir, driver=drv, poll_s=0, deliver_grace_s=0, say=lines.append, max_cu=5, budget_every_s=0)
    assert (project_dir / RENDER_DIR / "s1.mp4").read_bytes() == a          # sinirdan once inen klip duruyor
    assert not (project_dir / RENDER_DIR / "s2.mp4").exists()
    assert len(drv.stopped) == 1                                            # oturum kapatildi
    assert any("kredi siniri 5.0 CU" in l for l in lines)


def test_no_budget_means_no_extra_usage_calls(project_dir):
    a, b = b"video-s1", b"video-s2"
    drv = FakeDriver(statuses=[None, {"phase": "done", "message": "bitti", "gpu": GPU,
                                      "jobs": [job("s1", "done", a), job("s2", "done", b)]}],
                     files={"content/studio/out/s1.mp4": a, "content/studio/out/s2.mp4": b, "content/studio/main.log": b"log"})
    res, _ = run(project_dir, drv)
    assert res["cu_spent"] == 1.0 and drv.balance == 98.0                   # yalniz bastaki ve sondaki bakiye okumasi


# -- oturumu acik tutma ve yeniden kullanma --------------------------------------------------------
class KeepDriver(FakeDriver):
    """kept.json sorulunca VM'in "bekliyorum" onayini dondurur; durum dosyasi icin FakeDriver gibi davranir."""

    def __init__(self, statuses, files, confirm=True):
        super().__init__(statuses, files)
        self.confirm = confirm

    def read_json(self, name, remote):
        if remote.endswith("kept.json"):
            return {"t": 1, "idle_s": 60} if self.confirm else None
        return super().read_json(name, remote)


def _done(data):
    return [None, {"phase": "done", "message": "bitti", "gpu": GPU, "jobs": [job("s1", "done", data), job("s2", "done", data)]}]


def _files(data):
    return {"content/studio/out/s1.mp4": data, "content/studio/out/s2.mp4": data}


def test_finished_session_is_kept_and_reused_by_the_next_job(project_dir):
    from studio.orchestrator import KEEPER
    KEEPER.release()
    a = b"video"
    drv = KeepDriver(_done(a), _files(a))
    try:
        res, lines = run(project_dir, drv, keep_session_s=60)
        assert res["done"] == ["s1", "s2"]
        assert drv.stopped == []                                         # oturum KAPATILMADI
        assert ("upload", "content/studio/keep_now", True) in drv.calls   # VM'e "bekle" denildi
        kept = KEEPER.peek()
        assert kept and kept["name"] == res["session"] and kept["gpu"] == "A100"
        assert any("acik birakildi" in l for l in lines)

        # Siradaki is ayni model: yeni oturum ACILMAZ, ayni oturum kullanilir.
        drv.statuses = _done(a)
        res2, lines2 = run(project_dir, drv, keep_session_s=60, force=True)
        assert res2["session"] == res["session"]
        assert [c[0] for c in drv.calls].count("new") == 1
        assert any("yeniden kullaniliyor" in l for l in lines2)
        assert drv.stopped == [] and KEEPER.peek()["name"] == res["session"]

        # Sure dolunca / program kapaninca bekleyen oturum kapanir.
        assert KEEPER.release() is True
        assert drv.stopped == [res["session"]] and KEEPER.peek() is None
    finally:
        KEEPER.release()


def test_session_is_closed_when_the_vm_does_not_confirm_or_the_run_failed(project_dir):
    from studio.orchestrator import KEEPER
    KEEPER.release()
    a = b"video"
    drv = KeepDriver(_done(a), _files(a), confirm=False)
    import studio.orchestrator as orch
    old = orch.HANDOVER_WAIT_S
    orch.HANDOVER_WAIT_S = 0.05
    try:
        res, lines = run(project_dir, drv, keep_session_s=60)
    finally:
        orch.HANDOVER_WAIT_S = old
    assert len(drv.stopped) == 1 and KEEPER.peek() is None               # onay gelmedi -> eski davranis: kapat

    err = KeepDriver([None, {"phase": "error", "error": "CUDA OOM", "gpu": GPU, "jobs": [job("s1", "error", error="x")]}], {})
    run(project_dir, err, keep_session_s=60, force=True)
    assert len(err.stopped) == 1 and KEEPER.peek() is None               # hatali is oturumu bekletmez
    assert not any(c[0] == "upload" and c[1].endswith("keep_now") for c in err.calls)


def test_kept_session_of_another_model_is_closed_before_opening_a_new_one(project_dir):
    from studio.orchestrator import KEEPER
    KEEPER.release()
    other = FakeDriver([None], {})
    KEEPER.put(other, "studio-eski-1", ("A100", "baska_model", "p"), None, 60)
    a = b"video"
    drv = KeepDriver(_done(a), _files(a))
    try:
        res, lines = run(project_dir, drv)                                # keep_session_s=0: is bitince kapat
        assert other.stopped == ["studio-eski-1"]                         # baska modelin bekleyen oturumu kapandi
        assert [c[0] for c in drv.calls].count("new") == 1 and len(drv.stopped) == 1
        assert any("bekleyen oturum kapatildi" in l for l in lines)
    finally:
        KEEPER.release()


def test_keep_decision_is_made_when_the_job_finishes(project_dir):
    """keep_session_s cagrilabilir verilirse, is bittigi anda model adiyla sorulur."""
    from studio.orchestrator import KEEPER
    a = b"video"
    asked = []
    drv = KeepDriver(_done(a), _files(a))
    run(project_dir, drv, keep_session_s=lambda model: asked.append(model) or 0)
    assert len(asked) == 1 and len(drv.stopped) == 1 and KEEPER.peek() is None     # "hayir" -> kapatildi
    drv2 = KeepDriver(_done(a), _files(a))
    run(project_dir, drv2, keep_session_s=lambda model: 120, force=True)
    assert drv2.stopped == [] and KEEPER.peek() is not None                         # "evet" -> acik birakildi


def test_multi_group_budget_uses_elapsed_time_floor_when_balance_lags(tmp_path, monkeypatch):
    """Colab bakiyesi gec guncellense bile 1. oturumun gecen suresi 2. model grubunun butcesinden dusulur."""
    import studio.orchestrator as orch
    from studio.project import KEYFRAME_DIR, PROJECT_FILE, ensure_layout

    p1, p2 = tmp_path / "p_h3", tmp_path / "p_wan"
    for d, model, w, h, length in ((p1, "minimax_h3", 768, 1280, 124), (p2, "wan22", 720, 896, 17)):
        ensure_layout(d)
        (d / KEYFRAME_DIR / "f.png").write_bytes(b"PNG")
        (d / PROJECT_FILE).write_text(json.dumps({
            "project": d.name, "model": model, "width": w, "height": h,
            "shots": [{"id": "s1", "mode": "i2v", "first": "f.png", "length": length, "prompt": "x"}],
        }), encoding="utf-8")

    a = b"clip"

    class LaggingBalanceDriver(FakeDriver):
        def usage(self):
            return Usage(balance=100.0, rate_per_hour=0.0, active=0)      # bakiye hic dusmemis gibi

    clock = {"t": 1000.0}

    def fake_time():
        return clock["t"]

    class AdvancingDriver(LaggingBalanceDriver):
        def read_json(self, name, remote):
            clock["t"] += 1800.0                                          # 1. oturum 30 dk surdu (~4.5 CU A100)
            return super().read_json(name, remote)

    monkeypatch.setattr(orch.time, "time", fake_time)
    st = {"phase": "done", "message": "bitti", "gpu": GPU, "jobs": [job("p_h3__s1", "done", a)]}
    drv = AdvancingDriver([st], {"content/studio/out/p_h3__s1.mp4": a})
    with pytest.raises(RunError, match="butce asildi.*Siradaki oturum acilmadi"):
        orch.run_projects([p1, p2], driver=drv, poll_s=0, deliver_grace_s=0, say=lambda *_: None, max_cu=3.0,
                          budget_every_s=3600)
    assert [c[0] for c in drv.calls].count("new") == 1                    # 2. oturum hic acilmadi
    assert len(drv.stopped) == 1


def test_upload_bundle_chunks_large_payload_and_reassembles(tmp_path):
    """BUNDLE_CHUNK_BYTES ustundeki paketler parcalanir ve LAUNCHER birlestirme mantigiyla birebir acilir."""
    import studio.orchestrator as orch

    payload = bytes(range(256)) * 40 + b"TAIL-CHECK"                      # 10,250 bayt
    bundle = tmp_path / "bundle.tgz"
    bundle.write_bytes(payload)

    uploaded: list[tuple[str, bytes]] = []

    class RecordingDriver:
        def upload(self, name, local, remote):
            uploaded.append((remote, local.read_bytes()))

    emits, logs = [], []
    orch._upload_bundle(RecordingDriver(), "s", bundle, logs.append, lambda k, m: emits.append((k, m)),
                        chunk_bytes=4096)

    assert [r for r, _ in uploaded] == [
        "content/studio_bundle.tgz.part000",
        "content/studio_bundle.tgz.part001",
        "content/studio_bundle.tgz.part002",
    ]
    assert [len(b) for _, b in uploaded] == [4096, 4096, len(payload) - 8192]
    assert b"".join(b for _, b in uploaded) == payload
    assert not list(tmp_path.glob("bundle.part*"))                        # yerel gecici parcalar temizlendi
    assert "studio_bundle.tgz.part*" in orch.LAUNCHER                     # uzak LAUNCHER birlestirmeyi icerir

    # Kucuk paketler tek parca dogrudan gider (mevcut davranis korunur).
    uploaded.clear()
    orch._upload_bundle(RecordingDriver(), "s", bundle, logs.append, lambda k, m: emits.append((k, m)),
                        chunk_bytes=len(payload) + 1)
    assert [r for r, _ in uploaded] == ["content/studio_bundle.tgz"]
    assert uploaded[0][1] == payload


def test_upload_bundle_stops_cleanly_on_cancel(tmp_path):
    import studio.orchestrator as orch

    bundle = tmp_path / "bundle.tgz"
    bundle.write_bytes(b"A" * 10000)
    sent = []

    class RecDriver:
        def upload(self, name, local, remote):
            sent.append(remote)

    with pytest.raises(RunError, match="kullanici iptal etti"):
        orch._upload_bundle(RecDriver(), "s", bundle, lambda *_: None, lambda *_: None,
                            should_stop=lambda: len(sent) >= 1, chunk_bytes=3000)
    assert sent == ["content/studio_bundle.tgz.part000"]
    assert not list(tmp_path.glob("bundle.part*"))
