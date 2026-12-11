"""Faz 2 testleri: coklu paralel Colab oturumu, proje kilidi, active_sessions.json,
SessionKeeper havuzu, izole CU hesabi ve /api/sessions/telemetry coklu oturum ucu.
"""
from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from studio import orchestrator as orch
from studio import server as srv
from studio import settings as settings_mod
from studio.colab import SessionStatus, Usage
from studio.jobs import JobManager
from studio.project import PROJECT_FILE, ensure_layout
from studio.server import Workspace


def _make_proj(ws_root: Path, name: str) -> Path:
    d = ws_root / name
    ensure_layout(d)
    (d / PROJECT_FILE).write_text(
        json.dumps(
            {
                "project": name,
                "model": "ltx25",
                "width": 768,
                "height": 768,
                "shots": [{"id": "s1", "mode": "t2v", "prompt": "Test shot."}],
            }
        ),
        encoding="utf-8",
    )
    return d


def _http_json(port: int, token: str, method: str, path: str, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=data,
        method=method,
        headers={
            "X-Studio-Token": token,
            **({"Content-Type": "application/json"} if data is not None else {}),
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


def test_settings_max_concurrent_sessions_validation():
    assert settings_mod.DEFAULTS["max_concurrent_sessions"] == 1
    assert settings_mod.validate({"max_concurrent_sessions": 1}) == {"max_concurrent_sessions": 1}
    assert settings_mod.validate({"max_concurrent_sessions": 2}) == {"max_concurrent_sessions": 2}
    assert settings_mod.validate({"max_concurrent_sessions": 3}) == {"max_concurrent_sessions": 3}
    for bad in (0, 4, -1):
        with pytest.raises(ValueError, match="es zamanli"):
            settings_mod.validate({"max_concurrent_sessions": bad})


def test_parallel_job_manager_runs_different_projects_and_locks_same_project(tmp_path: Path):
    ws_root = tmp_path / "ws"
    pa = _make_proj(ws_root, "proj_a")
    pb = _make_proj(ws_root, "proj_b")
    _make_proj(ws_root, "proj_c")
    ws = Workspace(ws_root)

    limit_box = {"n": 2}
    active_lock = threading.Lock()
    active_projects: list[str] = []
    max_conc = {"v": 0}
    started_events: dict[str, threading.Event] = {
        "a1": threading.Event(),
        "b1": threading.Event(),
        "a2": threading.Event(),
        "c1": threading.Event(),
    }
    release_events: dict[str, threading.Event] = {k: threading.Event() for k in started_events}

    jm_holder: dict[str, JobManager] = {}

    def runner(pdir: Path, params: dict, say, on_status, should_stop):
        tag = params["tag"]
        with active_lock:
            active_projects.append(pdir.name)
            max_conc["v"] = max(max_conc["v"], len(active_projects))
            # Ayni proje asla ayni anda iki oturumda calismamali!
            assert active_projects.count(pdir.name) == 1
        started_events[tag].set()
        # Paralel delivered izolasyonunu test et: her worker kendi dosyasini kaydeder
        out_f = pdir / "05_outputs" / "renders" / f"{tag}.mp4"
        out_f.parent.mkdir(parents=True, exist_ok=True)
        out_f.write_bytes(b"mp4-" + tag.encode())
        jm_holder["jm"].record_delivered(pdir, out_f)
        release_events[tag].wait(5.0)
        with active_lock:
            active_projects.remove(pdir.name)
        return {"done": [tag], "failed": []}

    jm = JobManager(ws, runners={"generate": runner}, max_concurrent=lambda: limit_box["n"])
    jm_holder["jm"] = jm

    ja1 = jm.submit("generate", "proj_a", {"tag": "a1"})
    jb1 = jm.submit("generate", "proj_b", {"tag": "b1"})
    ja2 = jm.submit("generate", "proj_a", {"tag": "a2"})
    jc1 = jm.submit("generate", "proj_c", {"tag": "c1"})

    # proj_a (a1) ve proj_b (b1) paralel baslamali
    assert started_events["a1"].wait(3.0)
    assert started_events["b1"].wait(3.0)
    time.sleep(0.08)
    assert max_conc["v"] == 2
    assert jm.running_count() == 2
    # a2 (ayni proje) ve c1 (kapasite=2) henuz baslamamis olmali
    assert not started_events["a2"].is_set()
    assert not started_events["c1"].is_set()

    # record_delivered her paralel isin kendi kaydina izole yazilmis olmali
    ja1_live = jm.get(ja1["id"])
    jb1_live = jm.get(jb1["id"])
    assert [d["id"] for d in ja1_live["delivered"]] == ["a1"]
    assert [d["id"] for d in jb1_live["delivered"]] == ["b1"]

    # b1 bitince c1 baslamali, a2 hâlâ proj_a kilidini beklemeli
    release_events["b1"].set()
    assert started_events["c1"].wait(3.0)
    time.sleep(0.08)
    assert not started_events["a2"].is_set()

    # a1 bitince a2 serbest kalip baslamali
    release_events["a1"].set()
    assert started_events["a2"].wait(3.0)

    release_events["c1"].set()
    release_events["a2"].set()
    deadline = time.time() + 4.0
    while jm.busy() and time.time() < deadline:
        time.sleep(0.02)
    assert not jm.busy()
    assert all(jm.get(j["id"])["state"] == "done" for j in (ja1, jb1, ja2, jc1))


def test_job_manager_wakes_immediately_when_concurrency_raised(tmp_path: Path):
    ws_root = tmp_path / "ws"
    _make_proj(ws_root, "p1")
    _make_proj(ws_root, "p2")
    ws = Workspace(ws_root)

    cap = {"n": 1}
    s1, s2 = threading.Event(), threading.Event()
    rel = threading.Event()

    def runner(pdir: Path, params: dict, say, on_status, should_stop):
        (s1 if pdir.name == "p1" else s2).set()
        rel.wait(5.0)
        return {"done": ["ok"], "failed": []}

    jm = JobManager(ws, runners={"generate": runner}, max_concurrent=lambda: cap["n"])
    jm.submit("generate", "p1", {})
    jm.submit("generate", "p2", {})

    assert s1.wait(3.0)
    time.sleep(0.08)
    assert not s2.is_set()

    # Ayari 1 -> 2 yapip uyandirinca p2 aninda baslar
    cap["n"] = 2
    jm.notify_concurrency_changed()
    assert s2.wait(3.0)
    rel.set()
    deadline = time.time() + 3.0
    while jm.busy() and time.time() < deadline:
        time.sleep(0.02)
    assert not jm.busy()


def test_active_sessions_multi_record_and_per_session_clear(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "home"))
    orch._clear_active_session()

    orch._save_active_session({"session": "s-a100", "gpu": "A100", "projects": ["p1"], "started_at": 100.0})
    orch._save_active_session({"session": "s-l4", "gpu": "L4", "projects": ["p2"], "started_at": 200.0})

    rows = orch.get_active_sessions()
    assert [r["session"] for r in rows] == ["s-l4", "s-a100"]
    assert orch.get_active_session()["session"] == "s-l4"
    assert orch.get_active_session("s-a100")["gpu"] == "A100"

    # Yalniz s-a100 silinince s-l4 korunur
    orch._clear_active_session("s-a100")
    assert [r["session"] for r in orch.get_active_sessions()] == ["s-l4"]

    # Eski tekil active_session.json geriye donuk okunur
    orch._clear_active_session()
    legacy = settings_mod.config_dir() / orch.ACTIVE_SESSION_FILE
    legacy.parent.mkdir(parents=True, exist_ok=True)
    legacy.write_text(json.dumps({"session": "legacy-1", "gpu": "G4", "started_at": 50.0}), encoding="utf-8")
    assert orch.get_active_session()["session"] == "legacy-1"
    orch._clear_active_session("legacy-1")
    assert orch.get_active_sessions() == []


def test_session_keeper_multi_pool_and_capacity_trim():
    stopped: list[str] = []

    class FakeDrv:
        def stop(self, name: str) -> bool:
            stopped.append(name)
            return True

    keeper = orch.SessionKeeper()
    drv = FakeDrv()
    info_a = SessionStatus("s-a100", "e1", "A100", "High-RAM", False, "ok")
    info_b = SessionStatus("s-l4", "e2", "L4", "Standard", False, "ok")

    keeper.put(drv, "s-a100", ("A100", "minimax_h3", "validated-40"), info_a, idle_s=60.0)
    keeper.put(drv, "s-l4", ("L4", "flux3_klein", "int8"), info_b, idle_s=120.0)

    assert keeper.count() == 2
    assert {k["name"] for k in keeper.peek_all()} == {"s-a100", "s-l4"}

    # Paralel modda (cap=2, active_open=0) yeni oturum icin en eski 1 oturum dusurulur (0+1+2=3 > 2 -> 1 silinir)
    assert keeper.release_if_needed(max_concurrent=2, active_open=0) == 1
    assert stopped == ["s-a100"]
    assert keeper.count() == 1

    # Cap=2, active_open=0, kept=1 -> 0+1+1=2 <= 2 -> s-l4 korunur!
    assert keeper.release_if_needed(max_concurrent=2, active_open=0) == 0
    assert keeper.count() == 1

    # Take yalniz eslesen anahtari alir
    got = keeper.take(("L4", "flux3_klein", "int8"))
    assert got is not None and got.name == "s-l4"
    assert keeper.count() == 0
    keeper.release()


def test_isolated_cu_prevents_double_counting_when_parallel():
    # 1) Tek oturum: Colab bakiye farki kullanilir
    used, delta, iso = orch.compute_session_cu(
        600.0,
        "A100",
        Usage(balance=100.0, rate_per_hour=0.0, active=0),
        Usage(balance=98.4, rate_per_hour=9.0, active=0),
        peak_concurrent=1,
    )
    assert iso is False and used == 1.6

    # 2) Paralel oturum (peak=2): ortak bakiye 4.0 CU dusse ve toplam hiz 12.0 CU/sa gorunse bile
    # L4 oturumu (3.0 CU/sa x 10 dk = 0.50 CU) yalniz kendi harcamasini izole raporlar!
    used_l4, delta_l4, iso_l4 = orch.compute_session_cu(
        600.0,
        "L4",
        Usage(balance=100.0, rate_per_hour=9.0, active=1),
        Usage(balance=96.0, rate_per_hour=12.0, active=1),
        peak_concurrent=2,
    )
    assert iso_l4 is True and used_l4 == 0.5 and abs(delta_l4 - 0.5) < 1e-6

    # 3) Tekil sicak (reused=True) oturum: before.active=1 kendisidir -> yanlislikla izole sayilmaz
    used_r, _, iso_r = orch.compute_session_cu(
        300.0,
        "G4",
        Usage(balance=50.0, rate_per_hour=9.0, active=1),
        Usage(balance=49.25, rate_per_hour=0.0, active=0),
        peak_concurrent=1,
        reused=True,
    )
    assert iso_r is False and used_r == 0.75


def test_multi_session_telemetry_and_stop_guard_endpoints(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "home"))
    settings_mod.update({"max_concurrent_sessions": 2})
    ws_root = tmp_path / "ws"
    _make_proj(ws_root, "alpha")
    _make_proj(ws_root, "beta")

    both_ready = {"a": threading.Event(), "b": threading.Event()}
    release = threading.Event()
    stopped_names: list[str] = []

    class FakeDrv:
        def stop(self, name: str) -> bool:
            stopped_names.append(name)
            return True

    class FakeDoc:
        def factory(self):
            return FakeDrv()

        def report(self, fresh=False):
            return {"colab": {"logged_in": True, "balance": 100.0, "sessions": ["sess-alpha", "sess-beta", "sess-idle"]}}

    def runner(pdir: Path, params: dict, say, on_status, should_stop):
        is_a = pdir.name == "alpha"
        sname = "sess-alpha" if is_a else "sess-beta"
        on_status({
            "phase": "running",
            "message": "working",
            "session_name": sname,
            "session_started_at": time.time() - 60,
            "gpu_rate": 9.0 if is_a else 3.0,
            "cu_live": 0.15 if is_a else 0.05,
            "gpu": {"name": "NVIDIA RTX PRO 6000 Blackwell" if is_a else "NVIDIA L4", "vram_gb": 96 if is_a else 24},
            "telemetry": {"t": 1.0, "cpu": 25.0, "ram_used": 18.0, "ram_total": 160.0, "disk_used": 40.0, "disk_total": 235.0,
                          "gpu": {"util": 92 if is_a else 64, "vram_used": 42.0 if is_a else 14.0, "vram_total": 96.0 if is_a else 24.0, "temp": 63}},
        })
        both_ready["a" if is_a else "b"].set()
        release.wait(5.0)
        return {"done": ["s1"], "failed": []}

    app = srv.App(ws_root, runners={"generate": runner}, doctor=FakeDoc(), persist_jobs=False)
    server = srv.make_server(app, 0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    port = server.server_address[1]
    try:
        assert _http_json(port, app.token, "POST", "/api/projects/alpha/generate", {"gpu": "G4"})[0] == 200
        assert _http_json(port, app.token, "POST", "/api/projects/beta/generate", {"gpu": "L4"})[0] == 200
        assert both_ready["a"].wait(3.0) and both_ready["b"].wait(3.0)

        st, tel = _http_json(port, app.token, "GET", "/api/sessions/telemetry")
        assert st == 200
        assert tel["connected"] is True
        assert tel["max_concurrent_sessions"] == 2
        job_entries = [s for s in tel["sessions"] if s["source"] == "job"]
        assert len(job_entries) == 2
        assert {s["project"] for s in job_entries} == {"alpha", "beta"}
        assert {s["session"] for s in job_entries} == {"sess-alpha", "sess-beta"}

        # Calisan oturum kapatilamaz (409), ancak harici bosta oturum kapatilabilir (200)
        assert _http_json(port, app.token, "POST", "/api/sessions/stop", {"name": "sess-alpha"})[0] == 409
        st_idle, res_idle = _http_json(port, app.token, "POST", "/api/sessions/stop", {"name": "sess-idle"})
        assert st_idle == 200 and res_idle["stopped"] is True and "sess-idle" in stopped_names

        # Aktif oturum kaydi tekil + coklu liste doner
        orch._save_active_session({"session": "crash-1", "gpu": "A100", "projects": ["alpha"], "started_at": 10.0})
        orch._save_active_session({"session": "crash-2", "gpu": "L4", "projects": ["beta"], "started_at": 20.0})
        st_act, act = _http_json(port, app.token, "GET", "/api/sessions/active")
        assert st_act == 200
        assert act["active"]["session"] == "crash-2"
        assert [s["session"] for s in act["sessions"]] == ["crash-2", "crash-1"]
    finally:
        release.set()
        orch._clear_active_session()
        server.shutdown()
        server.server_close()
